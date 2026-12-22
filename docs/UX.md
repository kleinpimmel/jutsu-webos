# jutsu-webos — UX / UI specification

10-foot UI for LG webOS TVs (webOS 4.x+, Chromium 53 engine on the reference TV). Russian UI, English spec.
All pixel values are for a **1920×1080** canvas. Screens are authored in `rem` with
`html { font-size: calc(100vw / 120) }` so that 1 rem = 16 px at 1920 and the same layout scales to 1280×720
(write `px / 16` in CSS). 16:9 only; never letterbox.

## 0. Platform rules that shape every decision

| Constraint | Rule |
|---|---|
| Chromium 53 | Layout with **flexbox only**: no CSS Grid (Chrome 57), no flex `gap` (Chrome 84), no `aspect-ratio`, no `inset`, no `:focus-visible`, no `prefers-reduced-motion` (74). Spacing = margins. 2:3 and 16:9 boxes use fixed px sizes from the tokens below (or the padding-top hack). CSS variables are fine. |
| Weak CPU | Animate **only `transform` and `opacity`**. No blur, no `backdrop-filter`, no animated box-shadow, no large shadows. Static `linear-gradient` scrims are fine. At most one running looping animation on screen. |
| OLED | True `#000` page background. No permanent bright element on the player. OSD fades out; hint bars fade out; no logo on the player. Large bright areas (white inverted buttons) stay under ~10 % of the screen. |
| Safe area | 5 % overscan margin: **96 px left/right, 54 px top/bottom**. Rows may bleed off the right edge, but never text/controls inside the margin. |
| Input | Remote arrows, OK (13), Back (461), colour keys, play/pause/stop/ff/rw, CH+/CH−, Magic Remote pointer + wheel + mic. |

## 1. Design tokens

### 1.1 Colour (all on `#000` unless stated)

| Token | Hex | Use | Contrast on `#000` / on `surface-2` |
|---|---|---|---|
| `--bg` | `#000000` | page background (OLED black) | — |
| `--surface-1` | `#0D0D12` | skeleton tiles, keyboard panel | — |
| `--surface-2` | `#16161D` | cards, inputs, popups | — |
| `--surface-3` | `#21212B` | buttons, chips, keys (idle) | — |
| `--line` | `#33333F` | decorative dividers only | 1.7 (not a boundary) |
| `--line-strong` | `#6B6B7A` | input borders, unchecked states | 4.0 / 3.4 |
| `--text` | `#F2F2F5` | titles, body | 18.8 / 16.0 |
| `--text-2` | `#B4B4C0` | secondary text, meta | 10.2 / 8.7 |
| `--text-3` | `#8A8A99` | hints, captions, disabled | 6.2 / 5.2 |
| `--accent` | `#FF6B3D` | primary button, progress, focus outer ring | 7.4 / 6.3 |
| `--accent-ink` | `#0A0A0A` | text on accent / on white | 7.4 on accent |
| `--ok` | `#4ADE80` | watched badge, success | 12.0 |
| `--warn` | `#FFC53D` | «Филлер», Jutsu+ lock, warnings | 13.0 |
| `--err` | `#FF5C5C` | error text/icon | 6.9 |
| `--focus` | `#FFFFFF` | focus ring inner, inverted focus fill | 21 |
| `--scrim-bottom` | `linear-gradient(to top, rgba(0,0,0,.92) 0, rgba(0,0,0,.6) 60%, rgba(0,0,0,0))` | OSD, hero text | — |
| `--scrim-left` | `linear-gradient(to right, #000 0, rgba(0,0,0,.85) 40%, rgba(0,0,0,.2) 100%)` | hero / anime-page backdrop | — |

Colour is never the only carrier: watched = check glyph, filler = text tag, error = icon + text, opening/ending = a taller segment with tick caps (no text label: the owner found «ОП»/«ЭД» noisy, 2026-11-30).

### 1.2 Typography

Font stack: `"LG Smart UI", "Roboto", "Helvetica Neue", Arial, sans-serif` (LG Smart UI has Cyrillic on webOS; test Cyrillic
on every TV generation). Weights 400 / 600 / 700 only. **No text below 26 px; anything the user must read is ≥ 28 px.**

| Style | Size / line-height | Weight | Use |
|---|---|---|---|
| `display` | 56 / 64 | 700 | hero title, error title, anime title |
| `title` | 48 / 56 | 700 | screen titles (Каталог, Настройки), player title |
| `h2` | 40 / 48 | 600 | row titles, section headings |
| `body-lg` | 32 / 44 | 400/600 | buttons, input text, keyboard legends, OSD times |
| `body` | 28 / 40 | 400 | descriptions, tile labels, list rows, meta |
| `tag` | 26 / 32 | 700 uppercase | badges: «ФИЛЛЕР», «НОВОЕ», «JUTSU+» (never essential text) |

Tile labels clamp to 2 lines (`-webkit-line-clamp: 2`, which Chrome 53 supports); descriptions to 3 lines.

### 1.3 Spacing, radii, sizes

| Token | px |  | Token | px |
|---|---|---|---|---|
| `s1` | 4 | | `r-sm` | 8 (keys, badges) |
| `s2` | 8 | | `r-md` | 12 (tiles, cards, inputs) |
| `s3` | 12 | | `r-lg` | 24 (popups, toast) |
| `s4` | 16 | | `r-pill` | 999 (chips, buttons) |
| `s5` | 24 | | | |
| `s6` | 32 | | `margin-x` | 96 |
| `s7` | 48 | | `margin-y` | 54 |
| `s8` | 64 | | `row-pad` | 16 (room for scaled focused tile + ring) |
| `s9` | 96 | | `hit-min` | 80 (min height of any interactive control) |

Media sizes:

| Item | Size | Notes |
|---|---|---|
| Poster tile | **200 × 300** (2:3), label below 28/40 ×2 lines = 80 | 8 per row/grid line: 8 × 216 = 1728 = content width |
| Poster, large (anime page) | 280 × 420 | |
| Episode thumb | **320 × 180** (16:9), label below 28/40 ×2 = 80 | 5 per line: 5 × 344 = 1720 ≤ 1728 |
| Continue card | 400 × 225 (16:9) + progress bar 6 | home «Продолжить» row |
| Hero art | 1100 × 360 (backdrop) | upscaled poster, dimmed |
| Icon button | 96 × 96 (glyph 48) | OSD, keyboard control keys |
| Keyboard key | 72 × 80 (pitch 80 × 88) | one column = 80 px |
| Chip | height 80, padding 0 32, text `body-lg` | |

