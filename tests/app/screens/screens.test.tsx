import "../setup";
import { render } from "preact";
import { act } from "preact/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../../../app/src/app";
import { engine } from "../../../app/src/focus/engine";
import { nav } from "../../../app/src/nav";
import { setTransport } from "../../../app/src/platform/bridge";
import { installKeys } from "../../../app/src/platform/keys";
import { storage } from "../../../app/src/platform/storage";
import { forgetCatalog } from "../../../app/src/screens/Catalog";
import { forgetSearch } from "../../../app/src/screens/Search";
import { voice } from "../../../app/src/platform/voice";
import { dialogLayer } from "../../../app/src/ui/overlay";
import type { AnimeDetails, CatalogPage, Home } from "../../../shared/types";

const wait = (ms = 10) => new Promise((r) => setTimeout(r, ms));
const KEYS: Record<string, number> = {
  up: 38,
  down: 40,
  left: 37,
  right: 39,
  enter: 13,
  back: 461,
  red: 403,
  green: 404,
  blue: 406,
};

async function press(name: keyof typeof KEYS) {
  await act(async () => {
    const e = new KeyboardEvent("keydown", { bubbles: true, cancelable: true });
    Object.defineProperty(e, "keyCode", { value: KEYS[name] });
    document.dispatchEvent(e);
    await wait(2);
  });
}
async function settle(ms = 25) {
  await act(async () => {
    await wait(ms);
  });
}
/** poll until `cond` holds (the engine settles focus on a timer, so a fixed wait is flaky) */
async function until(cond: () => boolean, ms = 1500) {
  const t0 = Date.now();
  while (!cond() && Date.now() - t0 < ms) await settle(10);
}
const focusIs = (id: string) => until(() => engine.current === id);

type Sent = { method: string; params: Record<string, unknown> };
let root: HTMLElement;
let off: () => void;
let sent: Sent[];
let replies: Record<string, (params: Record<string, unknown>) => unknown>;

const ok = (data: unknown) => ({ ok: true, data });

async function mount(screen: "home" | "search" | "catalog", focus?: string) {
  nav.reset(screen);
  await act(async () => {
    render(<App />, root);
    await wait(20);
  });
  await settle();
  if (focus) await focusIs(focus);
}

beforeEach(() => {
  localStorage.clear();
  forgetCatalog();
  forgetSearch();
  sent = [];
  replies = {};
  setTransport((method, params) => {
    sent.push({ method, params });
    const r = replies[method];
    return Promise.resolve(
      (r ? r(params) : { ok: false, code: "bad_request", message: "no reply" }) as never,
    );
  });
  document.body.innerHTML = '<div id="root"></div>';
  root = document.getElementById("root") as HTMLElement;
  off = installKeys(document);
});

afterEach(() => {
  vi.restoreAllMocks();
  dialogLayer.set(null);
  off();
  render(null, root);
  setTransport(null);
  nav.reset("home");
});

const text = (sel: string) => (root.querySelector(sel) as HTMLElement | null)?.textContent || "";
const ids = () => Array.from(root.querySelectorAll("[data-fid]")).map((e) => e.getAttribute("data-fid"));

const HOME: Home = {
  loggedIn: true,
  queue: [
    {
      slug: "jjk",
      title: "Магическая битва",
      episodePath: "jjk/season-1/episode-14.html",
      episodeLabel: "14 серия (1 сезон)",
      poster: "p",
      progressPct: 62,
      number: 14,
      season: 1,
    },
    {
      slug: "aot",
      title: "Атака титанов",
      episodePath: "aot/season-4/episode-3.html",
      episodeLabel: "3 серия (4 сезон)",
      poster: "p",
      progressPct: 30,
      number: 3,
    },
    {
      slug: "toradora",
      title: "ТораДора",
      episodePath: "toradora/episode-9.html",
      episodeLabel: "9 серия",
      poster: "p",
      progressPct: 0,
      number: 9,
    },
  ],
  newEpisodes: [
    {
      slug: "boruto",
      title: "Боруто",
      label: "293 серия",
      episodePath: "naruuto/season-3/episode-293.html",
      preview: "x",
    },
  ],
  recommendations: [{ slug: "bleach", title: "Блич", poster: "p" }],
};

