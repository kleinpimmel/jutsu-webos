import { describe, expect, it } from "vitest";
import type { AnimeDetails, EpisodeRef, SeasonGroup } from "../../../shared/types";
import {
  currentPath,
  factsLine,
  flattenEpisodes,
  arcTitle,
  initialSeason,
  locateEpisode,
  primaryAction,
  primaryLabel,
  seasonTabLabel,
} from "../../../app/src/screens/anime-model";

function eps(
  season: number,
  n: number,
  watched: number[] = [],
  kind: "episode" | "film" = "episode",
): EpisodeRef[] {
  return Array.from({ length: n }, (_x, i) => ({
    path: "a/season-" + season + "/episode-" + (i + 1) + ".html",
    number: i + 1,
    season,
    kind,
    label: i + 1 + " серия",
    watched: watched.indexOf(i + 1) >= 0,
  }));
}

function anime(seasons: SeasonGroup[], extra: Partial<AnimeDetails> = {}): AnimeDetails {
  return { slug: "a", title: "A", poster: "p", genres: [], ongoing: false, seasons, ...extra };
}

describe("primary button of the anime page", () => {
  it("nothing watched: «Смотреть с 1 серии»", () => {
    const d = anime([{ title: "1 сезон", episodes: eps(1, 12) }]);
    const p = primaryAction(d);
    expect(p.kind).toBe("first");
    expect(p.target?.ep.number).toBe(1);
    expect(primaryLabel(p)).toBe("Смотреть с 1 серии");
    expect(currentPath(p)).toBe("a/season-1/episode-1.html");
    expect(initialSeason(d, p)).toBe(0);
  });

  it("some watched: «Продолжить · серия N» with N after the last watched", () => {
    const d = anime([{ title: "1 сезон", episodes: eps(1, 12, [1, 2, 3, 4, 5, 6]) }]);
    const p = primaryAction(d);
    expect(p.kind).toBe("continue");
    expect(p.target?.ep.number).toBe(7);
    expect(primaryLabel(p)).toBe("Продолжить · серия 7");
  });

  it("the next episode may lie in the next season, whose tab opens first", () => {
    const d = anime([
      { title: "1 сезон", episodes: eps(1, 3, [1, 2, 3]) },
      { title: "2 сезон", episodes: eps(2, 3) },
    ]);
    const p = primaryAction(d);
    expect(p.target).toMatchObject({ season: 1, index: 0 });
    expect(initialSeason(d, p)).toBe(1);
    expect(primaryLabel(p)).toBe("Продолжить · серия 1");
  });

  it("a gap before the last watched episode is not skipped when nothing follows it", () => {
    const d = anime([{ title: "1 сезон", episodes: eps(1, 4, [2, 4]) }]);
    expect(primaryAction(d).target?.ep.number).toBe(1);
    // …but after the last watched one comes first
    const d2 = anime([{ title: "1 сезон", episodes: eps(1, 5, [2, 4]) }]);
    expect(primaryAction(d2).target?.ep.number).toBe(5);
  });

  it("everything watched: «Смотреть сначала», nothing is marked as current", () => {
    const d = anime([{ title: "1 сезон", episodes: eps(1, 3, [1, 2, 3]) }]);
    const p = primaryAction(d);
    expect(p.kind).toBe("restart");
    expect(p.target?.ep.number).toBe(1);
    expect(primaryLabel(p)).toBe("Смотреть сначала");
    expect(currentPath(p)).toBeNull();
    expect(initialSeason(d, p)).toBe(0);
  });

  it("films after the last episode do not hold «Продолжить»", () => {
    const d = anime([
      { title: "1 сезон", episodes: eps(1, 2, [1, 2]) },
      { title: "Фильмы", episodes: eps(0, 1, [], "film") },
    ]);
    expect(primaryAction(d).kind).toBe("restart");
  });

  it("an anime of films only plays its films", () => {
    const d = anime([{ title: "Фильмы", episodes: eps(0, 2, [1], "film") }]);
    const p = primaryAction(d);
    expect(p.kind).toBe("continue");
    expect(p.target?.ep.number).toBe(2);
  });

  it("no episodes at all: nothing to play", () => {
    expect(primaryAction(anime([])).target).toBeNull();
  });

  it("flattenEpisodes keeps the tab and the index", () => {
    const d = anime([
      { title: "1", episodes: eps(1, 2) },
      { title: "2", episodes: eps(2, 1) },
    ]);
    expect(flattenEpisodes(d).map((x) => [x.season, x.index])).toEqual([
      [0, 0],
      [0, 1],
      [1, 0],
    ]);
  });
});

