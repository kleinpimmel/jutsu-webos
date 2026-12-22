import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";
import type { AnimeDetails, EpisodeRef, ErrorCode, SeasonGroup } from "../../../shared/types";
import { queryOfAnime, useArtImage } from "../art";
import { engine, FocusZone } from "../focus";
import { t } from "../i18n/ru";
import { nav } from "../nav";
import { call, isServiceError } from "../platform/bridge";
import { storage } from "../platform/storage";
import { Button, Chip } from "../ui/Button";
import { EpisodeCard } from "../ui/Cards";
import { Dialog } from "../ui/Dialog";
import { ErrorState } from "../ui/ErrorState";
import { Skeleton } from "../ui/Feedback";
import { useBack, useKeys } from "../ui/hooks";
import { openDialog } from "../ui/overlay";
import { Page } from "../ui/Page";
import { offsetWithin, setTranslate, uiScale } from "../ui/scrollers";
import {
  currentPath,
  factsLine,
  initialSeason,
  locateEpisode,
  primaryAction,
  primaryLabel,
  seasonTabLabel,
} from "./anime-model";
import { hasFilms, withMarked } from "./mark-model";
import type { MarkChoice } from "./mark-model";
import { runMarking } from "./marking";
import { bgImage, PointerBack } from "./parts";
import "../styles/screens-anime.css";

const CACHE_MS = 5 * 60 * 1000;
const pages: { [slug: string]: { at: number; data: AnimeDetails } } = {};
/** where the viewer was on each anime page (a Back from the player restores the season and the focused episode) */
const places: { [slug: string]: { season: number; index: number } } = {};

const LINE = 288; // episode grid line: 180 thumb + 8 + 80 label + 20 gap
const COLS = 5;
const TAB_EDGE = 96; // px at 1920 wide: the focused season tab stays this far from both edges

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function tabKey(g: SeasonGroup, i: number): string {
  return i + ":" + g.title;
}

/** Season tabs of variable width, transform-scrolled; focusing a tab selects it at once (UX §3.5). */
function SeasonTabs(props: {
  groups: SeasonGroup[];
  selected: number;
  onSelect: (i: number) => void;
  down: () => string | undefined;
}) {
  const view = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const x = useRef(0);
  useLayoutEffect(() => {
    const v = view.current as HTMLDivElement;
    const tr = track.current as HTMLDivElement;
    const apply = (nx: number) => {
      const max = Math.max(0, tr.scrollWidth - v.clientWidth);
      x.current = Math.max(0, Math.min(nx, max));
      setTranslate(tr, x.current, 0);
      // edge fades: only on a side that has more tabs behind it
      v.classList.toggle("has-more-left", x.current > 1);
      v.classList.toggle("has-more-right", x.current < max - 1);
    };
    apply(x.current);
    return engine.registerScroller({
      el: v,
      axis: "x",
      reveal(target) {
        const left = offsetWithin(target, tr).left;
        // the focused tab keeps at least 96 px from both edges (it used to clip at them)
        const pad = TAB_EDGE * uiScale();
        if (left - x.current < pad) apply(left - pad);
        else if (left + target.offsetWidth - x.current > v.clientWidth - pad)
          apply(left + target.offsetWidth - v.clientWidth + pad);
      },
      by(n) {
        apply(x.current + n * 300 * uiScale());
      },
    });
  }, []);
  return (
    <FocusZone id="anime-seasons" kind="row" leave={["up", "down"]}>
      <div class="season-tabs" ref={view}>
        <div class="season-track" ref={track}>
          {props.groups.map((g, i) => (
            <Chip
              key={tabKey(g, i)}
              id={"a-tab-" + i}
              selected={i === props.selected}
              onFocus={() => props.onSelect(i)}
              onEnter={() => props.onSelect(i)}
              onKey={(k) => {
                const to = k === "down" ? props.down() : undefined;
                if (!to) return false;
                engine.focus(to);
                return true;
              }}
            >
              {seasonTabLabel(g)}
            </Chip>
          ))}
          <div class="season-end" />
        </div>
      </div>
    </FocusZone>
  );
}