### 1.4 Focus ring (the same everywhere)

Unmistakable from 3 m: **scale + double ring + (for small items) inverted fill.**

- Ring = pseudo-element `::after`, `position:absolute; inset` via top/right/bottom/left `-8px`, `border-radius: element + 8`,
  `box-shadow: 0 0 0 4px #FFF, 0 0 0 8px #FF6B3D` (no blur, static; only its `opacity` animates 0 → 1).
  White inner ring separates from busy posters; accent outer ring separates from the black page (7.4:1).
- Scale on focus: tile 1.08, episode thumb 1.06, button/chip 1.04, key 1.12. `transform-origin: center`.
  The focused element gets `z-index: 2` so it overlaps neighbours.
- Inverted fill for buttons, chips, keys, list rows: bg `#FFFFFF`, text/glyph `#0A0A0A` (21:1). Primary button keeps accent fill and gets the ring.
- Ring + scale overflow budget is 20 px: containers that clip (`overflow:hidden` for rows) carry `row-pad` 16 + the 8 px ring.
- Pointer hover uses the same state (hover = focus), no separate hover style.
- Disabled: `text-3` text, no focus scale; still focusable if it explains why (Jutsu+ quality item).

### 1.5 Motion

| Token | Value | Use |
|---|---|---|
| `--t-fast` | 120 ms | ring opacity, inverted fill |
| `--t-base` | 200 ms | focus scale |
| `--t-slow` | 320 ms | row/page scroll (`translate3d`), screen change (opacity 0→1) |
| `--t-osd` | 250 ms in / 400 ms out | OSD, toast, cards |
| `--ease-out` | `cubic-bezier(.2,.8,.2,1)` | everything entering |
| `--ease-std` | `cubic-bezier(.4,0,.2,1)` | scroll |

Rows and pages scroll by `transform: translate3d(...)` on a will-change layer, never `scrollLeft/Top` animation or `left/top`.
Reduce-motion (setting «Меньше анимации», since `prefers-reduced-motion` is unavailable): all durations 0, scale 1.0
(ring only), no skeleton pulse, no countdown animation (text only).

## 2. Focus and navigation model

### 2.1 Structure

Every screen is a set of **zones** (top bar, hero, tab strip, row, grid, keyboard, OSD, popup). A zone has an ordered list of
focusables and a zone-level memory (`lastIndex`). Exactly one element holds focus at any time; a popup traps focus until closed.

### 2.2 Arrow keys

- **Within a row** (Left/Right): previous/next item; at an end, focus stays (no wrap, no beep-less bounce: a 100 ms 6 px `translateX` nudge on the row title is the only feedback).
- **Within a grid**: spatial; Left at column 0 stays; Down on the last row loads more (catalogue) or stays.
- **Between rows/zones** (Up/Down): pick the item of the target zone whose centre is **nearest by x** to the *anchor x*.
  The anchor x is the centre of the tile where the vertical movement started and is **kept across consecutive vertical
  moves**, so Up then Down returns to the same tile; any Left/Right resets it.
- **Row memory:** each row/grid/tab strip remembers its last focused item. It is restored when focus **enters the zone from a
  non-peer** (top bar → rows, hero → rows, Back from the anime page or player, returning to Home from another screen,
  chips → grid). Between peers (row ↔ row) the anchor-x rule applies instead.
- Focus **never gets lost**: when the focused item is removed (list refresh, filter change) focus moves to the same index, else the
  previous one, else the zone's first item, else the screen's initial element. Async refresh never steals focus from the user's current element.
- Off-screen items are scrolled into view by the zone before focus is drawn: rows keep the focused tile ≥ 1 tile from the left edge once the row has scrolled
  (focused tile sits at x = 96 + 216 for the 2nd position), pages scroll so the focused row/line is fully visible with 54 px margin.

### 2.3 Keys

| Key (keyCode) | Global | Notes |
|---|---|---|
| OK (13) | activate | in player with OSD hidden: toggles pause |
| Back (461) | per-screen table below | `Backspace` (8) in dev browser; never exits the app except from Home (system prompt-free: second Back within 2 s, toast «Нажмите «Назад» ещё раз для выхода» / `home.exit_hint`) |
| Red (403) | Search | on keyboard screens: clear field |
| Green (404) | Catalogue | on keyboard screens: submit («Найти» / «Войти») |
| Yellow (405) | Refresh current screen | on keyboard screens: backspace |
| Blue (406) | Settings | on keyboard screens: switch RU/EN; Home with the hero or a «Продолжить» / «На очереди» tile focused: «Просмотрено» |
| Play (415) / Pause (19) / Stop (413) | player only | Play = resume, Pause = pause, Stop = leave player |
| FF (417) / RW (412) | player only | ±30 s (hold repeats) |
| CH+ (427) / CH− (428) | player: next / previous episode; anime page: next / previous season | |
| Mic (voice key) | opens Search with listening started (if the platform delivers the event to the app) | otherwise handled by the system |

While a dialog of the app-level layer is open (marking, Settings) the colour keys do nothing.
Colour keys get a **hint bar** (bottom of the screen, `body`, `text-3`, 5.2:1) that fades in on screen entry and out after 6 s. It lives in the bottom 104 px band on a black strip (legend baseline at y 1026, inside the overscan); screen content ends above that band and never scrolls under it.
While an on-screen keyboard has focus the legend shows the keyboard's colour keys instead (red «Очистить» · green «Найти»/«Далее»/«Войти» · yellow «Стереть» · blue «RU/EN») and the fade restarts; the sign-in screen shows the legend only in that case.
On Home the blue entry reads «Просмотрено» while the hero or a «Продолжить» / «На очереди» tile has the focus (the fade restarts when it changes).
Not shown on the player.

### 2.4 Initial focus and Back per screen

| Screen | Initial focus | Back |
|---|---|---|
| Sign-in | Login field | Home-less: on the first launch Back = exit app; with the keyboard focused, Back returns to the field |
| Home | Hero button «Продолжить» (no hero → first tile of the first row) | exit hint → exit |
| Search | Input bar (empty) → Down goes to key «Й»; with a query restored: first result | Keyboard/results → input; input → previous screen |
| Catalogue | First chip («Жанр»); after return from an anime: the previously focused tile | previous screen, scroll+focus restored |
| Anime page | Primary button («Продолжить · серия N» / «Смотреть с 1 серии») | previous screen with its focus restored |
| Player | Play/Pause (OSD hidden; focus is only drawn when the OSD is shown) | popup → OSD popup closes; otherwise stop, save progress, back to the anime page with the watched episode focused |
| Settings | First row | previous screen |
| Error state | Primary action | as the screen it replaced |

