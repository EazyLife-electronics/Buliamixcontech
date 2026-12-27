/* Buliamix Contech theme engine
 *
 * One module shared by the shop, the admin page and the staff page.
 * No server, no paid service: it runs in the browser.
 *
 *  1. Appearance      Auto / Light / Dark switch, remembered on the device.
 *  2. Festive themes  A built-in calendar (Christian, Muslim, national, global, sports) picks a theme by date.
 *                     Each theme re-colours the site in BOTH light and dark mode, hangs decorations under the header,
 *                     shows a greeting ribbon and (optionally) runs gentle animations.
 *  3. Admin control   The admin chooses Automatic / Manual / Off, turns events on or off, edits greetings and dates.
 *                     Settings live in Firestore (siteSettings/theme) and are read once per visit.
 *
 *  Safety for cheap phones: effects use one small canvas, 30 frames a second at most, pause in background tabs,
 *  slow themselves down (and finally stop) if the phone struggles, and are off for people who ask the
 *  device to reduce motion or to save data. Shoppers can also switch them off.
 */

const NS = "buliamix", WAT = "Africa/Lagos";
const KEY = { mode: NS + "-mode", fest: NS + "-fest-on", fx: NS + "-fx-on", cache: NS + "-theme-settings", css: NS + "-fest-css", banner: NS + "-fest-x" };
const HAS_DOM = typeof document !== "undefined";
const ls = {
  get(k) { try { return localStorage.getItem(k); } catch (_) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (_) {} },
  del(k) { try { localStorage.removeItem(k); } catch (_) {} }
};

