/* Eternum Music: проверка и установка обновлений через GitHub Releases */
const verNum = v => String(v).replace(/^v/, "").split(".").map(n => parseInt(n, 10) || 0);
const verCmp = (a, b) => { const x = verNum(a), y = verNum(b); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); return 0 };
const Upd = {
  info: null, busy: false,
  async check(silent) {
    if (!C.UPDATE_REPO) { if (!silent) toast("Укажи UPDATE_REPO в ui/config.js (репозиторий с релизами), см. README"); return null }
    try {
      const r = await J("GET", `https://api.github.com/repos/${C.UPDATE_REPO}/releases/latest`, { headers: { Accept: "application/vnd.github+json" } });
      const v = String(r.tag_name || "").replace(/^v/, ""), a = (r.assets || []).find(x => /setup\.exe$/i.test(x.name)) || (r.assets || []).find(x => /\.exe$/i.test(x.name));
      this.info = a && verCmp(v, APP_VERSION) > 0 ? { v, notes: r.body || "", url: a.browser_download_url, name: a.name } : null;
    } catch (e) { if (!silent) toast(e.status === 404 ? "Релизов пока нет. Опубликуй первый релиз на GitHub" : "Не удалось проверить обновления: " + e.message); return null }
    ui.updDot(); return this.info;
  },
  async press() {
    if (this.busy) return;
    const i = this.info || await this.check(false);
    if (i) return this.modal(i);
    if (C.UPDATE_REPO) toast(`Установлена последняя версия ${APP_VERSION}`);
  },
  modal(i) {
    const m = modal(`<h3>Доступна версия ${esc(i.v)}</h3><p class="mut" style="margin:0 0 12px">У тебя ${esc(APP_VERSION)}. Приложение закроется, обновится и откроется само.</p>
      <div class="notes">${esc(i.notes || "Улучшения и исправления").split("\n").map(l => `<p>${l.replace(/^- /, "• ")}</p>`).join("")}</div>
      <div class="mact"><button class="pbtn off" data-x="0">Позже</button><button class="pbtn" data-x="1">Обновить сейчас</button></div>`);
    m.querySelector('[data-x="0"]').onclick = closeModal; m.querySelector('[data-x="1"]').onclick = () => this.install(i, m);
  },
  async install(i, m) {
    if (!window.__TAURI__) return toast("Установка обновлений работает в приложении, не в браузере");
    this.busy = true; const box = m.querySelector(".mbox"); box.innerHTML = `<h3>Скачиваю ${esc(i.v)}…</h3><div class="spin"></div><p class="mut">Не закрывай приложение</p>`;
    try {
      const path = await window.__TAURI__.core.invoke("download_file", { url: i.url, name: i.name });
      box.innerHTML = `<h3>Устанавливаю…</h3><div class="spin"></div><p class="mut">Приложение перезапустится</p>`;
      await window.__TAURI__.core.invoke("run_installer", { path });
    } catch (e) { this.busy = false; closeModal(); toast("Обновление не удалось: " + (e.message || e)) }
  }
};
function whatsNew() {
  modal(`<h3>Что нового?</h3><div class="wn">${CHANGELOG.map(e => `<section><h4>Версия ${esc(e.v)} <small>${esc(e.date)}</small></h4><ul>${e.items.map(x => `<li>${esc(x)}</li>`).join("")}</ul></section>`).join("")}</div>
    <div class="mact"><button class="pbtn" data-x="0">Понятно</button></div>`, "wide").querySelector("[data-x]").onclick = closeModal;
}
