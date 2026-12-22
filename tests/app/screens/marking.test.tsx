import "../setup";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MARK_MAX_PATHS } from "../../../shared/api";
import type { QueuePointer } from "../../../shared/api";
import type { AnimeDetails, EpisodeRef, Home } from "../../../shared/types";
import { t } from "../../../app/src/i18n/ru";
import { nav } from "../../../app/src/nav";
import { ServiceError, setTransport } from "../../../app/src/platform/bridge";
import { storage } from "../../../app/src/platform/storage";
import { runMarking } from "../../../app/src/screens/marking";
import { toast } from "../../../app/src/ui/Feedback";
import { dialogLayer } from "../../../app/src/ui/overlay";

const p = (n: number) => "a/episode-" + n + ".html";

function anime(n: number, watched: number[] = []): AnimeDetails {
  const episodes: EpisodeRef[] = Array.from({ length: n }, (_x, i) => ({
    path: p(i + 1),
    number: i + 1,
    kind: "episode",
    label: i + 1 + " серия",
    watched: watched.indexOf(i + 1) >= 0,
  }));
  return {
    slug: "a",
    title: "A",
    poster: "p",
    genres: [],
    ongoing: false,
    seasons: [{ title: "", episodes }],
  };
}

const ptr = (n: number): QueuePointer => ({ path: p(n), pviewId: "v" + n, category: "c" });
const homeWith = (tilePath: string | null, extra: Partial<Home> = {}): Home => ({
  loggedIn: true,
  queue: tilePath
    ? [
        {
          slug: "a",
          title: "A",
          episodePath: tilePath,
          episodeLabel: "x",
          poster: "p",
          progressPct: 0,
          number: 1,
          pviewId: "v1",
          category: "c",
        },
      ]
    : [],
  newEpisodes: [],
  recommendations: [],
  ...extra,
});

interface Sent {
  method: string;
  params: Record<string, unknown>;
}
let sent: Sent[];
let handlers: Record<string, (params: Record<string, unknown>) => unknown | Promise<unknown>>;
let toastShow: ReturnType<typeof vi.spyOn>;

const ok = (data: unknown) => ({ ok: true, data });
/** the call without the transport's own extras (session, ua) */
const shape = (s: Sent) => {
  const { session: _s, ua: _u, ...rest } = s.params;
  return { method: s.method, ...rest };
};
const marks = () => sent.filter((s) => s.method === "markWatched");
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_x, i) => p(a + i));
/** the episode after each of `paths` on a page of `total` episodes (null after the last) */
const fol = (paths: string[], total: number) =>
  paths.map((x) => {
    const n = Number(/episode-(\d+)/.exec(x)![1]);
    return n < total ? p(n + 1) : null;
  });
const tick = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  localStorage.clear();
  sent = [];
  handlers = {};
  setTransport((method, params) => {
    sent.push({ method, params });
    const h = handlers[method];
    return Promise.resolve(
      (h ? h(params) : { ok: false, code: "bad_request", message: "no reply" }) as never,
    );
  });
  toastShow = vi.spyOn(toast, "show").mockImplementation(() => undefined);
  dialogLayer.set(null);
});

afterEach(() => {
  vi.restoreAllMocks();
  setTransport(null);
  dialogLayer.set(null);
});

