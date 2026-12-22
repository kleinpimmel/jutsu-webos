// markWatched against a small model of the site: a tile that follows the episode finished last, the tile's own
// «Просмотрено» that acts only on the episode the tile shows, and the player's «viewed» save and end mark.
import { describe, expect, it } from "vitest";
import { MARK_BUDGET_MS, MARK_MAX_PATHS } from "../../shared/api";
import type { Session } from "../../shared/types";
import { createHandlers } from "../../service/src/handlers";
import { JutsuClient } from "../../service/src/jutsu";
import { encodeCp1251 } from "../../service/src/net/cp1251";
import { HttpError } from "../../service/src/net/http";
import type { RequestOptions, Response } from "../../service/src/net/http";
import { Throttle } from "../../service/src/net/throttle";

const UA = "TestTV/1.0";
const SLUG = "show";
const CATEGORY = "637";
const HOME_HASH = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const PAGE_HASH = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const SESSION: Session = {
  cookies: [
    { name: "dle_user_id", value: "42", domain: ".jut.su", path: "/" },
    { name: "dle_password", value: "x", domain: ".jut.su", path: "/" },
  ],
  login: "me",
};

const path = (n: number): string => SLUG + "/episode-" + n + ".html";
const id = (n: number): string => String(100 + n);

interface SiteState {
  /** episodes 1..count */
  count: number;
  /** the episode the tile shows, null = no tile */
  tile: number | null;
  /** with no tile: the episode the account's record of the anime names (a finished last episode) */
  record?: number;
  finished: { [n: number]: boolean };
  /** saved position of a started episode */
  started: { [n: number]: number };
  anonymous?: boolean;
  /** the ajax endpoints refuse this hash once */
  refuseHomeHashOnce?: boolean;
  /** every request advances the fake clock by this much */
  msPerRequest?: number;
  /** episodes whose page has no player ids (Jutsu+) */
  gated?: { [n: number]: boolean };
  /** the page of this episode does not load (the network is gone) */
  offlinePage?: number;
}

