import { describe, expect, it } from "vitest";
import type { AnimeDetails, EpisodeRef, SeasonGroup } from "../../../shared/types";
import {
  followingOf,
  hasFilms,
  markTargets,
  settleFor,
  withMarked,
} from "../../../app/src/screens/mark-model";

function eps(
  season: number,
  n: number,
  watched: number[] = [],
  kind: "episode" | "film" = "episode",
): EpisodeRef[] {
  return Array.from({ length: n }, (_x, i) => ({
    path: "a/season-" + season + "/" + kind + "-" + (i + 1) + ".html",
    number: i + 1,
    season,
    kind,
    label: i + 1 + " серия",
    watched: watched.indexOf(i + 1) >= 0,
    ...(watched.indexOf(i + 1) < 0 && i === 0 ? { progressPct: 40 } : {}),
  }));
}

function anime(seasons: SeasonGroup[]): AnimeDetails {
  return { slug: "a", title: "A", poster: "p", genres: [], ongoing: false, seasons };
}

const p = (n: number, season = 1) => "a/season-" + season + "/episode-" + n + ".html";

describe("markTargets", () => {
  const d = anime([
    { title: "1 сезон", episodes: eps(1, 4, [1]) },
    { title: "2 сезон", episodes: eps(2, 3, [2]) },
    { title: "Фильмы", episodes: eps(3, 2, [], "film") },
  ]);

  it("all: every unwatched episode of every group in page order, films included", () => {
    expect(markTargets(d, { kind: "all" }).map((e) => e.path)).toEqual([
      p(2),
      p(3),
      p(4),
      p(1, 2),
      p(3, 2),
      "a/season-3/film-1.html",
      "a/season-3/film-2.html",
    ]);
  });

  it("upTo: the unwatched ones up to and including the path, across groups", () => {
    expect(markTargets(d, { kind: "upTo", path: p(1, 2) }).map((e) => e.path)).toEqual([
      p(2),
      p(3),
      p(4),
      p(1, 2),
    ]);
    expect(markTargets(d, { kind: "upTo", path: p(3) }).map((e) => e.path)).toEqual([p(2), p(3)]);
  });

  it("only: that episode, or nothing when it is already watched", () => {
    expect(markTargets(d, { kind: "only", path: p(3) }).map((e) => e.path)).toEqual([p(3)]);
    expect(markTargets(d, { kind: "only", path: p(2, 2) })).toEqual([]);
  });

  it("an unknown path gives nothing", () => {
    expect(markTargets(d, { kind: "only", path: "zzz" })).toEqual([]);
    expect(markTargets(d, { kind: "upTo", path: "zzz" })).toEqual([]);
  });

  it("everything watched: all gives nothing", () => {
    const done = anime([{ title: "", episodes: eps(1, 3, [1, 2, 3]) }]);
    expect(markTargets(done, { kind: "all" })).toEqual([]);
  });
});

