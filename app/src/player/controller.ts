// The glue of the player: one <video> element ↔ one progress tracker per episode ↔ the service bridge.
// Framework-free and testable with a fake video element and a fake bridge (tests/app/player/controller.test.ts).
//
// Rules it keeps (docs/PRODUCT.md §3.6, §5; docs/ARCHITECTURE.md §5, §6; docs/SPIKES.md):
//  - the same <video> element serves every episode: a new episode is a new `src` (Player.tsx also reuses the element
//    between screens), and only one element ever decodes;
//  - one tracker per episode played; a quality change is leave() + a new tracker with `endMarked` carried over;
//  - the tracker is called start() first, then ~4x/s (timeupdate + a 250 ms interval) also while paused;
//  - progress calls are sequential, never stop playback, and a newer save replaces an older one that has not left yet.
import type { ErrorCode, EpisodeDetails } from "../../../shared/types";
import type { call as bridgeCall } from "../platform/bridge";
import type { Settings } from "../platform/storage";
import { t } from "../i18n/ru";
import { formatTime } from "../../../shared/util";
import { pickSource } from "./quality";
import { resumePoint } from "./resume";
import { afterEarlyError, firstAttempt } from "./strategy";
import type { Attempt } from "./strategy";
import { createTracker } from "./tracker";
import type { Tracker, TrackerCommand } from "./tracker";

export interface VideoLike {
  src: string;
  currentTime: number;
  readonly duration: number;
  readonly paused: boolean;
  readonly ended: boolean;
  readonly error: { code: number } | null;
  play(): Promise<void> | void;
  pause(): void;
  load(): void;
  removeAttribute(name: string): void;
  addEventListener(type: string, fn: () => void): void;
  removeEventListener(type: string, fn: () => void): void;
}

/** how often a playing video re-reports its position (the endpoint extrapolates in between) */
export const REPORT_EVERY_MS = 10000;

export interface ControllerDeps {
  call: typeof bridgeCall;
  subscribe: (
    method: string,
    params: Record<string, unknown>,
    onReply: (reply: unknown) => void,
  ) => () => void;
  settings: () => Settings;
  /** the quality picked in the player becomes the default for later episodes */
  saveQuality: (quality: number) => void;
  /** a short notice («Опенинг пропущен», «Продолжаем с 14:08») */
  notify: (text: string, ms?: number) => void;
  now: () => number;
  userAgent: string;
  log: (msg: string) => void;
  /**
   * PRODUCT §5.9 / US-20: the session looks dead. Sign in again silently with the stored credentials; true = signed in
   * again (the failed progress is retried), false/absent = the viewer has to sign in (`sessionDead` in the state).
   */
  reauth?: () => Promise<boolean>;
}

export interface ControllerOptions {
  path: string;
  /** episodes autoplayed in a row before this one with no key press */
  autoplayChain: number;
  /** start at 0:00 instead of the site's saved position (deep link `fromStart`) */
  fromStart?: boolean;
  /** replace the player with the next episode (`chain` = the new autoplayChain) */
  onNext: (nextPath: string, chain: number) => void;
  /** the viewer cancelled the countdown: go to the anime page, focused on `focusPath` (the next episode) */
  onToAnime: (focusPath?: string) => void;
}

export interface PlayerError {
  /** a service error code (gated, login_required, network, ...) */
  code?: ErrorCode;
  /** the video itself could not be played */
  kind?: "video";
}

export interface PlayerState {
  phase: "loading" | "ready" | "error";
  error: PlayerError | null;
  details: EpisodeDetails | null;
  quality: number | null;
  qualities: number[];
  paused: boolean;
  /** a stall of more than 400 ms (the spinner) */
  buffering: boolean;
  /** a quality switch or a URL refresh is running («Загрузка видео…») */
  switching: boolean;
  positionS: number;
  durationS: number;
  /** a pending seek of the bar / the ±10 s keys (committed 600 ms after the last press) */
  seekTargetS: number | null;
  skip: { kind: "opening" | "ending" } | null;
  countdown: { left: number; total: number; nextPath: string } | null;
  /** end-of-episode screen; `nextPath` absent = the last released episode */
  endScreen: { nextPath?: string } | null;
  stillWatching: boolean;
  proxy: boolean;
  /** progress cannot be saved until the viewer signs in again (US-20) */
  sessionDead: boolean;
}