function site(state: SiteState) {
  const log: string[] = [];
  let t = 1_000_000;
  const numberOf = (pviewId: string): number => parseInt(pviewId, 10) - 100;
  const next = (n: number): number | null => (n < state.count ? n + 1 : null);
  const home = (): string => {
    const tile =
      state.tile === null
        ? ""
        : '<div class="anime_next_block">\n<a href="https://jut.su/' +
          path(state.tile) +
          '" class="anime_next_block_link">' +
          '<div class="all_anime_title aat_ep anime_next_image" style="background: url(\'https://gen.jut.su/x.jpg\') no-repeat;"></div>' +
          '<div class="anime_next_title" title="Show">Show</div><div class="anime_next_episode" title="' +
          state.tile +
          ' серия">' +
          state.tile +
          ' серия</div><div class="anime_next_line_action_in" indabid="' +
          id(state.tile) +
          '" indabcat="' +
          CATEGORY +
          '"></div><span class="a_dur_line a_dur_line_next" style="display: none; "><span style="width: 0%; "></span></span></a>\n</div>';
    return (
      "<html><script>var dle_login_hash = '" +
      (state.anonymous ? "" : "cccccccc") +
      "';\nvar the_login_hash = '" +
      (state.anonymous ? "" : HOME_HASH) +
      '\';</script><h1 class="anime_next_main_title">На очереди</h1><div class="anime_next_all">' +
      tile +
      "</div></html>"
    );
  };
  const episodePage = (n: number): string =>
    "<html><script>var dle_login_hash = 'cccccccc';</script>" +
    (state.gated && state.gated[n]
      ? '<div class="tab_need_plus"></div>'
      : '<script>var the_login_hash = "' +
        PAGE_HASH +
        '"; pview_id = "' +
        id(n) +
        '"; pview_category = "' +
        CATEGORY +
        '"; this_video_duration = 1428;' +
        (state.started[n] ? " episode_logged_start = " + state.started[n] + ";" : "") +
        "</script>") +
    "</html>";
  const params = (s: string): { [k: string]: string } => {
    const out: { [k: string]: string } = {};
    for (const kv of s.split("&")) if (kv) out[kv.split("=")[0]] = decodeURIComponent(kv.split("=")[1] || "");
    return out;
  };

  const request = async (opts: RequestOptions): Promise<Response> => {
    t += state.msPerRequest || 0;
    const u = opts.url.replace("https://jut.su", "");
    const method = opts.method || "GET";
    let body = "not found";
    let status = 404;
    const ep = /^\/show\/episode-(\d+)\.html$/.exec(u);
    if (u === "/" && method === "GET") {
      log.push("home");
      status = 200;
      body = home();
    } else if (ep) {
      log.push("page " + ep[1]);
      if (state.offlinePage === parseInt(ep[1], 10))
        throw new HttpError("network", "offline", { retryable: false });
      status = 200;
      body = episodePage(parseInt(ep[1], 10));
    } else if (u.indexOf("/engine/ajax/previously_viewed_time.php?") === 0) {
      // the plain position save: the tile moves onto the episode as well (seen live)
      const q = params(u.split("?")[1]);
      const n = numberOf(q.pview_id);
      status = 200;
      if (q.the_login_hash !== PAGE_HASH || q.mark_as_viewed !== "no" || q.mark_as_restart !== "no")
        body = "Error";
      else {
        log.push("time " + n + " @" + q.pview_id_seconds);
        state.started[n] = parseInt(q.pview_id_seconds, 10);
        state.tile = n;
        body = "ok";
      }
    } else if (u.indexOf("/engine/ajax/previously_viewed.php?") === 0) {
      const q = params(u.split("?")[1]);
      const n = numberOf(q.pview_id);
      status = 200;
      if (q.the_login_hash !== PAGE_HASH) body = "Error";
      else if (q.mark_as_restart === "yes") {
        log.push("end " + n);
        state.finished[n] = true;
        delete state.started[n];
        state.tile = next(n);
        body = "ok";
      } else if (q.mark_as_viewed === "yes") {
        log.push("viewed " + n + " @" + q.pview_id_seconds);
        delete state.finished[n];
        state.started[n] = parseInt(q.pview_id_seconds, 10);
        state.tile = n;
        body = "ok";
      } else body = "Error";
    } else if (u === "/engine/ajax/anime_next_action.php" && method === "POST") {
      const q = params(typeof opts.body === "string" ? opts.body : "");
      const n = numberOf(q.pview_id);
      status = 200;
      if (state.refuseHomeHashOnce) {
        state.refuseHomeHashOnce = false;
        log.push("tile refused");
        body = "Error";
      } else if (q.the_login_hash !== HOME_HASH || q.an_action !== "watched") body = "Error";
      else {
        const acts = state.tile === n;
        log.push((acts ? "tile " : "tile-ignored ") + n);
        if (acts) {
          state.finished[n] = true;
          delete state.started[n];
          state.tile = next(n);
          if (state.tile === null) state.record = n;
        }
        // a request that is not for the tile's episode changes nothing and is answered with the tile as it is; with
        // no tile, with the episode the record names (seen live: a finished anime answers with its last episode)
        const named = state.tile !== null ? state.tile : acts ? null : state.record;
        if (named === undefined) throw new Error("the fake site has no proven answer for this state");
        body =
          named === null
            ? "okend"
            : "oknext" +
              id(named) +
              "|Show|" +
              named +
              " серия|https://jut.su/" +
              path(named) +
              "|" +
              (state.started[named] ? "50" : "");
      }
    }
    return {
      status,
      headers: { "content-type": "text/html; charset=windows-1251" },
      body: encodeCp1251(body),
      url: opts.url,
      setCookies: [],
    };
  };
  const logs: string[] = [];
  const h = createHandlers({
    makeClient: (s, ua) =>
      new JutsuClient(s, ua, {
        request,
        throttle: new Throttle(0),
        sleep: () => Promise.resolve(),
        backoffMs: 0,
      }),
    now: () => t,
    log: (l) => logs.push(l),
  });
  return { h, log, logs, state };
}