/* ------------------------------------------------------------------ colour maths */

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const hex2rgb = h => { h = h.replace("#", ""); if (h.length === 3) h = [...h].map(c => c + c).join(""); const n = parseInt(h, 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const rgb2hex = c => "#" + c.map(v => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, "0")).join("");
export const mix = (a, b, t) => { const A = hex2rgb(a), B = hex2rgb(b); return rgb2hex(A.map((v, i) => v + (B[i] - v) * t)); };
export const lum = h => { const [r, g, b] = hex2rgb(h).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
function rgb2hsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; let h = 0, s = 0; const l = (mx + mn) / 2;
  if (d) { s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h /= 6; }
  return [h, s, l];
}
function hsl2hex([h, s, l]) {
  const f = (p, q, t) => { if (t < 0) t += 1; if (t > 1) t -= 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  let r, g, b;
  if (!s) r = g = b = l; else { const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q; r = f(p, q, h + 1 / 3); g = f(p, q, h); b = f(p, q, h - 1 / 3); }
  return rgb2hex([r * 255, g * 255, b * 255]);
}
// Keep the colour's hue and strength, move its lightness until it has the wanted relative luminance.
export function fitLum(hex, target) {
  const [h, s] = rgb2hsl(hex2rgb(hex)); let lo = 0, hi = 1;
  for (let i = 0; i < 22; i++) { const l = (lo + hi) / 2; if (lum(hsl2hex([h, s, l])) > target) hi = l; else lo = l; }
  return hsl2hex([h, s, (lo + hi) / 2]);
}
const isHex = v => typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v);

// Turn four brand colours into a full palette that stays readable. Targets (checked by the tests):
//   white text on the main colour and on the accent >= 4.5:1, body text >= 7:1, hero text >= 7:1.
export function derive(c, mode) {
  const P = c.primary, A = c.accent || c.primary, G = c.gold || "#f9a61a", D = c.deep || c.primary;
  if (mode === "light") {
    const g = fitLum(P, 0.12), g2 = fitLum(D, 0.02), o = fitLum(A, 0.17), y = lum(G) > 0.25 ? fitLum(G, 0.25) : G;
    return {
      g, g2, o, y, on: "#ffffff", card: "#ffffff",
      bg: mix("#F4FBF9", P, 0.04), ink: mix("#07100E", D, 0.2), mut: mix("#526A65", P, 0.08),
      line: mix("#D9EAE5", P, 0.16), tint: mix("#ffffff", P, 0.11),
      pat: mix(g2, "#ffffff", 0.2), sub: mix("#ffffff", g, 0.12)
    };
  }
  const bg = mix("#0a0a0a", D, 0.16), card = mix("#0a0a0a", D, 0.26), g = fitLum(mix(P, "#ffffff", 0.25), 0.38);
  const g2 = fitLum(D, 0.02), o = fitLum(A, 0.17), y = lum(G) < 0.45 ? fitLum(G, 0.45) : G;
  return {
    g, g2, o, y, on: bg, card, bg,
    ink: mix("#F2FFFB", P, 0.06), mut: mix("#a9b6ac", P, 0.08),
    line: mix("#0a0a0a", D, 0.45), tint: mix(card, P, 0.22),
    pat: mix(g2, "#ffffff", 0.14), sub: mix("#ffffff", P, 0.12)
  };
}
const cssVars = p => `--g:${p.g};--g2:${p.g2};--o:${p.o};--y:${p.y};--bg:${p.bg};--card:${p.card};--ink:${p.ink};--mut:${p.mut};--line:${p.line};--tint:${p.tint};--on:${p.on};--pat:${p.pat};--hero-sub:${p.sub}`;

/* ------------------------------------------------------------------ calendar maths (all dates are Nigeria time) */

const DAY = 864e5;
export const toDn = (y, m, d) => Math.floor(Date.UTC(y, m - 1, d) / DAY);
export const fromDn = dn => { const t = new Date(dn * DAY); return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() }; };
const isoToDn = s => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || "")); return m ? toDn(+m[1], +m[2], +m[3]) : NaN; };
const dnToIso = dn => { const { y, m, d } = fromDn(dn); return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`; };
const WAT_FMT = typeof Intl !== "undefined" ? new Intl.DateTimeFormat("en-CA", { timeZone: WAT, year: "numeric", month: "2-digit", day: "2-digit" }) : null;
export function todayDn(now = new Date()) {
  const p = Object.fromEntries(WAT_FMT.formatToParts(now).map(x => [x.type, x.value]));
  return toDn(+p.year, +p.month, +p.day);
}
export function easterDn(y) {                      // Gregorian Easter Sunday
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return toDn(y, month, day);
}
const nthWeekday = (y, month, wd, n) => { const first = toDn(y, month, 1), shift = (wd - ((first + 4) % 7) + 7) % 7; return first + shift + (n - 1) * 7; };   // wd: 0=Sun
const ANCHORS = {
  easter: easterDn,
  blackfriday: y => nthWeekday(y, 11, 4, 4) + 1,   // Friday after the 4th Thursday of November
  mothers: y => nthWeekday(y, 5, 0, 2),            // 2nd Sunday of May
  fathers: y => nthWeekday(y, 6, 0, 3)             // 3rd Sunday of June
};

let HIJRI_FMT = null; const hijriMemo = new Map();
export function hijriSupported() {
  try { HIJRI_FMT = HIJRI_FMT || new Intl.DateTimeFormat("en-u-ca-islamic-umalqura-nu-latn", { timeZone: "UTC", day: "numeric", month: "numeric", year: "numeric" }); return HIJRI_FMT.resolvedOptions().calendar === "islamic-umalqura"; }
  catch (_) { return false; }
}
export function hijriOf(dn) {                      // calculated (Umm al-Qura) date; moon sighting can differ by a day
  if (hijriMemo.has(dn)) return hijriMemo.get(dn);
  let out = null;
  if (hijriSupported()) {
    const p = Object.fromEntries(HIJRI_FMT.formatToParts(new Date(dn * DAY + 12 * 36e5)).map(x => [x.type, x.value]));
    out = { y: +p.year, m: +p.month, d: +p.day };
  }
  hijriMemo.set(dn, out); return out;
}
export const HIJRI_MONTHS = ["Muharram", "Safar", "Rabiʻ al-awwal", "Rabiʻ al-thani", "Jumada al-awwal", "Jumada al-thani", "Rajab", "Shaʻban", "Ramadan", "Shawwal", "Dhu al-Qiʻdah", "Dhu al-Hijjah"];

/* ------------------------------------------------------------------ the calendar of themes */

const NG = ["#008751", "#ffffff", "#008751"];
const MULTI = ["#e63946", "#f2c94c", "#2a9d4a", "#3b82f6", "#9b5de5"];
// group: christian | muslim | national | global | sports | custom.  when: how it finds its dates (none = only when the admin sets dates or picks it).
export const EVENTS = [
  { id: "christmas", name: "Christmas", group: "christian", priority: 60, when: { type: "range", from: "12-01", to: "12-26" },
    colors: { primary: "#b3202a", accent: "#1f7a3a", gold: "#f2c94c", deep: "#6f0f17" }, trim: "lights", fx: "snow", emblem: "tree", confetti: ["#ffffff", "#f2c94c", "#e63946"],
    lights: ["#e63946", "#f2c94c", "#2a9d4a", "#3b82f6"],
    greeting: "Merry Christmas from BULIAMIX CONTECH! 🎄", sub: "Celebrate with Buliamix Contech. Shop laptops, accessories and repair services." },
  { id: "newyear", name: "New Year", group: "christian", priority: 70, when: { type: "range", from: "12-27", to: "01-03" },
    colors: { primary: "#243b8a", accent: "#a16207", gold: "#ffd166", deep: "#0b1230" }, trim: "bunting", flags: ["#ffd166", "#ffffff", "#7c9cff", "#ffd166"], fx: "fireworks", emblem: "burst", confetti: ["#ffd166", "#ffffff", "#7c9cff"],
    greeting: "Happy New Year! 🎆", sub: "Thank you for trading with us. Here's to a bigger, better year." },
  { id: "easter", name: "Easter", group: "christian", priority: 70, when: { type: "anchor", anchor: "easter", from: -2, to: 1 },
    colors: { primary: "#6b3fa0", accent: "#b45309", gold: "#f4d35e", deep: "#3b1f66" }, trim: "bunting", flags: ["#cdb4f6", "#ffffff", "#f4d35e", "#a7e3c1"], fx: "petals", emblem: "cross", confetti: ["#cdb4f6", "#f4d35e", "#ffffff"],
    greeting: "Blessed Easter from BULIAMIX CONTECH ✝️", sub: "Wishing you and your family a joyful celebration." },
  { id: "ramadan", name: "Ramadan", group: "muslim", priority: 60, when: { type: "hijri", month: 9, from: 1, to: 30 },
    colors: { primary: "#2a2f7a", accent: "#0f766e", gold: "#f5c242", deep: "#101544" }, trim: "lanterns", fx: "stars", emblem: "crescent",
    greeting: "Ramadan Kareem! 🌙", sub: "Wishing you a blessed month. Explore useful technology and repair support this season." },
  { id: "eid-fitr", name: "Eid-el-Fitr", group: "muslim", priority: 85, when: { type: "hijri", month: 10, from: 1, to: 3 },
    colors: { primary: "#0f6b4a", accent: "#b7791f", gold: "#f5c242", deep: "#06382a" }, trim: "lanterns", fx: "stars", emblem: "crescent", confetti: ["#f5c242", "#ffffff", "#2fbf8f"],
    greeting: "Eid Mubarak! Barka da Sallah 🌙", sub: "Ẹ kú ọdún. Wishing you and your family joy and peace." },
  { id: "eid-adha", name: "Eid-el-Kabir", group: "muslim", priority: 85, when: { type: "hijri", month: 12, from: 8, to: 13 },
    colors: { primary: "#0b6b5d", accent: "#c2410c", gold: "#f2c14e", deep: "#053b34" }, trim: "lanterns", fx: "stars", emblem: "crescent",
    greeting: "Eid-el-Kabir Mubarak! Barka da Sallah 🌙", sub: "Wishing you and your family a blessed celebration." },
  { id: "islamic-new-year", name: "Islamic New Year", group: "muslim", priority: 55, when: { type: "hijri", month: 1, from: 1, to: 2 },
    colors: { primary: "#1f5f7a", accent: "#b45309", gold: "#e8c15a", deep: "#0d3144" }, trim: "lanterns", fx: "stars", emblem: "crescent",
    greeting: "Happy Islamic New Year 🌙", sub: "Wishing you a peaceful and blessed year ahead." },
  { id: "mawlid", name: "Maulud (Mawlid)", group: "muslim", priority: 55, when: { type: "hijri", month: 3, from: 11, to: 12 },
    colors: { primary: "#2f7d4a", accent: "#a16207", gold: "#e5c158", deep: "#134226" }, trim: "lanterns", fx: "stars", emblem: "crescent",
    greeting: "Maulud Nabiyy Mubarak 🌙", sub: "Wishing you peace and blessings." },
  { id: "independence", name: "Independence Day", group: "national", priority: 75, when: { type: "range", from: "09-28", to: "10-02" },
    colors: { primary: "#008751", accent: "#1a7f3c", gold: "#9be3b8", deep: "#03361f" }, trim: "bunting", flags: NG, fx: "confetti", emblem: "flag", confetti: ["#008751", "#ffffff", "#2fbf71"],
    greeting: "Happy Independence Day, Nigeria! 🇳🇬", sub: "Proudly serving our customers with technology products and repair support." },
  { id: "democracy", name: "Democracy Day", group: "national", priority: 70, when: { type: "range", from: "06-11", to: "06-12" },
    colors: { primary: "#008751", accent: "#1a7f3c", gold: "#9be3b8", deep: "#03361f" }, trim: "bunting", flags: NG, fx: "confetti", emblem: "flag", confetti: ["#008751", "#ffffff", "#2fbf71"],
    greeting: "Happy Democracy Day, Nigeria! 🇳🇬", sub: "Thank you for being part of our community." },
  { id: "workers", name: "Workers' Day", group: "national", priority: 55, when: { type: "range", from: "04-30", to: "05-01" },
    colors: { primary: "#b42318", accent: "#1d4ed8", gold: "#fbbf24", deep: "#5a0f0a" }, trim: "bunting", flags: ["#b42318", "#ffffff", "#1d4ed8", "#fbbf24"], fx: "confetti", emblem: "star", confetti: ["#b42318", "#fbbf24", "#ffffff"],
    greeting: "Happy Workers' Day! 💪", sub: "Thank you to everyone who works hard to keep our communities moving." },
  { id: "children", name: "Children's Day", group: "national", priority: 50, when: { type: "range", from: "05-27", to: "05-27" },
    colors: { primary: "#7c3aed", accent: "#db2777", gold: "#facc15", deep: "#3b0f6b" }, trim: "bunting", flags: MULTI, fx: "confetti", emblem: "star", confetti: MULTI,
    greeting: "Happy Children's Day! 🎈", sub: "Celebrating young minds and bright futures." },
  { id: "valentine", name: "Valentine's Day", group: "global", priority: 50, when: { type: "range", from: "02-10", to: "02-14" },
    colors: { primary: "#be123c", accent: "#9d174d", gold: "#fda4af", deep: "#5f0a24" }, trim: "hearts", fx: "hearts", emblem: "heart", hearts: ["#e11d48", "#fb7185", "#ffffff", "#be123c"],
    greeting: "Happy Valentine's Day ❤️", sub: "Share something thoughtful with someone special." },
  { id: "womens-day", name: "International Women's Day", group: "global", priority: 45, when: { type: "range", from: "03-07", to: "03-08" },
    colors: { primary: "#7e22ce", accent: "#be185d", gold: "#e9d5ff", deep: "#3b0764" }, trim: "bunting", flags: ["#7e22ce", "#ffffff", "#be185d", "#e9d5ff"], fx: "petals", emblem: "star", confetti: ["#c084fc", "#f472b6", "#ffffff"],
    greeting: "Happy International Women's Day 💜", sub: "Celebrating women shaping our communities and industries." },
  { id: "mothers-day", name: "Mother's Day", group: "global", priority: 50, when: { type: "anchor", anchor: "mothers", from: -3, to: 0 },
    colors: { primary: "#be185d", accent: "#c2410c", gold: "#fbcfe8", deep: "#5f0f3a" }, trim: "hearts", fx: "petals", emblem: "heart", hearts: ["#ec4899", "#f9a8d4", "#ffffff", "#be185d"], confetti: ["#f9a8d4", "#ffffff", "#ec4899"],
    greeting: "Happy Mother's Day 💐", sub: "Check the date for your family and adjust it in the admin if needed." },
  { id: "fathers-day", name: "Father's Day", group: "global", priority: 45, when: { type: "anchor", anchor: "fathers", from: -3, to: 0 },
    colors: { primary: "#1e40af", accent: "#0f766e", gold: "#fbbf24", deep: "#0b1f5e" }, trim: "bunting", flags: ["#1e40af", "#ffffff", "#fbbf24", "#0f766e"], fx: "confetti", emblem: "star", confetti: ["#3b82f6", "#fbbf24", "#ffffff"],
    greeting: "Happy Father's Day! 👔", sub: "Thank you to all the dads." },
  { id: "blackfriday", name: "Black Friday", group: "global", priority: 65, when: { type: "anchor", anchor: "blackfriday", from: -7, to: 3 },
    colors: { primary: "#111827", accent: "#dc2626", gold: "#fbbf24", deep: "#000000" }, trim: "bunting", flags: ["#111827", "#fbbf24", "#dc2626", "#ffffff"], fx: "stars", emblem: "tag", confetti: ["#fbbf24", "#ffffff"],
    greeting: "Black Friday at BULIAMIX CONTECH 🏷️", sub: "Explore technology deals and service offers from Buliamix Contech." },
  { id: "halloween", name: "Halloween", group: "global", priority: 40, defaultOn: false, when: { type: "range", from: "10-30", to: "10-31" },
    colors: { primary: "#5b21b6", accent: "#c2410c", gold: "#fb923c", deep: "#1e0b3a" }, trim: "bunting", flags: ["#fb923c", "#5b21b6", "#111827"], fx: "stars", emblem: "star",
    greeting: "Happy Halloween 🎃", sub: "" },
  { id: "football-ng", name: "Super Eagles / Nigeria football", group: "sports", priority: 80, when: null,
    colors: { primary: "#008751", accent: "#15803d", gold: "#a7f3d0", deep: "#03361f" }, trim: "bunting", flags: NG, fx: "balls", emblem: "ball", confetti: ["#008751", "#ffffff"],
    greeting: "Up Super Eagles! 🦅⚽", sub: "Get ready for the game with useful tech and accessories." },
  { id: "football-world", name: "Football fever (any tournament)", group: "sports", priority: 80, when: null,
    colors: { primary: "#15803d", accent: "#b45309", gold: "#fde047", deep: "#052e16" }, trim: "bunting", flags: ["#15803d", "#ffffff", "#fde047", "#15803d"], fx: "balls", emblem: "ball", confetti: ["#fde047", "#ffffff", "#22c55e"],
    greeting: "Football fever! ⚽", sub: "Explore tech essentials for match day." },
  { id: "matchday", name: "Match day (your colours)", group: "sports", priority: 82, when: null, custom: "matchday",
    colors: { primary: "#dc2626", accent: "#1d4ed8", gold: "#ffffff", deep: "#450a0a" }, trim: "bunting", flags: null, fx: "balls", emblem: "ball",
    greeting: "Match day! ⚽", sub: "Useful tech and accessories for the game." },
  { id: "flash-sale", name: "Flash sale", group: "custom", priority: 78, when: null,
    colors: { primary: "#b91c1c", accent: "#b45309", gold: "#fde047", deep: "#450a0a" }, trim: "bunting", flags: ["#b91c1c", "#fde047", "#ffffff", "#b91c1c"], fx: "confetti", emblem: "tag", confetti: ["#fde047", "#ffffff", "#ef4444"],
    greeting: "Flash sale! 🔥", sub: "Limited time. Order now." },
  { id: "custom-a", name: "Custom celebration A", group: "custom", priority: 78, when: null, custom: "free",
    colors: { primary: "#0f766e", accent: "#b45309", gold: "#fcd34d", deep: "#042f2e" }, trim: "bunting", flags: null, fx: "confetti", emblem: "star",
    greeting: "Celebrating with you! 🎉", sub: "" },
  { id: "custom-b", name: "Custom celebration B", group: "custom", priority: 78, when: null, custom: "free",
    colors: { primary: "#7c3aed", accent: "#be185d", gold: "#fde68a", deep: "#2e1065" }, trim: "bunting", flags: null, fx: "stars", emblem: "star",
    greeting: "Celebrating with you! 🎉", sub: "" }
];
export const GROUPS = { christian: "Christian", muslim: "Muslim", national: "Nigerian national days", global: "Global and shopping", sports: "Football and sports", custom: "Your own" };
export const FX_KINDS = { none: "None", snow: "Snow", confetti: "Confetti", stars: "Twinkling stars", hearts: "Hearts", balls: "Footballs", petals: "Petals", fireworks: "Fireworks" };
export const TRIMS = { none: "None", bunting: "Bunting flags", lights: "String lights", lanterns: "Lanterns and stars", hearts: "Heart garland" };
export const EMBLEMS = { none: "None", tree: "Tree", burst: "Fireworks", cross: "Cross", crescent: "Crescent and star", flag: "Flag", star: "Star", heart: "Heart", ball: "Football", tag: "Sale tag" };
const byId = Object.fromEntries(EVENTS.map(e => [e.id, e]));
export const eventById = id => byId[id] || null;

/* ------------------------------------------------------------------ settings */

const INTENSITY = ["low", "normal", "high"];
const str = (v, n) => String(v == null ? "" : v).replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n);
export function normalize(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const out = {
    v: 1, mode: ["auto", "manual", "off"].includes(r.mode) ? r.mode : "auto",
    manualId: byId[r.manualId] ? r.manualId : "", manualUntil: Number.isNaN(isoToDn(r.manualUntil)) ? "" : str(r.manualUntil, 10),
    enabled: {}, ranges: {}, greetings: {}, subs: {}, custom: {},
    hijriOffset: Math.round(clamp(Number(r.hijriOffset) || 0, -2, 2)),
    effects: r.effects !== false, decor: r.decor !== false, banner: r.banner !== false,
    intensity: INTENSITY.includes(r.intensity) ? r.intensity : "normal"
  };
  for (const id in byId) {
    if (r.enabled && typeof r.enabled[id] === "boolean") out.enabled[id] = r.enabled[id];
    const g = r.ranges && r.ranges[id];
    if (g && !Number.isNaN(isoToDn(g.from)) && !Number.isNaN(isoToDn(g.to)) && isoToDn(g.from) <= isoToDn(g.to)) out.ranges[id] = { from: g.from, to: g.to };
    if (r.greetings && r.greetings[id]) out.greetings[id] = str(r.greetings[id], 120);
    if (r.subs && r.subs[id]) out.subs[id] = str(r.subs[id], 200);
    const c = r.custom && r.custom[id];
    if (c && typeof c === "object") {
      const k = {};
      if (isHex(c.primary)) k.primary = c.primary; if (isHex(c.accent)) k.accent = c.accent;
      if (c.fx in FX_KINDS) k.fx = c.fx; if (c.trim in TRIMS) k.trim = c.trim; if (c.emblem in EMBLEMS) k.emblem = c.emblem;
      if (c.label) k.label = str(c.label, 60);
      if (Object.keys(k).length) out.custom[id] = k;
    }
  }
  return out;
}

// The theme as it will really look: the calendar's defaults plus whatever the admin changed.
export function effectiveEvent(id, settings) {
  const base = byId[id]; if (!base) return null;
  const s = settings || normalize(null), c = s.custom[id] || {};
  const colors = { ...base.colors };
  if (c.primary) { colors.primary = c.primary; colors.deep = mix("#000000", c.primary, 0.32); }
  if (c.accent) colors.accent = c.accent;
  if (id === "matchday" && c.primary && c.accent) colors.gold = mix(c.accent, "#ffffff", 0.55);
  const flags = base.flags || [colors.primary, "#ffffff", colors.accent, "#ffffff"];
  const label = c.label || "";
  const greeting = s.greetings[id] || (id === "matchday" && label ? `${label} ⚽` : base.greeting);
  return { ...base, colors, flags, hearts: base.hearts || [colors.primary, colors.accent, "#ffffff"], confetti: base.confetti || [colors.primary, colors.accent, colors.gold, "#ffffff"],
    trim: c.trim || base.trim, fx: c.fx || base.fx, emblem: c.emblem || base.emblem, greeting, sub: id in s.subs ? s.subs[id] : (s.subs[id] === "" ? "" : base.sub), label };
}

/* ------------------------------------------------------------------ deciding which theme is on */

function matchesDay(e, s, dn) {
  const r = s.ranges[e.id];
  if (r) return dn >= isoToDn(r.from) && dn <= isoToDn(r.to);
  const w = e.when; if (!w) return false;
  const { y, m, d } = fromDn(dn);
  if (w.type === "range") {
    const a = +w.from.slice(0, 2) * 100 + +w.from.slice(3), b = +w.to.slice(0, 2) * 100 + +w.to.slice(3), cur = m * 100 + d;
    return a <= b ? cur >= a && cur <= b : cur >= a || cur <= b;
  }
  if (w.type === "anchor") { for (const yy of [y - 1, y, y + 1]) { const base = ANCHORS[w.anchor](yy); if (dn >= base + w.from && dn <= base + w.to) return true; } return false; }
  if (w.type === "hijri") { const h = hijriOf(dn + s.hijriOffset); return !!h && h.m === w.month && h.d >= w.from && h.d <= w.to; }
  return false;
}
const isEnabled = (e, s) => (e.id in s.enabled ? s.enabled[e.id] : e.defaultOn !== false);

export function resolveTheme(settings, now = new Date()) {
  const s = normalize(settings), dn = todayDn(now);
  if (s.mode === "off") return { id: null, why: "off" };
  if (s.mode === "manual" && s.manualId) {
    const until = isoToDn(s.manualUntil);
    if (Number.isNaN(until) || dn <= until) return { id: s.manualId, why: "manual" };
  }
  const live = EVENTS.filter(e => isEnabled(e, s) && matchesDay(e, s, dn)).sort((a, b) => b.priority - a.priority);
  return live.length ? { id: live[0].id, why: "calendar", also: live.slice(1).map(e => e.id) } : { id: null, why: "none" };
}

// For the admin screen: is it on now, and when are its next dates?
export function describeEvent(e, settings, now = new Date()) {
  const s = normalize(settings), today = todayDn(now), on = isEnabled(e, s);
  let run = null;
  if (s.ranges[e.id]) { const a = isoToDn(s.ranges[e.id].from), b = isoToDn(s.ranges[e.id].to); if (b >= today) run = { a, b }; }
  else if (e.when) {
    if (e.when.type === "hijri" && !hijriSupported()) return { on, run: null, note: "This phone's browser cannot work out Islamic dates. Set dates yourself." };
    let a = null;
    for (let dn = today - 20; dn <= today + 420; dn++) {
      const hit = matchesDay(e, s, dn);
      if (hit && a === null) a = dn;
      if (!hit && a !== null) { if (dn - 1 >= today) { run = { a, b: dn - 1 }; break; } a = null; }
    }
  }
  return { on, run, live: !!run && run.a <= today && run.b >= today, inDays: run ? Math.max(0, run.a - today) : null };
}
const FMT = typeof Intl !== "undefined" ? new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "numeric", month: "short" }) : null;
export const fmtDn = dn => FMT.format(new Date(dn * DAY));
export const fmtRun = r => (r.a === r.b ? fmtDn(r.a) : fmtDn(r.a) + " – " + fmtDn(r.b)) + " " + fromDn(r.b).y;
export function hijriToday(now = new Date(), offset = 0) {
  const h = hijriOf(todayDn(now) + offset); return h ? `${h.d} ${HIJRI_MONTHS[h.m - 1]} ${h.y} AH` : "";
}
export const isoOf = dnToIso;

/* ------------------------------------------------------------------ decorations (drawn as tiny SVG tiles) */

const svgUrl = (w, h, body) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}' viewBox='0 0 ${w} ${h}'>${body}</svg>`)}")`;
const ROPE = "stroke='rgba(0,0,0,.5)' fill='none' stroke-width='1.4'";
function buntingTile(colors) {
  let b = "";
  colors.forEach((c, i) => {
    const x = i * 42;
    b += `<path d='M${x} 3Q${x + 21} 11 ${x + 42} 3' ${ROPE}/><path d='M${x + 6} 6.5H${x + 36}L${x + 21} 31Z' fill='${c}' stroke='rgba(0,0,0,.3)' stroke-width='.8'/>`;
  });
  return { w: colors.length * 42, h: 34, body: b };
}
function lightsTile(colors, bright) {
  const cs = [0, 1, 2, 3].map(i => colors[i % colors.length]); let b = "";
  cs.forEach((c, i) => {
    const x = i * 44, cx = x + 22, on = bright.includes(i);
    b += `<path d='M${x} 4Q${cx} 13 ${x + 44} 4' ${ROPE}/><rect x='${cx - 2.5}' y='8.5' width='5' height='4' rx='1' fill='#26302a'/>`;
    b += `<ellipse cx='${cx}' cy='19.5' rx='4.4' ry='6.4' fill='${c}' opacity='${on ? 1 : 0.38}'/>`;
    if (on) b += `<ellipse cx='${cx}' cy='19.5' rx='8' ry='10' fill='${c}' opacity='.22'/><ellipse cx='${cx - 1.4}' cy='17.5' rx='1.2' ry='2' fill='#fff' opacity='.7'/>`;
  });
  return { w: 176, h: 36, body: b };
}
function lanternsTile(gold, soft) {
  const b = `<path d='M25 0V13' stroke='${gold}' stroke-width='1.2'/><g transform='translate(14.5 12.5) scale(.9)'><path d='M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z' fill='${gold}'/></g>` +
    `<path d='M75 0V19' stroke='${gold}' stroke-width='1.2'/><rect x='70.5' y='19' width='9' height='3.5' rx='1' fill='${gold}'/><path d='M71.5 22.5H78.5L81 38H69Z' fill='${soft}' stroke='${gold}' stroke-width='1.2'/><path d='M73 25V36M77 25V36' stroke='${gold}' stroke-width='.9' opacity='.7'/><rect x='69.5' y='38' width='11' height='3' rx='1' fill='${gold}'/>` +
    `<path d='M125 0V9' stroke='${gold}' stroke-width='1.2'/><path d='M125 9L127.6 15.4L134.6 15.9L129.2 20.4L130.9 27.2L125 23.5L119.1 27.2L120.8 20.4L115.4 15.9L122.4 15.4Z' fill='${gold}'/>`;
  return { w: 150, h: 46, body: b };
}
function heartsTile(colors) {
  const H = "M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z";
  let b = "";
  colors.forEach((c, i) => { const x = i * 40; b += `<path d='M${x} 3Q${x + 20} 10 ${x + 40} 3' ${ROPE}/><g transform='translate(${x + 11} 6) scale(.74)'><path d='${H}' fill='${c}' stroke='rgba(0,0,0,.25)' stroke-width='1'/></g>`; });
  return { w: colors.length * 40, h: 28, body: b };
}
function trimLayers(e, goldBright) {
  if (e.trim === "bunting") { const t = buntingTile(e.flags); return { a: svgUrl(t.w, t.h, t.body), h: t.h, w: t.w }; }
  if (e.trim === "hearts") { const t = heartsTile(e.hearts); return { a: svgUrl(t.w, t.h, t.body), h: t.h, w: t.w }; }
  if (e.trim === "lanterns") { const t = lanternsTile(goldBright, mix(goldBright, "#ffffff", 0.45)); return { a: svgUrl(t.w, t.h, t.body), h: t.h, w: t.w }; }
  if (e.trim === "lights") {
    const cols = e.lights || MULTI, A = lightsTile(cols, [0, 2]), B = lightsTile(cols, [1, 3]);
    return { a: svgUrl(A.w, A.h, A.body), b: svgUrl(B.w, B.h, B.body), h: A.h, w: A.w };
  }
  return null;
}

