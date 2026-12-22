# Architecture

Read first: `BRIEF.md` (site facts), `PRODUCT.md` (screens, progress rules, user stories), `UX.md` (tokens, focus model,
layouts), `PLATFORM.md` (webOS research). This file is the contract between the work packages.

## 1. Shape

```
┌──────────── LG TV (webOS 4.x+) ────────────────────────────────────────────────────────────┐
│  Web app  (Chromium 53+, Preact)            JS service (Node 8+)                           │
│  app/src  ── Luna call (JSON) ──────────▶   service/src                                     │
│   screens, focus, player, tracker            jut.su HTTP client (cookies, UA, Referer,     │
│   localStorage: session, settings            windows-1251), parsers, progress calls,        │
│   <video src=signed mp4 URL>                 optional 127.0.0.1 stream proxy                │
└─────────────┬────────────────────────────────────────┬──────────────────────────────────────┘
              │ video (https, signed for page UA)       │ pages + ajax (https)
              ▼                                        ▼
        *.yandexwebcache.org                         jut.su
```

- **The service is the site engine and is stateless.** The app keeps the cookie jar (`Session`) in `localStorage`
  and sends it with every call; every reply returns the updated jar. Nothing persists in the service, so service
  restarts, the jail and its file system do not matter. Only an in-memory cache (anime pages 5 min, filters 1 h) and
  the 1 req/s throttle live in the service process.
- **The app is UI + playback + the progress tracker.** It never talks to jut.su directly (no CORS, no forbidden
  headers, no cookie games in the web engine).
- **Desktop dev mode**: `npm run dev` serves the app at http://localhost:5173 and runs the same service handlers
  behind `POST /api/<method>`; the app's bridge picks HTTP when `window.PalmServiceBridge` is absent. Everything but
  the remote keys, voice and the TV's media pipeline can be built and screenshotted in a desktop browser at
  1920×1080.

## 2. Runtime targets and code rules

| part | engine on webOS 4.x | esbuild target | notes |
| --- | --- | --- | --- |
| app | Chromium 53 | `chrome53`, iife, minified | no CSS grid/`gap`/`aspect-ratio`; flexbox only |
| service | Node 0.12 (LG docs for 4.x; read the real one with `node -v` on the TV) | esbuild → Babel preset-env `node 0.12` + core-js, cjs, ES5 output | `webos-service` is external (provided by the TV); no `Buffer.from`, no `URL` class |

- esbuild lowers **syntax** (async/await → generators, `?.`, `??`, spread); it does not polyfill **built-ins** or
  **RegExp features**. ESLint (`eslint-plugin-es-x`, restrict-to-es2016 minus lowered syntax) and `tsc` (`lib:
  ES2016`) ban them: no `Object.entries/values/fromEntries`, `padStart`, `Array#flat`, `matchAll`, `replaceAll`,
  `Promise#finally`, `allSettled`, `AbortController`; no named groups, lookbehind, `s` flag, `\p{…}`. Write
  `[\s\S]*?` instead of `.*?` with `s`. Helpers for the common needs live in `shared/util.ts`.
- TypeScript strict everywhere; shared JSON types in `shared/types.ts`, method table in `shared/api.ts`.
- No runtime dependencies besides `preact` and `qrcode-generator` (MIT, ES5; draws the sign-in QR) in the app. The service uses only Node built-ins (`https`, `http`, `zlib`,
  `url`, `querystring`, `crypto`) + `webos-service` on the TV.

## 3. Repository layout and ownership (work packages)

