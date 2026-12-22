import { readFileSync } from "fs";
import { join } from "path";
import { beforeEach, describe, expect, it } from "vitest";
import type { Session } from "../../shared/types";
import { createHandlers } from "../../service/src/handlers";
import type { HandlerTable } from "../../service/src/handlers";
import { JutsuClient } from "../../service/src/jutsu";
import { encodeCp1251 } from "../../service/src/net/cp1251";
import type { RequestOptions, Response } from "../../service/src/net/http";
import { Throttle } from "../../service/src/net/throttle";

const fx = (name: string): string => readFileSync(join(__dirname, "../fixtures/site", name), "utf8");
const UA = "TestTV/1.0";
const EP = "oneepiece/episode-1.html";
const PLAYER_HASH = "11111111111111111111111111111111";

interface Call {
  method: string;
  url: string;
  headers: { [k: string]: string };
  body?: string;
}
type Route = (
  call: Call,
) => { status?: number; body: string; setCookies?: string[]; contentType?: string } | undefined;

/** A fake HTTP layer: routes by URL, honours the cookie jar like the real client. */
function fakeHttp(route: Route) {
  const calls: Call[] = [];
  const request = async (opts: RequestOptions): Promise<Response> => {
    const call: Call = {
      method: opts.method || "GET",
      url: opts.url,
      headers: opts.headers || {},
      body: typeof opts.body === "string" ? opts.body : undefined,
    };
    const cookie = opts.jar ? opts.jar.header(opts.url) : "";
    if (cookie) call.headers = { ...call.headers, Cookie: cookie };
    calls.push(call);
    const r = route(call) || { status: 404, body: "not found" };
    if (opts.jar && r.setCookies) opts.jar.store(r.setCookies, opts.url);
    return {
      status: r.status || 200,
      headers: { "content-type": r.contentType || "text/html; charset=windows-1251" },
      body: encodeCp1251(r.body),
      url: opts.url,
      setCookies: r.setCookies || [],
    };
  };
  return { request, calls };
}

function setup(route: Route) {
  const http = fakeHttp(route);
  const logs: string[] = [];
  let t = 1_000_000;
  const clock = { advance: (ms: number) => (t += ms) };
  const h: HandlerTable = createHandlers({
    makeClient: (s, ua) =>
      new JutsuClient(s, ua, {
        request: http.request,
        throttle: new Throttle(0),
        sleep: () => Promise.resolve(),
        backoffMs: 0,
      }),
    now: () => t,
    log: (l) => logs.push(l),
  });
  return { h, calls: http.calls, logs, clock };
}

const LOGIN_COOKIES = [
  "dle_user_id=42; path=/; Max-Age=31536000; domain=jut.su",
  "dle_password=secret_hash; path=/; Max-Age=31536000; domain=jut.su",
];

const loggedInSite: Route = (c) => {
  const u = c.url.replace("https://jut.su", "");
  if (u === "/" && c.method === "POST") return { body: fx("home_logged_in.html"), setCookies: LOGIN_COOKIES };
  if (u === "/") return { body: fx("home_logged_in.html") };
  if (u === "/" + EP) return { body: fx("episode_oneepiece_1_logged_in.html") };
  if (u.indexOf("/engine/ajax/") === 0) return { body: "ok" };
  return undefined;
};

describe("about", () => {
  it("reports versions", async () => {
    const { h } = setup(() => undefined);
    const r = await h.about({});
    expect(r.ok && r.data.node).toContain(process.version);
  });
});