### 2.5 Pointer (Magic Remote)

- **Hover = focus**: `mousemove` with a real delta (ignore `mouseover` produced by content moving under a still cursor) focuses the element under the pointer.
- The cursor is drawn by the system; the app listens to the webOS `cursorStateChange` event: `body.pointer` when visible, removed when hidden
  (the system hides it after ~5 s of inactivity). When hidden and the user presses an arrow, spatial mode continues from the last hovered element.
- Leaving all elements does **not** blur: the last element stays focused (focus never lost).
- **Wheel**: over a row, one notch scrolls 216 px horizontally (`deltaY` mapped to X); over a grid/page, one notch = 1/3 screen vertically. Wheel never changes focus by itself;
  the element under the pointer takes focus on the next `mousemove`.
- Pointer-mode affordances (visible only in `body.pointer`): `‹ ›` chevron buttons (64×64) at row ends, an on-screen «‹ Назад» button (top-left) on all
  non-home screens, a clickable seek bar, clickable OSD. All hit areas ≥ 80 px.
- Click = OK. Click on the video area toggles the OSD, double-click does nothing.

## 3. Screens

Top bar (all main screens): y 54–134 (80 px), items `body-lg` chips: «Главная» «Поиск» «Каталог» «Настройки» left-aligned at x 96, account login (text-2) right-aligned.
Selected tab = underline 4 px accent under the label (`transform: scaleX`), not a fill. It hides on the player, sign-in and keyboard screens.

### 3.1 Sign-in

Left column text + fields, right column: the **QR card** first («Войти с телефона», below), the own on-screen keyboard once the user starts typing on the TV. No bright panel: black page, faint mark top-left.

```
x:96                       800 864                                          1824
┌─ safe area ──────────────────────────────────────────────────────────────────┐ y54
│ [mark 96×96]                                                                  │
│ Вход в jut.su  (display 56)            ┌─ keyboard panel 960×~500, surface-1 ─┐ y200
│ Войдите своим аккаунтом jut.su…        │ 1 2 3 4 5 6 7 8 9 0   [  ⌫  ]        │
│ (body, 3 lines, 704 wide)              │ Й Ц У К Е Н Г Ш Щ З Х Ъ              │
│                                        │ Ф Ы В А П Р О Л Д Ж Э Ё              │
│ Логин            ┌───────────────┐ 88  │ Я Ч С М И Т Ь Б Ю  .  -  @           │
│ [viewer________________]            88  │ [RU/EN][⇧][     пробел     ][🎤][Войти]│
│ Пароль           (704 × 88)            └───────────────────────────────────────┘
│ [••••••••____________ 👁]          88                                         │
│ [        Войти         ]           88   (primary, 704 × 88)                   │
│ Системная клавиатура  (text button)                                           │
└───────────────────────────────────────────────────────────────────────────────┘ y1026
```

