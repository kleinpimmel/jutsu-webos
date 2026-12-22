# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [0.4.1] - 2026-12-22

### Fixed

- «Отметить просмотренным» could reset the saved position of another anime: an episode started elsewhere dropped to
  0 % in «Продолжить» and showed as watched. 0.4.0 moved the «На очереди» tile with an end mark on its own, which the
  site answers by resetting another started episode; the tile is now moved by finishing a watched episode once more,
  exactly as the site player does.
- The player could do the same when an episode was resumed just before its end: the end mark went out before the
  first save of that play. The end of an episode now always sends a save of its position first.

### Changed

- A tile on an episode that was not started keeps its place only when the episode before it is watched or was
  marked; otherwise the tile stays behind the marked episode.

## [0.4.0] - 2026-12-22

### Added

- «Отметить просмотренным» on the anime page: mark every episode of a series, one episode, or an episode with all
  before it as watched on jut.su without playing them. A progress dialog counts and can be stopped.
- The Blue key on a «Продолжить» / «На очереди» tile of Home: «Просмотрено» for that episode or for the whole series.
  A finished series leaves Home and comes back when a new episode is out.

### Fixed

- An anime whose episodes have no season heading showed an empty tab above the episode grid. A single group of
  episodes now has no tab strip; an untitled group among several is labelled «Серии» / «Фильмы».

## [0.3.4] - 2026-11-30

### Changed

- The icon is the orange ring with ▶ again (0.3.3's icon is withdrawn).

### Added

- A quiet author credit at the bottom of Settings.

## [0.3.3] - 2026-11-30

### Changed

- New app icon: a TV with a ninja mask and a ▶ (launcher, Homebrew Channel, splash and the sign-in screen).

## [0.3.2] - 2026-11-30

### Changed

- The project moved to the GitHub account `kleinpimmel`; the app id is now `com.github.kleinpimmel.jutsu` (service
  `com.github.kleinpimmel.jutsu.service`). webOS treats it as a new app: install 0.3.2, sign in once more, then remove
  the earlier «Jutsu» tile. Earlier releases were withdrawn; 0.3.2 carries everything listed below.

## [0.3.1] - 2026-11-30

### Added

- Deep link `fromStart: true` on `play`: start the episode at 0:00 instead of the site's saved position («шестую серию
  сначала» by voice through Home Assistant).

## [0.3.0] - 2026-11-30

### Added

- What is playing, for the home network: `GET http://<TV>:47801/status` (anime, season/episode, position, duration,
  playing/paused), so Home Assistant and voice assistants can answer «что играет и на какой минуте?».

## [0.2.0] - 2026-11-30

### Added

- Sharp posters and banners from AniList (Kitsu as a fallback for banners), matched to the jut.su anime: Home hero,
  poster tiles, the anime page. The site's thumbnail shows first and stays when there is no confident match. Images
  load through a loopback proxy on the TV when its browser does not trust the image host's certificate.

### Fixed

- Season tabs on the anime page were clipped at the top and bottom when focused.
- A long one-word title ran out of its tile without an ellipsis; it wraps and is clamped now.
- «Продолжить» on the anime page follows the account's «На очереди» episode; a season the site calls «Кусочек (2 сезон)»
  reads «2 сезон · Кусочек».

## [0.1.1] - 2026-11-30

### Fixed

- The app did not come back to the screen when it was opened again after being sent to the background (Home button):
  it now activates itself on relaunch.
- The focused seek bar stretched its knob into an oval and the time bubble.
- Episodes that were started but not finished were missing from the anime page.

### Added

- Deep links: Home Assistant (or anything that can launch a webOS app) can start an episode or open an anime page in
  the app — see `docs/INTEGRATION.md`.

### Changed

- No «ОП»/«ЭД» labels under the seek bar; the segments alone mark the opening and the ending.

## [0.1.0] - 2026-11-30

First public release.

### Added

- Sign in with your own jut.su account: scan a QR code with the phone and enter the login there (served by the app on
  the TV over the home network), or type it with the on-screen Russian/Latin keyboard. Credentials stay on the TV.
- Home: «Продолжить», «На очереди», «Новые серии», «Рекомендации»; anonymous browsing without an account.
- Search with the Magic Remote microphone (the TV's own dictation) and the on-screen keyboard; catalogue with genre,
  type, year and sort filters.
- Anime page with seasons, arcs, films, fillers and watched marks.
- Player: resume, skip opening and ending (button or automatic), next episode with a countdown, quality choice,
  «Вы ещё смотрите?» after three autoplayed episodes, OLED-friendly auto-hiding controls.
- Progress written back to jut.su exactly like the site player (37 s saves, viewed mark, end mark).
- Video plays directly from the site's video servers with the TV's own User-Agent; an on-TV relay is the automatic
  fallback.
- Background service for webOS 4.x (Node 0.12) with a bundled CA store.
- Releases ship the `.ipk`, a webosbrew-style manifest and a Homebrew Channel repository index (`apps.json`).

[0.4.1]: https://github.com/kleinpimmel/jutsu-webos/releases/tag/v0.4.1
[0.4.0]: https://github.com/kleinpimmel/jutsu-webos/releases/tag/v0.4.0
[0.3.4]: https://github.com/kleinpimmel/jutsu-webos/releases/tag/v0.3.4
[0.3.3]: https://github.com/kleinpimmel/jutsu-webos/releases/tag/v0.3.3
[0.3.2]: https://github.com/kleinpimmel/jutsu-webos/releases/tag/v0.3.2
