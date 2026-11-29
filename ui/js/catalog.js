/* Eternum Music: каталог треков и плейлистов (Audius, опционально Jamendo), поиск, миксы дня */
const AUD = "https://api.audius.co/v1", APP = "EternumMusic";
const Tk = new Map();   // ключ -> трек
const PL = new Map();   // id -> плейлист {id,name,desc,cover,tr:[ключи],loaded,kind}
const Lists = {};       // временные списки ключей для контекста воспроизведения

/* Инструменталы, биты, караоке и «ускоренные» версии: в списки и в выбор версии не попадают (если в названии искомого трека этих слов нет) */
const HARD_G = /instrumental|karaoke|backing track|no vocals|without vocals|минус|инструментал|караоке|type beat|free beat|\bbeat\b|acapella|a cappella|slowed|sped up|speed up|nightcore|\b8d\b|bass boosted|reverb|mashup|tutorial|piano cover|guitar cover|loop kit|sample pack/g;
const plain = s => String(s || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
const hardBad = (title, want = "") => { const m = plain(title).match(HARD_G); return !!m && m.some(w => !want.includes(w)) };

const slim = t => ({ k: t.k, src: t.src, uri: t.uri, title: t.title, artist: t.artist, aid: t.aid, ms: t.ms, cover: t.cover, big: t.big, genre: t.genre });
const COV = ld("et-cov1", {});   // найденные обложки треков без картинки: ключ трека → [маленькая, большая]
function reg(t) { if (!t || !t.k) return null; if (!Tk.has(t.k)) { if (!t.cover && COV[t.k]) { t.cover = COV[t.k][0]; t.big = COV[t.k][1] } Tk.set(t.k, t) } return t.k }

const GENRES = [["Electronic", "Электроника"], ["Hip-Hop/Rap", "Хип-хоп"], ["Pop", "Поп"], ["Rock", "Рок"], ["Lo-Fi", "Lo-Fi"], ["R&B/Soul", "R&B и соул"], ["Alternative", "Альтернатива"],
  ["House", "Хаус"], ["Trap", "Трэп"], ["Ambient", "Эмбиент"], ["Jazz", "Джаз"], ["Latin", "Латино"], ["Metal", "Метал"], ["Drum & Bass", "Drum & Bass"], ["Techno", "Техно"],
  ["Hyperpop", "Хайперпоп"], ["Punk", "Панк"], ["Funk", "Фанк"], ["Reggae", "Регги"], ["Classical", "Классика"], ["Acoustic", "Акустика"], ["Dubstep", "Дабстеп"]];
const genreRu = g => (GENRES.find(x => x[0] === g) || [g, g])[1];

/* ---------- Audius ---------- */
const au = async path => (await J("GET", AUD + path + (path.includes("?") ? "&" : "?") + "app_name=" + APP))?.data ?? [];
const auCover = o => okImg(o?.artwork?.["480x480"] || o?.artwork?.["150x150"] || o?.user?.profile_picture?.["480x480"] || o?.user?.profile_picture?.["150x150"]);
const auMap = t => t && t.id && t.is_streamable !== false && !t.is_stream_gated && !t.is_unlisted && !t.is_delete && !hardBad(t.title) ? {
  k: "au:" + t.id, src: "audius", uri: `${AUD}/tracks/${t.id}/stream?app_name=${APP}`, title: t.title || "Без названия", artist: t.user?.name || "", aid: t.user?.id,
  ms: (t.duration || 0) * 1000, cover: auCover(t), genre: t.genre || "" } : null;
const jaMap = t => t && t.id && t.audio ? { k: "ja:" + t.id, src: "jamendo", uri: t.audio, title: t.name, artist: t.artist_name, aid: undefined, ms: (t.duration || 0) * 1000, cover: okImg(t.image), genre: "" } : null;
/* Чарты Deezer и Apple Music: только список и обложки. Звук ищется при запуске (resolver.js), превью не играют */
const DZ = "https://api.deezer.com";
const dzMap = t => t && t.id && t.title ? { k: "dz:" + t.id, src: "deezer", uri: null, title: t.title_short || t.title, artist: t.artist?.name || "", aid: t.artist?.id ? "dz:" + t.artist.id : undefined, ms: (t.duration || 0) * 1000, cover: okImg(t.album?.cover_medium), big: okImg(t.album?.cover_xl || t.album?.cover_big), genre: "" } : null;
const itArt = (u, n) => okImg((u || "").replace(/\/\d+x\d+(bb)?\.(jpg|png)$/, `/${n}x${n}bb.jpg`));
const itMap = t => t && t.trackId && t.trackName ? { k: "it:" + t.trackId, src: "itunes", uri: null, title: t.trackName, artist: t.artistName || "", ms: t.trackTimeMillis || 0, cover: itArt(t.artworkUrl100, 300), big: itArt(t.artworkUrl100, 800), genre: "" } : null;
const itRss = e => { const id = e?.id?.attributes?.["im:id"], im = e?.["im:image"] || [], u = im[im.length - 1]?.label;
  return id && e["im:name"]?.label ? { k: "it:" + id, src: "itunes", uri: null, title: e["im:name"].label, artist: e["im:artist"]?.label || "", ms: 0, cover: itArt(u, 300), big: itArt(u, 800), genre: "" } : null };
const regList = arr => (arr || []).filter(Boolean).map(t => { reg(t); return t.k });
const DZ_GEN = [[0, "Топ 100 мира"], [132, "Поп"], [116, "Хип-хоп и рэп"], [152, "Рок"], [113, "Танцевальная"], [165, "R&B"], [106, "Электро"], [85, "Альтернатива"], [197, "Латино"], [464, "Метал"], [129, "Джаз"], [122, "Реггитон"]];
const COUNTRIES = [["ru", "Россия"], ["ua", "Украина"], ["by", "Беларусь"], ["kz", "Казахстан"], ["pl", "Польша"], ["us", "США"], ["gb", "Великобритания"], ["de", "Германия"], ["fr", "Франция"], ["it", "Италия"], ["es", "Испания"], ["pt", "Португалия"], ["nl", "Нидерланды"],
  ["se", "Швеция"], ["no", "Норвегия"], ["dk", "Дания"], ["fi", "Финляндия"], ["cz", "Чехия"], ["hu", "Венгрия"], ["ro", "Румыния"], ["tr", "Турция"], ["ie", "Ирландия"], ["at", "Австрия"], ["ch", "Швейцария"], ["ca", "Канада"], ["au", "Австралия"],
  ["br", "Бразилия"], ["mx", "Мексика"], ["ar", "Аргентина"], ["co", "Колумбия"], ["in", "Индия"], ["jp", "Япония"], ["kr", "Южная Корея"], ["id", "Индонезия"], ["th", "Таиланд"], ["ph", "Филиппины"], ["sa", "Саудовская Аравия"], ["ae", "ОАЭ"], ["za", "ЮАР"]];
/* Группы подборок на главной и в «Плейлистах» */
const GRPS = [["Главные хиты", "Самое популярное в мире прямо сейчас"], ["Топ 50 по странам", "Что слушают в разных странах"], ["Топ 100 по жанрам", "Главные хиты каждого жанра"], ["Жанры и настроение", "Подборки Spotify"], ["Независимая сцена", "Новые артисты и находки Audius"]];
async function itTop(cc) {
  try { const e = (await J("GET", `https://itunes.apple.com/${cc}/rss/topsongs/limit=50/json`)).feed?.entry; const k = regList((e || []).map(itRss)); if (k.length) return k } catch { }
  const r = await J("GET", `https://rss.applemarketingtools.com/api/v2/${cc}/music/most-played/50/songs.json`);
  return regList((r.feed?.results || []).map(x => x?.id ? { k: "it:" + x.id, src: "itunes", uri: null, title: x.name, artist: x.artistName || "", ms: 0, cover: itArt(x.artworkUrl100, 300), big: itArt(x.artworkUrl100, 800), genre: "" } : null));
}
const CHARTS = [
  ...DZ_GEN.map(([id, n]) => ({ id: "cat:dz:" + id, chart: 1, grp: id ? "Топ 100 по жанрам" : "Главные хиты", name: id ? "Топ 100: " + n : n, desc: "Deezer · обновляется ежедневно", get: async () => regList(((await J("GET", `${DZ}/chart/${id}/tracks?limit=100`)).data || []).map(dzMap)) })),
  ...COUNTRIES.map(([cc, n]) => ({ id: "cat:it:" + cc, chart: 1, grp: "Топ 50 по странам", name: "Топ 50: " + n, desc: "Apple Music · обновляется ежедневно", get: () => itTop(cc) }))
];
/* Редакционные плейлисты Spotify (Spotify сам их обновляет). Без входа и без Premium: читаем открытую страницу плейлиста (до 100 треков) */
const SPOT = [["37i9dQZF1DXcBWIGoYBM5M", "Today's Top Hits", "Главные хиты"], ["37i9dQZEVXbMDoHDwVN2tF", "Топ 50 мира", "Главные хиты"], ["37i9dQZEVXbLiRSasKsNU9", "Viral 50: самое вирусное", "Главные хиты"],
  ["37i9dQZF1DX4JAvHpjipBk", "New Music Friday: новинки", "Главные хиты"], ["37i9dQZF1DXbYM3nMM0oPk", "Mega Hit Mix", "Главные хиты"],
  ["37i9dQZF1DX0XUsuxWHRQd", "RapCaviar", "Жанры и настроение"], ["37i9dQZF1DXcF6B6QPhFDv", "Rock This", "Жанры и настроение"], ["37i9dQZF1DX4dyzvuaRJ0n", "mint: танцевальная", "Жанры и настроение"], ["37i9dQZF1DX10zKzsJ2jva", "Viva Latino", "Жанры и настроение"]]
  .map(([id, name, grp]) => ({ id: "cat:sp:" + id, chart: 1, grp, name, desc: "Spotify · обновляется сама", get: async function () { if (typeof spImport !== "function") throw new Error("нет import.js"); const r = await spImport("https://open.spotify.com/playlist/" + id); if (r.cover) this.cover = r.cover; return r.tracks.map(t => t.k) } }));

/* ---------- Обложки для треков без картинки (Spotify и др.): ищем на Deezer по исполнителю и названию ---------- */
const covTried = new Set(), covQ = []; let covBusy = 0, covT = 0, covSave = 0;
function needCover(t) { if (!t || t.cover || !t.k || covTried.has(t.k) || t.src === "audius" || t.src === "mix") return; covTried.add(t.k); covQ.push(t.k); covPump() }
function covPump() { while (covBusy < 3 && covQ.length) { const k = covQ.shift(); covBusy++; covFetch(k).catch(() => { }).finally(async () => { await sleep(350); covBusy--; covPump() }) } }
async function covFetch(k) {
  const t = Tk.get(k); if (!t || t.cover) return; const q = typeof lyQuery === "function" ? lyQuery(t) : { a: t.artist, n: t.title }, key = aName(q.a);
  const find = async qq => ((await J("GET", `${DZ}/search?q=${encodeURIComponent(qq)}&limit=5`)).data || []).find(x => x.album?.cover_medium && (aName(x.artist?.name).includes(key) || key.includes(aName(x.artist?.name))));
  const h = await find(`artist:"${q.a}" track:"${q.n}"`) || await find(`${q.a} ${q.n}`); if (!h) return;
  t.cover = okImg(h.album.cover_medium); t.big = okImg(h.album.cover_xl || h.album.cover_big) || t.cover; if (!t.cover) return;
  COV[k] = [t.cover, t.big]; clearTimeout(covSave); covSave = setTimeout(() => sv("et-cov1", Object.fromEntries(Object.entries(COV).slice(-4000))), 3000);
  $$(`[data-k="${CSS.escape(k)}"] .cv`).forEach(e => { e.outerHTML = cv(t.cover, t.title) });
  clearTimeout(covT); covT = setTimeout(() => Cat.onCover?.(), 1200);
}
const auPl = p => { if (!p || !p.id) return null; const id = "au:" + p.id, old = PL.get(id); if (old) return old;
  const pl = { id, raw: p.id, kind: "audius", name: p.playlist_name || "Плейлист", desc: p.description || "", by: p.user?.name || "", count: p.track_count || p.playlist_contents?.length || 0, cover: auCover(p), tr: [], loaded: false };
  PL.set(id, pl); return pl };

/* ---------- Плейлисты Deezer (в том числе саундтреки, например GTA VI) ---------- */
const dzPl = p => { if (!p || !p.id || !p.title || (p.nb_tracks || 0) < 5) return null; const id = "dzp:" + p.id, old = PL.get(id); if (old) return old;
  const pl = { id, raw: p.id, kind: "deezer", name: p.title, desc: p.user?.name ? "Deezer · " + p.user.name : "Deezer", count: p.nb_tracks || 0, cover: okImg(p.picture_big || p.picture_medium || p.picture), tr: [], loaded: false };
  PL.set(id, pl); return pl };
const DZ_THEMES = ["GTA VI", "Grand Theft Auto", "Vice City", "Soundtrack игры", "Cyberpunk", "Phonk", "Русский рэп", "Polski rap", "Lo-fi", "Gym", "Хиты 2026"];
async function dzSearchPl(q, n = 25) { return ((await J("GET", `${DZ}/search/playlist?q=${encodeURIComponent(q)}&limit=${n}`)).data || []).map(dzPl).filter(Boolean) }
async function dzPlaylists() {
  const out = [], seen = new Set(), add = l => l.forEach(p => { if (!seen.has(p.id)) { seen.add(p.id); out.push(p.id) } });
  const [chart, ...th] = await Promise.allSettled([J("GET", `${DZ}/chart/0/playlists?limit=40`).then(r => (r.data || []).map(dzPl).filter(Boolean)), ...DZ_THEMES.map(q => dzSearchPl(q, 4))]);
  th.forEach(r => r.status === "fulfilled" && add(r.value)); if (chart.status === "fulfilled") add(chart.value);
  return out;
}
const trackList = arr => (arr || []).map(auMap).filter(Boolean).map(t => { reg(t); return t.k });
const uniq = a => [...new Set(a)];

/* ---------- Обложка плейлиста: своя или мозаика из первых треков ---------- */
function plCv(pl, cls = "") {
  if (pl.cover) return cv(pl.cover, pl.name, cls);
  (pl.tr || []).slice(0, 6).forEach(k => needCover(Tk.get(k)));
  const covers = (pl.tr || []).slice(0, 12).map(k => Tk.get(k)?.cover).filter(Boolean);
  const u = uniq(covers); return cv(u.length >= 4 ? u.slice(0, 4) : u[0], pl.name, cls);
}

/* ---------- Подборки главной ---------- */
const CATS = [
  { id: "cat:week", name: "Хиты недели", desc: "Самое популярное прямо сейчас", q: "/tracks/trending?time=week&limit=100" },
  { id: "cat:month", name: "Топ месяца", desc: "Что слушали больше всего за месяц", q: "/tracks/trending?time=month&limit=100" },
  { id: "cat:all", name: "Легенды Audius", desc: "Самые прослушиваемые треки за всё время", q: "/tracks/trending?time=allTime&limit=100" },
  { id: "cat:ug", name: "Андеграунд: находки", desc: "Растущие артисты, которых стоит услышать", q: "/tracks/trending/underground?limit=100" },
  ...GENRES.slice(0, 14).map(([g, n]) => ({ id: "cat:g:" + g, name: n + ": топ месяца", desc: "Самые популярные треки жанра за месяц", genre: g, q: `/tracks/trending?time=month&limit=100&genre=${encodeURIComponent(g)}` }))
];
CATS.forEach(c => c.grp = "Независимая сцена");
const Cat = { ids: [], charts: [], pls: [], t: 0, onCover: null };
const ALL_CATS = () => [...SPOT, ...CHARTS, ...CATS];   // настоящие хиты (Deezer, Apple Music) идут первыми
async function loadCatalog(onUpdate) {
  Cat.onCover = onUpdate;
  const cache = ld("et-cat9", null), fresh = cache && Date.now() - cache.t < 6 * 3600e3;
  const apply = (id, keys) => { const c = ALL_CATS().find(x => x.id === id); if (!c) return; if (cache?.meta?.[id]?.cover && !c.cover) c.cover = cache.meta[id].cover;
    PL.set(id, { id, kind: "cat", chart: !!c.chart, grp: c.grp, name: c.name, desc: c.desc, cover: c.cover, tr: keys, loaded: true, count: keys.length }); const arr = c.chart ? Cat.charts : Cat.ids; if (!arr.includes(id)) arr.push(id) };
  if (cache) { Object.entries(cache.lists).forEach(([id, tr]) => apply(id, tr.map(reg).filter(Boolean))); Cat.pls = (cache.pls || []).map(p => { PL.set(p.id, p); return p.id }); onUpdate?.() }
  if (fresh) return;
  const plJob = (async () => {   // плейлисты Deezer и Audius грузятся параллельно с подборками
    let dzp = [], aup = []; try { dzp = await dzPlaylists() } catch { } try { aup = (await au("/playlists/trending?time=week")).map(auPl).filter(Boolean).filter(p => p.count >= 5).slice(0, 18).map(x => x.id) } catch { }
    if (dzp.length || aup.length) { Cat.pls = [...dzp, ...aup]; onUpdate?.() }
  })();
  const lists = {}, meta = {}, jobs = ALL_CATS(), order = jobs.map(c => c.id);
  for (let i = 0; i < jobs.length; i += 6) {
    const res = await Promise.allSettled(jobs.slice(i, i + 6).map(async c => ({ c, keys: c.get ? await c.get() : trackList(await au(c.q)) })));
    res.forEach(r => { if (r.status === "fulfilled" && r.value.keys.length) { const c = r.value.c; lists[c.id] = r.value.keys.map(k => slim(Tk.get(k))); if (c.cover) meta[c.id] = { cover: c.cover }; apply(c.id, r.value.keys) } });
    Cat.ids.sort((a, b) => order.indexOf(a) - order.indexOf(b)); Cat.charts.sort((a, b) => order.indexOf(a) - order.indexOf(b)); onUpdate?.();
  }
  await plJob;
  if (!Object.keys(lists).length) { if (!cache) toast("Каталог не загрузился. Проверь интернет"); return }
  Cat.t = Date.now(); sv("et-cat9", { t: Cat.t, lists, meta, pls: Cat.pls.map(id => { const p = PL.get(id); return { ...p, tr: [], loaded: false } }) });
}

/* ---------- Плейлисты: ленивая подгрузка треков ---------- */
async function ensurePl(id) {
  const pl = PL.get(id); if (!pl) return null; if (pl.loaded) return pl;
  if (pl.kind === "audius") { pl.tr = trackList(await au(`/playlists/${pl.raw}/tracks`)); pl.count = pl.tr.length }
  else if (pl.kind === "deezer") { let url = `${DZ}/playlist/${pl.raw}/tracks?limit=100`, all = [];
    for (let i = 0; i < 4 && url; i++) { const r = await J("GET", url); all.push(...(r.data || [])); url = r.next && all.length < 400 ? r.next : null }
    pl.tr = regList(all.map(dzMap)); pl.count = pl.tr.length }
  else if (pl.kind === "public") { const r = (await sb("GET", `playlists?id=eq.${pl.rid}&select=tracks`))?.[0]; pl.tr = (r?.tracks || []).map(reg).filter(Boolean); pl.count = pl.tr.length }
  pl.loaded = true; return pl;
}

/* ---------- Миксы дня: подбираются по истории прослушивания ---------- */
const hashS = s => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) } return h >>> 0 };
function rng(seed) { let a = hashS(seed); return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 } }
function shuf(arr, seed) { const r = rng(seed), a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] } return a }