- Fields: 704×88, `surface-2`, 2 px `line-strong` border, `body-lg` text, caret = 4×44 accent bar (blink via `opacity`, 1 s; none in reduce-motion). Password shows bullets; the eye button (88×88) at the field's right edge toggles `signin.show_password`.
- Active field = the one focused or last focused before moving into the keyboard; typing always goes to it.
- Navigation: Down/Up through Login → Password → «Войти» → «Смотреть без входа» → «Системная клавиатура» (no «remember» stop: credentials are always stored on this TV). Right (or OK on a field) → keyboard (first letter key «Й»/«Q» when entering from the QR card's «Ввести с пульта» or from a field, else last used key). Left from the keyboard → last field.
  OK on the «Войти» key of the keyboard = submit when both fields are filled, otherwise moves to the next empty field (the key label changes to «Далее» in the login field).
- Layers: EN (`QWERTY`, the default of this screen: logins and passwords are mostly Latin; the search keyboard keeps RU as its default), RU, with ⇧ (EN only, one-shot) for upper case; `.` `-` `@` `_` and a `.com` key on the EN layer. Mic key hidden in sign-in.
- **System keyboard option** («Системная клавиатура»): fields become real `<input>`; OK on a field focuses the input and the webOS virtual keyboard (with its own mic key, Cyrillic, Magic Remote pointer typing)
  opens; Back closes it; the system keyboard's Enter moves to the next field / submits. The own-keyboard panel is hidden and the left column centres (x 608–1312). Link text becomes «Экранная клавиатура» to switch back. Stored in settings (`settings.keyboard`).
- States: submitting → button «Входим…» + disabled, fields dimmed 60 %; errors appear under «Войти» (`err` icon + text): `signin.bad_credentials`, `signin.network`, `signin.empty_field`, `err.wait.title` (Cloudflare). Focus stays on «Войти».

#### QR card («Войти с телефона»)

Typing a password with a remote is painful, so the right panel shows this card by default (PRODUCT §3.1a). `surface-1`, `r-lg`, same box as the keyboard panel (x 864–1824, from y 150).

```
┌─ card 960 wide ──────────────────────────────────────────────────┐
│ Войти с телефона  (title, 40 semi-bold)                           │
│ ┌─ QR 360×360, black modules on a white card, 4-module quiet ─┐   │
│ │                                                             │ 1. Отсканируйте QR-код телефоном        │
│ │                                                             │    (телефон в той же Wi‑Fi сети)        │
│ │                                                             │ 2. Введите логин и пароль jut.su        │
│ └─────────────────────────────────────────────────────────────┘ 3. Телевизор войдёт сам                 │
│ 192.168.1.50:47800/p/K7QX4M2R   (the URL as text, `text-2`)      │
│ Ввести с пульта   (text button)                                   │
└───────────────────────────────────────────────────────────────────┘
```

- The QR is black on white (normal polarity): every phone scanner reads it, inverted codes are not universal. 360 px is readable from a sofa.
- The white card dims to ~40 % after 2 minutes without any input; any key (or pointer move) restores it.
- The card is replaced by the keyboard (and the focus moves into it) when the user presses OK on a field, Right into the keyboard side, or «Ввести с пульта». Merely landing on the login field (the initial focus) does not swap it.
  Under the keyboard a text button «Войти через телефон» brings the card back (Down from the keyboard's bottom row; Left goes to the active field).
- With the system keyboard option (`settings.keyboard = system`) there is no QR card.
- While the card shows the screen polls the service every 2 s; a new code (new QR) appears 40 s before the old one expires (5 min).
- The phone sent the credentials → the QR is replaced by a spinner and «Входим…», the URL line reads «Данные получены с телефона». Success → Home (same as a normal sign-in, credentials stored the same way: «remember» is not a setting, it is always on and there is no checkbox for it). Failure → the usual error under «Войти» (`signin.bad_credentials` / `signin.network`), the QR returns with a fresh code and the phone page shows the failure.
- If the service cannot pair (no LAN address, server error) the card is never shown: the keyboard appears at once, silently.
- Settings → Аккаунт → «Сменить аккаунт» (in the sign-out popup, next to «Выйти») opens this screen on top of Settings; Back returns.

##### The phone page (served by the TV, `http://<TV address>:47800/p/<code>`)

One self-contained mobile page (inline CSS and JS, UTF-8, no external resources), black, 56 px inputs, 28 px title, accent button. Title «Вход на телевизоре», text «Введите логин и пароль jut.su. Они передаются только вашему телевизору по домашней сети.»; fields «Логин» (`autocomplete="username"`) and «Пароль» (`autocomplete="current-password"`, «Показать»/«Скрыть» toggle); button «Войти на телевизоре». After the POST the same page polls `/p/<code>/status` every 1.5 s:

| state                  | shows                                                                                                                                                             |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| received               | spinner + «Телевизор входит…»                                                                                                                                     |
| ok                     | ✓ «Готово! Можно смотреть на телевизоре»                                                                                                                          |
| failed                 | the form again, red «Неверный логин или пароль — попробуйте ещё раз» (or «Не удалось подключиться к jut.su — попробуйте ещё раз»); the form posts to a fresh code |
| expired / unknown code | «Код устарел, откройте QR на телевизоре заново» (page title «Код устарел»)                                                                                        |

Empty fields → 400 and the form with «Введите логин и пароль».

### 3.2 Home

```
x:96                                                                          1920
 y54  [Главная̲] [Поиск] [Каталог] [Настройки]                       viewer  ┐ top bar 80
 y150 ┌ hero 1100×360 backdrop (dimmed poster, scrim-left) ──────────────────┐
      │ Наруто: Ураганные хроники (display 56)                               │
      │ Сезон 2 · Серия 7 · Осталось 14 мин   (body-lg, text-2)              │
      │ ▓▓▓▓▓▓▓▓░░░░░ 62 %  (bar 480×8)                                      │
      │ [ ▶ Продолжить ]  [ Об аниме ]    (buttons 88 high)                  │
 y510 └──────────────────────────────────────────────────────────────────────┘
 y510 Продолжить  (h2 40)            ← 16:9 cards 400×225, only if >1 item
 y…   На очереди  (h2)               ← poster tiles 200×300 + label + «Серия 12» + bar
 y866 [▢][▢][▢][▢][▢][▢][▢][▢→                                                 label rows
 y966 Новые серии (h2)  peek of the next row
```

- Hero = the first «Продолжить» item. Its art: the poster upscaled to 1100 px width, `opacity .35`, `scrim-left` on top (an upscaled low-res image is intentionally soft; no CSS blur). Hero text sits on the dark side; art is on the right 55 %.
- Rows: «Продолжить» (the rest of the continue list, 16:9 cards; hidden when empty), «На очереди» (posters, progress bar 6 px at the tile bottom, label «Серия N»), «Новые серии» (posters with a `НОВОЕ` tag top-left and «Серия N»).
- Vertical scroll: moving to a row translates the page so the row's title is at y 150 (hero scrolls away); moving back to the hero restores. Row horizontal scroll as in §2.2.
- Empty rows show a single non-focusable line (`home.empty_*`, text-2, 28) plus skeletons while loading.
- Tile OK → anime page; hero «Продолжить» OK → player directly (resume point); «Об аниме» → anime page.
- Blue on the hero or a «Продолжить» / «На очереди» tile: dialog titled with the anime, text = the episode label, actions stacked: `mark.this_episode` (focused), `mark.whole`, `common.cancel`. Then the progress dialog of §3.5; Home shows the new queue when it closes.

### 3.3 Search

```
x:96                     1056   1104                                          1824
 y150 [🎤]  ┌ input 880×88: «Название аниме»  (placeholder text-3) ─┐   Найдено: 12  (body, text-2)
 y260 ┌ keyboard 960 wide (same grid as sign-in, no ⇧ , key «Найти») ┐ ┌ results grid, 3 × 224 = 672 ┐
      │ 1 2 3 4 5 6 7 8 9 0   [⌫]                                    │ │ [200×300][200×300][200×300] │
      │ Й Ц У К Е Н Г Ш Щ З Х Ъ                                     │ │ label    label    label     │
      │ Ф Ы В А П Р О Л Д Ж Э Ё                                     │ │ [..]     [..]     [..]      │
      │ Я Ч С М И Т Ь Б Ю  .  -  _                                  │ │  (vertical scroll, 2 rows)  │
      │ [RU/EN][       пробел       ][🎤][Найти]                     │ └─────────────────────────────┘
      └──────────────────────────────────────────────────────────────┘
```

- Input bar 880×88 left of the grid area; left of it the **mic button** 88×88 (also reachable as the key 🎤). Typing triggers a debounced query (700 ms after the last key, ≥ 2 chars; «Найти» = immediately; at most one site request per second).
- Mic states (96 px circle at the input's left, glyph 48):
  - **idle**: `surface-3` fill, mic outline `text`, tooltip/label `search.mic_idle` on focus.
  - **listening**: accent fill, `accent-ink` mic, three level bars animated with `transform: scaleY` only (or a static «●» in reduce-motion); input shows `search.mic_listening` as placeholder; timeout 8 s of silence.
  - **processing**: accent ring, label `search.mic_processing`.
  - **error / unavailable**: `err` outline + «!» glyph, text `search.mic_error` / `search.mic_unavailable` under the input for 4 s, then idle. If the platform has no recogniser the mic button is **hidden**, not disabled, and the system keyboard (which has its own mic) is the voice route.
  - Voice result replaces the input text and searches immediately; focus moves to the first result.
- Focus: input → Down → keyboard («Й»); Right from the keyboard's right edge → results (first tile); Left from results → keyboard (last key); Up from keyboard row 0 → input; Left from input → mic.
  Results grid is 3 columns wide here; Down scrolls vertically; Up from the first row returns to the input.
- States: before typing → `search.hint_type` in the results area; searching → 6 skeleton tiles; empty → empty state `search.nothing` (§4); error → network error with «Повторить».

### 3.4 Catalogue

```
x:96                                                                         1824
 y150 [ Жанр: Все ▾ ] [ Год: Все ▾ ] [ Сортировка: Популярные ▾ ] [ Сбросить ]   chips, 80 high
 y250 [200×300]×8  → 8 per line, pitch 216
      label
 y638 [200×300]×8  (second line)
      label
 y1026 (grid scrolls by 388 px = one line; infinite load, 30 per page, «Загружаем ещё…»)
```

- Chips open a **popup list** (`r-lg`, `surface-2`, 640 wide, max 8 rows of 80, scroll) anchored under the chip; OK selects, Back closes with no change. Genre popup is multi-select (check glyph + «Готово»); year and sort single-select.
  Changing a filter reloads from page 1, focus returns to the chip, skeletons in the grid. «Сбросить» appears only when a filter is set.
- Grid: Down from chips → grid (row memory), Up from grid line 1 → chips. Last focused tile is restored on Back from the anime page; `Green` while on this screen jumps to the first chip.
- Loading next page starts when focus reaches the last full line (a 2-line look-ahead); the grid never moves under the user.

### 3.5 Anime page

```
x:96   376 424                                                              1824
 y54 [‹ Назад only in pointer mode]
 y110 ┌ poster 280×420 ┐ Хоримия  (display 56, 2 lines max)                        backdrop: poster at 1100 px,
      │                │ 2013 · 16+ · Комедия, Романтика · 4 сезона  (body, text-2)   opacity .35 + scrim-left
      │                │ Описание в три строки, обрезается… (body, 3 lines, 1400 wide)
      │                │ [ ▶ Продолжить · серия 7 ] [ Описание ] [ ✓ Отметить просмотренным ]  (88 high)
 y540 └────────────────┘
 y580 [ Сезон 1 ] [ Сезон 2 ] [ Фильм ] [ OVA ]   (tab chips 80 high; selected = accent underline + `text`)
 y680 [320×180][320×180][320×180][320×180][320×180]     pitch 344
      Серия 1    Серия 2 …  (label 2 lines)
 y936 [..] second line starts (page scrolls up 540 px once focus is in the grid: header collapses, 3 lines visible)
```

- Episode tile (320×180): thumb or, when the site gives none, `surface-2` with the episode number at 96 px `text-3`. Overlays: number badge top-left only if the thumb has no text; `ФИЛЛЕР` tag (warn bg, ink text, `tag`) top-left; `JUTSU+` tag + lock glyph top-right when gated; **watched**: 40×40 `ok` circle with a black check glyph bottom-right (label turns `text-2`; the thumb is **not** dimmed, to keep contrast); **partial**: 6 px accent progress bar along the thumb bottom on a `rgba(255,255,255,.3)` track.
  Current (next-to-watch) episode gets a 4 px accent underline under the label and receives the initial grid focus.
- Seasons: Left/Right in the strip; Down → grid (row memory per season); changing the season (focus move) is immediate, no confirm. CH+/CH− switches season from anywhere on the page.
- Primary button logic: partial/next episode → `anime.continue`; nothing watched → `anime.play_first`; all watched → `anime.restart`.
- Long OK / a second action are not used (no hidden gestures); every action is a visible control.
- Season strip only for two or more groups; a group the site gave no heading is labelled `anime.episodes` / `anime.films`.
- `mark.title` button (signed in, the page has episodes) → dialog (`mark.title`, `mark.menu.text`), actions stacked full width: `mark.all` (`mark.all_films` when the page lists films; focused), `mark.pick`, `common.cancel`.
  - **Pick mode**: the focus goes to the grid, a fixed pill at the top (`accent` fill, `accent-ink` 32/700, y 54) shows `mark.pick.hint`, the button reads `mark.pick.cancel`. OK on an episode → dialog titled «N сезон · M серия» with `mark.upto` (focused), `mark.only`, `common.cancel` (the first episode of the page: just `mark.this`; an episode already watched: no `mark.only`). Back or the button leaves the mode; a marking ends it.
  - **Progress**: modal `mark.progress.title` with `mark.progress.text` («6 из 25») and `mark.stop` (focused; Back does the same). It stops after the running request (the text reads `mark.stopping` meanwhile). Then a toast: `mark.done` («Отмечено: 12 серий»), `mark.partial` after a stop, `mark.nothing` when everything was marked already, `mark.moved` when Home's tile had moved on meanwhile; a failure opens `mark.failed` with the error text (+ `mark.partial`) and `common.close`.
  - A dialog with three actions stacks them one under another (`Dialog` `stack`): Up/Down move, no horizontal overflow.
- Franchise hubs (section pages merged by the data layer) show their parts as season tabs in the site's order.
- Loading: poster + title skeletons, the grid shows 10 skeleton thumbs.

### 3.6 Player

Full-screen video on `#000`. Nothing but video when idle. OSD (shown on any key/pointer move, hides after **5 s**, 250 ms fade in / 400 ms out; a paused video also hides the OSD after 10 s: no static overlays on OLED).

```
 y54  [‹ Назад 96×96]  Хоримия                                        (title 48, one line)   scrim top 220 px
                       Сезон 2 · Серия 7 · «Название серии»   (body-lg, text-2)
 …video…                                                          ┌ toast 448×96 ┐ y~800
                                                                   │ Пропустить   │ (during opening only)
                                                                   │ опенинг ▶    │
 y800 scrim bottom 280 px                                          └──────────────┘
 y860  0:12:41 ▕▓▓▓▓▓▓▓▓▓│████░░░░░░░░░░░░░░░░░░░│░░░░░░░░░░▏ 0:23:40   bar 1728×8 (12 focused), thumb knob 28
 y920  [⏪10] [ ▶/⏸ ] [10⏩]   [⏮] [⏭ Следующая серия]            [ 1080p ]   (icon 96, quality chip 80)
```

- Progress bar: track `rgba(255,255,255,.35)`, played `accent`. **Opening / ending segments**: drawn 12 px high (4 px taller than the bar) with 4 px white end-caps (no labels); segment fill = `rgba(255,255,255,.6)` on the unplayed part. Not a colour-only mark (shape: taller + end caps). Focusing the bar shows a tooltip with the time and, over a segment, «Опенинг» / «Эндинг».
- Control row order (left → right): −10 s, play/pause, +10 s, previous episode (if any), next episode (with label), spacer, quality chip. Focus starts on play/pause; Up → bar; Down from the bar → buttons (last used); Left/Right on the bar seeks ±10 s with a preview time bubble, committed 600 ms after the last press or on OK.
- Keys with the OSD **hidden**: OK = pause/play (and shows OSD), Left/Right = −10/+10 s (hold: 10 → 30 → 60 s steps), Up/Down = show OSD, CH± = prev/next episode, FF/RW ±30 s. If the skip toast is on screen, **OK = skip**.
- **Skip opening toast** («Пропустить опенинг»): appears when playback enters `video_intro_start…intro_end`, bottom-right (x 1376–1824, y 800), `r-lg`, accent fill, `accent-ink` text 32/600 + ▶ glyph, auto-focused but non-modal. It stays for 8 s (or until the opening ends), then fades. Skipping seeks to `intro_end`, shows «Опенинг пропущен» 2 s.
  With «Пропускать опенинги» on: seek immediately, only the 2 s notice. The toast moves to y 720 when the OSD is open (above the bar). The ending works the same with `Пропустить эндинг` from `outro_start`; skipping the ending triggers the end-of-episode flow immediately.
- **End-of-episode card** («Следующая серия через 10 с»): when the video ends (or the ending is skipped). Bottom-right card 720×240, `surface-2`, `r-lg`: next episode thumb 240×135 left, «Следующая серия» / «Серия 8» / countdown text right, 6 px accent bar under it drains with `transform: scaleX` over 10 s. Buttons: [Смотреть сейчас] (focused) [Отмена]. Cancel (or Back) → the anime page with episode 8 focused. Last episode: card `player.last` + [К странице аниме]. Autoplay off: no countdown, same buttons. The end mark is sent to the site when the card appears.
- **Quality** popup: anchored above the chip, 360 wide, items 80 high: «1080p» «720p» «480p» «360p» (+ check on the current; unavailable = `text-3` + `JUTSU+` tag). Switching keeps the position and shows `player.loading`.
- Buffering: 64 px spinner (a rotating arc: `transform: rotate`) centred, `text` at 60 % opacity, only after 400 ms of stall; text `player.buffering` is not shown (the spinner is enough).
- Resume: playback starts at `episode_logged_start` minus 3 s, toast «Продолжаем с 14:08» 3 s.
- Errors inside the player replace the video with the error layout (§4) over `#000`.

### 3.7 Settings

Single centred column, 1200 wide (x 360–1560), rows 104 high, `surface-2` at 0 for idle (transparent), a 2 px `line` divider between rows. Row = label `body-lg` left, value right with `‹ value ›` arrows when focused.

```
 Настройки (title)                                           y54
 Аккаунт            anime_fan              [ Выйти ]          y150  row 1
 Клавиатура         ‹ Своя ›                                 row 2   (Своя / Системная)
 Качество по умолч. ‹ Лучшее доступное ›                     row 3
 Следующая серия автоматически              ‹ Вкл ›          row 4
 Пропускать опенинги                        ‹ Выкл ›         row 5
 Пропускать эндинги                         ‹ Выкл ›         row 6
 Меньше анимации                            ‹ Выкл ›         row 7
 О приложении       Версия 1.0.0  (OK → about popup)         row 8
```

- Left/Right (or OK) change a value immediately (no Save button); toggles read «Вкл»/«Выкл» (word + position of the knob, not colour).
- «Выйти» opens a confirm popup in the app-level dialog layer (above the top bar; title `settings.logout_title`, body `settings.logout_confirm`, [Сменить аккаунт] [Выйти] [Отмена], focus on «Отмена»); «Сменить аккаунт» opens the sign-in screen (§3.1) on top of Settings. Sign-out wipes cookies and returns to Sign-in.
- Up/Down moves rows with the scroll rule from §2.2; the page scrolls when row 8 passes y 1026.

## 4. Error, empty and loading states

Layout: centred in the content area, no card: 120 px line icon (`text-2`; `err` for errors), `display` title (max 2 lines), `body` text (`text-2`, 3 lines, 1000 wide), actions row (buttons 88 high, 32 apart). Initial focus = primary action.

| State | Icon | Title | Primary / secondary |
|---|---|---|---|
| Jutsu+ needed | lock (`warn`) | `err.plus.title` | `err.plus.action` → anime page / «Назад» |
| Login expired | key | `err.login.title` | `err.login.action` → sign-in |
| Network | cloud-off | `err.network.title` | `err.retry` / «Назад» |
| Site asks to wait (Cloudflare) | hourglass | `err.wait.title` | `err.retry` (disabled for 10 s with a text countdown) |
| Video failed | play-off | `err.video.title` | `err.retry` / quality popup / «Назад» |
| Nothing found | magnifier | `search.nothing` | «Очистить» (focus keyboard) |
| Generic | alert | `err.generic` | `err.retry` |

Inline row errors (home row failed while others loaded): a single line at the row (`err` icon + «Не удалось загрузить» + button «Повторить»), no full-screen takeover.

**Loading skeletons:** the exact tile shapes (200×300 posters + two 28 px label bars at 70 % / 45 % width, `surface-1`) — 8 in a row, 16 in grids, 5 thumbs in an episode grid. One shared pulse on the *container*: `opacity .55 ↔ 1`, 1.2 s, ease-in-out (a single animation, none in reduce-motion). Skeletons are not focusable; focus waits on the previous element (or the initial element on a fresh screen) and moves only if the user has not touched anything.
Show skeletons after 150 ms of waiting (no flash on a fast reply); full-screen spinner only for the player and sign-in submit.

## 5. Microcopy (Russian UI strings)

`{n}`, `{s}`, `{e}`, `{t}` are placeholders; plurals via `n % 10`, `n % 100` rules («1 серия, 2 серии, 5 серий»).

| Key | Russian |
|---|---|
| `nav.home` / `nav.search` / `nav.catalogue` / `nav.settings` | Главная / Поиск / Каталог / Настройки |
| `nav.back` | Назад |
| `home.exit_hint` | Нажмите «Назад» ещё раз для выхода |
| `hint.red` / `hint.green` / `hint.yellow` / `hint.blue` | Поиск / Каталог / Обновить / Настройки |
| `signin.title` | Вход в jut.su |
| `signin.subtitle` | Войдите своим аккаунтом jut.su. Логин и пароль хранятся только на этом телевизоре. |
| `signin.login` / `signin.password` | Логин / Пароль |
| `signin.submit` / `signin.busy` | Войти / Входим… |
| `signin.next` | Далее |
| `signin.show_password` / `signin.hide_password` | Показать пароль / Скрыть пароль |
| `signin.system_keyboard` / `signin.own_keyboard` | Системная клавиатура / Экранная клавиатура |
| `signin.bad_credentials` | Неверный логин или пароль |
| `signin.network` | Не удалось подключиться к jut.su |
| `signin.empty_field` | Заполните логин и пароль |
| `signin.phone.title`                                                       | Войти с телефона                                                                                    |
| `signin.phone.step1`                                                       | Отсканируйте QR-код телефоном (телефон в той же Wi‑Fi сети)                                         |
| `signin.phone.step2`                                                       | Введите логин и пароль jut.su                                                                       |
| `signin.phone.step3`                                                       | Телевизор войдёт сам                                                                                |
| `signin.phone.remote` / `signin.phone.link`                                | Ввести с пульта / Войти через телефон                                                               |
| `signin.phone.received`                                                    | Данные получены с телефона                                                                          |
| `signin.phone.bad`                                                         | Неверный логин или пароль — попробуйте ещё раз                                                      |
| `signin.phone.net`                                                         | Не удалось подключиться к jut.su — попробуйте ещё раз                                               |
| `settings.switch_account`                                                  | Сменить аккаунт                                                                                     |
| `home.continue` | Продолжить |
| `home.queue` | На очереди |
| `home.new` | Новые серии |
| `home.details` | Об аниме |
| `home.badge_new` | НОВОЕ |
| `home.left` | Осталось {n} мин |
| `home.empty_continue` | Здесь появится то, что вы начали смотреть |
| `home.empty_queue` | В списке «На очереди» пока пусто |
| `home.empty_new` | Новых серий пока нет |
| `row.failed` | Не удалось загрузить |
| `search.title` | Поиск |
| `search.placeholder` | Название аниме |
| `search.hint_type` | Введите название или нажмите на микрофон |
| `search.results` | Найдено: {n} |
| `search.nothing` | Ничего не найдено |
| `search.nothing_hint` | Проверьте написание или попробуйте другое название |
| `search.mic_idle` | Голосовой поиск |
| `search.mic_listening` | Говорите… |
| `search.mic_processing` | Распознаём… |
| `search.mic_error` | Не расслышали. Нажмите и повторите |
| `search.mic_unavailable` | Голосовой ввод недоступен |
| `kbd.space` / `kbd.lang` | пробел / RU/EN |
| `kbd.backspace` / `kbd.clear` | Стереть / Очистить |
| `kbd.go` / `kbd.done` | Найти / Готово |
| `catalogue.title` | Каталог |
| `filter.genre` / `filter.year` / `filter.order` | Жанр / Год / Сортировка |
| `filter.all_genres` / `filter.all_years` | Все жанры / Все годы |
| `filter.reset` | Сбросить |
| `order.popular` / `order.new` / `order.rating` / `order.alpha` | Популярные / Новые / По рейтингу / По алфавиту (final list = jut.su `order-by-*` values) |
| `catalogue.loading_more` / `catalogue.end` | Загружаем ещё… / Это всё |
| `anime.play_first` | Смотреть с 1 серии |
| `anime.continue` | Продолжить · серия {e} |
| `anime.restart` | Смотреть сначала |
| `anime.description` / `anime.more` | Описание / Ещё |
| `anime.season` | Сезон {n} |
| `anime.episode` | Серия {e} |
| `anime.episodes_count` | {n} серий |
| `anime.filler` | ФИЛЛЕР |
| `anime.watched` | Просмотрено |
| `anime.episodes` / `anime.films` | Серии / Фильмы |
| `mark.title` | Отметить просмотренным |
| `mark.menu.text` | Отмеченные серии уйдут из «Продолжить» и «На очереди». Новые серии появятся там, когда выйдут. |
| `mark.all` / `mark.all_films` / `mark.pick` | Все серии / Все серии и фильмы / Выбрать серию |
| `mark.pick.hint` / `mark.pick.cancel` | Выберите серию и нажмите OK. «Назад»: отмена / Отмена |
| `mark.pick.text` | Отметить просмотренной только её или вместе со всеми сериями до неё? |
| `mark.upto` / `mark.only` / `mark.this` | Её и все до неё / Только её / Отметить |
| `mark.this_episode` / `mark.whole` / `mark.hint` | Эту серию / Весь сериал / Просмотрено |
| `mark.progress.title` / `mark.progress.text` / `mark.stop` / `mark.stopping` | Отмечаю на jut.su / {done} из {total} / Остановить / Останавливаю… |
| `mark.done` / `mark.partial` / `mark.nothing` / `mark.failed` | Отмечено: {n} {w} / Отмечено {done} из {total} / Здесь уже всё отмечено / Не получилось отметить |
| `mark.moved` / `mark.busy` | На сайте эта серия уже не на очереди / Предыдущая отметка ещё не закончилась |
| `anime.plus` | JUTSU+ |
| `anime.age` / `anime.year` | {n}+ / {y} г. |
| `player.play` / `player.pause` | Воспроизвести / Пауза |
| `player.back10` / `player.fwd10` | Назад на 10 секунд / Вперёд на 10 секунд |
| `player.skip_opening` / `player.skip_ending` | Пропустить опенинг / Пропустить эндинг |
| `player.opening_skipped` / `player.ending_skipped` | Опенинг пропущен / Эндинг пропущен |
| `player.next` / `player.prev` | Следующая серия / Предыдущая серия |
| `player.next_in` | Следующая серия через {n} с |
| `player.watch_now` / `player.cancel` | Смотреть сейчас / Отмена |
| `player.last` | Это была последняя серия |
| `player.to_anime` | К странице аниме |
| `player.quality` | Качество |
| `player.loading` | Загрузка видео… |
| `player.resumed` | Продолжаем с {t} |
| `err.plus.title` | Нужен Jutsu+ |
| `err.plus.text` | Эта серия доступна только подписчикам Jutsu+. Оформить подписку можно на сайте jut.su. |
| `err.plus.action` | Выбрать другую серию |
| `err.login.title` / `err.login.text` / `err.login.action` | Нужно войти снова / Сессия jut.su истекла. / Войти |
| `err.network.title` | Нет связи с jut.su |
| `err.network.text` | Проверьте интернет на телевизоре и повторите попытку. |
| `err.wait.title` / `err.wait.text` | jut.su просит подождать / Сайт временно ограничил доступ. Попробуйте через минуту. |
| `err.video.title` / `err.video.text` | Не удалось запустить видео / Попробуйте другое качество или повторите позже. |
| `err.generic` | Что-то пошло не так |
| `err.retry` | Повторить |
| `settings.title` | Настройки |
| `settings.account` / `settings.signed_in_as` | Аккаунт / Вы вошли как {login} |
| `settings.logout` | Выйти |
| `settings.logout_title` | Выйти из аккаунта? |
| `settings.logout_confirm` | Данные входа будут удалены с этого телевизора. |
| `settings.keyboard` / `settings.keyboard.own` / `settings.keyboard.system` | Клавиатура / Своя / Системная |
| `settings.quality` / `settings.quality.best` | Качество по умолчанию / Лучшее доступное |
| `settings.autoplay` | Следующая серия автоматически |
| `settings.skip_opening` / `settings.skip_ending` | Пропускать опенинги / Пропускать эндинги |
| `settings.reduce_motion` | Меньше анимации |
| `settings.about` / `settings.version` | О приложении / Версия {v} |
| `settings.credit` | github.com/kleinpimmel (dim 24 px, `text-3` at 60 %, right end of the «Настройки» title line; not focusable) |
| `settings.about_text` | Неофициальное приложение с открытым кодом. Не связано с jut.su. github.com/kleinpimmel/jutsu-webos |
| `common.on` / `common.off` | Вкл / Выкл |
| `common.ok` / `common.close` | ОК / Закрыть |
| `common.yes` / `common.no` | Да / Нет |
| `common.loading` | Загрузка… |

## 6. Accessibility checklist (TV)

- [ ] Contrast (WCAG 2.1 AA, 4.5:1 text, 3:1 UI): `text` 18.8, `text-2` 10.2, `text-3` 6.2 on black (5.2 on `surface-2`, 4.7 on `surface-3`); `accent-ink` on accent 7.4; ink on white 21; accent on black 7.4; `ok` 12, `warn` 13, `err` 6.9; `line-strong` borders 4.0 on black.
- [ ] Text on images (hero, OSD, tile labels) always sits on a scrim or below the tile, never directly on a poster; minimum scrim opacity under text 0.6.
- [ ] Sizes: body ≥ 28 px, titles 40–56 px, nothing below 26 px; hit areas ≥ 80 px.
- [ ] Focus visible on every interactive element from 3 m: 1.04–1.12 scale, 4 px white + 4 px accent ring, inverted fill on small controls; verified at 1280×720 too.
- [ ] No information by colour alone: watched (check glyph), filler (text tag), Jutsu+ (lock + tag), toggles (words «Вкл/Выкл»), errors (icon + text), opening/ending (taller segment + end caps), mic state (glyph + text).
- [ ] Focus is never lost: remove/refresh/popup-close paths tested; Back always has a defined target; no keyboard trap (the on-screen keyboard has Back = to the field).
- [ ] Reduced motion: setting «Меньше анимации» turns off scale, pulses, countdown bar animation, row/page scroll animation; essential state changes remain (text).
- [ ] Flashing: nothing flashes more than 3 times/s; the only loop is the skeleton pulse (0.8 Hz) and the spinner.
- [ ] Timing: toast 8 s, OSD 5 s, error text stays until dismissed; the countdown can be cancelled and is off with autoplay disabled.
- [ ] Language: `lang="ru"`; numbers/time `H:MM:SS`; plural forms correct; tile labels not truncated mid-word by more than 2 lines (full title in the anime page).
- [ ] OLED care: dim/hide OSD, hints and toast; no static element on the player over 8 s; pure black background; no big bright blocks.
- [ ] Voice: the mic button never traps the user; errors say what to do next.
- [ ] Pointer: all controls reachable and operable by the Magic Remote pointer and wheel; every control also reachable by arrows.

## 7. App icon and splash brief

**Idea:** an original abstract mark: an *open ring* (a seal / the arc of a swing) around a *play triangle*. No letters, no characters, nothing from jut.su.
Reads at 80×80 (ring stroke ≈ 6 px) and 130×130.

**Icon geometry** (viewBox `0 0 512 512`, assets/icon.svg; export PNG 130×130 for `largeIcon`, 80×80 for `icon`):

| Element | Spec |
|---|---|
| Tile | full-bleed square `#0B0B10` (the launcher applies its own mask; no rounded corners, no border) |
| Ring | circle centre (256,256), r 150, stroke `#FF6B3D`, width 40, round caps, dash `750 193`, rotated −20° about the centre → the gap sits at the upper right (≈ 12–2 o'clock) |
| Play triangle | points (214,184) (214,328) (342,256), fill + 20 px stroke `#F2F2F5`, `stroke-linejoin: round` (rounded corners); optically centred (centroid ≈ x 257) |
| Safe zone | all marks stay within 98…414 px (≥ 19 % padding) so any launcher mask is safe |
| Contrast | accent ring on `#0B0B10` ≈ 7:1; triangle ≈ 17:1; reads in monochrome too |

**Splash / background** (assets/splash.svg, 1920×1080, `bgImage` of the app): pure `#000`, a faint 840 px ring (`#16161D`, 6 px) behind the mark, the mark at 260 px
centred slightly above the middle (x 960, y 480), the word «jutsu» in 56/700 `text-2` letter-spaced below it (y 760) and the line «неофициальный клиент для webOS» in `text-3`.
OLED-friendly: dark, small bright area, no animation required (the app fades it out over 320 ms when the home data is ready).

`appinfo.json` fields: `"icon": "assets/icon-80.png"`, `"largeIcon": "assets/icon-130.png"`, `"bgImage": "assets/splash.png"`, `"bgColor": "#000000"`.
Generate the PNGs from the SVGs in the build step (`rsvg-convert -w 80 …`); keep the SVGs as the source of truth.