export const TICK_MS = 250;
export const BUFFER_SPINNER_MS = 400;
export const STALL_ERROR_MS = 20000;
export const SEEK_COMMIT_MS = 600;
export const MAX_LATE_REFRESH = 3;
/** the signed video URLs of the episode details are not trusted after this long (a quality switch refetches) */
export const DETAILS_MAX_AGE_MS = 30 * 60 * 1000;
const MIN_PROGRESS_S = 10;
/** from this position on a save is the viewed mark (PRODUCT §5.2) */
const VIEWED_MARK_S = 74;

/** progress of finished plays that the service did not take (no network, a dead session): retried by the next play */
const orphans: Job[] = [];
/** tests */
export function clearOrphans(): void {
  orphans.length = 0;
}

type Job =
  | { kind: "save"; positionS: number; endMarked: boolean; details: EpisodeDetails; durationS: number }
  | { kind: "end"; positionS: number; details: EpisodeDetails; durationS: number };

function errorOf(e: unknown): PlayerError {
  if (e && typeof e === "object" && (e as { name?: string }).name === "ServiceError")
    return { code: (e as { code: ErrorCode }).code };
  return { code: "network" };
}

export class PlayerController {
  private state: PlayerState = {
    phase: "loading",
    error: null,
    details: null,
    quality: null,
    qualities: [],
    paused: false,
    buffering: false,
    switching: false,
    positionS: 0,
    durationS: 0,
    seekTargetS: null,
    skip: null,
    countdown: null,
    endScreen: null,
    stillWatching: false,
    proxy: false,
    sessionDead: false,
  };
  private listeners: Array<(s: PlayerState) => void> = [];
  private tracker: Tracker | null = null;
  private details: EpisodeDetails | null = null;
  private attempt: Attempt | null = null;
  private gen = 0; // bumped per attach: late replies of an older attach are dropped
  private left = false;
  private metaReady = false;
  private firstFrame = false;
  private everPlayed = false;
  private srcActive = false;
  private startAt = 0;
  private lastPos = 0;
  private endMarked = false;
  private sawInput = false;
  private lowerTried = false;
  private lateErrors = 0;
  private lateErrorPos = 0;
  private resumeNoticed = false;
  private playAfterAttach = true;

  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private bufferTimer: ReturnType<typeof setTimeout> | null = null;
  private stallTimer: ReturnType<typeof setTimeout> | null = null;
  private seekTimer: ReturnType<typeof setTimeout> | null = null;
  private countdownTimer: ReturnType<typeof setTimeout> | null = null;
  private keepAliveOff: (() => void) | null = null;

  private holdCount = 0;
  private holdAt = 0;

  private jobs: Job[] = [];
  private busy = false;
  /** the latest save and the end mark whose call failed: retried with the next save (every 37 s) and on leave */
  private failedSave: (Job & { kind: "save" }) | null = null;
  private failedEnd: (Job & { kind: "end" }) | null = null;
  private viewedOk = false; // a viewed-mark save was answered `ok` in this play
  private authBusy = false;
  private detailsAt = 0;

  private handlers: Array<[string, () => void]> = [];

  constructor(
    private video: VideoLike,
    private deps: ControllerDeps,
    private opts: ControllerOptions,
  ) {
    const on = (type: string, fn: () => void) => {
      this.video.addEventListener(type, fn);
      this.handlers.push([type, fn]);
    };
    on("loadedmetadata", () => this.onMeta());
    on("loadeddata", () => this.onFrame());
    on("canplay", () => this.onFrame());
    on("playing", () => {
      this.onFrame();
      this.setBuffering(false);
      this.clearStall();
      this.run(this.trackerCmds((tr) => tr.resumed(this.deps.now())));
      this.set({ paused: false });
    });
    on("play", () => {
      this.set({ paused: false });
      this.run(this.trackerCmds((tr) => tr.resumed(this.deps.now())));
    });
    on("pause", () => {
      this.set({ paused: true });
      this.run(this.trackerCmds((tr) => tr.paused(this.deps.now())));
    });
    on("waiting", () => this.onWaiting());
    on("seeking", () => this.onSeeking());
    on("seeked", () => this.setBuffering(false));
    on("timeupdate", () => this.tick());
    on("ended", () => this.onEnded());
    on("error", () => this.onVideoError());
  }

  // ---- state ---------------------------------------------------------------------------------------------------

  getState(): PlayerState {
    return this.state;
  }

  subscribe(fn: (s: PlayerState) => void): () => void {
    this.listeners.push(fn);
    return () => {
      const i = this.listeners.indexOf(fn);
      if (i >= 0) this.listeners.splice(i, 1);
    };
  }

