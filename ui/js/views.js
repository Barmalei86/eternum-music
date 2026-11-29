/* Eternum Music: страницы и интерфейс */
const S = { route: "home", param: null, stack: [], theme: ld("et-theme", "glass"), glass: ld("et-glass", 55), sq: "", stab: "tracks", lib: "likes", tk: 0, user: { nick: "Гость", email: "" }, fq: "", plays: 0 };
const THEMES = [["glass", "Стекло", "170 175 200"], ["violet", "Фиолет", "150 90 245"], ["blue", "Синий", "70 140 255"], ["rose", "Розовый", "245 95 160"],
  ["emerald", "Изумруд", "60 200 140"], ["crimson", "Алый", "240 70 80"], ["amber", "Янтарь", "250 170 50"], ["gta", "Майами", "255 79 160"],
  ["ocean", "Океан", "40 195 215"], ["sunset", "Закат", "255 118 72"], ["lime", "Лайм", "110 180 45"], ["indigo", "Индиго", "105 110 255"], ["graphite", "Графит", "165 170 190"], ["mocha", "Мокко", "205 148 98"]];
const NAV = [["home", "Главная", "home"], ["search", "Поиск", "search"], ["library", "Библиотека", "lib"], ["playlists", "Плейлисты", "music"], ["dj", "DJ-пульт", "disc"], ["friends", "Друзья", "users"]];
const ui = {};
const nick = () => ME.profile?.nick || S.user.nick;
const ago = ms => { const m = Math.round((Date.now() - ms) / 60000); return m < 1 ? "только что" : m < 60 ? m + " мин назад" : m < 1440 ? Math.round(m / 60) + " ч назад" : Math.round(m / 1440) + " дн назад" };

/* ---------- навигация ---------- */
function go(r, p, push = true) { if (push && (S.route !== r || S.param !== p)) S.stack.push([S.route, S.param]); S.route = r; S.param = p ?? null; render() }
function back() { const p = S.stack.pop(); if (p) { S.route = p[0]; S.param = p[1]; render() } }
function applyGlass() { document.documentElement.style.setProperty("--ga", (0.03 + S.glass / 100 * 0.15).toFixed(3)) }

/* ---------- списки треков: порциями, чтобы прокрутка не лагала ---------- */
const CH = 50, ListOpts = {};
const listKeys = id => Lists[id] || PL.get(id)?.tr || [];
const aidOf = key => String(key).startsWith("dz:") ? String(key) : String(key).slice(3);
const artistLink = t => t.src === "mix" ? esc(t.artist) : t.aid != null ? `<a data-do="artist:${esc(t.aid)}">${esc(t.artist)}</a>` : t.artist ? `<a data-do="aname:${esc(t.artist)}">${esc(t.artist)}</a>` : "";
function row(k, listId, i, o = {}) {
  const t = Tk.get(k); if (!t) return "";
  if (!t.cover) needCover(t);
  return `<div class="tr${Player.cur === k ? " cur" : ""}" data-k="${esc(k)}" data-list="${esc(listId)}"${o.drag ? ' draggable="true"' : ""}>${o.num ? `<span class="no">${i + 1}</span>` : ""}${cv(t.cover, t.title)}
   <span class="t"><b>${esc(t.title)}</b><small>${artistLink(t)}</small></span><button class="hb${isLiked(k) ? " on" : ""}" data-like="${esc(k)}" aria-label="В любимое">${ic(isLiked(k) ? "heartf" : "heart", 18)}</button>
   <time>${t.ms ? fmtMs(t.ms) : ""}</time><button class="mb" data-more="${esc(k)}" aria-label="Ещё">${ic("dots", 18)}</button></div>`;
}
function rowsHtml(id, from, to) { const o = ListOpts[id] || {}, ks = listKeys(id); let h = ""; for (let i = from; i < Math.min(to, ks.length); i++) h += row(ks[i], id, i, o); return h }
function listHtml(id, keys, o = {}, cls = "") {
  Lists[id] = keys; ListOpts[id] = o;
  return `<div class="list ${cls}" data-list="${esc(id)}">${rowsHtml(id, 0, CH)}</div>${keys.length > CH ? `<div class="more" data-more-list="${esc(id)}" data-from="${CH}"></div>` : ""}`;
}
const io = new IntersectionObserver(es => es.forEach(e => {
  if (!e.isIntersecting) return; const s = e.target, id = s.dataset.moreList, from = +s.dataset.from, list = $(`.list[data-list="${CSS.escape(id)}"]`);
  if (!list) return io.unobserve(s); list.insertAdjacentHTML("beforeend", rowsHtml(id, from, from + CH)); s.dataset.from = from + CH;
  if (from + CH >= listKeys(id).length) { io.unobserve(s); s.remove() }
}), { root: null, rootMargin: "800px" });
const watchMore = () => $$(".more").forEach(m => io.observe(m));

/* Подборки по группам: на главной и в «Плейлистах». В длинных группах сначала 12 карточек и кнопка «Показать все» */
const GOPEN = new Set();
function catGroups(ids, head = "h2") {
  const pls = ids.map(id => PL.get(id)).filter(Boolean);
  return GRPS.map(([g, sub]) => {
    const l = pls.filter(p => p.grp === g); if (!l.length) return "";
    const open = GOPEN.has(g) || l.length <= 12;
    return `<section class="cgrp"><${head} class="gt">${esc(g)}<small>${esc(sub)}</small></${head}><div class="grid">${(open ? l : l.slice(0, 12)).map(pcard).join("")}</div>${open ? (l.length > 12 ? `<button class="pbtn off gmore" data-do="gmore:${esc(g)}">Свернуть</button>` : "") : `<button class="pbtn off gmore" data-do="gmore:${esc(g)}">Показать все: ${l.length}</button>`}</section>`;
  }).join("");
}
/* ---------- карточки ---------- */
const plSub = p => p.kind === "mine" ? `Плейлист · ${plu(p.tr.length)}${p.pub ? "" : " · закрытый"}` : p.kind === "mix" || p.kind === "cat" ? esc(p.desc || "") : `${p.by ? esc(p.by) + " · " : ""}${plu(p.count ?? p.tr.length)}`;
const pcard = p => p ? `<button class="card gl" data-pl="${esc(p.id)}">${plCv(p)}<b>${esc(p.name)}</b><small>${plSub(p)}</small><span class="pl">${ic("play")}</span></button>` : "";
const acard = a => `<button class="card gl rnd" data-do="artist:${esc(a.aid)}">${cv(a.img, a.name, "av")}<b>${esc(a.name)}</b><small>${a.tracks ? plu(a.tracks) : ""}${a.followers ? (a.tracks ? " · " : "") + a.followers + " подп." : ""}</small></button>`;
const skel = n => '<div class="sk"></div>'.repeat(n);
function likesPl() { return { id: "likes", kind: "likes", name: "Любимые треки", desc: "Всё, что ты отметил сердцем", tr: [...ME.likes.keys()].filter(k => Tk.has(k) || (reg(ME.likes.get(k)), true)), loaded: true } }
function histPl() { const seen = new Set(), tr = []; ME.hist.forEach(e => { if (!seen.has(e.k)) { seen.add(e.k); reg(e.t); tr.push(e.k) } }); return { id: "history", kind: "hist", name: "Недавно прослушанное", desc: "", tr: tr.slice(0, 200), loaded: true } }
function plById(id) { if (id === "likes") { const p = likesPl(); PL.set("likes", p); return p } if (id === "history") { const p = histPl(); PL.set("history", p); return p } return PL.get(id) }
/* ---------- Недавние плейлисты (сайдбар) ---------- */
const REC_N = 7, RECK = ["audius", "deezer", "public"];
const recLoad = () => ld(uk("et-recpl"), []);
function recNote(id) {
  const p = id && id !== "history" ? plById(id) : null; if (!p) return;
  const own = p.kind === "mine" || p.kind === "likes", snap = { id: p.id, kind: p.kind, raw: p.raw, rid: p.rid, name: p.name, desc: p.desc, by: p.by, count: p.count ?? p.tr?.length, cover: !own && typeof p.cover === "string" && p.cover.length < 600 ? p.cover : null };
  sv(uk("et-recpl"), [snap, ...recLoad().filter(x => x.id !== id)].slice(0, REC_N)); recFill();
}
function recFill() {
  const el = $("#recw"); if (!el) return;
  const list = recLoad().map(x => {
    let p = x.id === "likes" ? plById("likes") : PL.get(x.id);
    if (!p && RECK.includes(x.kind)) { p = { ...x, tr: [], loaded: false }; PL.set(x.id, p) }
    return p && (p.kind === "mine" ? ME.pls.some(m => m.id === p.id) : true) ? { p, x } : null;
  }).filter(Boolean);
  el.hidden = !list.length;
  el.innerHTML = list.length ? `<div class="rect">Недавние плейлисты</div>` + list.map(({ p, x }) => `<button class="rec${S.route === "playlist" && S.param === p.id ? " on" : ""}" data-pl="${esc(p.id)}" title="${esc(p.name)}">${p.cover || !p.tr?.length ? cv(p.cover || x.cover, p.name) : plCv(p)}<span>${esc(p.name)}</span></button>`).join("") : "";
}
function personRow(p) {
  const st = friendState(p.id), lt = p.last_track && Date.now() - (p.last_track.at || 0) < 300000 && isOnline(p) ? p.last_track : null;
  const btn = st === "friend" ? `<button class="pbtn off" data-do="jam:${p.id}">${ic("users", 14)} Слушать вместе</button>` : st === "incoming" ? `<button class="pbtn" data-do="fok:${p.id}">Принять</button><button class="pbtn off" data-do="fno:${p.id}">Отклонить</button>`
    : st === "outgoing" ? `<button class="pbtn off" data-do="fcancel:${p.id}">Отменить запрос</button>` : `<button class="pbtn" data-do="fadd:${p.id}">${ic("plus", 14)} Добавить</button>`;
  return `<div class="pp gl"><button data-do="user:${p.id}">${avatar(p)}</button><span class="t"><b title="${esc(p.nick)}">${isOnline(p) ? '<i class="on-dot"></i>' : ""}${esc(p.nick)}</b><small>${lt ? "слушает: " + esc(lt.title) + " — " + esc(lt.artist) : esc((p.bio || "").slice(0, 60))}</small></span><span class="btns">${btn}</span></div>`;
}