describe("Home", () => {
  it("D1 rows: hero «Продолжить» focused, then continue / queue / new / recommendations", async () => {
    replies.home = () => ok(HOME);
    await mount("home");
    await focusIs("h-hero-play");
    expect(engine.current).toBe("h-hero-play");
    expect(text(".home-hero-title")).toBe("Магическая битва");
    const titles = Array.from(root.querySelectorAll(".row-title")).map((e) => e.textContent);
    expect(titles).toEqual(["Продолжить", "На очереди", "Новые серии", "Рекомендации"]);
    expect(ids()).toEqual(
      expect.arrayContaining([
        "h-hero-play",
        "h-hero-all",
        "h-c-aot",
        "h-q-toradora",
        "h-n-boruto",
        "h-r-bleach",
      ]),
    );
    expect(storage.getHomeCache()?.queue).toHaveLength(3); // the refreshed home is cached
  });

  it("OK on the hero plays the episode; «Все серии» opens the anime page", async () => {
    replies.home = () => ok(HOME);
    await mount("home", "h-hero-play");
    await press("enter");
    expect(nav.current()?.name).toBe("player");
    expect(nav.current()?.props).toEqual({
      path: "jjk/season-1/episode-14.html",
      slug: "jjk",
      title: "Магическая битва",
    });
    act(() => void nav.back());
    await settle();
    engine.focus("h-hero-all");
    await press("enter");
    expect(nav.current()?.name).toBe("anime");
    expect(nav.current()?.props).toEqual({ slug: "jjk" });
  });

  it("queue and new-episode tiles play (D5); recommendation tiles open the anime page", async () => {
    replies.home = () => ok(HOME);
    await mount("home");
    engine.focus("h-q-toradora");
    await press("enter");
    expect(nav.current()).toMatchObject({
      name: "player",
      props: { path: "toradora/episode-9.html", slug: "toradora", title: "ТораДора" },
    });
    act(() => void nav.back());
    await settle();
    engine.focus("h-n-boruto");
    await press("enter");
    expect(nav.current()).toMatchObject({
      name: "player",
      props: { path: "naruuto/season-3/episode-293.html" },
    });
    act(() => void nav.back());
    await settle();
    engine.focus("h-r-bleach");
    await press("enter");
    expect(nav.current()).toMatchObject({ name: "anime", props: { slug: "bleach" } });
  });

  it("without progress there is no hero: the first tile of the first row has the focus", async () => {
    replies.home = () => ok({ ...HOME, queue: [HOME.queue[2]] });
    await mount("home");
    expect(ids()).not.toContain("h-hero-play");
    await focusIs("h-q-toradora");
    expect(engine.current).toBe("h-q-toradora");
  });

  it("anonymous (D4): new episodes, recommendations and the sign-in call to action", async () => {
    replies.home = () => ok({ ...HOME, loggedIn: false, queue: [] });
    await mount("home");
    await focusIs("h-cta");
    expect(engine.current).toBe("h-cta");
    expect(text(".home-cta-text")).toBe("Войдите, чтобы видеть свои серии");
    const titles = Array.from(root.querySelectorAll(".row-title")).map((e) => e.textContent);
    expect(titles).toEqual(["Новые серии", "Рекомендации"]);
    await press("enter");
    expect(nav.current()?.name).toBe("login");
  });

  it("an account with an empty queue gets the card with a link to the catalogue (US-22)", async () => {
    replies.home = () => ok({ ...HOME, queue: [] });
    await mount("home");
    expect(text(".home-cta-text")).toContain("Здесь появятся начатые серии");
    await focusIs("h-cta");
    expect(engine.current).toBe("h-cta");
    await press("enter");
    expect(nav.current()?.name).toBe("catalog");
  });

  it("renders the cached home at once and keeps it when the refresh fails (US-17)", async () => {
    localStorage.setItem("jutsu.session", JSON.stringify({ cookies: [], login: "demo" }));
    storage.setHomeCache(HOME);
    replies.home = () => ({ ok: false, code: "network", message: "down" });
    await mount("home");
    expect(ids()).toContain("h-hero-play");
    expect(text(".home-banner-text")).toBe("Нет сети — показаны сохранённые данные");
    expect(ids()).toContain("h-retry");
    await focusIs("h-hero-play");
    expect(engine.current).toBe("h-hero-play");
  });

  it("no cache and no network: the error state with «Повторить»", async () => {
    replies.home = () => ({ ok: false, code: "network", message: "down" });
    await mount("home");
    expect(text(".error-title")).toBe("Нет связи с jut.su");
    await focusIs("err-primary");
    expect(engine.current).toBe("err-primary");
    replies.home = () => ok(HOME);
    await press("enter");
    await until(() => ids().indexOf("h-hero-play") >= 0);
    expect(ids()).toContain("h-hero-play");
  });

  it("a signed-out cache is not shown to an account", async () => {
    localStorage.setItem("jutsu.session", JSON.stringify({ cookies: [], login: "demo" }));
    storage.setHomeCache({ ...HOME, loggedIn: false });
    replies.home = () => new Promise(() => undefined) as never;
    await mount("home");
    expect(root.querySelector(".home-loading")).not.toBeNull();
  });
});

