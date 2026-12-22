# jutsu-webos — product requirements

Facts about jut.su, endpoints and the progress protocol live in `BRIEF.md`; this file does not repeat them except where a
rule is made precise. UI strings are Russian (quoted); everything else is English.

## 1. Vision, users, "done for v1"

**Vision.** Open the app on an LG TV and be watching the next episode of your jut.su anime within three key presses,
with progress, queue and new episodes exactly as on the site. No phone, no home server, no browser on the TV.

**Target users.**
- Russian-speaking jut.su viewers with an LG webOS TV (4.x and newer, Magic Remote) that has the Homebrew Channel
  (rooted) or dev mode (`ares-install`). Most have a free account; some have Jutsu+.
- Secondary: developers/tinkerers who want a template for a webOS app with a signed-URL video flow.

**Done for v1** means all of the following, verified on the reference TV (OLED65E8, webOS 4.4.3):
1. US-1 … US-24 below pass on the real TV (a checklist in `docs/TESTING.md`, one tick per acceptance line).
2. A fresh install (Homebrew Channel or `ares-install`) to the first played episode takes under 3 minutes.
3. One episode played end to end (outro skipped by setting) shows as watched on jut.su, and the tile left «На очереди».
4. A 2-hour session (5 episodes with autoplay) has no stall, no memory-related crash, and no progress mismatch on the site.
5. Every screen has defined Back behaviour; no key press leaves the user in a dead end.
6. Release goals in section 9 are met.

## 2. Principles
- Remote first: every action reachable with arrows + OK + Back; the pointer and voice are shortcuts, never required.
- Focus is always visible, never lost after a content update (restore the last focused item).
- The first screen after launch shows something to watch. Lists render from cache first, then refresh.
- The site is the source of truth; the app never keeps a progress state the site does not have (except the offline
  retry queue, US-18).
- At most one request per second to jut.su (BRIEF). Pages are cached in memory for 60 s, posters on disk.

## 3. Screens and flows

### 3.1 First launch and sign-in
1. Splash (logo, spinner) while the stored session is checked: one request to `https://jut.su/`; logged in = non-empty
   `dle_login_hash`.
2. No stored session → **«Вход в jut.su»**: fields «Логин» and «Пароль», button «Войти», link «Продолжить без входа»
   (anonymous browsing of the catalogue; most episodes show the Jutsu+ gate; no progress is written). Typing uses the
   webOS on-screen keyboard (OK on the field); the password is masked, with a «Показать» toggle.
3. «Войти» posts the site's login form. Success → Home. Wrong password → «Неверный логин или пароль» under the fields, the
   password field is cleared and focused, the login stays. Network or Cloudflare problem → see US-17 / US-19.
4. Credentials and cookies are stored on the TV only (app storage). The app never sends them anywhere except
   `jut.su`. «Запомнить» is always on (the site cookie is `login_not_save=0`); a sign out wipes everything.
5. Back on the login screen: exit prompt (as Home).

### 3.1a Sign-in from the phone (QR)

Typing a password with a TV remote is painful, so the sign-in screen offers its own phone flow (UX §3.1):

1. The screen shows a QR code with `http://<TV LAN address>:47800/p/<code>` (and the URL as text). The code is one-time, 8
   characters, valid 5 minutes (a new QR appears shortly before it expires).
2. The phone (same Wi‑Fi) opens that page in its browser: login + password, so a phone password manager can fill them in.
3. The TV picks the credentials up, signs in exactly as if they had been typed (credentials stored the same way, «remember» is always on), and the phone page shows «Готово! Можно смотреть на телевизоре». A wrong password shows the failure on the phone and
   the TV and the phone can try again right away (a fresh code is made automatically).

No cloud and no third party: the page is served by the app's own JS service on the TV over the home network; see
ARCHITECTURE §7 for what travels where. Typing on the TV (own or system keyboard) stays available («Ввести с пульта»). If
the service cannot open the page server (no LAN address), the QR is not shown and the keyboard is used. Settings → Аккаунт →
«Сменить аккаунт» opens the same screen.

### 3.2 Home
Top bar: logo, «Поиск», «Каталог», «Настройки» (a row of three focusable items; Up from the first row reaches it).
Rows, vertical order; an empty row is hidden:
- **«Продолжить»** — the in-progress items, one tile each: the episode in progress or the next one after a finished
  one. Built from the site's «На очереди» block (the site is the authority on what is in progress); the first tile is
  large with «Продолжить с 12:40», title, «3 сезон, 5 серия» and a progress bar. Focus starts on this tile.