  private set(patch: Partial<PlayerState>): void {
    if (this.left) return;
    const next = { ...this.state, ...patch };
    let changed = false;
    const keys = Object.keys(patch) as Array<keyof PlayerState>;
    for (const k of keys) if (this.state[k] !== next[k]) changed = true;
    if (!changed) return;
    this.state = next;
    for (const l of this.listeners.slice()) l(next);
    this.reportPlayback(false);
  }

  // ---- what plays, for the home network (Home Assistant: GET http://<TV>:47801/status) -------------------------------
  private lastReportAt = 0;
  private lastReportKey = "";

  /** on every play/pause/episode/quality change at once, else every 10 s; never blocks or fails playback */
  private reportPlayback(stopped: boolean): void {
    const d = this.state.details;
    if (!d || this.state.phase !== "ready") return;
    const st = stopped
      ? "stopped"
      : this.state.paused
        ? "paused"
        : this.state.buffering
          ? "buffering"
          : "playing";
    const key = st + "|" + d.path + "|" + String(this.state.quality);
    const now = this.deps.now();
    if (!stopped && key === this.lastReportKey && now - this.lastReportAt < REPORT_EVERY_MS) return;
    this.lastReportKey = key;
    this.lastReportAt = now;
    this.deps
      .call("nowPlaying", {
        state: st,
        path: d.path,
        slug: d.slug,
        animeTitle: d.animeTitle || "",
        title: d.title,
        season: d.season,
        episode: d.number,
        positionS: Math.round(this.state.positionS),
        durationS: Math.round(this.state.durationS || d.durationS || 0),
        quality: this.state.quality === null ? undefined : this.state.quality,
      })
      .then(
        () => undefined,
        () => undefined,
      );
  }

  // ---- start / episode load --------------------------------------------------------------------------------------

  /** Fetch the episode and start playing it. */
  async start(): Promise<void> {
    this.set({ phase: "loading", error: null });
    let details: EpisodeDetails;
    try {
      details = await this.deps.call("episode", { path: this.opts.path, ua: this.deps.userAgent });
    } catch (e) {
      if (this.left) return;
      this.fail(errorOf(e));
      return;
    }
    if (this.left) return;
    this.begin(details);
  }

  private begin(details: EpisodeDetails): void {
    this.details = details;
    this.detailsAt = this.deps.now();
    const settings = this.deps.settings();
    const sources = details.sources || [];
    const first = firstAttempt(settings.videoMode, sources, settings.quality);
    if (!first) {
      this.fail({ kind: "video" });
      return;
    }
    this.lowerTried = false;
    this.lateErrors = 0;
    this.endMarked = false;
    this.makeTracker(false);
    const startAt = this.opts.fromStart ? 0 : resumePoint(details);
    this.startAt = startAt;
    this.lastPos = startAt;
    this.set({
      phase: "ready",
      error: null,
      details,
      qualities: sources.map((s) => s.quality),
      durationS: details.durationS || 0,
      positionS: startAt,
    });
    this.run((this.tracker as Tracker).start(startAt));
    this.flushOrphans();
    if (this.tickTimer === null) this.tickTimer = setInterval(() => this.tick(), TICK_MS);
    void this.attach(first, true);
  }

  private makeTracker(endMarked: boolean): void {
    const d = this.details as EpisodeDetails;
    const s = this.deps.settings();
    this.tracker = createTracker({
      episode: {
        durationS: d.durationS,
        introStartS: d.introStartS,
        introEndS: d.introEndS,
        outroStartS: d.outroStartS,
        nextPath: d.nextPath,
      },
      settings: { skipOpening: s.skipOpening, skipEnding: s.skipEnding, autoplay: s.autoplay },
      autoplayChain: this.opts.autoplayChain,
      endMarked,
    });
  }

  private trackerCmds(fn: (tr: Tracker) => TrackerCommand[]): TrackerCommand[] {
    return this.tracker && !this.left ? fn(this.tracker) : [];
  }

  // ---- attaching a source (direct / proxy) ------------------------------------------------------------------------

  private async attach(a: Attempt, autoplay: boolean): Promise<void> {
    const gen = ++this.gen;
    this.attempt = a;
    this.metaReady = false;
    this.firstFrame = false;
    this.playAfterAttach = autoplay;
    this.clearStall();
    this.setBuffering(false);
    let url = a.source.url;
    if (a.transport === "proxy") {
      this.holdKeepAlive();
      try {
        const r = await this.deps.call("proxyUrl", { url, ua: (this.details as EpisodeDetails).ua });
        url = r.url;
      } catch (e) {
        if (gen !== this.gen || this.left) return;
        this.deps.log("player: proxyUrl failed " + JSON.stringify(errorOf(e)));
        this.earlyError();
        return;
      }
      if (gen !== this.gen || this.left) return;
    } else {
      this.releaseKeepAlive();
    }
    this.srcActive = true;
    this.video.src = url;
    this.set({ quality: a.source.quality, proxy: a.transport === "proxy" });
    this.armStall();
    if (autoplay) this.playVideo();
  }

