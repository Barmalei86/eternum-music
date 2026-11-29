/* Eternum Music: плеер.
   Режим "au": свой <audio>, полный поток (Audius, Jamendo, полная копия на Audius для чартов).
   Режим "yt": встроенный YouTube-плеер (для треков Deezer/Apple, когда нет прямого потока). Он виден внутри приложения: в нижней панели и на экране «Текст».
   30-секундные превью не играются никогда. Треки из списков не удаляются. */
const loadScript = src => new Promise((ok, no) => { const e = document.createElement("script"); e.src = src; e.onload = ok; e.onerror = () => no(new Error("Не загрузился " + src)); document.head.append(e) });
/* Громкость: ползунок 0..100 превращается в усиление по кубу (на слух это плавнее). Нормальная громкость теперь около середины шкалы, а не у самого минимума */
const volGain = v => Math.pow(Math.max(0, Math.min(100, v)) / 100, 3);
const volInit = () => { let v = ld("et-vol", null); if (!ld("et-volc", false)) { v = v == null ? 70 : Math.round(100 * Math.cbrt(v / 100)); sv("et-vol", v); sv("et-volc", true) } return v == null ? 70 : v };   // старое значение пересчитываем, чтобы звучало так же
const Player = {
  a: null, yt: null, ytP: null, mode: null, cur: null, q: [], base: [], qi: 0, shuf: ld("et-shuf", false), rep: ld("et-rep", 0), playing: false, vol: volInit(),
  tries: 0, counted: false, lastTick: 0, tok: 0, cands: [], ci: 0, clipMode: false, okd: false, skips: 0, resolving: false, startPos: 0, pend: null, lastSave: 0,
  get t() { return this.cur ? Tk.get(this.cur) : null },
  get pos() { if (this.pend != null) return this.pend; if (this.mode === "mx") return MixPlay.pos() * 1000; try { return this.mode === "yt" ? (this.yt?.getCurrentTime?.() || 0) * 1000 : this.a ? this.a.currentTime * 1000 : 0 } catch { return 0 } },
  get dur() { try { if (this.mode === "mx") return MixPlay.dur * 1000 || this.t?.ms || 0; if (this.mode === "yt") { const d = this.yt?.getDuration?.() || 0; return d ? d * 1000 : (this.t?.ms || 0) } const d = this.a?.duration; return d && isFinite(d) ? d * 1000 : (this.t?.ms || 0) } catch { return this.t?.ms || 0 } },
  locked() { return typeof Jam !== "undefined" && Jam.guest() },

  init() {
    if (this.a) return this.a;
    const a = this.a = new Audio(); a.preload = "auto"; a.volume = volGain(this.vol);
    const m = () => this.mode === "au";
    a.onloadedmetadata = () => { if (m() && this.cands.length && isFinite(a.duration)) { if (!this.fullOk(a.duration * 1000)) this.reject(); else this.okd = true } };
    a.onplaying = () => { if (!m()) return; this.tries = 0; this.skips = 0; this.set(true) };
    a.onpause = () => { if (m() && !a.ended) this.set(false) };
    a.ontimeupdate = () => { if (m()) this.tickCount() };
    a.ondurationchange = () => { if (m()) ui.tick(true) };
    a.onended = () => { if (m()) this.finished() };
    a.onerror = () => { if (m()) this.cands.length ? this.reject() : this.fail() };
    this.media();
    setInterval(() => { if (this.mode === "yt" && this.playing) this.tickCount() }, 250);
    return a;
  },
  tickCount() {
    const n = performance.now(); if (n - this.lastTick > 220) { this.lastTick = n; ui.tick() }
    if (n - this.lastSave > 4000) this.save();
    if (!this.counted && this.cur && (this.pos >= 20000 || (this.dur && this.pos > this.dur * .4))) { this.counted = true; ui.counted(this.t) }
  },
  set(p) { if (this.playing !== p) { this.playing = p; this.save(); ui.player(); this.ev(p ? "play" : "pause") } },
  /* Последний трек переживает перезапуск: ключ, позиция и кусок очереди */
  save() {
    this.lastSave = performance.now();
    try {
      if (!this.cur || !this.t || this.locked() || typeof Sess === "undefined" || !Sess) return;
      const from = Math.max(0, this.qi - 5), w = this.q.slice(from, from + 60).map(k => Tk.get(k)).filter(Boolean).map(slim);
      sv(uk("et-last"), { t: slim(this.t), pos: this.pend != null ? this.pend : this.pos, q: w, qi: Math.max(0, this.qi - from), at: Date.now() });
    } catch { }
  },
  restore() {
    const l = ld(uk("et-last"), null); if (!l || !l.t || !l.t.k) return;
    reg(l.t); const q = (l.q || []).map(t => (reg(t), t.k)).filter(Boolean);
    this.q = q.includes(l.t.k) ? q : [l.t.k]; this.base = this.q.slice(); this.qi = Math.max(0, this.q.indexOf(l.t.k));
    this.cur = l.t.k; this.pend = Math.max(0, +l.pos || 0); this.playing = false; this.mode = null; this.resolving = false;
  },
  ev(e) { if (typeof Jam !== "undefined") Jam.onPlayer(e) },
  finished() { if (this.locked()) return this.set(false); this.next(true) },
  fullOk(ms) { const ex = this.t?.ms || 0; return !(ms && ((ex && ms < ex * MIN_FULL) || ms < 45000)) },

  /* Запуск трека; ctx - список ключей, из которого играем */
  play(key, ctx) {
    if (this.locked()) return Jam.add([key], false);   // гость: трек уходит в общую очередь
    if (ctx && ctx.length) { this.base = ctx.slice(); this.q = this.shuf ? this.shuffled(key) : ctx.slice(); this.qi = Math.max(0, this.q.indexOf(key)) }
    else if (!this.q.length) { this.q = this.base = [key]; this.qi = 0 }
    else { this.qi = this.q.indexOf(key); if (this.qi < 0) { this.qi = this.q.indexOf(this.cur) + 1; this.q.splice(this.qi, 0, key); this.base.push(key) } }
    this.load(key, true);
  },
  load(key, auto = true, pos = 0) {
    const t = Tk.get(key); if (!t) return;
    const a = this.init(); this.stopEngines(); this.cur = key; this.tries = 0; this.counted = false; this.tok++; this.cands = []; this.ci = 0; this.okd = false; this.clipMode = false; this.startPos = pos; this.pend = null; this.deep = false; this.lastErr = 0;
    this.playing = auto; this.mode = null; this.media();
    if (auto && typeof DJ !== "undefined") DJ.yield();   // плеер и DJ-пульт не играют одновременно
    if (t.src === "mix") { this.mode = "mx"; MixPlay.load(t, auto, pos); ui.player(true); this.ev("track"); this.prefetch(); return }
    if (needsResolve(t)) { this.resolving = true; ui.player(true); this.ev("track"); this.resolve(t, auto, this.tok); return }
    this.resolving = false; this.mode = "au";
    a.src = t.uri; a.volume = volGain(this.vol); if (pos) a.addEventListener("loadedmetadata", () => { a.currentTime = pos / 1000 }, { once: true });
    if (auto) a.play().catch(e => { if (e.name !== "AbortError") this.fail() }); else a.pause();
    ui.player(true); this.ev("track"); this.prefetch();
  },
  stopEngines() { if (typeof MixPlay !== "undefined") MixPlay.stop(); try { this.a?.pause() } catch { } try { this.yt?.stopVideo?.() } catch { } },   // stopVideo, а не pauseVideo: видео, которое ещё грузится, не должно стартовать само
  /* Принудительно включить или поставить на паузу в том режиме, в котором трек реально играет (для гостя сессии) */
  setPlay(on) {
    if (!this.cur || this.resolving || !this.mode) return;
    if (this.mode === "mx") return MixPlay.set(on);
    if (this.mode === "yt") { if (on && !this.playing) this.yt?.playVideo?.(); else if (!on && this.playing) this.yt?.pauseVideo?.() }
    else { const a = this.a; if (!a) return; if (on && a.paused) a.play().catch(() => { }); else if (!on && !a.paused) a.pause() }
  },

  /* Треки чартов: ищем полную версию в момент запуска */
  async resolve(t, auto, my) {
    let c = [];
    try { c = await resolveFull(t) } catch (e) { if (my === this.tok) { this.resolving = false; this.playing = false; ui.player(); toast(e.message) } return }
    if (my !== this.tok) return;
    this.resolving = false; this.cands = c; this.prefetch();
    this.tryNext(my, auto);
  },
  prefetch() { for (let k = 1; k <= 2; k++) { const nx = Tk.get(this.q[(this.qi + k) % (this.q.length || 1)]); if (nx && nx.k !== this.cur && needsResolve(nx)) resolveFull(nx).catch(() => { }) } },
  badCand() {   // нерабочий вариант больше не предлагаем
    const c = this.cands[this.ci], t = this.t; if (!c || !t) return; const key = rKey(t); if (!ytCache.has(key)) return;
    const left = ytCache.get(key).filter(x => !(x.id === c.id && x.au === c.au)); left.length ? ytCache.set(key, left) : ytCache.delete(key); saveYt();
  },
  async tryNext(my, auto = true) {
    while (this.ci < this.cands.length) {
      if (my !== this.tok) return;
      const c = this.cands[this.ci];
      try { c.au ? this.playAu(c, auto) : await this.playYt(c, auto, my); return }
      catch (e) { if (e.net) { this.playing = false; ui.player(); return toast(e.message) } this.ci++ }
    }
    if (!this.deep && needsResolve(this.t)) {   // все варианты не сыграли: ищем ещё (Topic-версии и другие загрузки)
      this.deep = true; this.resolving = true; ui.player();
      try {
        const more = await resolveMore(this.t, new Set(this.cands.map(x => x.id || x.au)));
        if (my !== this.tok) return; this.resolving = false;
        if (more.length) { this.cands = this.cands.concat(more); return this.tryNext(my, auto) }
      } catch (e) { if (my !== this.tok) return; this.resolving = false; this.playing = false; ui.player(); return toast(e.message) }
    }
    this.giveUp(my);
  },
  reject() { if (this.okd) return; this.badCand(); this.ci++; this.tryNext(this.tok) },
  giveUp(my) {   // полной версии нет: трек остаётся в списке, переходим к следующему. Превью не играем.
    if (my !== this.tok) return; const t = this.t; this.resolving = false;
    if (++this.skips > 6) { this.skips = 0; this.playing = false; ui.player(); return toast("Несколько треков подряд не нашлись целиком. Остановил воспроизведение") }
    const why = blocked.get(rKey(t)) || [101, 150].includes(this.lastErr) ? " (найденные ролики на YouTube закрыты по возрасту или запрещены к встраиванию)" : " (подходящего ролика не нашлось)";
    toast(`«${t.title}»: полная версия не нашлась${why}. Трек остался в списке, включаю следующий`);
    if (this.locked()) { this.playing = false; return ui.player() } this.next(true, true);
  },
  playAu(c, auto = true) {
    const a = this.init(); this.mode = "au"; this.clipMode = false; this.okd = false; try { this.yt?.stopVideo?.() } catch { }
    a.src = c.au; a.volume = volGain(this.vol); if (this.startPos) { const p = this.startPos; a.addEventListener("loadedmetadata", () => { a.currentTime = p / 1000 }, { once: true }) }
    if (auto) a.play().catch(() => { }); ui.player(true);
  },
  async playYt(c, auto = true, my = this.tok) {
    try { await this.ytInit() } catch { throw Object.assign(new Error("Не загрузился плеер YouTube. Проверь интернет"), { net: true }) }
    if (my !== this.tok) return;   // пока грузился плеер, трек уже сменили (например, зашли в сессию): старый не запускаем
    try { this.a?.pause() } catch { }
    this.mode = "yt"; this.clipMode = c.clip; this.okd = false; this.yt.setVolume(Math.round(volGain(this.vol) * 100));
    auto ? this.yt.loadVideoById(c.id, this.startPos / 1000) : this.yt.cueVideoById(c.id, this.startPos / 1000); ui.player();
  },
  ytInit() {
    return this.ytP ||= new Promise((ok, no) => {
      const make = () => { this.yt = new YT.Player("ytp", { width: 320, height: 180,
        playerVars: { autoplay: 1, controls: 0, disablekb: 1, fs: 0, modestbranding: 1, rel: 0, iv_load_policy: 3, playsinline: 1, origin: location.origin },
        events: { onReady: () => ok(),
          onStateChange: e => { if (this.mode !== "yt") return;
            if (e.data === 1) { if (!this.okd) { if (!this.fullOk(this.yt.getDuration() * 1000)) return this.reject(); this.okd = true; this.skips = 0 } this.set(true); ui.player() }
            else if (e.data === 2) this.set(false);
            else if (e.data === 0) this.finished() },
          onError: e => { if (this.mode !== "yt") return; this.lastErr = e.data;
            // 100 удалено или закрыто, 101 и 150 запрещено встраивание или ограничение по возрасту: ролик больше не предлагаем.
            // Остальные коды (2, 5, 153) к конкретному ролику не относятся, поэтому из кэша ничего не удаляем.
            if ([100, 101, 150].includes(e.data)) this.badCand();
            this.ci++; this.tryNext(this.tok) } } }) };
      if (window.YT?.Player) make(); else { window.onYouTubeIframeAPIReady = make; loadScript("https://www.youtube.com/iframe_api").catch(e => { this.ytP = null; no(e) }) }
    });
  },

  async fail() {   // прямые потоки (Audius/Jamendo): повтор через запасной сервер
    const t = this.t, a = this.a; if (!t || !a) return; this.tries++;
    try {
      if (this.tries === 1 && t.src === "audius") {
        const h = (await J("GET", "https://api.audius.co"))?.data || [], host = h[Math.floor(Math.random() * h.length)];
        if (host) { a.src = `${host}/v1/tracks/${t.k.slice(3)}/stream?app_name=${APP}`; await a.play(); return }
      }
      if (this.tries <= 2) { await sleep(600); a.src = t.uri + (t.uri.includes("?") ? "&" : "?") + "r=" + Date.now(); await a.play(); return }
    } catch { if (this.tries <= 2) return this.fail() }
    toast(`«${t.title}» сейчас не отдаётся источником, включаю следующий`);
    this.playing = false; if (this.locked()) return ui.player(); this.next(true, true);
  },
  shuffled(first) { const rest = this.base.filter(k => k !== first); return [first, ...shuf(rest, String(Math.random()))] },
  next(auto, skip) {
    if (this.locked()) return auto ? undefined : Jam.remote("next");
    if (!this.q.length) return;
    if (auto && this.rep === 2 && !skip) return this.load(this.cur, true);
    if (this.qi + 1 < this.q.length) this.qi++;
    else if (this.rep === 1 || !auto || skip) { if (this.shuf) this.q = this.shuffled(this.q[this.q.length - 1]); this.qi = 0 }
    else { this.playing = false; ui.player(); return this.ev("pause") }
    this.load(this.q[this.qi], true);
  },
  prev() {
    if (this.locked()) return Jam.remote("prev");
    if (this.pos > 3000 || this.qi === 0) { this.seek(0); return }
    this.qi--; this.load(this.q[this.qi], true);
  },
  toggle() {
    if (this.locked()) return Jam.remote("pp");
    if (!this.cur) return;
    if (this.pend != null) { this.load(this.cur, true, this.pend); return }   // трек восстановлен после перезапуска: запускаем с сохранённой позиции
    if (!this.playing && typeof DJ !== "undefined") DJ.yield();
    if (this.mode === "mx") return MixPlay.toggle();
    if (this.mode === "yt") { this.playing ? this.yt.pauseVideo() : this.yt.playVideo(); return }
    const a = this.init(); if (a.paused) a.play().catch(() => this.fail()); else a.pause();
  },
  seek(ms, force) {
    if (this.locked() && !force) return;
    if (!this.cur) return;
    if (this.pend != null) { this.pend = Math.max(0, ms); ui.tick(true); return }
    if (this.mode === "mx") MixPlay.seek(Math.max(0, ms / 1000)); else if (this.mode === "yt") this.yt.seekTo(Math.max(0, ms / 1000), true); else if (this.a) this.a.currentTime = Math.max(0, ms / 1000);
    ui.tick(true); this.ev("seek");
  },
  seekFrac(f) { this.seek(f * this.dur) },
  setVol(v) { this.vol = v; sv("et-vol", v); if (this.a) this.a.volume = volGain(v); if (typeof MixPlay !== "undefined") { MixPlay.volume(); DJ.volume() } try { this.yt?.setVolume?.(Math.round(volGain(v) * 100)) } catch { }
    for (const id of ["vol", "npvol"]) { const e = document.getElementById(id); if (e && +e.value !== v) { e.value = v; if (typeof rngFill === "function") rngFill(e) } } },
  toggleShuf() { if (this.locked()) return; this.shuf = !this.shuf; sv("et-shuf", this.shuf); if (this.cur) { this.q = this.shuf ? this.shuffled(this.cur) : this.base.slice(); this.qi = Math.max(0, this.q.indexOf(this.cur)) } ui.player(); this.ev("queue") },
  cycleRep() { if (this.locked()) return; this.rep = (this.rep + 1) % 3; sv("et-rep", this.rep); ui.player() },
  enqueue(key, next) {
    if (this.locked()) return Jam.add([key], next);
    if (!this.cur) return this.play(key, [key]);
    const at = next ? this.qi + 1 : this.q.length; this.q.splice(at, 0, key); if (!this.base.includes(key)) this.base.push(key);
    toast(next ? "Сыграет следующим" : "Добавлено в очередь");
  },
  /* Замолчать, не забывая трек: нужно, когда включают DJ-пульт */
  hush() {
    if (this.resolving) { this.tok++; this.stopEngines(); this.resolving = false; this.playing = false; this.mode = null; this.pend = this.startPos; ui.player() }
    else if (this.playing) this.toggle();
  },
  stop() { this.tok++; this.stopEngines(); this.cur = null; this.mode = null; this.playing = false; this.q = []; this.base = []; if (this.a) this.a.removeAttribute("src"); ui.player() },
  media() {
    if (!("mediaSession" in navigator)) return; const t = this.t;
    try {
      navigator.mediaSession.metadata = t ? new MediaMetadata({ title: t.title, artist: t.artist, artwork: t.cover ? [{ src: t.cover }] : [] }) : null;
      [["play", () => this.toggle()], ["pause", () => this.toggle()], ["nexttrack", () => this.next()], ["previoustrack", () => this.prev()]].forEach(([n, f]) => navigator.mediaSession.setActionHandler(n, f));
    } catch { }
  }
};
addEventListener("beforeunload", () => Player.save());
document.addEventListener("visibilitychange", () => { if (document.hidden) Player.save() });