const ANIME: AnimeDetails = {
  slug: "aot",
  title: "Атака титанов",
  originalTitle: "Shingeki no Kyojin",
  poster: "p",
  description: "Описание",
  genres: ["драма"],
  years: "2013",
  ageRating: 18,
  ongoing: false,
  seasons: [
    {
      title: "1 сезон",
      season: 1,
      episodes: [1, 2, 3].map((n) => ({
        path: "aot/season-1/episode-" + n + ".html",
        number: n,
        season: 1,
        kind: "episode" as const,
        label: n + " серия",
        watched: n < 3,
      })),
    },
    {
      title: "2 сезон",
      season: 2,
      episodes: [1, 2].map((n) => ({
        path: "aot/season-2/episode-" + n + ".html",
        number: n,
        season: 2,
        kind: "episode" as const,
        label: n + " серия",
        watched: false,
      })),
    },
  ],
};

describe("Anime page", () => {
  it("primary button continues with the next episode; OK plays it; episodes open the player", async () => {
    replies.anime = () => ok(ANIME);
    nav.reset("home");
    replies.home = () => ok(HOME);
    await mount("home");
    act(() => nav.push("anime", { slug: "aot" }));
    await settle();
    await focusIs("a-primary");
    expect(engine.current).toBe("a-primary");
    expect(text("#root .btn-primary")).toBe("Продолжить · серия 3");
    expect(text(".anime-title")).toBe("Атака титанов");
    expect(text(".anime-original")).toBe("Shingeki no Kyojin");
    expect(text(".anime-facts")).toBe("2013 · 18+ · 5 серий");
    expect(root.querySelectorAll(".season-track .chip")).toHaveLength(2);
    expect(root.querySelectorAll(".ep-cell")).toHaveLength(3);
    expect(root.querySelectorAll(".ep .watched")).toHaveLength(2); // ✓ on the two watched episodes
    expect(root.querySelector(".is-current")?.textContent).toBe("3 серия");
    await press("enter");
    expect(nav.current()).toMatchObject({
      name: "player",
      props: { path: "aot/season-1/episode-3.html", slug: "aot", title: "Атака титанов" },
    });
    act(() => void nav.back());
    await settle();
    await focusIs("a-primary");
    expect(engine.current).toBe("a-primary"); // Back restores the focused control
    // Down from the button: the selected tab, then the next-to-watch episode
    await press("down");
    expect(engine.current).toBe("a-tab-0");
    await press("down");
    expect(engine.current).toBe("a-ep-aot/season-1/episode-3.html");
    await press("enter");
    expect(nav.current()?.props.path).toBe("aot/season-1/episode-3.html");
  });

  it("focusing a season tab selects it and shows its episodes", async () => {
    replies.anime = () => ok(ANIME);
    replies.home = () => ok(HOME);
    await mount("home");
    act(() => nav.push("anime", { slug: "aot" }));
    await settle();
    engine.focus("a-tab-1");
    await settle();
    expect(root.querySelector(".chip.is-selected")?.textContent).toBe("2 сезон");
    expect(ids()).toContain("a-ep-aot/season-2/episode-2.html");
    expect(ids()).not.toContain("a-ep-aot/season-1/episode-1.html");
  });

  it("an error opens the error state with «Повторить»", async () => {
    replies.anime = () => ({ ok: false, code: "not_found", message: "404" });
    replies.home = () => ok(HOME);
    await mount("home");
    act(() => nav.push("anime", { slug: "nope" }));
    await settle();
    expect(text(".error-title")).toBe("Не найдено");
    await focusIs("err-primary");
    expect(engine.current).toBe("err-primary");
  });
});

