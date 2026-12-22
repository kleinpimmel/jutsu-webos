// «Отметить просмотренным»: runs a marking against the site in short service calls, with a progress dialog that can
// stop it. Used by the anime page and by Home (the blue key on a «Продолжить» / «На очереди» tile).
import { MARK_MAX_PATHS } from "../../../shared/api";
import type { QueuePointer } from "../../../shared/api";
import type { AnimeDetails, ErrorCode, Home } from "../../../shared/types";
import { plural, t } from "../i18n/ru";
import type { StringKey } from "../i18n/ru";
import { nav } from "../nav";
import { call, isServiceError } from "../platform/bridge";
import { storage } from "../platform/storage";
import { toast } from "../ui/Feedback";
import { openDialog } from "../ui/overlay";
import { followingOf, markTargets, settleFor } from "./mark-model";
import type { MarkChoice, TileBefore } from "./mark-model";

export interface MarkOutcome {
  /** the paths the site finished, in page order */
  marked: string[];
  /** the service error that ended the run early, if any */
  error?: ErrorCode;
}

const ERROR_TEXT: { [code: string]: StringKey } = {
  network: "err.network.text",
  cloudflare: "err.wait.text",
  login_required: "err.login.text",
  gated: "err.plus.text",
  parse: "err.parse.text",
};

/** one marking at a time: the site moves one tile per request */
let running = false;

/** «Отмечено: 12 серий» */
export function markedText(n: number): string {
  return t("mark.done", { n, w: plural("plural.episode", n) });
}

function tileOf(home: Home, slug: string): { tile: TileBefore; pointer: QueuePointer | null } | null {
  for (const q of home.queue) {
    if (q.slug !== slug) continue;
    return {
      tile: { path: q.episodePath, progressPct: q.progressPct },
      pointer:
        q.pviewId && q.category ? { path: q.episodePath, pviewId: q.pviewId, category: q.category } : null,
    };
  }
  return null;
}

/**
 * Marks what `choice` covers on an anime. `source` is its page data, or a function that loads it (Home has only the
 * tile). `partial` = the data holds only the episode to mark, not the page (Home's «Эту серию»): the order of the
 * episodes is not known then. Resolves when the run ended (finished, stopped or failed) with what was really marked;
 * the progress dialog, the result toast and the error dialog are shown here. Home's cache is refreshed at the end so
 * its rows are right.
 */
export function runMarking(
  source: AnimeDetails | (() => Promise<AnimeDetails>),
  choice: MarkChoice,
  partial = false,
): Promise<MarkOutcome> {
  if (running) {
    // an earlier run is still finishing its last request (its dialog was closed by a deep link)
    toast.show(t("mark.busy"));
    return Promise.resolve({ marked: [] });
  }
  running = true;
  let stopped = false;
  let total = 0;
  let movedOn = false;
  let close: () => void = () => undefined;
  const marked: string[] = [];
  const screen = nav.current();
  const stop = (): void => {
    if (stopped) return;
    stopped = true;
    show(); // the running request is not cut off: say that the stop was taken
  };
  const show = (): void => {
    close = openDialog({
      title: t("mark.progress.title"),
      text: stopped
        ? t("mark.stopping")
        : total > 0
          ? t("mark.progress.text", { done: marked.length, total })
          : t("common.loading"),
      onClose: stop,
      actions: [{ id: "stop", label: t("mark.stop"), onSelect: stop }],
    });
  };
  show();

  const work = async (): Promise<ErrorCode | undefined> => {
    let d: AnimeDetails | null = null;
    let tile: TileBefore | null = null;
    let error: ErrorCode | undefined;
    let asked = false;
    let targets: string[] = [];
    try {
      d = typeof source === "function" ? await source() : source;
      const slug = d.slug;
      targets = markTargets(d, choice).map((e) => e.path);
      total = targets.length;
      if (total === 0 || stopped) return undefined;
      show();
      // the tile as the site has it now: the cached Home may be minutes old
      const home = await call("home");
      storage.setHomeCache(home);
      const found = tileOf(home, slug);
      tile = found ? found.tile : null;
      // Home's «Эту серию» was offered from a tile that has moved on since (finished on another device): the
      // episode is not this tile's any more, and marking it would pull the tile back
      if (partial && (!found || found.tile.path !== targets[0])) {
        movedOn = true;
        return undefined;
      }
      // null = no tile; a tile without ids is left for the service to read
      let pointer: QueuePointer | null | undefined = found ? found.pointer || undefined : null;
      let rest = targets;
      while (rest.length > 0 && !stopped) {
        const paths = rest.slice(0, MARK_MAX_PATHS);
        asked = true;
        const r = await call("markWatched", {
          slug,
          paths,
          ...(partial ? {} : { following: followingOf(d, paths) }),
          ...(pointer !== undefined ? { pointer } : {}),
        });
        for (const p of r.marked) marked.push(p);
        rest = rest.slice(r.marked.length);
        pointer = r.pointer;
        if (!stopped) show();
        // an expired session is the next call's to report: the bridge signs in again and repeats that call
        if (r.failed && r.failed !== "login_required") error = r.failed;
        else if (r.marked.length === 0) error = "internal";
        if (error) break;
      }
    } catch (e) {
      error = isServiceError(e) ? e.code : "internal";
    } finally {
      // whatever was marked, the tile must end where it belongs: also after a stop or an error (after a failed
      // call the site may hold more than was reported)
      const settle = d ? settleFor(d, marked, tile, error && asked ? targets : undefined) : undefined;
      if (d && settle) {
        try {
          await call("markWatched", { slug: d.slug, paths: [], settle });
        } catch {
          /* the marks stand; only the tile may show an older episode until the next play */
        }
      }
      // after a failed call the site may hold more than was reported (a call that timed out here goes on there)
      if (marked.length > 0 || (error && asked)) {
        try {
          storage.setHomeCache(await call("home"));
        } catch {
          storage.setHomeCache(null);
        }
      }
    }
    return error;
  };

  const settled = work().catch((): ErrorCode => "internal");
  return settled.then((error) => {
    running = false;
    close();
    // a deep link took the screen meanwhile: no dialog on top of what it opened
    const moved = nav.current() !== screen;
    if (error && !moved) {
      const key = ERROR_TEXT[error] || "err.generic";
      // two sentences: the error's own text does not always end with a full stop
      const why = t(key);
      const done = marked.length > 0 ? t("mark.partial", { done: marked.length, total }) + "." : "";
      const closeErr = openDialog({
        title: t("mark.failed"),
        text: done ? why + (/[.!?…]$/.test(why) ? " " : ". ") + done : why,
        onClose: () => closeErr(),
        actions: [{ id: "close", label: t("common.close"), onSelect: () => closeErr() }],
      });
    } else if (error) {
      toast.show(t("mark.failed"));
    } else if (movedOn) toast.show(t("mark.moved"));
    else if (total === 0) toast.show(t("mark.nothing"));
    else
      toast.show(
        marked.length < total ? t("mark.partial", { done: marked.length, total }) : markedText(marked.length),
      );
    const out: MarkOutcome = { marked };
    if (error) out.error = error;
    return out;
  });
}
