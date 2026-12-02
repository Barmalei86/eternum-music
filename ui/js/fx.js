/* Eternum Music: обработка звука в реальном времени (Web Audio).
   Пресеты «Бас», «Вокал», «Рок», «Поп» и ползунок силы эффекта. Меняются прямо во время игры, без перезапуска трека.
   Работает на треках, которые играет встроенный <audio> (Audius, Jamendo, прямые потоки).
   Плеер YouTube сидит в iframe, и браузер не отдаёт его звук наружу, поэтому на таких треках обработка невозможна.
   Пока выбран «Оригинал», трек играет на обычном <audio> без Web Audio, ровно как раньше.

   Как устроено: у плеера два элемента <audio>. Обычный (Player.a0) и «обработанный» (Fx.a), который создаётся при первом включении эффекта.
   У второго стоит crossOrigin="anonymous", иначе браузер глушит звук из чужого источника. Если источник не отдаёт CORS-заголовки
   или Web Audio не запустился, трек сам переезжает на обычный элемент и играет без эффекта (Fx.back). */

/* Полосы эквалайзера: тип, частота (Гц), добротность. Усиление в дБ задаёт пресет (g, по одному числу на полосу) */
const FX_BANDS = [["lowshelf", 80, .7], ["peaking", 250, 1], ["peaking", 1000, .9], ["peaking", 3200, .9], ["highshelf", 7000, .7]];
/* g: усиление полос в дБ; pre: предусиление в дБ. Подобрано на розовом шуме так, чтобы пресет менял тембр, а общая громкость
   оставалась около исходной (иначе «громче» звучало бы как «лучше»). Всё масштабируется ползунком «Сила» (100% = как записано здесь) */
const FX_PRESETS = {
  off:   { n: "Оригинал", d: "Без обработки", g: [0, 0, 0, 0, 0], pre: 0 },
  bass:  { n: "Бас", d: "Плотный низ и сильный удар", g: [8, 3, -1, -1, 0], pre: -3.8 },
  vocal: { n: "Вокал", d: "Голос выходит вперёд", g: [-4, -2, 2, 4.5, 2], pre: -1 },
  rock:  { n: "Рок", d: "Мощный низ, яркие верха", g: [6.5, -2.5, 1, 3.5, 5], pre: -5.2 },
  pop:   { n: "Поп", d: "Чистый, яркий, плотный звук", g: [3.5, -1.5, 0, 3, 5], pre: -3.2 }
};
const fxDb = db => Math.pow(10, db / 20);