describe("settleFor", () => {
  // 1 2 3 4 5 6 in one group; `w` = watched before the marking
  const d = (w: number[]) => anime([{ title: "", episodes: eps(1, 6, w) }]);
  const tile = (n: number, progressPct = 50) => ({ path: p(n), progressPct });

  it("nothing marked: nothing to settle", () => {
    expect(settleFor(d([1]), [], tile(3))).toBeUndefined();
  });

  it("marked paths unknown to the page: nothing to settle", () => {
    expect(settleFor(d([]), ["zzz"], null)).toBeUndefined();
  });

  describe("no tile to keep: the tile belongs on the first unwatched episode after the last marked one", () => {
    it("an unwatched episode follows: the site puts the tile there by itself", () => {
      expect(settleFor(d([1]), [p(2), p(3)], null)).toBeUndefined();
      expect(settleFor(d([]), [p(1), p(2)], null)).toBeUndefined();
      // a watched episode further on does not pull the tile over the unwatched ones in between
      expect(settleFor(d([5]), [p(2)], null)).toBeUndefined();
      expect(settleFor(d([3]), [p(2), p(4)], null)).toBeUndefined();
    });

    it("watched episodes follow directly: end on the last of that run", () => {
      expect(settleFor(d([3, 4]), [p(2)], null)).toEqual({ path: p(4), mode: "end" });
      expect(settleFor(d([1, 4]), [p(2), p(3)], null)).toEqual({ path: p(4), mode: "end" });
      // the run stops at the first unwatched episode
      expect(settleFor(d([3, 5]), [p(2)], null)).toEqual({ path: p(3), mode: "end" });
    });

    it("the last gap of a finished series: end on the last episode (the tile leaves)", () => {
      expect(settleFor(d([1, 3, 4, 5, 6]), [p(2)], null)).toEqual({ path: p(6), mode: "end" });
    });

    it("the last episode itself was marked: nothing follows, nothing to settle", () => {
      expect(settleFor(d([1, 2, 3, 4, 5]), [p(6)], null)).toBeUndefined();
    });

    it("the tile's own episode is among the marked: the same rule", () => {
      expect(settleFor(d([4, 5]), [p(2), p(3)], tile(3))).toEqual({ path: p(5), mode: "end" });
      expect(settleFor(d([1]), [p(2), p(3)], tile(2))).toBeUndefined();
      expect(settleFor(d([5]), [p(2), p(3)], tile(3))).toBeUndefined(); // Home offers 4, not 6
    });

    it("a tile on an episode that is already watched is nobody's place: the same rule", () => {
      // 1–4 watched, the tile sat on 4 (an earlier one was watched again); the rest is marked: the series is done
      expect(settleFor(d([1, 2, 3, 4]), [p(5), p(6)], tile(4, 40))).toBeUndefined();
      expect(settleFor(d([1, 2, 3, 4, 6]), [p(5)], tile(4, 0))).toEqual({ path: p(6), mode: "end" });
    });
  });

  describe("the viewer's place: a tile on an episode that is neither watched nor marked goes back there", () => {
    it("right after the last marked: the tile lands there by itself", () => {
      expect(settleFor(d([1]), [p(2), p(3)], tile(4))).toBeUndefined();
      expect(settleFor(d([1]), [p(2), p(3)], tile(4, 0))).toBeUndefined();
    });

    it("a started episode: resume on it, wherever it sits", () => {
      expect(settleFor(d([1, 3, 4]), [p(2)], tile(5))).toEqual({ path: p(5), mode: "resume" });
      expect(settleFor(d([1]), [p(2)], tile(5, 30))).toEqual({ path: p(5), mode: "resume" });
      // before the marked episode: the site would move the tile behind it
      expect(settleFor(d([1]), [p(5)], tile(2, 30))).toEqual({ path: p(2), mode: "resume" });
      expect(settleFor(d([6]), [p(3)], tile(2))).toEqual({ path: p(2), mode: "resume" });
    });

    it("an unstarted episode: the watched episode before it is finished once more", () => {
      expect(settleFor(d([1, 3, 4]), [p(2)], tile(5, 0))).toEqual({ path: p(4), mode: "end" });
      expect(settleFor(d([1]), [p(5)], tile(2, 0))).toEqual({ path: p(1), mode: "end" });
      // just marked counts as watched
      expect(settleFor(d([]), [p(1), p(4)], tile(2, 0))).toEqual({ path: p(1), mode: "end" });
    });

    it("an unstarted episode behind one that is not watched cannot be reached: nothing is marked for it", () => {
      // `end` would show that episode as watched, which nobody asked for: the tile stays behind the marked one
      expect(settleFor(d([1]), [p(2)], tile(5, 0))).toBeUndefined();
      expect(settleFor(d([6]), [p(4)], tile(2, 0))).toBeUndefined();
    });

    it("an unstarted first episode cannot be reached: the tile stays behind the marked episode", () => {
      expect(settleFor(d([]), [p(5)], tile(1, 0))).toBeUndefined();
      // also when the rest is watched: an unfinished series is not taken off Home
      expect(settleFor(d([6]), [p(5)], tile(1, 0))).toBeUndefined();
    });

    it("an episode the page does not list: back onto it when started, else as with no tile", () => {
      expect(settleFor(d([5]), [p(2)], { path: "a/film-9.html", progressPct: 40 })).toEqual({
        path: "a/film-9.html",
        mode: "resume",
      });
      expect(settleFor(d([3]), [p(2)], { path: "a/film-9.html", progressPct: 0 })).toEqual({
        path: p(3),
        mode: "end",
      });
      expect(settleFor(d([5]), [p(2)], { path: "a/film-9.html", progressPct: 0 })).toBeUndefined();
    });
  });

  describe("after a failed run (`unsure` = its episodes): the site may hold more than was reported", () => {
    it("a viewer's place outside the run is put back, whatever was reported", () => {
      // nothing reported: the first episode's viewed save may have gone through and pulled the tile onto it
      expect(settleFor(d([1]), [], tile(5, 30), [p(2)])).toEqual({ path: p(5), mode: "resume" });
      expect(settleFor(d([1, 4]), [], tile(5, 0), [p(2)])).toEqual({ path: p(4), mode: "end" });
      // the episode before the viewer's place was in flight when the run failed: it is finished (again)
      expect(settleFor(d([1]), [], tile(3, 0), [p(2)])).toEqual({ path: p(2), mode: "end" });
      expect(settleFor(d([]), [p(1)], tile(3, 0), [p(1), p(2)])).toEqual({ path: p(2), mode: "end" });
      // an episode the run never reached is not marked to move the tile: 3 was in flight, 5 was not sent
      expect(settleFor(d([]), [p(1), p(2)], tile(6, 0), [p(1), p(2), p(3), p(4), p(5)])).toBeUndefined();
      // not watched and not asked for: no request reaches the place
      expect(settleFor(d([1]), [], tile(5, 0), [p(2)])).toBeUndefined();
      // the "lands there by itself" shortcut needs the marks to be known
      expect(settleFor(d([1]), [p(2), p(3)], tile(4, 0), [p(2), p(3)])).toEqual({ path: p(3), mode: "end" });
      expect(settleFor(d([1]), [p(2), p(3)], tile(4, 30), [p(2), p(3)])).toEqual({
        path: p(4),
        mode: "resume",
      });
    });

    it("a tile on an episode of the run is no place to keep; nothing reported: nothing to settle", () => {
      expect(settleFor(d([1]), [], tile(3, 30), [p(2), p(3), p(4)])).toBeUndefined();
      expect(settleFor(d([1]), [], null, [p(2)])).toBeUndefined();
      expect(settleFor(d([1, 2]), [], tile(2, 0), [p(3)])).toBeUndefined(); // a watched episode
      expect(settleFor(d([]), [], tile(1, 0), [p(3)])).toBeUndefined(); // the first episode, not started
    });

    it("what was reported still follows the watched-run rule", () => {
      expect(settleFor(d([3, 4]), [p(2)], null, [p(2), p(5)])).toEqual({ path: p(4), mode: "end" });
      expect(settleFor(d([3, 4]), [p(2)], tile(5, 0), [p(2), p(5)])).toEqual({ path: p(4), mode: "end" });
    });
  });

  it("`end` never names an episode that is not watched, reported or in flight: the service shows it as watched", () => {
    // every watched set of a 4-episode series × every run (reported ⊆ asked) × every tile
    const four = (w: number[]) => anime([{ title: "", episodes: eps(1, 4, w) }]);
    const sets = (n: number): number[][] =>
      Array.from({ length: 1 << n }, (_x, m) =>
        [1, 2, 3, 4].slice(0, n).filter((_e, i) => (m & (1 << i)) !== 0),
      );
    let ends = 0;
    for (const w of sets(4))
      for (const asked of sets(4))
        for (const reported of sets(4)) {
          if (asked.some((n) => w.indexOf(n) >= 0) || reported.some((n) => asked.indexOf(n) < 0)) continue;
          const failedRun = reported.length < asked.length;
          for (const t of [null, 1, 2, 3, 4])
            for (const pct of t === null ? [0] : [0, 30]) {
              const r = settleFor(
                four(w),
                reported.map((n) => p(n)),
                t === null ? null : tile(t, pct),
                failedRun ? asked.map((n) => p(n)) : undefined,
              );
              if (!r || r.mode !== "end") continue;
              ends++;
              const n = [1, 2, 3, 4].filter((e) => p(e) === r.path)[0];
              // in flight = the first episode asked for that was not reported
              const inFlight = asked.filter((e) => reported.indexOf(e) < 0)[0];
              expect(
                w.indexOf(n) >= 0 || reported.indexOf(n) >= 0 || (failedRun && n === inFlight),
                JSON.stringify({ w, asked, reported, t, pct, r }),
              ).toBe(true);
            }
        }
    expect(ends).toBeGreaterThan(50);
  });

  it("works across groups", () => {
    const two = anime([
      { title: "1 сезон", episodes: eps(1, 3, [1]) },
      { title: "2 сезон", episodes: eps(2, 3, [1]) },
    ]);
    expect(settleFor(two, [p(2), p(3)], null)).toEqual({ path: p(1, 2), mode: "end" });
    expect(settleFor(two, [p(2)], { path: p(2, 2), progressPct: 0 })).toEqual({ path: p(1, 2), mode: "end" });
  });
});

