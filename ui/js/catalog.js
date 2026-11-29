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
function reg(t) { if (!t || !t.k) return null; if (!Tk.has(t.k)) Tk.set(t.k, t); return t.k }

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
const dzMap = t => t && t.id && t.title ? { k: "dz:" + t.id, src: "deezer", uri: null, title: t.title_short || t.title, artist: t.artist?.name || "", ms: (t.duration || 0) * 1000, cover: okImg(t.album?.cover_medium), big: okImg(t.album?.cover_xl || t.album?.cover_big), genre: "" } : null;
const itArt = (u, n) => okImg((u || "").replace(/\/\d+x\d+(bb)?\.(jpg|png)$/, `/${n}x${n}bb.jpg`));
const itMap = t => t && t.trackId && t.trackName ? { k: "it:" + t.trackId, src: "itunes", uri: null, title: t.trackName, artist: t.artistName || "", ms: t.trackTimeMillis || 0, cover: itArt(t.artworkUrl100, 300), big: itArt(t.artworkUrl100, 800), genre: "" } : null;
const itRss = e => { const id = e?.id?.attributes?.["im:id"], im = e?.["im:image"] || [], u = im[im.length - 1]?.label;
  return id && e["im:name"]?.label ? { k: "it:" + id, src: "itunes", uri: null, title: e["im:name"].label, artist: e["im:artist"]?.label || "", ms: 0, cover: itArt(u, 300), big: itArt(u, 800), genre: "" } : null };
const regList = arr => (arr || []).filter(Boolean).map(t => { reg(t); return t.k });
const DZ_GEN = [[0, "Мировой чарт Deezer"], [132, "Поп"], [116, "Хип-хоп и рэп"], [152, "Рок"], [113, "Танцевальная"], [165, "R&B"], [106, "Электро"], [85, "Альтернатива"], [197, "Латино"], [464, "Метал"], [129, "Джаз"], [122, "Реггитон"]];
const IT_CC = [["ru", "Россия"], ["pl", "Польша"], ["ua", "Украина"], ["us", "США"], ["gb", "Британия"], ["de", "Германия"], ["fr", "Франция"]];
const CHARTS = [
  ...DZ_GEN.map(([id, n]) => ({ id: "cat:dz:" + id, chart: 1, name: id ? "Deezer: " + n : n, desc: "Чарт Deezer · 50 треков", get: async () => regList(((await J("GET", `${DZ}/chart/${id}/tracks?limit=100`)).data || []).map(dzMap)) })),
  ...IT_CC.map(([cc, n]) => ({ id: "cat:it:" + cc, chart: 1, name: "Топ Apple Music: " + n, desc: "Чарт Apple Music · 50 треков", get: async () => regList(((await J("GET", `https://itunes.apple.com/${cc}/rss/topsongs/limit=50/json`)).feed?.entry || []).map(itRss)) }))
];

const auPl = p => { if (!p || !p.id) return null; const id = "au:" + p.id, old = PL.get(id); if (old) return old;
  const pl = { id, raw: p.id, kind: "audius", name: p.playlist_name || "Плейлист", desc: p.description || "", by: p.user?.name || "", count: p.track_count || p.playlist_contents?.length || 0, cover: auCover(p), tr: [], loaded: false };
  PL.set(id, pl); return pl };
const trackList = arr => (arr || []).map(auMap).filter(Boolean).map(t => { reg(t); return t.k });
const uniq = a => [...new Set(a)];

