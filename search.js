/* Buliamix Contech search engine
 *
 * One small, dependency-free module shared by the storefront and the admin page.
 * No server, no paid service, no AI call: everything runs in the browser, instantly, offline.
 *
 * What it understands
 *  - Yoruba accents and punctuation:  "Ọbẹ", "Coca-Cola", "7 UP"  ->  plain comparable text
 *  - Sizes written differently:       "50 kilos", "50KG", "50 kg"  ->  50kg ;  "2 litres", "2L"  ->  2l
 *  - Plurals and endings:             "noodles", "tomatoes", "biscuits"
 *  - Typing mistakes:                 "riice", "indomi", "bornvita", "sunlite", "kokacola"
 *  - Several words in any order:      "oil groundnut 5l"
 *  - Local and brand vocabulary:      "mineral", "ewa", "eba", "omo", "peak", "maggi" ... (GROUPS below)
 *  - Words the shop owner adds per product (searchTerms)
 *  - Shopper intent:                  "rice under 80000", "cheapest sugar", "milk in stock", "noodles -indomie"
 *  - Rare words matter more than common ones (IDF), names matter more than descriptions
 *  - As-you-type suggestions, "showing results for ...", and keyword ideas for the admin
 *  - Orders (admin): by name, phone (any format), tracking code, item, amount, status, "today"
 */

/* ------------------------------------------------------------------ text helpers */

const STOP = new Set(("a an the of for and or in on at to with from by is are am i me my we you your please pls plz abeg biko jowo " +
  "want wan need buy get give show find some any do does have has sell selling looking look it that this these those").split(" "));