describe("login", () => {
  it("posts the DLE form (windows-1251, not ajax), verifies the home page and returns the session", async () => {
    const { h, calls, logs } = setup(loggedInSite);
    const r = await h.login({ login: "дима", password: "p@ss word" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.login).toBe("дима");
    expect(r.session!.login).toBe("дима");
    expect(r.session!.cookies.map((c) => c.name).sort()).toEqual(["dle_password", "dle_user_id"]);
    const post = calls[0];
    expect(post.method).toBe("POST");
    expect(post.headers["X-Requested-With"]).toBeUndefined();
    expect(post.body).toBe(
      "login_name=%E4%E8%EC%E0&login_password=p%40ss+word&login=submit&login_not_save=0",
    );
    expect(calls[1].method).toBe("GET"); // verification fetch
    // the password and the full login never reach the logs or the session
    expect(logs.join("\n")).not.toContain("p@ss");
    expect(logs.join("\n")).not.toContain("дима");
    expect(logs.join("\n")).toContain("ди***");
    expect(JSON.stringify(r.session)).not.toContain("p@ss");
  });

  it("auth_failed when the page after the post is still anonymous", async () => {
    const { h } = setup((c) =>
      c.url === "https://jut.su/"
        ? { body: fx("anime_oneepiece.html"), setCookies: ["PHPSESSID=x; path=/"] }
        : undefined,
    );
    const r = await h.login({ login: "me", password: "wrong" });
    expect(r).toMatchObject({ ok: false, code: "auth_failed" });
  });

  it("auth_failed when the hash is set but the login cookies are missing", async () => {
    const { h } = setup((c) =>
      c.url === "https://jut.su/" ? { body: fx("home_logged_in.html") } : undefined,
    );
    expect(await h.login({ login: "me", password: "x" })).toMatchObject({ ok: false, code: "auth_failed" });
  });

  it("a failed login reply carries no session", async () => {
    const { h } = setup((c) =>
      c.url === "https://jut.su/"
        ? { body: fx("anime_oneepiece.html"), setCookies: ["PHPSESSID=x; path=/"] }
        : undefined,
    );
    const r = await h.login({ login: "me", password: "wrong" });
    expect(r).toMatchObject({ ok: false, code: "auth_failed" });
    expect((r as { session?: unknown }).session).toBeUndefined();
    const bad = await h.login({ login: "", password: "x" });
    expect((bad as { session?: unknown }).session).toBeUndefined();
  });

  it("bad_request without credentials", async () => {
    const { h } = setup(loggedInSite);
    expect(await h.login({ login: "", password: "x" })).toMatchObject({ ok: false, code: "bad_request" });
  });
});

describe("session round trip", () => {
  it("sends the cookies of the incoming session and returns the updated jar", async () => {
    const { h, calls } = setup((c) => ({
      body: fx("home_logged_in.html"),
      setCookies: c.url.endsWith("/") ? ["PHPSESSID=new; path=/"] : [],
    }));
    const session: Session = {
      login: "me",
      cookies: [
        { name: "dle_user_id", value: "42", domain: ".jut.su", path: "/" },
        { name: "dle_password", value: "h", domain: ".jut.su", path: "/" },
      ],
    };
    const r = await h.home({ session, ua: UA });
    expect(r.ok).toBe(true);
    expect(calls[0].headers.Cookie).toBe("dle_user_id=42; dle_password=h");
    expect(calls[0].headers["User-Agent"]).toBe(UA);
    expect(calls[0].headers.Referer).toBe("https://jut.su/");
    expect(calls[0].headers["Accept-Language"]).toContain("ru");
    expect(r.session!.login).toBe("me");
    expect(r.session!.cookies.map((c) => c.name).sort()).toEqual([
      "PHPSESSID",
      "dle_password",
      "dle_user_id",
    ]);
  });
});

describe("episode", () => {
  it("requires ua", async () => {
    const { h, calls } = setup(loggedInSite);
    expect(await h.episode({ path: EP })).toMatchObject({ ok: false, code: "bad_request" });
    expect(calls.length).toBe(0);
  });

  it("returns the details with the ua the page was fetched with", async () => {
    const { h, calls } = setup(loggedInSite);
    const r = await h.episode({ path: "/" + EP, ua: UA });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.ua).toBe(UA);
    expect(r.data.sources.length).toBeGreaterThan(0);
    expect(r.data.pviewId).toBeTruthy();
    expect(calls[0].url).toBe("https://jut.su/" + EP);
    expect(calls[0].headers["User-Agent"]).toBe(UA);
  });

  it("login_required for an anonymous page, gated is mapped too", async () => {
    const { h } = setup((c) =>
      c.url.endsWith(EP) ? { body: fx("episode_oneepiece_1_anonymous.html") } : undefined,
    );
    expect(await h.episode({ path: EP, ua: UA })).toMatchObject({ ok: false, code: "login_required" });
  });

  it("rejects paths that are not page paths", async () => {
    const { h } = setup(loggedInSite);
    expect(await h.episode({ path: "../etc/passwd", ua: UA })).toMatchObject({
      ok: false,
      code: "bad_request",
    });
    expect(await h.episode({ path: "https://evil.example/x", ua: UA })).toMatchObject({
      ok: false,
      code: "bad_request",
    });
  });
});

