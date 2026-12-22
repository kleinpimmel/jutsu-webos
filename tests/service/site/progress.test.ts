import { describe, expect, test } from "vitest";
import {
  SITE,
  browsePath,
  loginForm,
  manualViewedPositionS,
  nextWatchedForm,
  parseNextWatched,
  saveRequest,
  searchForm,
  viewedEndParams,
  viewedTimeParams,
} from "../../../service/src/site";

describe("SITE constants", () => {
  test("values pinned to the site player", () => {
    expect(SITE.BASE_URL).toBe("https://jut.su");
    expect(SITE.ENCODING).toBe("windows-1251");
    expect(SITE.AJAX_PREVIOUSLY_VIEWED).toBe("/engine/ajax/previously_viewed.php");
    expect(SITE.AJAX_PREVIOUSLY_VIEWED_TIME).toBe("/engine/ajax/previously_viewed_time.php");
    expect(SITE.AJAX_NEXT_ACTION).toBe("/engine/ajax/anime_next_action.php");
    expect(SITE.SEARCH_PATH).toBe("/anime/");
    expect(SITE.SAVE_INTERVAL_S).toBe(37);
    expect(SITE.VIEWED_AFTER_S).toBe(74);
    expect(SITE.MIN_SAVE_POSITION_S).toBe(10);
    expect(SITE.CATALOG_PAGE_SIZE).toBe(30);
  });
});

describe("forms", () => {
  test("loginForm", () => {
    expect(loginForm("name", "pw")).toEqual({
      login_name: "name",
      login_password: "pw",
      login: "submit",
      login_not_save: "0",
    });
  });
  test("searchForm", () => {
    expect(searchForm("ван пис", 2)).toEqual({
      ajax_load: "yes",
      start_from_page: "2",
      show_search: "ван пис",
      anime_of_user: "",
    });
    expect(searchForm("x").start_from_page).toBe("1");
  });
});

describe("browsePath", () => {
  test("the default is the bare catalogue", () => {
    expect(browsePath([], [])).toBe("/anime/");
    expect(browsePath([], [], "rating")).toBe("/anime/");
    expect(browsePath([], [], "")).toBe("/anime/");
    expect(browsePath([], [], "default")).toBe("/anime/");
  });
  test("genres joined by -, years by -and-, order last", () => {
    expect(browsePath(["action", "comedy"], ["2024", "2025"], "name")).toBe(
      "/anime/action-comedy/2024-and-2025/order-by-name/",
    );
    expect(browsePath(["action"], [])).toBe("/anime/action/");
    expect(browsePath([], ["ongoing"])).toBe("/anime/ongoing/");
    expect(browsePath([], [], "count")).toBe("/anime/order-by-count/");
  });
  test("a key can never inject a path", () => {
    expect(() => browsePath(["../x"], [])).toThrow();
    expect(() => browsePath(["a"], ["2024/evil"])).toThrow();
    expect(() => browsePath([], [], "name/../../x")).toThrow();
    expect(() => browsePath([""], [])).toThrow();
    expect(() => browsePath(["UPPER"], [])).toThrow();
  });
});

describe("progress params match the site player", () => {
  test("viewedTimeParams", () => {
    expect(viewedTimeParams("h", "685", "3", 120, { markAsViewed: false })).toEqual({
      the_login_hash: "h",
      pview_id: "685",
      pview_category: "3",
      pview_id_seconds: "120",
      mark_as_viewed: "no",
      mark_as_restart: "no",
    });
    const ending = viewedTimeParams("h", "685", "3", 120.9, { markAsViewed: true, ending: true });
    expect(ending.mark_as_restart).toBe("yes");
    expect(ending.mark_as_viewed).toBe("yes");
    expect(ending.pview_id_seconds).toBe("120"); // whole seconds only
  });

  test("viewedEndParams: vid_dur_mark only for 1 < duration < 150 s", () => {
    expect(viewedEndParams("h", "685", "3", 1500)).toEqual({
      the_login_hash: "h",
      pview_id: "685",
      pview_category: "3",
      mark_as_restart: "yes",
      is_shareplay: "no",
    });
    expect(viewedEndParams("h", "685", "3")).not.toHaveProperty("vid_dur_mark");
    expect(viewedEndParams("h", "685", "3", 90).vid_dur_mark).toBe("90");
    expect(viewedEndParams("h", "685", "3", 149).vid_dur_mark).toBe("149");
    expect(viewedEndParams("h", "685", "3", 150)).not.toHaveProperty("vid_dur_mark");
    expect(viewedEndParams("h", "685", "3", 1)).not.toHaveProperty("vid_dur_mark");
    expect(viewedEndParams("h", "685", "3", 90, true).is_shareplay).toBe("yes");
  });

  test("letter-prefixed hub ids pass through untouched", () => {
    expect(viewedEndParams("h", "n942", "n").pview_id).toBe("n942");
  });
});

