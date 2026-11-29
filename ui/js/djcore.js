/* Eternum Music: звуковой движок DJ-пульта.
   Микс хранится не как аудиофайл, а как «партитура»: начальное состояние дек и список действий диджея с точным временем.
   При прослушивании те же треки грузятся из Audius/Jamendo, и действия повторяются до сэмпла: звучит как один трек.
   DjCore: чистая логика (без звука). DjRig: Web Audio. DjReplay: проигрывание партитуры. */
const DJ_MAX_SEC = 20 * 60, DJ_MAX_EV = 20000, DJ_PADS = ["Горн", "Лазер", "Хлопок", "Разгон"];

const DjCore = {
  KNOBS: { vol: [0, 1, .85], hi: [-1, 1, 0], mid: [-1, 1, 0], lo: [-1, 1, 0], flt: [-1, 1, 0] },
  num(v, a, b, d = a) { v = +v; return Number.isFinite(v) ? Math.max(a, Math.min(b, v)) : d },
  deck() { return { k: null, dur: 0, playing: false, off: 0, at: 0, rate: 1, loop: null, cue: 0, vol: .85, hi: 0, mid: 0, lo: 0, flt: 0 } },
  state() { return { x: 0, d: [this.deck(), this.deck()] } },
  copy(s) { return { x: s.x, d: s.d.map(d => ({ ...d, loop: d.loop ? { ...d.loop } : null })) } },

  /* Позиция деки (секунды трека) в момент t */
  pos(d, t) {
    if (!d.playing) return d.off;
    let p = d.off + Math.max(0, t - d.at) * d.rate;
    if (d.loop && d.off < d.loop.b) { if (p >= d.loop.b) p = d.loop.a + (p - d.loop.a) % (d.loop.b - d.loop.a); return p }
    return Math.min(p, d.dur);
  },
  rebase(d, t) { d.off = this.pos(d, t); d.at = t },

  apply(s, ev) {
    if (ev.e === "x") { s.x = this.num(ev.v, -1, 1, 0); return s }
    const d = s.d[ev.d]; if (!d) return s;
    const t = ev.t;
    if (ev.e === "load") Object.assign(d, { k: ev.k, dur: this.num(ev.dur, 0, 3600, 0), playing: false, off: 0, at: t, rate: 1, loop: null, cue: 0 });
    else if (ev.e === "set") { const r = this.KNOBS[ev.p]; if (r) d[ev.p] = this.num(ev.v, r[0], r[1], r[2]) }
    else if (!d.k) return s;
    else if (ev.e === "play") { this.rebase(d, t); d.playing = true }
    else if (ev.e === "pause") { this.rebase(d, t); d.playing = false }
    else if (ev.e === "seek") { d.off = this.num(ev.v, 0, d.dur, 0); d.at = t; if (d.loop && (d.off < d.loop.a || d.off >= d.loop.b)) d.loop = null }
    else if (ev.e === "rate") { this.rebase(d, t); d.rate = this.num(ev.v, .5, 1.6, 1) }
    else if (ev.e === "cue") d.cue = this.num(ev.v, 0, d.dur, 0);
    else if (ev.e === "loop") {
      this.rebase(d, t);
      const a = this.num(ev.a, 0, d.dur, -1), b = this.num(ev.b, 0, d.dur, -1);
      d.loop = ev.a != null && b - a >= .05 ? { a, b } : null;
      if (d.loop && (d.off < a || d.off >= b)) d.off = a;
    }
    return s;
  },
  /* Состояние микса в момент pos и номер следующего действия */
  stateAt(rec, pos) {
    const s = this.copy(rec.init); let i = 0;
    while (i < rec.ev.length && rec.ev[i].t <= pos) this.apply(s, rec.ev[i++]);
    return { s, i };
  },

  gains(x) { const c = v => Math.cos(Math.max(0, Math.min(1, v)) * Math.PI / 2); return [x <= 0 ? 1 : c(x), x >= 0 ? 1 : c(-x)] },
  audible(s, i, t) { const d = s.d[i]; return !!(d.k && d.playing && (d.loop || this.pos(d, t) < d.dur - .02) && d.vol * this.gains(s.x)[i] > .15) },

  /* Обрезаем тишину в начале и в конце записи, чтобы микс начинался и заканчивался как обычный трек */
  trim(rec) {
    const on = s => s.d.some(d => d.k && d.playing);
    if (!on(rec.init)) {
      const first = rec.ev.find(e => e.e === "play"); if (!first) return null;
      const t0 = first.t, { s, i } = this.stateAt(rec, t0);
      s.d.forEach(d => { d.off = this.pos(d, t0); d.at = 0 });
      rec = { ...rec, init: s, ev: rec.ev.slice(i).map(e => ({ ...e, t: e.t - t0 })), dur: rec.dur - t0 };
    }
    const s = this.copy(rec.init); let end = 0;
    const soundEnd = (from, to) => s.d.reduce((m, d) => {
      if (!d.k || !d.playing) return m;
      if (d.loop) return to;
      return Math.max(m, Math.min(to, d.at + (d.dur - d.off) / d.rate));
    }, 0);
    let prev = 0;
    for (const e of rec.ev) { end = Math.max(end, soundEnd(prev, e.t)); this.apply(s, e); prev = e.t; if (e.e === "pad") end = Math.max(end, e.t + 1.6) }
    end = Math.max(end, soundEnd(prev, rec.dur));
    const dur = Math.min(rec.dur, end + .3);
    return { ...rec, dur, ev: rec.ev.filter(e => e.t <= dur) };
  },

  /* Партитуры приходят от других людей, поэтому проверяем каждое поле */
  okKey: k => typeof k === "string" && /^(au:[\w-]{1,40}|ja:\d{1,15})$/.test(k),
  clean(r) {
    if (!r || r.v !== 1 || !Array.isArray(r.ev) || !Array.isArray(r.tr) || !r.init?.d) return null;
    const dur = this.num(r.dur, 1, DJ_MAX_SEC + 5, 0); if (!dur) return null;
    const tr = r.tr.slice(0, 60).filter(t => t && this.okKey(t.k)), keys = new Set(tr.map(t => t.k));
    const init = this.state(); init.x = this.num(r.init.x, -1, 1, 0);
    init.d.forEach((d, i) => {
      const o = r.init.d[i] || {};
      for (const [p, [a, b, def]] of Object.entries(this.KNOBS)) d[p] = this.num(o[p], a, b, def);
      if (!keys.has(o.k)) return;
      d.k = o.k; d.dur = this.num(o.dur, 0, 3600, 0); d.off = this.num(o.off, 0, d.dur, 0); d.rate = this.num(o.rate, .5, 1.6, 1);
      d.cue = this.num(o.cue, 0, d.dur, 0); d.playing = !!o.playing;
      if (o.loop && o.loop.b - o.loop.a >= .05) d.loop = { a: this.num(o.loop.a, 0, d.dur), b: this.num(o.loop.b, 0, d.dur) };
    });
    const T = ["load", "play", "pause", "seek", "rate", "loop", "cue", "set", "x", "pad"];
    const ev = r.ev.slice(0, DJ_MAX_EV).filter(e => e && T.includes(e.e) && Number.isFinite(e.t) && e.t >= 0 && e.t <= dur &&
      (e.e === "x" || e.e === "pad" || e.d === 0 || e.d === 1) && (e.e !== "load" || keys.has(e.k)) && (e.e !== "pad" || (e.n >= 0 && e.n < DJ_PADS.length))).sort((a, b) => a.t - b.t);
    return { v: 1, dur, init, ev, tr };
  },

  /* Темп и положение долей. mono: Float32Array. Возвращает {bpm, first} или null */
  bpm(mono, sr) {
    const hop = 441, fps = sr / hop, n = Math.min(Math.floor(mono.length / hop), Math.floor(150 * fps));
    if (n < fps * 8) return null;
    const on = new Float32Array(n), k = 1 - Math.exp(-2 * Math.PI * 180 / sr);
    let low = 0, pl = 0, pf = 0, mean = 0;
    for (let i = 0; i < n; i++) {
      let el = 0, ef = 0;
      for (let j = i * hop, end = j + hop; j < end; j++) { const v = mono[j]; low += k * (v - low); el += low * low; ef += v * v }
      const l = Math.log1p(1000 * el / hop), f = Math.log1p(1000 * ef / hop);
      if (i) on[i] = Math.max(0, l - pl) + .5 * Math.max(0, f - pf);
      pl = l; pf = f; mean += on[i];
    }
    mean /= n; for (let i = 0; i < n; i++) on[i] -= mean;
    const ac = lag => { let s = 0; for (let i = lag; i < n; i++) s += on[i] * on[i - lag]; return s / (n - lag) };
    const at = x => { const a = Math.floor(x), f = x - a; return ac(a) * (1 - f) + ac(a + 1) * f };
    let best = 0, bs = -Infinity;
    for (let b = 70; b <= 180; b += .5) {
      const lag = fps * 60 / b, w = Math.exp(-.5 * (Math.log2(b / 122) / .75) ** 2);
      const s = (at(lag) + .6 * at(lag * 2) + .4 * at(lag * 4)) * w;
      if (s > bs) { bs = s; best = b }
    }
    if (bs <= 0) return null;
    const four = b => { const w = 2 * Math.PI * b / 60 / fps; let re = 0, im = 0; for (let i = 0; i < n; i++) { re += on[i] * Math.cos(w * i); im += on[i] * Math.sin(w * i) } return [Math.hypot(re, im), Math.atan2(im, re)] };
    let fb = best, fm = -1;
    for (let b = best - 1.5; b <= best + 1.5; b += .02) { const [m] = four(b); if (m > fm) { fm = m; fb = b } }
    if (Math.abs(fb - Math.round(fb)) < .08) fb = Math.round(fb);
    const period = 60 / fb;
    let first = (four(fb)[1] / (2 * Math.PI)) * period + .5 / fps;
    first = ((first % period) + period) % period;
    return { bpm: Math.round(fb * 100) / 100, first };
  }
};

