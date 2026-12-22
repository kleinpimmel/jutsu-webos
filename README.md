<p align="center">
  <img src="assets/icon-160.png" width="96" alt="Jutsu icon">
</p>

<h1 align="center">Jutsu for LG webOS</h1>

<p align="center">
  Watch anime from <b>jut.su</b> on your LG TV with your own account: continue watching, the «На очереди» queue,
  new episodes, voice search, skip openings and endings, and progress that stays in sync with the site.
</p>

<p align="center">
  <a href="https://github.com/kleinpimmel/jutsu-webos/releases/latest"><img alt="Release" src="https://img.shields.io/github/v/release/kleinpimmel/jutsu-webos?label=download%20.ipk"></a>
  <a href="https://github.com/kleinpimmel/jutsu-webos/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/kleinpimmel/jutsu-webos/actions/workflows/ci.yml/badge.svg"></a>
  <img alt="webOS 4.x+" src="https://img.shields.io/badge/webOS-4.x%2B-a50034">
  <img alt="License MIT" src="https://img.shields.io/badge/license-MIT-blue">
</p>

<p align="center">
  <a href="#русский">Описание на русском ↓</a>
</p>

<p align="center">
  <img src="docs/screenshots/home.png" width="49%" alt="Home: continue watching and the queue">
  <img src="docs/screenshots/signin.png" width="49%" alt="Sign in by scanning a QR code with the phone">
  <img src="docs/screenshots/search-tv.png" width="49%" alt="Search with the on-screen keyboard, on a real LG OLED">
  <img src="docs/screenshots/anime.png" width="49%" alt="Anime page with AniList art, seasons and watched marks, on a real LG OLED">
</p>
<p align="center"><sub>Search and player: captured on an LG OLED65E8 (webOS 4.4.3); the video layer is hardware and does not show in captures. Home and sign-in: the desktop preview with sample data.</sub></p>

> Unofficial. Not affiliated with jut.su or LG. The app is a TV front end for the site: it plays only what your own
> jut.su account can play in a browser, and it stores nothing anywhere except on your TV.

## Features

- **Sign in from your phone.** Scan the QR code on the TV, type your login on the phone (your password manager can
  fill it in), and the TV signs in by itself. Typing with the remote works too.
- **Home that knows where you stopped:** «Продолжить» (episodes in progress), «На очереди», «Новые серии»,
  «Рекомендации», straight from your jut.su account.
- **Voice search** with the Magic Remote microphone, plus an on-screen Russian/Latin keyboard and a catalogue with
  genre, year and sort filters.
- **Anime pages** with seasons, arcs, films, fillers and your watched marks.
- **«Отметить просмотренным»:** mark one episode, everything up to an episode or a whole series as watched (anime
  page, or the Blue key on a Home tile), so what you saw elsewhere stops showing as unfinished.
- **A player made for the couch:** resume where you stopped, skip the opening and the ending (button or automatic),
  next episode with a 10-second countdown, quality choice (1080/720/480/360), «Вы ещё смотрите?» after three episodes
  in a row (sleep and OLED protection).