describe("started episodes (progressPct)", () => {
  it("continues at the started episode after the last finished one", () => {
    const list = eps(2, 12, [1, 2, 3, 4, 5]);
    list[5].progressPct = 62;
    list[6].progressPct = 10;
    const p = primaryAction(anime([{ title: "2 сезон", season: 2, episodes: list }]));
    expect(p.kind).toBe("continue");
    expect(p.target?.ep.number).toBe(6);
  });
  it("nothing finished but one started: continue there, not «Смотреть с 1 серии»", () => {
    const list = eps(1, 12);
    list[2].progressPct = 30;
    const p = primaryAction(anime([{ title: "1 сезон", season: 1, episodes: list }]));
    expect(p.kind).toBe("continue");
    expect(p.target?.ep.number).toBe(3);
  });
});

describe("facts line", () => {
  it("years · age · ongoing · episode count with a Russian plural", () => {
    const d = anime([{ title: "1", episodes: eps(1, 24) }], {
      years: "2013, 2017",
      ageRating: 16,
      ongoing: true,
    });
    expect(factsLine(d)).toBe("2013, 2017 · 16+ · Онгоинг · 24 серии");
    expect(factsLine(anime([{ title: "1", episodes: eps(1, 1) }]))).toBe("1 серия");
    expect(factsLine(anime([{ title: "1", episodes: eps(1, 25) }]))).toBe("25 серий");
    expect(factsLine(anime([]))).toBe("");
  });
});

describe("arc pages and landing on an episode", () => {
  const arcs = anime([
    { title: "Арка Ист-Блю", episodes: eps(1, 12, [1, 2]) },
    { title: "Арка Арлонг-Парк", episodes: eps(2, 12) },
  ]);
  it("the continue button names the arc of a numberless group", () => {
    const p = primaryAction(arcs);
    expect(primaryLabel(p, arcs)).toBe("Продолжить · Арка Ист-Блю, серия 3");
    expect(arcTitle(arcs, 1)).toBe("Арка Арлонг-Парк");
  });
  it("numbered seasons and films are not arcs", () => {
    const d = anime([
      { title: "1 сезон", season: 1, episodes: eps(1, 12, [1]) },
      { title: "Фильмы", episodes: eps(2, 2, [], "film") },
    ]);
    expect(arcTitle(d, 0)).toBe("");
    expect(arcTitle(d, 1)).toBe("");
    expect(primaryLabel(primaryAction(d), d)).toBe("Продолжить · серия 2");
  });
  it("locateEpisode finds the tab and the index", () => {
    expect(locateEpisode(arcs, "a/season-2/episode-5.html")).toEqual({ season: 1, index: 4 });
    expect(locateEpisode(arcs, "nope")).toBeNull();
  });
});

describe("the site's queue and season labels", () => {
  it("«Продолжить» follows the account's «На очереди» episode when it is in the list", () => {
    const list = eps(2, 13, [1, 2, 3, 4]);
    [5, 6, 7, 8, 9].forEach((n) => (list[n - 1].progressPct = 10));
    const d = anime([{ title: "2 сезон", season: 2, episodes: list }]);
    expect(primaryAction(d).target?.ep.number).toBe(5);
    expect(primaryAction(d, "a/season-2/episode-9.html").target?.ep.number).toBe(9);
    expect(primaryAction(d, "a/season-2/episode-2.html").target?.ep.number).toBe(5); // finished: ignored
  });
  it("«Кусочек (2 сезон)» reads «2 сезон · Кусочек»", () => {
    const tab = (title: string, list = eps(1, 2)) => seasonTabLabel({ title, episodes: list });
    expect(tab("Кусочек (2 сезон)")).toBe("2 сезон · Кусочек");
    expect(tab("1 сезон")).toBe("1 сезон");
    expect(tab("Арка Ист-Блю")).toBe("Арка Ист-Блю");
  });
  it("a group the site gave no heading is named by what it holds", () => {
    expect(seasonTabLabel({ title: "", episodes: eps(1, 2) })).toBe("Серии");
    expect(seasonTabLabel({ title: " ", episodes: eps(1, 2, [], "film") })).toBe("Фильмы");
  });
});