describe("progress / markEnded", () => {
  const base = { path: EP, pviewId: "685", category: "3" };
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => {
    ctx = setup(loggedInSite);
  });
  const ajax = () => ctx.calls.filter((c) => c.url.indexOf("/engine/ajax/") >= 0);
  const query = (u: string) => {
    const out: { [k: string]: string } = {};
    u.split("?")[1]
      .split("&")
      .forEach((kv) => (out[kv.split("=")[0]] = decodeURIComponent(kv.split("=")[1])));
    return out;
  };

  it("never sends positions <= 10 s", async () => {
    const r = await ctx.h.progress({ ...base, positionS: 10, endMarked: false, ua: UA });
    expect(r).toMatchObject({ ok: true, data: { sent: false } });
    expect(ctx.calls.length).toBe(0);
  });

  it("before 74 s: previously_viewed_time.php, mark_as_viewed=no, with the episode page's the_login_hash", async () => {
    const r = await ctx.h.progress({ ...base, positionS: 40, endMarked: false, ua: UA });
    expect(r).toMatchObject({ ok: true, data: { sent: true, reply: "ok" } });
    expect(ctx.calls[0].url).toBe("https://jut.su/" + EP); // the hash comes from the episode page
    const a = ajax()[0];
    expect(a.url).toContain("/engine/ajax/previously_viewed_time.php?");
    expect(query(a.url)).toMatchObject({
      the_login_hash: PLAYER_HASH,
      pview_id: "685",
      pview_category: "3",
      pview_id_seconds: "40",
      mark_as_viewed: "no",
      mark_as_restart: "no",
    });
  });

  it("from 74 s: previously_viewed.php with mark_as_viewed=yes; page hash cached for the next saves", async () => {
    await ctx.h.progress({ ...base, positionS: 80, endMarked: false, ua: UA });
    await ctx.h.progress({ ...base, positionS: 117, endMarked: false, ua: UA });
    const a = ajax();
    expect(a[0].url).toContain("/engine/ajax/previously_viewed.php?");
    expect(query(a[0].url).mark_as_viewed).toBe("yes");
    expect(ctx.calls.filter((c) => c.url.endsWith(EP)).length).toBe(1); // one page fetch, then the cache
  });

  it("after the end mark: time endpoint with mark_as_restart=yes, mark_as_viewed=no", async () => {
    await ctx.h.progress({ ...base, positionS: 500, endMarked: true, ua: UA });
    const a = ajax()[0];
    expect(a.url).toContain("/engine/ajax/previously_viewed_time.php?");
    expect(query(a.url)).toMatchObject({
      mark_as_viewed: "no",
      mark_as_restart: "yes",
      pview_id_seconds: "500",
    });
  });

  it("markEnded: the end mark query, duration only for short videos", async () => {
    await ctx.h.markEnded({ ...base, durationS: 100, ua: UA });
    await ctx.h.markEnded({ ...base, durationS: 1400, ua: UA });
    const [, short, , long] = ajax();
    expect(short.url).toContain("/engine/ajax/previously_viewed.php?");
    expect(query(short.url)).toMatchObject({
      the_login_hash: PLAYER_HASH,
      mark_as_restart: "yes",
      is_shareplay: "no",
      vid_dur_mark: "100",
    });
    expect(query(short.url).pview_id_seconds).toBeUndefined();
    expect(query(long.url).vid_dur_mark).toBeUndefined();
  });

  it("markEnded: never the end mark on its own, a viewed save of the same episode goes right before it", async () => {
    await ctx.h.markEnded({ ...base, durationS: 1400, positionS: 1310.7, ua: UA });
    const [save, end] = ajax();
    expect(ajax()).toHaveLength(2);
    expect(save.url).toContain("/engine/ajax/previously_viewed.php?");
    expect(query(save.url)).toMatchObject({
      the_login_hash: PLAYER_HASH,
      pview_id: "685",
      pview_category: "3",
      pview_id_seconds: "1310",
      mark_as_viewed: "yes",
      mark_as_restart: "no",
    });
    expect(query(end.url)).toMatchObject({ pview_id: "685", mark_as_restart: "yes" });
    expect(query(end.url).pview_id_seconds).toBeUndefined();
  });

  it("markEnded: the save sits at the play's position, below the end; the last second when there is none", async () => {
    const at = async (p: { positionS?: number; durationS?: number }) => {
      const before = ajax().length;
      await ctx.h.markEnded({ ...base, ...p, ua: UA });
      return query(ajax()[before].url).pview_id_seconds;
    };
    expect(await at({ positionS: 1420, durationS: 1400 })).toBe("1399"); // past the end
    expect(await at({ durationS: 1400 })).toBe("1399"); // no position
    expect(await at({ positionS: 40, durationS: 1400 })).toBe("1399"); // not a position the site saves as viewed
    expect(await at({ positionS: 500 })).toBe("500"); // no length
    expect(await at({})).toBe("74");
  });

  it("markEnded: a save the site refuses is answered as it is, no end mark follows", async () => {
    const refused = setup((c) =>
      c.url.indexOf("/engine/ajax/previously_viewed.php") >= 0 ? { body: "Error" } : loggedInSite(c),
    );
    const r = await refused.h.markEnded({ ...base, durationS: 1400, positionS: 1300, ua: UA });
    expect(r).toMatchObject({ ok: true, data: { reply: "Error" } });
    const sent = refused.calls.filter((c) => c.url.indexOf("/engine/ajax/") >= 0);
    expect(sent.length).toBeGreaterThan(0);
    expect(sent.every((c) => c.url.indexOf("pview_id_seconds=1300") >= 0)).toBe(true);
    expect(sent.some((c) => c.url.indexOf("mark_as_restart=yes") >= 0)).toBe(false);
  });

  it("refetches the page hash once when a cached one is refused", async () => {
    let refuse = 0;
    ctx = setup((c) => {
      if (c.url.indexOf("/engine/ajax/") >= 0 && refuse-- > 0) return { body: "Error" };
      return loggedInSite(c);
    });
    await ctx.h.progress({ ...base, positionS: 40, endMarked: false, ua: UA }); // caches the hash
    refuse = 1;
    const r = await ctx.h.progress({ ...base, positionS: 80, endMarked: false, ua: UA });
    expect(r).toMatchObject({ ok: true, data: { reply: "ok" } });
    expect(ctx.calls.filter((c) => c.url.endsWith(EP)).length).toBe(2);
  });

  it("login_required for an anonymous session", async () => {
    ctx = setup((c) => (c.url.endsWith(EP) ? { body: fx("episode_oneepiece_1_anonymous.html") } : undefined));
    expect(await ctx.h.progress({ ...base, positionS: 40, endMarked: false, ua: UA })).toMatchObject({
      ok: false,
      code: "login_required",
    });
  });

  it("no the_login_hash on a gated page: gated, dle_login_hash is never used", async () => {
    const page = fx("episode_oneepiece_1_logged_in.html")
      .replace(/the_login_hash\s*=\s*'[^']*'/, "")
      .replace("<body", '<body><div class="tab_need_plus"></div><x');
    ctx = setup((c) => (c.url.endsWith(EP) ? { body: page } : loggedInSite(c)));
    expect(await ctx.h.progress({ ...base, positionS: 40, endMarked: false, ua: UA })).toMatchObject({
      ok: false,
      code: "gated",
    });
    expect(await ctx.h.markEnded({ ...base, ua: UA })).toMatchObject({ ok: false, code: "gated" });
    expect(ajax().length).toBe(0);
  });

  it("no the_login_hash on an ordinary logged-in page: parse error, nothing sent", async () => {
    const page = fx("episode_oneepiece_1_logged_in.html").replace(/the_login_hash\s*=\s*'[^']*'/, "");
    ctx = setup((c) => (c.url.endsWith(EP) ? { body: page } : loggedInSite(c)));
    expect(await ctx.h.progress({ ...base, positionS: 40, endMarked: false, ua: UA })).toMatchObject({
      ok: false,
      code: "parse",
    });
    expect(ajax().length).toBe(0);
  });

  it("bad_request without ids", async () => {
    expect(await ctx.h.progress({ ...base, pviewId: "", positionS: 40, endMarked: false })).toMatchObject({
      ok: false,
      code: "bad_request",
    });
  });
});