- **«На очереди»** — the site's `div.anime_next_block` list in the site's order: poster, title, episode label, progress %.
  (Same source as «Продолжить»; «Продолжить» = items with a saved position, «На очереди» = all queue entries. An item
  appears in both only in its first position; see Open Question 1.)
- **«Новые серии»** — the site's block of new episodes of followed anime; tile = poster + «Новая: 7 серия».
- **«Рекомендации»** — the site's block, shown last; hidden when the account has none (v1: the site's block only, no
  own recommendation engine).
OK on a tile = anime page focused on that episode (not an instant play: a mis-press must be cheap); the green/play key
or a long press on OK plays at once (hint in the footer: «OK — открыть · ▶ — смотреть»).
The Blue key on the hero or on a «Продолжить» / «На очереди» tile opens «Просмотрено»: «Эту серию» (the tile moves to
the next episode, or leaves when none is out) or «Весь сериал» (every unwatched episode of the anime; the tile leaves
until a new episode comes out). Elsewhere Blue stays Settings.
Pull-to-refresh equivalent: the Red key reloads the home (rate-limited, 1 s).
Back on Home → dialog «Выйти из приложения?» with «Остаться» (default) and «Выйти».

### 3.3 Search
- Entry: «Поиск» in the top bar or the Magic Remote mic key from anywhere (jumps here and starts listening).
- Layout: input line on top, results grid (poster tiles, 5 per row) below, a hint «Скажи название или набери его» when empty.
- Voice: the webOS voice-input result arrives as text; it fills the field and searches. Failure/empty speech →
  «Не расслышал. Нажми на микрофон ещё раз». Typing: OK on the field opens the on-screen keyboard; results update after
  Enter (not per key; one request per search).
- Request: the site's search (`show_search=<q>`); answer `empty` → «Ничего не нашлось по «…»» + a hint to try the original
  (romaji) title.
- OK on a result = anime page. Back: first Back clears focus to the input if the grid has focus, second Back goes to the
  previous screen. The last query is kept for the session.

### 3.4 Catalogue
- Top: three filter controls in one row — **«Жанр»** (single choice from the site's list, loaded from `/anime/` so new
  genres appear without an update), **«Год»** (Онгоинг, 2026, 2025, 2024, 2015–2023, 2008–2014, 2000–2007, до 2000),
  **«Сортировка»** (По рейтингу — default, По алфавиту, По кол-ву серий, По году выхода, По дате добавл.) and «Сбросить»
  when anything is chosen. One genre + one year bucket + one order at most (keeps URLs and the UI simple; no multi-select
  in v1).
- OK on a control opens a list popup; picking applies at once and reloads the grid.
- Grid: 30 per page, poster tiles with title (2 lines, ellipsis) and «2024 · 12 серий»; loading the next page when focus
  reaches the last row («Загружаю ещё…»); the end of results shows «Это всё».
- OK = anime page. Back from the grid = filters row; Back from filters = previous screen (Home).

### 3.5 Anime page
- Header: backdrop (poster blurred), poster, title, original title, facts line «2024 · 24 серии · Онгоинг · 16+», genres,
  description (4 lines, «Ещё» opens a full-screen text).
- Primary button, focused on open: **«Смотреть с 1 серии»** (never started), **«Продолжить с 12:40 · 5 серия»** (position
  saved), **«Смотреть 6 серию»** (previous one finished), **«Пересмотреть с начала»** (everything watched). The label shows
  the exact episode so there are no surprises.
- Secondary: «С начала» (episode 1 from 0:00), «Сезоны/серии» scroll hint.
- Seasons: tabs (`h2.the-anime-season`: «1 сезон», «Фильмы», arcs); the current one is selected on open. Episode grid:
  numbered chips with the title on focus; marks: ✓ watched, ▶ the one «Продолжить» would play (accent), a thin progress
  underline for a started one; Jutsu+ gated episodes carry a lock icon only when the account is known not to have Jutsu+.
- Franchise hub (e.g. `/naruuto/`): the page is a list of section pages; the app merges them into one list of tabs
  (section title as tab, episodes numbered as on the site). One load per section on demand, not all at once.
- OK on an episode = play it. Very long titles: ellipsis in lists, full title (up to 3 lines) in the header and OSD.
- **«Отметить просмотренным»** (third button, signed-in accounts): for series watched elsewhere. «Все серии» finishes
  every unwatched episode of the page; «Выбрать серию» turns OK on an episode into «Её и все до неё» / «Только её»
  until Back, «Отмена» or a marking. The site is told episode by episode (§5.12), a progress dialog counts and can stop it. Nothing can be
  unmarked: the site has no such action.