const fresh = (over: Partial<SiteState> = {}): SiteState => ({
  count: 6,
  tile: null,
  finished: {},
  started: {},
  ...over,
});
const base = { slug: SLUG, session: SESSION, ua: UA };
const finishedList = (s: SiteState): number[] =>
  Object.keys(s.finished)
    .map(Number)
    .sort((a, b) => a - b);

describe("markWatched: the tile's own episode", () => {
  it("is finished with one «Просмотрено» each, following the episode the site names next", async () => {
    const s = site(fresh({ tile: 2, finished: { 1: true } }));
    const r = await s.h.markWatched({
      ...base,
      paths: [path(2), path(3), path(4)],
      following: [path(3), path(4), path(5)],
      pointer: { path: path(2), pviewId: id(2), category: CATEGORY },
    });
    expect(r).toMatchObject({
      ok: true,
      data: {
        marked: [path(2), path(3), path(4)],
        pointer: { path: path(5), pviewId: id(5), category: CATEGORY },
      },
    });
    // one front page for the hash, then nothing but the tile's button: no episode page is read
    expect(s.log).toEqual(["home", "tile 2", "tile 3", "tile 4"]);
    expect(finishedList(s.state)).toEqual([1, 2, 3, 4]);
    expect(s.state.tile).toBe(5);
  });

  it("the last episode answers «okend»: no tile is left", async () => {
    const s = site(fresh({ count: 3, tile: 3, finished: { 1: true, 2: true }, started: { 3: 900 } }));
    const r = await s.h.markWatched({
      ...base,
      paths: [path(3)],
      following: [null],
      pointer: { path: path(3), pviewId: id(3), category: CATEGORY },
    });
    expect(r).toMatchObject({ ok: true, data: { marked: [path(3)], pointer: null } });
    expect(s.log).toEqual(["home", "tile 3"]);
    expect(s.state.tile).toBeNull();
    expect(finishedList(s.state)).toEqual([1, 2, 3]);
  });

  it("without a pointer the front page is read for the tile; without `following` the answer is taken as it comes", async () => {
    const s = site(fresh({ tile: 1 }));
    const r = await s.h.markWatched({ ...base, paths: [path(1), path(2)] });
    expect(r).toMatchObject({ ok: true, data: { marked: [path(1), path(2)] } });
    expect(s.log).toEqual(["home", "tile 1", "tile 2"]);
  });

  it("a hash the site no longer takes is read again once", async () => {
    const s = site(fresh({ tile: 1, refuseHomeHashOnce: true }));
    const r = await s.h.markWatched({ ...base, paths: [path(1)], following: [path(2)] });
    expect(r).toMatchObject({ ok: true, data: { marked: [path(1)] } });
    expect(s.log).toEqual(["home", "tile refused", "home", "tile 1"]);
  });
});

