/* Eternum Music: статус в Discord («Слушает Eternum Music»), как у Spotify.
   Application ID зашит ниже (DISCORD_APP_ID). Сам Discord должен быть запущен на этом ПК.
   Лимиты Discord не задеваем: статус меняется только при смене трека, паузе или перемотке,
   а Rust-часть (src-tauri/src/discord.rs) шлёт не чаще раза в 4 секунды и склеивает частые изменения в одно. */
const DISCORD_APP_ID = "1576677494843646003";   // приложение «Eternum Music» на discord.com/developers (можно переопределить в config.js)
const Discord = {
  last: "", sentAt: 0, pausedAt: 0, start: 0, on: false,
  id() { return String(C.DISCORD_APP_ID || DISCORD_APP_ID).trim() },
  enabled() { return ld("et-discord", true) && /^\d{15,22}$/.test(this.id()) && !!window.__TAURI__ },
  cut(s, n = 128) { s = String(s || "").trim(); if (s.length < 2) s = (s + "  ").slice(0, 2); return s.length > n ? s.slice(0, n - 1) + "…" : s },
  url(u) { return typeof u === "string" && /^https:\/\//.test(u) && u.length <= 256 ? u : null },
  logo() { return C.UPDATE_REPO ? `https://raw.githubusercontent.com/${C.UPDATE_REPO}/main/ui/img/logo.png` : null },

  activity() {
    const P = typeof Player !== "undefined" ? Player : null, t = P?.t;
    if (!t || P.resolving || !P.mode) return null;
    if (!P.playing) {   // на паузе: показываем трек без таймера, через 10 минут паузы убираем статус совсем
      if (!this.pausedAt) this.pausedAt = Date.now();
      if (Date.now() - this.pausedAt > 10 * 60e3) return null;
    } else this.pausedAt = 0;
    const logo = this.logo(), cover = this.url(t.big) || this.url(t.cover) || logo;
    const a = {
      type: 2,                       // «Слушает»
      details: this.cut(t.title),
      state: this.cut(P.playing ? t.artist || "Неизвестный исполнитель" : "На паузе · " + (t.artist || "")),
      assets: {}, instance: false
    };
    if (cover) a.assets.large_image = cover;   // large_text не задаём: у статуса «Слушает» Discord выводит его третьей строкой, и исполнитель дублировался
    if (logo && cover !== logo) { a.assets.small_image = logo; a.assets.small_text = "Eternum Music" }
    if (P.playing) {   // полоска прогресса, как у Spotify
      const pos = P.pos, dur = P.dur, now = Date.now(), st = Math.round(now - pos);
      // начало трека «плывёт» на доли секунды: держим старое, пока не перемотали
      this.start = Math.abs(st - this.start) < 2500 ? this.start : st;
      a.timestamps = { start: this.start }; if (dur > pos) a.timestamps.end = this.start + Math.round(dur);
    }
    if (C.UPDATE_REPO) a.buttons = [{ label: "Скачать Eternum Music", url: `https://github.com/${C.UPDATE_REPO}/releases/latest` }];
    return a;
  },

  async tick() {
    if (!window.__TAURI__ || !this.id()) return;
    if (!this.enabled()) { if (this.last !== "off") { this.last = "off"; this.send(null) } return }
    const a = this.activity(), j = a ? JSON.stringify(a) : null, sig = j || "none";
    if (sig === this.last) return;   // ничего не поменялось: ничего не шлём
    this.last = sig; this.send(j);
  },
  async send(j) {
    try { this.on = await window.__TAURI__.core.invoke("discord_presence", { appId: this.id(), activity: j }) } catch (e) { this.on = false; console.warn("Discord:", e) }
  }
};
setInterval(() => Discord.tick(), 2000);