  private playVideo(): void {
    try {
      const r = this.video.play();
      if (r && typeof (r as Promise<void>).then === "function")
        (r as Promise<void>).then(undefined, (e) => this.deps.log("player: play() rejected " + String(e)));
    } catch (e) {
      this.deps.log("player: play() threw " + String(e));
    }
  }

  private holdKeepAlive(): void {
    if (this.keepAliveOff) return;
    this.keepAliveOff = this.deps.subscribe("keepAlive", { subscribe: true }, () => undefined);
  }

  private releaseKeepAlive(): void {
    if (!this.keepAliveOff) return;
    const off = this.keepAliveOff;
    this.keepAliveOff = null;
    try {
      off();
    } catch {
      /* ignore */
    }
  }

  // ---- video events ----------------------------------------------------------------------------------------------

  private onMeta(): void {
    if (this.left || !this.srcActive) return;
    this.metaReady = true;
    const at = this.startAt;
    this.lastPos = at;
    if (at > 0) this.video.currentTime = at;
    this.set({ durationS: this.durationNow() });
    if (!this.resumeNoticed && at > 0) {
      this.resumeNoticed = true;
      this.deps.notify(t("player.resumed", { t: formatTime(at) }), 3000);
    }
    if (this.playAfterAttach && this.video.paused) this.playVideo();
  }

  private onFrame(): void {
    if (this.left || !this.srcActive) return;
    this.firstFrame = true;
    this.everPlayed = true;
    this.clearStall();
  }

  private onWaiting(): void {
    if (this.left || this.video.paused) return;
    if (this.bufferTimer === null)
      this.bufferTimer = setTimeout(() => {
        this.bufferTimer = null;
        this.set({ buffering: true });
      }, BUFFER_SPINNER_MS);
    this.armStall();
  }

  private setBuffering(on: boolean): void {
    if (!on && this.bufferTimer !== null) {
      clearTimeout(this.bufferTimer);
      this.bufferTimer = null;
    }
    this.set({ buffering: on });
  }

  /** 20 s without data: before the first frame it is a failed attempt, later a lost connection. */
  private armStall(): void {
    if (this.stallTimer !== null) return;
    this.stallTimer = setTimeout(() => {
      this.stallTimer = null;
      if (this.left) return;
      if (!this.firstFrame) {
        this.deps.log("player: no data for 20 s before the first frame");
        this.earlyError();
      } else {
        this.deps.log("player: stalled for 20 s");
        this.video.pause();
        this.fail({ code: "network" });
      }
    }, STALL_ERROR_MS);
  }

  private clearStall(): void {
    if (this.stallTimer !== null) {
      clearTimeout(this.stallTimer);
      this.stallTimer = null;
    }
  }

  private onSeeking(): void {
    if (this.left || !this.metaReady) return;
    const to = this.video.currentTime;
    this.run(this.trackerCmds((tr) => tr.seeked(this.lastPos, to)));
    this.lastPos = to;
  }

  private onEnded(): void {
    if (this.left) return;
    this.tick(); // the final position, so a save/end is not missed
    this.run(this.trackerCmds((tr) => tr.ended()));
  }

  private onVideoError(): void {
    if (this.left || !this.srcActive) return;
    const err = this.video.error;
    if (err && err.code === 1) return; // MEDIA_ERR_ABORTED: our own src change
    this.deps.log(
      "player: media error " + (err ? err.code : "?") + (this.firstFrame ? " (late)" : " (early)"),
    );
    if (!this.firstFrame) this.earlyError();
    else this.lateError();
  }

  /** a failure before the first frame: the next strategy step, else the video error state */
  private earlyError(): void {
    const d = this.details;
    const cur = this.attempt;
    if (!d || !cur) {
      this.fail({ kind: "video" });
      return;
    }
    const next = afterEarlyError(cur, this.deps.settings().videoMode, d.sources, this.lowerTried);
    if (!next) {
      this.fail({ kind: "video" });
      return;
    }
    if (next.lowered) this.lowerTried = true;
    this.deps.log("player: fallback to " + next.attempt.transport + " " + next.attempt.source.quality + "p");
    void this.attach(next.attempt, true);
  }