- A page with one group of episodes and no season heading shows no tab strip.
- Back → the screen it was opened from, with the previous focus restored.

### 3.6 Player
- Full screen `<video>`; keys: OK/Play/Pause toggles pause, Left/Right = ±10 s (holding accelerates to ±60 s), Up shows
  the OSD, Down opens quality/settings, Back = leave (see below), Red = skip opening/ending when the button is shown,
  Rewind/Fast-forward keys = ±30 s, Channel up/down = next/previous episode.
- **OSD** (shown on any key, hidden after 4 s, always while paused): anime title + «3 сезон, 5 серия», seek bar with time
  (elapsed / total), markers for opening and ending on the bar when timecodes exist, current quality, buttons
  [⏮ ⏯ ⏭ «Качество» «Серии»].
- **Resume**: start at saved position − 5 s when 30 s < position < the end threshold (section 5); otherwise from 0. The
  saved position comes from `episode_logged_start` on the episode page. A toast «Продолжаем с 12:40» shows for 3 s.
- **Skip button**: «Пропустить опенинг» appears when position is inside `[video_intro_start, video_intro_end)`, «Пропустить
  эндинг» from `video_outro_start`; focused, OK activates it, it disappears after 10 s of showing or when left. Opening
  skip = seek to `video_intro_end`. Ending skip = end mark + next episode (or the end screen if none).
- **Auto-skip settings** (off by default, section 3.7): opening is seeked over when it begins (an episode started inside it
  opens past it); the ending is skipped at its start. The viewer's own rewind into a skipped region is left alone.
- **Autoplay next**: at the end of the episode (rule in section 5), if a next episode exists and autoplay is on, an overlay
  «Следующая серия через 10 с» with the title/poster of the next one and buttons «Смотреть сейчас» (focused) / «Отмена».
  Countdown 10 s; Cancel or Back stops it and goes to the anime page. If the viewer pressed anything during the last
  minute the countdown is still shown (no "are you there" prompt in v1).
- **Quality**: Down → list of the resolutions the episode page offers (1080/720/480/360, only existing ones) with the
  current checked; changing restarts the stream at the same position (≤ 3 s gap); the choice is the default for all
  later episodes until changed in Settings. Default setting: «Авто» = the best offered.
- **Buffering**: a spinner after 1 s of stall; after 20 s of no data an error dialog (US-17).
- **Back**: first Back hides the OSD if shown, otherwise leaves the player: saves the position (one save, section 5),
  returns to the anime page with the episode grid focused on the current episode. Leaving never asks.
- The screen saver / dimming is blocked while playing and not paused; allowed while paused > 5 min.

### 3.7 Settings
Vertical list; the right side shows the current value.
- **Аккаунт**: «Вход выполнен: da***» (masked), «Выйти» (confirm: «Выйти из jut.su на этом телевизоре?»; wipes cookies and
  credentials, returns to sign-in). Anonymous: «Войти».
- **Автоплей следующей серии** — on (default) / off.
- **Пропускать опенинги** — off (default) / on. Hint: «Если на jut.su есть таймкоды».
- **Пропускать эндинги** — off (default) / on. Hint: «Серия засчитывается сразу, дальше — следующая или стоп».
- **Качество по умолчанию** — Авто (default) / 1080p / 720p / 480p / 360p; the best one not above the choice is used.
- **О приложении**: version, build, license (MIT), GitHub URL and a short «Не связано с jut.su» line, a log export
  (writes a text file of the last 200 events without credentials) for bug reports.
- Back = previous screen; changes apply immediately (no Save).

## 4. Navigation map
```
splash -> sign-in (no session) -> home
home -> search | catalogue | settings | anime page | player (play key)
search/catalogue -> anime page -> player -> (Back) anime page
player end -> next-episode overlay -> player (next) | anime page
```
Back summary: home = exit dialog; top-bar screens (search, catalogue, settings) = home; anime page = where it came from;
player = anime page; dialogs = close; keyboard = close keyboard; sign-in = exit dialog.

## 5. Progress rules (exact; from BRIEF)

Let `P` = playback position in whole seconds, `D` = duration, `pview_id`, `pview_category`, `the_login_hash` from the
episode page.

1. **Every 37 s of playing time** (timer paused while paused/buffering): `previously_viewed_time.php` with
   `pview_id_seconds=P`, `mark_as_viewed=no`, `mark_as_restart=no`.
2. **Viewed mark at 74 s**: once `P ≥ 74` (the second tick) the same query goes to `previously_viewed.php` with
   `mark_as_viewed=yes`, and every later tick keeps going there with `mark_as_viewed=yes` (what the site player's
   `custom_player.js` does once two intervals passed, and what the reference implementation sends; corrected after
   the code review, 2026-11-30).