/* ---------- страницы ---------- */
/* Вторая строка приветствия: выбирается один раз при запуске приложения, не повторяет прошлую. Часть фраз зависит от времени суток */
const GREET_ANY = ["Слушай музыку.", "Что включим сегодня?", "Настрой свою волну.", "Звук на полную.", "Найди трек, который зацепит.", "Музыка уже ждёт.", "Пусть сегодня играет хорошее.",
  "Твои плейлисты скучали.", "Поймай настроение.", "Врубай и забудь обо всём.", "Какой сегодня ритм?", "Саундтрек к твоему дню.", "Тишина закончилась.", "Давай найдём что-нибудь новое.", "Погнали в музыку."];
const GREET_BY = { m: ["Чем разбудим этот день?", "Бодрое утро начинается с музыки."], d: ["Дневной заряд музыкой.", "Время для хорошего звука."], e: ["Вечер просит хорошего трека.", "Расслабься под музыку."], n: ["Ночные треки уже ждут.", "Не спится? Включи музыку."] };
const GREET = (() => {
  const h = new Date().getHours(), part = h >= 5 && h < 11 ? "m" : h < 17 ? "d" : h < 23 ? "e" : "n";
  const pool = [...GREET_ANY, ...GREET_BY[part]], last = ld("et-greet", ""), fresh = pool.filter(x => x !== last), pick = fresh[Math.floor(Math.random() * fresh.length)];
  sv("et-greet", pick); return pick;
})();
const V = {
  home: () => `<h1>Привет, <i class="hn" id="hnick">${esc(nick())}</i><span>${esc(GREET)}</span></h1>
    <label class="search gl">${ic("search")}<input id="q" placeholder="Поиск треков, исполнителей..." autocomplete="off"><kbd>Ctrl + K</kbd></label>
    <div id="frnow"></div>
    <h2>Рекомендации<small>Миксы дня: подбираются по тому, что ты слушаешь</small></h2><div class="grid" id="mixes">${skel(4)}</div>
    <h2>Популярное сейчас<a id="popall" data-pl="cat:dz:0">Смотреть всё</a></h2><div id="pop"></div>
    <h2>Подборки<small>Самое популярное, полные треки</small></h2><div id="cats"><div class="grid">${skel(6)}</div></div>
    <div id="trpl"></div><div id="charts"></div>`,
  search: () => `<h1>Поиск</h1><label class="search gl">${ic("search")}<input id="q2" value="${esc(S.sq)}" placeholder="Трек, исполнитель или плейлист…" autocomplete="off"></label>
    <div class="seg gl">${[["tracks", "Треки"], ["playlists", "Плейлисты"], ["artists", "Артисты"]].map(t => `<button class="${S.stab === t[0] ? "on" : ""}" data-do="stab:${t[0]}">${t[1]}</button>`).join("")}</div><div id="res"></div>`,
  library: () => `<h1>Библиотека</h1><div class="seg gl">${[["likes", "Любимые"], ["artists", "Артисты"], ["history", "История"]].map(t => `<button class="${S.lib === t[0] ? "on" : ""}" data-do="lib:${t[0]}">${t[1]}</button>`).join("")}</div><div id="libc"></div>`,
  playlists: () => `<h1>Плейлисты</h1><div class="acts" style="margin:-8px 0 8px"><button class="pbtn" data-do="newpl">${ic("plus", 16)} Создать плейлист</button><button class="pbtn off" data-do="findpl">${ic("search", 16)} Найти плейлисты</button></div>
    <h2 style="margin-top:20px">Мои плейлисты</h2><div class="grid" id="mypl"></div><h2>Миксы дня</h2><div class="grid" id="mixpl"></div><h2>Подборки</h2><div id="catpl"></div><h2>Популярные плейлисты<small>Deezer, саундтреки и Audius</small></h2><div class="grid" id="poppl"></div>`,
  playlist: () => {
    const p = plById(S.param); if (!p) return '<p class="mut" style="margin-top:30px">Плейлист не найден</p>';
    if (!p.loaded) return `<div class="spin"></div>`;
    const own = p.kind === "mine", ms = p.tr.reduce((s, k) => s + (Tk.get(k)?.ms || 0), 0), lab = { mine: "Плейлист", mix: "Микс дня", cat: "Подборка", audius: "Плейлист Audius", public: "Открытый плейлист", likes: "Подборка", hist: "История" }[p.kind];
    const by = p.kind === "public" ? ME.prof.get(p.owner)?.nick : p.by;
    return `<div class="head"><span class="${own ? "edit" : ""}" ${own ? 'data-do="editpl"' : ""}>${plCv(p, own ? "edit" : "")}</span><div class="hi"><small class="k">${lab}${own && !p.pub ? " · закрытый" : ""}</small><h1>${esc(p.name)}</h1>
      ${p.desc ? `<p>${esc(p.desc)}</p>` : ""}<p style="margin-top:6px">${by ? esc(by) + " · " : ""}${plu(p.tr.length)}${ms ? ", " + Math.round(ms / 60000) + " мин" : ""}</p>
      <div class="acts"><button class="pbig" data-do="playpl" aria-label="Слушать">${ic("play", 22)}</button><button class="sq" data-do="shufpl" aria-label="Перемешать">${ic("shuf")}</button>
        ${own ? `<button class="sq" data-do="editpl" aria-label="Изменить">${ic("edit")}</button><button class="chip ${p.pub ? "on" : ""}" data-do="pubpl">${ic(p.pub ? "globe" : "lock")} ${p.pub ? "Открытый" : "Закрытый"}</button><button class="sq" data-do="delpl" aria-label="Удалить">${ic("trash")}</button>`
          : (p.kind !== "likes" && p.kind !== "hist" ? `<button class="chip" data-do="savepl">${ic("plus")} Сохранить себе</button>` : "")}
        ${Jam.active() ? `<button class="chip" data-do="jamq">${ic("users")} В сессию</button>` : ""}</div></div></div>
      <div id="pl-list">${p.tr.length ? listHtml(p.id, p.tr, { num: true, drag: own }) : '<p class="mut">Пока пусто.</p>'}</div>
      ${own ? `<div class="addbox gl"><h3>Давай найдём, что добавить</h3><label class="search gl">${ic("search")}<input id="padd" placeholder="Название трека или исполнитель…" autocomplete="off"></label><div id="padd-res" style="margin-top:8px"></div></div>` : ""}`;
  },
  friends: () => { const tabs = `<div class="seg gl">${[["friends", "Друзья"], ["top", "Таблица лидеров"]].map(t => `<button class="${(S.ftab || "friends") === t[0] ? "on" : ""}" data-do="ftab:${t[0]}">${t[1]}</button>`).join("")}</div>`;
    return S.ftab === "top" ? `<h1>Друзья</h1>${tabs}<div class="seg gl" style="margin-left:8px">${[["friends", "Среди друзей"], ["all", "Все пользователи"]].map(t => `<button class="${(S.lbs || "friends") === t[0] ? "on" : ""}" data-do="lbs:${t[0]}">${t[1]}</button>`).join("")}</div><p class="mut" style="margin:-4px 0 14px">Кто больше всех слушает музыку в Eternum</p><div id="lb"></div>`
      : `<h1>Друзья</h1>${tabs}<label class="search gl">${ic("search")}<input id="fq" value="${esc(S.fq)}" placeholder="Найти человека по нику…" autocomplete="off"></label><div id="fres"></div><div id="flist"></div>` },
  dj: () => DJ.view(),
  profile: () => `<div id="prof">${'<div class="spin"></div>'}</div>`,
  artist: () => `<div id="art"><div class="spin"></div></div>`,
  settings: () => `<h1>Настройки</h1><h2 style="margin-top:0">Цвет приложения</h2>
    <div class="themes">${THEMES.map(t => `<button class="th gl ${S.theme === t[0] ? "on" : ""}" style="--c:${t[2]}" data-theme="${t[0]}"><i></i><b>${t[1]}</b></button>`).join("")}</div>
    <h2>Стекло</h2><div class="set gl"><span>Прозрачность интерфейса<br><small class="mut">Больше значение, больше стекла</small></span><input type="range" id="glass" min="0" max="100" value="${S.glass}"></div>
    <h2>Перенос плейлистов</h2>${importHtml()}
    <h2>Приложение</h2>${[["autostart", "Запускать вместе с Windows"], ["tray", "Сворачивать в трей", true], ["discord", "Показывать в Discord, что я слушаю", true]].map(x => `<div class="set gl"><span>${x[1]}</span><button class="sw ${ld("et-" + x[0], !!x[2]) ? "on" : ""}" data-tg="${x[0]}" role="switch" aria-label="${x[1].replace(/<.*$/, "")}"></button></div>`).join("")}
    <div class="set gl"><span>Eternum Music ${APP_VERSION}<br><small class="mut">${C.UPDATE_REPO ? "Обновления: " + esc(C.UPDATE_REPO) : "Репозиторий обновлений не указан в config.js"}</small></span><span style="display:flex;gap:8px"><button class="pbtn off" data-do="whatsnew">Что нового?</button><button class="pbtn" data-do="update">Обновить</button></span></div>
    <h2>Аккаунт</h2><div class="set gl"><span>${esc(nick())}<br><small class="mut">${esc(S.user.email)}</small></span><span style="display:flex;gap:8px"><button class="pbtn off" data-do="user:${myId()}">Профиль</button><button class="pbtn off" data-do="logout">Выйти</button></span></div>`
};