describe("Anime page, back from the player", () => {
  it("lands on the episode the player names (the next one after «Отмена») in its season tab", async () => {
    replies.anime = () => ok(ANIME);
    replies.home = () => ok(HOME);
    await mount("home");
    act(() => nav.push("anime", { slug: "aot", episodePath: "aot/season-2/episode-1.html" }));
    await settle();
    await focusIs("a-ep-aot/season-2/episode-1.html");
    expect(engine.current).toBe("a-ep-aot/season-2/episode-1.html");
    expect(root.querySelector(".chip.is-selected")?.textContent).toBe("2 сезон");
  });
});

describe("Search", () => {
  it("types with the on-screen keyboard, searches once after the pause and shows the results", async () => {
    const page = (slugs: string[]): CatalogPage => ({
      items: slugs.map((s) => ({ slug: s, title: s.toUpperCase(), poster: "p", year: 2004 })),
      page: 1,
      hasMore: false,
    });
    replies.search = () => ok(page(["bleeach"]));
    const avail = vi.spyOn(voice, "available").mockReturnValue(true); // the mic button exists
    await mount("search");
    expect(engine.current).toBe("s-input");
    const key = (label: string) =>
      Array.from(root.querySelectorAll<HTMLElement>(".kbd-key")).filter((e) => e.textContent === label)[0];
    for (const ch of ["Б", "Л", "И", "Ч"]) {
      await act(async () => {
        key(ch).click();
        await wait(2);
      });
    }
    expect(text(".field-value")).toBe("блич");
    expect(sent.filter((s) => s.method === "search")).toHaveLength(0); // debounce
    await act(async () => {
      await wait(560);
    });
    expect(sent.filter((s) => s.method === "search")).toEqual([
      { method: "search", params: expect.objectContaining({ query: "блич", page: 1 }) },
    ]);
    expect(ids()).toContain("s-r-bleeach");
    expect(text(".search-count")).toBe("Найдено: 1");
    // the mic key starts the system dictation; the dictated text replaces the query and searches at once
    replies.search = () => ok(page([]));
    const started: Array<{ onText: (t: string) => void; el: HTMLInputElement | null; ret?: string }> = [];
    const spy = vi.spyOn(voice, "start").mockImplementation((el, onText, onState, ret) => {
      started.push({ onText, el, ret });
      if (onState) onState("listening");
    });
    const stop = vi.spyOn(voice, "stop").mockImplementation(() => undefined);
    try {
      await act(async () => {
        engine.focus("s-mic");
        await wait(2);
      });
      await press("enter");
      expect(started).toHaveLength(1);
      expect(started[0].ret).toBe("s-mic");
      expect(started[0].el).toBe(root.querySelector(".voice-input"));
      expect(text(".search-status")).not.toBe(""); // the listening copy
      await act(async () => {
        started[0].onText("наруто");
        await wait(300);
      });
      expect(text(".field-value")).toBe("наруто");
      // «наруто»: the site finds nothing, the hub card is put first, and the focus goes to the results
      await until(() => ids().indexOf("s-r-naruuto") >= 0);
      expect(ids()).toContain("s-r-naruuto");
      await focusIs("s-r-naruuto");
      expect(engine.current).toBe("s-r-naruuto");
      await press("enter");
      expect(nav.current()).toMatchObject({ name: "anime", props: { slug: "naruuto" } });
    } finally {
      spy.mockRestore();
      stop.mockRestore();
    }
    avail.mockRestore();
  });
});