  /** a failure after playback started (a signed URL expired after hours of pause): fetch a fresh URL, same position */
  private lateError(): void {
    const pos = this.positionNow();
    if (pos > this.lateErrorPos + 10) this.lateErrors = 0;
    this.lateErrorPos = pos;
    this.lateErrors++;
    if (this.lateErrors > MAX_LATE_REFRESH) {
      this.fail({ kind: "video" });
      return;
    }
    void this.refresh(pos, false);
  }

  /**
   * Refetch the episode (new signed URLs) and continue at `pos` with the same tracker.
   * `reset`: start the strategy over (the «Повторить» button).
   */
  private async refresh(
    pos: number,
    reset: boolean,
    pick?: { quality: number; autoplay: boolean },
  ): Promise<void> {
    const d = this.details;
    if (!d) {
      await this.start();
      return;
    }
    const gen = ++this.gen; // the old attach is obsolete
    this.srcActive = false;
    this.set({ switching: true, error: null, phase: "ready" });
    let fresh: EpisodeDetails;
    try {
      fresh = await this.deps.call("episode", { path: this.opts.path, ua: this.deps.userAgent });
    } catch (e) {
      if (gen !== this.gen || this.left) return;
      this.set({ switching: false });
      this.fail(errorOf(e));
      return;
    }
    if (gen !== this.gen || this.left) return;
    this.details = fresh;
    this.detailsAt = this.deps.now();
    const quality = pick
      ? pick.quality
      : this.attempt
        ? this.attempt.source.quality
        : this.deps.settings().quality;
    let a: Attempt | null;
    if (reset) {
      this.lowerTried = false;
      this.lateErrors = 0;
      a = firstAttempt(this.deps.settings().videoMode, fresh.sources, quality);
    } else {
      const source = pickSource(fresh.sources, quality);
      a = source ? { transport: this.attempt ? this.attempt.transport : "direct", source } : null;
    }
    if (!a) {
      this.set({ switching: false });
      this.fail({ kind: "video" });
      return;
    }
    this.startAt = pos;
    this.lastPos = pos;
    this.set({ details: fresh, qualities: fresh.sources.map((s) => s.quality) });
    await this.attach(a, pick ? pick.autoplay : true);
    this.set({ switching: false });
  }

  private fail(error: PlayerError): void {
    this.clearStall();
    this.setBuffering(false);
    this.set({ phase: "error", error, switching: false });
  }

  /** «Повторить» in an error state */
  retry(): void {
    if (this.left) return;
    this.set({ error: null });
    if (!this.details) {
      void this.start();
      return;
    }
    void this.refresh(this.positionNow() || this.startAt, true);
  }

  // ---- the tick --------------------------------------------------------------------------------------------------

  private durationNow(): number {
    const d = this.video.duration;
    if (typeof d === "number" && isFinite(d) && d > 0) return d;
    return (this.details && this.details.durationS) || 0;
  }

  private positionNow(): number {
    if (this.metaReady) {
      const p = this.video.currentTime;
      return typeof p === "number" && isFinite(p) ? p : 0;
    }
    return this.everPlayed ? this.lastPos : 0;
  }

  private tick(): void {
    if (this.left || !this.tracker || !this.metaReady || !this.srcActive) return;
    const pos = this.video.currentTime;
    if (typeof pos !== "number" || !isFinite(pos)) return;
    const dur = this.durationNow();
    const playing = !this.video.paused && !this.video.ended;
    if (playing && pos > this.lastPos) this.clearStall();
    this.lastPos = pos;
    this.run(this.tracker.tick(pos, dur, playing, this.deps.now()));
    if (this.state.seekTargetS === null) {
      const whole = Math.floor(pos);
      if (whole !== Math.floor(this.state.positionS) || dur !== this.state.durationS)
        this.set({ positionS: pos, durationS: dur });
    }
  }

  // ---- executing tracker commands --------------------------------------------------------------------------------

  private run(cmds: TrackerCommand[]): void {
    for (const c of cmds) this.exec(c);
  }

  private exec(c: TrackerCommand): void {
    switch (c.type) {
      case "save":
        if (c.endMarked) this.endMarked = true;
        this.enqueueSave(c.positionS, c.endMarked);
        break;
      case "end":
        this.endMarked = true;
        this.enqueueEnd();
        break;
      case "seek":
        this.seekNow(c.toS);
        this.deps.notify(t("player.opening_skipped"), 2000);
        break;
      case "showSkip":
        this.set({ skip: { kind: c.kind } });
        break;
      case "hideSkip":
        this.set({ skip: null });
        break;
      case "countdown":
        this.startCountdown(c.seconds, c.nextPath);
        break;
      case "next":
        this.goNext(c.nextPath, c.autoplayed);
        break;
      case "stillWatching":
        this.video.pause();
        this.set({ stillWatching: true, skip: null });
        break;
      case "finished":
        this.video.pause();
        this.set({ endScreen: {}, skip: null });
        break;
      case "endScreen":
        this.video.pause();
        this.set({ endScreen: { nextPath: c.nextPath }, skip: null });
        break;
    }
  }