/* ---------- асинхронное наполнение страниц ---------- */
const A = {
  home: () => fillHome(),
  search: () => { runSearch() },
  library: () => libFill(),
  playlists: () => {
    $("#mypl").innerHTML = [plById("likes"), ...ME.pls].map(pcard).join("") || '<p class="mut">Пока нет плейлистов</p>';
    $("#mixpl").innerHTML = Mix.ids.map(id => pcard(PL.get(id))).join("") || '<p class="mut">Миксы появятся после нескольких прослушанных треков</p>';
    $("#catpl").innerHTML = catGroups([...Cat.charts, ...Cat.ids], "h3");
    $("#poppl").innerHTML = Cat.pls.map(id => PL.get(id)).filter(Boolean).map(pcard).join("") || '<p class="mut">Загружаю плейлисты…</p>';
  },
  playlist: async tk => { const p = plById(S.param); if (p && !p.loaded) { try { await ensurePl(p.id) } catch (e) { toast("Плейлист не загрузился: " + e.message) } if (S.tk === tk) { const k = S.tk; $("#view").innerHTML = V.playlist(); A.playlistBind(); S.tk = k } } else A.playlistBind() },
  playlistBind: () => { watchMore(); bindAdd() },
  friends: () => { if (S.ftab === "top") lbFill(); else { friendsFill(); if (S.fq) fSearch() } },
  dj: () => DJ.mount(),
  profile: tk => profFill(tk),
  artist: tk => artFill(tk),
  settings: () => { }
};
/* «Что слушают друзья?»: последний трек каждого друга. Сначала те, кто слушает прямо сейчас, потом по давности */
const FN_N = 6;
let fnAll = false;
const fnLive = f => isOnline(f) && Date.now() - (f.last_track.at || 0) < 150000;
function fnCard(f) {
  const t = f.last_track, live = fnLive(f);
  reg({ ...t, at: undefined });
  return `<div class="fn gl${live ? " live" : ""}" data-play-one="${esc(t.k)}" title="Включить этот трек">
    <button class="fnwho" data-do="user:${esc(f.id)}" title="Открыть профиль">${avatar(f)}<b>${esc(f.nick)}</b></button>
    <small class="fnst">${live ? '<span class="eq"><i></i><i></i><i></i></span>Слушает сейчас' : t.at ? ago(t.at) : "недавно"}</small>
    <button class="fntr">${cv(t.cover, t.title)}<span class="t"><b>${esc(t.title)}</b><small>${esc(t.artist || "Неизвестный исполнитель")}</small></span><span class="fnpl">${ic("play", 16)}</span></button></div>`;
}
function friendsNowFill() {
  const el = $("#frnow"); if (!el) return;
  const list = ME.friends.filter(f => f.last_track?.k && f.last_track.title)
    .sort((a, b) => fnLive(b) - fnLive(a) || (b.last_track.at || 0) - (a.last_track.at || 0));
  const shown = fnAll ? list : list.slice(0, FN_N);
  const html = !ME.friends.length ? "" : `<h2>Что слушают друзья?<small>Последний трек каждого</small></h2>` + (list.length
    ? `<div class="fngrid">${shown.map(fnCard).join("")}</div>${list.length > FN_N ? `<button class="pbtn off gmore" data-do="fnmore">${fnAll ? "Свернуть" : "Показать всех: " + list.length}</button>` : ""}`
    : '<p class="mut">Друзья пока ничего не слушали</p>');
  if (el._html !== html) { el._html = html; el.innerHTML = html }   // без лишних перерисовок: обложки не мигают
}
function fillHome() {
  recFill();
  if (S.route !== "home") return;
  friendsNowFill();
  const mx = $("#mixes"), pop = $("#pop"), cats = $("#cats"), tr = $("#trpl"); if (!mx) return;
  mx.innerHTML = Mix.ids.length ? Mix.ids.map(id => pcard(PL.get(id))).join("") : Mix.busy || !ME.ready ? skel(4) : '<p class="mut">Включи пару треков, и здесь появятся миксы дня</p>';
  const pid = ["cat:sp:37i9dQZF1DXcBWIGoYBM5M", "cat:dz:0", "cat:week"].find(id => PL.get(id)?.tr?.length) || "cat:week", wk = PL.get(pid), pa = $("#popall"); if (pa) pa.dataset.pl = pid;
  pop.innerHTML = wk ? listHtml(pid, wk.tr.slice(0, 10), {}, "two") : '<p class="mut">Загружаю каталог…</p>';
  if (wk) Lists[pid] = wk.tr, ListOpts[pid] = {};
  const gh = catGroups([...Cat.charts, ...Cat.ids.slice(1)]); cats.innerHTML = gh || `<div class="grid">${skel(6)}</div>`;
  const ch = $("#charts"); if (ch) ch.innerHTML = false ? `<h2>Чарты Deezer и Apple Music<small>Полную версию трека приложение ищет в момент запуска</small></h2><div class="grid">${Cat.charts.map(id => pcard(PL.get(id))).join("")}</div>` : "";
  tr.innerHTML = "";   // популярные плейлисты теперь на странице «Плейлисты»
}

/* поиск */
const SR = new Map(); let sTok = 0;
const searchHint = '<p class="mut" style="margin-top:14px">Введи минимум 2 символа. Ищу по всем доступным источникам: треки, плейлисты и артисты.</p>';
async function runSearch() {
  const q = S.sq.trim(), box = $("#res"); if (!box) return; if (q.length < 2) { box.innerHTML = searchHint; return }
  const my = ++sTok, ck = S.stab + "|" + q.toLowerCase(); box.innerHTML = '<div class="spin"></div>';
  try {
    let r = SR.get(ck);
    if (!r) { r = S.stab === "tracks" ? await searchTracks(q) : S.stab === "playlists" ? await searchPlaylists(q) : await searchArtists(q); SR.set(ck, r) }
    if (my !== sTok || S.route !== "search") return;
    if (S.stab === "tracks") {
      const ql = q.toLowerCase(), loc = uniq([...ME.likes.keys(), ...ME.hist.map(e => e.k)]).filter(k => { const t = Tk.get(k) || reg(ME.likes.get(k)) && Tk.get(k); return t && (t.title + " " + t.artist).toLowerCase().includes(ql) }).slice(0, 8);
      const keys = uniq([...loc, ...r]); box.innerHTML = keys.length ? listHtml("res", keys) : '<p class="mut">Ничего не нашлось</p>'; watchMore();
    } else if (S.stab === "playlists") {
      const sec = (t, a) => a.length ? `<h2>${t}</h2><div class="grid">${a.map(pcard).join("")}</div>` : "";
      const all = sec("Твои плейлисты", r.mine) + sec("Открытые плейлисты пользователей Eternum", r.community) + sec("Плейлисты Deezer", r.deezer) + sec("Плейлисты Audius", r.audius) + sec("Подборки Eternum", r.cat);
      box.innerHTML = all || (r.failed ? '<p class="mut">Источники не ответили. Проверь интернет</p>' : '<p class="mut">Плейлисты не нашлись</p>');
    } else box.innerHTML = r.length ? `<div class="grid" style="margin-top:6px">${r.map(acard).join("")}</div>` : '<p class="mut">Артисты не нашлись</p>';
  } catch (e) { if (my === sTok) box.innerHTML = `<p class="mut">Поиск не удался: ${esc(e.message)}</p>` }
}

/* библиотека */
function libFill() {
  const el = $("#libc"); if (!el) return;
  if (S.lib === "likes") { const p = plById("likes"); el.innerHTML = p.tr.length ? `<div class="acts" style="margin:0 0 10px"><button class="pbig" data-do="playlk">${ic("play", 22)}</button><span class="mut">${plu(p.tr.length)}</span></div>` + listHtml("likes", p.tr, { num: true }) : '<p class="mut">Нажимай на сердечко у треков, и они соберутся здесь.</p>' }
  else if (S.lib === "artists") el.innerHTML = ME.follows.size ? `<div class="grid">${[...ME.follows.values()].map(a => acard({ aid: aidOf(a.key), name: a.name, img: a.img })).join("")}</div>` : '<p class="mut">Подпишись на артиста со страницы артиста: нажми на имя исполнителя у любого трека.</p>';
  else { const p = plById("history"); el.innerHTML = p.tr.length ? listHtml("history", p.tr) : '<p class="mut">Здесь появится то, что ты слушал.</p>' }
  watchMore();
}

/* друзья */
/* ---------- Таблица лидеров по часам прослушивания ---------- */
async function lbFill() {
  const el = $("#lb"); if (!el) return; const tk = S.tk, me = myId(), scope = S.lbs || "friends";
  el.innerHTML = '<div class="spin"></div>';
  try {
    let rows;
    if (scope === "friends") rows = await sb("GET", `profiles?id=in.${inList(uniq([me, ...ME.friends.map(f => f.id)]))}&select=id,nick,avatar,listen_ms&order=listen_ms.desc&limit=100`);
    else rows = await sb("GET", `profiles?listen_ms=gt.0&select=id,nick,avatar,listen_ms&order=listen_ms.desc&limit=50`);
    if (S.tk !== tk) return;
    const mine = Listen.show();
    rows = rows.map(r => r.id === me ? { ...r, listen_ms: Math.max(Number(r.listen_ms) || 0, mine) } : { ...r, listen_ms: Number(r.listen_ms) || 0 });
    if (scope === "friends" && !rows.some(r => r.id === me)) rows.push({ id: me, nick: nick(), avatar: ME.profile?.avatar, listen_ms: mine });
    if (scope === "all" && mine > 0 && !rows.some(r => r.id === me)) rows.push({ id: me, nick: nick(), avatar: ME.profile?.avatar, listen_ms: mine });
    rows.sort((a, b) => b.listen_ms - a.listen_ms);
    let extra = "";
    if (scope === "all" && !rows.slice(0, 50).some(r => r.id === me) && mine > 0) { try { const n = (await sb("GET", `profiles?listen_ms=gt.${Math.round(mine)}&select=id&limit=1000`)).length; extra = `<p class="mut" style="margin-top:12px">Твоё место: ${n + 1}${n >= 1000 ? "+" : ""}</p>` } catch { } }
    if (S.tk !== tk) return;
    const medal = ["🥇", "🥈", "🥉"];
    el.innerHTML = rows.length ? `<div class="lb">${rows.slice(0, 50).map((r, i) => `<button class="lbrow gl${r.id === me ? " me" : ""}" data-do="user:${esc(r.id)}"><span class="lbn">${medal[i] || i + 1}</span>${avatar(r)}<b class="lbname">${esc(r.nick)}${r.id === me ? " (ты)" : ""}</b><span class="lbt">${fmtListen(r.listen_ms)}</span></button>`).join("")}</div>${extra}` : '<p class="mut">Пока никого. Включи музыку, и время начнёт считаться.</p>';
  } catch (e) { if (S.tk === tk) el.innerHTML = `<p class="mut">Таблица не загрузилась. Если ты не выполнял supabase/listen_123.sql в Supabase, сделай это один раз. (${esc(e.message)})</p>` }
}