describe("saveRequest (the site player's decision)", () => {
  test("never for positions <= 10 s", () => {
    expect(saveRequest("h", "685", "3", 0, false)).toBeNull();
    expect(saveRequest("h", "685", "3", 10, false)).toBeNull();
    expect(saveRequest("h", "685", "3", 10, true)).toBeNull();
    expect(saveRequest("h", "685", "3", 11, false)).not.toBeNull();
  });

  test("before two intervals: the plain time file", () => {
    const r = saveRequest("h", "685", "3", 37, false)!;
    expect(r.path).toBe("/engine/ajax/previously_viewed_time.php");
    expect(r.params.mark_as_viewed).toBe("no");
    expect(r.params.mark_as_restart).toBe("no");
    expect(saveRequest("h", "685", "3", 73, false)!.path).toBe("/engine/ajax/previously_viewed_time.php");
  });

  test("from 74 s on: previously_viewed.php, mark_as_viewed=yes", () => {
    const r = saveRequest("h", "685", "3", 74, false)!;
    expect(r.path).toBe("/engine/ajax/previously_viewed.php");
    expect(r.params).toEqual({
      the_login_hash: "h",
      pview_id: "685",
      pview_category: "3",
      pview_id_seconds: "74",
      mark_as_viewed: "yes",
      mark_as_restart: "no",
    });
  });

  test("after the end mark every save keeps mark_as_restart=yes and mark_as_viewed=no", () => {
    for (const pos of [11, 50, 74, 1400]) {
      const r = saveRequest("h", "685", "3", pos, true)!;
      expect(r.path, String(pos)).toBe("/engine/ajax/previously_viewed_time.php");
      expect(r.params.mark_as_restart).toBe("yes");
      expect(r.params.mark_as_viewed).toBe("no");
    }
  });
});

describe("the tile's «Просмотрено»", () => {
  test("nextWatchedForm: the fields custom.js posts, in its order", () => {
    const form = nextWatchedForm("hash", "685", "3");
    expect(form).toEqual({
      the_login_hash: "hash",
      pview_id: "685",
      pview_category: "3",
      an_action: "watched",
    });
    expect(Object.keys(form)).toEqual(["the_login_hash", "pview_id", "pview_category", "an_action"]);
  });

  test("parseNextWatched: the tile moved on", () => {
    expect(parseNextWatched("oknext686|Ван Пис|2 серия|https://jut.su/oneepiece/episode-2.html|")).toEqual({
      kind: "next",
      pviewId: "686",
      path: "oneepiece/episode-2.html",
    });
    // a started next episode carries its progress; a hub id has a letter
    expect(
      parseNextWatched(" oknextn943|Наруто|2 серия|https://jut.su/naruuto/season-1/episode-2.html|37\n"),
    ).toEqual({
      kind: "next",
      pviewId: "n943",
      path: "naruuto/season-1/episode-2.html",
    });
    expect(parseNextWatched("oknext7|A|1 фильм|/a/film-1.html|")).toMatchObject({ path: "a/film-1.html" });
  });

  test("parseNextWatched: no episode left", () => {
    expect(parseNextWatched("okend")).toEqual({ kind: "end" });
    expect(parseNextWatched("okend\n")).toEqual({ kind: "end" });
  });

  test("parseNextWatched: anything else is not an answer to «Просмотрено»", () => {
    for (const reply of [
      "",
      "ok",
      "Error",
      "oknext",
      "oknext686|Ван Пис|2 серия",
      "oknext|A|B|https://jut.su/a/episode-1.html|",
      "oknext12 3|A|B|https://jut.su/a/episode-1.html|",
      "oknext5|A|B|https://evil.example/a/episode-1.html|",
      "oknext5|A|B||",
      "<html>Just a moment...</html>",
    ])
      expect(parseNextWatched(reply)).toBeNull();
  });

  test("manualViewedPositionS: the last second of a known length, else the first «viewed» position", () => {
    expect(manualViewedPositionS(1428)).toBe(1427);
    expect(manualViewedPositionS(1428.9)).toBe(1427);
    expect(manualViewedPositionS(undefined)).toBe(74);
    expect(manualViewedPositionS(0)).toBe(74);
    expect(manualViewedPositionS(60)).toBe(74);
    expect(manualViewedPositionS(NaN)).toBe(74);
  });
});