/* ---------- Web Audio ---------- */
class DjRig {
  /* buf(key) отдаёт AudioBuffer */
  constructor(ctx, buf) {
    this.ctx = ctx; this.buf = buf; this.live = new Set();
    this.out = ctx.createGain();
    const lim = this.lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -4; lim.knee.value = 4; lim.ratio.value = 12; lim.attack.value = .003; lim.release.value = .2;
    lim.connect(this.out); this.out.connect(ctx.destination);
    this.ch = [0, 1].map(() => {
      const q = (type, f, Q) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; if (Q != null) b.Q.value = Q; return b };
      const c = { in: ctx.createGain(), lo: q("lowshelf", 220), mid: q("peaking", 1000, .7), hi: q("highshelf", 3500), lp: q("lowpass", ctx.sampleRate / 2, 0), hp: q("highpass", 10, 0), vol: ctx.createGain(), x: ctx.createGain(), an: ctx.createAnalyser(), cur: null };
      c.an.fftSize = 512;
      [c.in, c.lo, c.mid, c.hi, c.lp, c.hp, c.vol, c.x].reduce((a, b) => (a.connect(b), b));
      c.x.connect(lim); c.x.connect(c.an);
      return c;
    });
  }
  values(d) {
    const db = v => v < 0 ? v * 26 : v * 6, ny = this.ctx.sampleRate / 2;
    return { lo: db(d.lo), mid: db(d.mid), hi: db(d.hi),
      lp: d.flt < -.02 ? Math.min(ny, 20000) * Math.pow(180 / Math.min(ny, 20000), -d.flt) : ny, hp: d.flt > .02 ? 20 * Math.pow(300, d.flt) : 10,
      q: Math.abs(d.flt) > .02 ? 4 : 0, vol: d.vol * d.vol };
  }
  params(i, d) { const c = this.ch[i], v = this.values(d); return [[c.lo.gain, v.lo], [c.mid.gain, v.mid], [c.hi.gain, v.hi], [c.lp.frequency, v.lp], [c.hp.frequency, v.hp], [c.lp.Q, v.q], [c.hp.Q, v.q], [c.vol.gain, v.vol]] }
  track(node) { this.live.add(node); node.onended = () => this.live.delete(node) }

  /* Остановить старый источник деки и, если она играет, запустить новый с нужного места точно в момент when */
  restart(i, d, t, when) {
    const c = this.ch[i], old = c.cur; c.cur = null;
    if (old) { old.g.gain.setValueAtTime(1, when); old.g.gain.linearRampToValueAtTime(0, when + .006); try { old.src.stop(when + .008) } catch { } }
    const b = d.k && this.buf(d.k), p = DjCore.pos(d, t);
    if (!d.playing || !b || (!d.loop && p >= b.duration - .005)) return;
    const src = this.ctx.createBufferSource(), g = this.ctx.createGain();
    src.buffer = b; src.playbackRate.setValueAtTime(d.rate, when);
    if (d.loop) { src.loop = true; src.loopStart = d.loop.a; src.loopEnd = d.loop.b }
    g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(1, when + .006);
    src.connect(g); g.connect(c.in); src.start(when, Math.max(0, p)); this.track(src); c.cur = { src, g };
  }
  /* Выставить всё состояние сразу (старт и перемотка) */
  reset(s, t, when) {
    this.kill();
    const x = DjCore.gains(s.x);
    s.d.forEach((d, i) => {
      for (const [p, v] of [...this.params(i, d), [this.ch[i].x.gain, x[i]]]) { p.cancelScheduledValues(0); p.setValueAtTime(v, this.ctx.currentTime) }
      this.restart(i, d, t, when);
    });
  }
  /* s: состояние уже после действия ev */
  apply(s, ev, when) {
    if (ev.e === "x") DjCore.gains(s.x).forEach((v, i) => this.ch[i].x.gain.setTargetAtTime(v, when, .012));
    else if (ev.e === "pad") this.pad(ev.n, when);
    else if (ev.e === "set") for (const [p, v] of this.params(ev.d, s.d[ev.d])) p.setTargetAtTime(v, when, .012);
    else if (ev.e === "rate") this.ch[ev.d].cur?.src.playbackRate.setValueAtTime(s.d[ev.d].rate, when);
    else if (ev.e !== "cue") this.restart(ev.d, s.d[ev.d], ev.t, when);
  }
  kill() {
    for (const n of this.live) { try { n.stop() } catch { } try { n.disconnect() } catch { } }
    this.live.clear(); this.ch.forEach(c => c.cur = null);
  }
  /* Сэмплы-эффекты синтезируются на лету: никаких файлов */
  pad(n, when) {
    const ctx = this.ctx, g = ctx.createGain(); g.connect(this.lim);
    const env = (peak, dur, att = .01) => { g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(peak, when + att); g.gain.setValueAtTime(peak, when + dur * .7); g.gain.linearRampToValueAtTime(0, when + dur) };
    const osc = (type, f, from, to) => { const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, when + from); o.connect(g); o.start(when + from); o.stop(when + to); this.track(o); return o };
    const noise = dur => {
      const b = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate), a = b.getChannelData(0); let r = 22222;
      for (let i = 0; i < a.length; i++) { r = (r * 16807) % 2147483647; a[i] = r / 1073741824 - 1 }
      const s = ctx.createBufferSource(); s.buffer = b; this.track(s); return s;
    };
    if (n === 0) { env(.16, 1.1); [[0, .2], [.28, .48], [.56, 1.1]].forEach(([a, b]) => [370, 466, 554].forEach(f => osc("sawtooth", f, a, b))) }
    else if (n === 1) { env(.22, .6); const o = osc("square", 1900, 0, .6); o.frequency.exponentialRampToValueAtTime(110, when + .55) }
    else if (n === 2) { const s = noise(.3), f = ctx.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = 1500; f.Q.value = .8; s.connect(f); f.connect(g);
      g.gain.setValueAtTime(0, when); [0, .018, .036].forEach(a => { g.gain.setValueAtTime(.9, when + a); g.gain.linearRampToValueAtTime(.15, when + a + .014) }); g.gain.setValueAtTime(.7, when + .055); g.gain.exponentialRampToValueAtTime(.001, when + .28); s.start(when) }
    else { const s = noise(1.6), f = ctx.createBiquadFilter(); f.type = "bandpass"; f.Q.value = 2.5; f.frequency.setValueAtTime(300, when); f.frequency.exponentialRampToValueAtTime(7000, when + 1.5); s.connect(f); f.connect(g);
      g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(.55, when + 1.45); g.gain.linearRampToValueAtTime(0, when + 1.6); s.start(when) }
  }
}