/** Episodes of one season: 5 per line, only the lines near the viewport / the focus are mounted (hubs have 500+). */
function EpisodeGrid(props: {
  episodes: EpisodeRef[];
  current: string | null;
  scrollY: number;
  focusedIdx: number;
  onFocusIdx: (i: number) => void;
  onPlay: (ep: EpisodeRef) => void;
  /** the episode that takes focus when the grid mounts (the player came back to it) */
  focusPath?: string;
}) {
  const el = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(0);
  useLayoutEffect(() => {
    const g = el.current;
    const inner = g ? (g.closest(".page-inner") as HTMLElement | null) : null;
    if (g && inner) setTop(offsetWithin(g, inner).top);
  }, [props.episodes]);
  const line = LINE * uiScale();
  const total = Math.ceil(props.episodes.length / COLS);
  const first = Math.floor((props.scrollY - top) / line);
  const count = Math.ceil((typeof window !== "undefined" ? window.innerHeight : 1080) / line) + 1;
  const fl = props.focusedIdx < 0 ? first : Math.floor(props.focusedIdx / COLS);
  const lo = Math.max(0, Math.min(first, fl) - 3);
  const hi = Math.min(total - 1, Math.max(first + count, fl) + 4);
  const cells = [];
  for (let i = lo * COLS; i <= Math.min(props.episodes.length - 1, (hi + 1) * COLS - 1); i++) {
    const ep = props.episodes[i];
    cells.push(
      <div class="ep-cell" key={ep.path}>
        <EpisodeCard
          id={"a-ep-" + ep.path}
          number={ep.number}
          label={ep.label}
          watched={ep.watched}
          progressPct={ep.progressPct}
          filler={ep.filler}
          current={ep.path === props.current}
          autoFocus={!!props.focusPath && ep.path === props.focusPath}
          onFocus={() => props.onFocusIdx(i)}
          onEnter={() => props.onPlay(ep)}
        />
      </div>,
    );
  }
  return (
    <FocusZone id="anime-eps" kind="grid" leave={["up", "down"]}>
      <div class="ep-grid" ref={el}>
        {lo > 0 ? <div class="ep-spacer" style={{ height: (lo * LINE) / 16 + "rem" }} /> : null}
        {cells}
        {hi < total - 1 ? (
          <div class="ep-spacer" style={{ height: ((total - 1 - hi) * LINE) / 16 + "rem" }} />
        ) : null}
      </div>
    </FocusZone>
  );
}