```
shared/                 types.ts, api.ts, util.ts                              (integrator)
service/src/
  net/http.ts           request(): https/http, redirects, gzip, timeouts       WP-S
  net/cookies.ts        Set-Cookie parsing, jar ↔ Session, domain/path match   WP-S
  net/cp1251.ts         windows-1251 decode/encode (form bodies!)              WP-S
  net/throttle.ts       ≥1 s between jut.su requests, retries w/ backoff       WP-S
  net/proxy.ts          127.0.0.1 stream proxy (Range passthrough, UA)         WP-S
  pair.ts, pair-page.ts phone sign-in: LAN page server, one-time codes, the     WP-Q
                        phone page (§7)
  site/regex.ts         every jut.su regex/constant (port of site.py)          WP-P
  site/parse-*.ts       pure parsers: home, anime (+hub), episode, catalog,    WP-P
                        filters, login result
  site/progress.ts      pure builders of the progress queries                  WP-P
  artwork/*.ts          AniList / Kitsu artwork matching (port of jutsu-tv's artwork/): fuzz, match, matcher,   art
                        providers (batched GraphQL, rate limit), resolver (§10)
  jutsu.ts              JutsuClient: session + throttle + get/post + hashes     WP-S
  handlers.ts           one function per method of shared/api.ts                WP-S
  index.ts              webos-service registration (Luna)                       WP-S
  devserver.ts          desktop dev HTTP bridge (+ static files)                WP-S
app/src/
  main.tsx, app.tsx     bootstrap, router (screen stack), error boundary        WP-U
  platform/*.ts         bridge (Luna | HTTP), keys, pointer, storage, voice     WP-U
  focus/*.ts            spatial navigation engine                               WP-U
  ui/*.tsx              Button, Row, Grid, PosterCard, EpisodeCard, Keyboard,   WP-U
                        Toast, Spinner, Dialog, Icon
  styles/*.css          tokens + components (from UX.md)                        WP-U
  i18n/ru.ts            all UI strings (UX.md microcopy table)                  WP-U
  screens/Login.tsx, Settings.tsx                                               WP-U
  screens/Home.tsx, Search.tsx, Catalog.tsx, Anime.tsx                          WP-B
  art/*.ts              artwork cache (localStorage), loader, image fallback, useArtImage hook (§10)   art
  player/*.tsx|ts       Player screen, OSD, tracker (pure), skip, autoplay      WP-V
scripts/build.mjs, package.mjs, dev.mjs, icons                                  integrator / WP-S (dev.mjs)
tests/service/**, tests/app/**, tests/fixtures/**                               each WP its own
```

A package edits only its own files; anything in `shared/` goes through the integrator (ask in the final report).

## 4. Service ↔ app protocol

- Luna: `luna://com.github.kleinpimmel.jutsu.service/<method>`, params = `Params<M>` JSON. The service answers
  `{returnValue: true, ok: true, data, session?}` or `{returnValue: true, ok: false, code, message, session?}`
  (`returnValue: true` even for site errors, so the app gets one shape; `returnValue: false` only for bus errors).
- Dev: `POST /api/<method>` with the same JSON; same reply without `returnValue`.
- App side: `platform/bridge.ts` exposes `call<M>(method, params): Promise<Result<M>>`; it injects `session` and
  `ua`, saves the returned session, and rejects with `ServiceError {code, message}`. A `login_required` error clears
  nothing by itself; the UI decides (re-login with stored credentials with the stored credentials, else the sign-in screen).

## 5. Video (the signed URL problem) — proven facts and the plan

Proven 2026-11-30 from a server: `hash2` binds the URL to the User-Agent that fetched the episode page; the video host
answers 403 to any other UA (including other Chrome UAs, GStreamer, curl). The `http://` form of the URL also works.

Plan, in order, decided on the real TV (spike S-V in `docs/SPIKES.md`):

1. **Direct** — the app passes `navigator.userAgent` as `ua` to `episode`; the service fetches the page with it;
   `<video src>` gets the URL. Works iff the webOS media pipeline sends the web engine's UA.
2. **Direct with the pipeline's UA** — if the media pipeline sends its own fixed UA (spike: log the UA a
   `<video>` sends to a test server), the app passes that UA instead.
3. **Proxy** — `proxyUrl` returns `http://127.0.0.1:<port>/v/<token>`; the service streams the upstream with the page
   UA, passing `Range` and the status/length headers through. Needs the service kept alive during playback (the
   player holds a subscribed `keepAlive` call).

The player tries the configured strategy and falls back to the next one on a media error before the first frame.
Settings → «Режим видео» (Авто / Напрямую / Через прокси) exists for support cases.

## 6. Progress tracker (app/src/player/tracker.ts, pure, unit-tested)

