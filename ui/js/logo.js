// Логотип слева: подгоняем размер шрифта под нужную ширину, не растягивая сами буквы.
// Раньше ширину задавал атрибут textLength, который сплющивал и растягивал глифы (картинка выглядела как 4:3).
(function () {
  const svg = document.querySelector(".logo svg.lgs"); if (!svg) return;
  const A = svg.querySelector(".lg-a"), B = svg.querySelector(".lg-b"); if (!A || !B) return;
  const fit = (el, target, min, max) => {
    el.style.fontSize = "100px";
    let w = 0; try { w = el.getComputedTextLength() } catch { }
    if (!w) return false;   // блок скрыт (узкое окно) или шрифт ещё не готов
    el.style.fontSize = Math.max(min, Math.min(max, 100 * target / w)).toFixed(2) + "px";
    return true;
  };
  let raf = 0;
  const run = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { fit(A, 172, 18, 52); fit(B, 100, 11, 36) }) };
  run();
  if (document.fonts) { document.fonts.ready.then(run); document.fonts.addEventListener?.("loadingdone", run) }
  new MutationObserver(run).observe(document.body, { attributes: true, attributeFilter: ["data-theme"] });   // смена темы меняет шрифт
  window.addEventListener("resize", run);
})();