  private seekNow(toS: number): void {
    if (!this.metaReady) {
      this.startAt = toS; // applied when the metadata arrives
      this.lastPos = toS;
      return;
    }
    this.video.currentTime = toS;
  }

  // ---- progress calls (sequential, never fatal) ------------------------------------------------------------------

  private enqueueSave(positionS: number, endMarked: boolean): void {
    const details = this.details;
    if (!details) return;
    // the next save is the retry of what failed: the end mark first, the latest save replaces the failed one
    this.requeueFailedEnd();
    this.failedSave = null;
    this.jobs = this.jobs.filter(
      (j) => !(j.kind === "save" && j.endMarked === endMarked && j.details.path === details.path),
    );
    this.jobs.push({ kind: "save", positionS, endMarked, details, durationS: this.durationNow() });
    this.pump();
  }

  private enqueueEnd(): void {
    const details = this.details;
    if (!details) return;
    this.failedEnd = null;
    // where the play is now: the service saves it right before the end mark (never an end mark on its own)
    const at = Math.floor(this.positionNow());
    this.jobs.push({ kind: "end", positionS: at > 0 ? at : 0, details, durationS: this.durationNow() });
    this.pump();
  }

  private requeueFailedEnd(): void {
    const e = this.failedEnd;
    if (!e) return;
    this.failedEnd = null;
    if (!this.jobs.some((j) => j.kind === "end" && j.details.path === e.details.path)) this.jobs.push(e);
  }

  /** a failed call: the end mark and the latest save are kept for the next try */
  private keepFailed(job: Job): void {
    if (this.left) {
      orphans.push(job);
      while (orphans.length > 6) orphans.shift();
    } else if (job.kind === "end") this.failedEnd = job;
    else if (!this.jobs.some((j) => j.kind === "save")) this.failedSave = job;
  }

  private pump(): void {
    if (this.busy) return;
    const job = this.jobs.shift();
    if (!job) return;
    const d = job.details;
    if (!d.pviewId || !d.category) {
      this.deps.log("player: no pview id for " + d.path + ", progress skipped");
      this.pump();
      return;
    }
    this.busy = true;
    const done = () => {
      this.busy = false;
      this.pump();
    };
    const dur = job.durationS > 0 ? job.durationS : undefined;
    const p =
      job.kind === "save"
        ? this.deps.call("progress", {
            path: d.path,
            pviewId: d.pviewId,
            category: d.category,
            positionS: job.positionS,
            durationS: dur,
            endMarked: job.endMarked,
          })
        : this.deps.call("markEnded", {
            path: d.path,
            pviewId: d.pviewId,
            category: d.category,
            durationS: dur,
            ...(job.positionS > 0 ? { positionS: job.positionS } : {}),
          });
    (p as Promise<unknown>).then(
      (r) => {
        const reply = r as { sent?: boolean; reply?: string };
        const text = reply && typeof reply.reply === "string" ? reply.reply : "ok";
        // `superseded` = the service dropped the save for a newer one on purpose; an empty reply = nothing to send
        if (text === "ok" || text === "superseded" || (reply.sent === false && text === "")) {
          // an end that went through includes its viewed save
          if (text === "ok" && (job.kind === "end" || job.positionS >= VIEWED_MARK_S)) this.viewedOk = true;
          done();
          return;
        }
        this.deps.log("player: progress reply " + text);
        this.keepFailed(job);
        // PRODUCT §5.9: the first non-ok answer to the viewed mark means the session is dead (US-20)
        if (job.kind === "save" && job.positionS >= VIEWED_MARK_S && !this.viewedOk) this.deadSession();
        done();
      },
      (e) => {
        this.deps.log("player: progress failed " + JSON.stringify(errorOf(e)));
        this.keepFailed(job);
        if (errorOf(e).code === "login_required") this.deadSession();
        done();
      },
    );
  }

