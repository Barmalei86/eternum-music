/* Eternum Music: тексты (Genius), тайминг (LRCLIB), клип (ссылка из Genius), экран «Сейчас играет» */
const dec = s => { const e = document.createElement("textarea"); e.innerHTML = s ?? ""; return e.value };
const enc = encodeURIComponent;
const WORDS_STOP = new Set("feat ft featuring prod remix edit flip vip bootleg official video audio lyric lyrics version original mix extended radio remaster remastered visualizer clip hd 4k with the a and x vs".split(" "));
const toks = s => (String(s).toLowerCase().normalize("NFKD").replace(/\p{M}+/gu, "").replace(/[^\p{L}\p{N}\s]/gu, " ").match(/[\p{L}\p{N}]+/gu) || []).filter(w => !WORDS_STOP.has(w));
const cleanTitle = s => String(s).replace(/\s*[\(\[\{][^\)\]\}]*[\)\]\}]/g, "").replace(/\s+(feat\.?|ft\.?|featuring)\s.*$/i, "").replace(/\s[-–—]\s*(radio|extended|original|remaster|live|official|lyric|video|audio|edit|remix|flip|bootleg).*$/i, "").replace(/\s*\|.*$/, "").replace(/\s+/g, " ").trim();

/* ---------- Genius ---------- */
function parseGenius(html) {
  const out = []; const re = /<div[^>]*data-lyrics-container="true"[^>]*>/g; let m;
  while ((m = re.exec(html))) {
    let i = m.index + m[0].length, depth = 1; const tag = /<(\/?)div\b/g; tag.lastIndex = i; let t;
    while ((t = tag.exec(html))) { depth += t[1] ? -1 : 1; if (!depth) break }
    out.push(html.slice(m.index + m[0].length, t ? t.index : undefined)); re.lastIndex = t ? t.index : re.lastIndex;
  }
  if (!out.length) return null;
  let s = out.join("\n").replace(/<div[^>]*data-exclude-from-offsets[^>]*>[\s\S]*?<\/div>/g, "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div)>/gi, "\n").replace(/<[^>]+>/g, "");
  s = dec(s).replace(/\r/g, "");
  const lines = s.split("\n").map(x => x.trim()).filter((x, i, a) => !(x === "" && (a[i - 1] === "" || i === 0)))
    .filter(x => !/^(\d*\s*Embed|You might also like|See .* Live|Get tickets.*)$/i.test(x));
  while (lines.length && lines.at(-1) === "") lines.pop();
  return lines.length ? lines : null;
}
const ytId = u => (/(?:v=|youtu\.be\/|embed\/)([\w-]{11})/.exec(u || "") || [])[1] || null;
const gScore = (hit, a, n) => {
  const tt = toks(cleanTitle(n)), ht = toks(cleanTitle(hit.title || "")), at = toks(a), hit_a = toks((hit.primary_artist?.name || "") + " " + (hit.full_title || ""));
  const inter = tt.filter(w => ht.includes(w)).length, jac = tt.length || ht.length ? inter / Math.max(tt.length, ht.length) : 0;
  const am = at.length ? at.filter(w => hit_a.includes(w)).length / at.length : .5;
  return jac * .68 + am * .32;
};
async function geniusSearch(q) {
  if (C.GENIUS_TOKEN) { const d = await J("GET", `https://api.genius.com/search?q=${enc(q)}`, { headers: { Authorization: "Bearer " + C.GENIUS_TOKEN } }); return (d.response.hits || []).filter(h => h.type === "song").map(h => h.result) }
  try { const d = await J("GET", `https://genius.com/api/search/multi?per_page=6&q=${enc(q)}`, { headers: { Accept: "application/json" } }); return (d.response.sections || []).flatMap(s => s.hits || []).filter(h => h.type === "song").map(h => h.result) }
  catch { const d = await J("GET", `https://genius.com/api/search/song?per_page=6&q=${enc(q)}`, { headers: { Accept: "application/json" } }); return (d.response.sections || []).flatMap(s => s.hits || []).map(h => h.result) }
}
function lyQuery(t) {
  let a = String(t.artist || "").trim(), n = cleanTitle(t.title);
  const m = n.match(/^(.+?)\s[-–—]\s(.+)$/);
  if (m) { if (toks(m[1]).join(" ") === toks(a).join(" ")) n = m[2]; else { a = m[1]; n = m[2] } }
  return { a, n };
}
async function geniusFetch(t) {
  const { a, n } = lyQuery(t), tries = [`${a} ${n}`, n, `${n} ${a.split(/[,&]/)[0]}`].filter((x, i, arr) => x.trim() && arr.indexOf(x) === i);
  let hit = null;
  for (const q of tries) {
    let hits = []; try { hits = await geniusSearch(q) } catch { continue }
    const best = hits.map(h => ({ h, s: gScore(h, a, n) })).sort((x, y) => y.s - x.s)[0];
    if (best && best.s >= .55) { hit = best.h; break }
  }
  if (!hit) return null;
  const page = hit.url ? req("GET", hit.url, { headers: { Accept: "text/html" } }) : Promise.resolve(null);
  const api = (C.GENIUS_TOKEN ? J("GET", `https://api.genius.com/songs/${hit.id}`, { headers: { Authorization: "Bearer " + C.GENIUS_TOKEN } }) : J("GET", `https://genius.com/api/songs/${hit.id}`, { headers: { Accept: "application/json" } })).catch(() => null);
  const [pg, sg] = await Promise.all([page.catch(() => null), api]);
  const lines = pg && pg.status === 200 ? parseGenius(pg.text) : null;
  const media = (sg?.response?.song?.media || []).filter(x => x.provider === "youtube"), clip = ytId((media.find(x => x.type === "video") || media[0])?.url) || ytId(sg?.response?.song?.youtube_url);
  if (!lines && !clip) return null;
  return { lines, clip, url: hit.url };
}

/* ---------- LRCLIB: синхронизированный текст для тайминга ---------- */
async function lrclibFetch(t) {
  const { a, n } = lyQuery(t), H = { headers: { "User-Agent": "EternumMusic/1.0" } }, B = "https://lrclib.net/api", want = (t.ms || 0) / 1000;
  const usable = x => !!x && !!(x.syncedLyrics || x.plainLyrics || x.instrumental);
  let d = null;
  try { d = await J("GET", `${B}/get?artist_name=${enc(a)}&track_name=${enc(n)}${want ? "&duration=" + Math.round(want) : ""}`, H) } catch { }
  if (!d || !d.syncedLyrics) {
    // В LRCLIB у одной песни бывает несколько версий (студия, радио-версия, видео). Берём ту, где есть тайминг и длительность ближе к нашему треку
    const pool = usable(d) ? [d] : [], nn = normL(n), a1 = a.split(/\s*(?:,|&|\bfeat\.?|\bft\.?|\bx\b|\band\b)\s*/i)[0] || a, at = new Set(toks(a + " " + a1));
    const okA = x => x === d || !x.artistName || toks(x.artistName).some(w => at.has(w));   // не берём текст другого исполнителя
    for (const u of [`${B}/search?track_name=${enc(n)}&artist_name=${enc(a)}`, `${B}/search?q=${enc(a + " " + n)}`, `${B}/search?track_name=${enc(n)}&artist_name=${enc(a1)}`, `${B}/search?q=${enc(n)}`]) {
      try { pool.push(...((await J("GET", u, H)) || [])) } catch { }
      if (pool.some(x => x.syncedLyrics)) break;
    }
    const cand = pool.filter(x => usable(x) && okA(x) && (x === d || simL(normL(cleanTitle(x.trackName || "")), nn) >= .6));
    cand.sort((x, y) => (!!y.syncedLyrics - !!x.syncedLyrics) || (want ? Math.abs((x.duration || 0) - want) - Math.abs((y.duration || 0) - want) : 0));
    d = cand[0] || null;
  }
  if (!d || d.instrumental) return d?.instrumental ? { instr: true } : null;
  const lrc = []; (d.syncedLyrics || "").split("\n").forEach(l => {
    const ts = [...l.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)]; if (!ts.length) return;   // у припева бывает несколько меток в одной строке
    const txt = l.replace(/\[\d+:\d+(?:\.\d+)?\]/g, "").replace(/<\d+:\d+(?:\.\d+)?>/g, "").trim();   // и пословные теги <00:12.30>
    ts.forEach(m => lrc.push({ t: (+m[1] * 60 + +m[2]) * 1000, l: txt }));
  });
  lrc.sort((x, y) => x.t - y.t);
  return { lrc, ref: (d.duration || 0) * 1000, plain: d.plainLyrics ? d.plainLyrics.split("\n").map(x => x.trim()) : null };
}