describe("Catalog", () => {
  it("loads the first page, a genre from the popup reloads from page 1 with that filter", async () => {
    const f = {
      genres: [
        { key: "comedy", label: "Комедия" },
        { key: "drama", label: "Драма" },
      ],
      types: [],
      years: [{ key: "2024", label: "2024" }],
      orders: [{ key: "rating", label: "По рейтингу" }],
    };
    replies.filters = () => ok(f);
    replies.catalog = (p) =>
      ok({
        items: [
          {
            slug: "x" + String(p.page) + String((p.genres as string[] | undefined) || ""),
            title: "T",
            poster: "p",
          },
        ],
        page: p.page,
        hasMore: false,
      });
    await mount("catalog");
    await focusIs("c-genre");
    expect(engine.current).toBe("c-genre");
    expect(sent.filter((s) => s.method === "catalog")[0].params).toMatchObject({ page: 1 });
    expect(text(".grid-footer")).toBe("Это всё");
    await press("enter"); // opens the «Жанр» popup
    expect(text(".dialog-title")).toBe("Жанр");
    await focusIs("fp-comedy");
    expect(engine.current).toBe("fp-comedy");
    await press("enter"); // toggles «Комедия»
    engine.focus("fp-done");
    await press("enter");
    await settle();
    const calls = sent.filter((s) => s.method === "catalog");
    expect(calls).toHaveLength(2);
    expect(calls[1].params).toMatchObject({ page: 1, genres: ["comedy"] });
    await focusIs("c-genre");
    expect(engine.current).toBe("c-genre"); // focus returns to the chip
    expect(text(".catalog-chips .chip.is-selected")).toBe("Жанр: Комедия");
    expect(ids()).toContain("c-reset");
  });
});

describe("Catalog offline", () => {
  it("initial focus is «Повторить», and «Сортировка» shows a value", async () => {
    replies.filters = () => ({ ok: false, code: "network", message: "x" });
    replies.catalog = () => ({ ok: false, code: "network", message: "x" });
    await mount("catalog");
    await focusIs("catalog-err-primary");
    expect(engine.current).toBe("catalog-err-primary");
    expect(text('[data-fid="c-order"]')).toBe("Сортировка: По умолчанию");
  });
});

describe("Search results", () => {
  it("Down on the last line of results stays in the results (never into the keyboard)", async () => {
    replies.search = () =>
      ok({
        items: [1, 2].map((n) => ({ slug: "r" + n, title: "R" + n, poster: "p" })),
        page: 1,
        hasMore: false,
      });
    await mount("search");
    await act(async () => {
      engine.focus("s-input");
      await wait(2);
    });
    const key = (label: string) =>
      Array.from(root.querySelectorAll<HTMLElement>(".kbd-key")).filter((e) => e.textContent === label)[0];
    for (const ch of ["Б", "Л"]) {
      await act(async () => {
        key(ch).click();
        await wait(2);
      });
    }
    await act(async () => {
      await wait(560);
    });
    await until(() => ids().indexOf("s-r-r1") >= 0);
    await act(async () => {
      engine.focus("s-r-r1");
      await wait(2);
    });
    await press("down");
    expect(engine.zoneOf(engine.current)).toBe("search-results");
  });

  it("the empty result shows one message, not two", async () => {
    replies.search = () => ok({ items: [], page: 1, hasMore: false });
    await mount("search");
    await act(async () => {
      engine.focus("s-input");
      await wait(2);
    });
    const key = (label: string) =>
      Array.from(root.querySelectorAll<HTMLElement>(".kbd-key")).filter((e) => e.textContent === label)[0];
    for (const ch of ["Б", "Л"]) {
      await act(async () => {
        key(ch).click();
        await wait(2);
      });
    }
    await act(async () => {
      await wait(560);
    });
    await until(() => text(".empty-note-title") !== "");
    expect(text(".empty-note-title")).toBe("Ничего не найдено");
    expect(text(".empty-note-text")).toBe("Проверьте написание или попробуйте другое название");
  });
});