export function Anime(props: { slug?: string; episodePath?: string }) {
  const slug = String(props.slug || "");
  const cached = pages[slug] && Date.now() - pages[slug].at < CACHE_MS ? pages[slug].data : null;
  const [data, setData] = useState<AnimeDetails | null>(cached);
  const [errCode, setErrCode] = useState<ErrorCode | null>(null);
  // AniList art: the cover for the poster, the banner (else the cover) for the backdrop; the site's thumbnail meanwhile
  const artQuery = data ? queryOfAnime(slug, data) : undefined;
  const cover = useArtImage(artQuery, "cover", data ? data.poster : undefined, true);
  const wide = useArtImage(artQuery, "wide", data ? data.poster : undefined, true);
  const place = places[slug];
  // the player came back with the episode to land on (Back from the next-episode card, an autoplay chain)
  const wantPath = props.episodePath ? String(props.episodePath) : "";
  const initLoc = cached && wantPath ? locateEpisode(cached, wantPath) : null;
  const [season, setSeason] = useState<number>(
    initLoc
      ? initLoc.season
      : place
        ? place.season
        : cached
          ? initialSeason(cached, primaryAction(cached, queuePathFor(cached.slug)))
          : 0,
  );
  const [scrollY, setScrollY] = useState(0);
  const [focusedIdx, setFocusedIdx] = useState(initLoc ? initLoc.index : place ? place.index : -1);
  const [focusPath, setFocusPath] = useState(initLoc ? wantPath : "");
  const [more, setMore] = useState(false);
  // «Отметить просмотренным» → «Выбрать серию»: OK on an episode offers to mark it instead of playing it
  const [picking, setPicking] = useState(false);
  const [longDesc, setLongDesc] = useState(false);
  const descEl = useRef<HTMLParagraphElement>(null);
  const alive = useRef(true);
  const seasonRef = useRef(season);
  seasonRef.current = season;
  const lastIdx = useRef<{ [season: number]: number }>(
    initLoc ? { [initLoc.season]: initLoc.index } : place ? { [place.season]: place.index } : {},
  );
  const userPickedSeason = useRef(!!place || !!initLoc);
  const focusDone = useRef(!!initLoc);

  const load = () => {
    setErrCode(null);
    call("anime", { slug }).then(
      (d) => {
        if (!alive.current) return;
        pages[slug] = { at: Date.now(), data: d };
        const loc = wantPath && !focusDone.current ? locateEpisode(d, wantPath) : null;
        if (loc) {
          focusDone.current = true;
          userPickedSeason.current = true;
          lastIdx.current[loc.season] = loc.index;
          setSeason(loc.season);
          setFocusedIdx(loc.index);
          setFocusPath(wantPath);
        }
        setData(d);
        if (!userPickedSeason.current) setSeason(initialSeason(d, primaryAction(d, queuePathFor(d.slug))));
      },
      (e) => {
        if (alive.current) setErrCode(isServiceError(e) ? e.code : "network");
      },
    );
  };

  useEffect(() => {
    alive.current = true;
    load();
    return () => {
      alive.current = false;
    };
  }, [slug]);

  const primary = useMemo(() => (data ? primaryAction(data, queuePathFor(data.slug)) : null), [data]);
  const groups = data ? data.seasons : [];
  const sIdx = Math.min(season, Math.max(0, groups.length - 1));
  const episodes = groups[sIdx] ? groups[sIdx].episodes : [];

  useLayoutEffect(() => {
    const p = descEl.current;
    setLongDesc(!!p && p.scrollHeight > p.clientHeight + 2);
  }, [data]);

  // CH+ / CH− switch the season from anywhere on the page
  useKeys((k) => {
    if ((k.key !== "chUp" && k.key !== "chDown") || groups.length < 2) return false;
    const n = Math.max(0, Math.min(groups.length - 1, seasonRef.current + (k.key === "chUp" ? 1 : -1)));
    userPickedSeason.current = true;
    setSeason(n);
    return true;
  });

  useBack(() => {
    setPicking(false);
    return true;
  }, picking);

  // picking starts from a dialog: by the time this runs the dialog is gone and has given the focus back to the
  // button, so the focus can go on to the episodes
  const toEpisodes = useRef<() => string | undefined>(() => undefined);
  useEffect(() => {
    if (!picking) return;
    const to = toEpisodes.current();
    if (to) engine.focus(to);
  }, [picking]);

  const play = (ep: EpisodeRef) => {
    if (!data) return;
    places[slug] = { season: sIdx, index: Math.max(0, episodes.indexOf(ep)) };
    nav.push("player", { path: ep.path, slug: data.slug || slug, title: data.title });
  };

  if (!data) {
    if (errCode)
      return (
        <ErrorState
          code={errCode}
          onRetry={load}
          onBack={() => nav.back()}
          onAction={errCode === "login_required" ? () => nav.push("login", {}) : undefined}
        />
      );
    return (
      <div class="anime">
        <PointerBack id="anime-back" />
        <div class="anime-loading">
          <div class="anime-poster anime-poster-sk" />
          <div class="anime-sk-info">
            <div class="sk-bar anime-sk-title" />
            <div class="sk-bar anime-sk-line" />
          </div>
        </div>
        <Skeleton kind="thumb" count={5} class="anime-sk-eps" />
      </div>
    );
  }

  const downTarget = (): string | undefined => {
    const eps = (groups[seasonRef.current] || { episodes: [] }).episodes;
    if (eps.length === 0) return undefined;
    const remembered = lastIdx.current[seasonRef.current];
    if (remembered !== undefined && eps[remembered]) return "a-ep-" + eps[remembered].path;
    const cur = primary && currentPath(primary);
    const hit = cur ? eps.filter((e) => e.path === cur)[0] : null;
    return "a-ep-" + (hit || eps[0]).path;
  };

  toEpisodes.current = downTarget;
  // one group has nothing to switch: no strip (an untitled single season used to show as an empty tab)
  const showTabs = groups.length > 1;

  // Down from the buttons goes to the selected season tab (a fresh move, so the anchor x restarts)
  const toTab = (k: string): boolean => {
    if (k !== "down" || groups.length === 0) return false;
    const to = showTabs ? "a-tab-" + Math.min(seasonRef.current, groups.length - 1) : downTarget();
    if (!to) return false;
    engine.focus(to);
    return true;
  };

  const mark = (choice: MarkChoice) => {
    setPicking(false);
    runMarking(data, choice).then((r) => {
      // after an error the site may hold more marks than were reported: read it again as well
      if (r.marked.length === 0 && !r.error) return;
      delete pages[slug]; // the next visit reads the site again
      if (!alive.current) return;
      setData((cur) => (cur ? withMarked(cur, r.marked) : cur));
      load();
    });
  };

  const openMarkMenu = () => {
    const close = openDialog({
      title: t("mark.title"),
      text: t("mark.menu.text"),
      stack: true,
      onClose: () => close(),
      actions: [
        {
          id: "all",
          label: hasFilms(data) ? t("mark.all_films") : t("mark.all"),
          onSelect: () => {
            close();
            mark({ kind: "all" });
          },
        },
        {
          id: "pick",
          label: t("mark.pick"),
          onSelect: () => {
            close();
            setPicking(true);
          },
        },
        { id: "cancel", label: t("common.cancel"), onSelect: () => close() },
      ],
    });
  };

  const pickEpisode = (ep: EpisodeRef) => {
    const g = groups[sIdx];
    const first = sIdx === 0 && episodes.indexOf(ep) === 0;
    const actions = [
      {
        id: "upto",
        label: first ? t("mark.this") : t("mark.upto"),
        onSelect: () => {
          close();
          mark(first ? { kind: "only", path: ep.path } : { kind: "upTo", path: ep.path });
        },
      },
    ];
    if (!first && !ep.watched)
      actions.push({
        id: "only",
        label: t("mark.only"),
        onSelect: () => {
          close();
          mark({ kind: "only", path: ep.path });
        },
      });
    actions.push({ id: "cancel", label: t("common.cancel"), onSelect: () => close() });
    const close = openDialog({
      title: showTabs && g ? seasonTabLabel(g) + t("player.subtitle_sep") + ep.label : ep.label,
      text: first ? undefined : t("mark.pick.text"),
      stack: true,
      onClose: () => close(),
      actions,
    });
  };

  const facts = factsLine(data);
  const label = primary ? primaryLabel(primary, data) : t("anime.play_first");

  return (
    <div class="anime">
      <Page class="anime-page" inset={54} onScroll={setScrollY}>
        <div class="anime-content">
          <div
            class={"anime-backdrop" + (wide.kind === "banner" ? " is-banner" : "")}
            style={bgImage(wide.src)}
          />
          <div class="anime-backdrop-scrim" />
          <header class="anime-header">
            <div
              class="anime-poster"
              style={
                cover.color && cover.kind
                  ? bgImage(cover.src) + ";background-color:" + cover.color
                  : bgImage(cover.src)
              }
            />
            <div class="anime-info">
              <h1 class="display anime-title">{data.title}</h1>
              {data.originalTitle ? <div class="body-lg anime-original">{data.originalTitle}</div> : null}
              {facts ? <div class="anime-facts">{facts}</div> : null}
              {data.genres.length ? (
                <div class="anime-genres">{data.genres.map(capitalize).join(", ")}</div>
              ) : null}
              {data.description ? (
                <p class="anime-desc" ref={descEl}>
                  {data.description}
                </p>
              ) : null}
              <FocusZone id="anime-actions" kind="row">
                <div class="anime-actions">
                  <Button
                    id="a-primary"
                    primary
                    autoFocus={!focusPath}
                    icon="play"
                    disabled={!primary || !primary.target}
                    onKey={toTab}
                    onEnter={() => {
                      if (primary && primary.target) play(primary.target.ep);
                    }}
                  >
                    {label}
                  </Button>
                  {longDesc ? (
                    <Button id="a-more" onKey={toTab} onEnter={() => setMore(true)}>
                      {t("anime.details")}
                    </Button>
                  ) : null}
                  {storage.isSignedIn() && groups.length > 0 ? (
                    <Button
                      id="a-mark"
                      icon={picking ? undefined : "check"}
                      onKey={toTab}
                      onEnter={picking ? () => setPicking(false) : openMarkMenu}
                    >
                      {picking ? t("mark.pick.cancel") : t("mark.title")}
                    </Button>
                  ) : null}
                </div>
              </FocusZone>
            </div>
          </header>
          {showTabs ? (
            <SeasonTabs
              groups={groups}
              selected={sIdx}
              onSelect={(i) => {
                userPickedSeason.current = true;
                if (i !== seasonRef.current) {
                  setSeason(i);
                  setFocusedIdx(-1);
                }
              }}
              down={downTarget}
            />
          ) : null}
          <EpisodeGrid
            key={sIdx}
            episodes={episodes}
            current={primary ? currentPath(primary) : null}
            focusPath={focusPath && episodes.some((e) => e.path === focusPath) ? focusPath : undefined}
            scrollY={scrollY}
            focusedIdx={focusedIdx}
            onFocusIdx={(i) => {
              lastIdx.current[seasonRef.current] = i;
              setFocusedIdx(i);
            }}
            onPlay={picking ? pickEpisode : play}
          />
        </div>
      </Page>
      <PointerBack id="anime-back" />
      {picking ? (
        <div class="anime-pick" role="status">
          {t("mark.pick.hint")}
        </div>
      ) : null}
      {more ? (
        <Dialog
          title={data.title}
          text={<div class="anime-desc-full">{data.description}</div>}
          onClose={() => setMore(false)}
          actions={[{ id: "close", label: t("common.close"), onSelect: () => setMore(false) }]}
        />
      ) : null}
    </div>
  );
}

/** the episode of this anime in the account's «На очереди» (the last Home data), if any */
function queuePathFor(slug: string): string | null {
  const home = storage.getHomeCache();
  if (!home) return null;
  for (const q of home.queue) if (q.slug === slug) return q.episodePath;
  return null;
}