  /** a dead session: sign in again silently once; else the viewer is told and the failed progress waits for a sign-in */
  private deadSession(): void {
    if (this.authBusy || this.state.sessionDead || this.left) return;
    this.authBusy = true;
    const reauth = this.deps.reauth;
    const p: Promise<boolean> = reauth
      ? reauth().then(
          (ok) => ok,
          () => false,
        )
      : Promise.resolve(false);
    void p.then((ok) => {
      this.authBusy = false;
      if (ok) {
        this.viewedOk = true; // asked once
        this.requeueFailedEnd();
        if (this.failedSave) {
          const f = this.failedSave;
          this.failedSave = null;
          this.jobs.push(f);
        }
        this.pump();
      } else if (!this.left) {
        this.set({ sessionDead: true });
        this.deps.notify(t("player.session_dead"), 6000);
      }
    });
  }

  /** the progress of a play that could not be saved is kept for the next play (after a sign-in) */
  private takeOrphans(): void {
    for (const j of [this.failedEnd, this.failedSave]) if (j) orphans.push(j);
    this.failedEnd = this.failedSave = null;
    while (orphans.length > 6) orphans.shift();
  }

  /** at the start of a play: what the previous play could not save goes out first */
  private flushOrphans(): void {
    if (orphans.length === 0) return;
    const list = orphans.splice(0, orphans.length);
    for (const j of list) this.jobs.push(j);
    this.pump();
  }

  /** a save outside the tracker (the app was hidden): same params as a tracker save */
  private saveNow(): void {
    const pos = Math.floor(this.positionNow());
    if (pos > MIN_PROGRESS_S) this.enqueueSave(pos, this.endMarked);
  }

  // ---- viewer actions ----------------------------------------------------------------------------------------------

  /** every key press */
  userInput(): void {
    this.sawInput = true;
    this.run(this.trackerCmds((tr) => tr.userInput()));
  }

  play(): void {
    if (this.video.paused) this.playVideo();
  }

  pause(): void {
    if (!this.video.paused) this.video.pause();
  }

  togglePause(): void {
    if (this.video.paused) this.playVideo();
    else this.video.pause();
  }

  /** ±delta seconds, accumulated while the viewer keeps pressing and committed 600 ms after the last press */
  seekBy(deltaS: number): void {
    if (this.left || !this.metaReady) return;
    const base = this.state.seekTargetS !== null ? this.state.seekTargetS : this.video.currentTime;
    const dur = this.durationNow();
    const max = dur > 0 ? Math.max(0, dur - 1) : Infinity;
    const target = Math.min(max, Math.max(0, base + deltaS));
    this.set({ seekTargetS: target });
    this.armSeek();
  }

  /** Left/Right with the OSD hidden: 10 s, holding accelerates to 30 s, then 60 s */
  seekKey(dir: -1 | 1, repeat: boolean): void {
    const now = this.deps.now();
    if (repeat && now - this.holdAt < 400) this.holdCount++;
    else this.holdCount = 0;
    this.holdAt = now;
    const step = this.holdCount < 3 ? 10 : this.holdCount < 8 ? 30 : 60;
    this.seekBy(dir * step);
  }

  /** a click on the bar (pointer): jump to the absolute position at once */
  seekTo(targetS: number): void {
    if (this.left || !this.metaReady || !isFinite(targetS)) return;
    const dur = this.durationNow();
    const max = dur > 0 ? Math.max(0, dur - 1) : Infinity;
    this.set({ seekTargetS: Math.min(max, Math.max(0, targetS)) });
    this.commitSeek();
  }

  /** the bar's own seek (OK on the bar) */
  commitSeek(): void {
    if (this.seekTimer !== null) {
      clearTimeout(this.seekTimer);
      this.seekTimer = null;
    }
    const target = this.state.seekTargetS;
    if (target === null) return;
    this.set({ seekTargetS: null, positionS: target });
    if (this.metaReady) this.video.currentTime = target;
  }

  private armSeek(): void {
    if (this.seekTimer !== null) clearTimeout(this.seekTimer);
    this.seekTimer = setTimeout(() => {
      this.seekTimer = null;
      this.commitSeek();
    }, SEEK_COMMIT_MS);
  }

  /** CH−: the previous episode of the anime page is unknown here, so it restarts this one from 0:00 */
  restart(): void {
    if (this.left || !this.metaReady) return;
    this.set({ seekTargetS: null });
    this.video.currentTime = 0;
  }

  /** OK / Red while the skip toast shows */
  skip(): boolean {
    if (!this.state.skip) return false;
    this.run(this.trackerCmds((tr) => tr.skipPressed()));
    return true;
  }

  /** «Следующая серия», CH+, «Смотреть сейчас» */
  nextNow(): void {
    this.clearCountdown();
    this.run(this.trackerCmds((tr) => tr.nextPressed()));
  }

