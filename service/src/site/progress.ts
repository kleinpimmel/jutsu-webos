// Pure builders of the requests jut.su's own player makes (see docs/BRIEF.md "Progress"). Params are plain
// string maps; the HTTP layer encodes them (windows-1251 for form bodies is its job).
import {
  AJAX_NEXT_ACTION,
  AJAX_OK,
  AJAX_PREVIOUSLY_VIEWED,
  AJAX_PREVIOUSLY_VIEWED_TIME,
  BASE_URL,
  CATALOG_PAGE_SIZE,
  CATALOG_PATH,
  ENCODING,
  FILTER_KEY,
  LOGIN_FIELD_NAME,
  LOGIN_FIELD_PASSWORD,
  LOGIN_FIELD_REMEMBER,
  LOGIN_FIELD_SUBMIT,
  MIN_SAVE_POSITION_S,
  NEXT_ACTION_WATCHED,
  ORDER_DEFAULT,
  PLAYER_SAVE_INTERVAL_S,
  SEARCH_PATH,
  SORT_RATING,
  VID_DUR_MARK_MAX_S,
  VIEWED_AFTER_S,
} from "./regex";

export const SITE = {
  BASE_URL,
  ENCODING,
  AJAX_PREVIOUSLY_VIEWED,
  AJAX_PREVIOUSLY_VIEWED_TIME,
  AJAX_NEXT_ACTION,
  SEARCH_PATH,
  VIEWED_AFTER_S,
  MIN_SAVE_POSITION_S,
  SAVE_INTERVAL_S: PLAYER_SAVE_INTERVAL_S,
  CATALOG_PAGE_SIZE,
};

export type Params = { [name: string]: string };

/** Body of the DLE login POST to "/": `login_not_save=0` asks for the persistent cookies. */
export function loginForm(login: string, password: string): Params {
  const out: Params = {};
  out[LOGIN_FIELD_NAME] = login;
  out[LOGIN_FIELD_PASSWORD] = password;
  out[LOGIN_FIELD_SUBMIT] = "submit";
  out[LOGIN_FIELD_REMEMBER] = "0";
  return out;
}

/** Form body of the catalogue's ajax search (the same request the «Быстрый поиск» box sends). */
export function searchForm(query: string, page: number = 1): Params {
  return { ajax_load: "yes", start_from_page: String(page), show_search: query, anime_of_user: "" };
}

/** `/anime/action-comedy/2024-and-2025/order-by-name/`: the path the site's filter panel POSTs to. `genres` holds the
 * keys of both blocks «Жанр» and «Тип»; keys are `[a-z0-9-]` only (throws otherwise, so a path cannot be injected). */
export function browsePath(genres: string[], years: string[], order: string = ORDER_DEFAULT): string {
  for (const key of genres.concat(years)) {
    if (!FILTER_KEY.test(key)) throw new Error("bad catalogue filter key " + JSON.stringify(key));
  }
  const parts: string[] = [];
  if (genres.length) parts.push(genres.join("-"));
  if (years.length) parts.push(years.join("-and-"));
  const ord = order === "" || order === SORT_RATING ? ORDER_DEFAULT : order;
  if (ord !== ORDER_DEFAULT) {
    if (!FILTER_KEY.test(ord)) throw new Error("bad catalogue order " + JSON.stringify(ord));
    parts.push("order-by-" + ord);
  }
  return CATALOG_PATH + parts.map((p) => p + "/").join("");
}

/** Query of the periodic position save of the site player (every 37 s of playback). */
export function viewedTimeParams(
  loginHash: string,
  pviewId: string,
  category: string,
  positionS: number,
  opts: { markAsViewed: boolean; ending?: boolean },
): Params {
  return {
    the_login_hash: loginHash,
    pview_id: String(pviewId),
    pview_category: String(category),
    pview_id_seconds: String(Math.floor(positionS)),
    mark_as_viewed: opts.markAsViewed ? "yes" : "no",
    mark_as_restart: opts.ending ? "yes" : "no",
  };
}

/** Query of the "episode ended" mark of the site player; `vid_dur_mark` only for 1 < duration < 150 s. */
export function viewedEndParams(
  loginHash: string,
  pviewId: string,
  category: string,
  durationS?: number,
  shareplay: boolean = false,
): Params {
  const out: Params = {
    the_login_hash: loginHash,
    pview_id: String(pviewId),
    pview_category: String(category),
    mark_as_restart: "yes",
    is_shareplay: shareplay ? "yes" : "no",
  };
  if (durationS !== undefined && durationS > 1 && durationS < VID_DUR_MARK_MAX_S) {
    out.vid_dur_mark = String(Math.floor(durationS));
  }
  return out;
}

/** Which save the site player would send at this position: null for P <= 10 s (never reported); once the end was
 * marked every later save is `previously_viewed_time.php` with `mark_as_restart=yes`, `mark_as_viewed=no` (a save
 * with "no" would re-open the episode); otherwise from 74 s on `previously_viewed.php` with `mark_as_viewed=yes`,
 * before that the plain time file. */
export function saveRequest(
  loginHash: string,
  pviewId: string,
  category: string,
  positionS: number,
  endMarked: boolean,
): { path: string; params: Params } | null {
  if (positionS <= MIN_SAVE_POSITION_S) return null;
  const viewed = positionS >= VIEWED_AFTER_S && !endMarked;
  return {
    path: viewed ? AJAX_PREVIOUSLY_VIEWED : AJAX_PREVIOUSLY_VIEWED_TIME,
    params: viewedTimeParams(loginHash, pviewId, category, positionS, {
      markAsViewed: viewed,
      ending: endMarked,
    }),
  };
}

/** Form of the «Просмотрено» button of a «На очереди» tile: the site finishes the tile's episode and moves the tile
 * on. It acts only on the episode the tile shows: for any other id it changes nothing and answers with the tile. */
export function nextWatchedForm(loginHash: string, pviewId: string, category: string): Params {
  return {
    the_login_hash: loginHash,
    pview_id: String(pviewId),
    pview_category: String(category),
    an_action: NEXT_ACTION_WATCHED,
  };
}

/** What «Просмотрено» answered: the tile moved to another episode (`next`), no episode is left (`end`), or `null`
 * for anything else. The site sends `oknext<pview_id>|<anime>|<episode label>|<episode url>|<progress %>` / `okend`. */
export function parseNextWatched(
  reply: string,
): { kind: "next"; pviewId: string; path: string } | { kind: "end" } | null {
  const r = reply.trim();
  if (r.indexOf(AJAX_OK) !== 0) return null;
  const rest = r.slice(AJAX_OK.length);
  if (rest === "end") return { kind: "end" };
  if (rest.indexOf("next") !== 0) return null;
  const parts = rest.slice(4).split("|");
  if (parts.length < 4 || !/^[0-9a-z]+$/.test(parts[0])) return null;
  const base = BASE_URL.replace(/\/+$/, "") + "/";
  const href = parts[3];
  const path = href.indexOf(base) === 0 ? href.slice(base.length) : href.replace(/^\/+/, "");
  if (!path || /^[a-z]+:/i.test(path)) return null;
  return { kind: "next", pviewId: parts[0], path };
}

/** The position of the «viewed» save that precedes a manual end mark: the last second when the length is known. */
export function manualViewedPositionS(durationS?: number): number {
  if (typeof durationS === "number" && isFinite(durationS) && durationS > VIEWED_AFTER_S + 1)
    return Math.floor(durationS) - 1;
  return VIEWED_AFTER_S;
}
