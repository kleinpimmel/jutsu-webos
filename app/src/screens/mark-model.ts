// «Отметить просмотренным» without UI: which episodes a choice covers and where the «На очереди» tile must end up.
import type { AnimeDetails, EpisodeRef } from "../../../shared/types";
import { flattenEpisodes } from "./anime-model";

/** What the viewer picked: everything on the page, one episode, or an episode with all before it. */
export type MarkChoice = { kind: "all" } | { kind: "only"; path: string } | { kind: "upTo"; path: string };

/** The site's tile of this anime before the marking (Home's queue item), or null when it has none. */
export interface TileBefore {
  path: string;
  progressPct: number;
}

/** The episodes a choice marks, in page order; finished ones are left out (nothing to send for them). */
export function markTargets(d: AnimeDetails, choice: MarkChoice): EpisodeRef[] {
  const all = flattenEpisodes(d).map((x) => x.ep);
  let picked: EpisodeRef[];
  if (choice.kind === "all") picked = all;
  else {
    const i = indexOfPath(all, choice.path);
    if (i < 0) return [];
    picked = choice.kind === "only" ? [all[i]] : all.slice(0, i + 1);
  }
  return picked.filter((e) => !e.watched);
}

/**
 * The site moves the tile behind the episode that was finished last, wherever that episode sits. After marking
 * `marked` (page order) this names the one request that puts the tile where the viewer expects it (undefined = the
 * site leaves it right, or no request leads there):
 *  - the viewer's place: the tile showed an episode that is neither watched nor marked. It goes back there: a started
 *    episode by a save at its saved position (`resume`), an unstarted one by the end mark of the episode before it
 *    (`end`: the mark that had put the tile there, sent once more). An unstarted first episode cannot be reached: the
 *    tile stays behind the marked episode;
 *  - otherwise the tile belongs on the first unwatched episode after the last marked one. The site puts it right
 *    behind the last marked episode: when watched episodes follow directly, the end mark of the last of them (`end`).
 *
 * `unsure`: the episodes of a run that failed. The site may hold more of them than `marked` says (a request that
 * went through unanswered, or only the first half of an episode's two requests), so a viewer's place outside them
 * is put back whatever `marked` says.
 */
export function settleFor(
  d: AnimeDetails,
  marked: string[],
  tile: TileBefore | null,
  unsure?: string[],
): { path: string; mode: "end" | "resume" } | undefined {
  const all = flattenEpisodes(d).map((x) => x.ep);
  if (marked.length === 0 && !unsure) return undefined;
  const isMarked: { [path: string]: boolean } = {};
  const touched: { [path: string]: boolean } = {};
  let last = -1;
  for (const p of marked) {
    isMarked[p] = touched[p] = true;
    last = Math.max(last, indexOfPath(all, p));
  }
  for (const p of unsure || []) touched[p] = true;

  if (tile && !touched[tile.path]) {
    const at = indexOfPath(all, tile.path);
    if (at < 0) {
      // an episode this page does not list: only a started one is known to be the viewer's place
      if (tile.progressPct > 0) return { path: tile.path, mode: "resume" };
    } else if (!all[at].watched) {
      if (!unsure && at === last + 1) return undefined; // the tile lands there by itself
      if (tile.progressPct > 0) return { path: tile.path, mode: "resume" };
      return at > 0 ? { path: all[at - 1].path, mode: "end" } : undefined;
    }
  }
  if (last < 0) return undefined;
  let run = last;
  while (run + 1 < all.length && (all[run + 1].watched || isMarked[all[run + 1].path] === true)) run++;
  return run > last ? { path: all[run].path, mode: "end" } : undefined;
}

/**
 * For each path the episode that follows it on the page (null = it is the last one, or not on the page): what the
 * site's tile shows after finishing that episode, which the service checks the site's answer against.
 */
export function followingOf(d: AnimeDetails, paths: string[]): (string | null)[] {
  const all = flattenEpisodes(d).map((x) => x.ep);
  return paths.map((p) => {
    const i = indexOfPath(all, p);
    return i >= 0 && i + 1 < all.length ? all[i + 1].path : null;
  });
}

/** `d` with the given episodes finished (what the page shows until the site is read again). */
export function withMarked(d: AnimeDetails, marked: string[]): AnimeDetails {
  if (marked.length === 0) return d;
  const set: { [path: string]: boolean } = {};
  for (const p of marked) set[p] = true;
  return {
    ...d,
    seasons: d.seasons.map((g) => ({
      ...g,
      episodes: g.episodes.map((e) => {
        if (!set[e.path]) return e;
        const out: EpisodeRef = { ...e, watched: true };
        delete out.progressPct;
        return out;
      }),
    })),
  };
}

/** films are listed among the episodes of the page (the «all» button names them then) */
export function hasFilms(d: AnimeDetails): boolean {
  for (const g of d.seasons) for (const e of g.episodes) if (e.kind === "film") return true;
  return false;
}

function indexOfPath(all: EpisodeRef[], path: string): number {
  for (let i = 0; i < all.length; i++) if (all[i].path === path) return i;
  return -1;
}