/* ---------- Место в рейтинге: бейдж в профиле ---------- */
/* Чем ближе к первому месту, тем наряднее: [до какого места, класс, значок] */
const RANKS = [[1, "r1", "crown"], [2, "r2", "trophy"], [3, "r3", "trophy"], [10, "r10", "star"], [25, "r25", "star"], [50, "r50", "music"], [Infinity, "rx", ""]];
/* Место = сколько людей слушали больше, плюс один. Считаем порциями: Supabase отдаёт не больше 1000 строк за раз */
async function rankOf(uid, ms) {
  let n = 0;
  for (let off = 0; off < 20000; off += 1000) {
    const r = await sb("GET", `profiles?listen_ms=gt.${Math.round(ms)}&id=neq.${uid}&select=id&order=id&limit=1000&offset=${off}`) || [];
    n += r.length; if (r.length < 1000) break;
  }
  return n + 1;
}
function rankBadge(place) {
  const [, cls, icon] = RANKS.find(r => place <= r[0]);
  return `<button class="rank ${cls}" data-do="toplb" title="Место среди всех пользователей по времени прослушивания. Открыть таблицу лидеров">${icon ? ic(icon, 15) : ""}<b>#${place}</b></button>`;
}
async function rankFill(tk, uid, ms) {
  try { const place = await rankOf(uid, ms), el = $("#rank"); if (el && S.tk === tk) el.innerHTML = rankBadge(place) }
  catch (e) { console.warn("Рейтинг:", e) }   // нет колонки listen_ms или сети: профиль показываем без бейджа
}

function friendsFill() {
  const el = $("#flist"); if (!el) return;
  const sec = (t, a) => a.length ? `<h2>${t}</h2><div class="ppl">${a.map(personRow).join("")}</div>` : "";
  el.innerHTML = sec("Заявки в друзья", ME.incoming) + sec("Друзья", [...ME.friends].sort((a, b) => isOnline(b) - isOnline(a))) + sec("Ты отправил запрос", ME.outgoing)
    || '<p class="mut" style="margin-top:26px">Пока никого. Найди человека по нику выше и добавь его в друзья. После этого можно слушать вместе.</p>';
}
const fSearch = debounce(async () => {
  const box = $("#fres"); if (!box) return; const q = S.fq.trim(); if (q.length < 2) { box.innerHTML = ""; return }
  try { const r = await searchPeople(q); if (S.fq.trim() !== q) return; box.innerHTML = `<h2>Результаты поиска</h2>` + (r.length ? `<div class="ppl">${r.map(p => { ME.prof.set(p.id, p); return personRow(p) }).join("")}</div>` : '<p class="mut">Никого с таким ником. Проверь написание.</p>') }
  catch (e) { box.innerHTML = `<p class="mut">Поиск не удался: ${esc(e.message)}</p>` }
}, 350);

/* профиль */
const times = n => n + (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? " раза" : " раз");
async function profFill(tk) {
  const uid = S.param || myId(), own = uid === myId(), el = $("#prof"); if (!el) return;
  try {
    let p, fr, fo, lk, pls;
    if (own) {
      p = ME.profile;
      if (!p) { try { await loadMe() } catch { } p = ME.profile }   // профиль ещё не загрузился или была ошибка сети: пробуем ещё раз
      if (!p) { p = { id: uid, nick: nick(), bio: "" }; toast("Профиль с сервера не загрузился. Проверь интернет и откройте вкладку ещё раз") }
      else if (!p.banner) { try { p = ME.profile = { ...p, ...(await getFullProfile(uid)) } } catch { } } fr = ME.friends; fo = [...ME.follows.values()]; lk = [...ME.likes.values()]; pls = ME.pls.filter(x => x.pub) }
    else {
      [p, fr, fo, lk, pls] = await Promise.all([getFullProfile(uid), friendsOf(uid), sb("GET", `follows?user_id=eq.${uid}&select=artist_key,artist&order=created_at.desc`).then(r => r.map(x => ({ key: x.artist_key, ...x.artist }))),
        sb("GET", `likes?user_id=eq.${uid}&select=track&order=created_at.desc&limit=200`).then(r => r.map(x => x.track)), plsOf(uid)]);
    }
    if (S.tk !== tk) return;
    const fav = own ? favTrack() : p.last_track?.top, lastT = own ? ME.hist[0]?.t && { ...ME.hist[0].t, at: ME.hist[0].at } : (p.last_track?.k ? p.last_track : null), st = own ? "me" : friendState(uid);
    const live = lastT && Date.now() - (lastT.at || 0) < 300000 && (own ? Player.playing : isOnline(p));
    const btns = own ? `<button class="pbtn" data-do="editprof">${ic("edit", 16)} Редактировать</button>` : st === "friend" ? `<button class="pbtn" data-do="jam:${uid}">${ic("users", 16)} Слушать вместе</button><button class="pbtn off" data-do="fdel:${uid}">Удалить из друзей</button>`
      : st === "incoming" ? `<button class="pbtn" data-do="fok:${uid}">Принять заявку</button>` : st === "outgoing" ? `<button class="pbtn off" data-do="fcancel:${uid}">Запрос отправлен</button>` : `<button class="pbtn" data-do="fadd:${uid}">${ic("plus", 16)} Добавить в друзья</button>`;
    const sec = (t, b) => b ? `<h2>${t}</h2>${b}` : "";
    el.innerHTML = `<div class="banner">${okImg(p.banner) ? `<img src="${esc(p.banner)}" alt="">` : ""}</div>
      <div class="pinfo">${avatar(p)}<div class="tx"><h1>${esc(p.nick)}</h1><div id="rank"></div><div class="bio">${esc(p.bio || (own ? "Расскажи о себе: нажми «Редактировать»" : ""))}</div></div><div class="r">${btns}</div></div>
      <div class="stats"><div class="stat gl" title="Сколько времени музыка играла в приложении"><b id="lstat" data-own="${own ? 1 : 0}">${fmtListen(own ? Listen.show() : Number(p.listen_ms) || 0)}</b><small>прослушано</small></div><div class="stat gl"><b>${fr.length}</b><small>друзей</small></div><div class="stat gl"><b>${fo.length}</b><small>подписок</small></div><div class="stat gl"><b>${lk.length}</b><small>любимых треков</small></div><div class="stat gl"><b>${pls.length}</b><small>открытых плейлистов</small></div></div>
      ${lastT && Tk.set(lastT.k, Tk.get(lastT.k) || lastT) ? sec(live ? "Слушает сейчас" : "Последнее прослушанное", `<button class="last gl" data-play-one="${esc(lastT.k)}">${cv(lastT.cover, lastT.title)}<span class="t"><b>${esc(lastT.title)}</b><small>${esc(lastT.artist)}${lastT.at ? " · " + ago(lastT.at) : ""}</small></span></button>`) : ""}
      ${fav?.k && reg({ ...fav, n: undefined }) ? sec("Самый любимый трек", `<button class="last gl" data-play-one="${esc(fav.k)}">${cv(fav.cover, fav.title)}<span class="t"><b>${esc(fav.title)}</b><small>${esc(fav.artist)} · ${times(Number(fav.n) || 1)}</small></span></button>`) : ""}
      ${sec("Друзья", fr.length ? `<div class="avs">${fr.map(f => `<button data-do="user:${f.id}">${avatar(f)}<small>${esc(f.nick)}</small></button>`).join("")}</div>` : (own ? '<p class="mut">Пока нет друзей</p>' : ""))}
      ${sec("Подписки на артистов", fo.length ? `<div class="avs">${fo.slice(0, 30).map(a => `<button data-do="artist:${esc(aidOf(a.key))}">${cv(a.img, a.name, "av")}<small>${esc(a.name)}</small></button>`).join("")}</div>` : (own ? '<p class="mut">Нажми на имя артиста у любого трека и подпишись</p>' : ""))}
      <div id="pmix"></div>
      ${sec("Открытые плейлисты", pls.length ? `<div class="grid">${pls.map(pcard).join("")}</div>` : (own ? '<p class="mut">Сделай плейлист открытым, и друзья увидят его здесь</p>' : ""))}`;
    DJ.profile(uid, tk);
    rankFill(tk, uid, own ? Listen.show() : Number(p.listen_ms) || 0);
  } catch (e) { if (S.tk === tk) el.innerHTML = `<p class="mut" style="margin-top:30px">Не удалось загрузить профиль: ${esc(e.message)}</p>` }
}

/* артист */
async function artFill(tk) {
  const el = $("#art"); if (!el) return;
  try {
    const { artist: a, tr } = await artistPage(S.param); if (S.tk !== tk) return;
    const fol = isFollowing(a.key);
    el.innerHTML = `<div class="banner">${a.banner ? `<img src="${esc(a.banner)}" alt="">` : ""}</div><div class="pinfo">${cv(a.img, a.name, "av")}<div class="tx"><h1>${esc(a.name)}</h1><div class="bio">${plu(a.tracks || tr.length)}${a.followers ? " · " + a.followers + " подписчиков" : ""}${a.bio ? "<br>" + esc(a.bio.slice(0, 240)) : ""}</div></div>
      <div class="r"><button class="pbig" data-do="playart" aria-label="Слушать">${ic("play", 22)}</button><button class="pbtn ${fol ? "off" : ""}" data-do="follow:${esc(a.key)}" id="folbtn">${fol ? "Вы подписаны" : "Подписаться"}</button></div></div>
      <h2>Популярные треки</h2>${tr.length ? listHtml("art:" + a.aid, tr, { num: true }) : '<p class="mut">У артиста нет доступных треков</p>'}`;
    el._a = a; watchMore();
  } catch (e) { if (S.tk === tk) el.innerHTML = `<p class="mut" style="margin-top:30px">Артист не загрузился: ${esc(e.message)}</p>` }
}