3. **Positions ≤ 10 s are never sent** (no tick, no save on exit).
4. **Save on leave**: Back out of the player, the next/previous episode, quality change and `webOSRelaunch`/`visibilitychange`
   (app sent to background) send one save with the current `P`, if `P > 10`.
5. **The end of an episode** is the first of:
   - **a)** the ending starts: `P ≥ video_outro_start` (when the page has the timecode), or
   - **b)** no outro timecode: remaining time `D − P ≤ clamp(3 % of D, 10 s, 90 s)` (for a 24-minute episode ≈ 43 s), or
   - **c)** the video's `ended` event (also covers pages with no timecode and no duration).
   At the end, once per play: a save at the position of the play (`previously_viewed.php … mark_as_viewed=yes`; the
   last second when the position is below 74 s or unknown), then `previously_viewed.php …
   mark_as_restart=yes&is_shareplay=no` (+ `vid_dur_mark=<D>` only when `1 < D < 150`). The save belongs to the end
   mark (rule 13): a play that resumed just before the end has not saved anything yet. Rationale: the site player marks the end at the ending, so «На очереди» moves on while the credits
   run; the reference (private) project did the same for its «Пропускать эндинги» setting and used `D − 3 s` as the natural
   end; our fallback (b) is wider on purpose because TV viewers stop in the credits.
   If «Пропускать эндинги» is on, (a) also triggers the skip (next episode or end screen); if off, playback goes on
   and the end mark just silently counts.
6. **After the end mark**, every later save of that episode in this play (including the save on leaving) is sent with
   `mark_as_restart=yes` to `previously_viewed_time.php`, `mark_as_viewed=no`. A save with `no` would reopen the
   episode: never send it.
7. **Resume next time**: an episode that has an end mark starts from 0:00 («Пересмотреть») and the next episode is the
   one offered; an episode with a position and no end mark resumes at `P − 5 s` if `30 s < P`.
8. **Never** call `anime_next_action.php an_action=dontshow` (not for «hide», not to clear a tile).
9. The server answer to every progress request must be `ok`; anything else is logged, shown nowhere, retried by the
   queue (US-18). The very first non-`ok` answer to the viewed mark after a fresh login = the session is dead → US-20.
10. Rates: progress requests never exceed one per second; the 37 s timer is wall-clock of *playing* time, not drift-
    corrected, same as the site player.
11. The last released episode: after its end mark there is no next episode; the end screen says «Это последняя вышедшая
    серия» and the anime page shows it as watched; the player never calls `anime_next_action watched` (the end mark
    does it).
12. **Marking by hand** («Отметить просмотренным», no playback). The site keeps one pointer per anime, the «На очереди»
    tile, and moves it behind whichever episode was finished last:
    - the episode the tile shows: the tile's own «Просмотрено», `POST anime_next_action.php` with `pview_id`,
      `pview_category`, `an_action=watched` and the front page's `the_login_hash`. One request; the answer names the
      episode the tile shows next (`oknext<pview_id>|<anime>|<label>|<url>|<pct>`) or `okend`, so a run of episodes
      is one request each. A request for an episode the tile does not show changes nothing and is answered with the
      tile as it is, so the answer is held against the episode that follows on the anime page;
    - any other episode: what the player would have sent, with ids from the episode page: the viewed save at the last
      second (`previously_viewed.php … mark_as_viewed=yes`), then the end mark. Always the pair: the end mark alone
      leaves the episode unmarked on the anime page, and the site then resets the saved position of another started
      episode, also one of another anime (rule 13);
    - afterwards one request puts the tile where the viewer expects it, when the site did not. The viewer's place:
      the tile showed an episode that is neither watched nor marked, so it goes back there: a started episode gets
      the save the player would send at its saved position (any save moves the tile onto its episode); for an
      unstarted one the episode before it is finished once more, when that one is watched or was just marked (else
      the place cannot be reached: the tile stays behind the marked episode). Otherwise the tile belongs on the first
      unwatched episode after the last marked one: when watched episodes follow the marked ones directly, the last of
      them is finished once more (for the last gap of a finished series that is the last episode, and the tile
      leaves). "Finished once more" is the same pair as above, and only ever for an episode that is watched, was
      just marked, or was being marked when the run failed (half of its two requests may have gone through); an
      episode the run never reached is not marked to move the tile. After a failed run the viewer's place is put
      back even when nothing was reported as marked;
    - apart from that one request, episodes already watched are never sent; `dontshow` stays forbidden (rule 8).
