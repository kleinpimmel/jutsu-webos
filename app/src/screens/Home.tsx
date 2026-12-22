import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { AnimeDetails, ErrorCode, Home as HomeData, QueueItem } from "../../../shared/types";
import { queryOfCard, useArtImage } from "../art";
import { FocusZone, engine } from "../focus";
import { t } from "../i18n/ru";
import { nav, onRefresh } from "../nav";
import { call, isServiceError } from "../platform/bridge";
import { storage } from "../platform/storage";
import { Button } from "../ui/Button";
import { PosterCard } from "../ui/Cards";
import { ErrorState } from "../ui/ErrorState";
import { Skeleton } from "../ui/Feedback";
import { useKeys } from "../ui/hooks";
import { Icon } from "../ui/Icon";
import { contextHints, dialogLayer, openDialog } from "../ui/overlay";
import { Page } from "../ui/Page";
import { Row } from "../ui/Row";
import {
  cacheMatches,
  composeHome,
  heroMeta,
  nearestByX,
  neighbourSlot,
  posterBySlug,
  uniqueIds,
} from "./home-model";
import type { HomeSlot } from "./home-model";
import { runMarking } from "./marking";
import { bgImage, revealByClass } from "./parts";
import "../styles/screens-home.css";

type ZoneEdge = (dir: "up" | "down" | "left" | "right", fromId: string) => string | undefined;

/**
 * Up/Down on Home walk the page's stops in page order (banner, hero, call to action, rows): the geometry would
 * jump from a row that is scrolled under the top bar straight onto the bar. The top bar is reached only from the
 * first stop (that edge falls through to the engine). The tile nearest in x to the current one is picked.
 */