const Mix = { ids: [], busy: false };
function tasteProfile() {
  const now = Date.now(), art = new Map(), gen = new Map();
  ME.hist.slice(0, 300).forEach((e, i) => {
    const w = Math.exp(-i / 70) + (e.at ? Math.exp(-(now - e.at) / (10 * 864e5)) : 0), t = e.t;
    if (t.aid != null) { const a = art.get(t.aid) || { id: t.aid, name: t.artist, s: 0, genres: {} }; a.s += w; if (t.genre) a.genres[t.genre] = (a.genres[t.genre] || 0) + w; art.set(t.aid, a) }
    if (t.genre) gen.set(t.genre, (gen.get(t.genre) || 0) + w);
  });
  return { artists: [...art.values()].sort((a, b) => b.s - a.s), genres: [...gen.entries()].sort((a, b) => b[1] - a[1]).map(x => x[0]) };
}

/* ---------- Пул хитов для миксов: чарты Deezer по жанрам. Сюда попадают только известные треки ---------- */
const MIXG = [[132, "Поп"], [116, "Хип-хоп и рэп"], [152, "Рок"], [113, "Танцевальная"], [106, "Электро"], [85, "Альтернатива"], [165, "R&B"], [197, "Латино"]];
const G_ALIAS = { "electronic": "Электро", "hip-hop/rap": "Хип-хоп и рэп", "pop": "Поп", "rock": "Рок", "alternative": "Альтернатива", "r&b/soul": "R&B", "latin": "Латино", "dance": "Танцевальная", "house": "Танцевальная", "techno": "Электро", "trap": "Хип-хоп и рэп", "metal": "Рок" };
const gRu = g => MIXG.some(x => x[1] === g) ? g : G_ALIAS[String(g || "").toLowerCase()] || "";
const aName = x => String(x || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
let hitBusy = null;
function hitPool() {
  return hitBusy || (hitBusy = (async () => {
    const cache = ld("et-hit1", null), fresh = cache && Date.now() - cache.t < 6 * 3600e3 && Object.keys(cache.g || {}).length >= 3;
    const byGenre = {};
    const tag = (keys, g) => { keys.forEach(k => { const t = Tk.get(k); if (t && !t.genre) t.genre = g }); return keys };
    if (fresh) Object.entries(cache.g).forEach(([g, tr]) => byGenre[g] = tag(tr.map(reg).filter(Boolean), g));
    else {
      const fetchOne = async (id, g) => { try { return tag(regList(((await J("GET", `${DZ}/chart/${id}/tracks?limit=100`)).data || []).map(dzMap)), g) } catch { return [] } };
      const res = await Promise.all([[0, "Мир"], ...MIXG].map(([id, g]) => fetchOne(id, g).then(k => [g, k])));
      res.forEach(([g, k]) => { if (k.length) byGenre[g] = k });
      if (Object.keys(byGenre).length >= 3) sv("et-hit1", { t: Date.now(), g: Object.fromEntries(Object.entries(byGenre).map(([g, k]) => [g, k.map(x => slim(Tk.get(x)))])) });
    }
    return { byGenre, all: uniq(Object.values(byGenre).flat()) };
  })().then(r => { if (r.all.length < 60) hitBusy = null; return r }, e => { hitBusy = null; throw e }));
}
async function mixesFromHits(pool, day, recent) {
  const now = Date.now(), art = new Map(), gen = new Map();
  ME.hist.slice(0, 300).forEach((e, i) => {
    const w = Math.exp(-i / 70) + (e.at ? Math.exp(-(now - e.at) / (10 * 864e5)) : 0), t = e.t, n = aName(t.artist), g = gRu(t.genre) || gRu(Tk.get(t.k)?.genre);
    if (n) { const a = art.get(n) || { n, name: t.artist, s: 0 }; a.s += w; art.set(n, a) }
    if (g) gen.set(g, (gen.get(g) || 0) + w);
  });
  const fav = [...art.values()].sort((a, b) => b.s - a.s).slice(0, 8), favSet = new Set(fav.map(a => a.n));
  const genres = uniq([...[...gen.entries()].sort((a, b) => b[1] - a[1]).map(x => x[0]), "Поп", "Хип-хоп и рэп", "Танцевальная", "Рок"]).filter(g => pool.byGenre[g]).slice(0, 3);
  const isFav = k => { const n = aName(Tk.get(k)?.artist); return [...favSet].some(f => n === f || n.includes(f)) };
  const fin = (keys, seed, n = 60) => { let k = uniq(keys); const fr = k.filter(x => !recent.has(x)); if (fr.length >= 25) k = fr; return shuf(k, seed).slice(0, n) };
  const out = [];
  // Микс 1: любимые артисты и их самые популярные треки
  let top = [];
  try { top = (await Promise.all(fav.slice(0, 3).map(async a => { const r = (await J("GET", `${DZ}/search/artist?q=${enc(a.name)}&limit=1`)).data?.[0]; return r ? regList(((await J("GET", `${DZ}/artist/${r.id}/top?limit=25`)).data || []).map(dzMap)) : [] }))).flat() } catch { }
  const fromPool = pool.all.filter(isFav), filler = shuf(pool.byGenre[genres[0]] || pool.all, day + "m1f").slice(0, 25);
  out.push({ name: "Микс дня 1", desc: fav.length ? "Ориентир: " + fav.slice(0, 3).map(a => a.name).join(", ") + " и другие" : "Главные хиты прямо сейчас", keys: fin([...top, ...fromPool, ...filler], day + "m1", 50) });
  // Миксы 2-4: хиты любимых жанров, любимые артисты выше
  genres.forEach((g, i) => { const l = pool.byGenre[g]; out.push({ name: `Микс дня ${i + 2}`, tag: g, desc: g + ": главные хиты", keys: fin([...l.filter(isFav), ...l], day + "g" + g, 60) }) });
  // Открытия: хиты вне привычных артистов
  const world = pool.byGenre["Мир"] || [];
  out.push({ name: "Открытия", desc: "Хиты, которых нет среди твоих привычных артистов", keys: fin([...world, ...pool.all].filter(k => !isFav(k)), day + "ug", 50) });
  return out;
}
async function buildMixes(force) {
  if (Mix.busy) return; Mix.busy = true;
  try {
    const day = new Date().toISOString().slice(0, 10), sig = `${day}:${Math.floor(ME.hist.length / 8)}:${myId() || ""}`, cached = ld("et-mix7", null);
    if (!force && cached && cached.sig === sig && cached.mixes?.length) { Mix.ids = cached.mixes.map(m => { PL.set(m.id, { ...m, tr: m.tr.map(reg).filter(Boolean), loaded: true }); return m.id }); return }
    const hits = await hitPool().catch(() => null), recent0 = new Set(ME.hist.slice(0, 25).map(e => e.k));
    if (hits && hits.all.length >= 60) {
      const out = await mixesFromHits(hits, day, recent0);
      const mixes = out.filter(m => m.keys.length >= 10).map((m, i) => ({ id: "mix:" + i, kind: "mix", name: m.name, tag: m.tag, desc: m.desc, tr: m.keys, count: m.keys.length }));
      if (mixes.length) { mixes.forEach(m => PL.set(m.id, { ...m, loaded: true })); Mix.ids = mixes.map(m => m.id); sv("et-mix7", { sig, mixes: mixes.map(m => ({ ...m, tr: m.tr.map(k => slim(Tk.get(k))) })) }); return }
    }
    const tp = tasteProfile(), defaults = ["Electronic", "Hip-Hop/Rap", "Pop", "Rock", "Lo-Fi", "Alternative"];
    const genres = uniq([...tp.genres.slice(0, 3), ...defaults]).slice(0, 3);
    const recent = new Set(ME.hist.slice(0, 25).map(e => e.k));
    const gTop = async (g, time, n) => trackList(await au(`/tracks/trending?time=${time}&limit=${n}&genre=${encodeURIComponent(g)}`));
    const safe = p => p.catch(() => []);
    const artistTracks = a => safe(au(`/users/${a.id}/tracks?limit=25`).then(trackList));
    const fin = (keys, seed) => { let k = uniq(keys); const fresh = k.filter(x => !recent.has(x)); if (fresh.length >= 30) k = fresh; return shuf(k, seed).slice(0, 60) };
    const out = [];
    // Микс 1: любимые артисты + их жанры
    const [a1, g1a, g1b] = await Promise.all([Promise.all(tp.artists.slice(0, 4).map(artistTracks)), safe(gTop(genres[0], "month", 50)), safe(gTop(genres[1] || genres[0], "month", 50))]);
    const names = tp.artists.slice(0, 3).map(a => a.name).filter(Boolean);
    out.push({ name: "Микс дня 1", desc: names.length ? "Ориентир: " + names.join(", ") + " и другие" : "Популярное из жанров: " + genres.slice(0, 2).map(genreRu).join(", "), keys: fin([...a1.flat(), ...g1a, ...g1b], day + "m1") });
    // Миксы 2-4: по жанрам
    const gl = await Promise.all(genres.map(async g => [...await safe(gTop(g, "month", 60)), ...await safe(gTop(g, "week", 40))]));
    genres.forEach((g, i) => {
      const as = tp.artists.filter(a => (a.genres[g] || 0) > 0).slice(0, 2).map(a => a.name);
      out.push({ name: `Микс дня ${i + 2}`, tag: genreRu(g), desc: genreRu(g) + (as.length ? ": " + as.join(", ") + " и другие" : ": топ жанра"), keys: fin(gl[i], day + "g" + g) });
    });
    // Микс 5: открытия
    const ug = await safe(au(`/tracks/trending/underground?limit=80`).then(trackList));
    out.push({ name: "Открытия", desc: "Свежие находки вне твоих привычных артистов", keys: fin(ug.filter(k => !tp.artists.slice(0, 20).some(a => Tk.get(k)?.aid === a.id)), day + "ug") });
    const mixes = out.filter(m => m.keys.length >= 10).map((m, i) => ({ id: "mix:" + i, kind: "mix", name: m.name, tag: m.tag, desc: m.desc, tr: m.keys, count: m.keys.length }));
    if (!mixes.length) return;
    mixes.forEach(m => PL.set(m.id, { ...m, loaded: true })); Mix.ids = mixes.map(m => m.id);
    sv("et-mix7", { sig, mixes: mixes.map(m => ({ ...m, tr: m.tr.map(k => slim(Tk.get(k))) })) });
  } finally { Mix.busy = false }
}

/* ---------- Поиск ---------- */
async function searchTracks(q) {
  const e = encodeURIComponent(q), jobs = [au(`/tracks/search?query=${e}&limit=50`).then(trackList),
    J("GET", `${DZ}/search?q=${e}&limit=50`).then(d => regList((d.data || []).map(dzMap))),
    J("GET", `https://itunes.apple.com/search?term=${e}&media=music&entity=song&limit=50`).then(d => regList((d.results || []).map(itMap)))];
  if (C.JAMENDO_CLIENT_ID) jobs.push(J("GET", `https://api.jamendo.com/v3.0/tracks/?client_id=${C.JAMENDO_CLIENT_ID}&format=json&limit=30&search=${e}&audioformat=mp32&imagesize=300`).then(d => regList((d.results || []).map(jaMap))));
  const res = await Promise.allSettled(jobs); if (res.every(r => r.status === "rejected")) throw res[0].reason;
  const lists = res.filter(r => r.status === "fulfilled").map(r => r.value), out = [], have = new Set(), n = Math.max(0, ...lists.map(l => l.length));
  for (let i = 0; i < n; i++) lists.forEach(l => { const k = l[i]; if (!k) return; const t = Tk.get(k), d = nz(t.artist + " " + cleanTitle(t.title)); if (!have.has(d)) { have.add(d); out.push(k) } });
  return out;
}
const plMatch = (p, q) => (p.name + " " + p.desc).toLowerCase().includes(q.toLowerCase());
async function searchPlaylists(q) {
  const e = encodeURIComponent(q), mine = ME.pls.filter(p => plMatch(p, q));
  const [a, c, d] = await Promise.allSettled([au(`/playlists/search?query=${e}`).then(r => r.map(auPl).filter(Boolean)),
    sb("GET", `playlists?is_public=eq.true&name=ilike.${encodeURIComponent("*" + q.replace(/[*%,()]/g, " ").trim() + "*")}&owner=neq.${myId()}&select=id,name,description,cover,track_count,owner&order=updated_at.desc&limit=20`)
      .then(r => r.map(x => { const pl = { id: "pu:" + x.id, rid: x.id, kind: "public", name: x.name, desc: x.description || "", cover: x.cover, owner: x.owner, count: x.track_count, tr: [], loaded: false }; if (!PL.has(pl.id)) PL.set(pl.id, pl); return PL.get(pl.id) })), dzSearchPl(q, 30)]);
  const cat = Cat.ids.map(id => PL.get(id)).filter(p => p && plMatch(p, q));
  return { mine, community: c.status === "fulfilled" ? c.value : [], audius: a.status === "fulfilled" ? a.value : [], deezer: d.status === "fulfilled" ? d.value : [], cat, failed: a.status === "rejected" && c.status === "rejected" && d.status === "rejected" };
}
const dzArtistOf = a => ({ key: "dz:" + a.id, aid: "dz:" + a.id, name: a.name, img: okImg(a.picture_xl || a.picture_big || a.picture_medium), tracks: 0, followers: a.nb_fan || 0, bio: "", banner: okImg(a.picture_xl || a.picture_big) });
async function searchArtists(q) {
  const [d, u] = await Promise.allSettled([J("GET", `${DZ}/search/artist?q=${encodeURIComponent(q)}&limit=20`).then(r => (r.data || []).filter(a => a.id && a.name).map(dzArtistOf)), au(`/users/search?query=${encodeURIComponent(q)}&limit=20`).then(r => r.filter(x => x.track_count > 0).map(artistOf))]);
  const dz = d.status === "fulfilled" ? d.value : [], aus = u.status === "fulfilled" ? u.value : [], seen = new Set(dz.map(a => aName(a.name)));
  if (d.status === "rejected" && u.status === "rejected") throw new Error("источники не ответили");
  return [...dz, ...aus.filter(a => !seen.has(aName(a.name)))];
}
/* Находит артиста по имени (для треков без ссылки на артиста). Берём самого популярного с точным совпадением имени */
const artCache = new Map();
async function findArtist(name) {
  const raw = String(name || "").split(/\s*(?:,|&|feat\.?|ft\.?|x|×| и | and )\s*/i)[0].trim(), key = aName(raw); if (!key) return null;
  if (artCache.has(key)) return artCache.get(key);
  let res = null;
  try { const l = ((await J("GET", `${DZ}/search/artist?q=${encodeURIComponent(raw)}&limit=10`)).data || []).filter(a => a.id && a.name); res = l.filter(a => aName(a.name) === key).sort((a, b) => (b.nb_fan || 0) - (a.nb_fan || 0))[0] || null; if (res) res = "dz:" + res.id } catch { }
  if (!res) { try { const u = (await au(`/users/search?query=${encodeURIComponent(raw)}&limit=10`)).filter(x => x.track_count > 0 && aName(x.name) === key).sort((a, b) => (b.follower_count || 0) - (a.follower_count || 0))[0]; if (u) res = u.id } catch { } }
  if (res) artCache.set(key, res); return res;
}
const artistOf = u => ({ key: "au:" + u.id, aid: u.id, name: u.name, img: okImg(u.profile_picture?.["480x480"] || u.profile_picture?.["150x150"]), tracks: u.track_count, followers: u.follower_count, bio: u.bio || "", banner: okImg(u.cover_photo?.["2000x"] || u.cover_photo?.["640x"]) });
async function artistPage(aid) {
  if (String(aid).startsWith("dz:")) {
    const id = aid.slice(3), [info, top] = await Promise.all([J("GET", `${DZ}/artist/${id}`), J("GET", `${DZ}/artist/${id}/top?limit=100`).catch(() => ({ data: [] }))]);
    if (!info || info.error) throw new Error("артист не найден");
    const a = dzArtistOf(info), keys = regList((top.data || []).map(dzMap)); keys.forEach(k => { const t = Tk.get(k); if (t) t.aid = aid });
    // Треки, которые залиты на Audius другим человеком, но принадлежат этому артисту: добавляем к нему
    let extra = [];
    try {
      const nm = aName(a.name), seen = new Set(keys.map(k => aName(Tk.get(k)?.title)));
      const raw = (await au(`/tracks/search?query=${encodeURIComponent(a.name)}&limit=50`)).filter(x => aName(x.title + " " + (x.user?.name || "")).includes(nm) && x.duration >= 45);
      extra = trackList(raw).filter(k => { const t = Tk.get(k), tt = aName(t.title).replace(nm, "").trim(); if (seen.has(tt) || seen.has(aName(t.title))) return false; seen.add(tt); return true });
    } catch { }
    return { artist: a, tr: [...keys, ...extra] };
  }
  const [info, tr] = await Promise.all([au(`/users/${aid}`), au(`/users/${aid}/tracks?limit=100&sort=plays`)]);
  return { artist: artistOf(info), tr: trackList(tr) };
}