const EMB = {
  tree: g => `<path d='M12 2L18 10H15L20 17H13V21H11V17H4L9 10H6Z' fill='#2a9d4a' stroke='#14532d' stroke-width='.8' stroke-linejoin='round'/><path d='M12 .5l1 2.1 2.2.3-1.6 1.5.4 2.2L12 5.6l-2 1 .4-2.2-1.6-1.5 2.2-.3z' fill='${g}'/><circle cx='9.5' cy='14' r='1' fill='#e63946'/><circle cx='14.5' cy='15.5' r='1' fill='#f2c94c'/>`,
  burst: g => `<g stroke='${g}' stroke-width='1.8' stroke-linecap='round'><path d='M12 2V7M12 17V22M2 12H7M17 12H22M5 5l3.5 3.5M15.5 15.5L19 19M19 5l-3.5 3.5M8.5 15.5L5 19'/></g><circle cx='12' cy='12' r='2' fill='${g}'/>`,
  cross: g => `<path d='M10 2h4v6h6v4h-6v10h-4V12H4V8h6z' fill='${g}' stroke='rgba(0,0,0,.35)' stroke-width='.8' stroke-linejoin='round'/>`,
  crescent: g => `<path d='M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z' fill='${g}'/><path d='M17.5 3l.9 1.9 2.1.3-1.5 1.5.4 2.1-1.9-1-1.9 1 .4-2.1-1.5-1.5 2.1-.3z' fill='${g}'/>`,
  flag: () => `<rect x='3' y='5' width='6' height='14' fill='#008751'/><rect x='9' y='5' width='6' height='14' fill='#ffffff'/><rect x='15' y='5' width='6' height='14' fill='#008751'/><rect x='3' y='5' width='18' height='14' fill='none' stroke='rgba(0,0,0,.35)' stroke-width='.9'/>`,
  star: g => `<path d='M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z' fill='${g}' stroke='rgba(0,0,0,.3)' stroke-width='.8' stroke-linejoin='round'/>`,
  heart: () => `<path d='M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z' fill='#e11d48'/>`,
  ball: () => `<circle cx='12' cy='12' r='9.5' fill='#ffffff' stroke='#222' stroke-width='1.4'/><path d='M12 7.6l3.8 2.8-1.5 4.4H9.7L8.2 10.4z' fill='#222'/><path d='M12 7.6V3M15.8 10.4l4.2-1.5M14.3 14.8l2.6 3.7M9.7 14.8l-2.6 3.7M8.2 10.4L4 8.9' stroke='#222' stroke-width='1.2'/>`,
  tag: g => `<path d='M3 12.2V4a1 1 0 0 1 1-1h8.2a1 1 0 0 1 .7.3l8 8a1 1 0 0 1 0 1.4l-7.2 7.2a1 1 0 0 1-1.4 0l-8-8a1 1 0 0 1-.3-.7Z' fill='${g}' stroke='rgba(0,0,0,.4)' stroke-width='.9'/><circle cx='7.5' cy='7.5' r='1.6' fill='#fff'/>`
};
const emblemSvg = (name, gold) => EMB[name] ? `<svg viewBox='0 0 24 24' aria-hidden='true' focusable='false'>${EMB[name](gold)}</svg>` : "";