describe("runMarking", () => {
  it("a tile on the first target: the home pointer goes first, then the pointer of each reply, in chunks", async () => {
    const d = anime(30);
    const homes = [homeWith(p(1)), homeWith(p(31), { newEpisodes: [] })];
    handlers.home = () => ok(homes.shift());
    const replies = [
      { marked: range(1, 12), pointer: ptr(13) },
      { marked: range(13, 24), pointer: ptr(25) },
      { marked: range(25, 30), pointer: ptr(31) },
    ];
    handlers.markWatched = () => ok(replies.shift());

    const out = await runMarking(d, { kind: "all" });

    expect(MARK_MAX_PATHS).toBe(12);
    expect(sent.map(shape)).toEqual([
      { method: "home" },
      {
        method: "markWatched",
        slug: "a",
        paths: range(1, 12),
        following: fol(range(1, 12), 30),
        pointer: ptr(1),
      },
      {
        method: "markWatched",
        slug: "a",
        paths: range(13, 24),
        following: fol(range(13, 24), 30),
        pointer: ptr(13),
      },
      {
        method: "markWatched",
        slug: "a",
        paths: range(25, 30),
        following: fol(range(25, 30), 30),
        pointer: ptr(25),
      },
      { method: "home" },
    ]);
    expect(out).toEqual({ marked: range(1, 30) });
    expect(toastShow).toHaveBeenCalledWith(t("mark.done", { n: 30, w: "серий" }));
    expect(dialogLayer.get()).toBeNull();
  });

  it("no tile: pointer null in the first call; a reply without a pointer leaves the key out of the next call", async () => {
    handlers.home = () => ok(homeWith(null));
    const replies = [{ marked: range(1, 12) }, { marked: range(13, 14), pointer: null }];
    handlers.markWatched = () => ok(replies.shift());

    const out = await runMarking(anime(14), { kind: "all" });

    const m = marks().map(shape);
    expect(m[0]).toEqual({
      method: "markWatched",
      slug: "a",
      paths: range(1, 12),
      following: fol(range(1, 12), 14),
      pointer: null,
    });
    expect(m[1]).toEqual({
      method: "markWatched",
      slug: "a",
      paths: range(13, 14),
      following: fol(range(13, 14), 14),
    });
    expect("pointer" in marks()[1].params).toBe(false);
    expect(out.marked).toEqual(range(1, 14));
  });

  it("a tile without ids leaves the pointer out of the first call (the service reads Home)", async () => {
    const h = homeWith(p(1));
    delete h.queue[0].pviewId;
    handlers.home = () => ok(h);
    handlers.markWatched = () => ok({ marked: [p(1)] });
    await runMarking(anime(2), { kind: "only", path: p(1) });
    expect("pointer" in marks()[0].params).toBe(false);
  });

  it("settles the tile with one more call when the marking left it behind", async () => {
    // 3..20 are watched, the gap 2 is marked, no tile: the end mark of 20 puts the tile behind what is watched
    handlers.home = () => ok(homeWith(null));
    handlers.markWatched = (params) =>
      ok(params.settle ? { marked: [], settled: true } : { marked: [p(2)], pointer: null });

    const out = await runMarking(anime(30, [1].concat(range(3, 20).map((_x, i) => i + 3))), {
      kind: "only",
      path: p(2),
    });

    expect(sent.map(shape)).toEqual([
      { method: "home" },
      { method: "markWatched", slug: "a", paths: [p(2)], following: [p(3)], pointer: null },
      { method: "markWatched", slug: "a", paths: [], settle: { path: p(20), mode: "end" } },
      { method: "home" },
    ]);
    expect(out).toEqual({ marked: [p(2)] });
  });

  it("partial: the following key is absent from every call with paths (and from the settle call)", async () => {
    handlers.home = () => ok(homeWith(p(2)));
    handlers.markWatched = (params) => ok({ marked: params.paths, pointer: null });
    await runMarking(anime(30, [3]), { kind: "only", path: p(2) }, true);
    const m = marks();
    expect(m).toHaveLength(2); // the paths call and the settle call
    for (const c of m) expect("following" in c.params).toBe(false);
    expect(shape(m[0])).toEqual({
      method: "markWatched",
      slug: "a",
      paths: [p(2)],
      pointer: { path: p(2), pviewId: "v1", category: "c" },
    });
  });

  it("partial: a tile that moved on (or is gone) is not marked; the fresh Home is kept", async () => {
    for (const fresh of [homeWith(p(3)), homeWith(null)]) {
      sent.length = 0;
      toastShow.mockClear();
      handlers.home = () => ok(fresh);
      handlers.markWatched = (params) => ok({ marked: params.paths, pointer: null });
      const out = await runMarking(anime(5), { kind: "only", path: p(2) }, true);
      expect(out).toEqual({ marked: [] });
      expect(sent.map((x) => x.method)).toEqual(["home"]);
      expect(storage.getHomeCache()).toEqual(fresh);
      expect(toastShow).toHaveBeenCalledWith(t("mark.moved"));
      expect(dialogLayer.get()).toBeNull();
    }
  });

  it("a stop is acknowledged in the dialog while the running call finishes", async () => {
    handlers.home = () => ok(homeWith(null));
    let release: (v: unknown) => void = () => undefined;
    handlers.markWatched = () => new Promise((r) => (release = r));
    const run = runMarking(anime(3), { kind: "all" });
    await tick();
    await tick();
    expect(dialogLayer.get()?.text).toBe(t("mark.progress.text", { done: 0, total: 3 }));
    dialogLayer.get()!.actions[0].onSelect();
    expect(dialogLayer.get()?.text).toBe(t("mark.stopping"));
    dialogLayer.get()!.onClose(); // Back on top of it changes nothing
    expect(dialogLayer.get()?.text).toBe(t("mark.stopping"));
    release(ok({ marked: [p(1)], pointer: null }));
    const out = await run;
    expect(out).toEqual({ marked: [p(1)] });
    expect(marks()).toHaveLength(1);
    expect(dialogLayer.get()).toBeNull();
  });

  it("the screen changed meanwhile (a deep link): a failure is a toast, not a dialog on top of the new screen", async () => {
    nav.reset("home");
    handlers.home = () => ok(homeWith(null));
    let fail: (v: unknown) => void = () => undefined;
    handlers.markWatched = () => new Promise((r) => (fail = r));
    const run = runMarking(anime(3), { kind: "all" });
    await tick();
    await tick();
    // what the app shell does on a deep link: Back on the open dialog, drop it, open the target
    dialogLayer.get()!.onClose();
    dialogLayer.set(null);
    nav.push("anime", { slug: "other" });
    fail({ ok: false, code: "network", message: "x" });
    const out = await run;
    expect(out).toEqual({ marked: [], error: "network" });
    expect(dialogLayer.get()).toBeNull();
    expect(toastShow).toHaveBeenCalledWith(t("mark.failed"));
    nav.reset("home");
  });

  it("the settle call carries no following", async () => {
    handlers.home = () => ok(homeWith(null));
    handlers.markWatched = (params) => ok({ marked: params.paths, pointer: null });
    await runMarking(anime(30, [3]), { kind: "only", path: p(2) });
    expect("following" in marks()[0].params).toBe(true);
    expect(marks()[1].params.paths).toEqual([]);
    expect("following" in marks()[1].params).toBe(false);
  });

  it("the home cache is replaced by the last home reply", async () => {
    const first = homeWith(p(1));
    const last = homeWith(p(2), { recommendations: [{ slug: "z", title: "Z", poster: "p" }] });
    const homes = [first, last];
    handlers.home = () => ok(homes.shift());
    handlers.markWatched = () => ok({ marked: [p(1)], pointer: ptr(2) });
    await runMarking(anime(3), { kind: "only", path: p(1) });
    expect(storage.getHomeCache()).toEqual(last);
  });

  it("nothing to mark: no site call, the «всё отмечено» toast", async () => {
    const out = await runMarking(anime(3, [1, 2, 3]), { kind: "all" });
    expect(sent).toEqual([]);
    expect(out).toEqual({ marked: [] });
    expect(toastShow).toHaveBeenCalledWith("Здесь уже всё отмечено");
    expect(dialogLayer.get()).toBeNull();
  });

  it("the progress dialog has «Остановить» as its first action", async () => {
    let release: (v: unknown) => void = () => undefined;
    handlers.home = () => {
      handlers.home = () => ok(homeWith(null));
      return new Promise((r) => (release = r));
    };
    const run = runMarking(anime(2), { kind: "all" });
    await tick();
    const dlg = dialogLayer.get();
    expect(dlg?.title).toBe(t("mark.progress.title"));
    expect(dlg?.actions[0]).toMatchObject({ id: "stop", label: "Остановить" });
    handlers.markWatched = () => ok({ marked: range(1, 2) });
    release(ok(homeWith(null)));
    await run;
  });

  it("stop during the first call: no further markWatched with paths, only what was marked is reported", async () => {
    let release: (v: unknown) => void = () => undefined;
    handlers.home = () => ok(homeWith(null));
    handlers.markWatched = () => new Promise((r) => (release = r));
    const run = runMarking(anime(30), { kind: "all" });
    await tick();
    await tick();
    expect(marks()).toHaveLength(1);
    dialogLayer.get()!.actions[0].onSelect();
    release(ok({ marked: range(1, 12), pointer: null }));
    const out = await run;

    expect(marks()).toHaveLength(1);
    expect(out).toEqual({ marked: range(1, 12) });
    expect(toastShow).toHaveBeenCalledWith(t("mark.partial", { done: 12, total: 30 }));
    expect(dialogLayer.get()).toBeNull();
  });

  it("Back (the dialog's onClose) stops the run as well", async () => {
    let release: (v: unknown) => void = () => undefined;
    handlers.home = () => ok(homeWith(null));
    handlers.markWatched = () => new Promise((r) => (release = r));
    const run = runMarking(anime(30), { kind: "all" });
    await tick();
    await tick();
    dialogLayer.get()!.onClose();
    release(ok({ marked: range(1, 12), pointer: null }));
    const out = await run;
    expect(marks()).toHaveLength(1);
    expect(out.marked).toEqual(range(1, 12));
  });

  it("a service error ends the run: outcome.error, an error dialog, the earlier marks reported", async () => {
    handlers.home = () => ok(homeWith(null));
    const replies = [
      ok({ marked: range(1, 12), pointer: null }),
      { ok: false, code: "network", message: "x" },
    ];
    handlers.markWatched = () => replies.shift();

    const out = await runMarking(anime(30), { kind: "all" });

    expect(out.error).toBe("network");
    expect(out.marked).toEqual(range(1, 12));
    const dlg = dialogLayer.get();
    expect(dlg?.title).toBe(t("mark.failed"));
    expect(String(dlg?.text)).toContain(t("mark.partial", { done: 12, total: 30 }));
    // the home cache is still refreshed for what was marked
    expect(sent[sent.length - 1].method).toBe("home");
    dlg!.actions[0].onSelect();
    expect(dialogLayer.get()).toBeNull();
  });

  it("a call that failed after some episodes: its marks count, the run ends with that error", async () => {
    handlers.home = () => ok(homeWith(null));
    const replies = [ok({ marked: range(1, 5), failed: "gated" })];
    handlers.markWatched = () => replies.shift();

    const out = await runMarking(anime(30), { kind: "all" });

    expect(out).toEqual({ marked: range(1, 5), error: "gated" });
    expect(marks().length).toBe(1); // the rest is not tried
    const dlg = dialogLayer.get();
    expect(dlg?.title).toBe(t("mark.failed"));
    expect(String(dlg?.text)).toContain(t("err.plus.text"));
    expect(String(dlg?.text)).toContain(t("mark.partial", { done: 5, total: 30 }));
    expect(sent[sent.length - 1].method).toBe("home");
    dlg!.actions[0].onSelect();
  });

  it("a session that expired mid-call: the next call goes out (the bridge signs in again for it)", async () => {
    handlers.home = () => ok(homeWith(null));
    const replies = [
      ok({ marked: range(1, 2), failed: "login_required" }),
      ok({ marked: range(3, 4), pointer: null }),
    ];
    handlers.markWatched = () => replies.shift();

    const out = await runMarking(anime(4), { kind: "all" });

    expect(out).toEqual({ marked: range(1, 4) });
    expect(marks().map(shape)).toEqual([
      { method: "markWatched", slug: "a", paths: range(1, 4), following: fol(range(1, 4), 4), pointer: null },
      { method: "markWatched", slug: "a", paths: range(3, 4), following: fol(range(3, 4), 4) },
    ]);
  });

  it("a failed call with nothing reported still refreshes Home (the site may hold marks of a call that timed out)", async () => {
    handlers.home = () => ok(homeWith(null));
    handlers.markWatched = () => ({ ok: false, code: "network", message: "timeout" });

    const out = await runMarking(anime(3), { kind: "all" });

    expect(out).toEqual({ marked: [], error: "network" });
    expect(sent.map((x) => x.method)).toEqual(["home", "markWatched", "home"]);
    dialogLayer.get()!.actions[0].onSelect();
  });

  it("an error still applies the settle for what was marked", async () => {
    handlers.home = () => ok(homeWith(null));
    const replies = [
      ok({ marked: range(1, 3), pointer: null }),
      { ok: false, code: "network", message: "x" },
      ok({ marked: [], settled: true }),
    ];
    handlers.markWatched = () => replies.shift();
    // 4 and 5 are watched: marking 1..15 in chunks of 12 fails after 1..3, which leaves the tile on the watched 4
    const d = anime(20, [4, 5]);
    const out = await runMarking(d, { kind: "upTo", path: p(15) });
    expect(out.error).toBe("network");
    const settleCall = marks().find((m) => m.params.settle);
    expect(settleCall && shape(settleCall)).toEqual({
      method: "markWatched",
      slug: "a",
      paths: [],
      settle: { path: p(5), mode: "end" },
    });
    dialogLayer.get()!.actions[0].onSelect();
  });

  it("a run that failed with nothing reported still puts back a tile that showed another episode", async () => {
    // the tile is on the started episode 10; marking «только 3» fails (its first request may have gone through)
    const home = homeWith(p(10));
    home.queue[0].progressPct = 40;
    handlers.home = () => ok(home);
    const replies = [{ ok: false, code: "network", message: "x" }, ok({ marked: [], settled: true })];
    handlers.markWatched = () => replies.shift();

    const out = await runMarking(anime(12, [1, 2]), { kind: "only", path: p(3) });

    expect(out).toEqual({ marked: [], error: "network" });
    expect(marks().map(shape)).toEqual([
      {
        method: "markWatched",
        slug: "a",
        paths: [p(3)],
        following: [p(4)],
        pointer: { path: p(10), pviewId: "v1", category: "c" },
      },
      { method: "markWatched", slug: "a", paths: [], settle: { path: p(10), mode: "resume" } },
    ]);
    dialogLayer.get()!.actions[0].onSelect();
  });

  it("a failure before the site was asked settles nothing", async () => {
    const home = homeWith(p(10));
    home.queue[0].progressPct = 40;
    handlers.home = () => ({ ok: false, code: "network", message: "x" });
    const out = await runMarking(anime(12, [1, 2]), { kind: "only", path: p(3) });
    expect(out).toEqual({ marked: [], error: "network" });
    expect(marks()).toHaveLength(0);
    dialogLayer.get()!.actions[0].onSelect();
  });

  it("the error dialog reads as two sentences, whatever the error text ends with", async () => {
    handlers.home = () => ok(homeWith(null));
    for (const code of ["network", "internal"]) {
      const replies = [ok({ marked: range(1, 3), failed: code })];
      handlers.markWatched = () => replies.shift();
      await runMarking(anime(10), { kind: "all" });
      const text = String(dialogLayer.get()?.text);
      expect(text).toMatch(/[.!?…] Отмечено 3 из 10\.$/);
      dialogLayer.get()!.actions[0].onSelect();
    }
  });

  it("a reply that marked nothing ends the run with an error instead of looping", async () => {
    handlers.home = () => ok(homeWith(null));
    handlers.markWatched = () => ok({ marked: [] });
    const out = await runMarking(anime(3), { kind: "all" });
    expect(marks()).toHaveLength(1);
    expect(out.error).toBe("internal");
    dialogLayer.get()!.actions[0].onSelect();
  });

  it("a stop before anything was marked says so", async () => {
    let release: (v: unknown) => void = () => undefined;
    handlers.home = () => ok(homeWith(null));
    handlers.markWatched = () => new Promise((r) => (release = r));
    const run = runMarking(anime(4), { kind: "all" });
    await tick();
    await tick();
    dialogLayer.get()!.actions[0].onSelect();
    // the service had not finished an episode when it looked at the clock: an honest «0 из 4»
    release({ ok: false, code: "network", message: "x" });
    const out = await run;
    expect(out.marked).toEqual([]);
    dialogLayer.get()!.actions[0].onSelect();

    handlers.home = () => new Promise((r) => (release = r));
    const second = runMarking(anime(4), { kind: "all" });
    await tick();
    await tick();
    dialogLayer.get()!.onClose(); // Back while the tile is still being read
    release(ok(homeWith(null)));
    expect(await second).toEqual({ marked: [] });
    expect(marks()).toHaveLength(1); // only the first run's call
    expect(toastShow).toHaveBeenLastCalledWith(t("mark.partial", { done: 0, total: 4 }));
  });

  it("a second run while one is running resolves {marked: []} without calls", async () => {
    let release: (v: unknown) => void = () => undefined;
    handlers.home = () => {
      handlers.home = () => ok(homeWith(null));
      return new Promise((r) => (release = r));
    };
    handlers.markWatched = () => ok({ marked: [p(1)], pointer: null });
    const first = runMarking(anime(2), { kind: "only", path: p(1) });
    await tick();
    const before = sent.length;
    expect(await runMarking(anime(2), { kind: "all" })).toEqual({ marked: [] });
    expect(sent).toHaveLength(before);
    expect(toastShow).toHaveBeenCalledWith(t("mark.busy"));
    release(ok(homeWith(null)));
    expect((await first).marked).toEqual([p(1)]);
    // and afterwards a new run is possible
    handlers.home = () => ok(homeWith(null));
    expect((await runMarking(anime(2), { kind: "only", path: p(2) })).marked).toEqual([p(1)]);
  });

  it("source as a function is awaited", async () => {
    handlers.home = () => ok(homeWith(null));
    handlers.markWatched = () => ok({ marked: [p(1), p(2)], pointer: null });
    const source = vi.fn(() => Promise.resolve(anime(2)));
    const out = await runMarking(source, { kind: "all" });
    expect(source).toHaveBeenCalledTimes(1);
    expect(out).toEqual({ marked: [p(1), p(2)] });
  });

  it("a failing source gives outcome.error and no marking", async () => {
    const out = await runMarking(() => Promise.reject(new ServiceError("cloudflare", "x")), { kind: "all" });
    expect(out).toEqual({ marked: [], error: "cloudflare" });
    expect(sent).toEqual([]);
    expect(dialogLayer.get()?.title).toBe(t("mark.failed"));
    dialogLayer.get()!.actions[0].onSelect();
    const out2 = await runMarking(() => Promise.reject(new Error("boom")), { kind: "all" });
    expect(out2.error).toBe("internal");
    dialogLayer.get()!.actions[0].onSelect();
  });
});