  cancelCountdown(): void {
    const next = this.state.countdown ? this.state.countdown.nextPath : undefined;
    this.clearCountdown();
    this.run(this.trackerCmds((tr) => tr.cancelCountdown()));
    if (!this.left) this.opts.onToAnime(next);
  }

  confirmStillWatching(): void {
    if (!this.state.stillWatching) return;
    this.set({ stillWatching: false });
    this.run(this.trackerCmds((tr) => tr.confirmStillWatching()));
  }

  /** the quality picker: leave() of the old tracker (one save), a new tracker with the end mark carried over */
  setQuality(quality: number): void {
    const d = this.details;
    const cur = this.attempt;
    if (this.left || !d || !cur || cur.source.quality === quality) return;
    let source = null;
    for (const s of d.sources) if (s.quality === quality) source = s;
    if (!source) return;
    const pos = this.positionNow();
    const wasPaused = this.video.paused;
    this.run(this.trackerCmds((tr) => tr.leave(pos)));
    this.makeTracker(this.endMarked);
    this.startAt = pos;
    this.lastPos = pos;
    this.lowerTried = false;
    this.deps.saveQuality(quality);
    this.set({ switching: true, seekTargetS: null });
    this.run((this.tracker as Tracker).start(pos));
    // the signed URLs of old details may have expired (a long pause): fetch the episode again with the new quality
    if (this.deps.now() - this.detailsAt > DETAILS_MAX_AGE_MS) {
      void this.refresh(pos, false, { quality, autoplay: !wasPaused });
      return;
    }
    void this.attach({ transport: cur.transport, source }, !wasPaused).then(() =>
      this.set({ switching: false }),
    );
  }

  // ---- end-of-episode flows ----------------------------------------------------------------------------------------

  private startCountdown(seconds: number, nextPath: string): void {
    this.clearCountdown();
    this.set({ countdown: { left: seconds, total: seconds, nextPath }, skip: null });
    const step = () => {
      this.countdownTimer = setTimeout(() => {
        this.countdownTimer = null;
        const c = this.state.countdown;
        if (!c || this.left) return;
        if (c.left <= 1) {
          this.set({ countdown: { left: 0, total: c.total, nextPath: c.nextPath } });
          this.run(this.trackerCmds((tr) => tr.countdownElapsed()));
          return;
        }
        this.set({ countdown: { left: c.left - 1, total: c.total, nextPath: c.nextPath } });
        step();
      }, 1000);
    };
    step();
  }

  private clearCountdown(): void {
    if (this.countdownTimer !== null) {
      clearTimeout(this.countdownTimer);
      this.countdownTimer = null;
    }
    if (this.state.countdown) this.set({ countdown: null });
  }

  /** the tracker said `next`: one final save of this episode, then the next one replaces the player */
  private goNext(nextPath: string, autoplayed: boolean): void {
    if (this.left) return;
    const chain = autoplayed ? (this.sawInput ? 1 : this.opts.autoplayChain + 1) : 0;
    this.leave();
    this.opts.onNext(nextPath, chain);
  }

  // ---- leaving -----------------------------------------------------------------------------------------------------

  /** The app went to the background: pause + one save; the tracker stays alive, playback resumes only by a key. */
  hide(): void {
    if (this.left) return;
    this.video.pause();
    this.saveNow();
  }

  /** Back / Stop / next episode / screen change: the final save, release the video and the proxy. Idempotent. */
  leave(): void {
    if (this.left) return;
    this.reportPlayback(true);
    const pos = this.positionNow();
    // on leave the failed end mark goes out again (before the final save), the failed save only if there is no newer one
    this.requeueFailedEnd();
    if (this.tracker) this.run(this.tracker.leave(pos));
    if (this.failedSave && !this.jobs.some((j) => j.kind === "save")) {
      this.jobs.push(this.failedSave);
      this.failedSave = null;
      this.pump();
    }
    this.pump();
    this.takeOrphans();
    this.left = true;
    this.gen++;
    for (const [type, fn] of this.handlers) this.video.removeEventListener(type, fn);
    this.handlers = [];
    if (this.tickTimer !== null) clearInterval(this.tickTimer);
    for (const tm of [this.bufferTimer, this.stallTimer, this.seekTimer, this.countdownTimer])
      if (tm !== null) clearTimeout(tm);
    this.tickTimer = this.bufferTimer = this.stallTimer = this.seekTimer = this.countdownTimer = null;
    try {
      this.video.pause();
      this.srcActive = false;
      this.video.removeAttribute("src");
      this.video.load();
    } catch {
      /* ignore */
    }
    this.releaseKeepAlive();
    this.listeners = [];
  }

  isLeft(): boolean {
    return this.left;
  }
}