describe("markWatched: a tile that is not where the caller says", () => {
  // the site answers such a request with the tile as it is and changes nothing: only the episode order tells
  it("on another episode: the answer does not name the following episode, so ours is finished directly", async () => {
    const s = site(fresh({ tile: 4, finished: { 1: true, 3: true } }));
    const r = await s.h.markWatched({
      ...base,
      paths: [path(2)],
      following: [path(3)],
      pointer: { path: path(2), pviewId: id(2), category: CATEGORY },
    });
    expect(r).toMatchObject({ ok: true, data: { marked: [path(2)] } });
    expect(s.log).toEqual(["home", "tile-ignored 2", "page 2", "viewed 2 @1427", "end 2"]);
    expect(finishedList(s.state)).toEqual([1, 2, 3]);
    expect(r.ok && "pointer" in r.data).toBe(false); // the direct mark moved the tile: not known any more
  });

  it("gone (a finished anime answers with its last episode): finished directly", async () => {
    const s = site(fresh({ count: 6, tile: null, record: 6, finished: { 1: true, 6: true } }));
    const r = await s.h.markWatched({
      ...base,
      paths: [path(2)],
      following: [path(3)],
      pointer: { path: path(2), pviewId: id(2), category: CATEGORY },
    });
    expect(r).toMatchObject({ ok: true, data: { marked: [path(2)] } });
    expect(s.log).toEqual(["home", "tile-ignored 2", "page 2", "viewed 2 @1427", "end 2"]);
  });

  it("the last episode of the page, but the site names an episode: finished directly", async () => {
    const s = site(fresh({ count: 3, tile: 2, finished: { 1: true } }));
    const r = await s.h.markWatched({
      ...base,
      paths: [path(3)],
      following: [null],
      pointer: { path: path(3), pviewId: id(3), category: CATEGORY },
    });
    expect(r).toMatchObject({ ok: true, data: { marked: [path(3)] } });
    expect(s.log).toEqual(["home", "tile-ignored 3", "page 3", "viewed 3 @1427", "end 3"]);
    expect(s.state.tile).toBeNull();
  });

  it("«okend» although the page lists a following episode: the episode is finished again directly (harmless)", async () => {
    // the site's own list ends at 3; the caller's page names a fourth
    const s = site(fresh({ count: 3, tile: 3, finished: { 1: true, 2: true } }));
    const r = await s.h.markWatched({
      ...base,
      paths: [path(3)],
      following: [path(4)],
      pointer: { path: path(3), pviewId: id(3), category: CATEGORY },
    });
    expect(r).toMatchObject({ ok: true, data: { marked: [path(3)] } });
    expect(s.log).toEqual(["home", "tile 3", "page 3", "viewed 3 @1427", "end 3"]);
    expect(finishedList(s.state)).toEqual([1, 2, 3]);
    expect(s.state.tile).toBeNull();
  });

  it("a tile the site left on the same episode is not counted as finished by it", async () => {
    // the caller's ids are for another category: the site's tile (episode 2) does not move
    const s = site(fresh({ tile: 2, finished: { 1: true } }));
    const r = await s.h.markWatched({
      ...base,
      paths: [path(2)],
      pointer: { path: path(2), pviewId: id(5), category: CATEGORY },
    });
    expect(r).toMatchObject({ ok: true, data: { marked: [path(2)] } });
    expect(s.log).toEqual(["home", "tile-ignored 5", "page 2", "viewed 2 @1427", "end 2"]);
  });
});

describe("markWatched: an episode that is not the tile's", () => {
  it("gets the player's «viewed» save and end mark, then the tile is read again and followed", async () => {
    const s = site(fresh({ tile: null }));
    const r = await s.h.markWatched({ ...base, paths: [path(1), path(2), path(3)], pointer: null });
    expect(r).toMatchObject({
      ok: true,
      data: { marked: [path(1), path(2), path(3)], pointer: { path: path(4) } },
    });
    expect(s.log).toEqual(["page 1", "viewed 1 @1427", "end 1", "home", "tile 2", "tile 3"]);
    expect(finishedList(s.state)).toEqual([1, 2, 3]);
  });

  it("an older episode moves the tile behind it; the reply says the tile is not known", async () => {
    const s = site(fresh({ tile: 5, finished: { 1: true, 3: true, 4: true } }));
    const r = await s.h.markWatched({
      ...base,
      paths: [path(2)],
      pointer: { path: path(5), pviewId: id(5), category: CATEGORY },
    });
    expect(r.ok && r.data.marked).toEqual([path(2)]);
    expect(r.ok && "pointer" in r.data).toBe(false);
    expect(s.state.tile).toBe(3); // what settle repairs
  });

  it("a Jutsu+ page has no ids: gated, nothing sent", async () => {
    const s = site(fresh({ gated: { 1: true } }));
    const r = await s.h.markWatched({ ...base, paths: [path(1)], pointer: null });
    expect(r).toMatchObject({ ok: false, code: "gated" });
    expect(s.log).toEqual(["page 1"]);
  });

  it("an anonymous session: login_required", async () => {
    const s = site(fresh({ anonymous: true }));
    expect(await s.h.markWatched({ ...base, paths: [path(1)] })).toMatchObject({
      ok: false,
      code: "login_required",
    });
  });
});

