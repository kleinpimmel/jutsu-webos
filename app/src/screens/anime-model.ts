// Anime page logic without UI: which episode the primary button plays, the starting season, the facts line.
import type { AnimeDetails, EpisodeRef, SeasonGroup } from "../../../shared/types";
import { plural, t } from "../i18n/ru";

export interface FlatEpisode {
  ep: EpisodeRef;
  /** index of the SeasonGroup (tab) */
  season: number;
  /** index inside that group */
  index: number;
}

export function flattenEpisodes(d: AnimeDetails): FlatEpisode[] {
  const out: FlatEpisode[] = [];
  d.seasons.forEach((g, season) => g.episodes.forEach((ep, index) => out.push({ ep, season, index })));
  return out;
}

export type PrimaryKind = "first" | "continue" | "restart";

export interface Primary {
  kind: PrimaryKind;
  /** the episode the button plays; null for an anime without episodes */
  target: FlatEpisode | null;
}

/**
 * PRODUCT §3.5 (`watched` = finished; a started episode carries `progressPct`; the player resumes from the site's position):
 * nothing watched → «Смотреть с 1 серии»; some watched → «Продолжить · серия N» with N = the first unwatched episode
 * after the last watched one; everything watched → «Смотреть сначала». Films do not count unless the anime has no
 * episodes (a film that is left after the last episode must not hold «Продолжить»).
 */
export function primaryAction(d: AnimeDetails, queuePath?: string | null): Primary {
  const all = flattenEpisodes(d);
  // The site's own «На очереди» tile for this anime (from Home) wins: the anime page only shows which episodes were
  // started, not which one the viewer is on (live 2026-11-30: s2e5…e9 all started; the queue says e9).
  if (queuePath) {
    for (let i = 0; i < all.length; i++)
      if (all[i].ep.path === queuePath && !all[i].ep.watched) return { kind: "continue", target: all[i] };
  }
  const eps = all.filter((x) => x.ep.kind === "episode");
  const pool = eps.length > 0 ? eps : all;
  if (pool.length === 0) return { kind: "first", target: null };
  let last = -1;
  pool.forEach((x, i) => {
    if (x.ep.watched) last = i;
  });
  if (last < 0) {
    // nothing finished: an episode already started (the site's progress bar) is where to continue
    for (let i = 0; i < pool.length; i++)
      if (pool[i].ep.progressPct) return { kind: "continue", target: pool[i] };
    return { kind: "first", target: pool[0] };
  }
  let next: FlatEpisode | null = null;
  for (let i = last + 1; i < pool.length && !next; i++) if (!pool[i].ep.watched) next = pool[i];
  for (let i = 0; i < last && !next; i++) if (!pool[i].ep.watched) next = pool[i];
  return next ? { kind: "continue", target: next } : { kind: "restart", target: pool[0] };
}

/**
 * An arc page (One Piece: «Арка Ист-Блю», …): a group of episodes with no season number among several groups. The
 * continue button names the arc.
 */
export function arcTitle(d: AnimeDetails, season: number): string {
  const g = d.seasons[season];
  if (!g || d.seasons.length < 2 || typeof g.season === "number" || !g.title) return "";
  if (g.episodes.length === 0 || g.episodes[0].kind !== "episode") return "";
  return g.title;
}

export function primaryLabel(p: Primary, d?: AnimeDetails): string {
  if (p.kind === "continue" && p.target) {
    const arc = d ? arcTitle(d, p.target.season) : "";
    if (arc) return t("anime.continue_arc", { arc, e: p.target.ep.number });
    return t("anime.continue", { e: p.target.ep.number });
  }
  return p.kind === "restart" ? t("anime.restart") : t("anime.play_first");
}

/** the episode that is underlined as «next» in the grid (none when everything is watched) */
export function currentPath(p: Primary): string | null {
  return p.kind !== "restart" && p.target ? p.target.ep.path : null;
}

/** the tab opened first: the season of the next episode */
export function initialSeason(_d: AnimeDetails, p: Primary): number {
  return p.kind !== "restart" && p.target ? p.target.season : 0;
}

/** «2013, 2017 · 16+ · Онгоинг · 24 серии» */
export function factsLine(d: AnimeDetails): string {
  const parts: string[] = [];
  if (d.years) parts.push(d.years);
  if (d.ageRating) parts.push(t("anime.age", { n: d.ageRating }));
  if (d.ongoing) parts.push(t("anime.ongoing"));
  let n = 0;
  for (const g of d.seasons) for (const e of g.episodes) if (e.kind === "episode") n++;
  if (n > 0) parts.push(n + " " + plural("plural.episode", n));
  return parts.join(" · ");
}

/** where an episode sits in the tabs (the player returns focus to it), or null */
export function locateEpisode(d: AnimeDetails, path: string): { season: number; index: number } | null {
  for (let season = 0; season < d.seasons.length; season++) {
    const index = d.seasons[season].episodes.findIndex((e) => e.path === path);
    if (index >= 0) return { season, index };
  }
  return null;
}

/**
 * The tab of a group: «Кусочек (2 сезон)» (the site's heading) → «2 сезон · Кусочек»; other titles as they are; a group
 * the site gave no heading (episodes before the first heading) is named by what it holds: «Серии» / «Фильмы».
 */
export function seasonTabLabel(g: SeasonGroup): string {
  const title = g.title.trim();
  if (!title)
    return t(g.episodes.length > 0 && g.episodes[0].kind === "film" ? "anime.films" : "anime.episodes");
  const m = /^(.+?)\s*\((\d+)\s*сезон\)$/.exec(title);
  return m ? m[2] + " сезон · " + m[1] : title;
}
