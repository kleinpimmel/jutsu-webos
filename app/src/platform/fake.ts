// `?fake=1` in a desktop dev build: canned replies for screenshots and UI work without the dev server.
import type {
  AnimeCard,
  CatalogFilters,
  ErrorCode,
  Session,
  AnimeDetails,
  CatalogPage,
  Home,
  QueueItem,
} from "../../../shared/types";

type Raw = { ok: boolean; data?: unknown; code?: ErrorCode; message?: string; session?: Session };

const TITLES = [
  "Ван Пис",
  "Хоримия",
  "Наруто: Ураганные хроники",
  "Магическая битва",
  "Атака титанов",
  "Тетрадь смерти",
  "Блич",
  "Клинок, рассекающий демонов",
  "Токийский гуль",
  "Берсерк",
  "Волчица и пряности",
  "Ходячий замок",
];

function poster(title: string, i: number): string {
  const hue = (i * 47) % 360;
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
    `<stop offset="0" stop-color="hsl(${hue},55%,38%)"/><stop offset="1" stop-color="hsl(${(hue + 60) % 360},60%,16%)"/></linearGradient></defs>` +
    '<rect width="400" height="600" fill="url(#g)"/>' +
    `<text x="200" y="330" font-family="Arial" font-size="150" font-weight="700" fill="rgba(255,255,255,.85)" text-anchor="middle">${title.charAt(0)}</text></svg>`;
  return "data:image/svg+xml;utf8," + encodeURIComponent(svg);
}

function anime(slug: string): AnimeDetails {
  const i = parseInt(slug.replace("anime-", ""), 10) || 0;
  const title = TITLES[i % TITLES.length];
  const eps = (n: number, season: number) =>
    Array.from({ length: n }, (_x, k) => ({
      path: slug + "/season-" + season + "/episode-" + (k + 1) + ".html",
      number: k + 1,
      season,
      kind: "episode" as const,
      label: k + 1 + " серия",
      watched: k < 6,
    }));
  return {
    slug,
    title,
    poster: poster(title, i),
    description:
      "Описание вымышленного аниме для проверки вёрстки. Длинный текст, который обрезается тремя строками.",
    genres: ["Комедия", "Романтика"],
    years: "2013, 2017",
    ageRating: 16,
    ongoing: false,
    seasons: [
      { title: "1 сезон", season: 1, episodes: eps(12, 1) },
      { title: "2 сезон", season: 2, episodes: eps(12, 2) },
    ],
  };
}

/** canned AniList-like art: generated SVG posters / banners (sharp, offline) so screenshots show the art path */
function fakeArt(items: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const list = Array.isArray(items) ? (items as Array<{ slug?: string; title?: string }>) : [];
  list.forEach((it, i) => {
    const slug = String(it.slug || "");
    if (!slug) return;
    if (/nomatch|zzz/.test(slug)) {
      out[slug] = null;
      return;
    }
    let h = 0;
    for (let k = 0; k < slug.length; k++) h = (h * 31 + slug.charCodeAt(k)) % 360;
    const svg = (w: number, hh: number, big: number) =>
      "data:image/svg+xml," +
      encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" width="' +
          w +
          '" height="' +
          hh +
          '" viewBox="0 0 ' +
          w +
          " " +
          hh +
          '">' +
          '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(' +
          h +
          ',70%,55%)"/>' +
          '<stop offset="1" stop-color="hsl(' +
          ((h + 70) % 360) +
          ',65%,22%)"/></linearGradient></defs>' +
          '<rect width="100%" height="100%" fill="url(#g)"/>' +
          '<circle cx="' +
          w * 0.72 +
          '" cy="' +
          hh * 0.38 +
          '" r="' +
          hh * 0.3 +
          '" fill="rgba(255,255,255,0.18)"/>' +
          '<text x="' +
          w * 0.08 +
          '" y="' +
          hh * 0.88 +
          '" font-family="sans-serif" font-weight="700" font-size="' +
          big +
          '" fill="rgba(255,255,255,0.85)">' +
          String(it.title || slug)
            .slice(0, 14)
            .replace(/[<&>]/g, "") +
          "</text></svg>",
      );
    out[slug] = {
      source: "anilist",
      cover: svg(600, 900, 70),
      banner: i % 5 === 4 ? undefined : svg(1900, 400, 110),
      color: "hsl(" + h + ",60%,40%)",
    };
  });
  return out;
}

