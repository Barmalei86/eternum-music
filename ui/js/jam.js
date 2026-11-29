/* Eternum Music: слушать вместе. Хост ведёт плеер, у гостей играет то же самое. До 4 человек.
   Гости могут добавлять свои треки в очередь, ставить на паузу и пропускать: они шлют команды хосту (jam_cmd), хост их выполняет. */
const Jam = {
  id: null, host: null, members: [], rev: -1, queueSig: "", tm: null, hb: null, invites: [], lat: 0, busyPoll: false, cmdDone: 0,
  active() { return !!this.id },
  isHost() { return !!this.id && this.host === myId() },
  guest() { return !!this.id && this.host !== myId() },
  size() { return 1 + this.members.length },

  async start(friendId) {
    if (this.guest()) return toast("Ты гость в чужой сессии. Выйди, чтобы создать свою");
    if (this.isHost() && this.size() >= 4) return toast("В сессии максимум 4 человека");
    try {
      if (!this.id) {
        const row = (await sb("POST", "jams", { body: { host: myId() }, prefer: "return=representation" }))[0];
        this.id = row.id; this.host = myId(); this.members = []; this.rev = -1; this.queueSig = ""; this.cmdDone = 0;
        if (Player.cur) this.push(true);
        this.loop();
      }
      if (friendId) {
        if (this.members.some(m => m.id === friendId)) toast("Этот друг уже приглашён");
        else { await sb("POST", "jam_members", { body: { jam_id: this.id, user_id: friendId, status: "invited" }, prefer: "return=minimal" }); const p = ME.prof.get(friendId); toast(`Приглашение отправлено${p ? ": " + p.nick : ""}`) }
      }
      await this.refresh(); ui.jam(true);
    } catch (e) { toast(/Максимум/.test(e.message) ? "В сессии максимум 4 человека" : "Не получилось: " + e.message) }
  },
  async accept(jamId) {
    try {
      await sb("PATCH", `jam_members?jam_id=eq.${jamId}&user_id=eq.${myId()}`, { body: { status: "joined" }, prefer: "return=minimal" });
      this.invites = this.invites.filter(i => i.jam !== jamId); Player.stop(); this.id = jamId; this.rev = -1; this.cmdDone = 0;   // свой трек не должен играть вместе с общим
      await this.refresh(true); this.loop(); ui.jam(true); ui.bell();
    } catch (e) { toast("Не получилось войти: " + e.message) }
  },
  async decline(jamId) { try { await sb("DELETE", `jam_members?jam_id=eq.${jamId}&user_id=eq.${myId()}`) } catch { } this.invites = this.invites.filter(i => i.jam !== jamId); ui.bell() },
  async leave() {
    const id = this.id, host = this.isHost(); this.reset();
    try { host ? await sb("DELETE", `jams?id=eq.${id}`) : await sb("DELETE", `jam_members?jam_id=eq.${id}&user_id=eq.${myId()}`) } catch { }
    ui.jam(false); ui.player(); toast(host ? "Сессия завершена" : "Ты вышел из сессии");
  },
  reset() { clearInterval(this.tm); clearInterval(this.hb); this.id = this.host = null; this.members = []; this.rev = -1; this.queueSig = ""; this.cmdDone = 0 },

  loop() {
    clearInterval(this.tm); clearInterval(this.hb);
    this.tm = setInterval(() => this.refresh(), this.isHost() ? 1000 : 1500);   // хост опрашивает чаще: так команды гостей выполняются быстро
    this.hb = setInterval(() => { if (this.isHost() && Player.playing) this.push() }, 4000);
  },
  async refresh(first) {
    if (!this.id || this.busyPoll) return; this.busyPoll = true;
    try {
      const t0 = performance.now(), s = await rpc("jam_get", { p_jam: this.id }); this.lat = (performance.now() - t0) / 2;
      if (!s) { const was = this.guest(); this.reset(); ui.jam(false); ui.player(); if (was) toast("Хост завершил сессию"); return }
      this.host = s.host; const ids = [s.host, ...s.members.map(m => m.id)]; await getProfiles(ids);
      const sig = JSON.stringify(s.members); const changed = sig !== this._msig; this._msig = sig;
      this.members = s.members.map(m => ({ ...m, ...ME.prof.get(m.id) }));
      if (this.guest()) { this.apply(s, first) } else if (this.isHost()) await this.runCmds(s);
      if (changed || first) ui.jam(false, true);
    } catch (e) { if (e.status === 401) this.reset() } finally { this.busyPoll = false }
  },

  /* Гость: подстроиться под состояние хоста */
  apply(s, first) {
    const keys = s.queue.map(reg).filter(Boolean);
    if (!keys.length) { if (first) Player.stop(); return }   // у хоста пока пусто: свой трек гостя не играет
    const same = s.rev === this.rev; this.rev = s.rev;
    Player.base = keys; Player.q = keys; Player.qi = Math.min(s.idx, keys.length - 1); Player.shuf = false;
    const key = keys[Player.qi], target = s.pos_ms + (s.playing ? s.age_ms + this.lat : 0);
    if (Player.cur !== key) { Player.load(key, s.playing, target); return }
    if (Player.resolving || !Player.mode) return;   // трек ещё запускается
    if (same && !first) { if (s.playing) Player.setPlay(true); return }
    if (Math.abs(Player.pos - target) > (s.playing ? 1600 : 700)) Player.seek(target, true);
    Player.setPlay(s.playing);   // учитывает режим: YouTube или обычный аудио-поток
  },

  /* Хост: отправить состояние плеера */
  onPlayer() { if (!this.isHost()) return; clearTimeout(this._pt); this._pt = setTimeout(() => this.push(), 250) },
  push(force) {
    if (!this.isHost() || !Player.cur) return;
    const sig = Player.q.join("|"), q = force || sig !== this.queueSig ? Player.q.map(k => slim(Tk.get(k))) : null;
    if (q) this.queueSig = sig;
    rpc("jam_set", { p_jam: this.id, p_queue: q, p_idx: Player.qi, p_playing: Player.playing, p_pos: Math.round(Player.pos) }).catch(e => { if (q) this.queueSig = ""; toast("Сессия: " + e.message) });
  },
  hostPlay(keys, start = 0) { if (!this.isHost()) return; Player.play(keys[start], keys); this.queueSig = ""; this.push(true) },
  hostAdd(keys, next, quiet) {
    if (!this.isHost()) return 0; const add = keys.filter(k => !Player.q.includes(k));
    if (!add.length) { if (!quiet) toast("Эти треки уже в очереди"); return 0 }
    if (!Player.cur) { this.hostPlay(add, 0); return add.length }
    const at = next ? Player.qi + 1 : Player.q.length; Player.q.splice(at, 0, ...add); Player.base.push(...add.filter(k => !Player.base.includes(k)));
    this.queueSig = ""; this.push(true); if (!quiet) toast(`${next ? "Сыграет следующим" : "Добавлено в очередь"}: ${plu(add.length)}`); return add.length;
  },
  /* Добавить в общую очередь: хост кладёт сам, гость отправляет хосту */
  add(keys, next) { if (this.isHost()) return this.hostAdd(keys, next); if (this.guest()) return this.guestAdd(keys, next) },
  async guestAdd(keys, next) {
    const fresh = keys.filter(k => !Player.q.includes(k)); if (!fresh.length) return toast("Эти треки уже в очереди");
    const tracks = fresh.slice(0, 20).map(k => slim(Tk.get(k))).filter(t => t && t.k);
    if (!tracks.length) return;
    if (await this.cmd({ c: "add", tracks, next: !!next })) toast(tracks.length === 1 ? `Отправлено в общую очередь: «${tracks[0].title}»` : `Отправлено в общую очередь: ${plu(tracks.length)}`);
  },
  /* Кнопки плеера у гостя: пауза/играть, дальше, назад */
  remote(kind) {
    if (!this.guest()) return;
    if (kind === "pp") { if (!Player.cur) return toast("В очереди пока ничего нет. Добавь трек"); return this.cmd({ c: "pp", want: !Player.playing }) }
    if (!Player.cur) return;
    return this.cmd({ c: kind });
  },
  async cmd(o) {
    if (!this.guest()) return false;
    try { await rpc("jam_cmd", { p_jam: this.id, p_cmd: o }); setTimeout(() => this.refresh(), 1300); setTimeout(() => this.refresh(), 2600); return true }
    catch (e) { toast(/find the function|jam_cmd|schema cache/i.test(e.message) ? "Нужно один раз обновить базу: выполни supabase/jam_122.sql в Supabase (SQL Editor)" : "Сессия: " + e.message); return false }
  },

  /* Хост: выполнить команды гостей */
  async runCmds(s) {
    const list = (s.cmds || []).filter(c => c && c.n > this.cmdDone).sort((a, b) => a.n - b.n); if (!list.length) return;
    this.cmdDone = list[list.length - 1].n;
    for (const c of list) { if (s.now_ms && c.at && s.now_ms - c.at > 90000) continue; try { this.exec(c) } catch { } }   // старше 90 секунд не выполняем
    rpc("jam_ack", { p_jam: this.id, p_upto: this.cmdDone }).catch(() => { });
  },
  exec(c) {
    if (!c || c.by === myId()) return;
    const who = ME.prof.get(c.by)?.nick || "Гость";
    if (c.c === "add") {
      const keys = (Array.isArray(c.tracks) ? c.tracks : []).slice(0, 20).map(cleanTrack).filter(Boolean).map(reg).filter(Boolean); if (!keys.length) return;
      const n = this.hostAdd(keys, !!c.next, true);
      if (n) toast(`${who} добавил${n === 1 ? ": «" + Tk.get(keys.find(k => Player.q.includes(k)) || keys[0])?.title + "»" : " " + plu(n)}`);
    } else if (c.c === "pp") {
      if (!Player.cur) return; const want = c.want !== false; if (want === Player.playing) return;
      Player.toggle(); toast(`${who} ${want ? "включил" : "поставил на паузу"}`);
    } else if (c.c === "next") { if (Player.cur) { Player.next(); toast(`${who} пропустил трек`) } }
    else if (c.c === "prev") { if (Player.cur) Player.prev() }
  },

  async pollInvites() {
    if (!Sess) return;
    try {
      const rows = await sb("GET", `jam_members?user_id=eq.${myId()}&status=eq.invited&select=jam_id,invited_at`) || [], out = [];
      for (const r of rows) { const s = await rpc("jam_get", { p_jam: r.jam_id }).catch(() => null); if (!s) continue; const [p] = await getProfiles([s.host]); out.push({ jam: r.jam_id, host: p || { nick: "Друг" }, at: r.invited_at }) }
      const fresh = out.filter(i => !this.invites.some(o => o.jam === i.jam)); this.invites = out;
      if (fresh.length) toast(`${fresh[0].host.nick} зовёт слушать вместе`); ui.bell();
    } catch { }
  },
  async resume() {
    try {
      const mine = (await sb("GET", `jams?host=eq.${myId()}&select=id&order=created_at.desc&limit=3`)) || [], joined = (await sb("GET", `jam_members?user_id=eq.${myId()}&status=eq.joined&select=jam_id`)) || [];
      for (const j of [...mine.map(x => ({ id: x.id, h: 1 })), ...joined.map(x => ({ id: x.jam_id }))]) {
        const s = await rpc("jam_get", { p_jam: j.id }).catch(() => null); if (!s) continue;
        if (s.age_ms > 600000 || this.id) { if (j.h) await sb("DELETE", `jams?id=eq.${j.id}`).catch(() => { }); continue }
        this.id = j.id; this.host = s.host; this.rev = -1; this.loop(); await this.refresh(true); ui.jam(false, true); return;
      }
    } catch { }
  }
};

/* Трек от гостя нельзя принимать как есть: оставляем только известные поля, ссылки только http(s) */
function cleanTrack(o) {
  if (!o || typeof o !== "object" || typeof o.k !== "string" || o.k.length > 200 || typeof o.title !== "string" || !o.title) return null;
  const s = (v, n = 300) => typeof v === "string" ? v.slice(0, n) : undefined, u = v => typeof v === "string" && /^https?:\/\//i.test(v) ? v.slice(0, 1500) : undefined;
  return { k: o.k, src: s(o.src, 30), uri: u(o.uri), title: s(o.title), artist: s(o.artist) || "", aid: typeof o.aid === "number" || typeof o.aid === "string" ? o.aid : undefined,
    ms: Number.isFinite(+o.ms) ? Math.max(0, Math.min(+o.ms, 3.6e6)) : 0, cover: u(o.cover), big: u(o.big), genre: s(o.genre, 60) };
}
