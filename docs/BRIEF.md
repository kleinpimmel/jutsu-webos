# jutsu-webos — brief

An open-source app for LG webOS TVs (webOS 4.x and newer) that plays anime from **jut.su** with the viewer's own
jut.su account: continue watching, the site's «На очереди» queue, new episodes, catalogue, search by voice, and
progress written back to the site exactly the way the site's own player does it. Installed with the Homebrew Channel
(rooted or dev-mode TVs) or `ares-install`. Public on GitHub under `kleinpimmel/jutsu-webos`, MIT.

Audience: Russian-speaking anime viewers who use jut.su and own an LG TV. The UI is in Russian; code, docs, commits
are in English. Reference TV: LG OLED65E8 (2018), webOS 4.4.3, Magic Remote (pointer + arrows + OK + Back + mic).

## Proven facts about jut.su (do not re-learn; source: a private, working Python implementation)

- DataLife Engine site, pages in **windows-1251**. Behind Cloudflare sometimes (`<title>Just a moment...</title>`).
- Login: `POST https://jut.su/` form `login_name`, `login_password`, `login=submit`, `login_not_save=0`
  (plain form post, not ajax). Success = the next page has a non-empty `var dle_login_hash = '…'` and the cookies
  `dle_user_id` + `dle_password` are set.
- Every page carries `var dle_login_hash = '…'` (empty = anonymous). Episode pages carry the player's own
  `the_login_hash = "…"`; **the progress endpoints accept only `the_login_hash`**, not `dle_login_hash`.
- Anonymous sessions (and accounts without Jutsu+ for gated episodes) get `<source>` tags pointing to
  `/templates/school/images/pixel.png`; `class="tab_need_plus"` marks the Jutsu+ gate.
- Episode page: `<source src="…" res="1080|720|480|360" …>` tags (fallback `data-player-<res>="…"`), the ids
  `pview_id = "685"` and (inside `eval(Base64.decode("…"))`) `pview_category`, `this_video_duration`,
  `video_intro_start`, `video_intro_end`, `video_outro_start` (opening / ending timecodes; logged-in pages only),
  `episode_logged_start = N` (saved position), next-episode link `class="… there_is_link_to_next_episode"`.
- **Video URLs** are signed `https://rNNNNNN.yandexwebcache.org/…?derou=…&hash=…&hash2=…`. Proven 2026-11-30:
  the signature is bound to the **User-Agent that fetched the episode page**. A URL fetched with UA X plays (206)
  only with UA X; any other UA (curl, GStreamer, another Chrome) gets 403. The plain `http://` form of the same URL
  works too. Range requests work (206).
- Progress, exactly like the site player (`custom_player.js`):
  - every **37 s** while playing: `GET /engine/ajax/previously_viewed_time.php?the_login_hash&pview_id&pview_category
    &pview_id_seconds=N&mark_as_viewed=no&mark_as_restart=no`; once the position is ≥ 74 s (two intervals) the same
    query goes to `/engine/ajax/previously_viewed.php` with `mark_as_viewed=yes`. Positions ≤ 10 s are never sent.
  - end of the episode: `GET /engine/ajax/previously_viewed.php?the_login_hash&pview_id&pview_category
    &mark_as_restart=yes&is_shareplay=no` (+ `vid_dur_mark=<duration>` only when 1 < duration < 150 s).
    After that end mark every later save of that episode is sent with `mark_as_restart=yes` (to
    `previously_viewed_time.php`, `mark_as_viewed=no`). A later save with `no` re-opens the episode and it stays in
    «На очереди» at 100 %.
  - The server answers `ok`.
  - **Never** use `anime_next_action.php an_action=dontshow` to clear a tile: it drops the anime from the site's
    tracking of new episodes.
  - The tile's «Просмотрено»: `POST /engine/ajax/anime_next_action.php` (`the_login_hash` of the front page,
    `pview_id`, `pview_category`, `an_action=watched`; the ids are the tile's `indabid` / `indabcat`). It finishes the
    episode the tile shows and answers `oknext<pview_id>|<anime>|<episode label>|<episode url>|<pct>` (the tile's next
    episode) or `okend` (none left: the tile is gone). For any other episode it changes nothing and answers with the
    tile as it is (a finished anime without a tile: with its last episode).
  - The tile follows the episode finished last, wherever it sits: an end mark on an older episode pulls the tile back
    behind it, onto the next episode in the site's order, watched or not. Any position save moves the tile onto the
    saved episode. An end mark without a viewed save moves the tile but the anime page does not show the episode as
    watched.
  - An end mark must follow a save of the same episode (what the player does). Sent on its own it also resets the
    saved position of another started episode, of the same or another anime: its tile drops to 0 %, its page loses
    the progress bar and `episode_logged_start` and shows the episode as watched. Seen live in a session that had
    played another episode before; the pair viewed save + end mark never did it (live 2026-12-22, each way twice in
    the same setup; the save may sit at the last second or at any earlier position ≥ 74 s). A save sent with
    `mark_as_restart=yes` for an episode that was finished earlier resets another episode the same way.
- Front page `https://jut.su/` (logged in): «На очереди» blocks (`div.anime_next_block`, link, image, title,
  episode label, progress %), «Рекомендации», «Новые серии».
- Anime page `/<slug>/`: title, poster, seasons (`h2.the-anime-season`), episode buttons
  (`a.short-btn … video`), watched ones carry `this_anime_was_watched`; facts block (genres, years, age, description).
  A franchise hub (`/naruuto/`) is a list of section pages that must be merged.
- Search: `POST /anime/` ajax (`X-Requested-With: XMLHttpRequest`) `ajax_load=yes&start_from_page=1&show_search=<q>
  &anime_of_user=`; answers `empty` or catalogue blocks. Catalogue with filters: same POST to
  `/anime/<genres>/<years>/order-by-<order>/`, 30 per page.
- Be polite: about one request per second at most to jut.su.

The site knowledge was ported from a private, working Python implementation of the author's (its regexes are now
`service/src/site/regex.ts`).

## Must have

1. Sign in with the user's own jut.su account, typed on the TV; credentials and cookies stay on the TV only.
2. Home: «Продолжить» (resume), «На очереди», «Новые серии».
3. Catalogue and search, with **voice input** (Magic Remote mic) and an on-screen keyboard.
4. Anime page: seasons, episodes, watched marks.
5. Player: resume, next episode / autoplay, skip opening and ending (timecodes from the episode page), quality choice,
   progress written back exactly like the site player.
6. Video plays for everybody without any home server (solved inside the app on the TV).

## Non-goals (v1)

Comments, ratings, manga, account registration, Jutsu+ purchase, downloads, multiple profiles.
