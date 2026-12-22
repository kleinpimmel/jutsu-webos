// Every jut.su regex and constant (port of the reference site.py). Nothing else may contain site-specific
// patterns. Every RE_* is pinned to a fixture by tests/service/site/contract.test.ts: when the site changes,
// that test is the alarm and this is the file to fix.
//
// ES2016 only (Chromium 53 / Node 8): no named groups, lookbehind, `s` flag or \p{}; `[\s\S]` stands for
// "any character". The patterns carry no `g` flag; scan with matchAll() from shared/util.

export const BASE_URL = "https://jut.su";
export const ENCODING = "windows-1251";

// --- paths ---
export const CATALOG_PATH = "/anime/";
export const SEARCH_PATH = "/anime/"; // POST, ajax; answers SEARCH_EMPTY when nothing matches
export const SEARCH_EMPTY = "empty";
export const FRONT_PAGE = "/";
export const LOGIN_PATH = "/"; // the login form is rendered on every page
export const AJAX_PREVIOUSLY_VIEWED = "/engine/ajax/previously_viewed.php";
export const AJAX_PREVIOUSLY_VIEWED_TIME = "/engine/ajax/previously_viewed_time.php";
// the «На очереди» tile's own buttons («Просмотрено» / «Не показывать»), POST from custom.js
export const AJAX_NEXT_ACTION = "/engine/ajax/anime_next_action.php";
export const NEXT_ACTION_WATCHED = "watched";
export const AJAX_OK = "ok";

// --- player facts (from the site's custom_player.js) ---
export const PLAYER_SAVE_INTERVAL_S = 37;
export const VIEWED_AFTER_S = 2 * PLAYER_SAVE_INTERVAL_S; // 74
export const MIN_SAVE_POSITION_S = 10; // the site player never reports positions <= 10 s
export const VID_DUR_MARK_MAX_S = 150; // vid_dur_mark is sent only for 1 < duration < 150 s
export const PLACEHOLDER_SOURCE_MARK = "/templates/school/images/pixel.png";
export const GATED_MARK = 'class="tab_need_plus"';
export const QUALITIES = [1080, 720, 480, 360];

// --- page globals ---
export const RE_LOGIN_HASH = /var\s+dle_login_hash\s*=\s*'([^']*)'/;
// the progress endpoints validate THIS hash, not dle_login_hash
export const RE_PLAYER_HASH = /the_login_hash\s*=\s*['"]([0-9a-f]{8,})['"]/;
// opaque player ids: digits on anime pages, a letter prefix on the /naruuto/ hub ("n942", category "n")
export const RE_PVIEW_ID = /pview_id\s*=\s*"([0-9a-z]+)"/;
export const RE_PVIEW_BLOB = /eval\(\s*Base64\.decode\(\s*"([A-Za-z0-9+/=]+)"/;
export const RE_PVIEW_CATEGORY = /pview_category\s*=\s*"([0-9a-z]+)"/;
export const RE_PVIEW_SEASON = /pview_season\s*=\s*"(\d+)"/;
export const RE_PVIEW_EPISODE = /pview_episode\s*=\s*"(\d+)"/;
export const RE_PVIEW_ANIME = /pview_anime\s*=\s*"([^"]*)"/;
export const RE_VIDEO_DURATION = /this_video_duration\s*=\s*(\d+)/;
// the player's timecodes live in the same blob (logged-in pages only)
export const RE_VIDEO_INTRO_START = /video_intro_start\s*=\s*["']?(\d+)/;
export const RE_VIDEO_INTRO_END = /video_intro_end\s*=\s*["']?(\d+)/;
export const RE_VIDEO_OUTRO_START = /video_outro_start\s*=\s*["']?(\d+)/;
export const RE_EPISODE_LOGGED_START = /episode_logged_start\s*=\s*(\d+)/; // saved position, logged-in pages

// --- episode page markup ---
export const RE_SOURCE_TAG = /<source\b([^>]*)>/;
export const RE_ATTR = /([\w-]+)="([^"]*)"/;
export const RE_WAP_PLAYER = /data-player-(\d+)="([^"]+)"/;
// «<h1 class="header_video…"><span itemprop="name"><i>Смотреть </i>Ван Пис 1 серия</span></h1>»; on the /naruuto/
// hub «<h1 class="video_h"><span itemprop="name">Смотреть Боруто: 120 серия</span></h1>»
export const RE_EPISODE_H1 =
  /<h1 class="(?:header_video|video_h)[^"]*"><span itemprop="name">(?:<i>[^<]*<\/i>|Смотреть )?([^<]+)<\/span><\/h1>/;
