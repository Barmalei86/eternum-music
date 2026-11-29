/* Eternum Music: DJ-пульт (две деки, микшер, запись) и миксы: облако, список, проигрывание как обычного трека.
   Звук и логика: djcore.js. Таблица в базе: supabase/mix_141.sql */

/* ---------- Миксы в облаке ---------- */
const MX_COLS = "id,owner,name,is_public,duration_ms,score,covers";
const mxDrafts = () => ld(uk("et-mxdraft"), []);   // то, что не удалось отправить в облако, не теряется
const mxSaveDrafts = a => { try { localStorage.setItem(uk("et-mxdraft"), JSON.stringify(a)); return true } catch { return false } };
const mxLocal = id => String(id).startsWith("local-");
const mxErr = e => /mixes|relation|schema|PGRST/i.test(e.message) || e.status === 404 ? "В Supabase не выполнен supabase/mix_141.sql" : e.message;
function mxTrack(r, by) {
  const k = "mx:" + r.id, old = Tk.get(k);
  const t = { k, src: "mix", uri: null, title: r.name, artist: by || old?.artist || "DJ", ms: r.duration_ms, cover: okImg(r.covers?.[0]), genre: "" };
  old ? Object.assign(old, t) : Tk.set(k, t); return k;
}
async function mxGet(id) {
  const r = mxLocal(id) ? mxDrafts().find(x => x.id === id) : (await sb("GET", `mixes?id=eq.${encodeURIComponent(id)}&select=recipe`))?.[0];
  if (!r) throw new Error("Микс удалён или закрыт автором");
  const rec = DjCore.clean(r.recipe); if (!rec) throw new Error("Микс повреждён"); return rec;
}
async function mxCreate(row) {
  try { return (await sb("POST", "mixes", { body: row, prefer: "return=representation" }))[0] }
  catch (e) {
    const d = { ...row, id: "local-" + Date.now() };
    const ok = mxSaveDrafts([d, ...mxDrafts()]);
    toast(ok ? `Микс сохранён только на этом компьютере. ${mxErr(e)}` : `Микс не сохранился: ${mxErr(e)}`, 9000);
    return ok ? d : null;
  }
}
async function mxUpdate(id, patch) {
  if (mxLocal(id)) mxSaveDrafts(mxDrafts().map(d => d.id === id ? { ...d, ...patch } : d));
  else await sb("PATCH", `mixes?id=eq.${id}`, { body: patch, prefer: "return=minimal" });
  const t = Tk.get("mx:" + id); if (t && patch.name) t.title = patch.name;
}
async function mxDelete(id) {
  if (mxLocal(id)) mxSaveDrafts(mxDrafts().filter(d => d.id !== id));
  else await sb("DELETE", `mixes?id=eq.${id}`);
  if (Player.cur === "mx:" + id) Player.stop();
}

/* ---------- Проигрывание микса в обычном плеере (режим "mx") ---------- */
const MixPlay = {
  rig: null, rp: null, timer: 0, want: false, at: 0, tok: 0,
  pos() { return this.rp ? this.rp.time() : this.at },
  get dur() { return this.rp?.rec.dur || 0 },
  async load(t, auto, pos) {
    this.stop(); const my = this.tok, stale = () => my !== this.tok;
    this.want = auto; this.at = pos / 1000; Player.resolving = true; ui.player(true);
    try {
      const rec = await mxGet(t.k.slice(3)); if (stale()) return;
      DjAudio.keep = new Set(rec.tr.map(x => x.k));
      for (const x of rec.tr) { await DjAudio.load(x); if (stale()) return }
      this.rig ||= new DjRig(DjAudio.context(), k => DjAudio.get(k)); this.volume();
      this.rp = new DjReplay(this.rig, rec); this.rp.at = Math.min(this.at, rec.dur);
      t.ms = Math.round(rec.dur * 1000); Player.resolving = false; Player.skips = 0;
      if (this.want) this.play(); else { Player.playing = false; ui.player(true) }
    } catch (e) {
      if (stale()) return; Player.resolving = false; Player.playing = false; ui.player(); toast(`«${t.title}»: ${mxErr(e)}`);
      if (!Player.locked() && Player.q.length > 1 && ++Player.skips <= 3) Player.next(true, true);
    }
  },
  play() {
    if (!this.rp) return; DjAudio.context(); if (this.rp.at >= this.dur - .05) this.rp.at = 0;
    this.rp.start(this.rp.at); clearInterval(this.timer); this.timer = setInterval(() => this.tick(), 100);
    Player.playing = true; Player.save(); ui.player(true); Player.ev("play");
  },
  pause() { if (!this.rp) return; this.rp.pause(); clearInterval(this.timer); Player.set(false) },
  toggle() { if (!this.rp) { this.want = !this.want; Player.playing = this.want; return ui.player() } this.rp.running ? this.pause() : this.play() },
  set(on) { if (this.rp && on !== this.rp.running) this.toggle() },
  seek(s) { if (!this.rp) this.at = s; else if (this.rp.running) this.rp.start(s); else this.rp.at = Math.max(0, Math.min(this.dur, s)) },
  tick() {
    if (!this.rp?.running) return;
    this.rp.tick(); Player.tickCount();
    if (this.rp.time() >= this.dur) { this.rp.pause(); this.rp.at = this.dur; clearInterval(this.timer); Player.finished() }
  },
  stop() { this.tok++; clearInterval(this.timer); if (this.rp?.running) this.rp.pause(); this.rp = null; this.at = 0 },
  volume() { if (this.rig) this.rig.out.gain.value = volGain(Player.vol) }
};