/* ---------- Склейка: текст Genius + время из LRCLIB (или равномерно по длине трека) ---------- */
const normL = s => toks(s).join(" ");
const simL = (a, b) => { if (a === b) return 1; const A = new Set(a.split(" ")), B = new Set(b.split(" ")); let n = 0; A.forEach(w => B.has(w) && n++); return n / Math.max(A.size, B.size, 1) };
function alignLines(g, lrc) {
  const L = lrc.map(x => ({ t: x.t, n: normL(x.l) })).filter(x => x.n), times = new Array(g.length).fill(null); let ptr = 0, hit = 0, real = 0;
  g.forEach((x, i) => {
    if (x.sec || !x.l) return; const n = normL(x.l); if (!n) return; real++;
    let best = -1, bs = -9;   // припев в LRCLIB может повторяться: из похожих строк берём ближайшую вперёд
    for (let j = ptr; j < Math.min(L.length, ptr + 30); j++) { const raw = simL(n, L[j].n); if (raw < .6) continue; const sc = raw - (j - ptr) * .003; if (sc > bs) { bs = sc; best = j } if (raw === 1) break }
    if (best >= 0) { times[i] = L[best].t; ptr = best + 1; hit++ }
  });
  if (!real) return null;
  const idx = g.map((x, i) => i).filter(i => times[i] != null);
  if (!idx.length) return null;
  g.forEach((x, i) => {
    if (times[i] != null || x.sec || !x.l) return;
    const p = [...idx].reverse().find(j => j < i), n = idx.find(j => j > i);
    if (p != null && n != null) times[i] = times[p] + (times[n] - times[p]) * (i - p) / (n - p);
    else if (p != null) times[i] = times[p] + 3500 * (i - p); else times[i] = Math.max(0, times[n] - 3500 * (n - i));
  });
  return { t: times, ratio: hit / real };
}
function buildLy(g, lr, t) {
  const clip = g?.clip || null, url = g?.url || null;
  if (g?.lines) {
    const lines = g.lines.map(l => /^\[.*\]$/.test(l) ? { l: l.slice(1, -1), sec: true } : { l });
    while (lines.length && lines[0].sec === undefined && !lines[0].l) lines.shift();
    const al = lr?.lrc?.length ? alignLines(lines, lr.lrc) : null;
    if (al && al.ratio >= .5) { lines.forEach((x, i) => x.t = al.t[i]); return { src: "Genius", url, lines, synced: true, clip, ref: lr.ref } }
    const real = lines.filter(x => !x.sec && x.l).length, lrcN = lr?.lrc?.filter(x => x.l).length || 0;
    if (lrcN && lrcN >= real * .7) return { src: "LRCLIB", url, lines: lr.lrc.map(x => ({ l: x.l, t: x.t })), synced: true, clip, ref: lr.ref };   // текст Genius не совпал с этой версией: берём текст LRCLIB, у него точный тайминг
    if (al && al.ratio >= .25) { lines.forEach((x, i) => x.t = al.t[i]); return { src: "Genius", url, lines, synced: true, clip, ref: lr.ref } }                      // совпала хотя бы часть строк: остальное по соседним
    return { src: "Genius", url, lines, synced: false, clip };
  }
  if (lr?.lrc?.length) return { src: "LRCLIB", lines: lr.lrc.map(x => ({ l: x.l, t: x.t })), synced: true, clip, ref: lr.ref };
  if (lr?.plain) return { src: "LRCLIB", lines: lr.plain.map(l => ({ l })), synced: false, clip };
  return { none: true, instr: !!lr?.instr, clip };
}
try { localStorage.removeItem("et-ly4") } catch { }   // старый кэш хранил и «примерные» тексты навсегда
const Ly = new Map(), LyStore = ld("et-ly5", {});
function getLyrics(t) {
  if (Ly.has(t.k)) return Ly.get(t.k);
  if (LyStore[t.k]) { const r = Promise.resolve(LyStore[t.k]); Ly.set(t.k, r); return r }
  const p = Promise.allSettled([geniusFetch(t), lrclibFetch(t)]).then(([g, l]) => {
    const r = buildLy(g.value || null, l.value || null, t);
    if (r.synced) { LyStore[t.k] = r; const ks = Object.keys(LyStore); if (ks.length > 150) delete LyStore[ks[0]]; sv("et-ly5", LyStore) }
    else { if (r.none) Ly.delete(t.k); else setTimeout(() => Ly.delete(t.k), 90000) }   // без точного тайминга пробуем снова через полторы минуты (мог быть сбой сети)
    return r;
  });
  Ly.set(t.k, p); return p;
}
/* Если точного тайминга нет: равномерно по длине трека, пропорционально длине строк */
function approxTimes(ly, durMs) {
  if (ly.synced || ly._ap === durMs) return; ly._ap = durMs;
  const rows = ly.lines.filter(x => !x.sec && x.l), total = rows.reduce((s, x) => s + x.l.length + 8, 0) || 1, s0 = durMs * .07, span = durMs * .86; let acc = 0;
  ly.lines.forEach(x => { if (x.sec || !x.l) return; x.t = s0 + acc / total * span; acc += x.l.length + 8 });
}