export const RE_EPISODE_TITLE = /<div class="video_plate_title"><span>[\s\S]*?<h2>([^<]*)<\/h2>/;
export const RE_META_DURATION = /<meta itemprop="duration" content="([^"]+)"/;
export const RE_ISO_DURATION = /^P?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/;
export const RE_NEXT_EPISODE =
  /<a href="(?:https:\/\/jut\.su)?\/([^"]+)" class="[^"]*there_is_link_to_next_episode[^"]*"/;
export const RE_EPISODE_POSTER = /<video id="my-player"[^>]*poster="([^"]+)"/;
export const RE_EPISODE_ANIME_LINK = /<div class="the_invis the_hildi">\s*<a href="\/([a-z0-9-]+)\/">/;
export const RE_EPISODE_ANIME_NAME =
  /<div class="the_invis the_hildi">\s*<a href="\/[a-z0-9-]+\/">смотреть ([^<]*)<\/a>/;
export const RE_CANONICAL = /<link rel="canonical" href="([^"]+)"/;
export const RE_PAGE_TITLE = /<title>([^<]*)<\/title>/;

// --- anime page markup ---
export const RE_ANIME_NAME = /<meta itemprop="name" content="([^"]*)">/;
export const RE_ANIME_ALT_NAME = /<meta itemprop="alternateName" content="([^"]*)">/;
export const RE_ANIME_ORIGINAL = /Оригинальное название: <b>([^<]*)<\/b>/;
export const RE_ANIME_POSTER = /<div class="all_anime_title" style="background: url\('([^']+)'\)/;
export const RE_ANIME_H1 =
  /<h1 class="header_video allanimevideo anime_padding_for_title">Смотреть ([\s\S]+?) все серии/;
export const RE_ANIME_ONGOING = /В данный момент выходят новые серии/;
export const RE_ANIME_NOT_FOUND = /<div class="clear berrors">/;
// The facts block under the episode list: «Жанры: <a href="/anime/<key>/"><i>Аниме </i>боевик</a>, …», «Темы: …»,
// «Год(ы) выпуска: …», «Оригинальное название: <b>…</b>», «Возрастной рейтинг: <span class="age_rating_all
// age_rating_16">», then the description paragraph (salted with hidden <i>keyword </i> SEO noise) and the site's
// own rating (schema.org ratingValue / ratingCount).
export const RE_ANIME_FACTS = /<div class="under_video_additional[^"]*"[^>]*>([\s\S]*?)<\/div>/;
export const RE_ANIME_GENRES_LINE = /Жанры?:([\s\S]*?)(?:<br>|$)/;
export const RE_ANIME_THEMES_LINE = /Темы?:([\s\S]*?)(?:<br>|$)/;
export const RE_ANIME_YEARS_LINE = /Год(?:ы)? выпуска:([\s\S]*?)(?:<br>|$)/;
export const RE_ANIME_FACT_LINK = /<a href="\/anime\/([a-z0-9-]+)\/"><i>[^<]*<\/i>([^<]*)<\/a>/;
export const RE_ANIME_AGE = /class="age_rating_all age_rating_(\d+)"/;
export const RE_ANIME_DESCRIPTION =
  /<p class="under_video (?:the_hildi )?uv_rounded_bottom[^"]*"[^>]*>\s*<span>([\s\S]*?)<\/span>\s*<\/p>/;
export const RE_DESCRIPTION_NOISE = /<i>[^<]*<\/i>|<span class="analitika_in_category_link">[\s\S]*?<\/span>/;
export const RE_ANIME_SITE_RATING = /<span itemprop="ratingValue">([\d.]+)<\/span>/;
export const RE_ANIME_SITE_VOTES = /<span itemprop="ratingCount">(\d+)<\/span>/;
export const EPISODE_LIST_START = '<h1 class="header_video allanimevideo';
export const EPISODE_LIST_END = '<div class="under_video_additional';
// One alternation so the list is read in document order: season link | heading | episode button. A hub's section
// page writes the buttons with absolute links, the episode title in a `title` attribute and an empty
// `<sup title="Серия вне сюжета манги (филлер)"></sup>` after the text of a filler.
export const RE_LIST_TOKEN = new RegExp(
  '<div class="the_invis"><a href="/([^"]+?)/?">([^<]*)</a></div>' + // 1 season path, 2 link text
    '|<h2 class="([^"]*the-anime-season[^"]*)"(?: title="([^"]*)")?>([^<]*)</h2>' + // 3 class, 4 orig title, 5 text
    '|<a href="(?:https://jut\\.su)?/([^"]+)" class="short-btn [^"]*video[^"]*"(?: title="[^"]*")?>' +
    "<i>([^<]*)</i>([^<]*)(?:(<sup[^>]*>)</sup>)?" + // 6 path, 7 prefix, 8 text, 9 filler mark
    '(?:<span class="a_dur_line"><span style="width:\\s*(\\d+)%[^"]*"></span></span>)?</a>', // 10 progress %
);
// Logged-in pages put a progress bar into the button of an episode that was started and not finished
// (`<span class="a_dur_line"><span style="width: 62%; "></span></span>`, live 2026-11-30 on /horimiya/ season 2);
// such a button also carries WATCHED_BUTTON_MARK, so «watched» = the mark without a progress bar.
// A franchise hub (/naruuto/) is not an anime page: «<h1 class="mail_h">Все серии аниме Наруто</h1>» over tiles, one
// per section page: /naruuto/season-1/ … /season-3/, /film/, /ova/, /chibi/. A season page is an anime page of its
// own; the film page lists the films as plain links. OVA and chibi are left out (their paths are not episode paths).
export const RE_HUB_H1 = /<h1 class="mail_h"[^>]*>Все серии аниме ([^<]+)<\/h1>/;
export const RE_HUB_SECTION =
  /<div class="all_anime_global">\s*<a href="\/([a-z0-9-]+\/(?:season-\d+|film))\/">\s*<div class="all_anime">\s*<div class="all_anime_halftop">\s*<\/div>\s*<img src="([^"]+)">/;