const Fx = {
  p: "off", k: 70, ctx: null, a: null, g: null, bad: new Set(), dead: false, chk: 0, outT: 0,
  get on() { return this.p !== "off" },
  host(u) { try { return new URL(u, location.href).host } catch { return "" } },
  /* Нужна ли этому адресу обработка: эффект включён, Web Audio есть и источник уже не отказывал */
  wants(u) { return this.on && !this.dead && !!(window.AudioContext || window.webkitAudioContext) && !this.bad.has(this.host(u)) },

  load() {
    const s = ld("et-fx", {}), p = s && s.p;
    this.p = FX_PRESETS[p] ? p : "off"; this.k = Number.isFinite(+s?.k) ? Math.max(0, Math.min(100, Math.round(+s.k))) : 70;
  },
  save() { sv("et-fx", { p: this.p, k: this.k }) },

  /* <audio> с обработкой: создаётся один раз, когда эффект впервые понадобился */
  el(P) {
    if (this.a) return this.a;
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return null;
    try {
      const ctx = this.ctx = new C({ latencyHint: "playback" });
      const a = new Audio(); a.crossOrigin = "anonymous"; P.bind(a);
      const mk = (type, f, q, v) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; n.gain.value = v || 0; return n };
      const src = ctx.createMediaElementSource(a), dry = ctx.createGain(), pre = ctx.createGain(), wet = ctx.createGain(), out = ctx.createGain();
      const f = FX_BANDS.map(b => mk(b[0], b[1], b[2]));
      /* Мягкий ограничитель пиков: до 0.8 шкалы звук не меняется вообще, выше плавно прижимается и никогда не превышает ~0.95 (вместо жёсткого треска) */
      const sh = ctx.createWaveShaper(), N = 2049, A = .8, cv = new Float32Array(N);
      for (let i = 0; i < N; i++) { const x = i / (N - 1) * 2 - 1, ax = Math.abs(x); cv[i] = ax <= A ? x : Math.sign(x) * (A + (1 - A) * Math.tanh((ax - A) / (1 - A))) }
      sh.curve = cv; sh.oversample = "2x";
      dry.gain.value = 1; wet.gain.value = 0;
      src.connect(dry); dry.connect(out);
      src.connect(pre); let n = pre; f.forEach(x => { n.connect(x); n = x }); n.connect(sh); sh.connect(wet); wet.connect(out);
      out.connect(ctx.destination);
      this.a = a; this.g = { f, pre, sh, wet, dry, out };
      ctx.onstatechange = () => { if (ctx.state === "suspended" && P.a === a && !a.paused) ctx.resume().catch(() => { }) };
      this.apply();
      return a;
    } catch (e) { this.dead = true; this.a = this.g = null; try { this.ctx?.close() } catch { } this.ctx = null; return null }
  },

  /* Выставляет фильтры под текущий пресет и силу. Плавно, чтобы не было щелчков */
  apply() {
    const g = this.g, ctx = this.ctx; if (!g || !ctx) return;
    const p = FX_PRESETS[this.p], k = this.k / 100, on = this.on, t = ctx.currentTime;
    const to = (prm, v) => { try { prm.cancelScheduledValues(t); prm.setTargetAtTime(v, t, .05) } catch { prm.value = v } };
    p.g.forEach((db, i) => to(g.f[i].gain, on ? db * k : 0));
    to(g.pre.gain, fxDb(on ? p.pre * k : 0));
    to(g.wet.gain, on ? 1 : 0); to(g.dry.gain, on ? 0 : 1);
  },

  /* Убрать элемент из игры: пауза, и сеть больше не качается */
  shut(a) { if (!a) return; try { a.pause(); a.removeAttribute("src"); a.load() } catch { } },

  /* Трек уже играет на обычном элементе, а эффект только что включили: переносим его на «обработанный» с той же секунды */
  migrate(P) {
    const cur = P.a; if (!cur || P.mode !== "au" || cur !== P.a0 || !cur.src) return;
    const url = cur.currentSrc || cur.src; if (!this.wants(url)) return;
    const a = this.el(P); if (!a) return;
    const pos = cur.currentTime, was = !cur.paused;
    P.a = a; this.shut(cur);
    a.volume = volGain(P.vol); a.src = url;
    a.addEventListener("loadedmetadata", () => { if (pos) a.currentTime = pos }, { once: true });
    if (was) a.play().catch(() => { });
  },

  /* Вернуть трек на обычный <audio> с той же секунды (источник без CORS или Web Audio не завёлся) */
  back(P, why) {
    const a = this.a; if (!a || P.a !== a) return false;
    const url = a.currentSrc || a.src; if (!url) return false;
    const pos = a.currentTime, was = P.playing, n = P.a0;
    P.a = n; this.shut(a);
    n.volume = volGain(P.vol); n.src = url;
    n.addEventListener("loadedmetadata", () => { if (pos) n.currentTime = pos }, { once: true });
    if (was) n.play().catch(() => { });
    if (why) toast(why);
    this.sync(); return true;
  },
  /* Ошибка загрузки на «обработанном» элементе: скорее всего источник не отдаёт CORS-заголовки. Запоминаем адрес и играем без эффекта */
  lost(P, a) {
    if (a !== this.a) return false;
    const h = this.host(a.currentSrc || a.src); if (h) this.bad.add(h);
    return this.back(P, "Этот источник не отдаёт звук для обработки, трек играет без эффекта");
  },
  /* Трек заиграл: будим Web Audio и проверяем, что оно действительно запустилось (иначе звук был бы тихим) */
  watch(P, a) {
    if (a !== this.a || !this.ctx) return;
    this.ctx.resume().catch(() => { });
    if (this.chk) return;
    this.chk = setTimeout(() => {
      this.chk = 0;
      if (P.a === a && !a.paused && this.ctx && this.ctx.state !== "running") { this.dead = true; this.back(P, "Не получилось запустить обработку звука, трек играет без эффекта") }
    }, 1800);
  },

  set(id) {
    if (!FX_PRESETS[id]) return;
    this.p = id; this.save();
    if (this.on) { this.migrate(Player); if (this.ctx && this.ctx.state === "suspended") this.ctx.resume().catch(() => { }) }   // клик по пресету - жест пользователя, звук можно будить
    this.apply(); this.sync();
  },
  setK(v) { this.k = Math.max(0, Math.min(100, Math.round(v))); this.save(); this.apply(); const e = $("#fxkv"); if (e) e.textContent = this.k + "%" },

  /* Что сейчас происходит, простыми словами */
  note() {
    const P = Player;
    if (!this.on) return "Выбери пресет: звук изменится прямо во время игры.";
    if (this.dead) return "Обработка звука не запустилась на этом устройстве.";
    if (P.mode === "yt") return "Этот трек играет через YouTube, и обработать его звук нельзя. Эффект работает на треках встроенного плеера (Audius, Jamendo).";
    if (P.mode === "au") return P.a === this.a ? "Эффект включён." : "Этот источник не отдаёт звук для обработки, трек играет без эффекта.";
    return "Эффект включится, когда начнёт играть трек встроенного плеера.";
  },

  render() {
    const el = $("#fxp"); if (!el) return;
    el.innerHTML = `<h4>Звук</h4>
      <div class="fxg">${Object.entries(FX_PRESETS).map(([id, p]) => `<button class="fxb${id === this.p ? " on" : ""}" data-fx="${id}"><b>${p.n}</b><small>${p.d}</small></button>`).join("")}</div>
      <div class="fxs"><span>Сила</span><input type="range" id="fxk" min="0" max="100" value="${this.k}" aria-label="Сила эффекта"><b id="fxkv">${this.k}%</b></div>
      <p class="fxn" id="fxn"></p>`;
    this.sync();
  },
  /* Подсветка кнопки и статус. Окно целиком не перерисовывается, чтобы не сбивать перетаскивание ползунка */
  sync() {
    const b = $('[data-a="fx"]'); if (b) b.classList.toggle("on", this.on);
    const el = $("#fxp"); if (!el || el.hidden) return;
    el.querySelectorAll("[data-fx]").forEach(x => x.classList.toggle("on", x.dataset.fx === this.p));
    const n = $("#fxn"); if (n) n.textContent = this.note();
  },
  open() {
    const el = $("#fxp"); if (!el) return; clearTimeout(this.outT); el.classList.remove("out");
    $("#bellp").hidden = true; if (typeof jamClose === "function") jamClose();
    el.hidden = false; this.render();
  },
  close() {
    const el = $("#fxp"); if (!el || el.hidden) return; clearTimeout(this.outT);
    el.classList.add("out"); this.outT = setTimeout(() => { el.hidden = true; el.classList.remove("out") }, 170);
  }
};
Fx.load();

document.addEventListener("click", e => {
  if (e.target.closest('[data-a="fx"]')) { const el = $("#fxp"); el && (el.hidden || el.classList.contains("out")) ? Fx.open() : Fx.close(); return }
  const b = e.target.closest("[data-fx]"); if (b) Fx.set(b.dataset.fx);
});
document.addEventListener("input", e => { if (e.target.id === "fxk") Fx.setK(+e.target.value) });
document.addEventListener("pointerdown", e => { const el = $("#fxp"); if (el && !el.hidden && !e.target.closest('#fxp,[data-a="fx"]')) Fx.close() }, true);
document.addEventListener("keydown", e => { if (e.key === "Escape") Fx.close() });