/* ------------------------------------------------------------------ animated effects (one small canvas) */

const FX_COUNT = { snow: 1.1, confetti: 0.7, stars: 0.5, hearts: 0.35, balls: 0.16, petals: 0.5, fireworks: 0.2 };
const HEART = HAS_DOM && typeof Path2D !== "undefined" ? new Path2D("M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z") : null;

// What "Subtle / Standard / Lively" means: how many pieces, how fast and how big, and how strongly decorations move.
const LIVE = { low: { n: 0.5, speed: 0.6, size: 0.8, dur: 1.8, amp: 0.45 }, normal: { n: 1, speed: 1, size: 1, dur: 1, amp: 1 }, high: { n: 2.4, speed: 1.6, size: 1.35, dur: 0.5, amp: 1.8 } };

function startFx(kind, e, intensity) {
  const cv = document.createElement("canvas");
  cv.id = "fx-canvas"; cv.setAttribute("aria-hidden", "true"); document.body.appendChild(cv);
  const ctx = cv.getContext("2d"); if (!ctx) { cv.remove(); return null; }
  const lowEnd = (navigator.deviceMemory && navigator.deviceMemory <= 2) || (navigator.hardwareConcurrency && navigator.hardwareConcurrency <= 2);
  const live = LIVE[intensity] || LIVE.normal;
  const mult = live.n * (lowEnd ? 0.5 : 1);
  const cols = kind === "hearts" ? e.hearts : kind === "stars" ? [e.colors.gold, "#ffffff", mix(e.colors.gold, "#ffffff", 0.5)] : kind === "petals" ? e.confetti : e.confetti;
  const rnd = (a, b) => a + Math.random() * (b - a), pick = a => a[(Math.random() * a.length) | 0];
  let W = 0, H = 0, dpr = 1, parts = [], bursts = [], raf = 0, last = 0, ema = 0, level = 0, stopped = false, nextBurst = 0.8;

  const make = (init) => {
    const p = { x: rnd(0, W), y: init ? rnd(0, H) : rnd(-30, -4), r: 1, vx: 0, vy: 0, rot: rnd(0, 6.28), vr: 0, ph: rnd(0, 6.28), c: pick(cols), a: 1 };
    if (kind === "snow") { p.r = rnd(1.2, 3.6); p.vy = rnd(22, 55); p.vx = rnd(-8, 8); }
    else if (kind === "confetti") { p.r = rnd(3, 5.5); p.vy = rnd(45, 105); p.vx = rnd(-14, 14); p.vr = rnd(-4, 4); }
    else if (kind === "petals") { p.r = rnd(3.5, 6); p.vy = rnd(26, 52); p.vx = rnd(-10, 10); p.vr = rnd(-2, 2); }
    else if (kind === "hearts") { p.r = rnd(0.45, 0.85); p.y = init ? p.y : H + 24; p.vy = -rnd(24, 55); p.vx = rnd(-6, 6); }
    else if (kind === "balls") { p.r = rnd(7, 10); p.vy = rnd(30, 62); p.vx = rnd(-14, 14); p.vr = rnd(-1.6, 1.6); }
    else if (kind === "stars") { p.y = rnd(0, H * 0.7); p.r = rnd(2.5, 6); p.vy = 0; }
    return p;
  };
  const want = () => {
    if (kind === "fireworks") return Math.round(clamp(W * H / 60000 * mult * 0.7 * (1 - level * 0.2), 4, 40));  // confetti rain between bursts
    return Math.round(clamp(clamp((W * H / 26000) * FX_COUNT[kind], 8, 90) * mult * (1 - level * 0.25), 4, 180));
  };
  function fill() {
    const n = want(); const k = kind === "fireworks" ? "confetti" : kind;
    while (parts.length < n) { const p = make(true); if (kind === "fireworks") { p.r = rnd(2.5, 4.5); p.vy = rnd(40, 90); p.vx = rnd(-12, 12); p.vr = rnd(-4, 4); p.c = pick(e.confetti); } parts.push(p); }
    if (parts.length > n) parts.length = n;
    return k;
  }
  function size() {
    W = innerWidth; H = innerHeight; dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); cv.style.width = W + "px"; cv.style.height = H + "px";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); fill();
  }
  const dark = () => document.documentElement.dataset.mode === "dark";

  function step(dt, t) {
    const k = kind === "fireworks" ? "confetti" : kind;
    for (const p of parts) {
      if (p.kx || p.ky) {                                    // shove from a finger or mouse, fading out
        p.x += p.kx * dt; p.y += p.ky * dt;
        const slow = Math.pow(0.08, dt); p.kx *= slow; p.ky *= slow;
        if (Math.abs(p.kx) + Math.abs(p.ky) < 2) p.kx = p.ky = 0;
      }
      if (k === "stars") continue;
      p.ph += dt * 1.6; p.rot += p.vr * dt;
      p.x += (p.vx + (k === "snow" || k === "petals" || k === "hearts" ? Math.sin(p.ph) * 12 : 0)) * dt; p.y += p.vy * dt;
      if (k === "hearts" ? p.y < -30 : p.y > H + 14) { Object.assign(p, make(false)); if (kind === "fireworks") { p.vy = rnd(40, 90); p.vx = rnd(-12, 12); p.vr = rnd(-4, 4); p.r = rnd(2.5, 4.5); } }
      if (p.x < -20) p.x = W + 10; else if (p.x > W + 20) p.x = -10;
    }
    if (kind === "fireworks") {
      nextBurst -= dt;
      if (nextBurst <= 0 && bursts.length < 3) {
        nextBurst = rnd(2.4, 4.2); const cx = rnd(W * 0.15, W * 0.85), cy = rnd(H * 0.12, H * 0.5), c = pick(e.confetti), n = Math.round(26 * Math.max(0.5, mult));
        bursts.push({ life: 0, max: rnd(1.2, 1.7), s: Array.from({ length: n }, (_, i) => { const a = (i / n) * 6.283 + rnd(-.08, .08), v = rnd(70, 150); return { x: cx, y: cy, vx: Math.cos(a) * v, vy: Math.sin(a) * v, c: Math.random() < 0.25 ? "#ffffff" : c }; }) });
      }
    }
    for (const b of bursts) { b.life += dt; for (const s of b.s) { s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 70 * dt; s.vx *= 0.985; } }
    bursts = bursts.filter(b => b.life < b.max);
  }
  function draw(t) {
    ctx.clearRect(0, 0, W, H);
    const isDark = dark();
    for (const p of parts) {
      ctx.save(); ctx.translate(p.x, p.y); ctx.scale(live.size, live.size);
      if (kind === "snow") {
        ctx.globalAlpha = 0.92; ctx.fillStyle = "#ffffff"; ctx.beginPath(); ctx.arc(0, 0, p.r, 0, 6.283); ctx.fill();
        if (!isDark) { ctx.globalAlpha = 0.5; ctx.strokeStyle = "#7d97b8"; ctx.lineWidth = 0.8; ctx.stroke(); }
      } else if (kind === "confetti" || kind === "fireworks") {
        ctx.rotate(p.rot); ctx.scale(1, Math.cos(p.ph * 2)); ctx.fillStyle = p.c; ctx.globalAlpha = 0.95; ctx.fillRect(-p.r, -p.r * 0.55, p.r * 2, p.r * 1.1);
      } else if (kind === "petals") {
        ctx.rotate(p.rot); ctx.globalAlpha = 0.9; ctx.fillStyle = p.c; ctx.beginPath(); ctx.ellipse(0, 0, p.r, p.r * 0.55, 0, 0, 6.283); ctx.fill();
        ctx.globalAlpha = 0.35; ctx.strokeStyle = "#00000055"; ctx.lineWidth = 0.6; ctx.stroke();
      } else if (kind === "hearts" && HEART) {
        ctx.scale(p.r, p.r); ctx.translate(-12, -12); ctx.globalAlpha = 0.85; ctx.fillStyle = p.c; ctx.fill(HEART);
      } else if (kind === "balls") {
        ctx.rotate(p.rot); const r = p.r; ctx.fillStyle = "#ffffff"; ctx.strokeStyle = "#222"; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(0, 0, r, 0, 6.283); ctx.fill(); ctx.stroke();
        ctx.fillStyle = "#222"; ctx.beginPath(); for (let i = 0; i < 5; i++) { const a = i * 1.2566 - 1.5708; ctx.lineTo(Math.cos(a) * r * 0.42, Math.sin(a) * r * 0.42); } ctx.closePath(); ctx.fill();
        ctx.beginPath(); for (let i = 0; i < 5; i++) { const a = i * 1.2566 - 1.5708; ctx.moveTo(Math.cos(a) * r * 0.42, Math.sin(a) * r * 0.42); ctx.lineTo(Math.cos(a) * r * 0.95, Math.sin(a) * r * 0.95); } ctx.lineWidth = 1; ctx.stroke();
      } else if (kind === "stars") {
        const tw = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 1.3 + p.ph)); ctx.globalAlpha = tw; ctx.fillStyle = p.c; const r = p.r * (0.6 + 0.4 * tw);
        ctx.beginPath(); ctx.moveTo(0, -r * 1.6); ctx.quadraticCurveTo(0, 0, r * 1.6, 0); ctx.quadraticCurveTo(0, 0, 0, r * 1.6); ctx.quadraticCurveTo(0, 0, -r * 1.6, 0); ctx.quadraticCurveTo(0, 0, 0, -r * 1.6); ctx.fill();
      }
      ctx.restore();
    }
    for (const b of bursts) {
      const f = b.life / b.max; ctx.globalAlpha = Math.max(0, 1 - f * f);
      for (const s of b.s) { ctx.fillStyle = s.c; ctx.beginPath(); ctx.arc(s.x, s.y, 2 - f, 0, 6.283); ctx.fill(); }
    }
    ctx.globalAlpha = 1;
  }
  function frame(now) {
    if (stopped) return;
    raf = requestAnimationFrame(frame);
    if (document.hidden || now - last < 30) return;           // at most ~33 frames a second, nothing when the tab is hidden
    const dt = Math.min(0.06, (now - last) / 1000 || 0.03); last = now;
    const t0 = performance.now(); step(dt * live.speed, now / 1000); draw(now / 1000); const cost = performance.now() - t0;
    ema = ema ? ema * 0.9 + cost * 0.1 : cost;
    if (ema > 5 && level < 3) { level++; ema = 0; fill(); }     // the phone is struggling: use fewer pieces
    else if (ema > 9) api.stop();                                // still struggling: switch the effect off
  }
  // The canvas never blocks the page: we only listen, so buttons and scrolling work as before.
  function push(x, y, radius, force) {
    for (const p of parts) {
      const dx = p.x - x, dy = p.y - y, d = Math.hypot(dx, dy);
      if (d > radius) continue;
      const f = (1 - d / radius) * force, a = d ? Math.atan2(dy, dx) : rnd(0, 6.283);
      p.kx = clamp((p.kx || 0) + Math.cos(a) * f, -420, 420); p.ky = clamp((p.ky || 0) + Math.sin(a) * f, -420, 420);
    }
  }
  function burst(x, y) {
    if (bursts.length >= 6) return;
    const c = pick(e.confetti), n = 14;
    bursts.push({ life: 0, max: 0.8, s: Array.from({ length: n }, (_, i) => { const a = (i / n) * 6.283, v = rnd(50, 120); return { x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, c: kind === "snow" ? (dark() ? "#ffffff" : "#7d97b8") : c }; }) });
  }
  const onDown = ev => { push(ev.clientX, ev.clientY, 130, 380); burst(ev.clientX, ev.clientY); };
  const onMove = ev => { if (ev.pointerType !== "touch") push(ev.clientX, ev.clientY, 80, 90); };
  const onTouch = ev => { const t = ev.touches[0]; if (t) push(t.clientX, t.clientY, 90, 110); };
  const inputs = [["pointerdown", onDown], ["pointermove", onMove], ["touchmove", onTouch]];
  inputs.forEach(([n, f]) => window.addEventListener(n, f, { passive: true }));
  const api = {
    stop() { stopped = true; cancelAnimationFrame(raf); inputs.forEach(([n, f]) => window.removeEventListener(n, f)); window.removeEventListener("resize", onResize); cv.remove(); },
    redraw() { if (stopped) return; }
  };
  let rt = 0; const onResize = () => { clearTimeout(rt); rt = setTimeout(size, 150); };
  window.addEventListener("resize", onResize);
  size(); raf = requestAnimationFrame(frame);
  return api;
}

