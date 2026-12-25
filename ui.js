// Shared in-page dialogs. They replace alert(), confirm() and prompt(), which are blocked or ignored
// in many phone browsers and in the Android app's WebView.
// Colours come from the page's own CSS variables (--card, --ink, --line, --g ...), with fallbacks.

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function injectStyle() {
  if (document.getElementById("uiDlgStyle")) return;
  const st = document.createElement("style");
  st.id = "uiDlgStyle";
  st.textContent = `
.uiDlg{border:1px solid var(--line,#dfe5dc);border-radius:14px;background:var(--card,#fff);color:var(--ink,#16221a);padding:18px;width:min(420px,calc(100% - 24px));font:16px/1.5 system-ui,sans-serif}
.uiDlg.wide{width:min(760px,calc(100% - 24px))}
.uiDlg::backdrop{background:rgba(0,0,0,.5)}
.uiDlg h2{margin:0 0 8px;font-size:18px}
.uiDlg p{margin:0 0 12px;white-space:pre-line}
.uiDlg label{display:block;font-size:14px;color:var(--mut,#5b6a5f);margin-bottom:2px}
.uiDlg input,.uiDlg textarea,.uiDlg select{width:100%;padding:10px;border:1px solid var(--line,#dfe5dc);border-radius:8px;background:var(--card,#fff);color:inherit;font:inherit;margin-bottom:10px;box-sizing:border-box}
.uiDlg .row{display:flex;flex-direction:row-reverse;gap:8px;flex-wrap:wrap;margin-top:6px}
.uiDlg button{font:inherit;font-weight:600;min-height:44px;padding:9px 16px;border-radius:8px;border:1px solid var(--g,#1b6b21);background:var(--g,#1b6b21);color:var(--on,#fff);cursor:pointer}
.uiDlg button.sec{background:none;color:var(--g,#1b6b21)}
.uiDlg button.danger{background:#b91c1c;border-color:#b91c1c;color:#fff}
.uiDlg :focus-visible{outline:3px solid #f9a61a;outline-offset:2px}`;
  document.head.appendChild(st);
}

/**
 * formDialog({ title, text, fields:[{name,label,type,required,placeholder,value,min,step,inputmode}], ok, cancel, danger, hideCancel })
 * Resolves to an object of the field values when confirmed, or null when cancelled / dismissed.
 */
export function formDialog({ title = "", text = "", fields = [], ok = "OK", cancel = "Cancel", danger = false, hideCancel = false } = {}) {
  injectStyle();
  return new Promise(resolve => {
    const d = document.createElement("dialog");
    d.className = "uiDlg";
    d.setAttribute("aria-label", title || "Message");
    const fieldHtml = fields.map((f, i) => {
      const id = "uif" + i + "_" + Math.random().toString(36).slice(2, 7);
      const attrs = `id="${id}" data-f="${esc(f.name)}"${f.required ? " required" : ""}${f.placeholder ? ` placeholder="${esc(f.placeholder)}"` : ""}${f.min != null ? ` min="${esc(f.min)}"` : ""}${f.step != null ? ` step="${esc(f.step)}"` : ""}${f.inputmode ? ` inputmode="${esc(f.inputmode)}"` : ""}${f.maxlength ? ` maxlength="${esc(f.maxlength)}"` : ""}`;
      const control = f.type === "textarea"
        ? `<textarea ${attrs} rows="3">${esc(f.value || "")}</textarea>`
        : `<input ${attrs} type="${esc(f.type || "text")}" value="${esc(f.value || "")}">`;
      return `<label for="${id}">${esc(f.label || f.name)}</label>${control}`;
    }).join("");
    // The OK button comes first in the DOM so Enter submits it; CSS (row-reverse) shows it on the right.
    d.innerHTML = `<form method="dialog">${title ? `<h2>${esc(title)}</h2>` : ""}${text ? `<p>${esc(text)}</p>` : ""}${fieldHtml}
<div class="row"><button type="submit" value="ok" class="${danger ? "danger" : ""}">${esc(ok)}</button>${hideCancel ? "" : `<button type="submit" value="cancel" class="sec" formnovalidate>${esc(cancel)}</button>`}</div></form>`;
    d.addEventListener("close", () => {
      const accepted = d.returnValue === "ok";
      const out = {};
      if (accepted) d.querySelectorAll("[data-f]").forEach(el => { out[el.dataset.f] = el.value.trim(); });
      d.remove();
      resolve(accepted ? out : null);
    });
    document.body.appendChild(d);
    d.showModal();
    const first = d.querySelector("[data-f]") || (danger && d.querySelector("button.sec")) || d.querySelector("button");
    if (first) first.focus();
  });
}

export const confirmDialog = opts => formDialog(opts).then(r => !!r);

export const alertDialog = (text, title = "") => formDialog({ title, text: String(text ?? ""), ok: "OK", hideCancel: true }).then(() => undefined);

/** Shows an HTML document (for example an order slip) with Print and Close buttons. */
export function previewDialog({ title = "Preview", html = "", printLabel = "Print" } = {}) {
  injectStyle();
  const d = document.createElement("dialog");
  d.className = "uiDlg wide";
  d.setAttribute("aria-label", title);
  d.innerHTML = `<h2>${esc(title)}</h2><iframe title="${esc(title)}" style="width:100%;height:60vh;border:1px solid var(--line,#dfe5dc);border-radius:8px;background:#fff;margin-bottom:10px"></iframe>
<div class="row"><button type="button" data-p>${esc(printLabel)}</button><button type="button" class="sec" data-c>Close</button></div>`;
  const frame = d.querySelector("iframe");
  frame.srcdoc = html;
  d.querySelector("[data-p]").onclick = () => { try { frame.contentWindow.focus(); frame.contentWindow.print(); } catch (_) {} };
  d.querySelector("[data-c]").onclick = () => d.close();
  d.addEventListener("close", () => d.remove());
  document.body.appendChild(d);
  d.showModal();
}