/** episodes marked through `markWatched` in this page load */
const fakeMarked: { [path: string]: boolean } = {};

function withFakeMarks(d: AnimeDetails): AnimeDetails {
  return {
    ...d,
    seasons: d.seasons.map((g) => ({
      ...g,
      episodes: g.episodes.map((e) =>
        fakeMarked[e.path] ? { ...e, watched: true, progressPct: undefined } : e,
      ),
    })),
  };
}

export function fakeTransport(method: string, params: Record<string, unknown>): Promise<Raw> {
  const wait = <T>(v: T) => new Promise<T>((res) => setTimeout(() => res(v), 250));
  const session = { cookies: [], login: "demo_user" };
  switch (method) {
    case "login":
      if (params.password === "wrong")
        return wait({ ok: false, code: "auth_failed", message: "bad credentials" });
      return wait({ ok: true, data: { login: String(params.login) }, session });
    case "about":
      return wait({ ok: true, data: { version: "fake", node: "v0" } });
    case "logout":
      return wait({ ok: true, data: {} });
    case "home": {
      const h = realHome(params);
      return wait({ ok: true, data: { ...h, queue: h.queue.filter((q) => !fakeMarked[q.episodePath]) } });
    }
    case "search":
      return wait({ ok: true, data: realSearch(String(params.query || "")) });
    case "filters":
      return wait({ ok: true, data: realFilters() });
    case "catalog":
      return wait({ ok: true, data: realCatalog(Number(params.page) || 1) });
    case "anime":
      return wait({
        ok: true,
        data: withFakeMarks(realAnime(String(params.slug)) || anime(String(params.slug))),
      });
    case "progress":
      return wait({ ok: true, data: { sent: true, reply: "ok" } });
    case "markEnded":
      return wait({ ok: true, data: { reply: "ok" } });
    case "markWatched": {
      // three per call so the progress dialog moves; the marks live until the page is reloaded
      const paths = (Array.isArray(params.paths) ? (params.paths as string[]) : []).slice(0, 3);
      for (const p of paths) fakeMarked[p] = true;
      return wait({ ok: true, data: { marked: paths, pointer: null } });
    }
    // WP-V
    case "episode":
      return wait(fakeEpisode(String(params.path)));
    case "artwork":
      return wait({ ok: true, data: { art: fakeArt(params.items) } });
    case "proxyUrl":
      return wait({ ok: true, data: { url: String(params.url) } });
    // WP-Q: phone sign-in
    case "pairStart":
      return wait({
        ok: true,
        data: {
          url: "http://192.168.1.50:47800/p/K7QX4M2R",
          code: "K7QX4M2R",
          expiresAt: Date.now() + 5 * 60 * 1000,
        },
      });
    case "pairPoll":
      return wait({ ok: true, data: { state: "waiting" } });
    case "pairResult":
    case "pairStop":
      return wait({ ok: true, data: {} });
    default:
      return wait({ ok: false, code: "bad_request", message: "fake: no canned reply for " + method });
  }
}

// WP-V: a fake episode for the player (`?fake=1`): a public 10 s sample MP4 with invented timecodes (opening 1–4 s, ending from 7 s).
// Paths: ".../episode-N.html"; N = 12 is the last released one, a path containing "plus" is Jutsu+-gated.
const SAMPLE_URL = "https://test-videos.co.uk/vids/bigbuckbunny/mp4/h264/720/Big_Buck_Bunny_720_10s_1MB.mp4";