13. **Never an end mark on its own.** Sent without a save of the same episode right before it, the site resets the
    saved position of a different started episode: the viewer's «Продолжить» of another anime drops to 0 % and its
    episode shows as watched (seen live with 0.4.0, which sent it to move the tile; fixed in 0.4.1). Every end mark
    of the app is the second half of one service call whose first half is a viewed save of that episode: when
    marking by hand (the last second) and in the player (the position of the play). A save the site refuses stops
    the call: no end mark follows, and the player tries the pair again with its next save.

## 6. User stories

Format: each story is testable on the TV by one person with a remote. «TV» = reference TV unless stated. Test account A
has Jutsu+, account B has none, account C has an empty queue.

**US-1 First launch and sign-in.** As a new user I type my login and password with the remote and reach Home.
- Fresh install shows the sign-in screen after the splash, never Home.
- Typing in the login and password fields works with the on-screen keyboard and the Magic Remote; the password is masked.
- Correct credentials → Home within 5 s and «Продолжить» is filled; credentials survive an app restart and a TV reboot.
- Wrong password → «Неверный логин или пароль», no crash, the password field is empty and focused.

**US-2 Stay signed in.** As a returning user I land on Home without typing anything.
- Launch with a valid stored session → Home within 4 s (cached rows shown first).
- Credentials are never visible in the UI except the masked login; the log export contains none.

**US-3 Browse without an account.** As an undecided user I can look around anonymously.
- «Продолжить без входа» opens Home with the catalogue and search working, «Продолжить»/«На очереди» replaced by «Войди,
  чтобы видеть свои серии» with a button to sign in.
- No progress request is sent while anonymous (check with a network log).

**US-4 Home rows.** As a viewer I see what to watch next on one screen.
- «Продолжить», «На очереди», «Новые серии» match the front page of jut.su opened in a browser with the same account
  (same titles, same order, same episode labels, progress ±1 %).
- Empty rows are hidden; the first tile is focused on launch; OK opens the anime page, the play key plays.
- Pressing Red refreshes; a second press within 1 s does nothing.

**US-5 Continue with one press.** As a viewer I resume the last episode with two presses.
- On Home the first tile is focused; play key → the episode starts within 8 s at saved position − 5 s with the toast
  «Продолжаем с MM:SS».
- Episodes without a position (> 30 s) start at 0:00.

**US-6 Search by voice.** As a viewer I say a title and see results.
- Mic key on the Magic Remote (from Home and from the anime page) opens Search listening; saying «Ван Пис» fills the field
  and shows the results within 3 s.
- Empty speech → the «Не расслышал» message; the keyboard still works; no crash when voice is unavailable (non-ThinQ
  TV): the mic hint is hidden.
- A query with no matches shows «Ничего не нашлось по «…»».

**US-7 Search by typing.** As a viewer without voice I type a title.
- OK on the input opens the keyboard; Enter searches once; Back closes the keyboard first, then the screen.
- Russian, Latin and digits work («86», «Ван Пис», «one piece»).

**US-8 Catalogue with filters.** As a viewer I find something new by genre, year and sort order.
- «Жанр», «Год», «Сортировка» open lists with exactly the site's values; applying one reloads the grid within 3 s.
- Default is «По рейтингу»; «Сбросить» appears only when something is chosen and restores the default.
- Scrolling to the end loads the next page (30 titles each) without losing focus; the last page ends with «Это всё».
- A genre + year combination with no results shows «Ничего нет».

**US-9 Anime page.** As a viewer I see an anime's seasons, episodes and what I watched.
- Poster, title, original title, facts line and description match the site; the primary button label is correct for the
  four states (new, in progress, between episodes, all watched) and is focused on open.
- Season tabs match `h2.the-anime-season`; watched episodes show ✓, the current ▶, a started one a progress underline
  (compare with the site).
- A franchise hub (e.g. Naruto) shows its sections as tabs; the episode numbers equal the site's; a section loads on
  first selection only.
- A title of 120+ characters never overflows the screen (ellipsis in lists, wrapped in the header).

