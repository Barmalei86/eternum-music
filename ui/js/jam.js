/* Eternum Music: слушать вместе. Хост выбирает треки, у гостей играет то же самое. До 4 человек */
const Jam = {
  id: null, host: null, members: [], rev: -1, queueSig: "", tm: null, hb: null, invites: [], lat: 0, busyPoll: false,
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
        this.id = row.id; this.host = myId(); this.members = []; this.rev = -1; this.queueSig = "";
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
      this.invites = this.invites.filter(i => i.jam !== jamId); this.id = jamId; this.rev = -1;
      await this.refresh(true); this.loop(); ui.jam(true); ui.bell();
    } catch (e) { toast("Не получилось войти: " + e.message) }
  },
  async decline(jamId) { try { await sb("DELETE", `jam_members?jam_id=eq.${jamId}&user_id=eq.${myId()}`) } catch { } this.invites = this.invites.filter(i => i.jam !== jamId); ui.bell() },
  async leave() {
    const id = this.id, host = this.isHost(); this.reset();
    try { host ? await sb("DELETE", `jams?id=eq.${id}`) : await sb("DELETE", `jam_members?jam_id=eq.${id}&user_id=eq.${myId()}`) } catch { }
    ui.jam(false); ui.player(); toast(host ? "Сессия завершена" : "Ты вышел из сессии");
  },
  reset() { clearInterval(this.tm); clearInterval(this.hb); this.id = this.host = null; this.members = []; this.rev = -1; this.queueSig = "" },

  loop() {
    clearInterval(this.tm); clearInterval(this.hb);
    this.tm = setInterval(() => this.refresh(), this.isHost() ? 3000 : 1500);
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
      if (this.guest()) { this.apply(s, first) }
      if (changed || first) ui.jam(false, true);
    } catch (e) { if (e.status === 401) this.reset() } finally { this.busyPoll = false }
  },

  /* Гость: подстроиться под состояние хоста */
  apply(s, first) {
    const keys = s.queue.map(reg).filter(Boolean); if (!keys.length) return;
    const same = s.rev === this.rev; this.rev = s.rev;
    Player.base = keys; Player.q = keys; Player.qi = Math.min(s.idx, keys.length - 1); Player.shuf = false;
    const key = keys[Player.qi], target = s.pos_ms + (s.playing ? s.age_ms + this.lat : 0);
    if (Player.cur !== key) { Player.load(key, s.playing, target); return }
    if (same && !first) { if (s.playing && Player.a?.paused) Player.a.play().catch(() => { }); return }
    if (Math.abs(Player.pos - target) > (s.playing ? 1600 : 700)) Player.seek(target, true);
    if (s.playing && Player.a?.paused) Player.a.play().catch(() => { });
    if (!s.playing && !Player.a?.paused) Player.a.pause();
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
  hostAdd(keys) {
    if (!this.isHost()) return; const add = keys.filter(k => !Player.q.includes(k)); if (!add.length) return toast("Эти треки уже в очереди");
    if (!Player.cur) { this.hostPlay(add, 0); return } Player.q.push(...add); Player.base.push(...add); this.queueSig = ""; this.push(true); toast(`Добавлено в очередь: ${plu(add.length)}`);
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