const signIn = () => storage.setSession({ cookies: [], login: "demo" });
const callsOf = (method: string) => sent.filter((c) => c.method === method);

/** a one-group anime of `n` unwatched episodes under its own slug (the page caches by slug) */
function plainAnime(slug: string, n: number, groupTitle = ""): AnimeDetails {
  return {
    slug,
    title: "Тест " + slug,
    poster: "p",
    genres: [],
    ongoing: false,
    seasons: [
      {
        title: groupTitle,
        episodes: Array.from({ length: n }, (_x, i) => ({
          path: slug + "/episode-" + (i + 1) + ".html",
          number: i + 1,
          kind: "episode" as const,
          label: i + 1 + " серия",
          watched: false,
        })),
      },
    ],
  };
}

async function openAnime(slug: string) {
  replies.home = () => ok(HOME);
  await mount("home");
  act(() => nav.push("anime", { slug }));
  await settle();
  await focusIs("a-primary");
}

describe("Anime page, season tabs", () => {
  it("a single untitled group renders no tab strip; Down from the button lands on an episode", async () => {
    replies.anime = () => ok(plainAnime("tabs1", 3));
    await openAnime("tabs1");
    expect(root.querySelector(".season-tabs")).toBeNull();
    expect(ids()).not.toContain("a-tab-0");
    expect(root.querySelectorAll(".ep-cell")).toHaveLength(3);
    await press("down");
    await until(() => (engine.current || "").indexOf("a-ep-") === 0);
    expect(engine.current).toBe("a-ep-tabs1/episode-1.html");
  });

  it("two groups still render the tabs", async () => {
    replies.anime = () => ok({ ...ANIME, slug: "tabs2" });
    await openAnime("tabs2");
    expect(root.querySelector(".season-tabs")).not.toBeNull();
    expect(ids()).toEqual(expect.arrayContaining(["a-tab-0", "a-tab-1"]));
    await press("down");
    expect(engine.current).toBe("a-tab-0");
  });
});