/* ---------- каркас: меню слева, плеер, шапка ---------- */
function chrome() {
  const t = Player.t, tt = t ? esc(t.title) : "Ничего не играет", ar = t ? esc(t.artist) : "Выбери трек";
  const inbox = ME.incoming.length;
  recFill();
  $("#nav").innerHTML = NAV.map(n => `<button class="${S.route === n[0] || (S.route === "playlist" && n[0] === "playlists") || (S.route === "artist" && n[0] === "library") ? "on" : ""}" data-r="${n[0]}">${ic(n[2])}<span>${n[1]}</span>${n[0] === "friends" && inbox ? `<i class="bd">${inbox}</i>` : ""}</button>`).join("");
  const lk = Player.locked();
  const yt = Player.mode === "yt";
  $("#bar").innerHTML = `<div class="np${yt ? " yt" : ""}" data-a="lyr">${yt ? '<span id="bartile" class="tile"></span>' : cv(t?.cover, t?.title || "E")}<div><b>${tt}</b><small>${Player.resolving ? (t?.src === "mix" ? "Загружаю микс…" : "Ищу полную версию…") : ar}</small></div></div>
   <div class="mid"><div class="ctl"><button data-a="shuf" class="${Player.shuf ? "on" : ""}" ${lk ? "disabled" : ""} aria-label="Перемешать">${ic("shuf")}</button><button data-a="prev" aria-label="Назад">${ic("prev")}</button>
     <button class="pbig" data-a="pp" aria-label="Играть/пауза">${ic(Player.playing ? "pause" : "play")}</button><button data-a="next" aria-label="Дальше">${ic("next")}</button>
     <button data-a="rep" class="${Player.rep ? "on" : ""}" ${lk ? "disabled" : ""} aria-label="Повтор">${ic(Player.rep === 2 ? "rep1" : "rep")}</button></div>
     <div class="seekrow"><span id="t0">0:00</span><div class="seek" data-seek><i id="pg"></i></div><span id="t1">${fmtMs(Player.dur)}</span></div></div>
   <div class="vol"><button class="lbtn jm ${Jam.active() ? "live" : ""}" data-a="jam" aria-label="Слушать вместе" title="Слушать вместе">${ic("users", 16)}<span>Вместе</span></button><button class="lbtn ${NP.open ? "on" : ""}" data-a="lyr" aria-label="Текст песни" title="Текст">${ic("lyr", 16)}<span>Текст</span></button>${ic("vol")}<input type="range" id="vol" min="0" max="100" value="${Player.vol}" aria-label="Громкость"></div>`;
  ui.tick(true); dockYt();
}
function topbar() {
  const p = ME.profile; $("#av").innerHTML = cv(p?.avatar, nick(), "av"); ui.bell();
  const hn = $("#hnick"); if (hn && hn.textContent !== nick()) hn.textContent = nick();   // имя в приветствии всегда = ник аккаунта, даже если профиль догрузился позже
  const ver = $("#ver"); if (ver) ver.textContent = "v" + APP_VERSION;
}
ui.tick = force => {
  const pos = Player.pos, dur = Player.dur, f = dur ? Math.min(100, pos / dur * 100) : 0;
  const pg = $("#pg"), t0 = $("#t0"), t1 = $("#t1"), np = $("#npp");
  if (pg) pg.style.width = f + "%"; if (t0) t0.textContent = fmtMs(pos); if (t1 && (force || t1.dataset.d !== String(Math.round(dur / 1000)))) { t1.textContent = fmtMs(dur); t1.dataset.d = Math.round(dur / 1000) }
  if (np) { np.style.width = f + "%"; $("#npt0").textContent = fmtMs(pos); $("#npt1").textContent = fmtMs(dur) }
};
/* YouTube-плеер лежит внутри приложения: на экране «Текст» поверх клипа или в нижней панели. Не отдельное окно и не скрыт */
/* На экране «Текст» без клипа плеер YouTube не показываем (раньше он оставался висеть над текстом) */
function dockYt() {
  const w = $("#ytw"); if (!w) return;
  if (Player.mode !== "yt") { w.classList.remove("show"); return }
  const tgt = NP.open ? (Player.clipMode && $("#npclip")) : $("#bartile"); if (!tgt) { w.classList.remove("show"); return }
  const r = tgt.getBoundingClientRect(), a = $(".app").getBoundingClientRect();
  w.style.left = r.left - a.left + "px"; w.style.top = r.top - a.top + "px"; w.style.width = r.width + "px"; w.style.height = r.height + "px"; w.classList.add("show");
}
window.addEventListener("resize", dockYt); setInterval(dockYt, 700);
ui.player = changed => {
  chrome();
  if (Player.mode === "yt") Clip.hide(); else if (NP.open && Player.mode === "au" && NP.ly?.clip && !Clip.id) Clip.show(NP.ly.clip); $$(".tr.cur").forEach(r => r.classList.remove("cur")); if (Player.cur) $$(`.tr[data-k="${CSS.escape(Player.cur)}"]`).forEach(r => r.classList.add("cur"));
  if (NP.open) { npCtl(); if (changed) npRender() }
  if (typeof Jam !== "undefined") ui.jam(null, true);
};
ui.counted = t => { if (!t) return; pushHistory(t); touchPresence(t); S.plays++; if (S.plays % 8 === 0) buildMixes(true).then(() => S.route === "home" && fillHome()).catch(() => { }) };
ui.updDot = () => { const b = $("#upd"); if (b) b.classList.toggle("upd", !!Upd.info) };
ui.bell = () => {
  const n = ME.incoming.length + Jam.invites.length, b = $("#bellbd"); if (b) { b.textContent = n; b.hidden = !n }
  const bn = $('[data-r="friends"] .bd'); if (bn) bn.textContent = ME.incoming.length;
  if (!$("#bellp").hidden) bellRender();
};
function bellRender() {
  const el = $("#bellp"), inc = ME.incoming, jv = Jam.invites;
  el.innerHTML = !inc.length && !jv.length ? '<p class="mut" style="padding:6px">Новых уведомлений нет</p>' :
    (jv.length ? `<h4>Зовут слушать вместе</h4>${jv.map(j => `<div class="it">${avatar(j.host)}<span class="t"><b>${esc(j.host.nick)}</b> зовёт слушать вместе</span><button class="pbtn" data-do="jacc:${j.jam}">Войти</button><button class="pbtn off" data-do="jno:${j.jam}">${ic("x", 14)}</button></div>`).join("")}` : "") +
    (inc.length ? `<h4 style="margin-top:8px">Заявки в друзья</h4>${inc.map(p => `<div class="it">${avatar(p)}<span class="t"><b>${esc(p.nick)}</b></span><button class="pbtn" data-do="fok:${p.id}">Принять</button><button class="pbtn off" data-do="fno:${p.id}">${ic("x", 14)}</button></div>`).join("")}` : "");
}

/* ---------- совместное прослушивание: панель ---------- */
function jamRender() {
  const el = $("#jam"); if (!el || el.hidden) return;
  if (!Jam.active()) {
    el.innerHTML = `<h4>Слушать вместе</h4><p class="mut">Ты станешь хостом: выбираешь треки и плейлисты, а у друзей играет то же самое. До 4 человек. Позови друга:</p>
      ${ME.friends.length ? ME.friends.map(f => `<div class="mem">${avatar(f)}<span class="t"><b>${esc(f.nick)}</b><small>${isOnline(f) ? "в сети" : "не в сети"}</small></span><button class="pbtn" data-do="jam:${f.id}">Позвать</button></div>`).join("") : '<p class="mut" style="margin-top:10px">Сначала добавь друзей в разделе «Друзья».</p>'}`;
    return;
  }
  const host = Jam.isHost(), hp = ME.prof.get(Jam.host), full = Jam.size() >= 4;
  const invitable = ME.friends.filter(f => f.id !== Jam.host && !Jam.members.some(m => m.id === f.id));
  const q = Player.q.slice(Math.max(0, Player.qi - 1), Player.qi + 30);
  el.innerHTML = `<h4>Слушаем вместе · ${Jam.size()}/4</h4>
    <div class="mem">${avatar(hp)}<span class="t"><b>${esc(hp?.nick || "Хост")}</b><small>${ic("crown", 12)} хост</small></span></div>
    ${Jam.members.map(m => `<div class="mem">${avatar(m)}<span class="t"><b>${esc(m.nick || "…")}</b><small>${m.status === "joined" ? "слушает" : "приглашён"}</small></span>${host ? `<button class="ib" data-do="jkick:${m.id}" aria-label="Убрать">${ic("x", 16)}</button>` : ""}</div>`).join("")}
    ${host ? `<div class="acts" style="margin-top:10px"><button class="pbtn" data-do="jpick">${ic("music", 16)} Выбрать треки</button>${!full && invitable.length ? `<button class="pbtn off" data-do="jinv">${ic("plus", 16)} Позвать</button>` : ""}</div>` : `<div class="acts" style="margin-top:10px"><button class="pbtn" data-do="jpick">${ic("music", 16)} Добавить треки</button></div><p class="mut" style="margin-top:8px">Свои треки можно добавлять в общую очередь, ставить на паузу и пропускать. Громкость твоя.</p>`}
    <div class="acts"><button class="pbtn off" data-do="jleave">${host ? "Завершить сессию" : "Выйти"}</button></div>
    ${q.length ? `<h4 style="margin-top:14px">Очередь</h4><div class="q">${q.map(k => { const t = Tk.get(k); return t ? `<div class="qi ${k === Player.cur ? "cur" : ""}">${cv(t.cover, t.title).replace("<span", '<span style="width:28px;height:28px;border-radius:6px;font-size:12px"')}<b>${esc(t.title)}</b><small class="mut">${esc(t.artist)}</small></div>` : "" }).join("")}</div>` : ""}`;
}
ui.jam = (show, only) => {
  const el = $("#jam"); if (!el) return;
  if (!only) { if (show === true) el.hidden = false; else if (show === false) el.hidden = true }
  if (!el.hidden) jamRender(); const b = $('[data-a="jam"]'); if (b) b.classList.toggle("live", Jam.active());
};