export function fold(value) {
  let t = String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  t = t.replace(/&/g, " and ").replace(/[’'`]/g, "");
  t = t.replace(/(\d),(?=\d{3}(?!\d))/g, "$1");             // 20,000 -> 20000
  t = t.replace(/[^a-z0-9.]+/g, " ");
  t = t.replace(/(\d)\.(?=\d)/g, "$1\u0001").replace(/\./g, " ").replace(/\u0001/g, ".");
  t = t.replace(/(\d+(?:\.\d+)?)\s*(?:kilograms?|kilogrammes?|kilos?|kgs?)\b/g, "$1kg")
       .replace(/(\d+(?:\.\d+)?)\s*(?:grams?|grammes?|gms?|g)\b/g, "$1g")
       .replace(/(\d+(?:\.\d+)?)\s*(?:centilitres?|centiliters?|cls?)\b/g, "$1cl")
       .replace(/(\d+(?:\.\d+)?)\s*(?:millilitres?|milliliters?|mls?)\b/g, "$1ml")
       .replace(/(\d+(?:\.\d+)?)\s*(?:litres?|liters?|ltrs?|l)\b/g, "$1l")
       .replace(/(\d+)\s*(?:pcs|pc|pieces?)\b/g, "$1pcs")
       .replace(/(\d+)\s*x\s*(\d+)/g, "$1x$2");
  return t.replace(/\s+/g, " ").trim();
}
const words = s => (s ? s.split(" ") : []);
const hasDigit = w => /\d/.test(w);

export function stem(w) {
  if (w.length < 4 || hasDigit(w)) return w;
  if (w.endsWith("ies") && w.length > 4) return w.slice(0, -3) + "y";
  if (/(ss|us|is)$/.test(w)) return w;
  if (/(ches|shes|xes|zes|sses|oes)$/.test(w)) return w.slice(0, -2);
  if (w.endsWith("s")) return w.slice(0, -1);
  return w;
}

// Rough "how does it sound" key, so spelling variants collide: indomie/indomi, bournvita/bornvita, sunlight/sunlite.
export function sound(w) {
  if (w.length < 4 || hasDigit(w)) return "";
  let s = w.replace(/ph/g, "f").replace(/ck/g, "k").replace(/ight/g, "it").replace(/gh/g, "g")
    .replace(/qu/g, "kw").replace(/q/g, "k").replace(/x/g, "ks").replace(/z/g, "s").replace(/ch/g, "\u0002")
    .replace(/c(?=[eiy])/g, "s").replace(/c/g, "k").replace(/\u0002/g, "ch")
    .replace(/(.)\1+/g, "$1").replace(/([^aeiou])e$/, "$1").replace(/[aeiouy]+/g, "a");
  return s;
}

// Damerau-Levenshtein (adjacent swaps count once), stops early past `max`.
function dist(a, b, max) {
  if (a === b) return 0;
  const la = a.length, lb = b.length;
  if (Math.abs(la - lb) > max) return max + 1;
  let prev2 = null, prev = Array.from({ length: lb + 1 }, (_, j) => j);
  for (let i = 1; i <= la; i++) {
    const cur = [i]; let rowMin = i;
    for (let j = 1; j <= lb; j++) {
      const c = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + c);
      if (i > 1 && j > 1 && a.charCodeAt(i - 1) === b.charCodeAt(j - 2) && a.charCodeAt(i - 2) === b.charCodeAt(j - 1)) v = Math.min(v, prev2[j - 2] + 1);
      cur[j] = v; if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev2 = prev; prev = cur;
  }
  return prev[lb];
}
const maxEdits = len => (len <= 3 ? 0 : len <= 7 ? 1 : 2);
const closeEnough = (a, b) => {                 // typo test for two plain words
  if (hasDigit(a) || hasDigit(b)) return 0;
  const m = maxEdits(Math.min(a.length, b.length));
  if (!m) return 0;
  if ((m === 2 || a.length === 4) && a[0] !== b[0]) return 0;
  const d = dist(a, b, m);
  return d <= m ? d : 0;
};

/* ------------------------------------------------------------------ shop vocabulary */
// Words that mean "the same kind of thing". Searching any member also finds the others (at a lower rank
// than an exact match). Brand names are included on purpose: people search "omo" meaning washing powder.
// Edit freely: it is just a list.
export const GROUPS = [
  ["soft drinks", "soda", "mineral", "fizzy drinks", "carbonated drinks", "coke", "coca cola", "cola", "fanta", "sprite", "pepsi", "mirinda", "7up", "7 up", "schweppes", "limca"],
  ["bottled water", "table water", "pure water", "drinking water", "sachet water", "water"],
  ["energy drinks", "power drink", "red bull", "fearless", "monster", "lucozade", "predator", "power horse"],
  ["malt drinks", "malt", "maltina", "malta guinness", "amstel malta", "supermalt"],
  ["juice", "fruit juice", "chivita", "five alive", "hollandia", "ribena"],
  ["washing powder", "laundry detergent", "detergent", "laundry soap", "omo", "ariel", "sunlight", "so klin", "klin", "elephant", "bonus"],
  ["dishwashing liquid", "dish soap", "dish wash", "morning fresh", "mama lemon"],
  ["toilet soap", "bath soap", "bar soap", "body soap", "soap", "lux", "dettol soap", "premier", "camay", "dove", "imperial leather", "black soap", "dudu osun", "safeguard"],
  ["toothpaste", "tooth paste", "colgate", "close up", "oral b", "aquafresh", "sensodyne", "pepsodent"],
  ["body cream", "body lotion", "lotion", "cream", "vaseline", "petroleum jelly", "nivea"],
  ["tissue", "toilet roll", "toilet paper", "tissue paper", "toilet tissue", "paper towel", "kitchen towel"],
  ["sanitary pad", "pad", "always", "molped", "sanitary towel"],
  ["diapers", "diaper", "nappies", "nappy", "pampers", "molfix", "huggies", "baby diapers"],
  ["bleach", "hypo", "jik", "parazone", "hypochlorite"],
  ["antiseptic", "dettol", "izal", "disinfectant"],
  ["insecticide", "mosquito spray", "mosquito coil", "raid", "baygon", "mortein", "hit"],
  ["cooking oil", "vegetable oil", "kings oil", "power oil", "mamador", "soya oil", "sunflower oil", "groundnut oil"],
  ["palm oil", "red oil"],
  ["tomato paste", "tomato puree", "tin tomato", "gino", "tasty tom"],
  ["milk", "powdered milk", "milk powder", "evaporated milk", "condensed milk", "peak", "dano", "three crowns", "cowbell", "carnation", "loya"],
  ["instant noodles", "noodles", "indomie", "minimie"],
  ["pasta", "spaghetti", "macaroni", "vermicelli"],
  ["semovita", "semo", "semolina"],
  ["yam flour", "elubo", "amala", "poundo", "pounded yam"],
  ["flour", "wheat flour", "baking flour", "all purpose flour"],
  ["rice", "parboiled rice", "basmati rice", "ofada rice", "long grain rice", "foreign rice", "local rice", "mama gold", "caprice"],
  ["beans", "ewa", "honey beans", "oloyin", "brown beans", "white beans"],
  ["garri", "gari", "ijebu garri", "yellow garri", "white garri", "cassava flakes", "eba"],
  ["sugar", "cube sugar", "brown sugar", "granulated sugar"],
  ["salt", "table salt", "iodised salt", "iodized salt"],
  ["seasoning", "seasoning cubes", "stock cube", "bouillon", "maggi", "knorr", "royco", "onga", "jago", "ajinomoto"],
  ["tea", "tea bag", "lipton", "top tea", "green tea"],
  ["coffee", "instant coffee", "nescafe"],
  ["chocolate drink", "cocoa drink", "milo", "bournvita", "ovaltine", "cocoa", "beverage"],
  ["cereal", "corn flakes", "cornflakes", "golden morn", "oats", "quaker oats", "weetabix"],
  ["custard", "ogi", "pap", "akamu"],
  ["biscuits", "cookies", "crackers", "digestive", "cabin", "mcvities", "oreo"],
  ["snacks", "chips", "crisps", "plantain chips", "popcorn", "chin chin"],
  ["margarine", "butter", "blue band", "blueband", "simas", "spread"],
  ["sardine", "tin fish", "canned fish", "titus", "geisha", "mackerel", "tuna"],
  ["stockfish", "stock fish", "okporoko", "panla", "dried fish"],
  ["crayfish", "cray fish"],
  ["eggs", "egg", "egg crate", "crate of eggs"],
  ["carton", "ctn", "case"],
  ["bag", "sack"],
  ["dozen", "doz"]
];

const SYN = new Map();     // phrase key (stemmed, or squashed) -> [group index]
const phraseKey = s => words(fold(s)).map(stem).join(" ");
GROUPS.forEach((g, gi) => g.forEach(m => {
  const k = phraseKey(m), sq = k.replace(/ /g, "");
  for (const key of new Set([k, sq])) { if (!SYN.has(key)) SYN.set(key, []); if (!SYN.get(key).includes(gi)) SYN.get(key).push(gi); }
}));
const GROUP_PHRASES = GROUPS.map(g => g.map(m => words(fold(m)).map(w => ({ raw: w, stem: stem(w) }))));

/* ------------------------------------------------------------------ indexing */

const PRODUCT_WEIGHTS = { name: 10, kw: 8, brand: 7, cat: 5, desc: 2, unit: 1 };
const ORDER_WEIGHTS = { code: 10, name: 9, phone: 9, total: 7, items: 7, email: 5, address: 3, status: 3 };

function normPhone(d) { d = String(d).replace(/\D/g, ""); if (d.startsWith("234") && d.length >= 13) d = d.slice(3); else if (d.startsWith("0") && d.length === 11) d = d.slice(1); return d.slice(-10); }

function makeIndex(items, getFields, weights, vocabFields) {
  const docs = [], df = new Map(), vocab = new Map(), vocabStems = new Set();
  for (const item of items) {
    const raw = getFields(item), f = {}, seen = new Set();
    for (const k in weights) {
      const v = raw[k], text = fold(Array.isArray(v) ? v.join(" ") : v), t = words(text);
      const field = { t, s: t.map(stem), snd: t.map(sound), text, sq: text.replace(/ /g, ""), digits: "" };
      if (k === "phone") field.digits = normPhone(v || "");
      if (k === "total") field.digits = String(Math.round(Number(v) || 0));
      f[k] = field;
      field.s.forEach(x => seen.add(x));
      if (vocabFields.includes(k)) t.forEach((w, i) => { if (w.length > 1 && !STOP.has(w)) { vocab.set(w, (vocab.get(w) || 0) + 1); vocabStems.add(field.s[i]); } });
    }
    seen.forEach(x => df.set(x, (df.get(x) || 0) + 1));
    docs.push({ item, f });
  }
  const N = docs.length;
  return { docs, df, vocab, vocabStems, vocabList: [...vocab.keys()], N, weights, maxIdf: Math.log(2 * N + 2) || 1 };
}
const idfOf = (idx, st) => { const d = idx.df.get(st) || 0; return Math.log(1 + (idx.N - d + 0.5) / (d + 0.5)); };

const kwList = p => (Array.isArray(p.searchTerms) ? p.searchTerms : String(p.searchTerms || "").split(","));
export function buildProductIndex(products) {
  const idx = makeIndex(products, p => ({ name: p.name, kw: kwList(p), brand: p.brand, cat: p.category, desc: p.description, unit: p.unit }), PRODUCT_WEIGHTS, ["name", "kw", "brand", "cat"]);
  idx.categories = [...products.reduce((m, p) => p.category ? m.set(p.category, (m.get(p.category) || 0) + 1) : m, new Map())].sort((a, b) => b[1] - a[1]).map(x => x[0]);
  return idx;
}

/* ------------------------------------------------------------------ reading the query */

const NUM = "(\\d+(?:\\.\\d+)?)(k|m)?(?![a-z0-9.])";
const toNum = (n, s) => Number(n) * (s === "k" ? 1e3 : s === "m" ? 1e6 : 1);
const RE_MAX = new RegExp("\\b(?:under|below|less than|cheaper than|lower than|maximum|max|upto|up to|not more than|within|budget|at most)\\s+" + NUM);
const RE_MIN = new RegExp("\\b(?:over|above|more than|greater than|minimum|min|at least|starting from|starting at|from)\\s+" + NUM);
const RE_BETWEEN = new RegExp("\\bbetween\\s+" + NUM + "\\s+and\\s+" + NUM);

export function parseQuery(raw, { digitsHard = false } = {}) {
  let src = String(raw ?? ""), exclude = [];
  src = src.replace(/(^|\s)-([^\s-][^\s]*)/g, (_, sp, w) => { exclude.push(fold(w)); return sp; });
  let t = fold(src), price = null, sort = "", inStock = false, notes = [];
  const setPrice = (lo, hi) => { price = { min: lo ?? price?.min ?? null, max: hi ?? price?.max ?? null }; };
  t = t.replace(RE_BETWEEN, (m, a, ak, b, bk) => { const x = toNum(a, ak), y = toNum(b, bk); if (Math.min(x, y) < 50) return m; setPrice(Math.min(x, y), Math.max(x, y)); return " "; });
  t = t.replace(RE_MAX, (m, n, s) => { const v = toNum(n, s); if (v < 50) return m; setPrice(null, v); return " "; });
  t = t.replace(RE_MIN, (m, n, s) => { const v = toNum(n, s); if (v < 50) return m; setPrice(v, null); return " "; });
  t = t.replace(/\b(?:not|without|except|excluding)\s+([a-z0-9]+)/g, (_, w) => { exclude.push(w); return " "; });
  t = t.replace(/\b(cheapest|cheaper|cheap|affordable|lowest price)\b/g, () => { sort = "price"; return " "; });
  t = t.replace(/\b(deals?|discounts?|offers?|promos?|promotions?|bargains?|best price|price drops?)\b/g, () => { sort = sort || "saving"; return " "; });
  t = t.replace(/\b(in stock|instock|available)\b/g, () => { inStock = true; return " "; });
  t = t.replace(/\b(newest|latest|new arrivals?|just arrived|recently added)\b/g, () => { sort = sort || "new"; return " "; });
  t = t.replace(/\s+/g, " ").trim();
  let tokens = words(t);
  const kept = tokens.filter(w => !STOP.has(w));
  if (kept.length) tokens = kept;
  else if (tokens.every(w => STOP.has(w))) tokens = [];
  return { tokens, text: tokens.join(" "), price, sort, inStock, exclude: exclude.filter(Boolean), digitsHard };
}

function makeQtok(idx, raw, last, digitsHard) {
  const st = stem(raw), pure = /^\d+$/.test(raw), q = { raw, stem: st, snd: sound(raw), pure, num: hasDigit(raw), last };
  q.known = idx.vocab.has(raw) || idx.vocabStems.has(st) || (last && raw.length >= 2 && idx.vocabList.some(v => v.startsWith(raw)));
  q.soft = q.num && !(digitsHard && pure && raw.length >= 4);
  return q;
}

function buildConcepts(idx, parsed) {
  const toks = parsed.tokens, stems = toks.map(stem), out = [];
  for (let i = 0; i < toks.length;) {
    let used = 0, groups = [];
    for (let n = Math.min(3, toks.length - i); n >= 1 && !used; n--) {
      const key = stems.slice(i, i + n).join(" "), g = SYN.get(key) || (n === 1 ? SYN.get(stems[i]) : null);
      if (g) { used = n; groups = g; }
    }
    used = used || 1;
    const orig = toks.slice(i, i + used).map((w, j) => makeQtok(idx, w, i + j === toks.length - 1, parsed.digitsHard));
    const selfKey = stems.slice(i, i + used).join(" ");
    const alts = [];
    groups.forEach(gi => GROUPS[gi].forEach((m, mi) => {
      const ph = GROUP_PHRASES[gi][mi];
      if (ph.map(x => x.stem).join(" ") !== selfKey && !alts.some(a => a.map(x => x.stem).join(" ") === ph.map(x => x.stem).join(" "))) alts.push(ph);
    }));
    const soft = orig.length === 1 && orig[0].soft;
    const known = orig.map(q => idfOf(idx, q.stem)), idf = Math.max(...known.map(x => (x > 0 ? x : idfOf(idx, "\u0000"))));
    out.push({ orig, alts, soft, w: 0.6 + 0.8 * Math.min(1, idf / idx.maxIdf) });
    i += used;
  }
  return out;
}

/* ------------------------------------------------------------------ matching */

function tokenMatch(f, q) {
  if (!f.t.length && !f.digits) return 0;
  if (f.digits) {
    if (!q.pure || q.raw.length < 3) return 0;
    const qd = q.raw.length >= 10 ? normPhone(q.raw) : q.raw;
    if (f.digits === qd) return 1;
    return f.digits.length === 10 ? (f.digits.endsWith(qd) ? 0.95 : f.digits.includes(qd) && qd.length >= 4 ? 0.8 : 0) : (f.digits.startsWith(qd) && qd.length >= 3 ? 0.4 : 0);
  }
  let best = 0;
  for (let i = 0; i < f.t.length && best < 1; i++) {
    const w = f.t[i];
    if (w === q.raw) { best = 1; break; }
    if (f.s[i] === q.stem) best = Math.max(best, 0.93);
  }
  if (best >= 0.93) return best;
  const L = q.raw.length;
  if (L >= 2) for (const w of f.t) {                       // prefix: the shopper is still typing, or abbreviating
    if (w.length > L && w.startsWith(q.raw) && (!q.pure || !/\d/.test(w[L]))) {
      best = Math.max(best, (q.last ? 0.86 : 0.74) * (0.6 + 0.4 * (L / w.length)));
    }
  }
  if (best >= 0.7) return best;
  if (L >= 4 && !q.pure) {
    for (const w of f.t) if (w.length > L && w.includes(q.raw)) best = Math.max(best, 0.5);    // "cola" inside "cocacola"
    if (L >= 5 && f.sq.includes(q.raw)) best = Math.max(best, 0.72);                           // "cocacola" vs "coca cola"
  }
  if (q.num || q.known) return best;                       // a real word was typed: do not guess spellings
  if (q.snd) for (const sn of f.snd) if (sn && sn === q.snd) { best = Math.max(best, 0.64); break; }
  for (let i = 0; i < f.t.length; i++) {
    const d = closeEnough(q.raw, f.t[i]) || closeEnough(q.stem, f.s[i]);
    if (d) best = Math.max(best, d === 1 ? 0.8 : 0.64);
  }
  return best;
}

function matchPhrase(f, toks) {
  if (toks.length === 1) return tokenMatch(f, toks[0]);
  let sum = 0, hit = 0;
  for (const q of toks) { const m = tokenMatch(f, q); if (m > 0) { sum += m; hit++; } }
  if (!hit) return 0;
  let m = (sum / toks.length) * (hit / toks.length) ** 2;
  if (hit === toks.length) {                                // all words present: reward them sitting together, in order
    const pos = toks.map(q => f.t.findIndex((w, i) => w === q.raw || f.s[i] === q.stem));
    if (pos.every((p, i) => p >= 0 && (i === 0 || p === pos[i - 1] + 1))) m = Math.min(1, m * 1.08);
  }
  return m;
}
function matchAlt(f, alt) {
  const have = alt.every(a => f.t.includes(a.raw) || f.s.includes(a.stem));
  if (have) return 0.7;
  if (alt.length > 1 && f.sq.includes(alt.map(a => a.raw).join(""))) return 0.62;
  return 0;
}

function conceptScore(doc, c, weights) {
  let best = 0, second = 0, bestM = 0;
  for (const k in weights) {
    const f = doc.f[k];
    let m = matchPhrase(f, c.orig);
    for (const a of c.alts) { const x = matchAlt(f, a); if (x > m) m = x; if (m >= 0.7) break; }
    if (m <= 0) continue;
    if (m > bestM) bestM = m;
    const sc = m * weights[k];
    if (sc > best) { second = best; best = sc; } else if (sc > second) second = sc;
  }
  return { best, second, strong: bestM >= 0.45 };    // one word of a two-word phrase ("powder" in "washing powder") is not a real match
}

function rankDocs(idx, parsed, concepts, opts, extra) {
  const hard = concepts.filter(c => !c.soft), W = idx.weights;
  const exclQ = parsed.exclude.map(w => ({ raw: w, stem: stem(w) }));
  const queryText = parsed.text, rows = [];
  for (const doc of idx.docs) {
    if (extra.reject && extra.reject(doc.item)) continue;
    if (exclQ.length && exclQ.some(q => ["name", "kw", "brand", "cat", "items"].some(k => doc.f[k] && (doc.f[k].t.includes(q.raw) || doc.f[k].s.includes(q.stem))))) continue;
    let score = 0, matched = 0;
    for (const c of concepts) {
      const { best, second, strong } = conceptScore(doc, c, W), s = (best + 0.2 * second) * c.w;
      if (c.soft) { score += s * 0.5; continue; }
      if (best > 0) { if (strong) matched++; score += s; }
    }
    if (hard.length) {
      if (!matched) continue;
      if (matched < hard.length) score *= 0.6 * (matched / hard.length) ** 2;
    } else if (concepts.length) {
      if (score <= 0) continue;                              // only size-like words typed: must match something
    }
    const nameF = doc.f.name;
    if (nameF && queryText) {
      const nm = nameF.text;
      if (nm === queryText) score *= 1.6; else if (nm.startsWith(queryText)) score *= 1.15;
      if (hard.length > 1 && hard.every(c => c.orig.length >= 1) && nm.includes(hard.map(c => c.orig.map(q => q.raw).join(" ")).join(" "))) score *= 1.25;
      score += 1.5 / (1 + nameF.t.length);
    }
    if (extra.adjust) score = extra.adjust(doc.item, score);
    rows.push({ item: doc.item, score, partial: hard.length > 0 && matched < hard.length });
  }
  return rows;
}

/* ------------------------------------------------------------------ products: search */

const basePrice = p => (p.tiers && p.tiers[0] ? Number(p.tiers[0].price) || 0 : 0);
const saving = p => { const t = p.tiers || []; return t.length > 1 && t[0].price > 0 ? 1 - t[t.length - 1].price / t[0].price : 0; };

function bestCorrection(idx, q) {
  let best = null;
  for (const [w, n] of idx.vocab) {
    if (w.length < 3 || hasDigit(w)) continue;
    let d = closeEnough(q.raw, w);
    if (!d && q.snd && sound(w) === q.snd) d = 1.5;
    if (!d) continue;
    if (!best || d < best.d || (d === best.d && n > best.n)) best = { w, d, n };
  }
  return best && best.w;
}

export function searchProducts(idx, raw, opts = {}) {
  const parsed = parseQuery(raw);
  const concepts = buildConcepts(idx, parsed);
  const filt = p => {
    if (parsed.inStock && p.inStock === false) return true;
    const b = basePrice(p);
    if (parsed.price && ((parsed.price.min != null && b < parsed.price.min) || (parsed.price.max != null && b > parsed.price.max))) return true;
    if (opts.category && opts.category !== "All" && p.category !== opts.category) return true;
    return false;
  };
  let rows;
  if (!concepts.length) rows = idx.docs.map((d, i) => ({ item: d.item, score: 1 - i * 1e-6, partial: false })).filter(r => !filt(r.item));
  else {
    rows = rankDocs(idx, parsed, concepts, opts, {
      reject: filt,
      adjust: (p, s) => {
        if (p.inStock === false) s *= 0.8;
        if (opts.boost) s *= 1 + 0.4 * Math.min(1, opts.boost(p) || 0);
        return s;
      }
    });
  }
  const full = rows.filter(r => !r.partial), partialRows = rows.filter(r => r.partial);
  const useRows = full.length ? full : partialRows;
  const order = {
    price: (a, b) => basePrice(a.item) - basePrice(b.item) || b.score - a.score,
    saving: (a, b) => saving(b.item) - saving(a.item) || b.score - a.score,
    new: (a, b) => ((b.item.createdAt?.seconds || 0) - (a.item.createdAt?.seconds || 0)) || b.score - a.score
  }[parsed.sort] || ((a, b) => b.score - a.score);
  useRows.sort(order);
  const corrections = [];
  if (useRows.length) for (const c of concepts) {
    if (c.soft || c.orig.length !== 1) continue;
    const q = c.orig[0];
    if (!q.known && !q.num && q.raw.length >= 4) { const to = bestCorrection(idx, q); if (to && to !== q.raw) corrections.push({ from: q.raw, to }); }
  }
  return {
    items: useRows.map(r => r.item).slice(0, opts.limit || 1e9),
    total: useRows.length,
    closest: !full.length && partialRows.length > 0,
    parsed, corrections,
    didYouMean: !useRows.length ? concepts.filter(c => !c.soft && c.orig.length === 1 && !c.orig[0].known).map(c => bestCorrection(idx, c.orig[0])).filter(Boolean)[0] || "" : ""
  };
}

/* ------------------------------------------------------------------ products: as-you-type suggestions */

export function suggestProducts(idx, raw, { recent = [], limit = 7, boost } = {}) {
  const folded = fold(raw), out = [], seen = new Set();
  const add = s => { const k = s.kind + "|" + (s.id || s.text); if (!seen.has(k)) { seen.add(k); out.push(s); } };
  if (!folded) {
    recent.slice(0, 4).forEach(r => add({ kind: "recent", text: r }));
    idx.categories.slice(0, 4).forEach(c => add({ kind: "category", text: c }));
    return out.slice(0, limit);
  }
  recent.filter(r => fold(r).startsWith(folded) && fold(r) !== folded).slice(0, 2).forEach(r => add({ kind: "recent", text: r }));
  const res = searchProducts(idx, raw, { limit: 4, boost });
  if (!res.closest) res.items.forEach(p => add({ kind: "product", id: p.id, text: p.name, sub: p.category || "" }));
  const toks = words(folded), last = toks[toks.length - 1], head = toks.slice(0, -1).join(" ");
  if (last && last.length >= 2) {
    idx.categories.filter(c => words(fold(c)).some(w => w.startsWith(last)) || fold(c) === folded).slice(0, 2).forEach(c => add({ kind: "category", text: c }));
    [...idx.vocab].filter(([w]) => w.length > last.length && w.startsWith(last) && !hasDigit(w) && stem(w) !== stem(last) && !recent.some(r => fold(r) === (head ? head + " " : "") + w) && !out.some(o => o.kind === "product" && words(fold(o.text)).includes(w) && fold(o.text).startsWith(w))).sort((a, b) => b[1] - a[1] || a[0].length - b[0].length).slice(0, 3)
      .forEach(([w]) => add({ kind: "term", text: (head ? head + " " : "") + w }));
  }
  if (!res.total && res.didYouMean) add({ kind: "term", text: (head ? head + " " : "") + res.didYouMean, hint: "Did you mean" });
  return out.slice(0, limit);
}

/* ------------------------------------------------------------------ admin: keyword ideas for a product */

export function productKeywordIdeas(p) {
  const name = fold(p.name), cat = fold(p.category), have = new Set([...words(name), ...kwList(p).map(fold)]);
  const ideas = new Map();
  const put = (s, why) => { s = fold(s); if (s && !have.has(s) && !name.includes(s) && !ideas.has(s)) ideas.set(s, why); };
  const keys = new Set([...words(name).map(stem), words(name).map(stem).join(" "), ...words(cat).map(stem), words(cat).map(stem).join(" ")]);
  words(name).map(stem).forEach((w, i, a) => { if (i < a.length - 1) keys.add(a[i] + " " + a[i + 1]); });
  for (const k of keys) (SYN.get(k) || []).forEach(gi => GROUPS[gi].forEach(m => put(m, "related")));
  const size = name.match(/(\d+(?:\.\d+)?)(kg|g|l|cl|ml)\b/);
  if (size) { put(size[1] + " " + size[2], "size"); const full = { kg: "kilo", l: "litre", cl: "cl", ml: "ml", g: "gram" }[size[2]]; if (full) put(size[1] + " " + full, "size"); }
  words(name).forEach(w => { if (w.length > 3 && !hasDigit(w) && !STOP.has(w)) { const pl = w.endsWith("s") ? stem(w) : w + "s"; put(pl, "plural"); } });
  return [...ideas.keys()].slice(0, 24);
}

/* ------------------------------------------------------------------ admin: orders */

const STATUS = { new: "new", pending: "new", confirmed: "confirmed", delivered: "delivered", completed: "delivered", cancelled: "cancelled", canceled: "cancelled" };
const when = o => (o.createdAt && o.createdAt.toDate ? o.createdAt.toDate() : null);

export function buildOrderIndex(orders) {      // orders: [{ id, ...orderData }]
  return makeIndex(orders, o => ({
    code: o.trackingCode || o.id, name: o.name, phone: o.phone, total: o.total, items: (o.items || []).map(i => i.name),
    email: o.email, address: o.address, status: o.status
  }), ORDER_WEIGHTS, ["name", "items", "email"]);
}

export function searchOrders(idx, raw) {
  const parsed = parseQuery(raw, { digitsHard: true });
  let tokens = parsed.tokens, status = null, from = null, guest = null;
  const day = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const now = new Date(), today = day(now);
  tokens = tokens.filter(w => {
    if (STATUS[w]) { status = STATUS[w]; return false; }
    if (w === "today") { from = [today, null]; return false; }
    if (w === "yesterday") { const y = new Date(today); y.setDate(y.getDate() - 1); from = [y, today]; return false; }
    if (w === "week") { const s = new Date(today); s.setDate(s.getDate() - 6); from = [s, null]; return false; }
    if (w === "month") { from = [new Date(now.getFullYear(), now.getMonth(), 1), null]; return false; }
    if (w === "guest" || w === "guests") { guest = true; return false; }
    if (["member", "members", "registered", "account"].includes(w)) { guest = false; return false; }
    return w !== "this" && w !== "order" && w !== "orders";
  });
  const merged = [];                                    // "+234 803 123 4567" arrives as separate number words: join them
  for (const w of tokens) { if (/^\d+$/.test(w) && merged.length && /^\d+$/.test(merged[merged.length - 1]) && merged[merged.length - 1].length + w.length <= 13) merged[merged.length - 1] += w; else merged.push(w); }
  const p2 = { ...parsed, tokens: merged, text: merged.join(" ") };
  const concepts = buildConcepts(idx, p2);
  const reject = o => {
    if (status && o.status !== status) return true;
    if (guest === true && o.email) return true;
    if (guest === false && !o.email) return true;
    if (from) { const d = when(o); if (!d || d < from[0] || (from[1] && d >= from[1])) return true; }
    if (parsed.price && ((parsed.price.min != null && o.total < parsed.price.min) || (parsed.price.max != null && o.total > parsed.price.max))) return true;
    return false;
  };
  const newest = (a, b) => (when(b.item)?.getTime() || 0) - (when(a.item)?.getTime() || 0);
  let rows = concepts.length ? rankDocs(idx, p2, concepts, {}, { reject }) : idx.docs.map(d => ({ item: d.item, score: 1, partial: false })).filter(r => !reject(r.item));
  const full = rows.filter(r => !r.partial);
  rows = (full.length ? full : rows).sort((a, b) => (concepts.length ? b.score - a.score : 0) || newest(a, b));
  return { items: rows.map(r => r.item), closest: !full.length && rows.length > 0, filters: { status, price: parsed.price, today: !!from, guest } };
}
