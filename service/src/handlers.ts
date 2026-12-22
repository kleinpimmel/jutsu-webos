// One async function per method of shared/api.ts. Every handler: params in, Reply | ErrorReply out, session attached.
import { MARK_BUDGET_MS, MARK_MAX_PATHS } from "../../shared/api";
import type { MethodName, Params, QueuePointer, Result } from "../../shared/api";
import type {
  AnimeDetails,
  ArtworkQuery,
  CallBase,
  CatalogFilters,
  ErrorCode,
  ErrorReply,
  Reply,
  Session,
} from "../../shared/types";
import { JutsuClient, ServiceError, SITE_CONST, SupersededError } from "./jutsu";
import { caMode } from "./net/http";
import { AniListClient, KitsuClient } from "./artwork/providers";
import { MAX_ITEMS, resolveArtwork } from "./artwork/resolver";
import type { ResolveDeps } from "./artwork/resolver";
import { StreamProxy, isAllowedImage, isAllowedUpstream } from "./net/proxy";
import { PairServer, sharedPair } from "./pair";
import { getStatus, NowPlayingStatus } from "./status";
import * as site from "./site";

declare const __APP_VERSION__: string | undefined;

const ANIME_TTL_MS = 5 * 60 * 1000;
const FILTERS_TTL_MS = 60 * 60 * 1000;
const PAGE_HASH_TTL_MS = 30 * 60 * 1000;
/** key of the hash read from the front page (the queue's «Просмотрено» is a front-page action) */
const HOME_HASH_PATH = "/";
/** the site's ids as the tile and the player carry them (digits, hub episodes with a letter) */
const PVIEW_ID = /^[0-9A-Za-z]{1,24}$/;
/** the app gives a service call 30 s: answer with what is decided by then */
const ARTWORK_BUDGET_MS = 24000;

const ERROR_CODES: ErrorCode[] = [
  "login_required",
  "auth_failed",
  "gated",
  "not_found",
  "cloudflare",
  "network",
  "parse",
  "bad_request",
  "internal",
];

export type Handler<M extends MethodName> = (params: Params<M>) => Promise<Reply<Result<M>> | ErrorReply>;
// keepAlive is a Luna subscription handled in index.ts, not a request/reply handler
export type HandlerTable = { [M in Exclude<MethodName, "keepAlive">]: Handler<M> };

export interface HandlerDeps {
  makeClient?: (session: Session | undefined, ua: string | undefined) => JutsuClient;
  proxy?: StreamProxy;
  pair?: PairServer;
  /** the LAN status endpoint (tests: a fake on another port) */
  status?: NowPlayingStatus;
  now?: () => number;
  /** artwork providers (tests; default: the real AniList / Kitsu clients, one rate limiter per process) */
  anilist?: ResolveDeps["anilist"];
  kitsu?: ResolveDeps["kitsu"];
  artworkBudgetMs?: number;
  log?: (line: string) => void;
}

export function maskLogin(login: string): string {
  const l = (login || "").trim();
  return l ? l.slice(0, 2) + "***" : "";
}

export function toErrorReply(e: unknown, session?: Session): ErrorReply {
  const err = e as { code?: string; message?: string } | null;
  const code =
    err && typeof err.code === "string" && ERROR_CODES.indexOf(err.code as ErrorCode) >= 0
      ? (err.code as ErrorCode)
      : "internal";
  const message = err && err.message ? String(err.message) : String(e);
  const r: ErrorReply = { ok: false, code, message };
  if (session) r.session = session;
  return r;
}

function bad(message: string): ServiceError {
  return new ServiceError("bad_request", message);
}

/** relative episode / page path without a leading slash; rejects anything that is not a jut.su page path */
function cleanPath(path: unknown): string {
  if (typeof path !== "string") throw bad("path is required");
  const p = path.replace(/^\/+/, "");
  if (!p || !/^[A-Za-z0-9_\-./%]+$/.test(p) || p.indexOf("..") >= 0) throw bad("bad path: " + path);
  return p;
}

