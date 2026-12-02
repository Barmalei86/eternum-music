/* Eternum Music: ядро (утилиты, HTTP, иконки, модалки, меню) */
const C = window.CFG || {};
const ld = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d } catch { return d } };
const sv = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { } };
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtMs = ms => { const s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0") };
const plu = n => { const a = n % 10, b = n % 100; return n + " " + (a === 1 && b !== 11 ? "трек" : a >= 2 && a <= 4 && (b < 10 || b >= 20) ? "трека" : "треков") };
const debounce = (f, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => f(...a), ms) } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const okImg = u => /^(https:\/\/[^"')\s]+|data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+)$/.test(u || "") ? u : undefined;

function toast(m, ms = 4500) {
  let t = $("#toast");
  if (!t) { t = document.createElement("div"); t.id = "toast"; document.body.append(t) }
  t.textContent = m; t.className = "show"; clearTimeout(t._t); t._t = setTimeout(() => t.className = "", ms);
}

/* ---------- HTTP: через Rust (без CORS) в приложении, fetch в браузере ---------- */
async function req(method, url, { headers = {}, body } = {}) {
  if (window.__TAURI__) {
    const r = await window.__TAURI__.core.invoke("http", { method, url, headers, body: body ?? null });
    return { status: r.status, text: r.body };
  }
  const r = await fetch(url, { method, headers, body });
  return { status: r.status, text: await r.text() };
}
async function J(method, url, opt) {
  const r = await req(method, url, opt); let d;
  try { d = r.text ? JSON.parse(r.text) : null } catch { d = null }
  if (r.status >= 400) {
    const m = d && (d.error_description || d.msg || d.message || (typeof d.error === "string" ? d.error : d.error?.message));
    throw Object.assign(new Error(m || "Ошибка " + r.status), { status: r.status, data: d });
  }
  return d;
}

/* ---------- Иконки ---------- */
const I = {
  home: '<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  lib: '<path d="M5 20V10M12 20V4M19 20v-7"/>',
  music: '<path d="M9 18V6l11-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.3-5.5 6.5-5.5s5.700 1.900 6.500 5.500"/><path d="M16 4.700a3.500 3.500 0 0 1 0 6.600M18 14.800c1.900.7 3.100 2.400 3.500 5.200"/>',
  play: '<path class="f" d="M7 4.500v15l13-7.500z"/>', pause: '<path class="f" d="M6 4h4v16H6zM14 4h4v16h-4z"/>',
  prev: '<path class="f" d="M6 5h2v14H6zM20 5v14L9 12z"/>', next: '<path class="f" d="M16 5h2v14h-2zM4 5v14l11-7z"/>',
  shuf: '<path d="M3 7h4l10 10h4M3 17h4l3-3M14 10l3-3h4M18 4l3 3-3 3M18 14l3 3-3 3"/>',
  rep: '<path d="M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3"/>',
  rep1: '<path d="M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3"/><path d="M11 10l1.500-1v6"/>',
  vol: '<path d="M4 9v6h4l5 4V5L8 9zM17 8a5 5 0 0 1 0 8"/>',
  dots: '<path class="f" d="M5 12a1.500 1.500 0 1 0 .01 0zM12 12a1.500 1.500 0 1 0 .01 0zM19 12a1.500 1.500 0 1 0 .01 0z"/>',
  heart: '<path d="M12 20s-8-5-8-11a4.500 4.500 0 0 1 8-2.500A4.500 4.500 0 0 1 20 9c0 6-8 11-8 11z"/>',
  heartf: '<path class="f" d="M12 20s-8-5-8-11a4.500 4.500 0 0 1 8-2.500A4.500 4.500 0 0 1 20 9c0 6-8 11-8 11z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  lyr: '<path d="M4 6h16M4 12h10M4 18h13"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', check: '<path d="M5 12.500l4.500 4.500L19 7"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>',
  bell: '<path d="M6 17V11a6 6 0 1 1 12 0v6l1.500 2h-15zM10 21h4"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 0 0-.1-1.200l2-1.500-2-3.400-2.300 1a7 7 0 0 0-2-1.200L14.200 3h-4l-.4 2.700a7 7 0 0 0-2 1.200l-2.300-1-2 3.400 2 1.500a7 7 0 0 0 0 2.400l-2 1.500 2 3.400 2.300-1a7 7 0 0 0 2 1.200l.4 2.700h4l.4-2.700a7 7 0 0 0 2-1.200l2.300 1 2-3.400-2-1.500c.1-.4.100-.8.100-1.200z"/>',
  back: '<path d="M15 5l-7 7 7 7"/>', edit: '<path d="M4 20h4L19 9l-4-4L4 16zM13.500 6.500l4 4"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
  queue: '<path d="M4 6h12M4 12h12M4 18h7M17 15v6l4-3z"/>', img: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-8 9"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>', globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.500-3.500M4 4v4h4M4 13a8 8 0 0 0 14.500 3.500M20 20v-4h-4"/>',
  sparkle: '<path d="M12 3l1.800 5.200L19 10l-5.200 1.800L12 17l-1.800-5.200L5 10l5.200-1.800zM18.500 16l.8 2.200 2.200.8-2.200.8-.8 2.200-.8-2.200-2.200-.8 2.200-.8z"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H4v1a4 4 0 0 0 4 4M16 6h4v1a4 4 0 0 1-4 4M12 13v4M8 20h8M9.5 17h5v3h-5z"/>',
  star: '<path d="M12 3.500l2.600 5.300 5.900.9-4.2 4.100 1 5.800-5.300-2.800-5.300 2.8 1-5.8-4.2-4.1 5.900-.9z"/>',
  crown: '<path d="M4 18l-1-11 5 4 4-7 4 7 5-4-1 11zM4 21h16"/>', down: '<path d="M6 9l6 6 6-6"/>', link: '<path d="M10 14a4 4 0 0 0 5.700 0l3-3a4 4 0 0 0-5.700-5.700L12 6.300M14 10a4 4 0 0 0-5.700 0l-3 3a4 4 0 0 0 5.700 5.700L12 17.700"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>', expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  eq: '<path d="M6 4v5M6 13v7M12 4v9M12 17v3M18 4v3M18 11v9"/><circle cx="6" cy="11" r="2"/><circle cx="12" cy="15" r="2"/><circle cx="18" cy="9" r="2"/>'
};
const ic = (n, s) => `<svg viewBox="0 0 24 24"${s ? ` style="width:${s}px;height:${s}px"` : ""}>${I[n]}</svg>`;

/* ---------- Обложки: картинка поверх цветной заглушки с буквой ---------- */
const hueOf = s => { let h = 7; for (const c of String(s ?? "")) h = (h * 31 + c.charCodeAt(0)) % 360; return h };
function cv(src, seed, cls = "") {
  const arr = (Array.isArray(src) ? src : [src]).map(okImg).filter(Boolean);
  const l = ([...String(seed || "").replace(/[^\p{L}\p{N}]/gu, "")][0] || "♪").toUpperCase();
  const im = u => `<img loading="lazy" decoding="async" alt="" src="${esc(u)}" onerror="this.remove()">`;
  const inner = arr.length >= 4 ? `<span class="mos">${arr.slice(0, 4).map(im).join("")}</span>` : arr.length ? im(arr[0]) : "";
  return `<span class="cv ${cls}" style="--h:${hueOf(seed)}" data-l="${esc(l)}">${inner}</span>`;
}
function avatar(p, cls = "") {
  const nick = p?.nick || "?";
  return cv(p?.avatar, nick, "av " + cls);
}

/* ---------- Модальные окна и меню ---------- */
function modal(html, cls = "") {
  closeModal();
  const m = document.createElement("div"); m.className = "mdl"; m.id = "mdl";
  m.innerHTML = `<div class="mbox gl blur ${cls}" role="dialog">${html}</div>`;
  m.addEventListener("mousedown", e => { if (e.target === m) closeModal() });
  document.body.append(m); return m;
}
const closeModal = () => { $("#mdl")?.remove() };
function confirmBox(text, okText = "Удалить") {
  return new Promise(res => {
    const m = modal(`<h3>${esc(text)}</h3><div class="mact"><button class="pbtn off" data-x="0">Отмена</button><button class="pbtn danger" data-x="1">${esc(okText)}</button></div>`, "sm");
    m.querySelectorAll("[data-x]").forEach(b => b.onclick = () => { closeModal(); res(b.dataset.x === "1") });
  });
}
function menu(items, x, y) {
  closeMenu();
  const m = document.createElement("div"); m.className = "ctx gl blur"; m.id = "ctx";
  m.innerHTML = items.map((it, i) => it === "-" ? '<hr>' : `<button data-i="${i}" class="${it.cls || ""}">${it.ic ? ic(it.ic, 16) : ""}<span>${esc(it.t)}</span>${it.sub ? ic("down", 14) : ""}</button>`).join("");
  document.body.append(m);
  const r = m.getBoundingClientRect();
  m.style.left = Math.max(8, Math.min(x, innerWidth - r.width - 8)) + "px";
  m.style.top = Math.max(8, Math.min(y, innerHeight - r.height - 8)) + "px";
  m.onclick = e => { const b = e.target.closest("[data-i]"); if (!b) return; const it = items[+b.dataset.i]; closeMenu(); it.f?.(e) };
}
const closeMenu = () => { $("#ctx")?.remove() };
document.addEventListener("mousedown", e => { if (!e.target.closest("#ctx")) closeMenu() }, true);
document.addEventListener("keydown", e => { if (e.key === "Escape") { closeMenu(); closeModal() } });

/* Аватарка и баннер, как в Discord: выбираешь файл, двигаешь и приближаешь картинку в рамке, сохраняется то, что в рамке.
   Своё окно поверх «Редактировать профиль» (modal() закрыл бы его) */
function cropImage(w, h, q, { title, round } = {}) {
  return new Promise((res, rej) => {
    const f = document.createElement("input"); f.type = "file"; f.accept = "image/*";
    f.onchange = () => {
      const file = f.files[0]; if (!file) return res(null);
      const url = URL.createObjectURL(file), img = new Image();
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error("Не удалось открыть картинку")) };
      img.onload = () => {
        const m = document.createElement("div"); m.className = "mdl crop";
        m.innerHTML = `<div class="mbox gl blur" role="dialog"><h3>${esc(title || "Положение картинки")}</h3>
          <div class="crbox${round ? " round" : ""}" tabindex="0" style="aspect-ratio:${w}/${h};max-width:${round ? 300 : 472}px"></div>
          <p class="mut">Перетаскивай картинку мышью или стрелками. Колесо меняет масштаб.</p>
          <input type="range" class="crz" min="100" max="400" value="100" aria-label="Масштаб">
          <div class="mact"><button type="button" class="pbtn off" data-c="0">Отмена</button><button type="button" class="pbtn" data-c="1">Применить</button></div></div>`;
        document.body.append(m);
        const box = $(".crbox", m), zr = $(".crz", m); box.append(img); img.draggable = false;
        const W = box.clientWidth, H = box.clientHeight, base = Math.max(W / img.naturalWidth, H / img.naturalHeight);
        let z = 1, x = (W - img.naturalWidth * base) / 2, y = (H - img.naturalHeight * base) / 2, drag = null;
        const draw = () => {
          const iw = img.naturalWidth * base * z, ih = img.naturalHeight * base * z;
          x = Math.min(0, Math.max(W - iw, x)); y = Math.min(0, Math.max(H - ih, y));   // пустых краёв не бывает
          img.style.width = iw + "px"; img.style.height = ih + "px"; img.style.transform = `translate(${x}px,${y}px)`;
        };
        const zoom = nz => { nz = Math.max(1, Math.min(4, nz)); const k = nz / z; x = W / 2 - (W / 2 - x) * k; y = H / 2 - (H / 2 - y) * k; z = nz; zr.value = z * 100; draw(); if (typeof rngFill === "function") rngFill(zr) };
        const done = v => { removeEventListener("keydown", key, true); m.remove(); URL.revokeObjectURL(url); res(v) };
        const key = e => {
          const step = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }[e.key];
          if (e.key === "Escape") { e.stopImmediatePropagation(); e.preventDefault(); done(null) }
          else if (step && e.target === box) { e.preventDefault(); x += step[0]; y += step[1]; draw() }
        };
        addEventListener("keydown", key, true);
        box.onpointerdown = e => { e.preventDefault(); box.focus(); box.setPointerCapture(e.pointerId); drag = [e.clientX - x, e.clientY - y] };
        box.onpointermove = e => { if (drag) { x = e.clientX - drag[0]; y = e.clientY - drag[1]; draw() } };
        box.onpointerup = box.onpointercancel = () => { drag = null };
        box.addEventListener("wheel", e => { e.preventDefault(); zoom(z * (e.deltaY < 0 ? 1.08 : 1 / 1.08)) }, { passive: false });
        zr.oninput = () => zoom(+zr.value / 100);
        $('[data-c="0"]', m).onclick = () => done(null);
        $('[data-c="1"]', m).onclick = () => {
          const c = document.createElement("canvas"); c.width = w; c.height = h; const s = base * z;
          c.getContext("2d").drawImage(img, -x / s, -y / s, W / s, H / s, 0, 0, w, h); done(c.toDataURL("image/jpeg", q));
        };
        draw();
      };
      img.src = url;
    };
    f.click();
  });
}

/* Картинка из файла -> сжатый JPEG data-URL (аватар, баннер, обложка плейлиста) */
function pickImage(w, h, q = 0.82) {
  return new Promise((res, rej) => {
    const f = document.createElement("input"); f.type = "file"; f.accept = "image/*";
    f.onchange = () => {
      const file = f.files[0]; if (!file) return res(null);
      const url = URL.createObjectURL(file), img = new Image();
      img.onload = () => {
        const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d");
        const k = Math.max(w / img.width, h / img.height), dw = img.width * k, dh = img.height * k;
        x.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh); URL.revokeObjectURL(url); res(c.toDataURL("image/jpeg", q));
      };
      img.onerror = () => rej(new Error("Не удалось открыть картинку"));
      img.src = url;
    };
    f.click();
  });
}