/* ------------------------------------------------------------------ the page: appearance, styles, banner */

const state = { surface: "shop", settings: normalize(null), activeId: null, preview: null, fx: null, ctl: null, mq: null };
const reduced = () => HAS_DOM && matchMedia("(prefers-reduced-motion: reduce)").matches;
const saveData = () => !!(navigator.connection && navigator.connection.saveData);
const festOn = () => ls.get(KEY.fest) !== "0";
const fxOn = () => ls.get(KEY.fx) !== "0" && !reduced() && !saveData();

export const getMode = () => { const m = ls.get(KEY.mode); return m === "light" || m === "dark" ? m : "auto"; };
export const effectiveMode = () => { const m = getMode(); return m === "auto" ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : m; };
export function setMode(m) { if (m === "auto") ls.del(KEY.mode); else ls.set(KEY.mode, m); paintMode(); renderSwitch(); }
function paintMode() {
  const el = document.documentElement, m = effectiveMode();
  el.dataset.mode = m; el.style.colorScheme = m;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) { const cs = getComputedStyle(el); meta.setAttribute("content", (cs.getPropertyValue("--g2") || cs.getPropertyValue("--g") || "#1b6b21").trim() || "#1b6b21"); }
}

const UI_CSS = `
/* Explicit mode variables override the operating-system media query on every page. */
:root[data-mode="light"]{color-scheme:light;--g:#087E76;--g2:#03241F;--o:#087E76;--y:#5FEFAE;--bg:#F4FBF9;--card:#ffffff;--ink:#07100E;--mut:#526A65;--line:#D9EAE5;--tint:#E4F8F3;--on:#ffffff}
:root[data-mode="dark"]{color-scheme:dark;--g:#5FEFAE;--g2:#03241F;--o:#19DCC8;--y:#5FEFAE;--bg:#07100E;--card:#0D1D19;--ink:#F2FFFB;--mut:#A2BDB5;--line:#1C3A33;--tint:#12342C;--on:#03241F}
#fest-banner{position:relative;z-index:6;background:var(--fest-bg,var(--g2,#03241F));color:#fff;border-bottom:3px solid var(--fest-gold,var(--y,#5FEFAE));padding:7px 40px 7px 14px;text-align:center;font:600 14px/1.35 Poppins,system-ui,sans-serif}
#fest-banner span{opacity:.88;font-weight:500;margin-left:8px}
#fest-banner button{position:absolute;right:4px;top:50%;transform:translateY(-50%);width:36px;height:36px;border:0;background:transparent;color:#fff;font-size:20px;line-height:1;cursor:pointer;border-radius:8px}
#fest-banner button:focus-visible{outline:2px solid var(--y,#f9a61a)}
@media(max-width:560px){#fest-banner span{display:block;margin:0}}
.fx-trim{position:absolute;left:-14px;right:-14px;top:100%;height:34px;z-index:1;pointer-events:none;overflow:hidden;animation:fxsway calc(5s * var(--live-dur,1)) ease-in-out infinite alternate}
.fx-trim i{position:absolute;inset:0;background-repeat:repeat-x;background-position:0 0}
.fx-trim i.b{animation:fxtwk calc(1.8s * var(--live-dur,1)) ease-in-out infinite alternate}
.fx-trim.fixed{position:fixed;top:0;left:0;right:0;z-index:7}
@keyframes fxsway{from{transform:translateX(calc(-7px * var(--live-amp,1)))}to{transform:translateX(calc(7px * var(--live-amp,1)))}}
@keyframes fxtwk{from{opacity:0}to{opacity:1}}
.fx-still .fx-trim,.fx-still .fx-trim i.b{animation:none}
.fx-still .fx-trim i.b{opacity:0}
.fx-emb{display:inline-flex;width:22px;height:22px;margin-left:4px;vertical-align:middle;flex:none}
.fx-emb svg{width:100%;height:100%;overflow:visible;transform-origin:50% 90%;animation:emb-sway calc(2.4s * var(--live-dur,1)) ease-in-out infinite}
.fx-emb[data-emb="burst"] svg,.fx-emb[data-emb="heart"] svg{transform-origin:center;animation-name:emb-beat}
.fx-emb[data-emb="star"] svg,.fx-emb[data-emb="cross"] svg,.fx-emb[data-emb="crescent"] svg{transform-origin:center;animation-name:emb-glow}
.fx-emb[data-emb="ball"] svg{animation-name:emb-bounce}
.fx-emb[data-emb="flag"] svg{transform-origin:left center;animation-name:emb-wave}
@keyframes emb-sway{0%,100%{transform:rotate(calc(-12deg * var(--live-amp,1)))}50%{transform:rotate(calc(12deg * var(--live-amp,1)))}}
@keyframes emb-beat{0%,100%{transform:scale(1)}50%{transform:scale(calc(1 + .22 * var(--live-amp,1)))}}
@keyframes emb-glow{0%,100%{transform:rotate(0) scale(1);filter:drop-shadow(0 0 0 var(--fest-gold))}50%{transform:rotate(calc(14deg * var(--live-amp,1))) scale(calc(1 + .12 * var(--live-amp,1)));filter:drop-shadow(0 0 calc(5px * var(--live-amp,1)) var(--fest-gold))}}
@keyframes emb-bounce{0%,100%{transform:translateY(0)}50%{transform:translateY(calc(-7px * var(--live-amp,1)))}}
@keyframes emb-wave{0%,100%{transform:skewY(calc(-9deg * var(--live-amp,1)))}50%{transform:skewY(calc(9deg * var(--live-amp,1)))}}
.fx-still .fx-emb svg{animation:none}
#fx-canvas{position:fixed;left:0;top:0;z-index:6;pointer-events:none}
:root[data-fest] .sweep{background:linear-gradient(90deg,var(--fest-gold),var(--fest-main),var(--fest-accent))}
@media print{#fest-banner,.fx-trim,#fx-canvas,.fx-emb{display:none!important}}
.mx-wrap{position:relative;display:inline-block}
.mx-btn{width:40px;height:40px;padding:0;border:1px solid var(--line,#D9EAE5);background:var(--card,#fff);color:var(--ink,#07100E);border-radius:10px;display:grid;place-items:center;cursor:pointer}
.mx-btn svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.mx-btn:focus-visible,.mx-pop button:focus-visible{outline:3px solid var(--y,#f9a61a);outline-offset:2px}
.mx-pop{position:absolute;right:0;top:calc(100% + 8px);width:260px;max-width:calc(100vw - 24px);background:var(--card,#fff);color:var(--ink,#07100E);border:1px solid var(--line,#D9EAE5);border-radius:12px;box-shadow:0 12px 30px rgba(0,0,0,.22);padding:12px;z-index:30;text-align:left;font:500 14px/1.4 Poppins,system-ui,sans-serif}
.mx-pop[hidden]{display:none}
.mx-pop h4{margin:0 0 6px;font:700 13px/1.2 Poppins,system-ui,sans-serif;color:var(--mut,#526A65);text-transform:uppercase;letter-spacing:.04em}
.mx-seg{display:grid;grid-template-columns:repeat(3,1fr);gap:4px;margin-bottom:12px}
.mx-seg button{min-height:40px;border:1px solid var(--line,#D9EAE5);background:var(--bg,#F4FBF9);color:var(--ink,#07100E);border-radius:8px;font:600 14px Poppins,system-ui,sans-serif;cursor:pointer;padding:0 4px}
.mx-seg button[aria-pressed="true"]{background:var(--g,#1b6b21);border-color:var(--g,#1b6b21);color:var(--on,#fff)}
.mx-row{display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:40px;margin:0}
.mx-row input{width:20px;height:20px;margin:0;accent-color:var(--g,#1b6b21)}
.mx-note{margin:6px 0 0;font-size:13px;color:var(--mut,#526A65)}
@media (prefers-reduced-motion:reduce){.fx-emb svg{animation:none!important}.fx-trim,.fx-trim i.b{animation:none}.fx-trim i.b{opacity:0}}
`;
function ensureUiCss() {
  if (document.getElementById("fest-ui")) return;
  const s = document.createElement("style"); s.id = "fest-ui"; s.textContent = UI_CSS; document.head.appendChild(s);
}