/* ---------- Клип: YouTube-ссылка из Genius, беззвучно и в такт аудио. Не нашёлся/не играет - показываем обложку ---------- */
const Clip = {
  p: null, id: null, ok: false, loading: null,
  api() { return this.loading ||= new Promise((ok, no) => { if (window.YT?.Player) return ok(); window.onYouTubeIframeAPIReady = ok; const s = document.createElement("script"); s.src = "https://www.youtube.com/iframe_api"; s.onerror = () => no(new Error("yt")); document.head.append(s) }) },
  async show(id) {
    this.hide(); if (!id) return; this.id = id;
    try { await this.api() } catch { return }
    if (this.id !== id || !$("#npclip")) return;
    $("#npclip").innerHTML = '<div id="npclipp"></div>';
    this.p = new YT.Player("npclipp", { videoId: id, width: "100%", height: "100%", playerVars: { autoplay: 1, controls: 0, mute: 1, modestbranding: 1, rel: 0, playsinline: 1, disablekb: 1, fs: 0, iv_load_policy: 3, origin: location.origin },
      events: {
        onReady: e => { e.target.mute(); this.seek(true) },
        onStateChange: e => { if (e.data === 1) { const d = e.target.getDuration() * 1000, td = Player.dur; if (td && d && Math.abs(d - td) / td > .3) return this.hide(); this.ok = true; $("#npclip")?.classList.add("on"); this.seek(true); if (!Player.playing) e.target.pauseVideo() } },
        onError: () => this.hide()
      } });
  },
  seek(force) {
    const p = this.p; if (!p || !p.getCurrentTime) return;
    try {
      const want = Player.pos / 1000, have = p.getCurrentTime();
      if (force || Math.abs(want - have) > 1.6) p.seekTo(want, true);
      const st = p.getPlayerState(); if (Player.playing && st !== 1 && st !== 3) p.playVideo(); else if (!Player.playing && st === 1) p.pauseVideo();
    } catch { }
  },
  hide() { this.id = null; this.ok = false; try { this.p?.destroy() } catch { } this.p = null; const c = $("#npclip"); if (c) { c.classList.remove("on"); c.innerHTML = "" } }
};
setInterval(() => { if (Clip.p && $("#np:not([hidden])")) Clip.seek() }, 1500);