function fakeEpisode(path: string): Raw {
  if (path.indexOf("plus") >= 0) return { ok: false, code: "gated", message: "fake: Jutsu+ needed" };
  const m = /^([^/]+)\/season-(\d+)\/episode-(\d+)\.html$/.exec(path);
  const slug = m ? m[1] : path.split("/")[0];
  const season = m ? parseInt(m[2], 10) : 1;
  const number = m ? parseInt(m[3], 10) : 1;
  const i = parseInt(slug.replace("anime-", ""), 10) || 0;
  const title = TITLES[i % TITLES.length];
  return {
    ok: true,
    data: {
      path,
      slug,
      animeTitle: title,
      title: "Фальшивая серия",
      label: title + " " + number + " серия",
      number,
      season,
      pviewId: "685",
      category: "1",
      durationS: 10,
      resumeS: 0,
      introStartS: 1,
      introEndS: 4,
      outroStartS: 7,
      nextPath: number < 12 ? slug + "/season-" + season + "/episode-" + (number + 1) + ".html" : undefined,
      poster: poster(title, i),
      sources: [1080, 720, 480, 360].map((q) => ({ quality: q, url: SAMPLE_URL })),
      ua: navigator.userAgent,
    },
  };
}

// ---- WP-B: realistic canned data (public titles, slugs and image URLs of jut.su; nothing personal) -------------------

/** [slug, title, thumb (anime_<thumb>.jpg), info, year] — the first catalogue page of jut.su */
const CATALOG: Array<[string, string, string, string, number]> = [
  ["shingekii-no-kyojin", "Атака титанов", "shingeki-no-kyojin", "4 сезона, 89 серий, 2 фильма", 2013],
  ["fullmeetal-alchemist", "Стальной алхимик", "fullmetal-alchemist", "2 сезона, 115 серий, 2 фильма", 2003],
  ["onepuunchman", "Ванпанчмен", "one-punch-man", "3 сезона, 36 серий", 2015],
  ["kime-no-yaiba", "Клинок, рассекающий демонов", "kimetsu-no-yaiba", "5 сезонов, 63 серии, 1 фильм", 2019],
  [
    "boku-hero-academia",
    "Моя геройская академия",
    "boku-no-hero-academia",
    "10 сезонов, 197 серий, 4 фильма",
    2016,
  ],
  ["sword-arts-online", "Мастера меча онлайн", "sword-art-online", "3 сезона, 96 серий, 3 фильма", 2012],
  ["hunter-hunter", "Хантер х Хантер", "hunter-x-hunter", "148 серий, 2 фильма", 2011],
  ["jujutsu-kaisen", "Магическая битва", "jujutsu-kaisen", "3 сезона, 59 серий, 1 фильм", 2020],
  ["tokushu", "Токийский Гуль", "tokyo-ghoul", "3 сезона, 48 серий", 2014],
  ["stein-gate", "Врата Штейна", "steins-gate", "2 сезона, 49 серий, 1 фильм", 2011],
  ["oneepiece", "Ван Пис", "onepiece", "1180 серий, 14 фильмов", 1999],
  ["life-no-game", "Нет игры - нет жизни", "no-game-no-life", "12 серий, 1 фильм", 2014],
  [
    "re-zerou-kara",
    "С нуля: Пособие по выживанию в альтернативном мире",
    "re-zero",
    "4 сезона, 85 серий, 2 фильма",
    2016,
  ],
  ["code-geass", "Код Гиас", "code-geass", "3 сезона, 62 серии, 6 фильмов", 2006],
  ["toradora", "ТораДора", "toradora", "25 серий", 2008],
  ["mob-100", "Моб Психо 100", "mob-psycho-100", "3 сезона, 37 серий", 2016],
  ["noragamii", "Бездомный Бог", "noragami", "2 сезона, 25 серий", 2014],
  ["boku-dake", "Город, в котором меня нет", "boku-dake", "12 серий", 2016],
  ["akame-ga-kiru", "Убийца Акаме!", "akame-ga-kill", "24 серии", 2014],
  ["bleeach", "Блич", "bleach", "2 сезона, 416 серий, 4 фильма", 2004],
  ["roomination", "Класс убийц", "ansatsu-kyoushitsu", "2 сезона, 47 серий", 2015],
  ["nanaatsu-no-taizai", "Семь смертных грехов", "nanatsu-no-taizai", "6 сезонов, 132 серии, 2 фильма", 2014],
  ["angela-beats", "Ангельские ритмы!", "angel-beats", "14 серий", 2010],
  ["haaikyu", "Волейбол!", "haikyuu", "4 сезона, 85 серий, 3 фильма", 2014],
  ["yakusoku-neverland", "Обещанный Неверленд", "yakusoku-neverland", "2 сезона, 23 серии", 2019],
  ["kono-subarashii", "Этот прекрасный мир", "konosuba", "3 сезона, 35 серий, 1 фильм", 2016],
  ["mirai-nikki", "Дневник будущего", "mirai-nikki", "26 серий", 2011],
  ["cowboy-bebop", "Ковбой Бибоп", "cowboy-bebop", "26 серий, 1 фильм", 1998],
  ["neon-evangelion", "Евангелион", "evangelion", "26 серий, 1 фильм", 1996],
  ["ao-exorcist", "Синий Экзорцист", "blue-exorcist", "5 сезонов, 74 серии, 1 фильм", 2011],
];