describe("progress ordering", () => {
  const base = { path: EP, pviewId: "685", category: "3" };
  const query = (u: string) => {
    const out: { [k: string]: string } = {};
    u.split("?")[1]
      .split("&")
      .forEach((kv) => (out[kv.split("=")[0]] = decodeURIComponent(kv.split("=")[1])));
    return out;
  };

  /** the first ajax save fails with a 503 and then waits in the retry backoff until `release()` */
  function stalledSetup() {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    const http = fakeHttp((c) => {
      if (c.url.indexOf("/engine/ajax/") >= 0 && c.url.indexOf("pview_id_seconds=40") >= 0 && !seen503) {
        seen503 = true;
        return { status: 503, body: "busy" };
      }
      return loggedInSite(c);
    });
    let seen503 = false;
    const h = createHandlers({
      makeClient: (s, ua) =>
        new JutsuClient(s, ua, {
          request: http.request,
          throttle: new Throttle(0),
          sleep: () => gate,
          backoffMs: 1,
        }),
      log: () => undefined,
    });
    return { h, calls: http.calls, release };
  }
  const ajaxCalls = (calls: Call[]) => calls.filter((c) => c.url.indexOf("/engine/ajax/") >= 0);

  it("a save waiting for its retry is dropped when the end mark was sent meanwhile", async () => {
    const { h, calls, release } = stalledSetup();
    const stale = h.progress({ ...base, positionS: 40, endMarked: false, ua: UA });
    await new Promise((r) => setTimeout(r, 20)); // the first attempt got its 503 and sleeps
    const end = await h.markEnded({ ...base, durationS: 1400, ua: UA });
    expect(end).toMatchObject({ ok: true, data: { reply: "ok" } });
    release();
    expect(await stale).toMatchObject({ ok: true, data: { sent: false, reply: "superseded" } });
    const sent = ajaxCalls(calls);
    expect(sent.length).toBe(3); // the failed attempt + the end's own save and end mark; no retry after them
    expect(query(sent[1].url)).toMatchObject({ pview_id_seconds: "1399", mark_as_viewed: "yes" });
    expect(query(sent[2].url).mark_as_restart).toBe("yes");
  });

  it("a waiting save is dropped by a newer save of the same episode, not by another episode's", async () => {
    const { h, calls, release } = stalledSetup();
    const stale = h.progress({ ...base, positionS: 40, endMarked: false, ua: UA });
    await new Promise((r) => setTimeout(r, 20));
    await h.progress({ ...base, pviewId: "999", positionS: 50, endMarked: false, ua: UA });
    release();
    expect(await stale).toMatchObject({ ok: true, data: { sent: true, reply: "ok" } }); // not superseded
    expect(ajaxCalls(calls).length).toBe(3);

    const s2 = stalledSetup();
    const stale2 = s2.h.progress({ ...base, positionS: 40, endMarked: false, ua: UA });
    await new Promise((r) => setTimeout(r, 20));
    await s2.h.progress({ ...base, positionS: 80, endMarked: false, ua: UA });
    s2.release();
    expect(await stale2).toMatchObject({ ok: true, data: { sent: false, reply: "superseded" } });
  });

  it("after a successful end mark a save with endMarked=false goes out as restart=yes", async () => {
    const ctx = setup(loggedInSite);
    await ctx.h.markEnded({ ...base, ua: UA });
    await ctx.h.progress({ ...base, positionS: 120, endMarked: false, ua: UA });
    const a = ctx.calls.filter((c) => c.url.indexOf("/engine/ajax/") >= 0);
    expect(a[2].url).toContain("/engine/ajax/previously_viewed_time.php?");
    expect(query(a[2].url)).toMatchObject({ mark_as_restart: "yes", mark_as_viewed: "no" });
    // another episode is unaffected
    await ctx.h.progress({ ...base, pviewId: "7", positionS: 120, endMarked: false, ua: UA });
    expect(query(ctx.calls.filter((c) => c.url.indexOf("/engine/ajax/") >= 0)[3].url).mark_as_restart).toBe(
      "no",
    );
  });

  it("a failed end mark does not flip later saves", async () => {
    // its save goes through, the end mark itself is refused
    const ctx = setup((c) =>
      c.url.indexOf("/engine/ajax/previously_viewed.php") >= 0 && c.url.indexOf("pview_id_seconds=") < 0
        ? { body: "Error" }
        : loggedInSite(c),
    );
    await ctx.h.markEnded({ ...base, ua: UA });
    await ctx.h.progress({ ...base, positionS: 30, endMarked: false, ua: UA });
    const a = ctx.calls.filter((c) => c.url.indexOf("/engine/ajax/") >= 0);
    expect(query(a[a.length - 1].url).mark_as_restart).toBe("no");
  });
});

