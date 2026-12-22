import "../setup";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EpisodeDetails } from "../../../shared/types";
import { clearOrphans, PlayerController } from "../../../app/src/player/controller";
import type { ControllerDeps, VideoLike } from "../../../app/src/player/controller";
import { DEFAULT_SETTINGS } from "../../../app/src/platform/storage";
import type { Settings } from "../../../app/src/platform/storage";

class FakeVideo implements VideoLike {
  src = "";
  duration = NaN;
  paused = true;
  ended = false;
  error: { code: number } | null = null;
  private t = 0;
  private map: Record<string, Array<() => void>> = {};
  seekLog: number[] = [];
  playCalls = 0;
  loads = 0;
  get currentTime() {
    return this.t;
  }
  set currentTime(v: number) {
    this.t = v;
    this.seekLog.push(v);
    this.emit("seeking");
    this.emit("seeked");
  }
  play() {
    this.playCalls++;
    this.paused = false;
    this.emit("play");
    return Promise.resolve();
  }
  pause() {
    if (!this.paused) {
      this.paused = true;
      this.emit("pause");
    }
  }
  load() {
    this.loads++;
  }
  removeAttribute(n: string) {
    if (n === "src") this.src = "";
  }
  addEventListener(type: string, fn: () => void) {
    (this.map[type] = this.map[type] || []).push(fn);
  }
  removeEventListener(type: string, fn: () => void) {
    this.map[type] = (this.map[type] || []).filter((f) => f !== fn);
  }
  listenerCount() {
    return Object.keys(this.map).reduce((n, k) => n + this.map[k].length, 0);
  }
  emit(type: string) {
    for (const f of (this.map[type] || []).slice()) f();
  }
  // test helpers
  meta(duration: number) {
    this.duration = duration;
    this.emit("loadedmetadata");
  }
  frame() {
    this.emit("loadeddata");
    this.emit("playing");
  }
  /** play `seconds` of media in 250 ms steps (position moves without a seeking event) */
  async playFor(seconds: number) {
    for (let i = 0; i < seconds * 4; i++) {
      this.t += 0.25;
      await vi.advanceTimersByTimeAsync(250);
    }
  }
  jump(to: number) {
    this.t = to; // unnoticed by `seeking`: the tracker sees a plain position
  }
  fail(code = 4) {
    this.error = { code };
    this.emit("error");
  }
}

function episode(over: Partial<EpisodeDetails> = {}): EpisodeDetails {
  return {
    path: "demo/season-1/episode-3.html",
    slug: "demo",
    label: "Demo 3 серия",
    number: 3,
    season: 1,
    pviewId: "685",
    category: "1",
    durationS: 1420,
    resumeS: 0,
    outroStartS: 1300,
    introStartS: 60,
    introEndS: 150,
    nextPath: "demo/season-1/episode-4.html",
    sources: [
      { quality: 1080, url: "https://v/1080.mp4" },
      { quality: 720, url: "https://v/720.mp4" },
      { quality: 480, url: "https://v/480.mp4" },
    ],
    ua: "TV-UA",
    ...over,
  };
}

interface Rig {
  video: FakeVideo;
  ctl: PlayerController;
  calls: Array<{ method: string; params: Record<string, unknown> }>;
  episodes: EpisodeDetails[];
  failProxy: { on: boolean };
  keepAlive: { subscribed: number; released: number };
  next: Array<{ path: string; chain: number }>;
  toAnime: number;
  notices: string[];
  savedQuality: number[];
  settings: Settings;
  logs: string[];
}