/** [slug, title, label, episodePath, preview path under /uploads/previews/] — new episodes seen on the front page */
const NEW_EPISODES: Array<[string, string, string, string, string]> = [
  [
    "naruuto",
    "Боруто: Новое поколение",
    "293 серия: Разлука",
    "naruuto/season-3/episode-293.html",
    "9991/3/293.jpg",
  ],
  ["kyoufu-collector", "Коллекционер ужасов", "8 серия", "kyoufu-collector/episode-8.html", "1389/0/8.jpg"],
  [
    "koori-no-jouheki",
    "Ледяная стена",
    "9 серия (2 сезон)",
    "koori-no-jouheki/season-2/episode-9.html",
    "1301/2/9.jpg",
  ],
  ["shuiro-no-kamen", "Маска вермильона", "8 серия", "shuiro-no-kamen/episode-8.html", "1387/0/8.jpg"],
  [
    "kusuriya-no-hitorigoto",
    "Монолог фармацевта",
    "9 серия (3 сезон)",
    "kusuriya-no-hitorigoto/season-3/episode-9.html",
    "1001/3/9.jpg",
  ],
  [
    "kashita-maryoku",
    "Одолженная мной магия будет принудительно изъята",
    "9 серия",
    "kashita-maryoku/episode-9.html",
    "1368/0/9.jpg",
  ],
  [
    "daiseijo-hitakakusu",
    "Переродившаяся великая святая",
    "10 серия",
    "daiseijo-hitakakusu/episode-10.html",
    "1373/0/10.jpg",
  ],
];

function thumb(name: string): string {
  return "https://gen.jut.su/uploads/animethumbs/anime_" + name + ".jpg";
}

function realCard(i: number, page = 1): AnimeCard {
  const c = CATALOG[i % CATALOG.length];
  return {
    slug: page > 1 ? c[0] + "-p" + page : c[0],
    title: c[1],
    poster: thumb(c[2]),
    info: c[3],
    year: c[4],
  };
}

function realQueue(i: number, pct: number, ep: number, season: number): QueueItem {
  const c = CATALOG[i % CATALOG.length];
  return {
    slug: c[0],
    title: c[1],
    episodePath: c[0] + "/season-" + season + "/episode-" + ep + ".html",
    episodeLabel: ep + " серия (" + season + " сезон)",
    poster: thumb(c[2]),
    progressPct: pct,
    number: ep,
    season,
  };
}

