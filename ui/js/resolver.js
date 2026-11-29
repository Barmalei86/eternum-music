/* Eternum Music: полная версия трека для чартов Deezer и Apple Music.
   Эти площадки дают только 30-секундные превью, поэтому превью НЕ играем никогда. Полную версию ищем так:
   1) Audius: полный поток, играет прямо в плеере приложения (только при точном совпадении названия, исполнителя и длины);
   2) YouTube: несколько вариантов ролика, играет во встроенном плеере внутри приложения (нижняя панель и экран «Текст»);
   3) видео из Genius.
   Ничего не проверяется заранее и не удаляется: трек всегда остаётся в списках. Ищем в момент, когда его включают. */
const YH = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36", "Accept-Language": "en-US,en;q=0.9",
  Cookie: "SOCS=CAESEwgDEgk0ODE3Nzk3MjQaAmVuIAEaBgiA_LyaBg; CONSENT=YES+cb" };
const MIN_FULL = .7;   // найденная версия не короче 70% студийной, иначе это обрезок
const nz = s => String(s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
const tkset = s => new Set(nz(s).split(" ").filter(w => w.length > 1));
const sm = (a, b) => { const A = tkset(a), B = tkset(b); if (!A.size || !B.size) return 0; let n = 0; A.forEach(w => B.has(w) && n++); return n / Math.max(A.size, B.size) };
const ytDec = x => { try { return JSON.parse('"' + x + '"') } catch { return x } };
const needsResolve = t => t && (t.src === "deezer" || t.src === "itunes" || t.src === "spotify" || t.src === "soundcloud");
const rKey = t => { const q = lyQuery(t); return nz(q.a + " " + q.n) };
const ytCache = new Map(Object.entries(ld("et-yt3", {})));
const saveYt = () => sv("et-yt3", Object.fromEntries([...ytCache].slice(-2500)));

async function ytSearch(a, n, ms, sfx) {
  const r = await req("GET", `https://www.youtube.com/results?hl=en&gl=US&search_query=${enc((a + " " + n + " " + sfx).trim())}`, { headers: YH });
  if (r.status >= 400) throw new Error("YouTube " + r.status);
  if (!r.text.includes('"videoRenderer"')) throw new Error("YouTube: нет выдачи");   // страница согласия или капча: сбой сети, а не «трека нет»
  const want = nz(n), out = [];
  for (const part of r.text.split('"videoRenderer":{').slice(1, 20)) {
    const id = (part.match(/"videoId":"([\w-]{11})"/) || [])[1]; if (!id) continue;
    const title = ytDec((part.match(/"title":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"/) || [])[1] || "");
    const chan = ytDec((part.match(/"ownerText":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"/) || [])[1] || "");
    const ln = (part.match(/"lengthText":\{"accessibility":\{"accessibilityData":\{"label":"[^"]*"\}\},"simpleText":"([\d:]+)"/) || [])[1];
    if (!ln) continue;   // стримы без длительности
    const len = ln.split(":").reduce((t, x) => t * 60 + +x, 0) * 1000, T0 = nz(title), topic = /- topic$/i.test(chan);
    if (hardBad(title + " " + chan, want)) continue;   // инструментал, караоке, slowed и т.п.: никогда, даже если оригинал закрыт
    if (ms ? (len < ms * MIN_FULL || len > ms * 2.5) : (len < 90000 || len > 600000)) continue;   // обрезки, шортсы и многочасовые миксы
    const A = tkset(a + " " + n), B = tkset(title); let h = 0; A.forEach(w => B.has(w) && h++); const cov = A.size ? h / A.size : 0;
    let sc = cov * 3;
    if (/official (music )?video|official clip|клип|\(official\)|vevo/i.test(title) || /vevo/i.test(chan)) sc += 1.5;
    if (nz(chan).includes(nz(a))) sc += .8;
    for (const w of ["live", "cover", "remix", "karaoke", "instrumental", "reaction", "slowed", "sped up", "nightcore", "8d", "full album", "hour", "preview", "snippet", "teaser"]) if (T0.includes(w) && !want.includes(w)) sc -= 2;
    if (topic) sc += .3;
    if (ms) { const d = Math.abs(len - ms); sc += d <= 6000 ? 1.5 : d <= 25000 ? .5 : d > 60000 ? -3 : 0 }
    if (cov < .5) sc -= 3;
    out.push({ id, len, sc, clip: !topic && !/audio|lyric|visuali[sz]er|topic/i.test(title) });
  }
  return out.filter(x => x.sc >= 1).sort((x, y) => y.sc - x.sc).slice(0, 5);
}
/* Audius: полный поток. Берём только очень точное совпадение названия, исполнителя и длины */
async function auFull(t) {
  const { a, n } = lyQuery(t);
  const d = await au(`/tracks/search?query=${enc(a + " " + n)}&limit=10`);
  let best = null, bs = 0;
  for (const x of d || []) {
    if (!x.id || x.is_streamable === false || x.is_stream_gated || x.is_unlisted) continue;
    const len = (x.duration || 0) * 1000; if (len < 45000) continue;
    if (t.ms && Math.abs(len - t.ms) > Math.max(12000, t.ms * .12)) continue;
    if (hardBad(x.title, nz(n))) continue;
    const s = sm(x.title, n) * 2 + sm(x.user?.name, a) + (nz(x.title) === nz(n) ? .5 : 0);
    if (s > bs) { bs = s; best = x }
  }
  return bs >= 2.3 && best ? { au: `${AUD}/tracks/${best.id}/stream?app_name=${APP}`, len: (best.duration || 0) * 1000, clip: false } : null;
}
/* YouTube отвечает 200 только на видео, которое существует, открыто и разрешено к встраиванию */
const blocked = new Map();   // ключ трека -> сколько роликов отбраковано (возраст, запрет встраивания, удалено)
async function ytAlive(id) {
  try { await J("GET", `https://www.youtube.com/oembed?url=${enc("https://www.youtube.com/watch?v=" + id)}&format=json`); return true }
  catch (e) { if (e.status === 401 || e.status === 403 || e.status === 404) return false; throw e }
}
const inflight = new Map();
const SFX_MAIN = ["official video", "audio", "lyrics", ""];
/* Запасные запросы: «Topic» (автоматические аудио-версии YouTube Music) почти никогда не имеют ограничения по возрасту и обычно разрешены к встраиванию */
const SFX_DEEP = ["topic", "provided to youtube", "official audio", "lyric video", "full song"];
/* Ищет ролики по списку суффиксов, пока не наберётся need рабочих. skip: id и потоки, которые уже пробовали */
const restricted = new Map();   // ключ -> закрытые ролики (возраст, запрет встраивания), кандидаты для прямого потока
async function collect(t, sfxs, need, skip, key) {
  const { a, n } = lyQuery(t); const good = []; let net = false;
  for (const sfx of sfxs) {
    if (good.length >= need) break;
    let c = []; try { c = await ytSearch(a, n, t.ms, sfx) } catch { net = true; break }
    for (const x of c) {
      if (skip.has(x.id) || good.some(g => g.id === x.id)) continue;
      try { if (await ytAlive(x.id)) good.push(x); else { blocked.set(key, (blocked.get(key) || 0) + 1); restricted.set(key, [...(restricted.get(key) || []).filter(y => y.id !== x.id), x]) } } catch { net = true; break }
      if (good.length >= need) break;
    }
    if (net) break;
  }
  return { good, net };
}
function resolveFull(t) {
  const key = rKey(t);
  if (ytCache.has(key)) return Promise.resolve(ytCache.get(key));
  if (inflight.has(key)) return inflight.get(key);
  const p = (async () => {
    let net = false; const good = [];
    try { const u = await auFull(t); if (u) good.push(u) } catch { }
    const r = await collect(t, SFX_MAIN, 3, new Set(), key); good.push(...r.good); net = r.net;
    if (!good.length && !net) { try { const l = await getLyrics(t); if (l.clip && await ytAlive(l.clip)) good.push({ id: l.clip, clip: true, len: 0 }) } catch { } }
    if (good.length) { ytCache.set(key, good); saveYt(); return good }
    if (net) throw Object.assign(new Error("Нет связи с YouTube. Проверь интернет"), { net: true });
    return [];   // здесь не сдаёмся: плеер вызовет resolveMore
  })().finally(() => inflight.delete(key));
  inflight.set(key, p); return p;
}
/* Ролики с запретом встраивания (но не с ограничением по возрасту) можно играть прямым аудиопотоком через открытые зеркала Piped.
   Адреса потоков временные, поэтому в постоянный кэш они не попадают. */
const PIPED = ["https://pipedapi.kavin.rocks", "https://pipedapi.adminforge.de", "https://api.piped.private.coffee", "https://pipedapi.leptons.xyz"];
const withTO = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("timeout")), ms))]);
const pipedMem = new Map();
async function pipedInstances() {
  const c = ld("et-piped", null); if (c && Date.now() - c.t < 864e5 && c.list.length) return c.list;
  try { const d = await withTO(J("GET", "https://piped-instances.kavin.rocks/"), 6000);
    const list = (d || []).map(x => x.api_url).filter(u => /^https:\/\//.test(u || "")).slice(0, 8); if (list.length) { sv("et-piped", { t: Date.now(), list }); return list } } catch { }
  return PIPED;
}
async function pipedAudio(id) {
  if (pipedMem.has(id)) return pipedMem.get(id);
  const list = [...new Set([...(await pipedInstances()), ...PIPED])].slice(0, 6);
  for (const api of list) {
    try {
      const d = await withTO(J("GET", `${api}/streams/${id}`), 8000);
      const au = (d?.audioStreams || []).filter(x => x.url && !x.videoOnly).sort((x, y) => (/mp4/.test(y.mimeType || "") - /mp4/.test(x.mimeType || "")) || (y.bitrate || 0) - (x.bitrate || 0))[0];
      if (au) { const c = { au: au.url, len: (d.duration || 0) * 1000, clip: false, via: "piped", id: undefined }; pipedMem.set(id, c); return c }
    } catch (e) { if (/age/i.test(e.message || "") || /age/i.test(JSON.stringify(e.data || ""))) return null }   // возрастное ограничение зеркала не обходят
  }
  return null;
}
/* Второй заход, когда все найденные варианты не заиграли (ограничение по возрасту, запрет встраивания, удалённый ролик) */
async function resolveMore(t, tried) {
  const key = rKey(t), skip = new Set([...tried]);
  const r = await collect(t, SFX_DEEP, 3, skip, key);
  const good = r.good;
  if (!good.length && !r.net) {   // запретные для встраивания ролики играем прямым аудиопотоком
    for (const x of (restricted.get(key) || []).slice(0, 3)) { try { const c = await pipedAudio(x.id); if (c) { good.push(c); break } } catch { } }
  }
  const keep = good.filter(x => !x.via);
  if (keep.length) { ytCache.set(key, [...(ytCache.get(key) || []), ...keep]); saveYt() }
  if (!good.length && r.net) throw Object.assign(new Error("Нет связи с YouTube. Проверь интернет"), { net: true });
  return good;
}
