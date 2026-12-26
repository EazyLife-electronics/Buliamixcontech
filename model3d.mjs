// 3D product viewer with limited zoom and pan, so the product always stays in view
const LIB = "https://cdn.jsdelivr.net/npm/@google/model-viewer@4.0.0/dist/model-viewer.min.js";

export async function mountModel(stage, url) {
  stage.textContent = "Loading 3D view…";
  try { await import(LIB); } catch (_) { stage.textContent = "Could not load the 3D viewer. Check your connection."; delete stage.dataset.loaded; return; }

  const mv = document.createElement("model-viewer");
  const attrs = {
    "camera-controls": "", "disable-pan": "", "touch-action": "pan-y", "interaction-prompt": "none",
    "camera-orbit": "0deg 70deg 105%", "min-camera-orbit": "auto 0deg 105%", "max-camera-orbit": "auto 95deg 105%",
    "field-of-view": "30deg", "min-field-of-view": "18deg", "max-field-of-view": "36deg"
  };
  Object.entries(attrs).forEach(([k, v]) => mv.setAttribute(k, v));
  mv.style.cssText = "width:100%;height:100%;min-height:0";

  const bar = document.createElement("div");
  bar.style.cssText = "display:flex;flex-wrap:wrap;gap:4px;justify-content:center;padding:6px";
  let pan = [0, 0];
  const clamp = (n) => Math.max(-0.25, Math.min(0.25, n));   // share of the product size

  function move(dx, dy) {
    pan = [clamp(pan[0] + dx), clamp(pan[1] + dy)];
    const c = mv.getBoundingBoxCenter(), s = mv.getDimensions(), o = mv.getCameraOrbit();
    const size = Math.max(s.x, s.y, s.z);
    mv.cameraTarget = `${c.x - pan[0] * size * Math.cos(o.theta)}m ${c.y - pan[1] * size}m ${c.z + pan[0] * size * Math.sin(o.theta)}m`;
  }
  async function view(theta, phi) {
    const o = mv.getCameraOrbit();
    mv.cameraOrbit = `${o.theta}rad ${o.phi}rad 105%`;
    await mv.updateComplete;
    mv.cameraOrbit = `${theta}deg ${phi}deg 105%`;
  }
  const button = (label, name, action) => {
    const b = document.createElement("button");
    b.type = "button"; b.textContent = label; b.setAttribute("aria-label", name);
    b.style.cssText = "min-width:38px;padding:6px 8px;font-size:13px;line-height:1.2;border:1px solid #9996;border-radius:8px;background:#fff;color:#123;font-weight:700;width:auto;margin:0";
    b.onclick = (e) => { e.stopPropagation(); action(); };
    bar.append(b);
  };
  button("Front", "Front view", () => view(0, 70));
  button("Side", "Side view", () => view(90, 70));
  button("Back", "Back view", () => view(180, 70));
  button("Top", "Top view", () => view(0, 0));
  button("+", "Zoom in", () => mv.zoom(3));
  button("−", "Zoom out", () => mv.zoom(-3));
  button("←", "Move left", () => move(-0.08, 0));
  button("→", "Move right", () => move(0.08, 0));
  button("↑", "Move up", () => move(0, 0.08));
  button("↓", "Move down", () => move(0, -0.08));
  button("Reset", "Reset view", () => { pan = [0, 0]; mv.cameraTarget = "auto auto auto"; mv.fieldOfView = "30deg"; view(0, 70); });

  const wrap = document.createElement("div");
  wrap.style.cssText = "width:100%;height:100%;min-height:0;display:grid;grid-template-rows:minmax(0,1fr) auto;font-size:13px;line-height:1.2";
  wrap.append(mv, bar);
  mv.addEventListener("error", () => { stage.textContent = "This 3D file could not be opened."; delete stage.dataset.loaded; });
  mv.src = url;
  stage.replaceChildren(wrap);
}