Exactly PRODUCT.md §5. Inputs: `tick(positionS, durationS, playing)`, `seeked`, `ended`, `leave`. Outputs: commands
`{type: "save", positionS, endMarked}` / `{type: "end"}` / `{type: "skipIntro", toS}` / `{type: "next"}` that the
player executes through the bridge. Rules:

- save every 37 s of *playback time* (not wall time) while playing, and once on pause > 5 s, on leaving, on app
  hide (`visibilitychange` / webOS `webOSRelaunch`); never for P ≤ 10 s;
- the service decides the endpoint: `previously_viewed.php` + `mark_as_viewed=yes` when P ≥ 74 s and no end mark,
  else `previously_viewed_time.php`; with `endMarked` → `mark_as_restart=yes`, `mark_as_viewed=no`;
- the end (first of): P ≥ outro start; P ≥ D − clamp(3 % D, 10, 90); `ended`. One end mark per play: `markEnded`
  carries the position and the service sends a viewed save of it, then the end mark (never the end mark alone:
  PRODUCT §5 rule 13);
- autoplay: after the end, next episode exists and autoplay on → 10 s countdown overlay; after 3 autoplayed episodes
  without any key press, «Вы ещё смотрите?» pauses (OLED + sleep protection);
- never `dontshow`; the player never calls `anime_next_action`.

**Marking by hand** (`markWatched`, PRODUCT.md §5.12; `app/src/screens/marking.ts` + pure `mark-model.ts`,
`service/src/handlers.ts`). The app works out the episodes (page order, watched ones dropped) and calls the service in
chunks: at most `MARK_MAX_PATHS` paths per call, and a call stops starting new episodes after `MARK_BUDGET_MS`, so the
progress dialog moves and «Остановить» takes effect between calls. Each call carries the tile (`pointer`: object, `null`
= none, absent = read the front page) and, per path, the episode that follows it on the page (`following`). The service
finishes the tile's own episode with the tile's «Просмотрено» (one request, front-page hash) and accepts it only when
the site's answer names the following episode (or `okend` for the last one; without `following`, Home's «Эту серию», any
other episode in the answer counts); any other episode, and any answer that
does not fit, goes the player's way (episode page → viewed save → end mark), after which the tile is read again. The
reply returns the tile for the next call. A call that fails after it finished some episodes answers with them and the
error code (`failed`); with nothing finished the call itself fails. The service runs one `markWatched` per account and
anime at a time, in arrival order, so a call the app stopped waiting for is never overtaken by the next one. When the
run ends (also stopped or failed) one `settle` call puts the tile where it belongs: `resume` = the save the player
would send at the saved position, `end` = a watched episode finished once more by the same pair (viewed save, end mark).
The service never sends an end mark on its own: without a save of the same episode before it the site resets the saved
position of another started episode (PRODUCT §5 rule 13). The anime cache of the service is
dropped; the app re-reads the page and Home, after an error as well. After a failed call the site may hold more than
was reported, so a tile that showed an episode outside the run is put back in any case (except an unstarted episode whose previous
episode is neither watched, marked nor the one that was being marked, which no request reaches); beyond that the settle is
worked out from the reported marks only (known limit: the marks of a call the app gave up on are not in its count). A deep link that arrives meanwhile closes the
progress dialog and stops the run after the running call.

## 7. Session, credentials, settings (app/src/platform/storage.ts)

`localStorage` keys: `jutsu.session` (cookie jar + login name), `jutsu.cred` (login + password, always stored after a
successful sign-in; used for a silent re-login on `login_required`), `jutsu.settings`
(`autoplay`, `skipOpening`, `skipEnding`, `quality`, `videoMode`), `jutsu.cache.home` (last home for an instant
first paint). Sign out removes all `jutsu.*` keys and bumps a session generation counter: service replies that were already
in flight (they started before the sign-out) never write their session back. A failed `login` reply never stores a session.
Bridge timeouts: 30 s, `progress` / `markWatched` 90 s (the service may retry the site for ~63 s), `markEnded` 150 s
(two site requests). Nothing leaves the TV except requests to jut.su and the video host.