/** a logged-in front page; `?fake=1` without a stored login name still gets it (the fake login always succeeds) */
function realHome(_params: Record<string, unknown>): Home {
  return {
    loggedIn: true,
    queue: [
      realQueue(7, 62, 14, 1),
      realQueue(3, 35, 5, 2),
      realQueue(0, 8, 3, 4),
      realQueue(4, 0, 2, 5),
      realQueue(9, 0, 1, 1),
      realQueue(11, 0, 1, 1),
      realQueue(14, 0, 9, 1),
      realQueue(16, 0, 1, 1),
      realQueue(18, 0, 7, 1),
      realQueue(20, 0, 1, 1),
    ],
    newEpisodes: NEW_EPISODES.map((n) => ({
      slug: n[0],
      title: n[1],
      label: n[2],
      episodePath: n[3],
      preview: "https://gen.jut.su/uploads/previews/" + n[4],
    })),
    recommendations: [1, 5, 8, 12, 13, 17, 19, 21, 22, 24, 25, 27].map((i) => realCard(i)),
  };
}

function realSearch(query: string): CatalogPage {
  const q = query.toLowerCase();
  const items: AnimeCard[] = [];
  CATALOG.forEach((c, i) => {
    if (c[1].toLowerCase().indexOf(q) >= 0) items.push(realCard(i));
  });
  return { items, page: 1, hasMore: false };
}

function realFilters(): CatalogFilters {
  return {
    genres: [
      { key: "adventure", label: "Приключения" },
      { key: "action", label: "Боевик" },
      { key: "comedy", label: "Комедия" },
      { key: "everyday", label: "Повседневность" },
      { key: "romance", label: "Романтика" },
      { key: "drama", label: "Драма" },
      { key: "fantastic", label: "Фантастика" },
      { key: "fantasy", label: "Фэнтези" },
      { key: "mystic", label: "Мистика" },
      { key: "detective", label: "Детектив" },
      { key: "thriller", label: "Триллер" },
      { key: "psychology", label: "Психология" },
    ],
    types: [
      { key: "fighting", label: "Боевые искусства" },
      { key: "vampire", label: "Вампиры" },
      { key: "military", label: "Военное" },
      { key: "demons", label: "Демоны" },
      { key: "game", label: "Игры" },
      { key: "historical", label: "История" },
      { key: "space", label: "Космос" },
      { key: "magic", label: "Магия" },
      { key: "mecha", label: "Меха" },
      { key: "music", label: "Музыка" },
      { key: "parody", label: "Пародия" },
      { key: "police", label: "Полиция" },
      { key: "samurai", label: "Самураи" },
      { key: "shojo", label: "Сёдзё" },
      { key: "shonen", label: "Сёнен" },
      { key: "sport", label: "Спорт" },
      { key: "superpower", label: "Суперсила" },
      { key: "horror", label: "Ужасы" },
      { key: "school", label: "Школа" },
    ],
    years: [
      { key: "ongoing", label: "Онгоинг" },
      { key: "2026", label: "2026" },
      { key: "2025", label: "2025" },
      { key: "2024", label: "2024" },
      { key: "2015-2023", label: "2015-2023" },
      { key: "2008-2014", label: "2008-2014" },
      { key: "2000-2007", label: "2000-2007" },
      { key: "before2000", label: "до 2000" },
    ],
    orders: [
      { key: "rating", label: "По рейтингу" },
      { key: "name", label: "По алфавиту" },
      { key: "count", label: "По кол-ву серий" },
      { key: "date", label: "По году выхода" },
      { key: "add", label: "По дате добавл." },
    ],
  };
}

function realCatalog(page: number): CatalogPage {
  const items: AnimeCard[] = [];
  for (let i = 0; i < CATALOG.length; i++) items.push(realCard(i, page));
  return { items, page, hasMore: page < 4 };
}

/** episodes of one season; the first `watched` are marked */
function realEpisodes(
  slug: string,
  season: number | null,
  n: number,
  watched: number,
): AnimeDetails["seasons"][0]["episodes"] {
  const base = season === null ? slug : slug + "/season-" + season;
  return Array.from({ length: n }, (_x, k) => ({
    path: base + "/episode-" + (k + 1) + ".html",
    number: k + 1,
    season: season === null ? undefined : season,
    kind: "episode" as const,
    label: k + 1 + " серия",
    watched: k < watched,
    filler: slug === "naruuto" && season === 1 && k >= 25 && k < 31,
  }));
}