/* Проигрывает партитуру. Действия ставятся в расписание Web Audio заранее, поэтому свёрнутое окно не сбивает ритм */
class DjReplay {
  constructor(rig, rec) { this.rig = rig; this.rec = rec; this.at = 0; this.running = false }
  time() { return this.running ? Math.max(this.from, this.rig.ctx.currentTime - this.t0) : this.at }
  start(pos) {
    pos = DjCore.num(pos, 0, this.rec.dur, 0);
    const when = this.rig.ctx.currentTime + .05, { s, i } = DjCore.stateAt(this.rec, pos);
    this.s = s; this.i = i; this.t0 = when - pos; this.from = pos; this.running = true;
    this.rig.reset(s, pos, when); this.tick();
  }
  tick() {
    if (!this.running) return;
    const edge = this.rig.ctx.currentTime - this.t0 + 1.5, ev = this.rec.ev;
    while (this.i < ev.length && ev[this.i].t < edge) { const e = ev[this.i++]; DjCore.apply(this.s, e); this.rig.apply(this.s, e, this.t0 + e.t) }
  }
  pause() { this.at = Math.min(this.rec.dur, this.time()); this.running = false; this.rig.kill() }
}

/* ---------- Загрузка треков ---------- */
const DjAudio = {
  ctx: null, cache: new Map(), wait: new Map(), keep: new Set(),
  context() { this.ctx ||= new AudioContext(); if (this.ctx.state === "suspended") this.ctx.resume().catch(() => { }); return this.ctx },
  url(t) {
    if (!DjCore.okKey(t?.k)) return null;
    if (t.k.startsWith("au:")) return `${AUD}/tracks/${t.k.slice(3)}/stream?app_name=${APP}`;
    return /^https:\/\/[\w.-]+\.jamendo\.com\//.test(t.uri || "") ? t.uri : null;
  },
  get(k) { return this.cache.get(k)?.buf },
  async bytes(url) {
    try { const r = await fetch(url); if (!r.ok) throw new Error("HTTP " + r.status); return await r.arrayBuffer() }
    catch (e) {   // источник не отдал файл странице напрямую: качаем через Rust
      if (!window.__TAURI__) throw e;
      return await window.__TAURI__.core.invoke("audio", { url });
    }
  },
  load(t) {
    const k = t.k, have = this.cache.get(k);
    if (have) { this.cache.delete(k); this.cache.set(k, have); return Promise.resolve(have) }
    if (this.wait.has(k)) return this.wait.get(k);
    const job = (async () => {
      const url = this.url(t); if (!url) throw new Error("Для пульта подходят только треки Audius и Jamendo");
      if (t.ms > 15 * 60000) throw new Error("Трек длиннее 15 минут, пульт такой не потянет");
      let buf;
      try { buf = await this.context().decodeAudioData(await this.bytes(url)) }
      catch (e) { throw new Error(`«${t.title}» не загрузился. Источник не отдал файл`) }
      const e = { buf }; this.cache.set(k, e); this.trim(k); return e;
    })().finally(() => this.wait.delete(k));
    this.wait.set(k, job); return job;
  },
  trim(fresh) {   // распакованный звук занимает много памяти: держим не больше 8 лишних треков
    for (const k of this.cache.keys()) { if (this.cache.size <= 8) break; if (k !== fresh && !this.keep.has(k) && !(typeof DJ !== "undefined" && DJ.uses(k))) this.cache.delete(k) }
  },
  mono(buf) { const a = buf.getChannelData(0); if (buf.numberOfChannels < 2) return a; const b = buf.getChannelData(1), m = new Float32Array(a.length); for (let i = 0; i < a.length; i++) m[i] = (a[i] + b[i]) / 2; return m }
};
if (typeof module !== "undefined") module.exports = { DjCore };