function slotEdge(slots: HomeSlot[], i: number): ZoneEdge {
  return (dir, fromId) => {
    if (dir !== "up" && dir !== "down") return undefined;
    const to = neighbourSlot(slots, i, dir);
    if (!to) return undefined;
    const holder = document.querySelector(to.sel);
    const from = document.querySelector('[data-fid="' + fromId.replace(/"/g, '\\"') + '"]');
    if (!holder || !from) return undefined;
    const nodes = Array.prototype.slice.call(holder.querySelectorAll("[data-fid]")) as HTMLElement[];
    if (nodes.length === 0) return undefined;
    const fr = from.getBoundingClientRect();
    const k = nearestByX(
      nodes.map((n) => {
        const r = n.getBoundingClientRect();
        return r.left + r.width / 2;
      }),
      fr.left + fr.width / 2,
    );
    return nodes[k].getAttribute("data-fid") || undefined;
  };
}

const TILE = 216; // poster tile pitch
const WIDE = 416; // 16:9 card pitch

function play(path: string, slug: string, title: string): void {
  nav.push("player", { path, slug, title });
}

function Hero(props: { item: QueueItem; onEdge: ZoneEdge }) {
  const q = props.item;
  const reveal = revealByClass("home-hero");
  // the banner (else the cover) of the anime; the site's thumbnail until it loads
  const art = useArtImage({ slug: q.slug, title: q.title }, "wide", q.poster, true);
  const artClass = art.kind === "banner" ? " is-banner" : art.kind === "cover" ? " is-cover" : "";
  return (
    <section class="home-hero">
      <div
        class={"home-hero-art" + artClass}
        style={art.color && art.kind ? bgImage(art.src) + ";background-color:" + art.color : bgImage(art.src)}
      />
      <div class="home-hero-scrim" />
      <div class="home-hero-text">
        <h1 class="display home-hero-title">{q.title}</h1>
        <div class="body-lg home-hero-meta">{heroMeta(q)}</div>
        <div class="home-hero-progress">
          <div class="progress home-hero-bar">
            <div class="progress-fill" style={{ width: Math.min(100, q.progressPct) + "%" }} />
          </div>
          <span class="home-hero-pct">{q.progressPct + " %"}</span>
        </div>
        <FocusZone id="home-hero" kind="row" onEdge={props.onEdge}>
          <div class="home-hero-actions">
            <Button
              id="h-hero-play"
              primary
              autoFocus
              icon="play"
              revealEl={reveal}
              onEnter={() => play(q.episodePath, q.slug, q.title)}
            >
              {t("home.continue")}
            </Button>
            <Button id="h-hero-all" revealEl={reveal} onEnter={() => nav.push("anime", { slug: q.slug })}>
              {t("home.all_episodes")}
            </Button>
          </div>
        </FocusZone>
      </div>
    </section>
  );
}

/** The page data `runMarking` needs to finish just the episode a tile shows (no anime page is read for that). */
function tileAsAnime(q: QueueItem): AnimeDetails {
  return {
    slug: q.slug,
    title: q.title,
    poster: q.poster,
    genres: [],
    ongoing: false,
    seasons: [
      {
        title: "",
        episodes: [
          { path: q.episodePath, number: q.number, kind: "episode", label: q.episodeLabel, watched: false },
        ],
      },
    ],
  };
}

/** Reload policy: at most one request in flight, a manual refresh at most once per second. */
const MIN_RELOAD_MS = 1000;
const CLOUDFLARE_RETRY_MS = [60000, 120000, 300000];

export function Home() {
  const [data, setData] = useState<HomeData | null>(() => {
    const c = storage.getHomeCache();
    return cacheMatches(c, storage.isSignedIn()) ? c : null;
  });
  const [errCode, setErrCode] = useState<ErrorCode | null>(null);
  const alive = useRef(true);
  const busy = useRef(false);
  const lastLoad = useRef(0);
  const cfStep = useRef(0);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** `throttled`: the refresh key (at most one per second); «Повторить» and the auto retry are not */
  const load = (throttled: boolean) => {
    const now = Date.now();
    if (busy.current || (throttled && now - lastLoad.current < MIN_RELOAD_MS)) return;
    busy.current = true;
    lastLoad.current = now;
    call("home").then(
      (h) => {
        busy.current = false;
        if (!alive.current) return;
        storage.setHomeCache(h);
        cfStep.current = 0;
        setErrCode(null);
        setData(h);
      },
      (e) => {
        busy.current = false;
        if (!alive.current) return;
        setErrCode(isServiceError(e) ? e.code : "network");
      },
    );
  };

  useEffect(() => {
    alive.current = true;
    load(false);
    const off = onRefresh(() => load(true));
    return () => {
      alive.current = false;
      off();
      if (retryTimer.current) clearTimeout(retryTimer.current);
    };
  }, []);

  // US-19: a Cloudflare challenge retries on its own after 60 s, backing off to 5 min
  useEffect(() => {
    if (errCode !== "cloudflare") return undefined;
    const ms = CLOUDFLARE_RETRY_MS[Math.min(cfStep.current, CLOUDFLARE_RETRY_MS.length - 1)];
    cfStep.current++;
    retryTimer.current = setTimeout(() => load(false), ms);
    return () => {
      if (retryTimer.current) clearTimeout(retryTimer.current);
    };
  }, [errCode]);

  const rows = useMemo(() => (data ? composeHome(data) : null), [data]);
  const signIn = () => nav.push("login", {});

  // «Отметить просмотренным» from Home: the blue key on the hero or a «Продолжить» / «На очереди» tile (the legend
  // names it while such a tile has the focus; elsewhere blue stays «Настройки»)
  const tiles = useMemo(() => {
    const m: { [id: string]: QueueItem } = {};
    if (!rows) return m;
    if (rows.hero) m["h-hero-play"] = m["h-hero-all"] = rows.hero;
    uniqueIds(
      "h-c",
      rows.continueItems.map((q) => q.slug),
    ).forEach((id, i) => (m[id] = rows.continueItems[i]));
    uniqueIds(
      "h-q",
      rows.queueItems.map((q) => q.slug),
    ).forEach((id, i) => (m[id] = rows.queueItems[i]));
    return m;
  }, [rows]);
  // told by the focus engine, not by state: a re-render of the whole screen on every arrow press is too slow on a TV
  useEffect(() => {
    let shown = false;
    const apply = (id: string | null): void => {
      const on = !!(id && tiles[id]);
      if (on === shown) return;
      shown = on;
      contextHints.set(
        on
          ? [
              { color: "red", label: t("hint.red") },
              { color: "green", label: t("hint.green") },
              { color: "yellow", label: t("hint.yellow") },
              { color: "blue", label: t("mark.hint") },
            ]
          : null,
      );
    };
    apply(engine.current);
    const off = engine.onFocusChange(apply);
    return () => {
      off();
      if (shown) contextHints.set(null);
    };
  }, [tiles]);

  const markTile = (q: QueueItem, all: boolean) => {
    const run = all
      ? runMarking(() => call("anime", { slug: q.slug }), { kind: "all" })
      : runMarking(tileAsAnime(q), { kind: "only", path: q.episodePath }, true);
    run.then(() => {
      // the run read the front page whenever it reached the site: show what it found (also when it marked nothing)
      if (!alive.current) return;
      const c = storage.getHomeCache();
      if (cacheMatches(c, storage.isSignedIn())) setData(c);
      else load(false);
    });
  };
  useKeys((k) => {
    const q = engine.current ? tiles[engine.current] : undefined;
    if (k.key !== "blue" || !q || dialogLayer.get()) return false;
    const close = openDialog({
      title: q.title,
      text: q.episodeLabel,
      stack: true,
      onClose: () => close(),
      actions: [
        {
          id: "this",
          label: t("mark.this_episode"),
          onSelect: () => {
            close();
            markTile(q, false);
          },
        },
        {
          id: "all",
          label: t("mark.whole"),
          onSelect: () => {
            close();
            markTile(q, true);
          },
        },
        { id: "cancel", label: t("common.cancel"), onSelect: () => close() },
      ],
    });
    return true;
  });

  if (!rows) {
    if (errCode)
      return (
        <ErrorState
          code={errCode}
          onRetry={() => load(false)}
          onBack={() => nav.tab("settings")}
          backLabel={t("nav.settings")}
          onAction={errCode === "login_required" ? signIn : undefined}
        />
      );
    return (
      <div class="home home-loading">
        <Skeleton kind="wide" count={4} class="home-skeleton" />
        <Skeleton kind="poster" count={8} class="home-skeleton" />
      </div>
    );
  }

  // focus starts on the hero button, else on the first tile of the first row, else on the call to action
  const firstRow: "continue" | "queue" | "new" | "rec" | null = rows.hero
    ? null
    : rows.continueItems.length
      ? "continue"
      : rows.queueItems.length
        ? "queue"
        : rows.newEpisodes.length
          ? "new"
          : rows.recommendations.length
            ? "rec"
            : null;
  const hasCta = rows.anonymous || rows.emptyQueue;
  const ctaFirst = hasCta && !rows.hero;
  const cIds = uniqueIds(
    "h-c",
    rows.continueItems.map((q) => q.slug),
  );
  const qIds = uniqueIds(
    "h-q",
    rows.queueItems.map((q) => q.slug),
  );
  const nIds = uniqueIds(
    "h-n",
    rows.newEpisodes.map((n) => n.slug),
  );
  const rIds = uniqueIds(
    "h-r",
    rows.recommendations.map((r) => r.slug),
  );

  // the stops of the page in order, for Up/Down
  const stops: Array<{ key: string; sel: string }> = [];
  if (errCode) stops.push({ key: "banner", sel: ".home-banner" });
  if (rows.hero) stops.push({ key: "hero", sel: ".home-hero-actions" });
  if (hasCta) stops.push({ key: "cta", sel: ".home-cta-actions" });
  if (rows.continueItems.length) stops.push({ key: "continue", sel: ".home-row-continue" });
  if (rows.queueItems.length) stops.push({ key: "queue", sel: ".home-row-queue" });
  if (rows.newEpisodes.length) stops.push({ key: "new", sel: ".home-row-new" });
  if (rows.recommendations.length) stops.push({ key: "rec", sel: ".home-row-rec" });
  const slots: HomeSlot[] = stops.map((x) => ({ sel: x.sel }));
  const edgeOf = (key: string): ZoneEdge => {
    for (let i = 0; i < stops.length; i++) if (stops[i].key === key) return slotEdge(slots, i);
    return () => undefined;
  };

  const queueTile = (prefix: string, ids: string[], wide: boolean) => (q: QueueItem, i: number) => (
    <PosterCard
      id={ids[i]}
      title={q.title}
      poster={q.poster}
      art={{ slug: q.slug, title: q.title }}
      label={wide ? q.episodeLabel : t("anime.episode", { e: q.number })}
      progressPct={q.progressPct}
      wide={wide}
      class={wide ? "home-wide" : undefined}
      autoFocus={!ctaFirst && firstRow === prefix && i === 0}
      revealEl={revealByClass("home-row-" + prefix)}
      onEnter={() => play(q.episodePath, q.slug, q.title)}
    />
  );

  return (
    <Page mode="top" inset={16} class="home-page">
      <div class="home">
        {errCode ? (
          <div class="home-banner" role="alert">
            <Icon name={errCode === "network" ? "cloud-off" : "alert"} size={40} />
            <span class="home-banner-text">
              {errCode === "network"
                ? t("home.offline")
                : errCode === "cloudflare"
                  ? t("err.wait.title")
                  : t("row.failed")}
            </span>
            <FocusZone id="home-banner" kind="row" onEdge={edgeOf("banner")}>
              <Button id="h-retry" onEnter={() => load(false)}>
                {t("err.retry")}
              </Button>
            </FocusZone>
          </div>
        ) : null}

        {rows.hero ? <Hero item={rows.hero} onEdge={edgeOf("hero")} /> : null}

        {hasCta ? (
          <section class="home-cta home-row-cta">
            <p class="home-cta-text">{rows.anonymous ? t("home.signin_cta") : t("home.empty_card")}</p>
            <FocusZone id="home-cta" kind="row" onEdge={edgeOf("cta")}>
              <div class="home-cta-actions">
                <Button
                  id="h-cta"
                  primary
                  autoFocus={ctaFirst}
                  revealEl={revealByClass("home-row-cta")}
                  onEnter={rows.anonymous ? signIn : () => nav.tab("catalog")}
                >
                  {rows.anonymous ? t("settings.login") : t("home.to_catalog")}
                </Button>
              </div>
            </FocusZone>
          </section>
        ) : null}

        {rows.continueItems.length ? (
          <Row
            id="home-continue"
            zone={{ onEdge: edgeOf("continue") }}
            class="home-row-continue"
            title={t("home.continue")}
            items={rows.continueItems}
            itemWidth={WIDE}
            getKey={(_q, i) => cIds[i]}
            renderItem={queueTile("continue", cIds, true)}
          />
        ) : null}

        {rows.queueItems.length ? (
          <Row
            id="home-queue"
            zone={{ onEdge: edgeOf("queue") }}
            class="home-row-queue"
            title={t("home.queue")}
            items={rows.queueItems}
            itemWidth={TILE}
            getKey={(_q, i) => qIds[i]}
            renderItem={queueTile("queue", qIds, false)}
          />
        ) : null}

        {rows.newEpisodes.length ? (
          <Row
            id="home-new"
            zone={{ onEdge: edgeOf("new") }}
            class="home-row-new"
            title={t("home.new")}
            items={rows.newEpisodes}
            itemWidth={WIDE}
            getKey={(_n, i) => nIds[i]}
            renderItem={(n, i) => (
              <PosterCard
                id={nIds[i]}
                title={n.title}
                poster={n.preview || posterBySlug(n.slug)}
                label={n.label}
                badge={t("home.badge_new")}
                wide
                class="home-wide"
                autoFocus={!ctaFirst && firstRow === "new" && i === 0}
                revealEl={revealByClass("home-row-new")}
                onEnter={() => play(n.episodePath, n.slug, n.title)}
              />
            )}
          />
        ) : null}

        {rows.recommendations.length ? (
          <Row
            id="home-rec"
            zone={{ onEdge: edgeOf("rec") }}
            class="home-row-rec"
            title={t("home.recommendations")}
            items={rows.recommendations}
            itemWidth={TILE}
            getKey={(_r, i) => rIds[i]}
            renderItem={(r, i) => (
              <PosterCard
                id={rIds[i]}
                title={r.title}
                poster={r.poster}
                art={queryOfCard(r)}
                autoFocus={!ctaFirst && firstRow === "rec" && i === 0}
                revealEl={revealByClass("home-row-rec")}
                onEnter={() => nav.push("anime", { slug: r.slug })}
              />
            )}
          />
        ) : null}
      </div>
    </Page>
  );
}