**Phone sign-in (`service/src/pair.ts`).** Methods `pairStart`, `pairPoll`, `pairResult`, `pairStop` (shared/api.ts). The
credentials travel **phone → TV over the home LAN in plain HTTP** (`http://<TV address>:47800/p/<code>`, port 47800 or a
random one when busy), never via any server of ours or anyone else's:

- the page server is the JS service's own `http` server on `0.0.0.0`; it starts on `pairStart` and closes when the sign-in
  screen leaves (`pairStop`; unclaimed codes die at once, an attempt in flight keeps it for ≤ 60 s so the phone can read the
  result) or 5 minutes after the last code expired;
- a code is 8 random characters (`crypto.randomBytes`, 31-letter alphabet without `I L O 0 1`), valid 5 minutes, **single use**;
  more than 10 unknown codes a minute from one address → 429 for a minute; bodies over 4 KB are refused;
- login and password live **in memory only**, from the POST until `pairPoll` hands them to the app exactly once (then wiped);
  they and the code are never logged; everything echoed into HTML is escaped; replies carry `no-store`, `no-referrer`
  and a CSP;
- the app then signs in through the normal `login` method (the credentials reach jut.su over https, as always) and reports the
  verdict with `pairResult`; a failure opens a fresh code for the phone's retry. The app keeps a `keepAlive` subscription while
  the QR is on screen, so the service is not reaped.

The exposure is the usual one of a LAN page without TLS: someone on the same Wi‑Fi who learns the code in the 5 minutes
before the owner scans it could submit _their own_ credentials (the TV would sign in as them); they cannot read anything
back. The dev server runs the same pairing (the page server binds `0.0.0.0` too, so a real phone on the LAN can test it).

## 8. Voice input

PLATFORM.md §1: webOS has no voice API for apps; the system puts dictated text into the **focused native text
input** (the mic key of the system virtual keyboard / the Magic Remote). So voice = a real `<input>` element:
the Search screen's mic button focuses a real `<input type="search">` (the system keyboard opens with its mic key; the
screen shows «Нажмите кнопку микрофона на пульте и скажите название»), `input`/`change` events feed the query (debounced
search). `platform/voice.ts`: `voice.available()` (true on webOS), `voice.start(inputEl, onText, onState)`,
`voice.stop()`. The own on-screen keyboard stays the default for typing (it never opens the system keyboard).
Verified on the TV in spike S-VOICE (docs/SPIKES.md).

## 9. Errors (UI mapping)

`login_required` → re-login or sign-in screen; `auth_failed` → «Неверный логин или пароль»; `gated` → «Эта серия
доступна только с Jutsu+»; `network` → «Нет связи с jut.su» + «Повторить»; `cloudflare` → «jut.su просит проверку
браузера, попробуйте позже»; `parse` → «Сайт изменился, обновите приложение» + link to the repo; `not_found` →
«Не найдено».

## 10. Artwork (AniList posters and banners)