describe("markWatched: settle", () => {
  it("end: a watched episode is finished once more, which puts the tile behind it", async () => {
    const s = site(fresh({ tile: 3, finished: { 1: true, 2: true, 3: true, 4: true } }));
    const r = await s.h.markWatched({ ...base, paths: [], settle: { path: path(4), mode: "end" } });
    expect(r).toMatchObject({ ok: true, data: { marked: [], settled: true } });
    // the player's pair, never the end mark alone: the site resets another episode's saved position after that
    expect(s.log).toEqual(["page 4", "viewed 4 @1427", "end 4"]);
    expect(s.state.tile).toBe(5);
  });

  it("end: no end mark is ever sent without the viewed save of the same episode right before it", async () => {
    const s = site(fresh({ count: 12, tile: 2, finished: { 3: true, 4: true, 9: true } }));
    await s.h.markWatched({
      ...base,
      paths: [path(1), path(2), path(5)],
      following: [path(2), path(3), path(6)],
      settle: { path: path(9), mode: "end" },
    });
    s.log.forEach((line, i) => {
      const m = /^end (\d+)$/.exec(line);
      if (m) expect(s.log[i - 1]).toMatch(new RegExp("^viewed " + m[1] + " @"));
    });
    expect(s.log.filter((l) => /^end /.test(l)).length).toBeGreaterThan(0);
  });

  it("resume: the save the player would send at the saved position puts the tile back on a started episode", async () => {
    const s = site(fresh({ tile: 3, finished: { 2: true }, started: { 5: 512 } }));
    const r = await s.h.markWatched({ ...base, paths: [], settle: { path: path(5), mode: "resume" } });
    expect(r).toMatchObject({ ok: true, data: { marked: [], settled: true } });
    expect(s.log).toEqual(["page 5", "viewed 5 @512"]);
    expect(s.state.tile).toBe(5);
  });

  it("resume below 74 s: the plain position save, as the player sends it there", async () => {
    const s = site(fresh({ tile: 3, finished: { 2: true }, started: { 5: 40 } }));
    const r = await s.h.markWatched({ ...base, paths: [], settle: { path: path(5), mode: "resume" } });
    expect(r).toMatchObject({ ok: true, data: { marked: [], settled: true } });
    expect(s.log).toEqual(["page 5", "time 5 @40"]);
    expect(s.state.tile).toBe(5);
  });

  it("resume without a saved position (or one the player never saves) sends nothing", async () => {
    const s = site(fresh({ tile: 3 }));
    const r = await s.h.markWatched({ ...base, paths: [], settle: { path: path(5), mode: "resume" } });
    expect(r).toMatchObject({ ok: true, data: { settled: false } });
    expect(s.log).toEqual(["page 5"]);
    expect(s.state.tile).toBe(3);
    const early = site(fresh({ tile: 3, started: { 5: 9 } }));
    const r2 = await early.h.markWatched({ ...base, paths: [], settle: { path: path(5), mode: "resume" } });
    expect(r2).toMatchObject({ ok: true, data: { settled: false } });
    expect(early.log).toEqual(["page 5"]);
  });

  it("runs after the episodes of the same call, and only when all of them were finished", async () => {
    const s = site(fresh({ tile: null, finished: { 3: true } }));
    const r = await s.h.markWatched({
      ...base,
      paths: [path(1)],
      pointer: null,
      settle: { path: path(3), mode: "end" },
    });
    expect(r).toMatchObject({ ok: true, data: { marked: [path(1)], settled: true } });
    expect(s.log).toEqual(["page 1", "viewed 1 @1427", "end 1", "page 3", "viewed 3 @1427", "end 3"]);
    expect(s.state.tile).toBe(4);
  });
});