describe("site pages", () => {
  it("search: ajax POST with a UTF-8 body", async () => {
    const { h, calls } = setup((c) =>
      c.method === "POST" ? { body: fx("search_van_pis.html") } : undefined,
    );
    const r = await h.search({ query: " ван пис " });
    expect(r.ok && r.data.items.length).toBeGreaterThan(0);
    expect(calls[0].url).toBe("https://jut.su/anime/");
    expect(calls[0].headers["X-Requested-With"]).toBe("XMLHttpRequest");
    expect(calls[0].body).toBe(
      "ajax_load=yes&start_from_page=1&show_search=%D0%B2%D0%B0%D0%BD+%D0%BF%D0%B8%D1%81&anime_of_user=",
    );
    expect(await h.search({ query: "  " })).toMatchObject({ ok: false, code: "bad_request" });
  });

  it("catalog: posts to the filter path; bad filter keys are bad_request", async () => {
    const { h, calls } = setup((c) =>
      c.method === "POST" ? { body: fx("catalog_browse.html") } : undefined,
    );
    const r = await h.catalog({ genres: ["action"], years: ["2024"], order: "name", page: 2 });
    expect(r.ok).toBe(true);
    expect(calls[0].url).toBe("https://jut.su/anime/action/2024/order-by-name/");
    expect(calls[0].body).toContain("start_from_page=2");
    expect(await h.catalog({ genres: ["../x"] })).toMatchObject({ ok: false, code: "bad_request" });
  });

  it("filters are cached for an hour", async () => {
    const { h, calls, clock } = setup((c) =>
      c.method === "GET" ? { body: fx("catalog_page1.html") } : undefined,
    );
    expect((await h.filters({})).ok).toBe(true);
    await h.filters({});
    expect(calls.length).toBe(1);
    clock.advance(61 * 60 * 1000);
    await h.filters({});
    expect(calls.length).toBe(2);
  });

  it("anime is cached for 5 minutes; markEnded drops the entry", async () => {
    const { h, calls, clock } = setup((c) =>
      c.url === "https://jut.su/oneepiece/" ? { body: fx("anime_oneepiece.html") } : loggedInSite(c),
    );
    const r1 = await h.anime({ slug: "oneepiece" });
    expect(r1.ok && r1.data.slug).toBe("oneepiece");
    await h.anime({ slug: "oneepiece" });
    expect(calls.length).toBe(1);
    clock.advance(6 * 60 * 1000);
    await h.anime({ slug: "oneepiece" });
    expect(calls.length).toBe(2);
    await h.markEnded({ path: EP, pviewId: "685", category: "3", ua: UA });
    const n = calls.length;
    await h.anime({ slug: "oneepiece" });
    expect(calls.length).toBe(n + 1);
  });

  it("anime hub: fetches every section page", async () => {
    const { h, calls } = setup((c) => {
      const u = c.url.replace("https://jut.su", "");
      const map: { [k: string]: string } = {
        "/naruuto/": "naruuto_hub.html",
        "/naruuto/season-1/": "naruuto_season-1.html",
        "/naruuto/season-2/": "naruuto_season-2.html",
        "/naruuto/season-3/": "naruuto_season-3.html",
        "/naruuto/film/": "naruuto_film.html",
      };
      return map[u] ? { body: fx(map[u]) } : undefined;
    });
    const r = await h.anime({ slug: "naruuto" });
    expect(r.ok && r.data.seasons.length).toBeGreaterThan(1);
    expect(calls.length).toBeGreaterThan(1);
  });

  it("bad slugs are bad_request", async () => {
    const { h } = setup(() => undefined);
    expect(await h.anime({ slug: "a/b" })).toMatchObject({ ok: false, code: "bad_request" });
  });
});