jut.su's own thumbnails (`gen.jut.su/uploads/animethumbs/anime_<slug>.jpg`, ~200×280) look soft on a 4K TV and the Home
hero stretched one ~5×. The `artwork` method matches every anime to its AniList entry (`coverImage.extraLarge` for
posters, `bannerImage` for wide headers; Kitsu's cover image when AniList has no banner) and the app swaps the images in
after the first paint. The site thumbnail stays as the placeholder and as the fallback for anything unmatched.

**Matching** (`service/src/artwork/`, a faithful port of jutsu-tv's `artwork/{match,anilist,providers,resolver}.py`
without the LLM strategy; `fuzz.ts` reproduces rapidfuzz's `ratio` / `WRatio`, checked against rapidfuzz's own numbers in
`tests/fixtures/artwork/rapidfuzz.json`):

1. `original` — «Оригинальное название» against the entry's romaji / English / native titles (score ≥ 80);
2. `fuzzy` — the same search, every title incl. AniList `synonyms` counts;
3. `slug` — jut.su slugs are mostly romaji (`yozakura-san-chi`): searched, accepted at ≥ 88 and only when no second
   entry is within 3 points (unless the best scores ≥ 95);
4. `synonym` — the Russian title searched on AniList, matched against the synonyms (≥ 85, same ambiguity rule).

Every score loses 1.5 per rank position, 15 when the entry has far more episodes than the site lists (5 when far fewer),
12 when its `seasonYear` is outside the site's years ± 1. No original title and the slug failed → the service reads the
anime's page (facts block only, through `JutsuClient`, throttled, **at most 5 pages per call**) and retries with the
original title and the years. Kitsu (`kitsu.io/api/edge/anime?filter[text]=`) supplies the banner when the matched
AniList entry has none, and the whole art (`source: "kitsu"`) when AniList has no confident match.

**Method** `artwork {items: [{slug, title, originalTitle?, years?, episodes?}] ≤ 30}` →
`{art: {slug: {cover?, banner?, color?, source} | null}}`. `null` = no confident match; a slug **missing** from `art`
could not be decided now (rate limit, network, the 24 s budget of the call): the app asks again later. The searches of all
items are collected per tick and sent as aliased GraphQL (`q0: Page(...) { media(search: $s0) }`, ≤ 10 searches per
request, identical queries once). AniList allows ~30 requests/min: the limiter keeps 28 per 60 s, a 429 waits its
`Retry-After` (or fails the unfinished items at once when that is past the call's budget; the block is remembered for the
next calls). 5xx / network errors: 3 attempts. TLS uses the bundled CA (`service/ca`); proven on real Node 0.12.18.

**Images on the TV.** The TV's Chromium 53 may not trust the certificate chain of `s4.anilist.co` / `media.kitsu.*`. The
app therefore loads every art URL through `new Image()` first (`app/src/art/image.ts`); on `onerror` of an artwork host it
asks `proxyUrl {url}` — for these hosts the service answers `http://127.0.0.1:PORT/img?u=<encoded URL>` — and retries
once through the loopback proxy (`net/proxy.ts`: GET only, hosts `s4.anilist.co`, `img.anili.st`, `media.kitsu.app`,
`media.kitsu.io`, https, `image/*` responses only, upstream cache headers passed, 7-day default). A host whose direct load
failed while the proxy worked goes through the proxy first next time; the proxy base address is learned from the first
answer (no Luna call per image) and renewed once when the service restarted on another port. No setting.

**App** (`app/src/art/`): `cache.ts` keeps `jutsu.art.v1` in localStorage (slug → `{a, t, u}`; hits 90 days, `null`
retried after 7 days, ≤ 600 entries, least recently used dropped first; also removed by «Выйти» like every `jutsu.*` key);
`loader.ts` queues the slugs of the tiles that mount, debounces 300 ms, sends batches ≤ 30, one request at a time, hero and
anime page first, backs a failed or undecided slug off for 60 s, and asks a cached `null` once more when the anime page
brings the original title; `use-art.ts` (`useArtImage`) returns the placeholder first and the art once it loaded. Nothing
here blocks the first paint or moves focus. Used by: Home hero (banner, else the cover cropped to the upper third, under
the dark `home-hero-scrim` gradient; no CSS blur) and the wide «Продолжить» tiles (banner), every poster tile on
Home / Search / Catalog (cover), the anime page (cover poster + banner backdrop). `?fake=1` returns generated SVG art.

Live check (anonymous): `node scripts/smoke-art.mjs` (15 known slugs, original titles given) or `--no-original`
(Russian titles only, like list cards).

## 11. Tests and CI

- `npm test` (vitest): service parsers against trimmed fixtures in `tests/fixtures/site/` (no personal data: the
  logged-in fixtures are reduced to the markup the parsers need, with invented titles where a page was personal);
  cookie jar, cp1251, http client against a local test server, proxy Range passthrough; app: focus engine, tracker,
  keyboard layout, bridge (jsdom); artwork: rapidfuzz parity, scoring, strategies, GraphQL batching / 429 / rate limit,
  image proxy route, app cache (TTL, LRU), loader and the img-error → proxy fallback.
- `npm run lint` = ESLint + `tsc --noEmit`; `npm run format:check`.
- `npm run package` → `dist/<app id>_<version>_all.ipk` + `dist/manifest.json` (Homebrew Channel manifest with the
  sha256). CI runs lint, tests, package, and the webOS compat check; a tag `v*` publishes a GitHub release with the
  .ipk and the manifest.