describe("markWatched: limits and input", () => {
  it("stops starting new episodes after the time budget and reports what it finished", async () => {
    const per = MARK_BUDGET_MS / 3;
    const s = site(fresh({ count: 12, tile: 1, msPerRequest: per }));
    const paths = [1, 2, 3, 4, 5, 6].map(path);
    const r = await s.h.markWatched({ ...base, paths });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // home + three tile requests use up the budget; the fourth episode is not started
    expect(r.data.marked.length).toBeGreaterThan(0);
    expect(r.data.marked.length).toBeLessThan(paths.length);
    expect(r.data.marked).toEqual(paths.slice(0, r.data.marked.length));
    expect(r.data.pointer).toMatchObject({ path: path(r.data.marked.length + 1) });
    // settle waits for the call that finishes the list
    const again = await s.h.markWatched({
      ...base,
      paths: paths.slice(r.data.marked.length),
      pointer: r.data.pointer,
      settle: { path: path(1), mode: "end" },
    });
    expect(again.ok && again.data.settled).toBeUndefined();
  });

  it("always finishes at least one episode per call", async () => {
    const s = site(fresh({ tile: null, msPerRequest: MARK_BUDGET_MS * 2 }));
    const r = await s.h.markWatched({ ...base, paths: [path(1), path(2)], pointer: null });
    expect(r.ok && r.data.marked).toEqual([path(1)]);
  });

  it("refuses more paths than one call takes, foreign paths and a bad slug", async () => {
    const s = site(fresh());
    const many = Array.from({ length: MARK_MAX_PATHS + 1 }, (_x, i) => path(i + 1));
    expect(await s.h.markWatched({ ...base, paths: many })).toMatchObject({ ok: false, code: "bad_request" });
    expect(await s.h.markWatched({ ...base, paths: ["other/episode-1.html"] })).toMatchObject({
      ok: false,
      code: "bad_request",
    });
    expect(await s.h.markWatched({ ...base, paths: ["../x"] })).toMatchObject({
      ok: false,
      code: "bad_request",
    });
    // only episode paths of the slug: nothing that a server could resolve to another anime
    for (const sneaky of [
      "show/%2e%2e/other/episode-1.html",
      "show/other/episode-1.html",
      "show/",
      "show/episode-1.html/x",
    ])
      expect(await s.h.markWatched({ ...base, paths: [sneaky] })).toMatchObject({
        ok: false,
        code: "bad_request",
      });
    expect(
      await s.h.markWatched({
        ...base,
        paths: [],
        settle: { path: "show/%2e%2e/other/episode-1.html", mode: "end" },
      }),
    ).toMatchObject({ ok: false, code: "bad_request" });
    expect(await s.h.markWatched({ ...base, slug: "a/b", paths: [] })).toMatchObject({
      ok: false,
      code: "bad_request",
    });
    expect(
      await s.h.markWatched({ ...base, paths: [], settle: { path: "other/episode-1.html", mode: "end" } }),
    ).toMatchObject({ ok: false, code: "bad_request" });
    expect(
      await s.h.markWatched({ ...base, paths: [], settle: { path: path(1), mode: "nope" as "end" } }),
    ).toMatchObject({ ok: false, code: "bad_request" });
    expect(await s.h.markWatched({ ...base, paths: [path(1), path(2)], following: [path(2)] })).toMatchObject(
      {
        ok: false,
        code: "bad_request",
      },
    );
    expect(
      await s.h.markWatched({ ...base, paths: [path(1)], following: "x" as unknown as string[] }),
    ).toMatchObject({ ok: false, code: "bad_request" });
    expect(s.log.filter((l) => l.indexOf("tile") === 0 || l.indexOf("end") === 0)).toEqual([]);
  });

  it("refuses a tile of another anime, ids that are not ids, and a bad settle before anything is sent", async () => {
    const s = site(fresh({ tile: 1 }));
    const call = (over: object) => s.h.markWatched({ ...base, paths: [path(1)], ...over } as never);
    expect(
      await call({ pointer: { path: "other/episode-1.html", pviewId: "5", category: CATEGORY } }),
    ).toMatchObject({ ok: false, code: "bad_request" });
    expect(
      await call({ pointer: { path: path(1), pviewId: "5&an_action=dontshow", category: CATEGORY } }),
    ).toMatchObject({ ok: false, code: "bad_request" });
    expect(await call({ pointer: { path: path(1), pviewId: id(1), category: "6 37" } })).toMatchObject({
      ok: false,
      code: "bad_request",
    });
    expect(await call({ settle: { path: "other/episode-1.html", mode: "end" } })).toMatchObject({
      ok: false,
      code: "bad_request",
    });
    expect(await call({ settle: { path: path(2), mode: "nope" } })).toMatchObject({
      ok: false,
      code: "bad_request",
    });
    expect(s.log).toEqual([]);
    expect(finishedList(s.state)).toEqual([]);
  });
});