describe("Anime page, «Отметить просмотренным»", () => {
  it("the button is there for an account and absent when anonymous", async () => {
    replies.anime = () => ok(plainAnime("mk0", 2));
    await openAnime("mk0");
    expect(ids()).not.toContain("a-mark");
    render(null, root);
    signIn();
    replies.anime = () => ok(plainAnime("mk0b", 2));
    await openAnime("mk0b");
    expect(ids()).toContain("a-mark");
    expect(text("#a-mark, [data-fid='a-mark']")).toBe("Отметить просмотренным");
  });

  it("«Все серии» marks everything on the site and the grid shows it", async () => {
    signIn();
    let done = false;
    replies.anime = () => {
      const d = plainAnime("mk1", 3);
      if (done) d.seasons[0].episodes.forEach((e) => (e.watched = true));
      return ok(d);
    };
    replies.markWatched = (params) => {
      done = true;
      return ok({ marked: params.paths, pointer: null });
    };
    await openAnime("mk1");
    expect(root.querySelectorAll(".ep.is-watched")).toHaveLength(0);
    engine.focus("a-mark");
    await press("enter");
    await focusIs("dlg-all");
    expect(text(".dialog-title")).toBe("Отметить просмотренным");
    expect(ids()).toEqual(expect.arrayContaining(["dlg-all", "dlg-pick", "dlg-cancel"]));
    await press("enter");
    await until(() => root.querySelectorAll(".ep.is-watched").length === 3);
    expect(root.querySelectorAll(".ep.is-watched")).toHaveLength(3);
    expect(callsOf("markWatched")).toHaveLength(1);
    expect(callsOf("markWatched")[0].params).toMatchObject({
      slug: "mk1",
      paths: ["mk1/episode-1.html", "mk1/episode-2.html", "mk1/episode-3.html"],
    });
  });

  it("a marking that failed reads the page again (the site may hold more than was reported)", async () => {
    signIn();
    replies.anime = () => ok(plainAnime("mk3", 3));
    replies.markWatched = () => ({ ok: false, code: "network", message: "timeout" });
    await openAnime("mk3");
    const before = callsOf("anime").length;
    engine.focus("a-mark");
    await press("enter");
    await focusIs("dlg-all");
    await press("enter");
    await until(() => text(".dialog-title") === "Не получилось отметить");
    expect(text(".dialog-title")).toBe("Не получилось отметить");
    await until(() => callsOf("anime").length > before);
    expect(callsOf("anime").length).toBe(before + 1);
  });

  it("a deep link closes the dialog that is open", async () => {
    signIn();
    replies.anime = (params) => ok(plainAnime(String(params.slug), 2));
    await openAnime("mk4");
    engine.focus("a-mark");
    await press("enter");
    await focusIs("dlg-all");
    await act(async () => {
      document.dispatchEvent(new CustomEvent("webOSRelaunch", { detail: { action: "anime", slug: "mk5" } }));
      await wait(5);
    });
    await until(() => nav.current()?.props.slug === "mk5");
    expect(dialogLayer.get()).toBeNull();
    expect(nav.current()?.props.slug).toBe("mk5");
    await until(() => (engine.current || "").indexOf("dlg-") !== 0);
    expect(engine.current || "").not.toMatch(/^dlg-/);
  });

  it("«Выбрать серию» enters pick mode: OK on an episode opens its dialog, Back leaves the mode", async () => {
    signIn();
    replies.anime = () => ok(plainAnime("mk2", 3));
    await openAnime("mk2");
    engine.focus("a-mark");
    await press("enter");
    await focusIs("dlg-all");
    await press("down");
    expect(engine.current).toBe("dlg-pick");
    await press("enter");
    await until(() => root.querySelector(".anime-pick") !== null);
    expect(root.querySelector(".anime-pick")).not.toBeNull();
    // the focus goes to the episodes by itself once the dialog is gone
    await until(() => (engine.current || "").indexOf("a-ep-") === 0);
    expect(engine.current).toMatch(/^a-ep-mk2\//);
    engine.focus("a-ep-mk2/episode-2.html");
    await focusIs("a-ep-mk2/episode-2.html");
    await press("enter");
    await focusIs("dlg-upto");
    expect(nav.current()?.name).toBe("anime");
    expect(ids()).toEqual(expect.arrayContaining(["dlg-upto", "dlg-only", "dlg-cancel"]));
    await press("back"); // closes the dialog, still picking
    await settle();
    expect(root.querySelector(".anime-pick")).not.toBeNull();
    expect(nav.current()?.name).toBe("anime");
    await press("back"); // leaves the pick mode
    await until(() => root.querySelector(".anime-pick") === null);
    expect(root.querySelector(".anime-pick")).toBeNull();
    expect(nav.current()?.name).toBe("anime");
    expect(callsOf("markWatched")).toHaveLength(0);
  });
});

describe("Home, «Просмотрено» on the blue key", () => {
  const REFRESHED: Home = { ...HOME, queue: [HOME.queue[1], HOME.queue[2]] };
  const JJK_ALL: AnimeDetails = {
    slug: "jjk",
    title: "Магическая битва",
    poster: "p",
    genres: [],
    ongoing: false,
    seasons: [
      {
        title: "",
        episodes: [13, 14].map((n) => ({
          path: "jjk/season-1/episode-" + n + ".html",
          number: n,
          kind: "episode" as const,
          label: n + " серия",
          watched: false,
        })),
      },
    ],
  };
  let marked: boolean;
  beforeEach(() => {
    signIn();
    marked = false;
    replies.home = () => ok(marked ? REFRESHED : HOME);
    replies.anime = () => ok(JJK_ALL);
    replies.markWatched = (params) => {
      marked = true;
      return ok({ marked: params.paths, pointer: null });
    };
  });

  it("the legend names «Просмотрено» on the hero and «Настройки» elsewhere; blue elsewhere opens Settings", async () => {
    await mount("home", "h-hero-play");
    await until(() => text(".hintbar").indexOf("Просмотрено") >= 0);
    expect(text(".hintbar")).toContain("Просмотрено");
    expect(text(".hintbar")).not.toContain("Настройки");
    engine.focus("h-r-bleach");
    await until(() => text(".hintbar").indexOf("Настройки") >= 0);
    expect(text(".hintbar")).toContain("Настройки");
    expect(text(".hintbar")).not.toContain("Просмотрено");
    await press("blue");
    expect(nav.current()?.name).toBe("settings");
  });

  it("colour keys do nothing behind an open dialog", async () => {
    await mount("home", "h-hero-play");
    await press("blue");
    await focusIs("dlg-this");
    for (const key of ["blue", "red", "green"] as const) {
      await press(key);
      expect(nav.current()?.name).toBe("home");
      expect(text(".dialog-title")).toBe("Магическая битва");
      expect(engine.current).toBe("dlg-this");
    }
  });

  it("blue on the hero opens the dialog titled with the anime; «Эту серию» sends one call with the tile's episode", async () => {
    await mount("home", "h-hero-play");
    await press("blue");
    await focusIs("dlg-this");
    expect(text(".dialog-title")).toBe("Магическая битва");
    expect(ids()).toEqual(expect.arrayContaining(["dlg-this", "dlg-all", "dlg-cancel"]));
    await press("enter");
    await until(() => text(".home-hero-title") === "Атака титанов");
    expect(callsOf("markWatched")).toHaveLength(1);
    expect(callsOf("markWatched")[0].params).toMatchObject({
      slug: "jjk",
      paths: ["jjk/season-1/episode-14.html"],
    });
    expect("following" in callsOf("markWatched")[0].params).toBe(false); // a one-episode stub: nothing follows
    expect(callsOf("anime")).toHaveLength(0);
    expect(ids()).not.toContain("h-c-jjk");
    expect(storage.getHomeCache()?.queue).toHaveLength(2);
  });

  it("«Весь сериал» reads the anime page first, marks its episodes and Home shows the refreshed queue", async () => {
    await mount("home", "h-hero-all");
    await press("blue");
    await focusIs("dlg-this");
    await press("down");
    expect(engine.current).toBe("dlg-all");
    await press("enter");
    await until(() => text(".home-hero-title") === "Атака титанов");
    const order = sent.map((c) => c.method);
    expect(callsOf("anime")[0].params).toMatchObject({ slug: "jjk" });
    expect(order.indexOf("anime")).toBeLessThan(order.indexOf("markWatched"));
    expect(callsOf("markWatched")[0].params).toMatchObject({
      slug: "jjk",
      paths: ["jjk/season-1/episode-13.html", "jjk/season-1/episode-14.html"],
      following: ["jjk/season-1/episode-14.html", null],
    });
    expect(text(".home-hero-title")).toBe("Атака титанов");
  });

  it("blue on a recommendation tile still opens Settings", async () => {
    await mount("home", "h-hero-play");
    engine.focus("h-r-bleach");
    await focusIs("h-r-bleach");
    await press("blue");
    expect(nav.current()?.name).toBe("settings");
    expect(dialogLayerTitle()).toBeNull();
  });
});

function dialogLayerTitle(): string | null {
  return dialogLayer.get() ? dialogLayer.get()!.title : null;
}
