/* DAS LABS: one line under a result saying which model produced it, whether
 * the result is valid, and what it has been compared with (roadmap P1-4).
 * Reads the model_status block every solver route returns. */
(function () {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  window.renderModelStatus = function (anchor, ms, where = "afterend") {
    if (!anchor) return;
    const key = anchor.id || anchor.className;
    let el = anchor.parentElement && anchor.parentElement.querySelector(`:scope > .model-status[data-for="${key}"]`);
    if (!el) {
      el = document.createElement("p");
      el.className = "model-status";
      el.dataset.for = key;
      el.style.cssText = "margin:8px 0;font-size:12px;line-height:1.45;opacity:.85";
      anchor.insertAdjacentElement(where, el);
    }
    if (!ms) { el.hidden = true; return; }
    el.hidden = false;
    const head = `<b>Level ${ms.fidelity_level}</b> · ${esc(ms.model)}`;
    el.innerHTML = ms.valid
      ? `${head}. ${esc(ms.validation)}`
      : `<span style="color:var(--warn)"><b>Outside what the model covers:</b> ${esc(ms.invalid_reason)}</span><br>${head}. ${esc(ms.validation)}`;
  };
})();