/** known catalogue titles get their real poster and a plausible season layout; unknown slugs fall back to anime() */
function realAnime(slugIn: string): AnimeDetails | null {
  const slug = slugIn.replace(/-p\d+$/, "");
  if (slug === "naruuto") {
    return {
      slug,
      title: "Наруто",
      originalTitle: "Naruto",
      poster: "https://gen.jut.su/templates/school/images/anime_naruto_season-1.jpg",
      description:
        "Познакомьтесь с Наруто Узумаки – юным ниндзя, которому предстоит пройти долгий путь к своей мечте. Однако для достижения любой цели нужны верные товарищи, которых Наруто предстоит обрести. Эта история о том, как найти в себе силы не сдаваться, когда никто вокруг не верит в успех. А ещё это исключительная и неповторимая в своём роде классика – самое занимательное приключение ниндзя всех времён!",
      genres: [],
      ageRating: 16,
      ongoing: false,
      seasons: [
        { title: "Первый сезон Наруто", season: 1, episodes: realEpisodes(slug, 1, 220, 220) },
        { title: "Второй сезон Наруто", season: 2, episodes: realEpisodes(slug, 2, 500, 137) },
        { title: "Боруто. Третий сезон Наруто", season: 3, episodes: realEpisodes(slug, 3, 293, 0) },
        {
          title: "Полнометражные фильмы Наруто",
          episodes: Array.from({ length: 11 }, (_x, k) => ({
            path: slug + "/film-" + (k + 1) + ".html",
            number: k + 1,
            kind: "film" as const,
            label: k + 1 + " фильм",
            watched: false,
          })),
        },
      ],
    };
  }
  const hit = CATALOG.filter((c) => c[0] === slug)[0];
  if (!hit) return null;
  const arcs = slug === "oneepiece";
  const names = [
    "На заре приключений",
    "Оранж-Таун",
    "Деревня Сиропа",
    "Ресторан Барати",
    "Арлонг-Парк",
    "История Багги",
    "Логтаун",
    "Апис",
    "Алабаста",
    "Скайпия",
    "Water 7",
    "Эниес-Лобби",
    "Триллер-Барк",
    "Маринфорд",
    "Остров Рыболюдей",
    "Дресс Роза",
    "Страна Вано",
    "Яичная Голова",
  ];
  const counts = [3, 5, 10, 12, 15, 2, 6, 8, 39, 43, 35, 49, 45, 33, 48, 118, 196, 70];
  const seasons = arcs
    ? names.map((title, i) => ({
        title,
        episodes: realEpisodes(
          slug + "/arc-" + (i + 1),
          null,
          counts[i],
          i < 8 ? counts[i] : i === 8 ? 12 : 0,
        ),
      }))
    : [
        { title: "1 сезон", season: 1, episodes: realEpisodes(slug, 1, 25, 25) },
        { title: "2 сезон", season: 2, episodes: realEpisodes(slug, 2, 12, 9) },
        { title: "3 сезон", season: 3, episodes: realEpisodes(slug, 3, 22, 0) },
      ];
  return {
    slug,
    title: hit[1],
    originalTitle: slug === "shingekii-no-kyojin" ? "Shingeki no Kyojin" : undefined,
    poster: thumb(hit[2]),
    description:
      "Загнанное в угол человечество доживает свои последние дни под гнётом титанов - таинственных созданий, терроризирующих человеческую расу. Выжившие ютятся за стенами крупного поселения с собственным правительством, представляющим последний оплот централизованной власти в мире. Там же живёт и юноша по имени Эрен, проводя детство в относительной безопасности, пока не происходит событие из ряда вон.",
    genres: ["приключения", "боевик", "драма", "фэнтези"],
    years: String(hit[4]) + ", 2017",
    ageRating: 16,
    ongoing: arcs,
    seasons,
  };
}