export const RE_SECTION_H1 = /<h1 class="header_video allanimevideo">([^<]+)<\/h1>/;
export const RE_SECTION_FILM =
  /<a href="(?:https:\/\/jut\.su)?\/([a-z0-9-]+\/film-\d+\.html)" class="pos_rel">([^<]*)<\/a>/;
export const FILMS_HEADING_CLASS = "films_title";
export const RE_SEASON_HEADING_NUMBER = /(\d+)\s*сезон/;
// 1 slug, 2 season, 3 kind, 4 number
export const RE_EPISODE_PATH = /^([a-z0-9-]+)\/(?:season-(\d+)\/)?(episode|film)-(\d+)\.html$/;
// 1 slug, 2 season
export const RE_SEASON_PATH = /^([a-z0-9-]+)\/season-(\d+)\/?$/;
// Logged-in anime pages flag the account's watched episodes with an extra class on the button:
// `class="short-btn green video the_hildi this_anime_was_watched"` (films are `black` and never carry it).
export const WATCHED_BUTTON_MARK = "this_anime_was_watched";
export const FILLER_MARK = "филлер";

// --- catalogue / search markup ---
// 1 item classes, 2 id, 3 slug, 4 block
export const RE_CATALOG_ITEM =
  /<div class="(all_anime_global[^"]*)" id="anime_fs_(\d+)"><a href="\/([a-z0-9-]+)\/">([\s\S]*?)<span class="the_invis">/;
// logged-in blocks carry an extra class when the anime is in the viewer's «Мои аниме» list
export const CATALOG_VIEWED_CLASS = "this_anime_is_viewed";
export const RE_ITEM_NAME = /<div class="aaname">([^<]*)<\/div>/;
export const RE_ITEM_LINES = /<div class="aailines">\s*([\s\S]*?)\s*<\/div>/;
export const RE_ITEM_IMAGE = /<div class="all_anime_image" style="background: url\('([^']+)'\)/;
export const RE_ITEM_ONGOING = /class="all_anime_ongoing"/;
export const RE_CATALOG_NEXT_PAGE = /<a class="vnright" href="\/anime\/page-(\d+)\/">/;
// first release year (the tooltip's «Год выпуска: <a>2025</a>» / «Годы выпуска: <a>2013</a>, …»)
export const RE_ITEM_YEAR = /Годы? выпуска: <a href="\/anime\/[^"]*">(\d{4})<\/a>/;