function rig(
  opts: { episodes?: EpisodeDetails[]; settings?: Partial<Settings>; chain?: number; reject?: unknown } = {},
): Rig {
  const video = new FakeVideo();
  const calls: Rig["calls"] = [];
  const eps = opts.episodes || [episode()];
  let epIdx = 0;
  const failProxy = { on: false };
  const keepAlive = { subscribed: 0, released: 0 };
  const settings = { ...DEFAULT_SETTINGS, ...(opts.settings || {}) };
  const r = {
    video,
    calls,
    episodes: eps,
    failProxy,
    keepAlive,
    next: [] as Rig["next"],
    toAnime: 0,
    notices: [] as string[],
    savedQuality: [] as number[],
    settings,
    logs: [] as string[],
  } as unknown as Rig;
  const callFn = (async (method: string, params: Record<string, unknown>) => {
    calls.push({ method, params });
    if (method === "episode") {
      if (opts.reject) throw opts.reject;
      const e = eps[Math.min(epIdx, eps.length - 1)];
      epIdx++;
      return e;
    }
    if (method === "proxyUrl") {
      if (failProxy.on) throw Object.assign(new Error("x"), { name: "ServiceError", code: "internal" });
      return { url: "http://127.0.0.1:9/v/" + String(params.url).split("/").pop() };
    }
    if (method === "progress") return { sent: true, reply: "ok" };
    if (method === "markEnded") return { reply: "ok" };
    throw new Error("unexpected " + method);
  }) as unknown as ControllerDeps["call"];
  const deps: ControllerDeps = {
    call: callFn,
    subscribe: () => {
      keepAlive.subscribed++;
      return () => void keepAlive.released++;
    },
    settings: () => settings,
    saveQuality: (q) => r.savedQuality.push(q),
    notify: (text) => r.notices.push(text),
    now: () => Date.now(),
    userAgent: "TV-UA",
    log: (m) => r.logs.push(m),
  };
  r.ctl = new PlayerController(video, deps, {
    path: "demo/season-1/episode-3.html",
    autoplayChain: opts.chain || 0,
    fromStart: (opts as { fromStart?: boolean }).fromStart,
    onNext: (path, chain) => r.next.push({ path, chain }),
    onToAnime: () => void r.toAnime++,
  });
  return r;
}

const progress = (r: Rig) => r.calls.filter((c) => c.method === "progress").map((c) => c.params);
const ended = (r: Rig) => r.calls.filter((c) => c.method === "markEnded");