describe("error mapping", () => {
  it("404 → not_found, Cloudflare → cloudflare, 5xx → network after 3 tries", async () => {
    let n = 0;
    const { h } = setup((c) => {
      if (c.url.indexOf("/nope/") >= 0) return { status: 404, body: "x" };
      if (c.url.indexOf("/cf/") >= 0)
        return { status: 403, body: "<html><title>Just a moment...</title></html>" };
      n++;
      return { status: 502, body: "bad gateway" };
    });
    expect(await h.anime({ slug: "nope" })).toMatchObject({ ok: false, code: "not_found" });
    expect(await h.anime({ slug: "cf" })).toMatchObject({ ok: false, code: "cloudflare" });
    expect(await h.anime({ slug: "boom" })).toMatchObject({ ok: false, code: "network" });
    expect(n).toBe(3);
  });

  it("network errors thrown by the HTTP layer become network", async () => {
    const h = createHandlers({
      makeClient: (s, ua) =>
        new JutsuClient(s, ua, {
          request: () => Promise.reject(Object.assign(new Error("ECONNRESET"), { retryable: true })),
          throttle: new Throttle(0),
          sleep: () => Promise.resolve(),
        }),
      log: () => undefined,
    });
    expect(await h.home({})).toMatchObject({ ok: false, code: "network" });
  });
});