- **Progress synced like the site's own player**, so jut.su, your phone and the TV always agree on what you watched.
- **No server needed.** Everything runs on the TV. The app's small background service talks to jut.su directly.
- **Home Assistant:** the [Jutsu TV](https://github.com/kleinpimmel/jutsu-ha) integration starts episodes in this app
  (by voice, Telegram or a dashboard); any automation can too, see [docs/INTEGRATION.md](docs/INTEGRATION.md).
- Fast on old TVs (built for the 2018 webOS 4.4 engine), dark OLED-friendly UI, pointer and arrow-key navigation.

## Install

You need an LG TV with webOS 4.0 or newer and either the
[Homebrew Channel](https://github.com/webosbrew/webos-homebrew-channel) (rooted or Developer Mode TVs) or the
Developer Mode app.

### Homebrew Channel (recommended)

1. Open **Homebrew Channel → Settings → Extra repositories** and add
   `https://github.com/kleinpimmel/jutsu-webos/releases/latest/download/apps.json`.
2. Go back to the app list, open **Jutsu**, press **Install**. Updates appear in the same place.

### webOS Dev Manager

Download the `.ipk` from the [latest release](https://github.com/kleinpimmel/jutsu-webos/releases/latest) and install
it with [webOS Dev Manager](https://github.com/webosbrew/dev-manager-desktop) (drag the file onto the app list).

### ares-cli

```bash
npm install -g @webos-tools/cli
ares-setup-device            # add your TV (Developer Mode app → key server)
ares-install --device tv com.github.kleinpimmel.jutsu_*_all.ipk
```

### Rooted TV over SSH

```bash
scp com.github.kleinpimmel.jutsu_*_all.ipk root@TV:/tmp/jutsu.ipk
ssh -t root@TV "luna-send -n 3 luna://com.webos.appInstallService/dev/install '{\"id\":\"com.github.kleinpimmel.jutsu\",\"ipkUrl\":\"/tmp/jutsu.ipk\",\"subscribe\":true}'"
```

## Remote

| Key | Where | Action |
| --- | --- | --- |
| Arrows / OK / Back | everywhere | move, open, go back (Back on Home asks before leaving) |
| Red | menus | search |
| Green | menus | catalogue |
| Yellow | menus | refresh |
| Blue | menus | settings; on a «Продолжить» / «На очереди» tile: mark as watched |
| OK | player | pause / play; skips the opening while «Пропустить» is shown |
| ◀ ▶ | player | −10 / +10 s (OSD hidden) |
| ⏪ ⏩ | player | −30 / +30 s |
| CH + | player | next episode |
| Mic | search | dictate the title |

## FAQ

**Do I need Jutsu+?** Only for the episodes the site itself puts behind Jutsu+. The app shows «Эта серия доступна только
с Jutsu+» for those.

**Where are my login and password stored?** Only on the TV, in the app's own storage, and only if you leave «Запомнить
на этом ТВ» on (then the app can sign in again by itself when the site ends the session). «Выйти» in Settings erases
them. When you sign in from the phone, the login travels from the phone to the TV over your home Wi-Fi, once, and is
never sent anywhere except jut.su.

**Voice search does nothing.** Press the mic key on the on-screen keyboard first: the TV's own keyboard opens, then hold
the microphone button on the Magic Remote and say the title. Voice recognition is the TV's; it needs the TV's voice
service to be set up (LG account / country settings).

**The video does not start.** The app plays the video straight from jut.su's video servers. If that fails it switches to
a local relay on the TV automatically. You can force either way in Settings → «Режим видео». Check that the episode
plays on jut.su in a browser with the same account.

**Will my progress show on the site?** Yes. The app saves your position every 37 seconds and marks the episode watched
at the ending, the same way the site's player does, so «На очереди» on jut.su moves on.

**Where do the posters and banners come from?** (Откуда обложки?) From AniList, matched to the jut.su title by its
original name, slug, release year and episode count; Kitsu fills in a banner when AniList has none. The site's own small
thumbnail shows first and stays for anything that has no confident match. Nothing is sent about you: only anime titles.

**Which TVs work?** webOS 4.0 and newer (2018+). Developed and tested on an LG OLED65E8 with webOS 4.4.3. Reports from
other models are welcome in the issues.

**The site changed and something broke.** Open an issue with the screen and what you did. All site parsing is in
`service/src/site/` with tests pinned to real page fragments.

## Development

```bash
npm install
npm run dev          # http://localhost:5173 — the app with the real service; ?fake=1 for canned data
npm test             # vitest
npm run lint         # eslint (incl. webOS 4.x engine rules) + tsc
npm run package      # dist/*.ipk + manifest + apps.json
```

The app is Preact + TypeScript bundled for Chromium 53; the background service is TypeScript bundled to ES5 for
Node 0.12 (what webOS 4.x runs). Architecture, decisions and the facts proven on a real TV are in [`docs/`](docs/):
[ARCHITECTURE](docs/ARCHITECTURE.md), [PRODUCT](docs/PRODUCT.md), [UX](docs/UX.md), [PLATFORM](docs/PLATFORM.md),
[SPIKES](docs/SPIKES.md).

Contributions are welcome. Please run `npm run lint && npm test` before opening a pull request.

## Русский

**Jutsu** — неофициальное приложение jut.su для телевизоров LG на webOS 4.x и новее. Входите своим аккаунтом jut.su
(проще всего — отсканировать QR-код телефоном), продолжайте серию с того же места, смотрите «На очереди» и «Новые
серии», ищите аниме голосом с пульта Magic Remote, пропускайте опенинги и эндинги. Прогресс сохраняется на jut.su
так же, как в плеере сайта, поэтому на сайте, в телефоне и на телевизоре всегда одна и та же серия.

**Установка:** Homebrew Channel → Settings → Extra repositories → добавьте
`https://github.com/kleinpimmel/jutsu-webos/releases/latest/download/apps.json`, затем откройте Jutsu и нажмите
Install. Или скачайте `.ipk` из [релизов](https://github.com/kleinpimmel/jutsu-webos/releases/latest) и поставьте через
webOS Dev Manager или `ares-install`.

**Досмотрели где-то ещё?** На странице аниме есть «Отметить просмотренным»: одну серию, все серии до выбранной или
весь сериал. То же самое по синей кнопке пульта на плитке «Продолжить» / «На очереди». Сериал перестаёт висеть
недосмотренным и вернётся, когда выйдет новая серия.

**Home Assistant:** интеграция [Jutsu TV](https://github.com/kleinpimmel/jutsu-ha) запускает серии в этом приложении (голосом,
из Telegram или с дашборда).

**Логин и пароль** хранятся только на телевизоре и никуда, кроме jut.su, не отправляются. Нужен ли Jutsu+ — так же, как
на сайте: серии, закрытые Jutsu+, без подписки не играют.

**Откуда обложки:** с AniList (постер и широкий баннер), подбираются к названию на jut.su по оригинальному названию,
адресу, году и числу серий; если баннера нет, берётся с Kitsu. Пока картинка грузится, показывается маленькая миниатюра
сайта; её же видно, если уверенного совпадения нет.

Если что-то не работает — откройте issue с моделью ТВ, версией webOS и тем, что вы делали. Звёздочка на GitHub помогает
другим найти приложение ⭐

## License

[MIT](LICENSE). jut.su and LG are trademarks of their owners; this project is not affiliated with them.