/* ---------- Обложка плейлиста: своя или мозаика из первых треков ---------- */
function plCv(pl, cls = "") {
  if (pl.cover) return cv(pl.cover, pl.name, cls);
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
const Cat = { ids: [], charts: [], pls: [], t: 0 };
const ALL_CATS = () => [...CATS, ...CHARTS];
async function loadCatalog(onUpdate) {
  const cache = ld("et-cat6", null), fresh = cache && Date.now() - cache.t < 6 * 3600e3;
  const apply = (id, keys) => { const c = ALL_CATS().find(x => x.id === id); PL.set(id, { id, kind: "cat", chart: !!c.chart, name: c.name, desc: c.desc, tr: keys, loaded: true, count: keys.length }); const arr = c.chart ? Cat.charts : Cat.ids; if (!arr.includes(id)) arr.push(id) };
  if (cache) { Object.entries(cache.lists).forEach(([id, tr]) => apply(id, tr.map(reg).filter(Boolean))); Cat.pls = (cache.pls || []).map(p => { PL.set(p.id, p); return p.id }); onUpdate?.() }
  if (fresh) return;
  const lists = {}, jobs = ALL_CATS(), order = jobs.map(c => c.id);
  for (let i = 0; i < jobs.length; i += 6) {
    const res = await Promise.allSettled(jobs.slice(i, i + 6).map(async c => ({ c, keys: c.get ? await c.get() : trackList(await au(c.q)) })));
    res.forEach(r => { if (r.status === "fulfilled" && r.value.keys.length) { lists[r.value.c.id] = r.value.keys.map(k => slim(Tk.get(k))); apply(r.value.c.id, r.value.keys) } });
    Cat.ids.sort((a, b) => order.indexOf(a) - order.indexOf(b)); Cat.charts.sort((a, b) => order.indexOf(a) - order.indexOf(b)); onUpdate?.();
  }
  try { const p = (await au("/playlists/trending?time=week")).map(auPl).filter(Boolean).filter(p => p.count >= 5).slice(0, 18); Cat.pls = p.map(x => x.id); onUpdate?.() } catch { }
  if (!Object.keys(lists).length) { if (!cache) toast("Каталог не загрузился. Проверь интернет"); return }
  Cat.t = Date.now(); sv("et-cat6", { t: Cat.t, lists, pls: Cat.pls.map(id => { const p = PL.get(id); return { ...p, tr: [], loaded: false } }) });
}

/* ---------- Плейлисты: ленивая подгрузка треков ---------- */
async function ensurePl(id) {
  const pl = PL.get(id); if (!pl) return null; if (pl.loaded) return pl;
  if (pl.kind === "audius") { pl.tr = trackList(await au(`/playlists/${pl.raw}/tracks`)); pl.count = pl.tr.length }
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
async function buildMixes(force) {
  if (Mix.busy) return; Mix.busy = true;
  try {
    const day = new Date().toISOString().slice(0, 10), sig = `${day}:${Math.floor(ME.hist.length / 8)}:${myId() || ""}`, cached = ld("et-mix6", null);
    if (!force && cached && cached.sig === sig && cached.mixes?.length) { Mix.ids = cached.mixes.map(m => { PL.set(m.id, { ...m, tr: m.tr.map(reg).filter(Boolean), loaded: true }); return m.id }); return }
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
    sv("et-mix6", { sig, mixes: mixes.map(m => ({ ...m, tr: m.tr.map(k => slim(Tk.get(k))) })) });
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
  const [a, c] = await Promise.allSettled([au(`/playlists/search?query=${e}`).then(r => r.map(auPl).filter(Boolean)),
    sb("GET", `playlists?is_public=eq.true&name=ilike.${encodeURIComponent("*" + q.replace(/[*%,()]/g, " ").trim() + "*")}&owner=neq.${myId()}&select=id,name,description,cover,track_count,owner&order=updated_at.desc&limit=20`)
      .then(r => r.map(x => { const pl = { id: "pu:" + x.id, rid: x.id, kind: "public", name: x.name, desc: x.description || "", cover: x.cover, owner: x.owner, count: x.track_count, tr: [], loaded: false }; if (!PL.has(pl.id)) PL.set(pl.id, pl); return PL.get(pl.id) }))]);
  const cat = Cat.ids.map(id => PL.get(id)).filter(p => p && plMatch(p, q));
  return { mine, community: c.status === "fulfilled" ? c.value : [], audius: a.status === "fulfilled" ? a.value : [], cat, failed: a.status === "rejected" && c.status === "rejected" };
}
async function searchArtists(q) {
  return (await au(`/users/search?query=${encodeURIComponent(q)}&limit=20`)).filter(u => u.track_count > 0).map(artistOf);
}
const artistOf = u => ({ key: "au:" + u.id, aid: u.id, name: u.name, img: okImg(u.profile_picture?.["480x480"] || u.profile_picture?.["150x150"]), tracks: u.track_count, followers: u.follower_count, bio: u.bio || "", banner: okImg(u.cover_photo?.["2000x"] || u.cover_photo?.["640x"]) });
async function artistPage(aid) {
  const [info, tr] = await Promise.all([au(`/users/${aid}`), au(`/users/${aid}/tracks?limit=100&sort=plays`)]);
  return { artist: artistOf(info), tr: trackList(tr) };
}
