/* Eternum Music: рулетка треков в стиле открытия кейсов.
   Трек выбирается по вкусу: из «Миксов дня» (они строятся по истории прослушивания) и хитов твоих любимых жанров.
   Редкость = насколько трек далёк от привычного:
     синий     — твои любимые артисты (Микс дня 1)
     фиолетовый — хиты твоих любимых жанров (Миксы дня 2-4)
     розовый   — открытия: хиты вне привычных артистов
     золотой   — джекпот: хит твоего главного жанра, который ты ещё ни разу не слушал */
const ROU_TIERS = [
  { id: "blue", name: "Обычный", hint: "Твои любимые артисты", w: 55, c: "75 140 255" },
  { id: "purple", name: "Редкий", hint: "Хиты любимых жанров", w: 28, c: "160 90 255" },
  { id: "pink", name: "Эпический", hint: "Открытие: новый для тебя артист", w: 13, c: "235 75 200" },
  { id: "gold", name: "Легендарный", hint: "Джекпот: хит, который ты ещё не слышал", w: 4, c: "255 196 60" }
];
const ROU_CARD = 148;   // ширина карточки + отступ, px (совпадает с CSS)

const Roulette = {
  pool: null, poolAt: 0, spinning: false, last: ld("et-rou-last", []),

  async buildPool() {
    if (this.pool && Date.now() - this.poolAt < 10 * 60e3) return this.pool;
    if (!Mix.ids.length) { try { await buildMixes() } catch { } }
    const heard = new Set(ME.hist.map(e => e.t?.k).filter(Boolean)), recent = new Set(ME.hist.slice(0, 30).map(e => e.t?.k));
    const T = { blue: [], purple: [], pink: [], gold: [] }, inMix = new Set();
    Mix.ids.forEach(id => {
      const p = PL.get(id); if (!p?.tr?.length) return;
      const tier = p.name === "Микс дня 1" ? "blue" : p.name === "Открытия" ? "pink" : "purple";
      p.tr.forEach(k => { if (Tk.get(k)) { T[tier].push(k); inMix.add(k) } });
    });
    try {
      const hp = await hitPool();
      const genres = tasteProfile().genres.map(gRu).filter(g => g && hp.byGenre[g]);
      const src = genres.length ? hp.byGenre[genres[0]] : hp.all;
      T.gold = src.filter(k => !heard.has(k) && !inMix.has(k));
      if (T.gold.length < 5) T.gold = hp.all.filter(k => !heard.has(k) && !inMix.has(k));
      // истории ещё нет (новый пользователь): раскладываем общие хиты по редкостям
      if (!T.blue.length && !T.purple.length) { const a = shuf(hp.all, "rou" + Date.now()); T.blue = a.slice(0, 60); T.purple = a.slice(60, 120); T.pink = a.slice(120, 170) }
    } catch { }
    for (const k in T) { const fr = uniq(T[k]).filter(x => !recent.has(x)); T[k] = fr.length >= 3 ? fr : uniq(T[k]) }
    if (!Object.values(T).some(a => a.length)) throw new Error("Пока не из чего крутить. Послушай пару треков или проверь интернет");
    this.pool = T; this.poolAt = Date.now(); return T;
  },

  pickTier() {
    const av = ROU_TIERS.filter(t => this.pool[t.id]?.length), sum = av.reduce((s, t) => s + t.w, 0);
    let r = Math.random() * sum; for (const t of av) { if ((r -= t.w) < 0) return t } return av[0];
  },
  pick() { const t = this.pickTier(), a = this.pool[t.id]; return { tier: t, k: a[Math.floor(Math.random() * a.length)] } },

  card(x, i) {
    const t = Tk.get(x.k) || {};
    return `<div class="rcard" data-i="${i}" style="--rc:${x.tier.c}">${cv([t.big, t.cover], t.title)}<b>${esc(t.title || "")}</b><small>${esc(t.artist || "")}</small></div>`;
  },

  async open() {
    const m = modal(`<div class="rou">
      <div class="rouhead"><div><h3>Рулетка треков</h3><p class="mut">Крути и лови трек под свой вкус. Чем реже цвет, тем дальше от привычного.</p></div>
        <div class="roulg">${ROU_TIERS.map(t => `<span style="--rc:${t.c}" title="${esc(t.hint)}"><i></i>${t.name} <small>${t.w}%</small></span>`).join("")}</div></div>
      <div class="rouwin"><div class="roustrip" id="rstrip"></div><div class="rouptr"></div></div>
      <div class="roures" id="rres"><p class="mut">Нажми «Крутить»</p></div>
      <div class="roubot"><div class="roulast" id="rlast"></div>
        <div class="mact"><button class="pbtn off" data-rx>Закрыть</button><button class="pbtn rspin" id="rspin" disabled>Собираю треки…</button></div></div>
    </div>`, "rouw");
    m.querySelector("[data-rx]").onclick = () => { if (!this.spinning) closeModal() };
    m.querySelector("#rspin").onclick = () => this.spin();
    m.addEventListener("click", e => {
      const lp = e.target.closest("[data-rplay]"); if (lp) { this.play(lp.dataset.rplay); return }
      const lk = e.target.closest("[data-rlike]"); if (lk) { const k = lk.dataset.rlike; toggleLike(Tk.get(k)); setTimeout(() => { const on = isLiked(k); lk.classList.toggle("on", on); lk.innerHTML = ic(on ? "heartf" : "heart", 20) }, 50) }
    });
    this.lastHtml();
    try {
      await this.buildPool();
      if (!$("#rstrip")) return;
      $("#rstrip").innerHTML = Array.from({ length: 12 }, (_, i) => this.card(this.pick(), i)).join("");
      this.center(0);
      const b = $("#rspin"); b.disabled = false; b.textContent = "Крутить";
    } catch (e) { const r = $("#rres"); if (r) r.innerHTML = `<p class="mut">${esc(e.message)}</p>`; const b = $("#rspin"); if (b) b.textContent = "Недоступно" }
  },

  // ставит ленту так, чтобы карточка i (+сдвиг) была под стрелкой
  center(i, off = 0) {
    const s = $("#rstrip"), w = s?.parentElement; if (!s) return 0;
    const x = w.clientWidth / 2 - (i * ROU_CARD + (ROU_CARD - 8) / 2) - off;
    s.style.transition = "none"; s.style.transform = `translateX(${x}px)`; return x;
  },

  spin() {
    if (this.spinning || !this.pool) return;
    const s = $("#rstrip"), b = $("#rspin"); if (!s) return;
    this.spinning = true; b.disabled = true; b.textContent = "Крутится…";
    $("#rres").innerHTML = `<p class="mut">Удачи…</p>`;
    const N = 64, WIN = 56, items = Array.from({ length: N }, () => this.pick());
    // перед победной карточкой иногда кладём золото: «почти джекпот», как в кейсах
    if (this.pool.gold?.length && Math.random() < .5) items[WIN + (Math.random() < .5 ? 1 : -1)] = { tier: ROU_TIERS[3], k: this.pool.gold[Math.floor(Math.random() * this.pool.gold.length)] };
    const win = items[WIN];
    s.innerHTML = items.map((x, i) => this.card(x, i)).join("");
    // анимация через requestAnimationFrame, а не CSS transition: так она работает,
    // даже если в Windows выключены «эффекты анимации» (prefers-reduced-motion)
    const x0 = this.center(2);
    const off = (Math.random() - .5) * (ROU_CARD - 30);   // останавливаемся не ровно по центру карточки
    const wc = s.parentElement.clientWidth / 2;
    const x1 = wc - (WIN * ROU_CARD + (ROU_CARD - 8) / 2) - off;
    const dur = 6200 + Math.random() * 1200, t0 = performance.now();
    const ease = t => 1 - Math.pow(1 - t, 4);   // быстрый старт, долгое плавное торможение
    let lastIdx = Math.floor((wc - x0) / ROU_CARD);
    const frame = now => {
      if (!this.spinning || !$("#rstrip")) { this.spinning = false; return }
      const p = Math.min(1, (now - t0) / dur), x = x0 + (x1 - x0) * ease(p);
      s.style.transform = `translateX(${x}px)`;
      const idx = Math.floor((wc - x) / ROU_CARD);
      if (idx !== lastIdx) { this.click(); lastIdx = idx }   // щелчок на каждой карточке под стрелкой
      if (p < 1) requestAnimationFrame(frame); else setTimeout(() => this.done(win, WIN), 250);
    };
    requestAnimationFrame(frame);
  },

  done(win, idx) {
    this.spinning = false;
    const c = $(`#rstrip .rcard[data-i="${idx}"]`); if (c) c.classList.add("win");
    const t = Tk.get(win.k) || {}, b = $("#rspin");
    if (b) { b.disabled = false; b.textContent = "Крутить ещё" }
    this.chime(win.tier.id);
    this.last = [{ k: win.k, tier: win.tier.id, t: slim(t) }, ...this.last.filter(x => x.k !== win.k)].slice(0, 8); sv("et-rou-last", this.last);
    const r = $("#rres"); if (!r) return;
    r.innerHTML = `<div class="rwin" style="--rc:${win.tier.c}">${cv([t.big, t.cover], t.title)}
      <div class="rwt"><small class="rtag">${win.tier.name} · ${esc(win.tier.hint)}</small><b>${esc(t.title || "")}</b><span>${esc(t.artist || "")}</span></div>
      <div class="rwa"><button class="ib hb ${isLiked(win.k) ? "on" : ""}" data-rlike="${esc(win.k)}" aria-label="В любимое">${ic(isLiked(win.k) ? "heartf" : "heart", 20)}</button>
      <button class="pbtn" data-rplay="${esc(win.k)}">${ic("play", 16)} Слушать</button></div></div>`;
    this.lastHtml();
  },

  play(k) {
    // очередь: выигранный трек, дальше похожие из той же редкости, чтобы музыка не обрывалась
    const tier = this.last.find(x => x.k === k)?.tier || "blue";
    const more = shuf((this.pool?.[tier] || []).filter(x => x !== k), "rq" + Date.now()).slice(0, 25);
    if (!Tk.get(k)) { const l = this.last.find(x => x.k === k); if (l?.t) reg(l.t) }
    Player.play(k, [k, ...more]); closeModal();
  },

  lastHtml() {
    const el = $("#rlast"); if (!el) return;
    const xs = this.last.filter(x => x.t || Tk.get(x.k));
    el.innerHTML = xs.length ? `<small class="mut">Последние:</small>${xs.map(x => { const t = Tk.get(x.k) || x.t, c = ROU_TIERS.find(z => z.id === x.tier)?.c || "255 255 255"; return `<button class="rl" style="--rc:${c}" data-rplay="${esc(x.k)}" title="${esc((t.title || "") + " — " + (t.artist || ""))}">${cv([t.big, t.cover], t.title)}</button>` }).join("")}` : "";
  },

  // звуки: короткий щелчок и мелодия выигрыша (синтез, без файлов). Тише, чем музыка
  ac: null,
  audio() { try { return this.ac || (this.ac = new (window.AudioContext || window.webkitAudioContext)()) } catch { return null } },
  beep(f, t0, len, vol, type = "square") {
    const a = this.audio(); if (!a) return;
    const o = a.createOscillator(), g = a.createGain(); o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(vol, a.currentTime + t0); g.gain.exponentialRampToValueAtTime(.0001, a.currentTime + t0 + len);
    o.connect(g).connect(a.destination); o.start(a.currentTime + t0); o.stop(a.currentTime + t0 + len + .02);
  },
  click() { this.beep(1800 + Math.random() * 300, 0, .03, .035) },
  chime(tier) {
    const notes = { blue: [523, 659], purple: [523, 659, 784], pink: [523, 659, 784, 1047], gold: [523, 659, 784, 1047, 1319, 1568] }[tier] || [523];
    notes.forEach((f, i) => this.beep(f, i * .09, .35, tier === "gold" ? .09 : .06, "triangle"));
  }
};

document.addEventListener("click", e => { if (e.target.closest("#roul")) Roulette.open() });