/* ---------- Танцующий котик на экране «Текст». Без фона, каждый раз другой: окрас, танец, аксессуары.
   По умолчанию рисуется самим приложением (SVG, работает без интернета). Если в config.js вписан GIPHY_KEY, берётся случайный прозрачный стикер «dancing cat» с Giphy ---------- */
const catPick = a => a[Math.floor(Math.random() * a.length)];
const CAT_COATS = [["#ff9f43", "#ffe3bd", "#ff7f9c"], ["#4a4262", "#8a81a8", "#ff7f9c"], ["#a7b1c4", "#e8edf5", "#ff8fb0"], ["#fafafa", "#ffe6ef", "#ff8fb0"],
  ["#ff9ecb", "#ffd9ea", "#ff6fa5"], ["#74d6ff", "#d9f3ff", "#ff7f9c"], ["#c9a27a", "#f1dcc3", "#ff8fb0"], ["#b4f08a", "#effad9", "#ff7f9c"]];
const CAT_ACC = ["#ff3fb4", "#35e0ff", "#ffd23f", "#7cff6b", "#b57bff"];
const CAT_DANCES = [   // tp: темп (с), bob: прыжок (px), al/ar: углы рук, lg: ноги, hd: голова, tl: хвост, sw: покачивание корпуса (градусы)
  { tp: .6, bob: 8, al: [160, 115], ar: [-30, -65], lg: 9, hd: 7, tl: 18, sw: 3 },      // диско
  { tp: .9, bob: 5, al: [35, 70], ar: [-35, -70], lg: 5, hd: 10, tl: 25, sw: 6 },       // плавное покачивание
  { tp: .5, bob: 22, al: [150, 176], ar: [-150, -176], lg: 4, hd: 6, tl: 15, sw: 2 },   // прыжки с поднятыми лапами
  { tp: .38, bob: 6, al: [20, 50], ar: [-20, -50], lg: 7, hd: 20, tl: 10, sw: 2 },      // хедбэнг
  { tp: .45, bob: 9, al: [120, 175], ar: [-18, -30], lg: 8, hd: 9, tl: 20, sw: 3 },     // машет лапой
  { tp: .5, bob: 10, al: [60, 150], ar: [-150, -60], lg: 14, hd: 8, tl: 22, sw: 5 }     // шаффл
];
function catSvg() {
  const [c1, c2, c3] = catPick(CAT_COATS), ac = catPick(CAT_ACC), d = catPick(CAT_DANCES), head = catPick(["shades", "phones", "hat", "", "shades", "phones"]), bow = Math.random() < .5;
  const O = 'stroke="#1d1226" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"';
  const st = `--tp:${d.tp}s;--bob:${-d.bob}px;--al0:${d.al[0]}deg;--al1:${d.al[1]}deg;--ar0:${d.ar[0]}deg;--ar1:${d.ar[1]}deg;--lg:${d.lg}deg;--hd:${d.hd}deg;--tl:${d.tl}deg;--sw:${d.sw}deg`;
  const face = head === "shades" ? "" : `<ellipse cx="92" cy="110" rx="5.500" ry="7.500" fill="#1d1226"/><ellipse cx="128" cy="110" rx="5.500" ry="7.500" fill="#1d1226"/><circle cx="94" cy="107" r="2" fill="#fff"/><circle cx="130" cy="107" r="2" fill="#fff"/>`;
  const acc = head === "shades" ? `<rect x="73" y="100" width="33" height="19" rx="8" fill="#14101c" ${O} stroke-width="3"/><rect x="114" y="100" width="33" height="19" rx="8" fill="#14101c" ${O} stroke-width="3"/><path d="M106 108h8" stroke="#1d1226" stroke-width="3.500" fill="none"/><path d="M79 105l9 0" stroke="#fff" stroke-width="2" opacity=".5" stroke-linecap="round"/>`
    : head === "phones" ? `<path d="M60 112C57 46 163 46 160 112" fill="none" stroke="#1d1226" stroke-width="10" stroke-linecap="round"/><path d="M60 112C57 46 163 46 160 112" fill="none" stroke="${ac}" stroke-width="5" stroke-linecap="round"/><rect x="48" y="98" width="19" height="32" rx="8" fill="${ac}" ${O}/><rect x="153" y="98" width="19" height="32" rx="8" fill="${ac}" ${O}/>`
    : head === "hat" ? `<path d="M90 72L110 16L130 72Z" fill="${ac}" ${O}/><circle cx="110" cy="15" r="6" fill="#fff" ${O} stroke-width="3"/><path d="M96 56h28M102 40h16" stroke="#fff" stroke-width="3" opacity=".6" stroke-linecap="round"/>` : "";
  return `<svg class="cat" viewBox="0 0 220 300" style="${st}" aria-hidden="true">
  <ellipse cx="110" cy="294" rx="46" ry="6" fill="#000" opacity=".25"/>
  <g class="sw"><g class="bd">
   <g class="tl"><path d="M154 246C196 244 206 200 184 172" fill="none" stroke="#1d1226" stroke-width="20" stroke-linecap="round"/><path d="M154 246C196 244 206 200 184 172" fill="none" stroke="${c1}" stroke-width="12" stroke-linecap="round"/></g>
   <g class="lgl"><rect x="78" y="254" width="28" height="40" rx="14" fill="${c1}" ${O}/></g><g class="lgr"><rect x="114" y="254" width="28" height="40" rx="14" fill="${c1}" ${O}/></g>
   <ellipse cx="110" cy="212" rx="46" ry="52" fill="${c1}" ${O}/><ellipse cx="110" cy="222" rx="26" ry="35" fill="${c2}"/>
   ${bow ? `<path d="M110 168l-19-11v22zM110 168l19-11v22z" fill="${ac}" ${O} stroke-width="3"/><circle cx="110" cy="168" r="5" fill="${ac}" ${O} stroke-width="3"/>` : ""}
   <g class="al"><rect x="58" y="176" width="20" height="56" rx="10" fill="${c1}" ${O}/></g><g class="ar"><rect x="142" y="176" width="20" height="56" rx="10" fill="${c1}" ${O}/></g>
   <g class="hd">
    <path d="M70 92L62 50L100 76Z" fill="${c1}" ${O}/><path d="M150 92L158 50L120 76Z" fill="${c1}" ${O}/><path d="M73 84L68 62L89 76Z" fill="${c3}"/><path d="M147 84L152 62L131 76Z" fill="${c3}"/>
    <ellipse cx="110" cy="112" rx="54" ry="46" fill="${c1}" ${O}/><ellipse cx="110" cy="128" rx="24" ry="17" fill="${c2}" opacity=".85"/>
    ${face}<circle cx="78" cy="127" r="7" fill="${c3}" opacity=".55"/><circle cx="142" cy="127" r="7" fill="${c3}" opacity=".55"/>
    <path d="M105 120h10l-5 7z" fill="${c3}" stroke="#1d1226" stroke-width="2.500" stroke-linejoin="round"/>
    <path d="M110 127q-6 8-13 4M110 127q6 8 13 4" fill="none" stroke="#1d1226" stroke-width="2.800" stroke-linecap="round"/>
    <path d="M64 122l-26-5M64 128l-26 5M156 122l26-5M156 128l26 5" stroke="#1d1226" stroke-width="2.200" stroke-linecap="round" opacity=".7"/>
    ${acc}
   </g>
  </g></g></svg>`;
}
let catTok = 0, catLast = "";
/* Настоящие гифки котиков из папки cats/. Новую гифку: положи файл в ui/cats и допиши его имя сюда. Если в config.js есть GIPHY_KEY, часть котиков берётся с Giphy */
const CAT_GIFS = [
  "cats/cat-dancing-gif-dancing-cat.gif", "cats/cat-showercap-slyonicz.gif", "cats/cat-the-cat.gif",
  "cats/cat-white.gif", "cats/cats-cat.gif", "cats/kitten-one.gif",
  "cats/kittens-two.gif", "cats/kucing-joget-joget.gif", "cats/p111gmej-vibe-cat.gif",
  "cats/scuba-scuba-cat.gif"
];
async function catGif() {
  if (!C.GIPHY_KEY || Math.random() < .3) return null;
  try {
    const q = catPick(["dancing cat", "cat dance", "dancing kitten", "cat vibing", "cats dancing"]);
    const d = await J("GET", `https://api.giphy.com/v1/gifs/search?api_key=${enc(C.GIPHY_KEY)}&q=${enc(q)}&limit=40&rating=g&offset=${Math.floor(Math.random() * 120)}`);
    const g = catPick((d?.data || []).filter(x => x.images?.downsized_medium?.url || x.images?.fixed_width?.url));
    return g ? (g.images.downsized_medium?.url || g.images.fixed_width.url) : null;
  } catch { return null }
}
async function npCat() {
  const el = $("#npcat"); if (!el) return; const my = ++catTok;
  let url = await catGif();
  if (!url) { const pool = CAT_GIFS.filter(x => x !== catLast); url = catPick(pool.length ? pool : CAT_GIFS) }
  catLast = url;
  const im = new Image(); im.className = "catgif"; im.alt = ""; im.draggable = false;
  // карточка-рамка: гифку обрезает она (у самой анимированной картинки скруглённые углы при проигрывании «вылезают»)
  const card = document.createElement("div"); card.className = "catcard"; card.append(im);
  im.onload = () => { const e = $("#npcat"); if (my === catTok && e) { e.classList.remove("pz"); e.replaceChildren(card) } };
  im.onerror = () => { const e = $("#npcat"); if (my === catTok && e) e.innerHTML = catSvg() };   // не загрузилось: нарисованный котик
  im.src = url;
}
/* На паузе гифка замирает: рисуем текущий кадр на canvas поверх неё */
function catPause() {
  const c = document.getElementById("npcat"); if (!c) return; const paused = !Player.playing;
  if (c.classList.contains("pz") === paused) return; c.classList.toggle("pz", paused);
  const img = c.querySelector("img.catgif"); let cv = c.querySelector("canvas.catfz");
  if (!img) return;
  if (paused) { try { if (!cv) { cv = document.createElement("canvas"); cv.className = "catfz"; img.parentNode.append(cv) } cv.width = img.naturalWidth; cv.height = img.naturalHeight; cv.getContext("2d").drawImage(img, 0, 0) } catch { cv?.remove() } }
  else cv?.remove();
}
document.addEventListener("click", e => { if (e.target.closest("#npcat")) npCat() });   // клик: позвать другого котика