/** start, deliver metadata and the first frame */
async function boot(r: Rig, duration = 1420) {
  await r.ctl.start();
  r.video.meta(duration);
  r.video.frame();
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("start", () => {
  it("fetches the episode with the TV's UA and plays the best source directly", async () => {
    const r = rig();
    await r.ctl.start();
    expect(r.calls[0]).toEqual({
      method: "episode",
      params: { path: "demo/season-1/episode-3.html", ua: "TV-UA" },
    });
    expect(r.video.src).toBe("https://v/1080.mp4");
    expect(r.video.playCalls).toBe(1);
    expect(r.ctl.getState().quality).toBe(1080);
    expect(r.ctl.getState().qualities).toEqual([1080, 720, 480]);
    expect(r.ctl.getState().proxy).toBe(false);
  });

  it("starts at the resume point (saved position − 5 s) once the metadata is there", async () => {
    const r = rig({ episodes: [episode({ resumeS: 300 })] });
    await r.ctl.start();
    expect(r.video.seekLog).toEqual([]);
    r.video.meta(1420);
    expect(r.video.currentTime).toBe(295);
    expect(r.notices[0]).toContain("4:55");
    r.video.frame();
    await r.video.playFor(1);
    expect(progress(r)).toEqual([]); // nothing saved before 37 s
  });

  it("fromStart (deep link «сначала») ignores the saved position and starts at 0:00", async () => {
    const r = rig({ episodes: [episode({ resumeS: 300 })], fromStart: true } as Parameters<typeof rig>[0]);
    await r.ctl.start();
    r.video.meta(1420);
    expect(r.video.currentTime).toBe(0);
    expect(r.notices.join(" ")).not.toContain("4:55");
  });

  it("an episode that starts inside the opening with «Пропускать опенинги» begins past it", async () => {
    const r = rig({ episodes: [episode({ resumeS: 100 })], settings: { skipOpening: true } });
    await r.ctl.start();
    r.video.meta(1420);
    expect(r.video.currentTime).toBe(150);
  });

  it("maps service errors to the error state", async () => {
    const gated = rig({ reject: Object.assign(new Error("g"), { name: "ServiceError", code: "gated" }) });
    await gated.ctl.start();
    expect(gated.ctl.getState().phase).toBe("error");
    expect(gated.ctl.getState().error).toEqual({ code: "gated" });
    const login = rig({
      reject: Object.assign(new Error("l"), { name: "ServiceError", code: "login_required" }),
    });
    await login.ctl.start();
    expect(login.ctl.getState().error).toEqual({ code: "login_required" });
    const net = rig({ reject: new Error("boom") });
    await net.ctl.start();
    expect(net.ctl.getState().error).toEqual({ code: "network" });
  });

  it("no sources → the video error state", async () => {
    const r = rig({ episodes: [episode({ sources: [] })] });
    await r.ctl.start();
    expect(r.ctl.getState().error).toEqual({ kind: "video" });
  });
});

describe("progress", () => {
  it("saves after 37 s of played time with the episode's params", async () => {
    const r = rig();
    await boot(r);
    await r.video.playFor(36);
    expect(progress(r)).toEqual([]);
    await r.video.playFor(2);
    expect(progress(r)).toEqual([
      {
        path: "demo/season-1/episode-3.html",
        pviewId: "685",
        category: "1",
        positionS: 37,
        durationS: 1420,
        endMarked: false,
      },
    ]);
    await r.video.playFor(37);
    expect(progress(r).map((p) => p.positionS)).toEqual([37, 74]);
  });

  it("a failing progress call never stops playback and the next save still goes out", async () => {
    const r = rig();
    await boot(r);
    let fail = true;
    const orig = (r.ctl as unknown as { deps: ControllerDeps }).deps.call;
    (r.ctl as unknown as { deps: ControllerDeps }).deps.call = (async (m: string, p: never) => {
      if (m === "progress" && fail) throw new Error("offline");
      return (orig as (m: string, p: never) => Promise<unknown>)(m, p);
    }) as unknown as ControllerDeps["call"];
    await r.video.playFor(38);
    expect(r.video.paused).toBe(false);
    fail = false;
    await r.video.playFor(37);
    expect(progress(r).map((p) => p.positionS)).toEqual([74]); // the failed 37 s save was only logged
    expect(r.logs.some((l) => l.indexOf("progress failed") >= 0)).toBe(true);
  });

  it("the end mark goes out once, later saves carry endMarked", async () => {
    const r = rig();
    await boot(r);
    r.video.jump(1299);
    await r.video.playFor(1); // reaches the outro start
    expect(ended(r)).toHaveLength(1);
    // with the position of the play: the service saves it right before the end mark
    expect(ended(r)[0].params).toEqual({
      path: "demo/season-1/episode-3.html",
      pviewId: "685",
      category: "1",
      durationS: 1420,
      positionS: 1300,
    });
    await r.video.playFor(40);
    expect(ended(r)).toHaveLength(1);
    const ps = progress(r);
    expect(ps.length).toBeGreaterThan(0);
    expect(ps.every((p) => p.endMarked === true)).toBe(true);
  });

  it("leave saves the position once, pauses, empties the element and releases the listeners", async () => {
    const r = rig();
    await boot(r);
    r.video.jump(120);
    await vi.advanceTimersByTimeAsync(250);
    r.ctl.leave();
    await vi.advanceTimersByTimeAsync(10);
    expect(progress(r).map((p) => p.positionS)).toEqual([120]);
    expect(r.video.paused).toBe(true);
    expect(r.video.src).toBe("");
    expect(r.video.loads).toBe(1);
    expect(r.video.listenerCount()).toBe(0);
    r.ctl.leave(); // idempotent
    await vi.advanceTimersByTimeAsync(10);
    expect(progress(r)).toHaveLength(1);
  });

  it("leaving within 10 s (or before the metadata) sends nothing", async () => {
    const r = rig();
    await boot(r);
    r.video.jump(8);
    r.ctl.leave();
    await vi.advanceTimersByTimeAsync(10);
    expect(progress(r)).toEqual([]);
    const r2 = rig({ episodes: [episode({ resumeS: 300 })] });
    await r2.ctl.start();
    r2.ctl.leave(); // the metadata never came: the resume point is not "progress"
    await vi.advanceTimersByTimeAsync(10);
    expect(progress(r2)).toEqual([]);
  });

  it("hide (app in the background) pauses and saves without leaving", async () => {
    const r = rig();
    await boot(r);
    r.video.jump(200);
    r.ctl.hide();
    await vi.advanceTimersByTimeAsync(10);
    expect(r.video.paused).toBe(true);
    expect(progress(r).map((p) => p.positionS)).toEqual([200]);
    expect(r.ctl.isLeft()).toBe(false);
    r.ctl.play();
    expect(r.video.paused).toBe(false);
  });

  it("saves once when paused for more than 5 s", async () => {
    const r = rig();
    await boot(r);
    await r.video.playFor(20);
    r.video.pause();
    await vi.advanceTimersByTimeAsync(6000);
    expect(progress(r).map((p) => p.positionS)).toEqual([20]);
    await vi.advanceTimersByTimeAsync(20000);
    expect(progress(r)).toHaveLength(1);
  });
});

describe("strategy in the controller", () => {
  it("an early media error in «Авто» → the proxy, holding keepAlive", async () => {
    const r = rig();
    await r.ctl.start();
    r.video.fail();
    await vi.advanceTimersByTimeAsync(0);
    const pu = r.calls.filter((c) => c.method === "proxyUrl");
    expect(pu).toHaveLength(1);
    expect(pu[0].params).toEqual({ url: "https://v/1080.mp4", ua: "TV-UA" });
    expect(r.video.src).toBe("http://127.0.0.1:9/v/1080.mp4");
    expect(r.keepAlive.subscribed).toBe(1);
    expect(r.ctl.getState().proxy).toBe(true);
    r.ctl.leave();
    expect(r.keepAlive.released).toBe(1);
  });

  it("the proxy failing too → one lower quality once → the video error", async () => {
    const r = rig();
    await r.ctl.start();
    r.video.fail(); // direct → proxy
    await vi.advanceTimersByTimeAsync(0);
    r.video.fail(); // proxy 1080 → proxy 720
    await vi.advanceTimersByTimeAsync(0);
    expect(r.video.src).toBe("http://127.0.0.1:9/v/720.mp4");
    expect(r.ctl.getState().quality).toBe(720);
    r.video.fail(); // → error
    await vi.advanceTimersByTimeAsync(0);
    expect(r.ctl.getState().phase).toBe("error");
    expect(r.ctl.getState().error).toEqual({ kind: "video" });
    expect(r.keepAlive.subscribed).toBe(1); // one subscription for the whole proxy use
  });

  it("a proxyUrl failure counts as a failed attempt", async () => {
    const r = rig();
    r.failProxy.on = true;
    await r.ctl.start();
    r.video.fail(); // direct → proxy (proxyUrl rejects → lower quality, proxy again → rejects → error)
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(0);
    expect(r.ctl.getState().error).toEqual({ kind: "video" });
  });

  it("«Через прокси» goes straight to the proxy", async () => {
    const r = rig({ settings: { videoMode: "proxy" } });
    await r.ctl.start();
    expect(r.calls.some((c) => c.method === "proxyUrl")).toBe(true);
    expect(r.video.src).toContain("127.0.0.1");
  });

  it("an error after playback started refetches the episode and resumes at the same position", async () => {
    const fresh = episode({
      sources: [
        { quality: 1080, url: "https://v/new1080.mp4" },
        { quality: 720, url: "https://v/new720.mp4" },
      ],
    });
    const r = rig({ episodes: [episode(), fresh] });
    await boot(r);
    await r.video.playFor(50);
    r.video.fail();
    await vi.advanceTimersByTimeAsync(0);
    expect(r.calls.filter((c) => c.method === "episode")).toHaveLength(2);
    expect(r.video.src).toBe("https://v/new1080.mp4");
    r.video.meta(1420);
    expect(r.video.currentTime).toBe(50);
    expect(r.calls.some((c) => c.method === "proxyUrl")).toBe(false); // a late error is not a transport problem
    r.video.frame();
    await r.video.playFor(1);
    expect(r.ctl.getState().phase).toBe("ready");
  });

  it("20 s without data before the first frame is a failed attempt", async () => {
    const r = rig();
    await r.ctl.start();
    await vi.advanceTimersByTimeAsync(20001);
    expect(r.calls.some((c) => c.method === "proxyUrl")).toBe(true);
  });

  it("20 s of stall after playback started is a network error with «Повторить»", async () => {
    const r = rig();
    await boot(r);
    await r.video.playFor(5);
    r.video.emit("waiting");
    await vi.advanceTimersByTimeAsync(500);
    expect(r.ctl.getState().buffering).toBe(true);
    await vi.advanceTimersByTimeAsync(20000);
    expect(r.ctl.getState().error).toEqual({ code: "network" });
    expect(r.video.paused).toBe(true);
    r.ctl.retry();
    await vi.advanceTimersByTimeAsync(0);
    expect(r.ctl.getState().phase).toBe("ready");
    r.video.meta(1420);
    expect(Math.round(r.video.currentTime)).toBe(5);
  });
});

describe("quality", () => {
  it("a switch saves once, keeps the position and carries endMarked over", async () => {
    const r = rig();
    await boot(r);
    r.video.jump(1299);
    await r.video.playFor(1);
    expect(ended(r)).toHaveLength(1);
    r.ctl.setQuality(720);
    await vi.advanceTimersByTimeAsync(0);
    expect(r.video.src).toBe("https://v/720.mp4");
    expect(r.savedQuality).toEqual([720]);
    const ps = progress(r);
    expect(ps[ps.length - 1]).toMatchObject({ positionS: 1300, endMarked: true });
    r.video.meta(1420);
    expect(r.video.currentTime).toBe(1300);
    r.video.frame();
    await r.video.playFor(40);
    expect(ended(r)).toHaveLength(1); // the end mark is not sent twice
    expect(progress(r).every((p) => p.endMarked === true)).toBe(true);
  });

  it("a quality switch does not carry the old tracker's 37 s window", async () => {
    const r = rig();
    await boot(r);
    await r.video.playFor(30);
    r.ctl.setQuality(480);
    await vi.advanceTimersByTimeAsync(0);
    r.video.meta(1420);
    r.video.frame();
    await r.video.playFor(30);
    // 30 s before + 30 s after is not 37 s of one tracker: only the switch's save exists
    expect(progress(r).map((p) => p.positionS)).toEqual([30]);
  });
});

describe("skip, next, countdown", () => {
  it("the skip toast shows inside the opening and OK seeks to its end", async () => {
    const r = rig();
    await boot(r);
    r.video.jump(59);
    await r.video.playFor(2);
    expect(r.ctl.getState().skip).toEqual({ kind: "opening" });
    expect(r.ctl.skip()).toBe(true);
    expect(r.video.currentTime).toBe(150);
    expect(r.notices).toContain("Опенинг пропущен");
    await r.video.playFor(1);
    expect(r.ctl.getState().skip).toBeNull();
    expect(r.ctl.skip()).toBe(false);
  });

  it("the end of the video starts the 10 s countdown, then replaces the player with autoplayed=chain+1", async () => {
    const r = rig({ chain: 1 });
    await boot(r);
    r.video.jump(1419);
    await r.video.playFor(1);
    r.video.emit("ended");
    expect(ended(r).length).toBe(1);
    expect(r.ctl.getState().countdown).toMatchObject({
      left: 10,
      total: 10,
      nextPath: "demo/season-1/episode-4.html",
    });
    await vi.advanceTimersByTimeAsync(4000);
    expect(r.ctl.getState().countdown?.left).toBe(6);
    await vi.advanceTimersByTimeAsync(6000);
    expect(r.next).toEqual([{ path: "demo/season-1/episode-4.html", chain: 2 }]);
    // the final save of the finished episode went out with the end mark
    await vi.advanceTimersByTimeAsync(10);
    const ps = progress(r);
    expect(ps[ps.length - 1].endMarked).toBe(true);
    expect(r.ctl.isLeft()).toBe(true);
  });

  it("«Смотреть сейчас» goes at once, not autoplayed (chain 0)", async () => {
    const r = rig({ chain: 2 });
    await boot(r);
    r.video.jump(1419);
    await r.video.playFor(1);
    r.video.emit("ended");
    r.ctl.nextNow();
    expect(r.next).toEqual([{ path: "demo/season-1/episode-4.html", chain: 0 }]);
  });

  it("«Отмена» stops the countdown and goes to the anime page", async () => {
    const r = rig();
    await boot(r);
    r.video.jump(1419);
    await r.video.playFor(1);
    r.video.emit("ended");
    r.ctl.cancelCountdown();
    expect(r.toAnime).toBe(1);
    expect(r.ctl.getState().countdown).toBeNull();
    await vi.advanceTimersByTimeAsync(15000);
    expect(r.next).toEqual([]);
  });

  it("CH+ / «Следующая серия» mid-episode leaves with one save and a non-autoplayed next", async () => {
    const r = rig({ chain: 2 });
    await boot(r);
    r.video.jump(500);
    await vi.advanceTimersByTimeAsync(250);
    r.ctl.nextNow();
    expect(r.next).toEqual([{ path: "demo/season-1/episode-4.html", chain: 0 }]);
    await vi.advanceTimersByTimeAsync(10);
    expect(progress(r).map((p) => p.positionS)).toEqual([500]);
  });

  it("autoplay off: the end screen with «Следующая серия»; no next: the last-episode screen", async () => {
    const r = rig({ settings: { autoplay: false } });
    await boot(r);
    r.video.jump(1419);
    await r.video.playFor(1);
    r.video.emit("ended");
    expect(r.ctl.getState().endScreen).toEqual({ nextPath: "demo/season-1/episode-4.html" });
    expect(r.ctl.getState().countdown).toBeNull();
    const last = rig({ episodes: [episode({ nextPath: undefined })] });
    await boot(last);
    last.video.jump(1419);
    await last.video.playFor(1);
    last.video.emit("ended");
    expect(last.ctl.getState().endScreen).toEqual({});
  });

  it("after 3 autoplayed episodes without a key press: pause + «Вы ещё смотрите?»; yes → the countdown", async () => {
    const r = rig({ chain: 3 });
    await boot(r);
    r.video.jump(1419);
    await r.video.playFor(1);
    r.video.emit("ended");
    expect(r.ctl.getState().stillWatching).toBe(true);
    expect(r.video.paused).toBe(true);
    expect(r.ctl.getState().countdown).toBeNull();
    r.ctl.confirmStillWatching();
    expect(r.ctl.getState().stillWatching).toBe(false);
    expect(r.ctl.getState().countdown?.left).toBe(10);
  });

  it("a key press resets the chain: the next autoplayed episode counts 1", async () => {
    const r = rig({ chain: 2 });
    await boot(r);
    r.ctl.userInput();
    r.video.jump(1419);
    await r.video.playFor(1);
    r.video.emit("ended");
    await vi.advanceTimersByTimeAsync(10000);
    expect(r.next).toEqual([{ path: "demo/season-1/episode-4.html", chain: 1 }]);
  });
});

describe("seeking keys", () => {
  it("±10 s accumulates and commits 600 ms after the last press; holding accelerates", async () => {
    const r = rig();
    await boot(r);
    r.video.jump(100);
    r.ctl.seekKey(1, false);
    r.ctl.seekKey(1, true);
    expect(r.ctl.getState().seekTargetS).toBe(120);
    await vi.advanceTimersByTimeAsync(700);
    expect(r.video.currentTime).toBe(120);
    expect(r.ctl.getState().seekTargetS).toBeNull();
    // hold: 10, 10, 10, then 30
    let now = 0;
    for (let i = 0; i < 4; i++) {
      r.ctl.seekKey(-1, i > 0);
      now += 50;
      await vi.advanceTimersByTimeAsync(50);
    }
    expect(r.ctl.getState().seekTargetS).toBe(120 - 10 - 10 - 10 - 30);
    expect(now).toBe(200);
  });

  it("a seek is clamped to the video and restart() goes to 0", async () => {
    const r = rig();
    await boot(r);
    r.video.jump(10);
    r.ctl.seekBy(-30);
    expect(r.ctl.getState().seekTargetS).toBe(0);
    r.ctl.commitSeek();
    r.video.jump(1400);
    r.ctl.seekBy(60);
    expect(r.ctl.getState().seekTargetS).toBe(1419);
    r.ctl.commitSeek();
    r.ctl.restart();
    expect(r.video.currentTime).toBe(0);
  });
});

type MutableDeps = { deps: ControllerDeps };
function wrapCall(
  r: Rig,
  fn: (m: string, p: Record<string, unknown>, orig: () => Promise<unknown>) => Promise<unknown> | undefined,
) {
  const m = r.ctl as unknown as MutableDeps;
  const orig = m.deps.call as unknown as (m: string, p: Record<string, unknown>) => Promise<unknown>;
  m.deps.call = ((method: string, params: Record<string, unknown>) => {
    const over = fn(method, params, () => orig(method, params));
    if (!over) return orig(method, params);
    r.calls.push({ method, params }); // an answered-by-the-test call is still a call
    return over;
  }) as ControllerDeps["call"];
}

describe("failed progress (CODE-2, PRODUCT §5.9)", () => {
  beforeEach(() => clearOrphans());

  it("a failed end mark is sent again, before the next save", async () => {
    const r = rig();
    await boot(r);
    let failEnd = true;
    wrapCall(r, (m) => (m === "markEnded" && failEnd ? Promise.reject(new Error("offline")) : undefined));
    r.video.jump(1299);
    await r.video.playFor(1);
    expect(ended(r)).toHaveLength(1);
    failEnd = false;
    await r.video.playFor(40); // the next 37 s save retries the mark first
    expect(ended(r)).toHaveLength(2);
    const order = r.calls
      .filter((c) => c.method === "markEnded" || c.method === "progress")
      .map((c) => c.method);
    expect(order.indexOf("markEnded", order.indexOf("markEnded") + 1)).toBeLessThan(
      order.lastIndexOf("progress"),
    );
  });

  it("a failed end is retried with its own position: the service saves it before the end mark", async () => {
    const r = rig();
    await boot(r);
    let failEnd = true;
    wrapCall(r, (m) => (m === "markEnded" && failEnd ? Promise.reject(new Error("offline")) : undefined));
    r.video.jump(1299);
    await r.video.playFor(1);
    failEnd = false;
    await r.video.playFor(40);
    expect(ended(r)).toHaveLength(2);
    expect(ended(r).map((c) => (c.params as { positionS?: number }).positionS)).toEqual([1300, 1300]);
  });

  it("the end on leaving carries the position the viewer left at", async () => {
    const r = rig();
    await boot(r);
    r.video.jump(1350); // past the end threshold with no tick in between
    r.ctl.leave();
    await vi.advanceTimersByTimeAsync(0);
    expect(ended(r)).toHaveLength(1);
    expect((ended(r)[0].params as { positionS?: number }).positionS).toBe(1350);
    const seq = r.calls.map((c) => c.method).filter((m) => m === "markEnded" || m === "progress");
    expect(seq.slice(-2)).toEqual(["markEnded", "progress"]);
  });

  it("a failed end mark is sent again on leave, before the final save", async () => {
    const r = rig();
    await boot(r);
    let failEnd = true;
    wrapCall(r, (m) => (m === "markEnded" && failEnd ? Promise.reject(new Error("offline")) : undefined));
    r.video.jump(1299);
    await r.video.playFor(1);
    failEnd = false;
    r.ctl.leave();
    await vi.advanceTimersByTimeAsync(0);
    const seq = r.calls.map((c) => c.method).filter((m) => m === "markEnded" || m === "progress");
    expect(seq.slice(-2)).toEqual(["markEnded", "progress"]);
  });

  it("a reply `superseded` is a deliberate drop, not a failure", async () => {
    const r = rig();
    await boot(r);
    wrapCall(r, (m) =>
      m === "progress" ? Promise.resolve({ sent: false, reply: "superseded" }) : undefined,
    );
    await r.video.playFor(38);
    expect(r.logs.some((l) => l.indexOf("progress reply") >= 0)).toBe(false);
    r.ctl.leave();
    await vi.advanceTimersByTimeAsync(0);
    expect(progress(r)).toHaveLength(2); // the 37 s save and the final one; nothing was kept for a retry
  });

  it("the first non-ok answer to the viewed mark signs in again once and retries the failed save", async () => {
    const r = rig();
    let reauths = 0;
    (r.ctl as unknown as MutableDeps).deps.reauth = async () => {
      reauths++;
      return true;
    };
    await boot(r);
    let bad = true;
    wrapCall(r, (m) => (m === "progress" && bad ? Promise.resolve({ sent: true, reply: "no" }) : undefined));
    await r.video.playFor(76); // saves at 37 s (ok path not reached: «no») and 74 s (the viewed mark)
    expect(reauths).toBe(1);
    bad = false;
    r.ctl.leave();
    await vi.advanceTimersByTimeAsync(0);
    expect(reauths).toBe(1);
    expect(r.ctl.getState().sessionDead).toBe(false);
  });

  it("no way to sign in silently: a notice, `sessionDead`, and the failed progress waits for the next play", async () => {
    const r = rig();
    await boot(r);
    wrapCall(r, (m) => (m === "progress" ? Promise.resolve({ sent: true, reply: "" + "no" }) : undefined));
    await r.video.playFor(76);
    expect(r.ctl.getState().sessionDead).toBe(true);
    expect(r.notices.length).toBe(1);
    r.ctl.leave();
    await vi.advanceTimersByTimeAsync(0);
    // a later play (signed in again) sends what the first one could not
    const r2 = rig();
    await boot(r2);
    await vi.advanceTimersByTimeAsync(0);
    expect(progress(r2).length).toBeGreaterThan(0);
  });
});

describe("a quality switch after a long pause (CODE-12)", () => {
  it("refetches the episode when the details are older than 30 min", async () => {
    const r = rig({
      episodes: [
        episode(),
        episode({
          sources: [
            { quality: 720, url: "https://v/fresh720.mp4" },
            { quality: 1080, url: "https://v/fresh1080.mp4" },
          ],
        }),
      ],
    });
    await boot(r);
    await r.video.playFor(5);
    await vi.advanceTimersByTimeAsync(31 * 60 * 1000);
    r.ctl.setQuality(720);
    await vi.advanceTimersByTimeAsync(0);
    expect(r.calls.filter((c) => c.method === "episode")).toHaveLength(2);
    expect(r.video.src).toBe("https://v/fresh720.mp4");
  });

  it("uses the details at hand when they are fresh", async () => {
    const r = rig();
    await boot(r);
    await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
    r.ctl.setQuality(720);
    await vi.advanceTimersByTimeAsync(0);
    expect(r.calls.filter((c) => c.method === "episode")).toHaveLength(1);
    expect(r.video.src).toBe("https://v/720.mp4");
  });
});

describe("pointer and cards", () => {
  it("seekTo jumps to the absolute position at once, clamped", async () => {
    const r = rig();
    await boot(r);
    r.ctl.seekTo(600);
    expect(r.video.currentTime).toBe(600);
    r.ctl.seekTo(99999);
    expect(r.video.currentTime).toBe(1419);
  });

  it("«Отмена» hands the next episode to the anime page", async () => {
    const r = rig();
    const seen: Array<string | undefined> = [];
    (r.ctl as unknown as { opts: { onToAnime: (p?: string) => void } }).opts.onToAnime = (p) =>
      void seen.push(p);
    await boot(r);
    r.video.jump(1419);
    await r.video.playFor(1);
    r.video.emit("ended");
    r.ctl.cancelCountdown();
    expect(seen).toEqual(["demo/season-1/episode-4.html"]);
  });
});