// The Buliamix Contech brand (teal, mint, logo, backgrounds, text) is never replaced by a festival.
// A festival only supplies colours for its own decorations: greeting banner, header trim, hero stripe and emblem.
function eventCss(e) {
  const L = derive(e.colors, "light"), D = derive(e.colors, "dark");
  const v = p => `--fest-bg:${p.g2};--fest-gold:${p.y};--fest-main:${p.g};--fest-accent:${p.o}`;
  return `:root[data-fest="${e.id}"][data-mode="light"]{${v(L)}}:root[data-fest="${e.id}"][data-mode="dark"]{${v(D)}}`;
}
// Hanging decorations swing when touched; the emblem spins. Both stay still if the device asks for less motion.
let trimHit = 0;
function swingTrim(ev) {
  const tr = document.querySelector(".fx-trim");
  if (!tr || reduced() || !tr.animate || Date.now() - trimHit < 700) return;
  const r = tr.getBoundingClientRect();
  if (ev.clientY < r.top - 8 || ev.clientY > r.bottom + 8) return;
  trimHit = Date.now();
  const d = ev.clientX < innerWidth / 2 ? 1 : -1;
  tr.animate([0, 12, -9, 6, -3, 0].map((x, i) => ({ transform: `translate(${x * d}px, ${[0, 5, 1, 3, 1, 0][i]}px)` })), { duration: 900, easing: "ease-out" });
}
if (HAS_DOM) ["pointerdown", "pointermove"].forEach(n => window.addEventListener(n, swingTrim, { passive: true }));
function spinOnTap(em) {
  em.style.cursor = "pointer";
  em.addEventListener("click", ev => {
    ev.preventDefault(); ev.stopPropagation();               // the emblem sits inside the logo link
    if (!reduced() && em.animate) em.animate([{ transform: "rotate(0) scale(1)" }, { transform: "rotate(180deg) scale(1.5)" }, { transform: "rotate(360deg) scale(1)" }], { duration: 700, easing: "ease-in-out" });
  });
}

