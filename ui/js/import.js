/* Eternum Music: перенос плейлистов из Spotify и SoundCloud по ссылке.
   Ключи, Premium и подписки не нужны: плейлист должен быть открытым (доступным по ссылке).
   Spotify: читаем открытую страницу плейлиста (до 100 треков). SoundCloud: официальный виджет SoundCloud отдаёт список треков.
   Сам звук для перенесённых треков ищется в момент запуска (resolver.js), как у чартов. */
const IMP = { busy: {}, log: [], vals: {} };
const IMP_SVC = {
  spotify: { name: "Spotify", color: "#1db954", ph: "https://open.spotify.com/playlist/…", hint: "Открытый плейлист или альбом: «Поделиться» → «Копировать ссылку». Можно вставить сразу несколько ссылок" },
  soundcloud: { name: "SoundCloud", color: "#ff5500", ph: "https://soundcloud.com/…/sets/…", hint: "Открытый плейлист или трек: «Share» → «Copy link». Можно вставить сразу несколько ссылок" }
};

const impLogHtml = () => IMP.log.slice(0, 12).map(e => e.err
  ? `<div class="set gl"><span><b>${esc(e.name)}</b><br><small class="mut">Не получилось: ${esc(e.err)}</small></span></div>`
  : `<div class="set gl"><span><b>${esc(e.name)}</b><br><small class="mut">Перенесено: ${plu(e.n)}${e.note ? ". " + esc(e.note) : ""}</small></span><button class="pbtn off" data-pl="${esc(e.id)}">Открыть</button></div>`).join("");
const importInner = () => Object.entries(IMP_SVC).map(([n, s]) => `<div class="set gl impr"><span class="impl"><i class="dot" style="background:${s.color}"></i><span><b>${s.name}</b><br><small class="mut">${s.hint}</small></span></span>
  <span class="imp"><input type="text" class="lnk" id="imp-${n}" placeholder="${esc(s.ph)}" spellcheck="false" value="${esc(IMP.vals[n] || "")}" ${IMP.busy[n] ? "disabled" : ""}><button class="pbtn" data-imp="${n}" ${IMP.busy[n] ? "disabled" : ""}>${IMP.busy[n] ? "Переношу…" : "Перенести"}</button></span></div>`).join("") + impLogHtml();
const importHtml = () => `<div id="imp-box">${importInner()}</div>`;
function impRefresh() {
  const box = $("#imp-box"); if (!box) return;
  for (const n in IMP_SVC) { const i = $("#imp-" + n); if (i) IMP.vals[n] = i.value }
  box.innerHTML = importInner();
}

const impFind = (o, f, d = 0) => {
  if (!o || typeof o !== "object" || d > 14) return null;
  if (!Array.isArray(o) && f(o)) return o;
  for (const v of Object.values(o)) { const r = impFind(v, f, d + 1); if (r) return r }
  return null;
};
const impClean = s => String(s || "").replace(/[\u00a0\u200b]/g, " ").replace(/\s+/g, " ").trim();

/* ---------- Spotify ---------- */
async function spImport(url) {
  const m = url.match(/open\.spotify\.com\/(?:intl-[a-z-]+\/)?(playlist|album)\/([A-Za-z0-9]{10,30})/i);
  if (!m) throw new Error("это не ссылка на плейлист или альбом Spotify");
  const r = await req("GET", `https://open.spotify.com/embed/${m[1].toLowerCase()}/${m[2]}`, { headers: { "Accept-Language": "en-US,en;q=0.9" } });
  if (r.status === 404 || r.status === 403) throw new Error("плейлист закрыт или не найден. Сделай его открытым в Spotify");
  if (r.status >= 400) throw new Error("Spotify ответил ошибкой " + r.status);
  const nd = r.text.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!nd) throw new Error("Spotify изменил страницу, перенос по ссылке не сработал");
  let data; try { data = JSON.parse(nd[1]) } catch { throw new Error("не удалось прочитать данные Spotify") }
  const ent = impFind(data, o => Array.isArray(o.trackList));
  if (!ent || !ent.trackList.length) throw new Error("в ссылке не нашлось треков");
  const tracks = [], seen = new Set();
  for (const t of ent.trackList) {
    const id = String(t.uri || "").split(":")[2], title = impClean(t.title);
    if (!id || !title || seen.has(id)) continue; seen.add(id);
    const tr = { k: "sp:" + id, src: "spotify", uri: null, title, artist: impClean(t.subtitle), ms: +t.duration || 0 };
    reg(tr); tracks.push(tr);
  }
  if (!tracks.length) throw new Error("в ссылке не нашлось треков");
  const src = (ent.coverArt?.sources || ent.images || []).slice().sort((a, b) => (b.width || 0) - (a.width || 0))[0];
  return { name: impClean(ent.name || ent.title) || "Плейлист Spotify", tracks, cover: okImg(src?.url),
    note: tracks.length >= 100 ? "Spotify отдаёт по ссылке не больше 100 треков" : "" };
}

