/* Ползунки: заливка до текущего значения, прозрачная дорожка во всех темах, подсказка с процентами, колесо мыши меняет громкость ровно на 1% за щелчок (стрелки на клавиатуре тоже по 1) */
const rngFill = e => {
  const min = +e.min || 0, max = +e.max || 100;
  e.style.setProperty("--p", ((+e.value - min) / (max - min) * 100) + "%");
  if (e.id === "vol" || e.id === "npvol") e.title = "Громкость " + e.value + "%";
};
const rngAll = () => document.querySelectorAll("input[type=range]").forEach(rngFill);
document.addEventListener("input", e => { if (e.target.type === "range") rngFill(e.target) }, true);
new MutationObserver(rngAll).observe(document.body, { childList: true, subtree: true });
document.addEventListener("wheel", e => {
  const t = e.target; if (!t || t.type !== "range" || (t.id !== "vol" && t.id !== "npvol" && t.id !== "fxk")) return;
  e.preventDefault(); if (!e.deltaY) return;   // горизонтальная прокрутка ползунок не двигает
  t.value = Math.max(0, Math.min(100, +t.value + (e.deltaY < 0 ? 1 : -1)));
  t.dispatchEvent(new Event("input", { bubbles: true })); rngFill(t);
}, { passive: false });
rngAll();