/* Панель «Слушать вместе» закрывается сама через 8 секунд, если её не трогать.
   Пока курсор над панелью или открыто её окно (выбор треков, список друзей), она не закрывается. Клик мимо панели тоже закрывает. */
const JAM_IDLE = 8000; let jamT = 0, jamOutT = 0;
function jamArm() {
  clearTimeout(jamT); const el = $("#jam"); if (!el || el.hidden) return;
  jamT = setTimeout(() => { const j = $("#jam"); if (!j || j.hidden) return; if (j.matches(":hover") || $("#mdl") || $("#ctx")) return jamArm(); jamClose() }, JAM_IDLE);
}
function jamClose() {
  const el = $("#jam"); if (!el || el.hidden) return; clearTimeout(jamT); clearTimeout(jamOutT);
  el.classList.add("out"); jamOutT = setTimeout(() => { el.hidden = true; el.classList.remove("out") }, 170);
}
(() => {
  const el = $("#jam"); if (!el) return;
  // панель открылась любым способом (кнопка, приглашение, начало сессии): запускаем таймер
  new MutationObserver(() => { if (!el.hidden) { clearTimeout(jamOutT); el.classList.remove("out"); jamArm() } else clearTimeout(jamT) }).observe(el, { attributes: true, attributeFilter: ["hidden"] });
  el.addEventListener("pointerenter", () => clearTimeout(jamT));
  el.addEventListener("pointerleave", jamArm);
  el.addEventListener("pointerdown", jamArm);
  document.addEventListener("pointerdown", e => { if (!el.hidden && !e.target.closest('#jam,[data-a="jam"],#ctx,#mdl,[data-do^="jam"]')) jamClose() }, true);
})();

/* ---------- меню и окна ---------- */
function trackMenu(k, x, y, listId) {
  const t = Tk.get(k); if (!t) return; const own = listId && PL.get(listId)?.kind === "mine" ? PL.get(listId) : null, host = Jam.isHost();
  menu([
    { t: isLiked(k) ? "Убрать из любимых" : "В любимые", ic: isLiked(k) ? "heartf" : "heart", f: () => DO.like(k) },
    { t: "Играть следующим", ic: "queue", f: () => host ? Jam.hostAdd([k], true) : Player.enqueue(k, true) }, { t: "В очередь", ic: "queue", f: () => host ? Jam.hostAdd([k]) : Player.enqueue(k) },
    "-", { t: "Добавить в плейлист", ic: "plus", sub: 1, f: () => addMenu(k, x, y) },
    ...(DjCore.okKey(k) ? [{ t: "На DJ-пульт", ic: "disc", f: () => DJ.send(k) }] : []),
    ...(own ? [{ t: "Убрать из этого плейлиста", ic: "trash", cls: "danger", f: () => { plRemove(own, k); const l = $("#pl-list"); if (l) { l.innerHTML = own.tr.length ? listHtml(own.id, own.tr, { num: true, drag: true }) : '<p class="mut">Пока пусто.</p>'; watchMore() } } }] : []),
    ...(t.aid != null ? ["-", { t: "Перейти к артисту", ic: "user", f: () => go("artist", String(t.aid)) }, { t: isFollowing("au:" + t.aid) ? "Отписаться от артиста" : "Подписаться на артиста", ic: "users", f: () => toggleFollow({ key: "au:" + t.aid, name: t.artist, img: undefined }).then?.(() => 0) || toast(isFollowing("au:" + t.aid) ? "Вы подписались на " + t.artist : "Подписка снята") }] : [])
  ], x, y);
}
function addMenu(k, x, y) {
  menu([{ t: "Новый плейлист", ic: "plus", f: () => newPlaylistModal([k]) }, "-", ...ME.pls.map(p => ({ t: p.name + (p.tr.includes(k) ? " ✓" : ""), ic: p.pub ? "globe" : "lock", f: () => { const n = plAdd(p, [k]); toast(n ? `Добавлено в «${p.name}»` : "Этот трек уже в плейлисте"); if (S.route === "playlist" && S.param === p.id) render() } }))], x, y);
}
function newPlaylistModal(keys = []) {
  const m = modal(`<h3>Новый плейлист</h3><label>Название</label><input type="text" id="npn" maxlength="80" placeholder="Мой плейлист" value=""><label>Описание</label><textarea id="npd" maxlength="300" placeholder="Необязательно"></textarea>
    <div class="set" style="margin:14px 0 0;padding:10px 14px"><span>Открытый плейлист<br><small class="mut">Его увидят друзья и поиск</small></span><button class="sw" id="npp2" role="switch"></button></div>
    <div class="mact"><button class="pbtn off" data-x="0">Отмена</button><button class="pbtn" data-x="1">Создать</button></div>`, "sm");
  const sw = $("#npp2", m); sw.onclick = () => sw.classList.toggle("on"); $("#npn", m).focus();
  $('[data-x="0"]', m).onclick = closeModal;
  $('[data-x="1"]', m).onclick = async () => {
    const name = $("#npn", m).value.trim() || "Мой плейлист " + (ME.pls.length + 1);
    try { const pl = await plCreate(name, { tracks: keys.map(k => Tk.get(k)), desc: $("#npd", m).value, pub: sw.classList.contains("on") }); closeModal(); toast(`Плейлист «${pl.name}» создан`); go("playlist", pl.id) } catch (e) { toast("Не создался: " + e.message + (/relation|table|schema/i.test(e.message) ? ". Запусти supabase/schema.sql" : "")) }
  };
}
function editPlaylistModal(p) {
  let cover = p.cover;
  const m = modal(`<h3>Изменить плейлист</h3><div class="edimg"><span id="epc">${plCv({ ...p, cover })}</span><span style="display:flex;gap:8px;flex-wrap:wrap"><button class="pbtn off" data-x="img">${ic("img", 16)} Выбрать обложку</button><button class="pbtn off" data-x="noimg">Убрать</button></span></div>
    <label>Название</label><input type="text" id="epn" maxlength="80" value="${esc(p.name)}"><label>Описание</label><textarea id="epd" maxlength="300">${esc(p.desc)}</textarea>
    <div class="mact"><button class="pbtn off" data-x="0">Отмена</button><button class="pbtn" data-x="1">Сохранить</button></div>`);
  $('[data-x="img"]', m).onclick = async () => { try { const u = await pickImage(400, 400, .85); if (u) { cover = u; $("#epc", m).innerHTML = plCv({ ...p, cover }) } } catch (e) { toast(e.message) } };
  $('[data-x="noimg"]', m).onclick = () => { cover = null; $("#epc", m).innerHTML = plCv({ ...p, cover }) };
  $('[data-x="0"]', m).onclick = closeModal;
  $('[data-x="1"]', m).onclick = async () => { try { await plUpdate(p, { name: $("#epn", m).value, desc: $("#epd", m).value, cover }); closeModal(); render() } catch (e) { toast("Не сохранилось: " + e.message) } };
}
function editProfileModal() {
  const p = ME.profile || { id: myId(), nick: nick(), bio: "" }, pend = {};
  const m = modal(`<h3>Редактировать профиль</h3>
    <label>Аватарка</label><div class="edimg"><span id="eav">${avatar(p)}</span><button class="pbtn off" data-x="av">${ic("img", 16)} Выбрать</button><button class="pbtn off" data-x="noav">Убрать</button></div>
    <label>Баннер</label><div class="edimg bn"><span id="ebn">${cv(p.banner, "banner")}</span><button class="pbtn off" data-x="bn">${ic("img", 16)} Выбрать</button><button class="pbtn off" data-x="nobn">Убрать</button></div>
    <label>Ник</label><input type="text" id="enk" maxlength="24" value="${esc(p.nick)}"><label>Описание</label><textarea id="ebio" maxlength="300" placeholder="Пара слов о себе. Увидят все">${esc(p.bio || "")}</textarea>
    <div class="mact"><button class="pbtn off" data-x="0">Отмена</button><button class="pbtn" data-x="1">Сохранить</button></div>`);
  const pick = async (k, w, h, el, seed, cls) => { try { const av = k === "avatar", u = await cropImage(w, h, av ? .85 : .8, { title: av ? "Положение аватарки" : "Положение баннера", round: av }); if (u) { pend[k] = u; $(el, m).innerHTML = cv(u, seed, cls) } } catch (e) { toast(e.message) } };
  $('[data-x="av"]', m).onclick = () => pick("avatar", 256, 256, "#eav", p.nick, "av"); $('[data-x="bn"]', m).onclick = () => pick("banner", 1000, 340, "#ebn", "banner", "");
  $('[data-x="noav"]', m).onclick = () => { pend.avatar = null; $("#eav", m).innerHTML = cv(null, p.nick, "av") }; $('[data-x="nobn"]', m).onclick = () => { pend.banner = null; $("#ebn", m).innerHTML = cv(null, "banner") };
  $('[data-x="0"]', m).onclick = closeModal;
  $('[data-x="1"]', m).onclick = async () => {
    const nk = $("#enk", m).value.trim(); if (nk.length < 2) return toast("Ник от 2 символов");
    const patch = { ...pend, bio: $("#ebio", m).value.trim().slice(0, 300) }; if (nk !== p.nick) patch.nick = nk;
    try { await saveProfile(patch); closeModal(); toast("Профиль сохранён"); topbar(); render() } catch (e) { toast(e.message) }
  };
}
function pickerModal() {
  const srcs = [plById("likes"), ...ME.pls, ...Mix.ids.map(id => PL.get(id)), ...Cat.ids.map(id => PL.get(id))].filter(p => p && p.tr.length);
  const m = modal(`<h3>${Jam.guest() ? "Добавить в общую очередь" : "Что будем слушать?"}</h3><label class="search gl" style="max-width:none;height:44px">${ic("search")}<input id="pks" placeholder="Найти трек и добавить…" autocomplete="off"></label><div class="pk" id="pkl"></div>`, "wide");
  const list = $("#pkl", m), show = () => { list.innerHTML = srcs.map((p, i) => `<div class="row">${plCv(p)}<span class="t"><b>${esc(p.name)}</b><small>${plu(p.tr.length)}</small></span>${Jam.guest() ? "" : `<button class="pbtn" data-pp="${i}">Играть</button>`}<button class="pbtn off" data-pa="${i}">+ В очередь</button></div>`).join("") };
  show();
  m.onclick = e => { const b = e.target.closest("button"); if (!b) return;
    if (b.dataset.pp != null) { if (!Jam.isHost()) return; Jam.hostPlay(srcs[+b.dataset.pp].tr, 0); closeModal(); toast("Играет у всех в сессии") } else if (b.dataset.pa != null) Jam.add(srcs[+b.dataset.pa].tr);
    else if (b.dataset.pt) { Jam.add([b.dataset.pt]); b.textContent = "✓"; b.disabled = true } };
  $("#pks", m).oninput = debounce(async e => { const q = e.target.value.trim(); if (q.length < 2) return show(); list.innerHTML = '<div class="spin"></div>';
    try { const ks = (await searchTracks(q)).slice(0, 30); list.innerHTML = ks.map(k => { const t = Tk.get(k); return `<div class="row">${cv(t.cover, t.title)}<span class="t"><b>${esc(t.title)}</b><small>${esc(t.artist)}</small></span><button class="pbtn" data-pt="${esc(k)}">+</button></div>` }).join("") } catch (er) { list.innerHTML = `<p class="mut">${esc(er.message)}</p>` } }, 400);
}