describe("withMarked", () => {
  const d = anime([{ title: "1 сезон", episodes: eps(1, 3) }]);

  it("sets watched and drops progressPct on the marked episodes only", () => {
    const out = withMarked(d, [p(1), p(3)]);
    const e = out.seasons[0].episodes;
    expect(e[0].watched).toBe(true);
    expect("progressPct" in e[0]).toBe(false);
    expect(e[1].watched).toBe(false);
    expect(e[2].watched).toBe(true);
  });

  it("does not mutate its input", () => {
    const before = JSON.stringify(d);
    const out = withMarked(d, [p(1)]);
    expect(JSON.stringify(d)).toBe(before);
    expect(out).not.toBe(d);
    expect(d.seasons[0].episodes[0].progressPct).toBe(40);
  });

  it("nothing marked: the same object", () => {
    expect(withMarked(d, [])).toBe(d);
  });
});

describe("hasFilms", () => {
  it("true when any episode is a film", () => {
    expect(
      hasFilms(
        anime([
          { title: "", episodes: eps(1, 2) },
          { title: "", episodes: eps(2, 1, [], "film") },
        ]),
      ),
    ).toBe(true);
  });
  it("false without films", () => {
    expect(hasFilms(anime([{ title: "", episodes: eps(1, 2) }]))).toBe(false);
  });
});

describe("followingOf", () => {
  const d = anime([
    { title: "1 сезон", episodes: eps(1, 2) },
    { title: "2 сезон", episodes: eps(2, 2) },
  ]);

  it("names the next episode on the page, across groups; the last one has none", () => {
    expect(followingOf(d, [p(1), p(2), p(1, 2), p(2, 2)])).toEqual([p(2), p(1, 2), p(2, 2), null]);
  });

  it("an unknown path gives null; the result is parallel to the input", () => {
    expect(followingOf(d, ["zzz", p(1)])).toEqual([null, p(2)]);
    expect(followingOf(d, [])).toEqual([]);
  });
});