export function clearTheme() {
  if (!HAS_DOM) return;
  const el = document.documentElement;
  if (state.fx) { state.fx.stop(); state.fx = null; }
  delete el.dataset.fest; el.classList.remove("fx-still");
  for (const sel of ["#fest-vars", "#fest-banner", ".fx-trim", ".fx-emb", "#fx-canvas"]) document.querySelectorAll(sel).forEach(n => n.remove());
  state.activeId = null; paintMode();
}

function apply(id, { force = false } = {}) {
  if (!HAS_DOM) return;
  const settings = state.settings;
  if (state.preview) id = state.preview;
  else if (!festOn()) id = null;
  if (!force && id === state.activeId && (id === null || document.getElementById("fest-vars"))) return;
  clearTheme();
  if (!id) { ls.del(KEY.css); return; }
  const e = effectiveEvent(id, settings); if (!e) return;
  const root = document.documentElement, full = true;
  ensureUiCss();
  const st = document.createElement("style"); st.id = "fest-vars"; st.textContent = eventCss(e); document.head.appendChild(st);
  root.dataset.fest = id; state.activeId = id;
  const live = LIVE[settings.intensity] || LIVE.normal;
  root.style.setProperty("--live-dur", live.dur); root.style.setProperty("--live-amp", live.amp);
  if (!state.preview) ls.set(KEY.css, JSON.stringify({ day: new Date().toLocaleDateString("en-CA", { timeZone: WAT }), id, css: st.textContent }));
  paintMode();
  const gold = derive(e.colors, "dark").y;
  const brand = document.querySelector(".brand") || document.querySelector("h1");
  if (brand && e.emblem && e.emblem !== "none") { const em = document.createElement("span"); em.className = "fx-emb"; em.dataset.emb = e.emblem; em.innerHTML = emblemSvg(e.emblem, gold); spinOnTap(em); brand.appendChild(em); }
  if (!full) return;
  if (!settings.effects || !fxOn() && !state.preview || reduced()) root.classList.add("fx-still");
  if (settings.decor && e.trim && e.trim !== "none") {
    const L = trimLayers(e, gold);
    if (L) {
      // Admin and staff decorations belong at the top edge of the page,
      // not beneath whichever ".top" element happens to match first.
      const anchoredTop = state.surface === "admin" || state.surface === "staff";
      const host = anchoredTop ? null : (document.querySelector("header .bar") || document.querySelector(".top") || document.querySelector("header"));
      const tr = document.createElement("div");
      tr.className = "fx-trim" + (anchoredTop || !host ? " fixed" : "");
      tr.setAttribute("aria-hidden", "true"); tr.style.height = L.h + "px";
      const a = document.createElement("i"); a.style.backgroundImage = L.a; a.style.backgroundSize = `${L.w}px ${L.h}px`; tr.appendChild(a);
      if (L.b) { const b = document.createElement("i"); b.className = "b"; b.style.backgroundImage = L.b; b.style.backgroundSize = `${L.w}px ${L.h}px`; tr.appendChild(b); }
      (host || document.body).appendChild(tr);
    }
  }
  const dayKey = KEY.banner + ":" + id + ":" + new Date().toLocaleDateString("en-CA", { timeZone: WAT });
  if (settings.banner && e.greeting && (state.preview || ls.get(dayKey) !== "1")) {
    const b = document.createElement("div"); b.id = "fest-banner"; b.setAttribute("role", "note");
    const t = document.createElement("strong"); t.textContent = e.greeting; b.appendChild(t);
    if (e.sub) { const s = document.createElement("span"); s.textContent = e.sub; b.appendChild(s); }
    const x = document.createElement("button"); x.type = "button"; x.setAttribute("aria-label", "Close greeting"); x.textContent = "×";
    x.onclick = () => { if (!state.preview) ls.set(dayKey, "1"); b.remove(); }; b.appendChild(x);
    const pageHeader = document.querySelector(".w > .top");
    if (pageHeader && (state.surface === "admin" || state.surface === "staff")) pageHeader.parentNode.insertBefore(b, pageHeader);
    else document.body.prepend(b);
  }
  if (settings.effects && fxOn() && e.fx && e.fx !== "none") state.fx = startFx(e.fx, e, settings.intensity);
}