/* ---------- действия по data-do ---------- */
const DO = {
  fnmore: () => { fnAll = !fnAll; friendsNowFill() }, toplb: () => { S.ftab = "top"; S.lbs = "all"; go("friends") },
  ftab: t => { S.ftab = t; go("friends") }, lbs: s => { S.lbs = s; go("friends") },
  gmore: g => { GOPEN.has(g) ? GOPEN.delete(g) : GOPEN.add(g); S.route === "home" ? fillHome() : go(S.route, S.param) }, artist: id => go("artist", id), aname: async (n, el) => { try { const id = await findArtist(n); if (id) go("artist", id); else { S.sq = n; S.stab = "artists"; go("search") } } catch { S.sq = n; S.stab = "artists"; go("search") } }, asearch: n => { S.sq = n; S.stab = "artists"; go("search"); }, pl: id => go("playlist", id), user: id => go("profile", id === myId() ? null : id),
  stab: t => { S.stab = t; render() }, lib: t => { S.lib = t; if (S.route !== "library") go("library"); else render() },
  newpl: () => newPlaylistModal(), findpl: () => { S.stab = "playlists"; go("search"); setTimeout(() => $("#q2")?.focus(), 0) },
  playpl: () => { const p = plById(S.param); if (p?.tr.length) { Player.play(p.tr[0], p.tr); recNote(p.id) } }, playlk: () => { const p = plById("likes"); Player.play(p.tr[0], p.tr); recNote("likes") },
  shufpl: () => { const p = plById(S.param); if (!p?.tr.length) return; if (!Player.shuf) Player.toggleShuf(); Player.play(p.tr[Math.floor(Math.random() * p.tr.length)], p.tr); recNote(p.id) },
  editpl: () => { const p = plById(S.param); if (p?.kind === "mine") editPlaylistModal(p) },
  pubpl: async () => { const p = plById(S.param); try { await plUpdate(p, { pub: !p.pub }); toast(p.pub ? "Плейлист открыт: его видят друзья и поиск" : "Плейлист стал закрытым"); render() } catch (e) { toast(e.message) } },
  delpl: async () => { const p = plById(S.param); if (await confirmBox(`Удалить плейлист «${p.name}»?`)) { try { await plDelete(p); S.stack = []; go("playlists", null, false) } catch (e) { toast(e.message) } } },
  savepl: async () => { const p = plById(S.param); try { const n = await plCreate(p.name + (p.kind === "mine" ? "" : ""), { tracks: p.tr.map(k => Tk.get(k)), desc: p.desc }); toast("Сохранено в твои плейлисты"); go("playlist", n.id) } catch (e) { toast("Не сохранилось: " + e.message) } },
  playart: () => { const ks = listKeys("art:" + S.param); if (ks.length) Player.play(ks[0], ks) },
  follow: async (key, b) => { const a = $("#art")?._a || { key, name: key }; await toggleFollow({ key: a.key, name: a.name, img: a.img }); const f = isFollowing(a.key); b.textContent = f ? "Вы подписаны" : "Подписаться"; b.classList.toggle("off", f); toast(f ? "Вы подписались на " + a.name : "Подписка снята") },
  like: k => { toggleLike(Tk.get(k) || ME.likes.get(k)); const on = isLiked(k); $$(`[data-like="${CSS.escape(k)}"]`).forEach(b => { b.classList.toggle("on", on); b.innerHTML = ic(on ? "heartf" : "heart", b.closest("#np") ? 20 : 18) }); if (S.route === "library" && S.lib === "likes") libFill() },
  fadd: async id => { try { await addFriend(id); toast("Запрос отправлен"); refreshSocial() } catch (e) { toast(/duplicate|unique/i.test(e.message) ? "Запрос уже есть" : e.message) } },
  fok: async id => { const f = ME.incoming.find(x => x.id === id); try { await respondFriend(f.fid, true); toast("Теперь вы друзья"); refreshSocial() } catch (e) { toast(e.message) } },
  fno: async id => { const f = ME.incoming.find(x => x.id === id); try { await respondFriend(f.fid, false); refreshSocial() } catch (e) { toast(e.message) } },
  fcancel: async id => { try { await removeFriend(id); refreshSocial() } catch (e) { toast(e.message) } },
  fdel: async id => { if (await confirmBox("Удалить из друзей?")) { try { await removeFriend(id); refreshSocial() } catch (e) { toast(e.message) } } },
  jam: id => Jam.start(id), jamq: () => { const p = plById(S.param); Jam.add(p.tr) }, jpick: () => pickerModal(),
  jinv: () => { const el = $("#jam"), cand = ME.friends.filter(f => f.id !== Jam.host && !Jam.members.some(m => m.id === f.id)); const r = el.getBoundingClientRect(); menu(cand.map(f => ({ t: f.nick, ic: "user", f: () => Jam.start(f.id) })), r.left + 20, r.top + 120) },
  jleave: async () => { if (await confirmBox(Jam.isHost() ? "Завершить сессию для всех?" : "Выйти из сессии?", Jam.isHost() ? "Завершить" : "Выйти")) Jam.leave() },
  jkick: async id => { try { await sb("DELETE", `jam_members?jam_id=eq.${Jam.id}&user_id=eq.${id}`); Jam.refresh() } catch (e) { toast(e.message) } },
  jacc: id => { $("#bellp").hidden = true; Jam.accept(id) }, jno: id => Jam.decline(id),
  editprof: () => editProfileModal(), whatsnew: () => whatsNew(), update: () => Upd.press(), logout: () => logout()
};
const refreshSocial = () => { ui.bell(); chrome(); if (S.route === "home") friendsNowFill(); if (S.route === "friends") { friendsFill(); fSearch() } else if (S.route === "profile") A.profile(S.tk) };