describe("proxyUrl hosts", () => {
  const { h } = setup(() => undefined);
  it("accepts yandexwebcache.org and jut.su over http(s)", async () => {
    for (const u of [
      "https://r240104.yandexwebcache.org/a/b.mp4?x=1",
      "http://r1.yandexwebcache.org/a.mp4",
      "https://jut.su/v.mp4",
      "https://cdn.jut.su/v.mp4",
    ])
      expect(await h.proxyUrl({ url: u, ua: UA })).toMatchObject({ ok: true });
  });
  it("refuses everything else: other hosts, look-alikes, userinfo, ports, other schemes", async () => {
    for (const u of [
      "http://127.0.0.1:8080/x",
      "http://localhost/x",
      "https://example.com/v.mp4",
      "https://jut.su.evil.com/v.mp4",
      "https://evil-yandexwebcache.org/v.mp4",
      "https://jut.su@evil.com/v.mp4",
      "https://evil.com\\@jut.su/v.mp4",
      "https://r1.yandexwebcache.org:8443/v.mp4",
      "ftp://jut.su/v.mp4",
    ])
      expect(await h.proxyUrl({ url: u, ua: UA })).toMatchObject({ ok: false, code: "bad_request" });
  });
});

describe("proxyUrl", () => {
  it("requires url and ua", async () => {
    const { h } = setup(() => undefined);
    expect(await h.proxyUrl({ url: "https://x/y.mp4" })).toMatchObject({ ok: false, code: "bad_request" });
    expect(await h.proxyUrl({ url: "file:///etc/passwd", ua: UA })).toMatchObject({
      ok: false,
      code: "bad_request",
    });
  });
});
