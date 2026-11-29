/* Eternum Music: аккаунт и облако (Supabase): профиль, друзья, подписки, любимое, плейлисты, история */
let Sess = ld("et-sess", null);
const SB = () => C.SUPABASE_URL;
const sbOk = () => C.SUPABASE_URL && C.SUPABASE_ANON_KEY && !/ВАШ|ВСТАВЬ/.test(C.SUPABASE_URL + C.SUPABASE_ANON_KEY);
const sbH = tok => ({ apikey: C.SUPABASE_ANON_KEY, "Content-Type": "application/json", ...(tok ? { Authorization: "Bearer " + tok } : {}) });
const uk = k => k + ":" + (Sess?.user.id || "");

function setSess(d) {
  Sess = { access: d.access_token, refresh: d.refresh_token, exp: Date.now() + (d.expires_in || 3600) * 1000 - 60000,
    user: { id: d.user.id, email: d.user.email, nick: d.user.user_metadata?.nick || d.user.email.split("@")[0] } };
  sv("et-sess", Sess);
}
async function jwt() {
  if (Date.now() < Sess.exp) return Sess.access;
  setSess(await J("POST", `${SB()}/auth/v1/token?grant_type=refresh_token`, { headers: sbH(), body: JSON.stringify({ refresh_token: Sess.refresh }) }));
  return Sess.access;
}
async function sb(method, path, { body, prefer } = {}) {
  return J(method, `${SB()}/rest/v1/${path}`, { headers: { ...sbH(await jwt()), ...(prefer ? { Prefer: prefer } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined });
}
const rpc = (fn, args) => sb("POST", "rpc/" + fn, { body: args || {} });
const inList = ids => "(" + ids.map(encodeURIComponent).join(",") + ")";

/* ---------- Состояние пользователя ---------- */
const ME = { profile: null, likes: new Map(), follows: new Map(), pls: [], friends: [], incoming: [], outgoing: [], hist: [], counts: new Map(), prof: new Map(), ready: false };
const myId = () => Sess?.user.id;
const PCOLS = "id,nick,avatar,bio,last_track,last_seen";

function resetMe() {
  Object.assign(ME, { profile: null, likes: new Map(), follows: new Map(), pls: [], friends: [], incoming: [], outgoing: [], hist: [], counts: new Map(), prof: new Map(), ready: false });
}

function loadLocal() {
  ME.hist = ld(uk("et-hist"), []);
  ME.likes = new Map(ld(uk("et-likes"), []).map(t => [t.k, t]));
  ME.follows = new Map(ld(uk("et-follows"), []).map(a => [a.key, a]));
  ME.profile = ld(uk("et-profile"), null);
  ME.pls = ld(uk("et-pls"), []).map(plFromRow);
  ME.friends = ld(uk("et-friends"), []);
  ME.counts = countPlays(ME.hist);
  ME.ready = true;
}
const saveLikesLocal = () => sv(uk("et-likes"), [...ME.likes.values()]);
const saveFollowsLocal = () => sv(uk("et-follows"), [...ME.follows.values()]);

async function loadMe() {
  const id = myId();
  let rows = await sb("GET", `profiles?id=eq.${id}&select=*`);
  if (!rows?.length) rows = await sb("POST", "profiles", { body: { id, nick: Sess.user.nick }, prefer: "return=representation" });
  ME.profile = rows[0]; sv(uk("et-profile"), { ...ME.profile, banner: undefined });
  ME.prof.set(id, ME.profile);
  const [likes, follows, pls, hist] = await Promise.allSettled([
    sb("GET", `likes?user_id=eq.${id}&select=track&order=created_at.desc&limit=3000`),
    sb("GET", `follows?user_id=eq.${id}&select=artist_key,artist&order=created_at.desc`),
    sb("GET", `playlists?owner=eq.${id}&select=id,name,description,cover,is_public,tracks,updated_at&order=updated_at.desc`),
    sb("GET", `history?user_id=eq.${id}&select=track,played_at&order=played_at.desc&limit=1000`)
  ]);
  if (likes.status === "fulfilled") { ME.likes = new Map(likes.value.map(r => [r.track.k, r.track])); saveLikesLocal() }
  if (follows.status === "fulfilled") { ME.follows = new Map(follows.value.map(r => [r.artist_key, { key: r.artist_key, ...r.artist }])); saveFollowsLocal() }
  if (pls.status === "fulfilled") { ME.pls = pls.value.map(plFromRow); sv(uk("et-pls"), pls.value) }
  if (hist.status === "fulfilled" && hist.value.length) {
    ME.hist = hist.value.map(r => ({ k: r.track.k, t: r.track, at: Date.parse(r.played_at) })); sv(uk("et-hist"), ME.hist.slice(0, 300));
    ME.counts = countPlays(ME.hist);
    publishTop();
  }
  await loadFriends();
}

/* ---------- Профиль ---------- */
async function saveProfile(patch) {
  try { await sb("PATCH", `profiles?id=eq.${myId()}`, { body: patch, prefer: "return=minimal" }) }
  catch (e) { throw new Error(e.status === 409 || /duplicate|unique/i.test(e.message) ? "Этот ник уже занят" : e.message) }
  ME.profile = Object.assign(ME.profile || { id: myId() }, patch); sv(uk("et-profile"), { ...ME.profile, banner: undefined });
  if (patch.nick) { Sess.user.nick = patch.nick; sv("et-sess", Sess) }
}
async function getProfiles(ids, force) {
  const need = ids.filter(i => force || !ME.prof.has(i));
  if (need.length) (await sb("GET", `profiles?id=in.${inList(need)}&select=${PCOLS}`) || []).forEach(p => ME.prof.set(p.id, p));
  return ids.map(i => ME.prof.get(i)).filter(Boolean);
}
async function getFullProfile(id) {
  const p = (await sb("GET", `profiles?id=eq.${id}&select=*`))?.[0]; if (!p) throw new Error("Профиль не найден");
  ME.prof.set(id, { ...p, banner: undefined }); return p;
}
async function searchPeople(q) {
  const s = q.replace(/[*%,()]/g, " ").trim(); if (s.length < 2) return [];
  return (await sb("GET", `profiles?nick=ilike.${encodeURIComponent("*" + s + "*")}&id=neq.${myId()}&select=${PCOLS}&limit=20`)) || [];
}

/* ---------- Друзья ---------- */
async function loadFriends() {
  const id = myId();
  const rows = await sb("GET", `friendships?or=${encodeURIComponent(`(requester.eq.${id},addressee.eq.${id})`)}&select=id,requester,addressee,status,created_at`) || [];
  const other = r => r.requester === id ? r.addressee : r.requester;
  const ids = [...new Set(rows.map(other))];
  if (ids.length) await getProfiles(ids, true);
  const prof = r => ME.prof.get(other(r));
  const add = (r, extra) => prof(r) ? { fid: r.id, ...prof(r), ...extra } : null;
  const old = ME.incoming.length;
  ME.friends = rows.filter(r => r.status === "accepted").map(r => add(r)).filter(Boolean);
  ME.incoming = rows.filter(r => r.status === "pending" && r.addressee === id).map(r => add(r)).filter(Boolean);
  ME.outgoing = rows.filter(r => r.status === "pending" && r.requester === id).map(r => add(r)).filter(Boolean);
  sv(uk("et-friends"), ME.friends.map(f => ({ ...f, last_track: undefined })));
  return ME.incoming.length > old;
}
const friendState = id => ME.friends.some(f => f.id === id) ? "friend" : ME.incoming.some(f => f.id === id) ? "incoming" : ME.outgoing.some(f => f.id === id) ? "outgoing" : "none";
async function addFriend(id) {
  const inc = ME.incoming.find(f => f.id === id);
  if (inc) return respondFriend(inc.fid, true);
  await sb("POST", "friendships", { body: { requester: myId(), addressee: id, status: "pending" }, prefer: "return=minimal" });
  await loadFriends();
}
async function respondFriend(fid, ok) {
  if (ok) await sb("PATCH", `friendships?id=eq.${fid}`, { body: { status: "accepted" }, prefer: "return=minimal" });
  else await sb("DELETE", `friendships?id=eq.${fid}`);
  await loadFriends();
}
async function removeFriend(id) {
  const f = [...ME.friends, ...ME.outgoing, ...ME.incoming].find(x => x.id === id); if (!f) return;
  await sb("DELETE", `friendships?id=eq.${f.fid}`); await loadFriends();
}
async function friendsOf(userId) {
  const rows = await sb("GET", `friendships?status=eq.accepted&or=${encodeURIComponent(`(requester.eq.${userId},addressee.eq.${userId})`)}&select=requester,addressee`) || [];
  const ids = rows.map(r => r.requester === userId ? r.addressee : r.requester);
  return ids.length ? getProfiles(ids) : [];
}

/* ---------- Любимое и подписки ---------- */
const isLiked = k => ME.likes.has(k);
async function toggleLike(t) {
  const k = t.k, id = myId();
  if (ME.likes.has(k)) { ME.likes.delete(k); saveLikesLocal(); sb("DELETE", `likes?user_id=eq.${id}&track_key=eq.${encodeURIComponent(k)}`).catch(e => toast(e.message)) }
  else { ME.likes = new Map([[k, slim(t)], ...ME.likes]); saveLikesLocal(); sb("POST", "likes", { body: { user_id: id, track_key: k, track: slim(t) }, prefer: "resolution=merge-duplicates,return=minimal" }).catch(e => toast(e.message)) }
}
const isFollowing = key => ME.follows.has(key);
async function toggleFollow(a) { // a: {key,name,img}
  const id = myId();
  if (ME.follows.has(a.key)) { ME.follows.delete(a.key); saveFollowsLocal(); sb("DELETE", `follows?user_id=eq.${id}&artist_key=eq.${encodeURIComponent(a.key)}`).catch(e => toast(e.message)) }
  else { ME.follows = new Map([[a.key, a], ...ME.follows]); saveFollowsLocal(); sb("POST", "follows", { body: { user_id: id, artist_key: a.key, artist: { name: a.name, img: a.img } }, prefer: "resolution=merge-duplicates,return=minimal" }).catch(e => toast(e.message)) }
}

/* ---------- Мои плейлисты ---------- */
function plFromRow(r) {
  const tracks = (r.tracks || []).map(reg).filter(Boolean);
  const pl = { id: "me:" + r.id, rid: r.id, kind: "mine", name: r.name, desc: r.description || "", cover: r.cover || null, pub: !!r.is_public, tr: tracks, loaded: true, owner: r.owner || myId(), updated: r.updated_at };
  PL.set(pl.id, pl); return pl;
}
async function plCreate(name, { tracks = [], desc = "", pub = false } = {}) {
  const row = (await sb("POST", "playlists", { body: { owner: myId(), name: name.trim().slice(0, 80) || "Новый плейлист", description: desc, is_public: pub, tracks: tracks.map(slim) }, prefer: "return=representation" }))[0];
  const pl = plFromRow(row); ME.pls.unshift(pl); sv(uk("et-pls"), ME.pls.map(plToRow)); return pl;
}
const plToRow = p => ({ id: p.rid, name: p.name, description: p.desc, cover: p.cover, is_public: p.pub, tracks: p.tr.map(k => slim(Tk.get(k))), updated_at: p.updated });
async function plUpdate(pl, patch) { // patch: name, desc, cover, pub
  const body = { updated_at: new Date().toISOString() };
  if ("name" in patch) { pl.name = patch.name.trim().slice(0, 80) || pl.name; body.name = pl.name }
  if ("desc" in patch) { pl.desc = patch.desc.slice(0, 300); body.description = pl.desc }
  if ("cover" in patch) { pl.cover = patch.cover; body.cover = patch.cover }
  if ("pub" in patch) { pl.pub = !!patch.pub; body.is_public = pl.pub }
  await sb("PATCH", `playlists?id=eq.${pl.rid}`, { body, prefer: "return=minimal" });
  sv(uk("et-pls"), ME.pls.map(plToRow));
}
const plPush = new Map();
function plSaveTracks(pl) { // с задержкой, чтобы не слать запрос на каждое перетаскивание
  sv(uk("et-pls"), ME.pls.map(plToRow));
  clearTimeout(plPush.get(pl.id));
  plPush.set(pl.id, setTimeout(() => sb("PATCH", `playlists?id=eq.${pl.rid}`, { body: { tracks: pl.tr.map(k => slim(Tk.get(k))), updated_at: new Date().toISOString() }, prefer: "return=minimal" }).catch(e => toast("Плейлист не сохранился: " + e.message)), 500));
}
function plAdd(pl, keys) {
  const add = keys.filter(k => !pl.tr.includes(k)); if (!add.length) return 0;
  pl.tr.push(...add); plSaveTracks(pl); return add.length;
}
function plRemove(pl, key) { pl.tr = pl.tr.filter(k => k !== key); plSaveTracks(pl) }
async function plDelete(pl) {
  await sb("DELETE", `playlists?id=eq.${pl.rid}`);
  ME.pls = ME.pls.filter(p => p !== pl); PL.delete(pl.id); sv(uk("et-pls"), ME.pls.map(plToRow));
}
async function plsOf(userId) { // открытые плейлисты пользователя
  const rows = await sb("GET", `playlists?owner=eq.${userId}&is_public=eq.true&select=id,name,description,cover,track_count,tracks,updated_at&order=updated_at.desc`) || [];
  return rows.map(r => { const pl = plFromRow({ ...r, owner: userId }); PL.delete(pl.id); pl.id = "pu:" + r.id; pl.kind = "public"; pl.count = r.track_count; PL.set(pl.id, pl); return pl });
}

/* ---------- История прослушивания и «сейчас слушает» ---------- */
function pushHistory(t) {
  const e = { k: t.k, t: slim(t), at: Date.now() };
  ME.hist.unshift(e); countPlay(ME.counts, e); ME.hist.length = Math.min(ME.hist.length, 500); sv(uk("et-hist"), ME.hist.slice(0, 300));
  if (!Sess) return;
  sb("POST", "history", { body: { user_id: myId(), track: e.t }, prefer: "return=minimal" }).catch(() => { });
}
/* Самый любимый трек: тот, что чаще всего включали (по последней 1000 прослушиваний). При равенстве побеждает более свежий */
function countPlay(map, e) { const c = map.get(e.k); if (c) c.n++; else map.set(e.k, { n: 1, t: e.t }); return map }
const countPlays = hist => hist.reduce(countPlay, new Map());
function favTrack() {
  let best = null; for (const c of ME.counts.values()) if (!best || c.n > best.n) best = c;
  return best ? { ...best.t, n: best.n } : null;
}
function publishTop() {
  const top = favTrack(); if (!Sess || !ME.profile || !top) return;
  const lt = ME.profile.last_track = { ...(ME.profile.last_track || {}), top };
  sb("PATCH", `profiles?id=eq.${myId()}`, { body: { last_track: lt }, prefer: "return=minimal" }).catch(() => { });
}
function touchPresence(t) {
  if (!Sess || !ME.profile) return;
  const body = { last_seen: new Date().toISOString() }; if (t) body.last_track = ME.profile.last_track = { ...slim(t), at: Date.now(), top: favTrack() || undefined };
  sb("PATCH", `profiles?id=eq.${myId()}`, { body, prefer: "return=minimal" }).catch(() => { });
}
setInterval(() => { if (Sess && ME.profile) touchPresence(Listen.playing() ? Player.t : null) }, 60000);
const isOnline = p => p?.last_seen && Date.now() - Date.parse(p.last_seen) < 150000;

/* ---------- Вход и регистрация ---------- */
async function authIn(email, pass) { setSess(await J("POST", `${SB()}/auth/v1/token?grant_type=password`, { headers: sbH(), body: JSON.stringify({ email, password: pass }) })) }
async function authUp(email, pass, nick) {
  const d = await J("POST", `${SB()}/auth/v1/signup`, { headers: sbH(), body: JSON.stringify({ email, password: pass, data: { nick } }) });
  if (!d.access_token) return false; setSess(d); return true;
}
function logout() { if (typeof DJ !== "undefined") DJ.reset(); Sess = null; localStorage.removeItem("et-sess"); resetMe(); Player?.stop?.(); showAuth() }

/* ---------- Часы прослушивания ----------
   Считаем секунды, пока музыка реально играет (пауза, загрузка и поиск версии не считаются).
   Всё копится локально, а раз в полминуты отправляется в профиль (supabase/listen_123.sql). Без этой SQL-функции время видно только тебе. */
const Listen = {
  loc: null, uid: null, pend: 0, bad: 0, saveAt: 0, flushAt: 0, synced: false,
  playing() { const P = typeof Player !== "undefined" ? Player : null; if (!P || !P.playing || P.resolving) return false; return P.mode === "yt" || P.mode === "mx" ? true : P.mode === "au" ? !!P.a && !P.a.paused && !P.a.ended && P.a.readyState > 2 : false },
  local() { if (this.loc === null || this.uid !== myId()) { this.uid = myId(); this.loc = ld(uk("et-listen"), 0); this.pend = 0; this.synced = false; this.bad = 0 } return this.loc },
  cloud() { const v = ME.profile?.listen_ms; return v == null ? null : Number(v) || 0 },
  show() { const c = this.cloud(); return c === null ? this.local() : c + this.pend },
  async flush() {
    if (!Sess || !ME.profile || this.bad >= 3) return;
    const c = this.cloud(); if (c === null) return;   // колонки в базе ещё нет: время копится только локально
    let send = this.pend; if (!this.synced) send = Math.max(send, this.local() - c);   // один раз догоняем накопленное до установки SQL
    if (send < 15000) return;
    const sent = this.pend;
    try { await rpc("add_listen", { ms: Math.round(send) }); this.synced = true; this.pend = Math.max(0, this.pend - sent); ME.profile.listen_ms = c + send; this.bad = 0 }
    catch (e) { this.bad++ }
  },
  tick() {
    this.local();
    if (this.playing()) { this.loc += 1000; this.pend += 1000 }
    const n = Date.now();
    if (n - this.saveAt > 10000) { this.saveAt = n; sv(uk("et-listen"), this.loc) }
    if (n - this.flushAt > 30000) { this.flushAt = n; this.flush() }
    const el = document.getElementById("lstat"); if (el && el.dataset.own === "1") el.textContent = fmtListen(this.show());
  }
};
setInterval(() => Listen.tick(), 1000);
function fmtListen(ms) {
  const m = Math.floor((ms || 0) / 60000), h = Math.floor(m / 60);
  return h >= 100 ? h + " ч" : h >= 1 ? h + " ч " + (m % 60) + " мин" : m + " мин";
}