**US-10 Start an episode.** As a viewer I play any episode in two presses.
- OK on an episode chip starts it; the picture starts within 8 s on a 100 Mbit connection at 1080p; the video plays with
  sound and seeks anywhere without a restart (the signed URL works for the app's own requests: BRIEF, UA binding).
- A title that starts during the 37 s window of a previous episode never sends the old episode's id.

**US-11 Player controls and OSD.** As a viewer I control playback with the remote.
- Left/Right ±10 s (hold accelerates), OK pause/play, OSD on any key and gone after 4 s while playing, always visible
  while paused; Rewind/FF keys ±30 s.
- The seek bar shows elapsed/total and opening/ending markers when the page has timecodes.
- Seeking to a not-yet-buffered point shows the spinner and resumes without leaving the player.

**US-12 Resume and the position.** As a viewer I continue exactly where I stopped, even after a power loss.
- Leave the player at 12:40 (Back) → the anime page → «Продолжить с 12:40» (±5 s) and the site shows the same position.
- Turn the TV off with the remote at 12:40 mid-episode → the last save is at most 37 s old; turning it on and starting
  the episode resumes at that save − 5 s; the site's position equals the app's (check both).
- Positions ≤ 10 s are not saved: start, wait 8 s, Back → no request is sent.

**US-13 Progress is the site's.** As a viewer I see the same progress on the site and the app.
- Network log of a 5-minute watch shows: a save at ≈ 37 s with `mark_as_viewed=no`, the viewed mark at ≈ 74 s, saves
  every 37 s after, all answered `ok`, never faster than 1/s.
- After the end mark every later save has `mark_as_restart=yes` (including the save on Back); no request with `no`
  follows the end mark.
- No request ever contains `dontshow`.

**US-14 The end of an episode.** As a viewer I get the episode counted as watched when I reach the ending.
- With an outro timecode: at `video_outro_start` one end mark is sent, right after a save of that position (check the
  log); the site shows ✓ and the tile has
  left «На очереди» (or moved to the next episode) within a minute.
- Without a timecode: at `D − clamp(3 % D, 10 s, 90 s)` one end mark; with the `ended` event as the last resort.
- Starting the same episode again after the end begins at 0:00; Back in the credits sends the final save as `restart=yes`.

**US-15 Skip opening and ending.** As a viewer I skip the opening and ending with a button or automatically.
- Inside the opening window a focused «Пропустить опенинг» appears; OK seeks to `video_intro_end` within 1 s; no button
  for an episode without timecodes.
- «Пропускать опенинги» on: an episode starting inside the opening begins at `video_intro_end`; a later one is skipped
  when it begins; the viewer's own rewind into the opening is not skipped again.
- «Пропускать эндинги» on: at `video_outro_start` the end mark is sent and the next episode (or the end screen) follows;
  off: «Пропустить эндинг» appears and does the same on OK, otherwise the video plays on.
- Anonymous or no timecodes: nothing is skipped and no button is shown.

**US-16 Autoplay next with a countdown.** As a viewer the next episode follows automatically.
- At the end (rule 5) with autoplay on: the overlay «Следующая серия через 10 с» shows the next title; «Смотреть
  сейчас» starts at once; «Отмена» or Back returns to the anime page and stops the countdown.
- Autoplay off: the overlay is replaced by «Серия закончилась» + «Следующая серия» / «К странице аниме».
- The next episode starts at its saved position if it has one (else 0:00); the previous episode's last save and end mark
  were already sent.
- Last released episode: «Это последняя вышедшая серия» with «К странице аниме»; no countdown, no error.

**US-17 Network problems.** As a viewer I understand what is wrong and can retry.
- No network at launch: Home shows the cached rows with «Нет сети — показаны сохранённые данные» and «Повторить»; nothing
  crashes, sign-in is not forced.
- No network during playback: spinner at 1 s, a dialog «Нет соединения» with «Повторить» / «К странице аниме» after 20 s;
  reconnecting resumes from the current position by «Повторить».
- A jut.su 5xx or timeout on a list: «jut.su не отвечает» with «Повторить»; the app stays usable.

**US-18 Progress during an outage.** As a viewer my progress is not lost when the network blinks.
- Failed progress requests are retried with the latest position only (not a backlog), at the next 37 s tick and once on
  leaving; when there is still no network at leaving, the position is kept on the TV and sent at the next successful
  launch (only if it is newer than the site's `episode_logged_start`).

**US-19 Cloudflare challenge.** As a viewer I am not locked out when the site shows its challenge.
- A response with `<title>Just a moment...</title>` is detected, never parsed as content; the app shows «jut.su просит
  проверку браузера. Подожди минуту и повтори» with «Повторить» and automatic retry after 60 s, backing off to 5 min.
- Cached rows stay visible; playback of an already loaded episode is not interrupted; a progress request that hits the
  challenge is queued as in US-18.

**US-20 Expired or missing login.** As a viewer a dead session fixes itself.
- When a page or a progress request shows an empty `dle_login_hash` while credentials are stored, the app signs in
  again silently once and repeats the request; the viewer sees nothing, or at most «Перезашёл на jut.su».
- When the silent login fails (password changed): «Сессия истекла. Войди заново» opens sign-in with the login prefilled;
  playback of the current episode continues to its end, progress requests are queued until a sign-in.
- An anonymous episode page (`pixel.png` sources) after a login that looked fine → treated as the dead-session case, not
  as a Jutsu+ gate (account B, then account A with a corrupted cookie).

**US-21 Jutsu+ gated episode.** As a viewer without Jutsu+ I am told why an episode does not play.
- Account B on a gated episode: the dialog «Серия доступна только с Jutsu+» with «Назад»; no player opens; the episode chip
  shows the lock after the first such answer; non-gated episodes of the same anime play.
- The app never tries to work around the gate; account A plays the same episode.

**US-22 Empty queue and new users.** As a viewer with nothing in progress I still get a useful Home.
- Account C: «Продолжить» and «На очереди» are hidden and a card «Здесь появятся начатые серии. Найди аниме в каталоге»
  with a button to the catalogue; «Новые серии»/«Рекомендации» show if the site has them.

**US-23 Back key behaviour.** As a viewer Back always does the expected thing.
- Home: dialog «Выйти из приложения?» (default «Остаться»); «Выйти» closes the app; Back again on the dialog closes it
  (stay).
- Search/catalogue/settings: to Home. Keyboard open: closes the keyboard. Anime page: to the previous screen with focus
  restored. Player: hides the OSD, then leaves with one save to the anime page. Overlays/dialogs: close. Sign-in: exit
  dialog.
- Walk through every screen pressing Back repeatedly from a deep path (home → catalogue → anime → player): ends at Home,
  then the exit dialog; no loop, no blank screen.

**US-25 Mark as watched.** As a viewer who saw a series elsewhere I clear it from «Продолжить» / «На очереди».
- Anime page → «Отметить просмотренным» → «Все серии»: the dialog counts up, every episode gets ✓, the primary button
  becomes «Смотреть сначала», the anime is gone from Home; on the site the anime page shows the same marks.
- Marking the last unwatched gap of a finished series takes it off Home (the tile does not stop on a watched episode).
- «Выбрать серию» → OK on episode 7 → «Её и все до неё»: episodes 1–7 get ✓, Home offers episode 8 at 0 %.
  «Только её» on any other episode leaves the tile on the episode the viewer is at (a started one stays in
  «Продолжить»); only a tile on an unstarted episode whose previous episode is neither watched nor marked moves
  behind the marked one.
- Marking never changes another anime: a started episode elsewhere keeps its position in «Продолжить».
- Home: Blue on a tile → «Эту серию»: the tile shows the next episode (or disappears on the last one). A tile that
  moved on meanwhile (finished on another device) is not marked: Home shows the fresh queue.
- «Остановить» / Back during the run keeps what was marked and says «Отмечено N из M». An error (network, Jutsu+
  page) ends the run with a dialog that names it and what was marked before it; the page and Home are read again.
- A page with a single untitled group of episodes has no empty tab above the grid.

**US-24 Settings.** As a viewer I change autoplay, skipping, quality and sign out.
- Each setting applies immediately and survives an app restart; «Качество по умолчанию» = 720p makes the next episode
  start at 720p; an unavailable quality falls back to the next lower one.
- «Выйти»: confirm → cookies and credentials gone (check the storage) → sign-in screen; «О приложении» shows version, MIT,
  GitHub; the log export has no credentials, cookies or signed URLs.

## 7. Edge cases (beyond the stories)
- **Very long titles** (anime names, episode titles, 120+ chars): lists 2 lines + ellipsis, headers 3 lines, OSD 1 line
  marquee after 3 s, never overlap buttons.
- **TV turned off mid-episode**: no event fires; the save from the 37 s timer is the position (US-12). On the next launch
  no stale state is trusted: positions come from the site.
- **Signed URL expired** (paused for hours): a 403 or `error` event on seek → the app reloads the episode page with the
  same UA, resumes at the position once; a second failure shows the network dialog.
- **Two quick episode switches**: the progress timer belongs to one episode id; switching cancels the old timer and sends
  its single save before the new episode's first tick.
- **Episode with `D` unknown or < 150 s** (ads/OVA clips): end by the `ended` event, `vid_dur_mark` only when 1 < D < 150.
- **Anime removed or moved on the site**: 404 → «Эта страница больше не доступна» and a back route; Home tile is dropped.
- **Remote without pointer / pointer used on a pointer-less TV**: no pointer-only controls anywhere.
- **Memory**: a single video element, posters downscaled, lists virtualized; the app must survive 2 h of autoplay.
- **Time zone/clock**: nothing in the app depends on the TV's clock except log timestamps.

## 8. Non-goals and v2

**Non-goals (v1).** Comments, ratings, manga, registration, Jutsu+ purchase or any gate bypass, downloads/offline, multiple
profiles, non-LG TVs, subtitles other than those the site's page offers, own recommendation engine, a cloud backend of any
kind, analytics/telemetry.

**v2 candidates (priority order).**
1. Multi-select genres and extra filters (type, age).
2. Following/unfollowing from the anime page (site actions) and a «Слежу» row.
3. Own «Рекомендации» (AniList) when the site's block is empty.
4. Subtitles/dub choice if the site exposes them.
5. Chromecast-like handoff: continue on the phone/Telegram bot (the private jut-tv project) without a second account.
6. Per-anime quality memory; seek thumbnails; a «Недавнее» row.
7. Localisation of the UI to English; webOS 3 support if there is demand.

## 9. Release and discoverability goals
- **README** (English first, **«По-русски»** section right after the intro, not at the end): one-line pitch, 3 screenshots
  (Home, anime page, player with OSD) and one 10 s GIF (voice search → play), install steps (Homebrew Channel, `ares-install`),
  the unaffiliated-with-jut.su statement, the supported TVs, a link to `docs/`.
- **Homebrew Channel**: a repository manifest (`org.webosbrew.repo` style) and an entry in the community package list;
  `appinfo.json` with an icon, large icon and a splash; a signed `.ipk` attached to every GitHub Release; the manifest
  `ipkUrl` and `ipkHash` kept in sync by the release script.
- **GitHub**: repo `kleinpimmel/jutsu-webos`, MIT, topics `webos`, `lg-tv`, `webos-homebrew`, `homebrew-channel`, `anime`,
  `jut-su`, `jutsu`, `smart-tv`, `rooted-tv`; a short description in Russian and English; release notes in both languages;
  issue templates (bug with the TV model, webOS version, log export).
- **Search keywords** in the README (Russian): «jut.su на LG», «аниме на телевизоре LG webOS», «jutsu приложение для
  телевизора».
- **Done when** a stranger can install it from the README in under 5 minutes and the repository shows up for «jut.su lg
  webos» queries on GitHub and in a web search within a month of the first release.

## 10. Open product questions
1. «Продолжить» vs «На очереди»: both come from the same site block. Should «Продолжить» be only the items with a saved
   position > 30 s (a row of its own) and «На очереди» the rest, or one row with a large first tile?
2. End threshold without an outro timecode: `clamp(3 % D, 10 s, 90 s)` is my reading of «3 % / 90 s». Is the intent the
   *larger* of the two (the last 90 s)? It changes when an episode leaves the queue by ~45 s.
3. Should the end mark at the outro start (when the viewer keeps watching the credits and autoplay/skip are off) be sent
   at once, as in section 5, or only when the viewer leaves/the video ends? The site player behaves as in section 5, but a
   viewer who rewinds into the credits keeps the episode marked as finished.
4. Anonymous mode: worth the extra paths (US-3) in v1, or sign-in only?
5. Play key on a tile starts at once, OK opens the anime page; confirm this is better than OK = play for a TV audience.
6. Countdown length 10 s and the lack of an "are you still watching" prompt after several episodes: acceptable?
7. Will the ThinQ voice-input result be available to a homebrew app on a rooted TV at all (webOS 4.4.3)? If not, voice
   search in v1 is limited to TVs where it works and US-6 degrades to typing (needs a spike).

## 9. Decisions (integrator, 2026-11-30) — answers to the open questions above

- **D1 Home rows.** «Продолжить» = queue items with `progressPct > 0` (the first one is the hero with «Продолжить» and
  «Все серии»); «На очереди» = queue items at 0 %; then «Новые серии», then «Рекомендации».
- **D2 End without a timecode** = the clamped rule of §5 (remaining ≤ clamp(3 % D, 10 s, 90 s)).
- **D3** The end mark goes out as soon as the outro starts, also when the viewer keeps watching.
- **D4 Anonymous browsing** is in v1: home shows «Новые серии» and «Рекомендации», catalogue and search work; playing
  asks to sign in (an anonymous session only gets placeholder sources anyway).
- **D5 OK on a «Продолжить» / «На очереди» / «Новые серии» tile plays at once**; the hero also has «Все серии»; the
  player OSD has «Все серии» (opens the anime page). Recommendation and catalogue tiles open the anime page.
- **D6** 10 s countdown; after 3 episodes in a row autoplayed with no key press, «Вы ещё смотрите?» pauses the video
  (sleep + OLED protection).
- **D7 Back on Home** opens the dialog «Выйти из приложения?» (Да / Нет), not a press-twice toast.