/* ---------- Экран «Сейчас играет» ---------- */
const NP = { open: false, key: null, ly: null, active: -1, word: -1, raf: 0, manual: 0, pend: false, adj: ld("et-adj", {}) };
function npToggle(on) {
  NP.open = on ?? !NP.open; const el = $("#np"); setTimeout(() => typeof dockYt === "function" && dockYt(), 30); el.hidden = !NP.open; document.body.classList.toggle("np-open", NP.open);
  $$('[data-a="lyr"]').forEach(b => b.classList.toggle("on", NP.open));
  if (NP.open) { NP.key = null; npRender(); npLoop() } else { cancelAnimationFrame(NP.raf); Clip.hide() }
}
function npRender() {
  const t = Player.t, el = $("#np"); if (!NP.open) return;
  if (!t) { el.innerHTML = `<button class="npx ib" data-a="lyr" aria-label="Закрыть">${ic("down", 22)}</button><div class="np-empty">Включи трек, и здесь появится текст</div>`; NP.key = null; return }
  if (NP.key === t.k) return; NP.key = t.k; NP.active = -1; NP.word = -1; NP.ly = null;
  el.innerHTML = `<div class="np-bg" style="${t.big || t.cover ? `background-image:url('${esc(t.big || t.cover)}')` : `background:hsl(${hueOf(t.title)} 60% 30%)`}"></div>
  <button class="npx ib" data-a="lyr" aria-label="Закрыть">${ic("down", 22)}</button>
  <div class="np-grid">
   <section class="np-left"><div class="np-card gl">
     <div class="np-media" style="${t.big || t.cover ? `--cover:url('${esc(t.big || t.cover)}')` : ''}">${cv(t.big || t.cover, t.title, "np-cv")}<div id="npclip"></div><span class="np-badge"><i></i>Сейчас играет</span></div>
     <div class="np-meta"><div class="np-tt"><b>${esc(t.title)}</b><small>${t.aid != null ? `<a data-artist="${esc(t.aid)}">${esc(t.artist)}</a>` : esc(t.artist)}</small></div>
       <button class="ib hb ${isLiked(t.k) ? "on" : ""}" data-like="${esc(t.k)}" aria-label="В любимое">${ic(isLiked(t.k) ? "heartf" : "heart", 20)}</button>
       <button class="ib" data-more="${esc(t.k)}" aria-label="Ещё">${ic("dots", 20)}</button></div>
     <div class="np-prog" data-seek><i id="npp"></i></div><div class="np-times"><span id="npt0">0:00</span><span id="npt1">${fmtMs(Player.dur)}</span></div>
     <div class="np-ctl" id="npctl"></div>
      <div class="np-vol">${ic("vol", 18)}<input type="range" id="npvol" min="0" max="100" value="${Player.vol}" aria-label="Громкость"></div>
   </div></section>
   <section class="np-right"><div class="np-ly" id="npl"><p class="np-note">Ищу текст…</p></div><div class="np-src"><span id="nps"></span><span id="npd"></span><span class="adj" title="Сдвиг текста относительно звука"> · сдвиг текста <button data-adj="-500" aria-label="Текст раньше">−</button><span id="adjv">${((NP.adj[t.k] || 0) / 1000).toFixed(1)} с</span><button data-adj="500" aria-label="Текст позже">+</button></span></div></section>
  </div>
  <div class="np-cat" id="npcat" title="Нажми, чтобы позвать другого котика"></div>`;
  npCtl(); npCat();
  const key = t.k; Clip.hide();
  getLyrics(t).then(ly => { if (NP.key !== key) return; NP.ly = ly; npLyrics(ly); if (ly.clip && Player.mode === "au") Clip.show(ly.clip) });
}
function npCtl() {
  const c = $("#npctl"); if (!c) return; const lk = Player.locked();
  c.innerHTML = `<button data-a="shuf" class="${Player.shuf ? "on" : ""}" ${lk ? "disabled" : ""} aria-label="Перемешать">${ic("shuf")}</button><button data-a="prev" ${lk ? "disabled" : ""} aria-label="Назад">${ic("prev", 24)}</button>
   <button class="pbig" data-a="pp" ${lk ? "disabled" : ""} aria-label="Играть/пауза">${ic(Player.playing ? "pause" : "play", 24)}</button><button data-a="next" ${lk ? "disabled" : ""} aria-label="Дальше">${ic("next", 24)}</button>
   <button data-a="rep" class="${Player.rep ? "on" : ""}" ${lk ? "disabled" : ""} aria-label="Повтор">${ic(Player.rep === 2 ? "rep1" : "rep")}</button>`;
}
/* Ссылка на страницу трека на Genius: прямая, если текст найден там, иначе поиск Genius по исполнителю и названию. Есть у каждого трека */
function genLink(ly) {
  const t = Player.t; let u = ly?.url;
  if (!u && t) { const q = lyQuery(t); u = "https://genius.com/search?q=" + enc((q.a + " " + q.n).trim()) }
  return u ? `<a data-ext="${esc(u)}">Открыть на Genius ↗</a>` : "";
}
function npLyrics(ly) {
  const box = $("#npl"), src = $("#nps"); if (!box) return;
  if (ly.none) { box.innerHTML = `<p class="np-note">${ly.instr ? "Это инструментальный трек." : "Текст для этого трека не нашёлся ни на Genius, ни в LRCLIB. У независимых артистов его часто нет."}</p>`; src.innerHTML = genLink(ly); return }
  approxTimes(ly, Player.dur || Player.t?.ms || 0);
  box.innerHTML = '<div class="np-pad"></div>' + ly.lines.map((x, i) => x.sec ? `<p class="sec" data-i="${i}">${esc(x.l)}</p>` : x.l ? `<p data-i="${i}">${esc(x.l)}</p>` : '<p class="gap"></p>').join("") + '<div class="np-pad"></div>';
  src.innerHTML = `Текст: ${esc(ly.src)}${ly.synced ? "" : " · тайминг примерный"} · ${genLink(ly)}`;
  box.onwheel = box.onpointerdown = () => { NP.manual = performance.now() };
  box.onclick = e => { const p = e.target.closest("p[data-i]"); if (!p || Player.locked()) return; const x = ly.lines[+p.dataset.i]; if (x?.t != null) Player.seek(x.t) };
  NP.active = -1; NP.word = -1;
}
/* Активная строка на 36% высоты. Считаем по реальным координатам, а не по offsetTop (он зависит от позиционирования родителя) */
function npScroll(cur) {
  const box = $("#npl"); if (!box || !cur) return;
  const top = box.scrollTop + cur.getBoundingClientRect().top - box.getBoundingClientRect().top - box.clientHeight * .36 + cur.offsetHeight / 2;
  box.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
}
/* Подсказка, если играет версия трека с другой длиной, чем та, под которую сделан тайминг */
function npVer(auto) {
  const el = $("#npd"), ly = NP.ly; if (!el) return; const d = ly?.synced && ly.ref && Player.dur ? Player.dur - ly.ref : 0;
  el.textContent = !auto && Math.abs(d) > 2500 ? ` · версия на ${Math.abs(d / 1000).toFixed(0)} с ${d > 0 ? "длиннее" : "короче"}, при сдвиге поправь кнопками` : auto ? ` · сдвиг ${(auto / 1000).toFixed(0)} с подобран сам` : "";
}
function npLoop() {
  cancelAnimationFrame(NP.raf);
  const step = () => { if (!NP.open) return; catPause(); npFrame(); NP.raf = requestAnimationFrame(step) };
  NP.raf = requestAnimationFrame(step);
}
function npFrame() {
  const ly = NP.ly; if (!ly || ly.none) return;
  if (!ly.synced && ly._ap !== (Player.dur || 0) && Player.dur) { approxTimes(ly, Player.dur) }
  let auto = 0; if (Player.mode === "yt" && Player.clipMode && ly.synced && ly.ref) { const d = Player.dur - ly.ref; if (d > 1500 && d <= 40000) auto = d }   // клип длиннее студийной версии: вступление
  const ms = Player.pos + 120 - auto - (NP.adj[NP.key] || 0), L = ly.lines; let k = -1;
  for (let i = 0; i < L.length; i++) { if (L[i].sec || L[i].t == null) continue; if (L[i].t <= ms) k = i; else break }
  const box = $("#npl"); if (!box) return;
  if (k !== NP.active) {
    NP.active = k; NP.word = -1;
    const ps = box.children; // [pad, p..., pad]
    for (let i = 0; i < L.length; i++) {
      const p = ps[i + 1]; if (!p) break; const d = k < 0 ? 9 : Math.abs(i - k);
      const cls = i === k ? "on" : d <= 1 ? "n1" : d <= 3 ? "n2" : "n3"; if (p.dataset.c !== cls) { p.dataset.c = cls; p.className = (L[i].sec ? "sec " : L[i].l ? "" : "gap ") + cls; if (i !== k && p.dataset.w) { p.textContent = L[i].l; delete p.dataset.w } }
    }
    const cur = k >= 0 ? ps[k + 1] : null;
    if (cur) {
      const nxt = L.slice(k + 1).find(x => x.t != null && !x.sec), end = nxt ? nxt.t : (L[k].t + 4500), words = L[k].l.split(/(\s+)/);
      cur.innerHTML = words.map(w => /\S/.test(w) ? `<span class="w">${esc(w)}</span>` : w).join(""); cur.dataset.w = "1";
      const real = [...cur.querySelectorAll(".w")], tot = real.reduce((s, w) => s + w.textContent.length + 2, 0) || 1; let acc = 0;
      real.forEach(w => { w._t = L[k].t + (end - L[k].t) * Math.min(.92, acc / tot); acc += w.textContent.length + 2 });
      cur._w = real;
      if (performance.now() - NP.manual > 3500) npScroll(cur); else NP.pend = true;
      npVer(auto);
    }
  }
  if (NP.pend && k >= 0 && performance.now() - NP.manual > 3500) { NP.pend = false; npScroll(box.children[k + 1]) }
  const cur = k >= 0 ? box.children[k + 1] : null;
  if (cur?._w) { let wi = -1; for (let i = 0; i < cur._w.length; i++) if (cur._w[i]._t <= ms) wi = i; if (wi !== NP.word) { NP.word = wi; cur._w.forEach((w, i) => w.classList.toggle("d", i <= wi)) } }
}