function refresh(raw) {
  state.settings = normalize(raw); state.published = null;
  const r = resolveTheme(state.settings);
  apply(r.id, { force: true });
  renderSwitch();
  try { state.onActiveChange?.(state.preview ? r.id : state.activeId); } catch (_) {}
}

/* ---- one-tap appearance switch (Auto -> Light -> Dark -> Auto) */

let switchHost = null;
export function mountSwitch(host) {
  switchHost = host; ensureUiCss(); renderSwitch();
}
function renderSwitch() {
  if (!HAS_DOM || !switchHost) return;
  const mode = getMode();
  const next = mode === "auto" ? "light" : mode === "light" ? "dark" : "auto";
  const labels = { auto: "Auto", light: "Light", dark: "Dark" };
  const icons = {
    auto: '<circle cx="12" cy="12" r="9"/><path d="M12 3v18"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/>',
    light: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/>',
    dark: '<path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5 8.5 8.5 0 1 0 20.5 14.2z"/>'
  };
  switchHost.innerHTML = `<button type="button" class="mx-btn" aria-label="Appearance: ${labels[mode]}. Switch to ${labels[next]}." title="Appearance: ${labels[mode]} · Tap for ${labels[next]}"><svg viewBox="0 0 24 24" aria-hidden="true">${icons[mode]}</svg></button>`;
  switchHost.querySelector(".mx-btn").onclick = ev => {
    ev.stopPropagation();
    setMode(next);
  };
}

/* ---- start-up */

export function initTheme(opts = {}) {
  if (!HAS_DOM) return null;
  state.onActiveChange = typeof opts.onActiveChange === "function" ? opts.onActiveChange : null;
  state.surface = opts.surface || "shop";
  paintMode();
  if (!state.mq) { state.mq = matchMedia("(prefers-color-scheme: dark)"); state.mq.addEventListener && state.mq.addEventListener("change", () => { if (getMode() === "auto") { paintMode(); renderSwitch(); } }); }
  const q = new URLSearchParams(location.search);
  if (q.get("fest") && byId[q.get("fest")]) state.preview = q.get("fest");        // ?fest=christmas&mode=dark  (a look only, nothing is saved)
  if (q.get("mode") === "dark" || q.get("mode") === "light") { document.documentElement.dataset.mode = q.get("mode"); document.documentElement.style.colorScheme = q.get("mode"); }
  let cached = null; try { cached = JSON.parse(ls.get(KEY.cache) || "null"); } catch (_) {}
  refresh(cached);
  if (typeof opts.getSettings === "function") {
    Promise.race([opts.getSettings(), new Promise(r => setTimeout(() => r(undefined), 5000))]).then(s => {
      if (s === undefined) return;                       // slow or offline: keep what we have
      if (s) ls.set(KEY.cache, JSON.stringify(s)); else ls.del(KEY.cache);
      refresh(s);
    }).catch(() => {});
  }
  state.ctl = {
    refresh, getSettings: () => state.settings, getActive: () => state.activeId,
    preview(id, settings) { if (!state.preview) state.published = state.settings; state.preview = id; if (settings) state.settings = normalize(settings); apply(id, { force: true }); renderSwitch(); },
    stopPreview() { state.preview = null; if (state.published) { state.settings = state.published; state.published = null; } apply(resolveTheme(state.settings).id, { force: true }); renderSwitch(); },
    setPreviewMode(m) { if (m === "auto") paintMode(); else { document.documentElement.dataset.mode = m; document.documentElement.style.colorScheme = m; } },
    previewing: () => state.preview
  };
  return state.ctl;
}
export const controller = () => state.ctl;