/* ---------- Пульт ---------- */
const DJ = {
  tab: "deck", rig: null, s: DjCore.state(), info: [null, null], load_: [0, 0], rec: null, score: 0, timer: 0, raf: 0, drag: null,
  uses(k) { return this.s.d.some(d => d.k === k) },
  now() { return this.rig.ctx.currentTime },
  ensure() {
    const ctx = DjAudio.context();
    if (!this.rig) { this.rig = new DjRig(ctx, k => DjAudio.get(k)); this.rig.reset(this.s, ctx.currentTime, ctx.currentTime); this.timer = setInterval(() => this.tick(), 100) }
    this.volume(); return this.rig;
  },
  volume() { if (this.rig) this.rig.out.gain.value = volGain(Player.vol) },
  /* Любое действие диджея проходит здесь: меняет состояние, звук и, если идёт запись, попадает в партитуру */
  act(ev) {
    this.ensure(); ev.t = this.now() + .008; DjCore.apply(this.s, ev); this.rig.apply(this.s, ev, ev.t);
    const R = this.rec; if (!R) return;
    const r = { ...ev, t: Math.max(0, +(ev.t - R.t0).toFixed(5)) }, last = R.ev[R.ev.length - 1];
    if (["set", "x", "rate"].includes(r.e) && last && last.e === r.e && last.d === r.d && last.p === r.p && r.t - last.t < .05) last.v = r.v;   // движение ручки: не чаще 20 раз в секунду
    else R.ev.push(r);
  },
  async loadDeck(i, key) {
    const t = Tk.get(key); if (!t) return;
    if (this.s.d[i].playing) return toast(`Дека ${"AB"[i]} играет. Сначала поставь её на паузу`);
    const my = ++this.load_[i], old = this.info[i];
    this.ensure(); this.info[i] = { ...old, loading: t.title }; this.paint(true);
    try {
      const { buf } = await DjAudio.load(t); await sleep(30); if (my !== this.load_[i]) return;
      const mono = DjAudio.mono(buf), beat = DjCore.bpm(mono, buf.sampleRate), peaks = this.peaks(mono);
      if (this.s.d[i].playing) { this.info[i] = old; this.paint(true); return toast("Деку уже запустили, трек не загружен") }
      this.info[i] = { t, beat, peaks };
      if (this.rec) this.rec.tr.set(key, slim(t));
      this.act({ e: "load", d: i, k: key, dur: buf.duration });
    } catch (e) { if (my !== this.load_[i]) return; this.info[i] = old; toast(e.message) }
    this.paint(true);
  },
  peaks(m, n = 400) { const out = new Float32Array(n), w = Math.floor(m.length / n) || 1; let max = .001; for (let i = 0; i < n; i++) { let s = 0; for (let j = i * w, e = Math.min(m.length, j + w); j < e; j += 4) s += m[j] * m[j]; out[i] = Math.sqrt(s * 4 / w); max = Math.max(max, out[i]) } return out.map(v => v / max) },
  send(key) {
    const d = this.s.d, i = !d[0].k ? 0 : !d[1].k ? 1 : !d[0].playing ? 0 : !d[1].playing ? 1 : -1;
    if (i < 0) return toast("Обе деки играют. Поставь одну на паузу");
    this.tab = "deck"; go("dj"); this.loadDeck(i, key);
  },

  /* Плеер приложения и пульт не играют одновременно */
  hush() {
    if (Player.locked()) { toast("Ты гость в совместной сессии. Выйди из неё, чтобы играть на пульте"); return false }
    Player.hush(); return true;
  },
  yield() {
    if (this.rec) this.recStop();
    if (this.rig) this.s.d.forEach((d, i) => { if (d.playing) this.act({ e: "pause", d: i }) });
    this.paint();
  },
  reset() { this.rec = null; clearInterval(this.timer); this.rig?.kill(); this.rig = null; this.s = DjCore.state(); this.info = [null, null]; this.load_ = this.load_.map(x => x + 1); this.tab = "deck" },

  play(i) {
    const d = this.s.d[i]; if (!d.k) return this.picker(i);
    if (d.playing) return this.act({ e: "pause", d: i });
    if (!this.hush()) return; this.ensure();
    if (DjCore.pos(d, this.now()) >= d.dur - .05) this.act({ e: "seek", d: i, v: d.cue < d.dur - .1 ? d.cue : 0 });
    this.act({ e: "play", d: i });
  },
  cue(i) {
    const d = this.s.d[i]; if (!d.k) return; this.ensure();
    if (d.playing) { this.act({ e: "pause", d: i }); this.act({ e: "seek", d: i, v: d.cue }) }
    else this.act({ e: "cue", d: i, v: DjCore.pos(d, this.now()) });
  },
  loop(i, beats) {
    const d = this.s.d[i]; if (!d.k) return; this.ensure();
    const b = this.info[i]?.beat, per = 60 / (b?.bpm || 120), len = beats * per;
    if (d.loop && Math.abs(d.loop.b - d.loop.a - len) < .002) return this.act({ e: "loop", d: i, a: null });
    const p = d.loop ? d.loop.a : DjCore.pos(d, this.now()), first = b?.first || 0;
    const a = d.loop || !b ? p : Math.max(0, first + Math.floor((p - first) / per) * per);
    if (a + len > d.dur) return toast("До конца трека не хватает места для лупа");
    this.act({ e: "loop", d: i, a, b: a + len });
  },
  phase(i, t) { const b = this.info[i].beat, x = (DjCore.pos(this.s.d[i], t) - b.first) * b.bpm / 60; return x - Math.floor(x) },
  sync(i) {
    const j = 1 - i, d = this.s.d[i], o = this.s.d[j], a = this.info[i]?.beat, b = this.info[j]?.beat;
    if (!d.k || !o.k) return toast("Для SYNC загрузи треки на обе деки");
    if (!a || !b) return toast("Не получилось определить темп одного из треков. Сведи на слух ползунком темпа");
    let r = b.bpm * o.rate / a.bpm; while (r > 1.42) r /= 2; while (r < .71) r *= 2;
    this.ensure(); this.act({ e: "rate", d: i, v: r });
    if (!o.playing) return;
    const t = this.now() + .008; let df = this.phase(j, t) - this.phase(i, t); df -= Math.round(df);
    let to = DjCore.pos(d, t) + df * 60 / a.bpm; if (to < 0) to += 60 / a.bpm;
    this.act({ e: "seek", d: i, v: to });
  },
  inBeat() {
    const t = this.now(), [a, b] = this.info.map(x => x?.beat), s = this.s;
    if (!a || !b || !s.d[0].playing || !s.d[1].playing) return false;
    let r = a.bpm * s.d[0].rate / (b.bpm * s.d[1].rate); while (r > 1.42) r /= 2; while (r < .71) r *= 2;
    let df = this.phase(0, t) - this.phase(1, t); df -= Math.round(df);
    return Math.abs(r - 1) < .006 && Math.abs(df) < .09;
  },

  /* ---------- запись ---------- */
  recStart() {
    if (!this.s.d.some(d => d.k)) return toast("Сначала загрузи трек на деку");
    if (!this.hush()) return; this.ensure();
    const t0 = this.now(), init = DjCore.copy(this.s);
    init.d.forEach(d => { d.off = DjCore.pos(d, t0); d.at = 0 });
    this.rec = { t0, init, ev: [], tr: new Map(this.info.filter((x, i) => x?.t && this.s.d[i].k === x.t.k).map(x => [x.t.k, slim(x.t)])) };
    this.score = 0; this.paint(true); toast("Запись пошла. Своди треки, потом нажми «Стоп»");
  },
  async recStop() {
    const R = this.rec; if (!R) return; this.rec = null;
    const raw = { v: 1, dur: this.now() - R.t0, init: R.init, ev: R.ev, tr: [...R.tr.values()] };
    const cut = DjCore.trim(raw), rec = cut && DjCore.clean(cut);
    this.paint(true);
    if (!rec || rec.dur < 5) return toast("Запись слишком короткая или без звука. Микс не сохранён");
    const used = new Set([...rec.init.d.map(d => d.k), ...rec.ev.filter(e => e.e === "load").map(e => e.k)]);
    rec.tr = rec.tr.filter(t => used.has(t.k));
    const now = new Date(), name = `Микс ${now.toLocaleDateString("ru-RU", { day: "numeric", month: "long" })}, ${now.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}`;
    const row = await mxCreate({ owner: myId(), name, is_public: false, duration_ms: Math.round(rec.dur * 1000), score: Math.round(this.score), covers: rec.tr.map(t => okImg(t.cover)).filter(Boolean).slice(0, 4), recipe: rec });
    if (row) this.savedModal(row);
  },
  savedModal(r) {
    mxTrack(r, nick()); const local = mxLocal(r.id);
    const m = modal(`<h3>${local ? "Микс записан" : "Микс сохранён"}</h3><p class="mut">${fmtMs(r.duration_ms)} · очки сведения: ${r.score}${local ? " · пока только на этом компьютере" : ""}</p>
      <label>Название</label><input type="text" id="mxn" maxlength="80" value="${esc(r.name)}">
      ${local ? "" : `<div class="set" style="margin:14px 0 0;padding:10px 14px"><span>Открытый доступ<br><small class="mut">Микс увидят все пользователи. Выключено: только ты</small></span><button class="sw" id="mxp" role="switch" aria-label="Открытый доступ"></button></div>`}
      <div class="mact"><button class="pbtn off" data-x="del">Удалить</button><button class="pbtn" data-x="ok">Готово</button></div>`, "sm");
    const sw = $("#mxp", m); if (sw) sw.onclick = () => sw.classList.toggle("on");
    $('[data-x="del"]', m).onclick = async () => { try { await mxDelete(r.id); closeModal(); toast("Микс удалён"); this.fillList() } catch (e) { toast(mxErr(e)) } };
    $('[data-x="ok"]', m).onclick = async () => {
      const patch = { name: $("#mxn", m).value.trim().slice(0, 80) || r.name, ...(sw ? { is_public: sw.classList.contains("on") } : {}) };
      try { await mxUpdate(r.id, patch); closeModal(); this.tab = "mine"; if (S.route === "dj") render() } catch (e) { toast("Не сохранилось: " + mxErr(e)) }
    };
  },

  tick() {
    if (!this.rig) return; const t = this.now();
    this.s.d.forEach((d, i) => { if (d.playing && !d.loop && DjCore.pos(d, t) >= d.dur - .001) this.act({ e: "pause", d: i }) });
    if (!this.rec) return;
    if (this.inBeat() && DjCore.audible(this.s, 0, t) && DjCore.audible(this.s, 1, t)) this.score += 1;
    if (t - this.rec.t0 >= DJ_MAX_SEC) { toast("Достигнут предел записи: 20 минут"); this.recStop() }
  },

  /* ---------- выбор трека ---------- */
  picker(i) {
    const m = modal(`<h3>Трек на деку ${"AB"[i]}</h3><label class="search gl" style="max-width:none;height:44px">${ic("search")}<input id="djq" placeholder="Найти трек на Audius…" autocomplete="off"></label><div class="pk" id="djl"><div class="spin"></div></div>
      <p class="mut" style="margin-top:10px">На пульте работают треки Audius и Jamendo: только они отдают сам звук для сведения.</p>`, "wide");
    const list = $("#djl", m); let n = 0;
    const show = (keys, empty) => { list.innerHTML = keys.length ? keys.slice(0, 50).map(k => { const t = Tk.get(k); return `<div class="row">${cv(t.cover, t.title)}<span class="t"><b>${esc(t.title)}</b><small>${esc(t.artist)}${t.ms ? " · " + fmtMs(t.ms) : ""}</small></span><button class="pbtn" data-djk="${esc(k)}">Загрузить</button></div>` }).join("") : `<p class="mut">${empty}</p>` };
    const base = async () => {
      const my = ++n, mine = [...ME.likes.values(), ...ME.hist.map(e => e.t)].filter(t => t && DjCore.okKey(t.k)).map(t => (reg(t), t.k));
      let hot = []; try { hot = trackList(await au("/tracks/trending?limit=40")) } catch { }
      if (my === n) show([...new Set([...mine.slice(0, 15), ...hot])], "Не получилось получить подборку. Попробуй поиск");
    };
    $("#djq", m).oninput = debounce(async e => {
      const q = e.target.value.trim(); if (q.length < 2) return base(); const my = ++n; list.innerHTML = '<div class="spin"></div>';
      try {
        const jobs = [au(`/tracks/search?query=${encodeURIComponent(q)}&limit=40`).then(trackList)];
        if (C.JAMENDO_CLIENT_ID) jobs.push(J("GET", `https://api.jamendo.com/v3.0/tracks/?client_id=${C.JAMENDO_CLIENT_ID}&format=json&limit=20&search=${encodeURIComponent(q)}&audioformat=mp32&imagesize=300`).then(d => regList((d.results || []).map(jaMap))));
        const res = await Promise.allSettled(jobs); if (res.every(r => r.status === "rejected")) throw res[0].reason;
        if (my === n) show(res.flatMap(r => r.value || []), "Ничего не нашлось");
      } catch (er) { if (my === n) list.innerHTML = `<p class="mut">${esc(er.message)}</p>` }
    }, 400);
    list.onclick = e => { const b = e.target.closest("[data-djk]"); if (!b) return; closeModal(); this.loadDeck(i, b.dataset.djk) };
    base(); $("#djq", m).focus();
  },

  /* ---------- экран ---------- */
  view() {
    const tabs = `<div class="seg gl">${[["deck", "Пульт"], ["mine", "Мои миксы"], ["pub", "Открытые миксы"]].map(t => `<button class="${this.tab === t[0] ? "on" : ""}" data-do="djtab:${t[0]}">${t[1]}</button>`).join("")}</div>`;
    if (this.tab !== "deck") return `<h1>DJ-пульт</h1>${tabs}<div id="mxlist"><div class="spin"></div></div>`;
    const knob = (i, p, l) => `<span class="knw"><button class="knob" data-knob="${p}" data-i="${i}" role="slider" aria-label="${l} деки ${"AB"[i]}" aria-valuemin="-100" aria-valuemax="100"><i></i></button><small>${l}</small></span>`;
    const deck = i => `<div class="djd gl d${i}" data-deck="${i}">
      <div class="djtop"><span class="djcv"></span><div class="djt"><b></b><small></small></div><button class="pbtn off" data-dj="pick" data-i="${i}">Трек</button></div>
      <canvas class="djwave" data-wave="${i}" width="480" height="60" aria-label="Волна трека: клик перематывает"></canvas>
      <div class="djinfo"><span class="djtime"></span><span class="djbpm"></span></div>
      <div class="djmid"><div class="djplat" data-plat="${i}" title="Крути пластинку мышью, чтобы подвинуть трек"><div class="djvin"><span></span></div></div>
        <label class="djtempo"><small>Темп</small><input type="range" class="vert" data-tempo="${i}" min="-16" max="16" step="0.1" value="0" aria-label="Темп деки ${"AB"[i]}" title="Двойной клик: вернуть 0"><small class="djpct">0.0%</small></label></div>
      <div class="djbtns"><button class="djb" data-dj="cue" data-i="${i}">CUE</button><button class="djb play" data-dj="play" data-i="${i}" aria-label="Играть/пауза"></button><button class="djb" data-dj="sync" data-i="${i}">SYNC</button></div>
      <div class="djloops"><small>Луп, долей</small>${[1, 2, 4, 8].map(n => `<button class="djb" data-dj="loop" data-i="${i}" data-n="${n}">${n}</button>`).join("")}</div></div>`;
    const ch = i => `<div class="djch"><b>${"AB"[i]}</b>${knob(i, "hi", "Верх")}${knob(i, "mid", "Середина")}${knob(i, "lo", "Бас")}${knob(i, "flt", "Фильтр")}<input type="range" class="vert fader" data-vol="${i}" min="0" max="100" aria-label="Громкость деки ${"AB"[i]}"></div>`;
    return `<div class="djroot"><div class="djhead"><h1>DJ-пульт</h1>${tabs}<span class="djsp"></span><span class="djbeat" title="Загорается, когда темп и доли дек совпадают">В БИТ</span><span class="djscore" title="Очки сведения: растут во время записи, пока обе деки слышны и идут в бит"></span><button class="djrecbtn" data-dj="rec"></button></div>
      <div class="djgrid">${deck(0)}<div class="djmix gl"><div class="djchs">${ch(0)}${ch(1)}</div>
        <div class="djx"><span>A</span><input type="range" data-x min="-100" max="100" aria-label="Кроссфейдер" title="Двойной клик: по центру"><span>B</span></div></div>${deck(1)}</div>
      <div class="djpads gl">${DJ_PADS.map((p, i) => `<button class="djb pad p${i}" data-dj="pad" data-n="${i}"><kbd>${i + 1}</kbd>${p}</button>`).join("")}</div>
      <p class="mut djhelp">Клавиши: дека A: Q играть, W cue, E sync. Дека B: P играть, O cue, I sync. 1-4 эффекты, R запись, стрелки ← → кроссфейдер.</p></div>`;
  },
  mount() { if (this.tab !== "deck") return this.fillList(); this.paint(true); cancelAnimationFrame(this.raf); const loop = () => { if (S.route !== "dj" || this.tab !== "deck") return; this.paint(); this.raf = requestAnimationFrame(loop) }; loop() },
  paint(full) {
    const root = $(".djroot"); if (!root) return;
    const t = this.rig ? this.now() : 0, put = (el, v) => { if (el && el._v !== v) { el._v = v; el.textContent = v } }, val = (el, v) => { if (el && el !== this.drag?.el && Math.abs(el.value - v) > .001) { el.value = v; rngFill(el) } };
    this.s.d.forEach((d, i) => {
      const box = $(`[data-deck="${i}"]`, root), x = this.info[i], p = DjCore.pos(d, t), tr = x?.t, b = x?.beat;
      if (full || box._k !== d.k + (x?.loading || "")) {
        box._k = d.k + (x?.loading || "");
        $(".djcv", box).innerHTML = cv(tr?.cover, tr?.title || "AB"[i]); $(".djvin span", box).innerHTML = cv(tr?.cover, tr?.title || "AB"[i]);
        $(".djt b", box).textContent = x?.loading || tr?.title || "Дека " + "AB"[i]; $(".djt small", box).textContent = x?.loading ? "Загружаю трек…" : tr?.artist || "Пусто. Нажми «Трек»";
        box.classList.toggle("loading", !!x?.loading);
      }
      put($(".djtime", box), d.k ? `${fmtMs(p * 1000)} / ${fmtMs(d.dur * 1000)}` : "0:00 / 0:00");
      put($(".djbpm", box), b ? (b.bpm * d.rate).toFixed(1) + " BPM" : d.k ? "темп не определён" : "— BPM");
      put($(".djpct", box), (d.rate >= 1 ? "+" : "") + ((d.rate - 1) * 100).toFixed(1) + "%");
      val($("[data-tempo]", box), (d.rate - 1) * 100);
      const pb = $('[data-dj="play"]', box); if (pb._p !== d.playing) { pb._p = d.playing; pb.innerHTML = ic(d.playing ? "pause" : "play", 22) }
      box.classList.toggle("on", d.playing);
      $(".djvin", box).style.transform = `rotate(${(p * 200) % 360}deg)`;   // 33 оборота в минуту
      const len = d.loop && b ? Math.round((d.loop.b - d.loop.a) * b.bpm / 60) : d.loop ? Math.round((d.loop.b - d.loop.a) * 2) : 0;
      $$('[data-dj="loop"]', box).forEach(el => el.classList.toggle("on", +el.dataset.n === len));
      this.wave($("[data-wave]", box), d, x, p);
      val($(`[data-vol="${i}"]`, root), Math.round(d.vol * 100));
      $$(`[data-knob][data-i="${i}"]`, root).forEach(k => { const v = d[k.dataset.knob]; if (k._v !== v) { k._v = v; k.style.setProperty("--r", v * 135 + "deg"); k.setAttribute("aria-valuenow", Math.round(v * 100)); k.classList.toggle("on", Math.abs(v) > .02) } });
    });
    val($("[data-x]", root), Math.round(this.s.x * 100));
    $(".djbeat", root).classList.toggle("on", !!this.rig && this.inBeat());
    put($(".djscore", root), this.rec || this.score ? "★ " + Math.round(this.score) : "");
    const rb = $(".djrecbtn", root); rb.classList.toggle("on", !!this.rec); put(rb, this.rec ? "■ Стоп " + fmtMs((t - this.rec.t0) * 1000) : "● Запись");
  },
  wave(c, d, x, p) {
    const g = c.getContext("2d"), W = c.width, H = c.height; g.clearRect(0, 0, W, H);
    if (!x?.peaks || !d.k) return;
    const col = getComputedStyle(document.body).getPropertyValue("--acc").trim().split(/\s+/).join(","), at = s => s / d.dur * W;
    if (d.loop) { g.fillStyle = "rgba(255,255,255,.18)"; g.fillRect(at(d.loop.a), 0, Math.max(2, at(d.loop.b) - at(d.loop.a)), H) }
    const n = x.peaks.length, w = W / n;
    for (let i = 0; i < n; i++) { const h = Math.max(1, x.peaks[i] * (H - 6)); g.fillStyle = i * w < at(p) ? `rgb(${col})` : "rgba(255,255,255,.32)"; g.fillRect(i * w, (H - h) / 2, Math.max(1, w - .4), h) }
    g.fillStyle = "#ffc43c"; g.fillRect(at(d.cue), 0, 2, H);
    g.fillStyle = "#fff"; g.fillRect(at(p) - 1, 0, 2, H);
  },

  /* ---------- списки миксов ---------- */
  rows(list, listId, own) {
    Lists[listId] = list.map(r => "mx:" + r.id); ListOpts[listId] = {};
    return `<div class="list" data-list="${listId}">${list.map(r => {
      const k = "mx:" + r.id, t = Tk.get(k), local = mxLocal(r.id);
      return `<div class="tr mxrow${Player.cur === k ? " cur" : ""}" data-k="${esc(k)}" data-list="${listId}">${cv((r.covers || []).length >= 4 ? r.covers : r.covers?.[0], r.name)}
        <span class="t"><b>${esc(r.name)}</b><small>${esc(t.artist)} · ★ ${Number(r.score) || 0}${local ? " · только на этом компьютере" : ""}</small></span>
        ${own ? (local ? `<button class="chip" data-do="mxsend:${esc(r.id)}">${ic("refresh")} В облако</button>` : `<button class="chip ${r.is_public ? "on" : ""}" data-do="mxpub:${esc(r.id)}" title="Изменить доступ">${ic(r.is_public ? "globe" : "lock")} ${r.is_public ? "Открытый" : "Закрытый"}</button>`) +
          `<button class="mb" data-do="mxren:${esc(r.id)}" aria-label="Переименовать">${ic("edit", 18)}</button><button class="mb" data-do="mxdel:${esc(r.id)}" aria-label="Удалить">${ic("trash", 18)}</button>` : ""}
        ${local ? "" : `<button class="hb${isLiked(k) ? " on" : ""}" data-like="${esc(k)}" aria-label="В любимое">${ic(isLiked(k) ? "heartf" : "heart", 18)}</button>`}
        <time>${fmtMs(r.duration_ms)}</time>${local ? "" : `<button class="mb" data-more="${esc(k)}" aria-label="Ещё">${ic("dots", 18)}</button>`}</div>`;
    }).join("")}</div>`;
  },
  async fillList() {
    const el = $("#mxlist"); if (!el) return; const own = this.tab === "mine", tk = S.tk, tab = this.tab;
    let list = [], err = "";
    try {
      list = await sb("GET", `mixes?${own ? "owner=eq." + myId() : "is_public=eq.true&owner=neq." + myId()}&select=${MX_COLS}&order=created_at.desc&limit=100`) || [];
      if (!own) await getProfiles([...new Set(list.map(r => r.owner))]);
    } catch (e) { err = mxErr(e) }
    if (S.tk !== tk || this.tab !== tab) return;
    if (own) list = [...mxDrafts(), ...list];
    list.forEach(r => mxTrack(r, own ? nick() : ME.prof.get(r.owner)?.nick));
    this.list = list;
    el.innerHTML = (err ? `<p class="mut">${esc(err)}</p>` : "") + (list.length ? this.rows(list, "mx:" + tab, own) : err ? "" : `<p class="mut">${own ? "Своих миксов пока нет. Открой «Пульт», нажми «Запись» и сведи пару треков." : "Открытых миксов от других пользователей пока нет."}</p>`);
  },
  async profile(uid, tk) {
    try {
      const list = await sb("GET", `mixes?owner=eq.${uid}&is_public=eq.true&select=${MX_COLS}&order=created_at.desc&limit=30`) || [];
      const el = $("#pmix"); if (!el || S.tk !== tk || !list.length) return;
      list.forEach(r => mxTrack(r, uid === myId() ? nick() : ME.prof.get(uid)?.nick)); el.innerHTML = "<h2>Открытые миксы</h2>" + this.rows(list, "mx:u:" + uid, false);
    } catch (e) { console.warn("Миксы:", e) }
  }
};