describe("markWatched: failures", () => {
  it("a Jutsu+ episode in the tile's chain needs no page", async () => {
    const s = site(fresh({ tile: null, gated: { 3: true } }));
    // 1 is finished directly, 2 by the tile, the tile then names 3: «Просмотрено» works without its page
    const r = await s.h.markWatched({ ...base, paths: [path(1), path(2), path(3)], pointer: null });
    expect(r).toMatchObject({ ok: true, data: { marked: [path(1), path(2), path(3)] } });
    expect(r.ok && r.data.failed).toBeUndefined();
  });

  it("the first episode failing fails the call", async () => {
    const s = site(fresh({ tile: null, gated: { 2: true } }));
    expect(await s.h.markWatched({ ...base, paths: [path(2)], pointer: null })).toMatchObject({
      ok: false,
      code: "gated",
    });
    const off = site(fresh({ tile: null, offlinePage: 1 }));
    expect(await off.h.markWatched({ ...base, paths: [path(1), path(2)], pointer: null })).toMatchObject({
      ok: false,
      code: "network",
    });
  });

  it("an error after some episodes: the call answers with what it finished and the error", async () => {
    // 1 directly, 2 by the tile; 4 is not the tile's (3 is) and its page needs Jutsu+
    const s = site(fresh({ tile: null, gated: { 4: true } }));
    const r = await s.h.markWatched({ ...base, paths: [path(1), path(2), path(4), path(5)], pointer: null });
    expect(r).toMatchObject({ ok: true, data: { marked: [path(1), path(2)], failed: "gated" } });
    expect(r.ok && "pointer" in r.data).toBe(false);
    expect(s.log).toEqual(["page 1", "viewed 1 @1427", "end 1", "home", "tile 2", "page 4"]);
    expect(finishedList(s.state)).toEqual([1, 2]);
    expect(s.logs.join("\n")).toContain("markWatched stopped after 2: gated");
  });

  it("the network going away mid-call is reported the same way", async () => {
    const s = site(fresh({ tile: 1, offlinePage: 4 }));
    const r = await s.h.markWatched({ ...base, paths: [path(1), path(2), path(4)] });
    expect(r).toMatchObject({ ok: true, data: { marked: [path(1), path(2)], failed: "network" } });
  });

  it("a settle that fails after the episodes of its call does not lose them", async () => {
    const s = site(fresh({ tile: 1, offlinePage: 6 }));
    const r = await s.h.markWatched({
      ...base,
      paths: [path(1)],
      settle: { path: path(6), mode: "end" },
    });
    expect(r).toMatchObject({ ok: true, data: { marked: [path(1)], failed: "network" } });
    expect(r.ok && r.data.settled).toBeUndefined();
  });
});

describe("markWatched: one call per anime at a time", () => {
  it("a second call waits for the first: a settle never overtakes the episodes before it", async () => {
    const s = site(fresh({ tile: null, finished: { 4: true } }));
    const first = s.h.markWatched({ ...base, paths: [path(1), path(2)], pointer: null });
    const second = s.h.markWatched({ ...base, paths: [], settle: { path: path(4), mode: "end" } });
    const [a, b] = await Promise.all([first, second]);
    expect(a).toMatchObject({ ok: true, data: { marked: [path(1), path(2)] } });
    expect(b).toMatchObject({ ok: true, data: { settled: true } });
    expect(s.log).toEqual([
      "page 1",
      "viewed 1 @1427",
      "end 1",
      "home",
      "tile 2",
      "page 4",
      "viewed 4 @1427",
      "end 4",
    ]);
    expect(s.state.tile).toBe(5);
  });

  it("a failed call does not block the next one", async () => {
    const s = site(fresh({ tile: null, gated: { 1: true } }));
    const first = s.h.markWatched({ ...base, paths: [path(1)], pointer: null });
    const second = s.h.markWatched({ ...base, paths: [path(2)], pointer: null });
    expect(await first).toMatchObject({ ok: false, code: "gated" });
    expect(await second).toMatchObject({ ok: true, data: { marked: [path(2)] } });
  });
});