/* ---------- события ---------- */
document.addEventListener("click", e => {
  const d = e.target.closest("[data-do]");
  if (d) { e.preventDefault(); const s = d.dataset.do, i = s.indexOf(":"), n = i < 0 ? s : s.slice(0, i); DO[n]?.(i < 0 ? "" : s.slice(i + 1), d, e); return }
  const ext = e.target.closest("[data-ext]"); if (ext) { window.__TAURI__ ? window.__TAURI__.core.invoke("open_url", { url: ext.dataset.ext }) : window.open(ext.dataset.ext); return }
  const lk = e.target.closest("[data-like]"); if (lk) { DO.like(lk.dataset.like); return }
  const mo = e.target.closest("[data-more]"); if (mo) { const r = mo.getBoundingClientRect(); trackMenu(mo.dataset.more, r.left - 150, r.bottom + 4, mo.closest("[data-list]")?.dataset.list); return }
  const ar = e.target.closest("[data-artist]"); if (ar) { npToggle(false); go("artist", ar.dataset.artist); return }
  const pl = e.target.closest("[data-pl]"); if (pl) { go("playlist", pl.dataset.pl); return }
  const r = e.target.closest("[data-r]"); if (r) { go(r.dataset.r, r.dataset.r === "profile" ? null : undefined); return }
  const th = e.target.closest(".th[data-theme]"); if (th) { S.theme = th.dataset.theme; sv("et-theme", S.theme); document.body.dataset.theme = S.theme; $$(".th").forEach(x => x.classList.toggle("on", x === th)); return }
  const tg = e.target.closest("[data-tg]"); if (tg) { tg.classList.toggle("on"); sv("et-" + tg.dataset.tg, tg.classList.contains("on")); return }
  const a = e.target.closest("[data-a]"); if (a) {
    const k = a.dataset.a; if (k === "lyr") npToggle(); else if (k === "jam") { const j = $("#jam"); if (j.hidden) { j.hidden = false; jamRender() } else jamClose(); $("#bellp").hidden = true }
    else if (k === "pp") Player.toggle(); else if (k === "next") Player.next(); else if (k === "prev") Player.prev(); else if (k === "shuf") Player.toggleShuf(); else if (k === "rep") Player.cycleRep(); return
  }
  const adj = e.target.closest("[data-adj]"); if (adj && NP.key) { NP.adj[NP.key] = (NP.adj[NP.key] || 0) + +adj.dataset.adj; sv("et-adj", NP.adj); const v = $("#adjv"); if (v) v.textContent = ((NP.adj[NP.key] || 0) / 1000).toFixed(1) + " с"; return }
  const one = e.target.closest("[data-play-one]"); if (one) { Player.play(one.dataset.playOne, [one.dataset.playOne]); return }
  const rw = e.target.closest(".tr[data-k]"); if (rw) { const id = rw.dataset.list; Player.play(rw.dataset.k, listKeys(id)); recNote(id); return }
  const pa = e.target.closest("[data-addk]"); if (pa) return;
  if (!e.target.closest("#bellp,#bell")) $("#bellp").hidden = true;
});
document.addEventListener("contextmenu", e => { const rw = e.target.closest(".tr[data-k]"); if (rw) { e.preventDefault(); trackMenu(rw.dataset.k, e.clientX, e.clientY, rw.dataset.list) } });
document.addEventListener("input", e => {
  const id = e.target.id;
  if (id === "vol" || id === "npvol") Player.setVol(+e.target.value);
  else if (id === "glass") { S.glass = +e.target.value; sv("et-glass", S.glass); applyGlass() }
  else if (id === "q") { S.sq = e.target.value; S.stab = "tracks"; go("search"); const i = $("#q2"); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length) } }
  else if (id === "q2") { S.sq = e.target.value; debounce(runSearch, 1)(); clearTimeout(window._st); window._st = setTimeout(runSearch, 420) }
  else if (id === "fq") { S.fq = e.target.value; fSearch() }
});
/* перемотка по клику и перетаскиванию */
let seeking = null;
document.addEventListener("pointerdown", e => { const s = e.target.closest("[data-seek]"); if (!s || Player.locked()) return; seeking = s; s.setPointerCapture?.(e.pointerId); seekTo(e) });
document.addEventListener("pointermove", e => { if (seeking) seekTo(e) }); document.addEventListener("pointerup", () => { seeking = null });
function seekTo(e) { const r = seeking.getBoundingClientRect(); Player.seekFrac(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width))) }
/* перетаскивание треков в своём плейлисте */
let dragK = null;
document.addEventListener("dragstart", e => { const r = e.target.closest(".tr[draggable]"); if (r) { dragK = r.dataset.k; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", dragK) } });
document.addEventListener("dragover", e => { const r = e.target.closest(".tr[draggable]"); if (r && dragK) { e.preventDefault(); $$(".tr.drop").forEach(x => x.classList.remove("drop")); r.classList.add("drop") } });
document.addEventListener("drop", e => {
  const r = e.target.closest(".tr[draggable]"); $$(".tr.drop").forEach(x => x.classList.remove("drop")); if (!r || !dragK) return; e.preventDefault();
  const p = plById(S.param); if (!p || p.kind !== "mine") return; const to = p.tr.indexOf(r.dataset.k), from = p.tr.indexOf(dragK); dragK = null; if (from < 0 || to < 0 || from === to) return;
  p.tr.splice(to, 0, p.tr.splice(from, 1)[0]); plSaveTracks(p); $("#pl-list").innerHTML = listHtml(p.id, p.tr, { num: true, drag: true }); watchMore();
});
document.addEventListener("dragend", () => { dragK = null; $$(".tr.drop").forEach(x => x.classList.remove("drop")) });
document.addEventListener("keydown", e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); S.stab = "tracks"; go("search"); setTimeout(() => $("#q2")?.focus(), 0) }
  if (e.code === "Space" && !/INPUT|TEXTAREA|BUTTON/.test(e.target.tagName) && !$("#mdl") && S.route !== "dj") { e.preventDefault(); Player.toggle() }
  if (e.key === "Escape" && NP.open && !$("#mdl")) npToggle(false);
});
$("#gear").onclick = () => go("settings"); $("#av").onclick = () => go("profile", null);
$("#back").onclick = back; $("#bell").onclick = () => { const b = $("#bellp"); b.hidden = !b.hidden; $("#jam").hidden = true; bellRender() };
$("#whatsnew").onclick = whatsNew; $("#upd").onclick = () => Upd.press();
const W = () => window.__TAURI__?.window?.getCurrentWindow?.();
$("#wmin").onclick = () => W()?.minimize(); $("#wmax").onclick = () => W()?.toggleMaximize(); $("#wcls").onclick = () => W()?.close();

/* ---------- поиск в игле: плейлист - добавление треков ---------- */
function bindAdd() {
  const inp = $("#padd"); if (!inp) return; const p = plById(S.param);
  inp.oninput = debounce(async () => {
    const q = inp.value.trim(), box = $("#padd-res"); if (q.length < 2) { box.innerHTML = ""; return } box.innerHTML = '<div class="spin"></div>';
    try {
      const ks = (await searchTracks(q)).slice(0, 12);
      box.innerHTML = `<div class="pk" style="max-height:none">${ks.map(k => { const t = Tk.get(k); return `<div class="row">${cv(t.cover, t.title)}<span class="t"><b>${esc(t.title)}</b><small>${esc(t.artist)}</small></span><button class="pbtn ${p.tr.includes(k) ? "off" : ""}" data-padd="${esc(k)}" ${p.tr.includes(k) ? "disabled" : ""}>${p.tr.includes(k) ? "Добавлено" : "Добавить"}</button></div>` }).join("")}</div>`;
      box.onclick = e => { const b = e.target.closest("[data-padd]"); if (!b) return; plAdd(p, [b.dataset.padd]); b.textContent = "Добавлено"; b.disabled = true; b.classList.add("off"); const l = $("#pl-list"); l.innerHTML = listHtml(p.id, p.tr, { num: true, drag: true }); watchMore() };
    } catch (e) { box.innerHTML = `<p class="mut">${esc(e.message)}</p>` }
  }, 400);
}

/* ---------- экран входа ---------- */
function showAuth() {
  const el = $("#auth"); let mode = "in"; el.hidden = false;
  const draw = (msg = "") => {
    el.innerHTML = `<form class="box gl blur" autocomplete="on"><div class="lg">${$(".logo").innerHTML}</div><h2>Eternum Music</h2>
    <div class="tabs"><button type="button" class="${mode === "in" ? "on" : ""}" data-m="in">Вход</button><button type="button" class="${mode === "up" ? "on" : ""}" data-m="up">Регистрация</button></div>
    ${mode === "up" ? '<input name="nick" placeholder="Ник (его будут искать друзья)" required minlength="2" maxlength="24">' : ""}
    <input name="email" type="email" placeholder="Почта" required><input name="pass" type="password" placeholder="Пароль (от 6 символов)" required minlength="6">
    <p class="msg">${esc(msg)}</p><button class="go">${mode === "in" ? "Войти" : "Создать аккаунт"}</button></form>`;
    $$("[data-m]", el).forEach(b => b.onclick = () => { mode = b.dataset.m; draw() });
    $("form", el).onsubmit = async ev => {
      ev.preventDefault(); const f = new FormData(ev.target), btn = $(".go", el); btn.disabled = true;
      try {
        if (!sbOk()) throw new Error("Впиши ключи Supabase в ui/config.js");
        if (mode === "in") await authIn(f.get("email"), f.get("pass"));
        else if (!(await authUp(f.get("email"), f.get("pass"), f.get("nick").trim()))) { mode = "in"; return draw("Аккаунт создан. Подтверди почту по письму и войди.") }
        el.hidden = true; boot();
      } catch (e) { draw(e.message === "Invalid login credentials" ? "Неверная почта или пароль" : /already registered/i.test(e.message) ? "Эта почта уже зарегистрирована" : e.message) }
    };
  };
  draw();
}

/* ---------- запуск ---------- */
function render() {
  document.body.dataset.theme = S.theme; const v = $("#view"); const tk = ++S.tk;
  v.innerHTML = (V[S.route] || V.home)(); v.scrollTop = 0; $("#bellp").hidden = true; chrome(); topbar();
  // анимация появления экрана: заголовки, карточки и треки «въезжают» по очереди (только первые ~1.5 с, потом обновления без анимации)
  v.classList.remove("enter"); void v.offsetWidth; v.classList.add("enter"); clearTimeout(v._enT); v._enT = setTimeout(() => v.classList.remove("enter"), 1500);
  $("#back").style.visibility = S.stack.length ? "visible" : "hidden";
  const a = A[S.route]; if (a) a(tk); watchMore();
}
async function boot() {
  if (!Sess) return showAuth();
  S.user = Sess.user; loadLocal(); Player.restore(); render();
  loadCatalog(() => { if (S.route === "home") fillHome() }).catch(e => toast("Каталог: " + e.message));
  buildMixes().then(() => { if (S.route === "home") fillHome() }).catch(() => { });
  loadMe().then(() => { topbar(); chrome(); if (S.route === "home") fillHome(); else if (S.route === "friends") friendsFill(); buildMixes().then(() => S.route === "home" && fillHome()).catch(() => { }); Jam.pollInvites(); Jam.resume(); touchPresence(null) })
    .catch(e => { if (e.status === 400 || e.status === 401) return logout(); toast(/relation|table|schema|PGRST/i.test(e.message) || e.status === 404 ? "В Supabase не выполнен supabase/schema.sql. Без него не работают друзья и профили" : "Облако: " + e.message, 9000) });
  Upd.check(true).then(i => { if (i) setTimeout(() => Upd.modal(i), 1800) });   // при запуске: если есть новая версия, спрашиваем «Обновить сейчас» или «Позже»
}
setInterval(async () => {
  if (!Sess || !ME.profile) return;
  try { const more = await loadFriends(); if (more) toast("Новая заявка в друзья"); ui.bell(); if (S.route === "friends") friendsFill(); else if (S.route === "home") friendsNowFill(); chrome(); Jam.pollInvites() } catch { }
}, 12000);
setInterval(() => Upd.check(true), 30 * 60000);
applyGlass(); document.body.dataset.theme = S.theme;
boot();