Object.assign(DO, {
  djtab: t => { DJ.tab = t; render() },
  mxpub: async id => { const r = DJ.list?.find(x => x.id === id); if (!r) return; try { await mxUpdate(id, { is_public: !r.is_public }); toast(r.is_public ? "Микс стал закрытым: его видишь только ты" : "Микс открыт для всех"); DJ.fillList() } catch (e) { toast(mxErr(e)) } },
  mxren: id => {
    const r = DJ.list?.find(x => x.id === id); if (!r) return;
    const m = modal(`<h3>Название микса</h3><input type="text" id="mxn" maxlength="80" value="${esc(r.name)}"><div class="mact"><button class="pbtn off" data-x="0">Отмена</button><button class="pbtn" data-x="1">Сохранить</button></div>`, "sm");
    $('[data-x="0"]', m).onclick = closeModal;
    $('[data-x="1"]', m).onclick = async () => { const name = $("#mxn", m).value.trim().slice(0, 80); if (!name) return; try { await mxUpdate(id, { name }); closeModal(); DJ.fillList(); ui.player() } catch (e) { toast(mxErr(e)) } };
  },
  mxdel: async id => { const r = DJ.list?.find(x => x.id === id); if (r && await confirmBox(`Удалить микс «${r.name}»?`)) { try { await mxDelete(id); DJ.fillList() } catch (e) { toast(mxErr(e)) } } },
  mxsend: async id => {
    const d = mxDrafts().find(x => x.id === id); if (!d) return; const { id: _, ...row } = d;
    try { await sb("POST", "mixes", { body: { ...row, owner: myId() }, prefer: "return=minimal" }); await mxDelete(id); toast("Микс в облаке"); DJ.fillList() } catch (e) { toast("Не отправился: " + mxErr(e)) }
  }
});