// --- catalogue filters (the «Выбрать категории» panel of /anime/) ---
// One radio line per option; the id carries the key the site's script puts into the URL. The classes tell the
// blocks apart: anime_choose_type = «Тип» (a *theme* on the site), anime_choose_year, anime_choose_order; genres
// carry none of them. 1 classes, 2 key, 3 label
export const RE_FILTER_OPTION =
  /<div class="anime_choose_radio_line ([^"]*)"><div class="anime_choose_radio_button"><div class="anime_choose_radio_button_in[^"]*" id="anime_(?:ganre|year|order)_([^"]+)"><\/div><\/div><span><a href="\/anime\/[^"]*">([^<]*)<\/a><\/span>/;
export const FILTER_CLASS_TYPE = "anime_choose_type";
export const FILTER_CLASS_YEAR = "anime_choose_year";
export const FILTER_CLASS_ORDER = "anime_choose_order";
export const FILTER_KEY = /^[a-z0-9-]+$/;
export const CATALOG_PAGE_SIZE = 30; // a shorter answer is the last page
export const ORDER_DEFAULT = "default"; // the site's key of «По рейтингу»: no `order-by-` segment
export const SORT_RATING = "rating"; // our name for it (the other orders keep the site's keys)

// --- the account's front page: «На очереди» / «Рекомендации» / «Новые серии» ---
export const RE_HOME_QUEUE_BLOCK = /<div class="anime_next_block">([\s\S]*?<\/a>)/;
export const RE_HOME_QUEUE_HREF = /<a href="(?:https:\/\/jut\.su)?\/([^"]+)" class="anime_next_block_link">/;
export const RE_HOME_QUEUE_IMAGE = /class="[^"]*anime_next_image"[^>]*url\('([^']+)'\)/;
export const RE_HOME_QUEUE_TITLE = /<div class="anime_next_title" title="([^"]*)">/;
export const RE_HOME_QUEUE_EPISODE = /<div class="anime_next_episode" title="([^"]*)">/;
// the inner span's width is the share already watched (the whole line is `display: none` at 0 %)
export const RE_HOME_QUEUE_PROGRESS = /class="a_dur_line a_dur_line_next"[^>]*><span style="width:\s*(\d+)%/;
// the widget's buttons carry the player ids: indabid = pview_id, indabcat = pview_category
export const RE_HOME_QUEUE_IDS = /indabid="([0-9a-z]+)" indabcat="([0-9a-z]+)"/;
// one recommendation tile: slug, poster, title, one-line teaser
export const RE_HOME_REC_ITEM =
  /<div class="rec_all_anime_global"><a href="\/([a-z0-9-]+)\/">[\s\S]*?<img src="([^"]+)" class="rec_all_anime_image"\/>[\s\S]*?<div class="rec_aaname">([^<]*)<\/div>\s*(?:<div class="rec_aailines">\s*([\s\S]*?)\s*<\/div>)?/;
// one «Новые серии» entry: block title (a `<span>Манга</span>` title does not match), the episode link (`l_e_m_l` =
// "last episode"; manga chapters lack the class), preview, label
export const RE_HOME_NEW_ITEM =
  /<div class="b-g-title">([^<]*)<\/div>\s*<div id="laststoryhere">\s*<a class="media_link l_e_m_l" href="(?:https:\/\/jut\.su)?\/([^"]+)"[^>]*>\s*<img src="([^"]+)"[^>]*>\s*<span[^>]*>([^<]*)<\/span>/;

// --- login form (DataLife Engine, rendered on every page for an anonymous visitor) ---
export const RE_LOGIN_FORM =
  /<form class="login_panel_f" method="post" action="[^"]*" name="main_login_form">[\s\S]*?name="(login_name)"[\s\S]*?name="login_password"[\s\S]*?name="login" type="hidden" value="submit"/;
export const LOGIN_FIELD_NAME = "login_name";
export const LOGIN_FIELD_PASSWORD = "login_password";
export const LOGIN_FIELD_SUBMIT = "login";
export const LOGIN_FIELD_REMEMBER = "login_not_save"; // "0" = keep the session cookies

// --- error pages ---
export const RE_CLOUDFLARE = /<title>Just a moment\.\.\.<\/title>|cf-browser-verification|challenge-platform/;

// --- URL / path builders ---
export function animePath(slug: string): string {
  return "/" + slug + "/";
}

export function seasonPath(slug: string, season: number): string {
  return slug + "/season-" + season + "/";
}

/** Relative episode path: "oneepiece/episode-1.html", "shingekii-no-kyojin/season-2/episode-3.html". */
export function episodePath(
  slug: string,
  number: number,
  season?: number | null,
  kind: "episode" | "film" = "episode",
): string {
  return slug + "/" + (season ? "season-" + season + "/" : "") + kind + "-" + number + ".html";
}

export function catalogPath(page: number = 1): string {
  return page <= 1 ? CATALOG_PATH : CATALOG_PATH + "page-" + page + "/";
}

export function posterUrl(slug: string): string {
  return "https://gen.jut.su/uploads/animethumbs/anime_" + slug + ".jpg";
}

/** Site-relative and protocol-relative image links → absolute. */
export function absoluteUrl(url: string): string {
  if (url.indexOf("//") === 0) return "https:" + url;
  if (url.charAt(0) === "/") return BASE_URL + url;
  return url;
}

export function isPlaceholderSource(url: string): boolean {
  return url.indexOf(PLACEHOLDER_SOURCE_MARK) >= 0;
}

/** "T25M" / "PT1H2M3S" → seconds; null when it is not a duration. */
export function parseIsoDuration(value: string): number | null {
  const m = RE_ISO_DURATION.exec(value.trim());
  if (!m || (!m[1] && !m[2] && !m[3])) return null;
  return (
    (m[1] ? parseInt(m[1], 10) : 0) * 3600 +
    (m[2] ? parseInt(m[2], 10) : 0) * 60 +
    (m[3] ? parseInt(m[3], 10) : 0)
  );
}