function cleanArtworkQuery(it: unknown): ArtworkQuery {
  const o = (it && typeof it === "object" ? it : {}) as { [k: string]: unknown };
  const slug = requireString(o.slug, "slug");
  if (!/^[A-Za-z0-9_-]+$/.test(slug)) throw bad("bad slug: " + slug);
  const q: ArtworkQuery = { slug, title: typeof o.title === "string" ? o.title.slice(0, 200) : "" };
  if (typeof o.originalTitle === "string" && o.originalTitle.trim())
    q.originalTitle = o.originalTitle.trim().slice(0, 200);
  if (Array.isArray(o.years))
    q.years = o.years.filter((y) => typeof y === "number" && isFinite(y)) as number[];
  if (typeof o.episodes === "number" && isFinite(o.episodes) && o.episodes > 0)
    q.episodes = Math.floor(o.episodes);
  return q;
}

function requireString(v: unknown, name: string): string {
  if (typeof v !== "string" || !v) throw bad(name + " is required");
  return v;
}

interface Cached<T> {
  at: number;
  value: T;
}

export function createHandlers(deps: HandlerDeps = {}): HandlerTable {
  const now = deps.now || Date.now;
  const log = deps.log || ((line: string) => console.log(line));
  const proxy = deps.proxy || new StreamProxy();
  const pair = deps.pair || sharedPair();
  const statusFor = (): NowPlayingStatus => deps.status || getStatus();
  const anilist = deps.anilist || new AniListClient({});
  const kitsu = deps.kitsu || new KitsuClient({});
  const makeClient = deps.makeClient || ((s, ua) => new JutsuClient(s, ua));

  const animeCache: { [key: string]: Cached<AnimeDetails> } = {};
  const filtersCache: { [key: string]: Cached<CatalogFilters> } = {};
  const pageHashes: { [key: string]: Cached<string> } = {};

  // per-episode ordering of progress writes: the newest request for a pview_id wins, older saves still waiting for a
  // retry are dropped, and once the end mark succeeded no later save may re-open the episode
  let seqCounter = 0;
  const latestSeq: { [key: string]: number } = {};
  const endedKeys: { [key: string]: number } = {};
  const MAX_TRACKED = 500;
  function prune(map: { [key: string]: number }): void {
    const keys = Object.keys(map);
    if (keys.length <= MAX_TRACKED) return;
    keys.sort((a, b) => map[a] - map[b]);
    for (let i = 0; i < keys.length - MAX_TRACKED / 2; i++) delete map[keys[i]];
  }
  function nextSeq(key: string): number {
    const n = ++seqCounter;
    latestSeq[key] = n;
    prune(latestSeq);
    return n;
  }

  const userKey = (c: JutsuClient): string => c.cookie("dle_user_id") || "anon";

  function fresh<T>(cache: { [k: string]: Cached<T> }, key: string, ttl: number): T | undefined {
    const e = cache[key];
    if (!e) return undefined;
    if (now() - e.at > ttl) {
      delete cache[key];
      return undefined;
    }
    return e.value;
  }

  async function run<P extends CallBase, T>(
    method: string,
    params: P,
    fn: (client: JutsuClient) => Promise<T>,
  ): Promise<Reply<T> | ErrorReply> {
    const client = makeClient(params && params.session, params && params.ua);
    try {
      const data = await fn(client);
      return { ok: true, data, session: client.session() };
    } catch (e) {
      const r = toErrorReply(e, client.session());
      if (r.code === "internal") log("service: " + method + " crashed: " + ((e as Error).stack || r.message));
      else log("service: " + method + " -> " + r.code + ": " + r.message);
      return r;
    }
  }

  /** the player's the_login_hash of an episode page, cached 30 min per account and page */
  async function pageHash(
    client: JutsuClient,
    path: string,
    force: boolean,
  ): Promise<{ hash: string; cached: boolean }> {
    const key = userKey(client) + "|" + path;
    if (!force) {
      const h = fresh(pageHashes, key, PAGE_HASH_TTL_MS);
      if (h) return { hash: h, cached: true };
    }
    client.playerHash = null;
    const html = await client.get("/" + path);
    if (client.playerHash) {
      pageHashes[key] = { at: now(), value: client.playerHash };
      return { hash: client.playerHash, cached: false };
    }
    // the progress endpoints refuse dle_login_hash: no player hash means no saving, whatever the reason
    if (client.loginHash === "") throw new ServiceError("login_required", "the jut.su session is anonymous");
    if (html.indexOf(site.re.GATED_MARK) >= 0)
      throw new ServiceError("gated", "the episode needs Jutsu+ (no player hash on the page)");
    throw new ServiceError("parse", "the episode page has no the_login_hash");
  }

  function dropAnime(client: JutsuClient, path: string): void {
    const slug = path.split("/")[0];
    delete animeCache[userKey(client) + "|" + slug];
  }

  /** GET an ajax progress endpoint with the page hash; one retry with a fresh hash when a cached one is refused */
  async function sendProgress(
    client: JutsuClient,
    path: string,
    build: (hash: string) => { path: string; params: { [k: string]: string } },
    superseded?: () => boolean,
  ): Promise<string> {
    const opts = { superseded };
    if (superseded && superseded()) throw new SupersededError();
    let h = await pageHash(client, path, false);
    let req = build(h.hash);
    let reply = (await client.get(req.path, req.params, opts)).trim();
    if (reply !== "ok" && h.cached) {
      h = await pageHash(client, path, true);
      req = build(h.hash);
      reply = (await client.get(req.path, req.params, opts)).trim();
    }
    if (reply !== "ok")
      log("service: progress reply " + JSON.stringify(reply.slice(0, 80)) + " for " + req.path);
    return reply;
  }

  /** the_login_hash for a front-page action: the cached one, else the one of a fresh front page */
  async function homeHash(client: JutsuClient, force: boolean): Promise<string> {
    const key = userKey(client) + "|" + HOME_HASH_PATH;
    if (!force) {
      const h = fresh(pageHashes, key, PAGE_HASH_TTL_MS);
      if (h) return h;
    }
    client.playerHash = null;
    await client.get("/");
    if (!client.playerHash) {
      if (client.loginHash === "")
        throw new ServiceError("login_required", "the jut.su session is anonymous");
      throw new ServiceError("parse", "the front page has no the_login_hash");
    }
    pageHashes[key] = { at: now(), value: client.playerHash };
    return client.playerHash;
  }

  /** the «На очереди» tile of an anime on a fresh front page (null = none); remembers the page's hash */
  async function readPointer(client: JutsuClient, slug: string): Promise<QueuePointer | null> {
    client.playerHash = null;
    const html = await client.get("/");
    if (client.loginHash === "") throw new ServiceError("login_required", "the jut.su session is anonymous");
    if (client.playerHash)
      pageHashes[userKey(client) + "|" + HOME_HASH_PATH] = { at: now(), value: client.playerHash };
    for (const q of site.parseQueue(html)) {
      if (q.slug === slug && q.pviewId && q.category)
        return { path: q.episodePath, pviewId: q.pviewId, category: q.category };
    }
    return null;
  }

  /** ids and length of an episode from its page (also caches the page's hash); gated / anonymous pages have none */
  async function episodeIds(
    client: JutsuClient,
    path: string,
  ): Promise<{ pviewId: string; category: string; durationS?: number; resumeS?: number; hash: string }> {
    client.playerHash = null;
    const html = await client.get("/" + path);
    const meta = site.parseEpisodeMeta(html, path);
    if (!client.playerHash || !meta.pviewId || !meta.category) {
      if (client.loginHash === "")
        throw new ServiceError("login_required", "the jut.su session is anonymous");
      if (html.indexOf(site.re.GATED_MARK) >= 0)
        throw new ServiceError("gated", "the episode needs Jutsu+ (no player ids on the page)");
      throw new ServiceError("parse", "episode " + path + ": no player ids on the page");
    }
    pageHashes[userKey(client) + "|" + path] = { at: now(), value: client.playerHash };
    return {
      pviewId: meta.pviewId,
      category: meta.category,
      durationS: meta.durationS,
      resumeS: meta.resumeS,
      hash: client.playerHash,
    };
  }

  /** one progress GET that must answer "ok" */
  async function mustOk(
    client: JutsuClient,
    req: { path: string; params: { [k: string]: string } },
    what: string,
  ): Promise<void> {
    const reply = (await client.get(req.path, req.params)).trim();
    if (reply !== site.re.AJAX_OK)
      throw new ServiceError("parse", what + ": the site answered " + JSON.stringify(reply.slice(0, 40)));
  }

  /**
   * Where the «viewed» save before the player's end mark is put: the position of the play (what its next periodic
   * save would have reported), kept below the end; the last second when the play gave none the site would save as
   * viewed. A video shorter than that gets the same save as a manual mark (`manualViewedPositionS`): the pair viewed
   * save + end mark is the one proven not to touch other episodes.
   */
  function endSavePositionS(positionS: unknown, durationS: unknown): number {
    const d = typeof durationS === "number" && isFinite(durationS) ? durationS : undefined;
    if (typeof positionS !== "number" || !isFinite(positionS) || positionS < SITE_CONST.VIEWED_AFTER_S)
      return site.manualViewedPositionS(d);
    const at = Math.floor(positionS);
    return d !== undefined && d > 1 && at > Math.floor(d) - 1 ? Math.floor(d) - 1 : at;
  }

  /** an episode that is not the tile's: the «viewed» save and the end mark of the site player */
  async function markDirect(client: JutsuClient, path: string): Promise<void> {
    const ids = await episodeIds(client, path);
    const key = userKey(client) + "|" + ids.pviewId;
    nextSeq(key); // a save of this episode that is still being retried must not land after the end mark
    await mustOk(
      client,
      {
        path: SITE_CONST.AJAX_PREVIOUSLY_VIEWED,
        params: site.viewedTimeParams(
          ids.hash,
          ids.pviewId,
          ids.category,
          site.manualViewedPositionS(ids.durationS),
          { markAsViewed: true },
        ),
      },
      "viewed save of " + path,
    );
    await mustOk(
      client,
      {
        path: SITE_CONST.AJAX_PREVIOUSLY_VIEWED,
        params: site.viewedEndParams(ids.hash, ids.pviewId, ids.category, ids.durationS),
      },
      "end mark of " + path,
    );
    endedKeys[key] = ++seqCounter;
    prune(endedKeys);
  }

  /**
   * The tile's «Просмотрено» for the episode the tile shows; null = the site did not finish that episode. The site
   * answers with the tile as it is afterwards, also when it sat on another episode and nothing was changed, so the
   * answer is held against `expected` (the episode after this one on the anime page; null = none, undefined = not
   * known). Not known = any other episode in the answer counts as "moved on": the caller must have read the tile
   * just before (Home's «Эту серию» does).
   */
  async function markByTile(
    client: JutsuClient,
    pointer: QueuePointer,
    expected: string | null | undefined,
  ): Promise<{ pointer: QueuePointer | null } | null> {
    let hash = await homeHash(client, false);
    let reply = await client.post(
      SITE_CONST.AJAX_NEXT_ACTION,
      site.nextWatchedForm(hash, pointer.pviewId, pointer.category),
    );
    let res = site.parseNextWatched(reply);
    if (!res) {
      hash = await homeHash(client, true); // a cached hash the site no longer takes
      reply = await client.post(
        SITE_CONST.AJAX_NEXT_ACTION,
        site.nextWatchedForm(hash, pointer.pviewId, pointer.category),
      );
      res = site.parseNextWatched(reply);
    }
    if (!res) {
      log("service: next action reply " + JSON.stringify(reply.trim().slice(0, 80)));
      return null;
    }
    let next: QueuePointer | null = null;
    if (res.kind === "end") {
      if (typeof expected === "string") return null; // an episode follows: this tile was not on ours
    } else {
      // the tile still shows the same episode, or one that does not follow ours: nothing was finished
      if (res.path === pointer.path || res.pviewId === pointer.pviewId) return null;
      if (expected !== undefined && res.path !== expected) return null;
      next = { path: res.path, pviewId: res.pviewId, category: pointer.category };
    }
    const key = userKey(client) + "|" + pointer.pviewId;
    nextSeq(key);
    endedKeys[key] = ++seqCounter;
    prune(endedKeys);
    return { pointer: next };
  }

  /** the running `markWatched` call of an account and anime: the next one waits for it */
  const markTurns: { [key: string]: Promise<void> } = {};

  const table: HandlerTable = {
    about: (p) =>
      run("about", p, async () => ({
        version: typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "dev",
        node: process.version + " (ca: " + caMode() + ")",
      })),

    login: (p) => {
      // a fresh login starts from an empty jar: stale cookies must not mix with the new account
      const client = makeClient(undefined, p && p.ua);
      const login = p && typeof p.login === "string" ? p.login.trim() : "";
      const run1 = async (): Promise<{ login: string }> => {
        if (!login || typeof p.password !== "string" || !p.password)
          throw bad("login and password are required");
        const masked = maskLogin(login);
        client.forgetLoginHashes();
        await client.post("/", site.loginForm(login, p.password), { ajax: false });
        client.forgetLoginHashes();
        await client.get("/");
        if (!client.loginHash || !client.hasLoginCookies()) {
          log(
            "service: login " +
              masked +
              " failed (hash " +
              (client.loginHash ? "set" : "empty") +
              ", cookies " +
              (client.hasLoginCookies() ? "set" : "missing") +
              ")",
          );
          throw new ServiceError("auth_failed", "wrong login or password");
        }
        client.setLogin(login);
        log("service: login " + masked + " ok");
        return { login };
      };
      return run1().then(
        (data): Reply<{ login: string }> => ({ ok: true, data, session: client.session() }),
        (e) => {
          const r = toErrorReply(e); // a failed login never carries a session (the app must not persist it)
          if (r.code === "internal") log("service: login crashed: " + r.message);
          return r;
        },
      );
    },

    logout: (p) => run("logout", p, async () => ({})),

    home: (p) =>
      run("home", p, async (c) => {
        const html = await c.get("/");
        return site.parseHome(html);
      }),

    search: (p) =>
      run("search", p, async (c) => {
        const query = typeof p.query === "string" ? p.query.trim() : "";
        if (!query) throw bad("query is required");
        const page = p.page && p.page > 0 ? Math.floor(p.page) : 1;
        const body = await c.post(SITE_CONST.SEARCH_PATH, site.searchForm(query, page));
        return site.parseCatalog(body, page);
      }),

    filters: (p) =>
      run("filters", p, async (c) => {
        const key = userKey(c);
        const hit = fresh(filtersCache, key, FILTERS_TTL_MS);
        if (hit) return hit;
        const value = site.parseFilters(await c.get(SITE_CONST.SEARCH_PATH));
        filtersCache[key] = { at: now(), value };
        return value;
      }),

    catalog: (p) =>
      run("catalog", p, async (c) => {
        let path: string;
        try {
          path = site.browsePath(p.genres || [], p.years || [], p.order || "");
        } catch (e) {
          throw bad("bad catalogue filter: " + (e as Error).message);
        }
        const page = p.page && p.page > 0 ? Math.floor(p.page) : 1;
        const body = await c.post(path, site.searchForm("", page));
        return site.parseCatalog(body, page);
      }),

    anime: (p) =>
      run("anime", p, async (c) => {
        const slug = requireString(p.slug, "slug");
        if (!/^[A-Za-z0-9_-]+$/.test(slug)) throw bad("bad slug: " + slug);
        const key = userKey(c) + "|" + slug;
        const hit = fresh(animeCache, key, ANIME_TTL_MS);
        if (hit) return hit;
        const html = await c.get("/" + slug + "/");
        const sections = site.hubSections(html);
        let value: AnimeDetails;
        if (sections.length) {
          const pages: { [k: string]: string } = {};
          for (const s of sections) pages[s] = await c.get("/" + s.replace(/^\/+|\/+$/g, "") + "/");
          value = site.parseAnime(html, slug, pages);
        } else value = site.parseAnime(html, slug);
        animeCache[key] = { at: now(), value };
        return value;
      }),

    episode: (p) =>
      run("episode", p, async (c) => {
        requireString(p.ua, "ua"); // video URLs are signed for the UA of this very fetch (the client sends it)
        const path = cleanPath(p.path);
        const html = await c.get("/" + path);
        if (c.playerHash) pageHashes[userKey(c) + "|" + path] = { at: now(), value: c.playerHash };
        const details = site.parseEpisode(html, path);
        return { ...details, ua: c.ua };
      }),

    progress: (p) =>
      run("progress", p, async (c) => {
        const path = cleanPath(p.path);
        const pviewId = requireString(p.pviewId, "pviewId");
        const category = requireString(p.category, "category");
        if (typeof p.positionS !== "number" || !isFinite(p.positionS)) throw bad("positionS is required");
        const positionS = Math.floor(p.positionS);
        if (!site.saveRequest("probe", pviewId, category, positionS, !!p.endMarked))
          return { sent: false, reply: "" };
        const key = userKey(c) + "|" + pviewId;
        const seq = nextSeq(key);
        const superseded = (): boolean => latestSeq[key] > seq;
        let viewedEndpoint = false;
        try {
          const reply = await sendProgress(
            c,
            path,
            (hash) => {
              // an end mark that went through in this process outranks what the app thinks
              const req = site.saveRequest(
                hash,
                pviewId,
                category,
                positionS,
                !!p.endMarked || endedKeys[key] !== undefined,
              );
              if (!req) throw new ServiceError("internal", "saveRequest changed its mind");
              viewedEndpoint = req.path === SITE_CONST.AJAX_PREVIOUSLY_VIEWED;
              return req;
            },
            superseded,
          );
          if (viewedEndpoint) dropAnime(c, path);
          return { sent: true, reply };
        } catch (e) {
          if (e instanceof SupersededError) return { sent: false, reply: "superseded" };
          throw e;
        }
      }),

    markEnded: (p) =>
      run("markEnded", p, async (c) => {
        const path = cleanPath(p.path);
        const pviewId = requireString(p.pviewId, "pviewId");
        const category = requireString(p.category, "category");
        const key = userKey(c) + "|" + pviewId;
        nextSeq(key); // every older save of this episode still being retried is dropped from now on
        // never the end mark on its own: the site then resets the saved position of another started episode. The
        // save of this very episode goes right before it, whatever this play has saved so far
        const at = endSavePositionS(p.positionS, p.durationS);
        const saved = await sendProgress(c, path, (hash) => ({
          path: SITE_CONST.AJAX_PREVIOUSLY_VIEWED,
          params: site.viewedTimeParams(hash, pviewId, category, at, { markAsViewed: true }),
        }));
        if (saved !== "ok") return { reply: saved };
        const reply = await sendProgress(c, path, (hash) => ({
          path: SITE_CONST.AJAX_PREVIOUSLY_VIEWED,
          params: site.viewedEndParams(hash, pviewId, category, p.durationS),
        }));
        if (reply === "ok") {
          endedKeys[key] = ++seqCounter;
          prune(endedKeys);
        }
        dropAnime(c, path);
        return { reply };
      }),

    markWatched: (p) =>
      run("markWatched", p, (c) => {
        const slug = requireString(p.slug, "slug");
        if (!/^[A-Za-z0-9_-]+$/.test(slug)) throw bad("bad slug: " + slug);
        /** a path of this anime, nothing else: no request of this call may reach another anime */
        const own = (raw: unknown): string => {
          const path = cleanPath(raw as string);
          const m = site.re.RE_EPISODE_PATH.exec(path);
          if (!m || m[1] !== slug) throw bad("path " + path + " is not an episode of " + slug);
          return path;
        };
        if (!Array.isArray(p.paths)) throw bad("paths is required");
        if (p.paths.length > MARK_MAX_PATHS) throw bad("at most " + MARK_MAX_PATHS + " paths per call");
        const paths = p.paths.map(own);
        let pointer: QueuePointer | null | undefined;
        if (p.pointer === null) pointer = null;
        else if (p.pointer && typeof p.pointer === "object") {
          pointer = {
            path: own(p.pointer.path),
            pviewId: requireString(p.pointer.pviewId, "pointer.pviewId"),
            category: requireString(p.pointer.category, "pointer.category"),
          };
          if (!PVIEW_ID.test(pointer.pviewId) || !PVIEW_ID.test(pointer.category))
            throw bad("bad pointer ids");
        }
        let following: (string | null)[] | undefined;
        if (p.following !== undefined) {
          if (!Array.isArray(p.following) || p.following.length !== paths.length)
            throw bad("following must name one episode (or null) per path");
          following = p.following.map((f) => (f === null ? null : cleanPath(f)));
        }
        let settle: { path: string; mode: "end" | "resume" } | undefined;
        if (p.settle) {
          if (p.settle.mode !== "end" && p.settle.mode !== "resume") throw bad("bad settle mode");
          settle = { path: own(p.settle.path), mode: p.settle.mode };
        }

        const work = async (): Promise<Result<"markWatched">> => {
          const started = now();
          const marked: string[] = [];
          let settled: boolean | undefined;
          let failed: ErrorCode | undefined;
          try {
            for (let i = 0; i < paths.length; i++) {
              const path = paths[i];
              if (marked.length > 0 && now() - started >= MARK_BUDGET_MS) break;
              if (pointer === undefined) pointer = await readPointer(c, slug);
              const byTile =
                pointer && pointer.path === path
                  ? await markByTile(c, pointer, following ? following[i] : undefined)
                  : null;
              if (byTile) pointer = byTile.pointer;
              else {
                pointer = undefined; // the direct mark moves the tile behind this episode (also when it fails halfway)
                await markDirect(c, path);
              }
              marked.push(path);
            }
            if (settle && marked.length === paths.length) {
              pointer = undefined;
              if (settle.mode === "end") {
                // the pair the player sends at the end of an episode. Never the end mark alone: the player does not
                // send it without that episode's own save, and the site then resets the saved position of another
                // started episode, also of another anime (seen live)
                await markDirect(c, settle.path);
                settled = true;
              } else {
                // a save at the saved position, as the player sends it (any save moves the tile there)
                const ids = await episodeIds(c, settle.path);
                const req =
                  typeof ids.resumeS === "number"
                    ? site.saveRequest(ids.hash, ids.pviewId, ids.category, Math.floor(ids.resumeS), false)
                    : null;
                // false = nothing to send (no saved position); a request that fails leaves `settled` out
                if (req) await mustOk(c, req, "position save of " + settle.path);
                settled = req !== null;
              }
            }
          } catch (e) {
            // the episodes finished before the failure must reach the app: the error travels with them
            if (marked.length === 0) throw e;
            const r = toErrorReply(e);
            failed = r.code;
            pointer = undefined;
            log("service: markWatched stopped after " + marked.length + ": " + r.code + ": " + r.message);
          } finally {
            if (marked.length > 0 || settle) delete animeCache[userKey(c) + "|" + slug];
          }
          const out: Result<"markWatched"> = { marked };
          if (pointer !== undefined) out.pointer = pointer;
          if (settled !== undefined) out.settled = settled;
          if (failed) out.failed = failed;
          return out;
        };
        // one call per anime at a time, in the order they came: a call the app gave up waiting for must not be
        // overtaken by the settle call that follows it
        const key = userKey(c) + "|" + slug;
        const turn = (markTurns[key] || Promise.resolve()).then(work, work);
        const tail = turn.then(
          () => undefined,
          () => undefined,
        );
        markTurns[key] = tail;
        tail.then(() => {
          if (markTurns[key] === tail) delete markTurns[key];
        });
        return turn;
      }),

    artwork: (p) =>
      run("artwork", p, async (c) => {
        const raw = p && Array.isArray(p.items) ? p.items : null;
        if (!raw) throw bad("items is required");
        if (raw.length > MAX_ITEMS) throw bad("at most " + MAX_ITEMS + " items");
        const items: ArtworkQuery[] = raw.map((it) => cleanArtworkQuery(it));
        const enrich: ResolveDeps["enrich"] = async (slug) => {
          // the facts block only (never throws, works for franchise hubs too); a cached full page is used when there
          const hit = fresh(animeCache, userKey(c) + "|" + slug, ANIME_TTL_MS);
          if (hit) {
            const y = (hit.years || "").match(/\d{4}/g) || [];
            return { original: hit.originalTitle, years: y.map((v) => parseInt(v, 10)) };
          }
          const facts = site.parseAnimeFacts(await c.get("/" + slug + "/"));
          return { original: facts.originalTitle, years: facts.years };
        };
        const t0 = Date.now();
        const art = await resolveArtwork(items, {
          anilist,
          kitsu,
          enrich,
          deadline: t0 + (deps.artworkBudgetMs || ARTWORK_BUDGET_MS),
          log,
        });
        const total = Object.keys(art).length;
        const hits = Object.keys(art).filter((k) => art[k] !== null).length;
        log(
          "service: artwork " +
            items.length +
            " asked, " +
            hits +
            " matched, " +
            (total - hits) +
            " none, " +
            (items.length - total) +
            " undecided in " +
            (Date.now() - t0) +
            " ms",
        );
        return { art };
      }),

    nowPlaying: (p) =>
      run("nowPlaying", p, async () => {
        const st = statusFor();
        st.report({
          state:
            p.state === "playing" || p.state === "paused" || p.state === "buffering" ? p.state : "stopped",
          path: String(p.path || ""),
          slug: String(p.slug || ""),
          animeTitle: String(p.animeTitle || ""),
          title: typeof p.title === "string" ? p.title : undefined,
          season: typeof p.season === "number" ? p.season : undefined,
          episode: typeof p.episode === "number" ? p.episode : undefined,
          positionS: Number(p.positionS) || 0,
          durationS: Number(p.durationS) || 0,
          quality: typeof p.quality === "number" ? p.quality : undefined,
        });
        return { port: st.listeningPort() };
      }),

    proxyUrl: (p) =>
      run("proxyUrl", p, async () => {
        const url = requireString(p.url, "url");
        if (isAllowedImage(url)) return { url: await proxy.imageUrlFor(url) };
        const ua = requireString(p.ua, "ua");
        if (!/^https?:\/\/[^\s]+$/i.test(url) || !isAllowedUpstream(url)) throw bad("bad url");
        return { url: await proxy.urlFor(url, ua) };
      }),

    // phone pairing: no jut.su client involved, and nothing here is ever logged (credentials, codes)
    pairStart: (p) =>
      pair.start(!!(p && p.renew)).then(
        (data): Reply<typeof data> => ({ ok: true, data }),
        (e) => {
          log("service: pairStart failed: " + ((e && e.message) || e));
          return toErrorReply(new ServiceError("network", "pairing unavailable: " + ((e && e.message) || e)));
        },
      ),

    pairPoll: async (p) => ({ ok: true, data: pair.poll(requireString(p && p.code, "code")) }),

    pairResult: async (p) => {
      pair.result(
        requireString(p && p.code, "code"),
        !!p.ok,
        typeof p.message === "string" ? p.message : undefined,
      );
      return { ok: true, data: {} };
    },

    pairStop: async () => {
      pair.stop();
      return { ok: true, data: {} };
    },
  };
  return table;
}

/** the process-wide table (index.ts and the dev server) */
let shared: HandlerTable | null = null;
export const sharedProxy = new StreamProxy();
export function getHandlers(): HandlerTable {
  if (!shared) shared = createHandlers({ proxy: sharedProxy });
  return shared;
}

export function isMethod(name: string): name is keyof HandlerTable {
  return Object.prototype.hasOwnProperty.call(getHandlers(), name);
}

/** method name + JSON params → reply (never throws) */
export async function dispatch(method: string, params: unknown): Promise<Reply<unknown> | ErrorReply> {
  if (!isMethod(method)) return { ok: false, code: "bad_request", message: "unknown method " + method };
  const p = params && typeof params === "object" ? params : {};
  const h = getHandlers()[method] as (p: unknown) => Promise<Reply<unknown> | ErrorReply>;
  try {
    return await h(p);
  } catch (e) {
    return toErrorReply(e);
  }
}