/* ---------- управление пультом ---------- */
document.addEventListener("click", e => {
  const b = e.target.closest("[data-dj]"); if (!b) return; const k = b.dataset.dj, i = +b.dataset.i;
  if (k === "pick") DJ.picker(i); else if (k === "play") DJ.play(i); else if (k === "cue") DJ.cue(i); else if (k === "sync") DJ.sync(i); else if (k === "loop") DJ.loop(i, +b.dataset.n);
  else if (k === "pad") DJ.act({ e: "pad", n: +b.dataset.n }); else if (k === "rec") DJ.rec ? DJ.recStop() : DJ.recStart();
  DJ.paint();
});
const djKnob = (el, v) => { const i = +el.dataset.i, p = el.dataset.knob; v = Math.max(-1, Math.min(1, v)); if (Math.abs(v) < .035) v = 0; if (v !== DJ.s.d[i][p]) DJ.act({ e: "set", d: i, p, v: +v.toFixed(3) }); DJ.paint() };
document.addEventListener("input", e => {
  const el = e.target; if (!el.closest?.(".djroot")) return;
  if (el.dataset.tempo != null) DJ.act({ e: "rate", d: +el.dataset.tempo, v: +(1 + el.value / 100).toFixed(4) });
  else if (el.dataset.vol != null) DJ.act({ e: "set", d: +el.dataset.vol, p: "vol", v: el.value / 100 });
  else if (el.dataset.x != null) DJ.act({ e: "x", v: el.value / 100 });
});
document.addEventListener("dblclick", e => {
  const el = e.target.closest?.(".djroot [data-knob], .djroot [data-tempo], .djroot [data-x]"); if (!el) return;
  if (el.dataset.knob) djKnob(el, 0); else { el.value = 0; el.dispatchEvent(new Event("input", { bubbles: true })) }
});
document.addEventListener("wheel", e => { const el = e.target.closest?.(".djroot [data-knob]"); if (!el) return; e.preventDefault(); djKnob(el, DJ.s.d[+el.dataset.i][el.dataset.knob] - Math.sign(e.deltaY) * .08) }, { passive: false });
const djWaveSeek = (c, e) => { const i = +c.dataset.wave, d = DJ.s.d[i]; if (!d.k) return; const r = c.getBoundingClientRect(); DJ.act({ e: "seek", d: i, v: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * d.dur }) };
document.addEventListener("pointerdown", e => {
  const el = e.target.closest?.(".djroot [data-knob], .djroot [data-plat], .djroot [data-wave], .djroot input[type=range]"); if (!el || e.button) return;
  DJ.drag = { el, y: e.clientY, x: e.clientX, at: 0, acc: 0 };
  if (el.tagName !== "INPUT") { e.preventDefault(); el.setPointerCapture?.(e.pointerId); if (el.dataset.knob) el.focus(); if (el.dataset.wave != null) djWaveSeek(el, e) }
});
document.addEventListener("pointermove", e => {
  const g = DJ.drag; if (!g) return; const el = g.el;
  if (el.dataset.knob) { djKnob(el, DJ.s.d[+el.dataset.i][el.dataset.knob] + (g.y - e.clientY + e.clientX - g.x) / 110); g.y = e.clientY; g.x = e.clientX }
  else if (el.dataset.plat != null) {   // подтолкнуть или притормозить пластинку
    g.acc += (e.clientX - g.x + e.clientY - g.y) * .004; g.x = e.clientX; g.y = e.clientY; const i = +el.dataset.plat, d = DJ.s.d[i];
    if (d.k && g.acc && performance.now() - g.at > 45) { g.at = performance.now(); DJ.act({ e: "seek", d: i, v: DjCore.pos(d, DJ.now()) + g.acc }); g.acc = 0 }
  } else if (el.dataset.wave != null && performance.now() - g.at > 60) { g.at = performance.now(); djWaveSeek(el, e) }
});
for (const n of ["pointerup", "pointercancel"]) document.addEventListener(n, () => { DJ.drag = null });
document.addEventListener("keydown", e => {
  if (S.route !== "dj" || DJ.tab !== "deck" || $("#mdl") || e.ctrlKey || e.metaKey || e.altKey || (e.target.tagName === "INPUT" && e.target.type !== "range") || e.target.tagName === "TEXTAREA") return;
  const knob = e.target.dataset?.knob, arrow = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
  if (knob && arrow) { e.preventDefault(); return djKnob(e.target, DJ.s.d[+e.target.dataset.i][knob] + arrow * .08) }
  if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && e.target.type !== "range") { e.preventDefault(); DJ.act({ e: "x", v: Math.max(-1, Math.min(1, DJ.s.x + arrow * .08)) }); return }
  if (e.repeat) return;
  const map = { KeyQ: () => DJ.play(0), KeyW: () => DJ.cue(0), KeyE: () => DJ.sync(0), KeyP: () => DJ.play(1), KeyO: () => DJ.cue(1), KeyI: () => DJ.sync(1), KeyR: () => DJ.rec ? DJ.recStop() : DJ.recStart() };
  const pad = /^(Digit|Numpad)([1-4])$/.exec(e.code);
  if (pad) DJ.act({ e: "pad", n: +pad[2] - 1 }); else if (map[e.code]) map[e.code](); else return;
  e.preventDefault(); DJ.paint();
});