/* ---------- SoundCloud ---------- */
async function scImport(url) {
  if (!/^https?:\/\/(www\.|m\.|on\.)?soundcloud\.com\//i.test(url)) throw new Error("это не ссылка SoundCloud");
  if (/^https?:\/\/(www\.|m\.)?soundcloud\.com\/[^/?#]+\/?(\?.*)?$/i.test(url)) throw new Error("нужна ссылка на плейлист (…/sets/…) или трек, а не на профиль");
  if (!window.SC) await loadScript("https://w.soundcloud.com/player/api.js");
  const f = document.createElement("iframe");
  f.style.cssText = "position:fixed;left:-9999px;top:0;width:300px;height:166px;border:0";
  f.src = "https://w.soundcloud.com/player/?visual=false&auto_play=false&url=" + encodeURIComponent(url);
  document.body.append(f);
  let sounds;
  try {
    const w = SC.Widget(f);
    sounds = await new Promise((ok, no) => {
      const to = setTimeout(() => no(new Error("SoundCloud не ответил. Нужна ссылка на открытый плейлист или трек")), 25000);
      w.bind(SC.Widget.Events.READY, () => w.getSounds(s => { clearTimeout(to); ok(s || []) }));
      w.bind(SC.Widget.Events.ERROR, () => { clearTimeout(to); no(new Error("SoundCloud не открыл ссылку")) });
    });
  } finally { f.remove() }
  let name = "Плейлист SoundCloud", cover;
  try {
    const o = JSON.parse((await req("GET", "https://soundcloud.com/oembed?format=json&url=" + encodeURIComponent(url))).text);
    name = impClean(o.title).replace(/\s+by\s+[^]+$/i, "").trim() || name; cover = okImg(o.thumbnail_url);
  } catch { }
  const tracks = [], seen = new Set();
  for (const s of sounds) {
    if (!s || !s.id || !s.title || seen.has(s.id)) continue; seen.add(s.id);
    let title = impClean(s.title), artist = impClean(s.user?.username);
    const p = title.match(/^(.{2,60}?)\s+[-–—]\s+(.+)$/);   // «Исполнитель - Название»: настоящий исполнитель в названии, а не загрузивший
    if (p) { artist = p[1]; title = p[2] }
    const art = (s.artwork_url || s.user?.avatar_url || "").replace("-large", "-t300x300");
    const tr = { k: "sc:" + s.id, src: "soundcloud", uri: null, title, artist, ms: +s.duration || 0, cover: okImg(art), big: okImg(art.replace("-t300x300", "-t500x500")) };
    reg(tr); tracks.push(tr);
  }
  if (!tracks.length) throw new Error("в ссылке не нашлось треков");
  return { name, tracks, cover, note: "" };
}

/* ---------- Запуск переноса ---------- */
async function impRun(n) {
  if (IMP.busy[n]) return;
  const inp = $("#imp-" + n), urls = [...new Set((inp?.value.match(/https?:\/\/[^\s"'<>]+/g) || []).map(u => u.replace(/[),.;]+$/, "")))];
  if (!urls.length) return toast("Вставь ссылку на плейлист " + IMP_SVC[n].name);
  if (!Sess) return toast("Сначала войди в аккаунт");
  IMP.busy[n] = true; IMP.vals[n] = inp.value; impRefresh();
  let done = 0;
  for (const url of urls) {
    try {
      const key = url.split(/[?#]/)[0].replace(/\/+$/, ""), old = ME.pls.find(p => (p.desc || "").endsWith(": " + key));
      if (old && !await confirmBox(`Плейлист «${old.name}» уже переносили. Перенести ещё раз?`, "Перенести")) continue;
      const r = await (n === "spotify" ? spImport(url) : scImport(url));
      const pl = await plCreate(r.name, { tracks: r.tracks, desc: `Перенесено из ${IMP_SVC[n].name}: ${key}`.slice(0, 300) });
      if (r.cover) { try { await plUpdate(pl, { cover: r.cover }) } catch { } }
      IMP.log.unshift({ name: pl.name, n: r.tracks.length, id: pl.id, note: r.note }); done++;
    } catch (e) {
      IMP.log.unshift({ name: IMP_SVC[n].name + ": " + (url.length > 56 ? url.slice(0, 56) + "…" : url), err: e.message });
    }
  }
  IMP.busy[n] = false; if (done) IMP.vals[n] = ""; impRefresh();
  if (done) toast(done === 1 ? "Плейлист перенесён. Он появился в «Плейлистах»" : `Перенесено плейлистов: ${done}`);
}
document.addEventListener("click", e => { const b = e.target.closest("[data-imp]"); if (b) impRun(b.dataset.imp) });
document.addEventListener("keydown", e => { if (e.key === "Enter" && e.target.id?.startsWith("imp-")) impRun(e.target.id.slice(4)) });
