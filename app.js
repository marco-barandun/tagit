// tagit lite: name photos from a taxonomy, export copies into folders.
// Caption, keywords and search follow ../web/spec (one taxon per photo).

// ---- names ------------------------------------------------------------------
const clean = s => String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 200);
const fold = s => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const RANKS = ["order", "class", "phylum", "kingdom"];              // written as keywords above the family

// "Abies alba Mill." -> "Abies alba". Keeps hybrids and "subsp.", "var." or "f." with their epithet.
function cleanName(s) {
  const w = clean(s).split(/\s+/), epithet = x => /^[a-zß-ſ-]+$/.test(x || "");
  if (!/^×?[A-Z][a-zß-ſ-]+$/.test(w[0] || "")) return "";
  const out = [w[0]];
  let i = 1;
  if (w[i] === "×" && epithet(w[i + 1])) { out.push("×", w[i + 1]); i += 2; }
  else if (epithet(w[i]) || (w[i]?.[0] === "×" && epithet(w[i].slice(1)))) out.push(w[i++]);
  else return out[0];
  if (["subsp.", "ssp.", "var.", "f."].includes(w[i]) && epithet(w[i + 1])) out.push(w[i] === "ssp." ? "subsp." : w[i], w[i + 1]);
  return out.join(" ");
}

// Comma, semicolon or tab separated, with quotes.
function parseCsv(text) {
  text = text.replace(/^﻿/, "");
  const first = text.slice(0, (text.indexOf("\n") + 1) || undefined);
  const sep = [",", ";", "\t"].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === sep) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

// Rows of a table -> taxa. The header row is found by its names (English, German, French, Italian), so
// files such as Info Flora's checklist or info fauna's Fauna Indicativa tables are read as they come.
const HEAD = {
  taxon: ["taxon", "taxonname", "taxon name", "nom du taxon", "nome del taxon", "scientific name", "scientificname", "canonicalname", "species", "name"],
  genus: ["genus", "gattung", "genre", "genere"],
  epithet: ["specificepithet", "epithet", "art", "art/aggregat", "espèce", "espece", "specie", "species"],
  family: ["family", "familie", "famille", "famiglia"],
  order: ["order", "ordnung", "ordre", "ordine"],
  class: ["class", "klasse", "classe"],
  phylum: ["phylum", "stamm"],
  kingdom: ["kingdom", "reich", "règne", "regno"],
};
const HEADER_WORDS = new Set(Object.values(HEAD).flat());
function tableToTaxa(rows, strict) {
  let h = -1, col = null;
  for (let r = 0; r < Math.min(rows.length, 30) && !col; r++) {
    const cells = rows[r].map(c => clean(c).toLowerCase());
    const c = Object.fromEntries(Object.entries(HEAD).map(([k, names]) => [k, names.map(n => cells.indexOf(n)).find(i => i >= 0) ?? -1]));
    if (c.genus >= 0 && c.epithet >= 0 && c.genus !== c.epithet) col = { ...c, taxon: -1 };
    else if (c.taxon >= 0) col = { ...c, genus: -1, epithet: -1 };
    h = r;
  }
  if (!col) {
    if (strict) return [];
    h = 0; col = { taxon: 0, genus: -1, epithet: -1, family: -1, order: -1, class: -1, phylum: -1, kingdom: -1 };
  }
  const seen = new Map();
  for (const r of rows.slice(h + 1)) {
    const get = k => col[k] >= 0 ? clean(r[col[k]]) : "";
    if (["taxon", "genus", "family"].some(k => HEADER_WORDS.has(get(k).toLowerCase()))) continue;     // a second header line
    if (col.genus >= 0 && !get("epithet")) continue;
    const name = cleanName(col.genus >= 0 ? get("genus") + " " + get("epithet") : get("taxon"));
    if (!name || seen.has(name)) continue;
    const word = k => get(k).split(/\s/)[0].replace(/[,"]/g, "");
    seen.set(name, { name, family: word("family"), ...Object.fromEntries(RANKS.map(k => [k, word(k)])) });
  }
  return [...seen.values()];
}
// The form a list is cached in: written by listCsv, so reading it back is a plain split (200 000 names in a blink).
const readList = text => text.split("\n").slice(1).map(line => {
  const [name, family = "", ...ranks] = line.split(",");
  return { name, family, ...Object.fromEntries(RANKS.map((k, i) => [k, ranks[i] || ""])), key: fold(name) };
});
const listCsv = taxa => ["taxon,family," + RANKS.join(","), ...taxa.map(t => [t.name, t.family, ...RANKS.map(k => t[k])]
  .map(v => String(v || "").replace(/[,"\n]/g, " ")).join(","))].join("\n");

// ---- xlsx: unzipped with the browser's own inflate, cells read from the sheet XML ----------------
async function unzip(buffer, wanted, cap = 64 << 20) {
  const u8 = new Uint8Array(buffer), d = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), out = new Map();
  let e = u8.length - 22;
  while (e >= 0 && d.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error("this is not an Excel (.xlsx) file");
  for (let p = d.getUint32(e + 16, true), n = d.getUint16(e + 10, true); n--;) {
    if (d.getUint32(p, true) !== 0x02014b50) throw new Error("the file is damaged");
    const method = d.getUint16(p + 10, true), size = d.getUint32(p + 20, true), nameLength = d.getUint16(p + 28, true);
    const local = d.getUint32(p + 42, true), name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nameLength));
    p += 46 + nameLength + d.getUint16(p + 30, true) + d.getUint16(p + 32, true);
    if (!wanted(name)) continue;
    const start = local + 30 + d.getUint16(local + 26, true) + d.getUint16(local + 28, true);
    let bytes = u8.subarray(start, start + size);
    if (method === 8) {
      const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader(), parts = [];
      for (let total = 0; ;) {
        const { done, value } = await reader.read();
        if (done) break;
        if ((total += value.length) > cap) { reader.cancel(); throw new Error("the file is too large"); }
        parts.push(value);
      }
      bytes = cat(parts);
    } else if (method !== 0) throw new Error("the file uses an unknown compression");
    out.set(name, new TextDecoder().decode(bytes));
  }
  return out;
}
const unxml = s => s.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[\da-f]+);/gi, (_, e) => {
  const named = { lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" }[e.toLowerCase()];
  if (named) return named;
  const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : +e.slice(1);
  return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : "";
});
const runs = xml => [...xml.matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)].map(t => t[1]).join("");
// -> one array of rows (arrays of strings) per worksheet, in workbook order
async function readXlsx(buffer) {
  const f = await unzip(buffer, n => /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(n));
  const shared = [...(f.get("xl/sharedStrings.xml") || "").matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => unxml(runs(m[1])));
  const attr = (tag, a) => tag.match(new RegExp(`\\s${a}="([^"]*)"`))?.[1];
  const rels = Object.fromEntries([...(f.get("xl/_rels/workbook.xml.rels") || "").matchAll(/<Relationship\b[^>]*>/g)]
    .map(m => [attr(m[0], "Id"), attr(m[0], "Target")]));
  return [...(f.get("xl/workbook.xml") || "").matchAll(/<sheet\b[^>]*>/g)].map(m => {
    const xml = f.get("xl/" + (rels[attr(m[0], "r:id")] || "").replace(/^\/?(xl\/)?/, "")) || "";
    return [...xml.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)].map(r => {
      const row = [];
      for (const c of (r[1] || "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = attr(c[1], "r")?.match(/^[A-Z]+/)?.[0], type = attr(c[1], "t"), inner = c[2] || "";
        const raw = type === "inlineStr" ? runs(inner) : inner.match(/<v>([^<]*)<\/v>/)?.[1] ?? "";
        row[ref ? [...ref].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1 : row.length] = type === "s" ? shared[+raw] ?? "" : unxml(raw);
      }
      return Array.from(row, v => v ?? "");
    });
  });
}

// ---- coordinate list: keywords from the point a photo was taken at ---------------
// "47.3769", "47,3769", "2'600'000", "47.37° N"; a trailing S or W makes it negative.
function coordNumber(v) {
  let s = clean(v).replace(/[°\s'’]/g, "");
  const negative = /[SW]$/i.test(s);
  s = s.replace(/[NSEW]$/i, "");
  s = s.includes(",") && s.includes(".") ? s.replace(/,/g, "") : s.replace(",", ".");
  if (!/^[-+]?\d*\.?\d+(e[-+]?\d+)?$/i.test(s)) return null;
  return negative ? -Math.abs(+s) : +s;
}
// swisstopo's approximate formulas, accurate to about a metre.
function lv95ToWgs84(east, north) {
  const y = (east - 2600000) / 1e6, x = (north - 1200000) / 1e6;
  const lon = 2.6779094 + 4.728982 * y + 0.791484 * y * x + 0.1306 * y * x * x - 0.0436 * y * y * y;
  const lat = 16.9023892 + 3.238272 * x - 0.270978 * y * y - 0.002528 * x * x - 0.0447 * y * y * x - 0.0140 * x * x * x;
  return { lat: lat * 100 / 36, lon: lon * 100 / 36 };
}
// x = longitude or easting, y = latitude or northing: WGS84 degrees, Swiss LV95 or LV03, told apart by their ranges.
function toWgs84(x, y) {
  if (x == null || y == null) return null;
  if (Math.abs(y) <= 90 && Math.abs(x) <= 180) return { lat: y, lon: x };
  if (x > 2400000 && x < 2900000 && y > 1000000 && y < 1350000) return lv95ToWgs84(x, y);
  if (x > 400000 && x < 900000 && y > 0 && y < 350000) return lv95ToWgs84(x + 2000000, y + 1000000);
  return x < y ? toWgs84(y, x) : null;                              // Swiss tables often call the easting "Y"
}
const COORD_HEAD = {
  y: ["lat", "latitude", "decimallatitude", "y", "north", "northing", "n", "coord_y", "y_coord", "breite"],
  x: ["lon", "lng", "long", "longitude", "decimallongitude", "x", "east", "easting", "e", "coord_x", "x_coord", "länge", "laenge"],
  label: ["plot", "plot_id", "plotid", "id_plot", "site", "site_id", "siteid", "id_site", "idsite", "site_code", "name", "id", "code", "label", "station", "releve", "relevé", "aufnahme"],
  date: ["date", "datum", "eventdate", "observed_on", "survey_date", "visit_date"],
};
const guessCoordColumns = header => {
  const h = header.map(c => clean(c).toLowerCase().replace(/[\s.-]+/g, "_"));
  return Object.fromEntries(Object.entries(COORD_HEAD).map(([k, names]) => [k, names.map(n => h.indexOf(n)).find(i => i >= 0) ?? -1]));
};
// Same rule as the web app's keyword groups: "Habitat type" -> "habitat-type".
const keywordPrefix = s => clean(s).toLowerCase().replace(/[\s:]+/g, "-").replace(/[^a-z0-9_-]/g, "").replace(/^-|-$/g, "");
// "2026-05-03", "3.5.2026", "3/5/2026" (day first) or an Excel serial number -> "2026-05-03", or null.
function parseDay(v) {
  const s = clean(v), iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?!\d)/), eu = s.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})(?!\d)/);
  const [y, m, d] = iso ? iso.slice(1).map(Number) : eu ? eu.slice(1).map(Number).reverse()
    : /^[2-7]\d{4}(\.\d+)?$/.test(s) ? [1899, 12, 30 + Math.floor(+s)] : [];
  const t = new Date(Date.UTC(y, m - 1, d));
  return isNaN(t) || (iso || eu) && t.getUTCDate() !== d ? null : t.toISOString().slice(0, 10);
}
// rows[0] is the header; x, y, label and date are column numbers (-1: none), cols the columns written as
// "prefix:value". Matching by name needs no coordinates. -> { points, bad: rows that cannot be used }
function toPoints(rows, { by = "gps", x, y, label = -1, date = -1, cols }) {
  const points = [];
  let bad = 0;
  for (const r of rows.slice(1)) {
    if (!r.some(c => clean(c))) continue;
    const ll = by === "gps" ? toWgs84(coordNumber(r[x]), coordNumber(r[y])) : {}, code = clean(r[label]).toLowerCase();
    if (!ll || (by === "name" && !code)) { bad++; continue; }
    const keywords = cols.map(i => [keywordPrefix(rows[0][i]), clean(r[i]).replace(/\s+/g, " ")])
      .filter(([, v]) => v).map(([p, v]) => p ? `${p}:${v}` : v);
    points.push({ ...ll, code, day: parseDay(r[date]), keywords, says: keywords.join("|").toLowerCase() });
  }
  return { points, bad };
}
function haversineM(lat1, lon1, lat2, lon2) {
  const rad = Math.PI / 180, a = Math.sin((lat2 - lat1) * rad / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin((lon2 - lon1) * rad / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(a)));
}
// Index of the first item whose value(item) is at least v; items sorted by it.
function lowerBound(items, v, value) {
  let lo = 0, hi = items.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (value(items[mid]) < v) lo = mid + 1; else hi = mid; }
  return lo;
}
// Is `code` in `name` as a whole, not as part of a longer one? "fle001" is in "FLE001_2024.jpg", not in "FLE0012.jpg".
function nameHas(name, code) {
  const kind = c => !c ? "" : /\d/.test(c) ? "d" : /\p{L}/u.test(c) ? "l" : "", n = name.toLowerCase();
  const first = kind(code[0]), last = kind(code.at(-1));
  for (let i = n.indexOf(code); code && i >= 0; i = n.indexOf(code, i + 1))
    if ((!first || kind(n[i - 1]) !== first) && (!last || kind(n[i + code.length]) !== last)) return true;
  return false;
}
// Same rules as the web app's coordinate list. photos: [{ name, datetime, lat, lon }] -> per photo null or
// { point, d, rival, timed }. by "gps": the nearest point within `dist` metres; rival: one with other keywords is within
// reach too. by "name": the point whose name is in the file name; with a rival, point is null. `days`: a dated point
// takes only photos of that day, give or take so many. `gap`: a photo without GPS gets the point of the located photos
// just before and just after it, when both went to the same one and are at most so many minutes away.
function matchPoints(photos, points, { by = "gps", dist = 25, days = 0, gap = 0 } = {}) {
  const usable = (q, p) => !q.day || (p.datetime && Math.abs(Date.parse(q.day) - Date.parse(p.datetime.slice(0, 10))) <= days * 864e5);
  const isRival = (q, best) => q.says !== best.says;
  if (by === "name") return photos.map(p => {
    const name = p.name.toLowerCase();
    let hits = points.filter(q => name.includes(q.code) && nameHas(name, q.code) && usable(q, p));
    hits = hits.filter(q => !hits.some(o => o.code.length > q.code.length && o.code.includes(q.code)));    // "A1-2" beats "A1"
    if (!hits.length) return null;
    const rival = hits.some(q => isRival(q, hits[0]));
    return { point: rival ? null : hits[0], rival };
  });
  const north = points.slice().sort((a, b) => a.lat - b.lat), reach = dist / 111000, latOf = q => q.lat;    // a degree is over 111 km
  const found = photos.map(p => {
    if (p.lat == null) return null;
    let best = null;
    const near = [];
    for (let i = lowerBound(north, p.lat - reach, latOf); i < north.length && north[i].lat <= p.lat + reach; i++) {
      const d = haversineM(p.lat, p.lon, north[i].lat, north[i].lon);
      if (d > dist || !usable(north[i], p)) continue;
      near.push(north[i]);
      if (!best || d < best.d) best = { point: north[i], d };
    }
    return best && { ...best, rival: near.some(q => isRival(q, best.point)) };
  });
  if (!gap) return found;
  const time = p => Date.parse(p.datetime + "Z"), timeOf = o => o.t;
  const located = photos.map((p, i) => ({ t: p.lat == null ? NaN : time(p), m: found[i] })).filter(o => o.t === o.t).sort((a, b) => a.t - b.t);
  return photos.map((p, i) => {
    const t = p.lat == null ? time(p) : NaN;
    if (t !== t) return found[i];
    const k = lowerBound(located, t, timeOf), after = located[k], before = after?.t === t ? after : located[k - 1];
    if (!before?.m || !after?.m || isRival(before.m.point, after.m.point) || Math.max(t - before.t, after.t - t) > gap * 60000) return null;
    const { point } = t - before.t <= after.t - t ? before.m : after.m;
    return usable(point, p) ? { point, timed: true } : null;
  });
}

// A name matches when it contains the query, or each query word starts a later name word, in order.
function search(taxa, query, limit = 8) {
  const q = fold(query).trim().split(/\s+/).filter(Boolean), out = [];
  if (!q.length) return out;
  for (const t of taxa) {
    let ok = t.key.includes(q.join(" "));
    if (!ok) {
      const words = t.key.split(/\s+/);
      let i = 0;
      ok = q.every(w => { while (i < words.length && !words[i].startsWith(w)) i++; return i++ < words.length; });
    }
    if (ok && out.push(t) === limit) break;
  }
  return out;
}

// ChecklistBank text tree ("Family [family]" / "  Genus epithet Author, 1900 [species] {ID=123}") -> [[name, family]].
// Doubtful names ("?") are dropped; with `keep` (a Set of ids) only those species stay.
function parseTree(text, keep) {
  const rows = new Map();
  let family = "";
  for (const line of text.split("\n")) {
    const [, indent, doubt, label, rank, id] = line.match(/^(\s*)(\?)?(.+?) \[(family|species)\](?: \{ID=(\d+)\})?/) || [];
    if (!rank) continue;
    if (rank === "family") { family = label.split(" ")[0]; continue; }
    if (!indent) family = "";
    const w = label.split(" ");
    let i = w[1]?.startsWith("(") ? 2 : 1;                         // skip a subgenus
    const epithet = w[i] === "×" ? "× " + w[++i] : w[i];
    if (doubt || !/^[a-z×\u00df-\u017f]/.test(epithet || "") || (keep && !keep.has(+id))) continue;
    rows.set(clean(w[0] + " " + epithet).replace(/[,"]/g, " "), clean(family).replace(/[,"]/g, " "));
  }
  return [...rows].sort((a, b) => a[0].localeCompare(b[0]));
}

// tag: {name, family, order, class, phylum, kingdom, cf}, or null for "not a taxon"
const qualifier = cf => cf === "aff." ? "aff." : cf ? "cf." : "";
function caption(t) {
  if (!t) return "Indet.";
  const q = qualifier(t.cf), i = t.name.indexOf(" ");
  const n = !q ? t.name : i < 0 ? `${q} ${t.name}` : `${t.name.slice(0, i)} ${q}${t.name.slice(i)}`;
  return t.family && t.family !== t.name ? `${n} (${t.family})` : n;
}
// species, genus, family, order, class, phylum, kingdom, then `extra` (from a coordinate list), then the status
function keywords(t, extra = []) {
  const seen = new Set(), taxon = t ? [t.name, t.name.split(" ")[0], t.family, ...RANKS.map(k => t[k])] : [];
  return [...taxon, ...extra, t ? "tagit:tagged" : "tagit:nontaxa"]
    .filter(k => k && !seen.has(k.toLowerCase()) && seen.add(k.toLowerCase()));
}

// The broad group a name belongs to, for the usage counts; "unknown" without higher ranks (names typed freely).
const CLASS_GROUPS = { Aves: "birds", Mammalia: "mammals", Amphibia: "amphibians-reptiles", Reptilia: "amphibians-reptiles", Squamata: "amphibians-reptiles",
  Testudines: "amphibians-reptiles", Insecta: "insects", Arachnida: "arachnids" };
const groupOf = t => ({ Plantae: "plants", Fungi: "fungi", Animalia: CLASS_GROUPS[t.class] || "other-animals", "": "unknown" })[t.kingdom || ""] || "other";

// ---- JPEG metadata: XMP dc:description / dc:subject + IPTC caption / keywords ----
const te = new TextEncoder();
const cat = parts => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
};
const at = (u8, o, str) => [...str].every((c, i) => u8[o + i] === c.charCodeAt(0));
const seg = (marker, body) => cat([new Uint8Array([0xFF, marker, (body.length + 2) >> 8, (body.length + 2) & 255]), body]);
// What a photo without a name keeps: its own keywords, less those whose prefix ("plot:") gets a new value.
function mergeKeywords(old, add) {
  const prefix = k => k.includes(":") ? k.split(":")[0].toLowerCase() : "", ours = new Set(add.map(prefix).filter(Boolean)), seen = new Set();
  return [...old.filter(k => !ours.has(prefix(k))), ...add].filter(k => k && !seen.has(k.toLowerCase()) && seen.add(k.toLowerCase()));
}
const esc = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const XMP_ID = "http://ns.adobe.com/xap/1.0/\0", PS_ID = "Photoshop 3.0\0";

const xmpKeywords = xmp => [...(xmp.match(/<dc:subject[\s>][\s\S]*?<\/dc:subject>/)?.[0] || "").matchAll(/<rdf:li[^>]*>([^<]*)</g)].map(m => unxml(m[1]).trim());

// Keeps the rest of an existing XMP packet; only dc:subject and (unless cap is null) dc:description are replaced.
function buildXmp(old, cap, kws) {
  const ours = `<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/">` +
    (cap === null ? "" : `<dc:description><rdf:Alt><rdf:li xml:lang="x-default">${esc(cap)}</rdf:li></rdf:Alt></dc:description>`) +
    `<dc:subject><rdf:Bag>${kws.map(k => `<rdf:li>${esc(k)}</rdf:li>`).join("")}</rdf:Bag></dc:subject></rdf:Description>`;
  const replaced = cap === null ? "subject" : "description|subject";
  const x = old.replace(new RegExp(`<dc:(${replaced})\\s*/>`, "g"), "")
    .replace(new RegExp(`<dc:(${replaced})[\\s>][\\s\\S]*?</dc:\\1>`, "g"), "")
    .replace(/\s+(?=<\?xpacket end)/, "\n")
    .replace("</rdf:RDF>", () => ours + "</rdf:RDF>");               // a function, so "$&" in a name stays as typed
  if (x.includes(ours) && te.encode(x).length < 65000) return x;
  return `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/">` +
    `<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">${ours}</rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;
}

// Photoshop segment -> { others: the resources that are not IPTC, fields: [{ rec, n, data }] }
function readIptc(old) {
  const others = [], fields = [];
  for (let o = 0; old && o + 12 <= old.length && at(old, o, "8BIM");) {
    const id = old[o + 4] << 8 | old[o + 5];
    let q = o + 6 + ((old[o + 6] + 2) & ~1);                    // skip the padded resource name
    const size = (old[q] << 24 | old[q + 1] << 16 | old[q + 2] << 8 | old[q + 3]) >>> 0;
    const data = old.subarray(q + 4, q + 4 + size);
    q += 4 + size + (size & 1);
    if (id !== 0x0404) others.push(old.subarray(o, q));
    else for (let d = 0; d + 5 <= data.length && data[d] === 0x1C;) {
      const len = data[d + 3] << 8 | data[d + 4];
      if (len & 0x8000) break;
      fields.push({ rec: data[d + 1], n: data[d + 2], data: data.subarray(d + 5, d + 5 + len) });
      d += 5 + len;
    }
    o = q;
  }
  return { others, fields };
}
// Older software wrote IPTC in Latin-1; what is not valid UTF-8 is read as that.
const iptcText = b => { try { return new TextDecoder("utf-8", { fatal: true }).decode(b); } catch { return new TextDecoder("latin1").decode(b); } };

// Keeps other Photoshop resources and other IPTC fields; keywords (2:25) and (unless cap is null) the caption (2:120) are replaced.
function buildIptc({ others, fields }, cap, kws) {
  const field = (rec, n, b) => cat([new Uint8Array([0x1C, rec, n, b.length >> 8, b.length & 255]), b]);
  const kept = fields.filter(f => !(f.rec === 1 && f.n === 90) && !(f.rec === 2 && (f.n === 0 || f.n === 25 || (f.n === 120 && cap !== null))))
    .map(f => field(f.rec, f.n, f.rec === 2 && f.n < 200 ? te.encode(iptcText(f.data)) : f.data));
  const iim = cat([field(1, 90, te.encode("\x1b%G")), field(2, 0, new Uint8Array([0, 4])),                 // UTF-8, record version
    ...kept, ...(cap === null ? [] : [field(2, 120, te.encode(cap))]), ...kws.map(k => field(2, 25, te.encode(k)))]);
  const n = iim.length;
  const body = cat([te.encode(PS_ID), ...others,
    new Uint8Array([0x38, 0x42, 0x49, 0x4D, 4, 4, 0, 0, n >>> 24, n >> 16 & 255, n >> 8 & 255, n & 255]), iim, new Uint8Array(n & 1)]);
  return body.length > 65000 && (others.length || fields.length) ? buildIptc({ others: [], fields: [] }, cap, kws) : body;
}

// cap null: the photo has no name, so its caption stays and `kws` join the keywords it has.
function writeMeta(u8, cap, kws) {
  if (u8[0] !== 0xFF || u8[1] !== 0xD8) throw new Error("not a JPEG");
  const head = [], tail = [];
  let xmp = "", iptc = null, p = 2;
  while (p + 4 <= u8.length && u8[p] === 0xFF && ((u8[p + 1] >= 0xE0 && u8[p + 1] <= 0xEF) || u8[p + 1] === 0xFE)) {
    const m = u8[p + 1], len = u8[p + 2] << 8 | u8[p + 3], s = u8.subarray(p, p + 2 + len);
    if (m === 0xE1 && !xmp && at(u8, p + 4, XMP_ID)) xmp = new TextDecoder().decode(s.subarray(4 + XMP_ID.length));
    else if (m === 0xED && !iptc && at(u8, p + 4, PS_ID)) iptc = s.subarray(4 + PS_ID.length);
    else (m === 0xE0 || m === 0xE1 ? head : tail).push(s);
    p += 2 + len;
  }
  const old = readIptc(iptc);
  if (cap === null) kws = mergeKeywords([...xmpKeywords(xmp), ...old.fields.filter(f => f.rec === 2 && f.n === 25).map(f => iptcText(f.data))], kws);
  return cat([u8.subarray(0, 2), ...head, seg(0xE1, te.encode(XMP_ID + buildXmp(xmp, cap, kws))),
    seg(0xED, buildIptc(old, cap, kws)), ...tail, u8.subarray(p)]);
}

// ---- ZIP (stored, no compression: JPEGs do not shrink) -----------------------
const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n; });
const crc32 = u8 => { let c = ~0; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };
const le = fields => {                                            // [[value, bytes], ...] little-endian
  const b = new Uint8Array(fields.reduce((n, f) => n + f[1], 0)), d = new DataView(b.buffer);
  let o = 0;
  for (const [v, s] of fields) { s === 2 ? d.setUint16(o, v, true) : d.setUint32(o, v, true); o += s; }
  return b;
};
function zipper() {
  const parts = [], central = [];
  let off = 0;
  return {
    add(path, u8, date) {
      const name = te.encode(path);
      const info = [[20, 2], [0x800, 2], [0, 2],
        [date.getHours() << 11 | date.getMinutes() << 5 | date.getSeconds() >> 1, 2],
        [Math.max(0, date.getFullYear() - 1980) << 9 | (date.getMonth() + 1) << 5 | date.getDate(), 2],
        [crc32(u8), 4], [u8.length, 4], [u8.length, 4], [name.length, 2], [0, 2]];
      central.push(le([[0x02014b50, 4], [20, 2], ...info, [0, 2], [0, 2], [0, 2], [0, 4], [off, 4]]), name);
      parts.push(new Blob([le([[0x04034b50, 4], ...info]), name, u8]));
      off += 30 + name.length + u8.length;
      if (off > 0xFFFFFFF0 || central.length > 2 * 65535) throw new Error("too large for one ZIP (4 GB): export in batches");
    },
    blob() {
      const size = central.reduce((n, c) => n + c.length, 0), count = central.length / 2;
      return new Blob([...parts, ...central,
        le([[0x06054b50, 4], [0, 2], [0, 2], [count, 2], [count, 2], [size, 4], [off, 4], [0, 2]])], { type: "application/zip" });
    },
  };
}

// ---- export -----------------------------------------------------------------
const safe = s => s.replace(/[\/\\:*?"<>|\u0000-\u001f]/g, "-").replace(/^[. ]+|[. ]+$/g, "") || "unnamed";

const numbered = (path, i) => i < 2 ? path : path.replace(/(\.[^./]*)?$/, `_${i}$1`);        // a.jpg -> a_2.jpg

// tag undefined: keywords only, so the copy lies beside the folders, where tagit keeps what is not named yet
function outPath(tag, fileName, bySpecies, rename, used) {
  const dir = tag ? "_tagged/" + (bySpecies ? safe(tag.name) + "/" : "") : tag === null ? "_nontaxa/" : "";
  const first = dir + (tag && rename ? safe(tag.name).replace(/ /g, "_") + "_" : "") + safe(fileName);
  let path = first;
  for (let i = 2; used.has(path.toLowerCase()); i++) path = numbered(first, i);
  used.add(path.toLowerCase());
  return path;
}

// ---- EXIF: when and where the photo was taken ---------------------------------
function readExif(u8) {
  try {
    for (let p = 2; p + 4 <= u8.length && u8[p] === 0xFF && u8[p + 1] !== 0xDA;) {
      const len = u8[p + 2] << 8 | u8[p + 3];
      if (u8[p + 1] === 0xE1 && at(u8, p + 4, "Exif\0\0")) return parseTiff(u8.subarray(p + 10, p + 2 + len));
      p += 2 + len;
    }
  } catch {}
  return {};
}
function parseTiff(t) {
  const d = new DataView(t.buffer, t.byteOffset, t.byteLength), little = d.getUint16(0) === 0x4949;
  const u16 = o => d.getUint16(o, little), u32 = o => d.getUint32(o, little);
  const ifd = (o, each) => { for (let n = u16(o), i = 0; i < n; i++) each(u16(o + 2 + i * 12), u32(o + 6 + i * 12), o + 10 + i * 12); };
  const text = (count, v) => { const o = count > 4 ? u32(v) : v; return String.fromCharCode(...t.subarray(o, o + count)).replace(/\0.*$/, ""); };
  const degrees = v => [0, 8, 16].reduce((sum, k, i) => sum + u32(u32(v) + k) / (u32(u32(v) + k + 4) || 1) / 60 ** i, 0);
  let exif, gps, when, lat, lon, south, west;
  ifd(u32(4), (tag, n, v) => { if (tag === 0x8769) exif = u32(v); if (tag === 0x8825) gps = u32(v); if (tag === 0x0132) when = text(n, v); });
  if (exif) ifd(exif, (tag, n, v) => { if (tag === 0x9003) when = text(n, v); });
  if (gps) ifd(gps, (tag, n, v) => {
    if (tag === 1) south = text(n, v) === "S"; if (tag === 2) lat = degrees(v);
    if (tag === 3) west = text(n, v) === "W"; if (tag === 4) lon = degrees(v);
  });
  const out = {};
  if (/^\d{4}:\d\d:\d\d \d\d:\d\d:\d\d/.test(when || "")) out.datetime = when.slice(0, 19).replace(/^(\d+):(\d+):(\d+) /, "$1-$2-$3T");
  if (lat != null && lon != null && (lat || lon)) { out.lat = +(south ? -lat : lat).toFixed(6); out.lon = +(west ? -lon : lon).toFixed(6); }
  return out;
}

// rows: [{file, tag, exif, extra}] -> species x coordinate x date table. `earlier`: the text of a table from an earlier
// export into the same folder; its rows for other files stay. null when that is some other table.
function toCsv(rows, earlier = "") {
  const guard = v => { v = String(v ?? ""); return /^[=+\-@\t\r]/.test(v) && isNaN(v) ? "'" + v : v; };     // never a spreadsheet formula
  const cell = v => /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  const header = ["file", "taxon", "cf", "family", ...RANKS, "datetime", "latitude", "longitude", "point_keywords"];
  const now = rows.map(({ file, tag, exif, extra }) => [file, tag?.name, qualifier(tag?.cf), tag?.family, ...RANKS.map(k => tag?.[k]),
    exif.datetime, exif.lat, exif.lon, (extra || []).join("; ")].map(guard));
  const [oldHeader, ...before] = earlier ? parseCsv(earlier) : [header];
  if (oldHeader?.join() !== header.join()) return null;
  const files = new Set(now.map(r => r[0]));
  return [header, ...before.filter(r => !files.has(r[0])), ...now].map(r => r.map(cell).join(",")).join("\n") + "\n";
}

if (typeof document === "undefined") {
  module.exports = { cleanName, parseCsv, tableToTaxa, readList, listCsv, readXlsx, parseTree, search, caption, keywords, groupOf,
    writeMeta, zipper, crc32, outPath, readExif, toCsv, coordNumber, lv95ToWgs84, toWgs84, guessCoordColumns, parseDay, toPoints, nameHas, matchPoints };
} else {
  // ---- UI -------------------------------------------------------------------
  if (self !== top) { document.documentElement.hidden = true; throw new Error("tagit lite does not run inside another page"); }
  const $ = id => document.getElementById(id);
  const el = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const photos = [];                       // {file, tag, exif}: tag undefined = untagged, null = not a taxon
  let taxa = [], cur = 0, recent = [], hits = [], sel = 0;
  let changes = 0, exported = 0;           // the page warns before closing while they differ
  const undone = [];                       // what ⌥U takes back: {photo, tag} as it was before

  const say = s => { $("msg").textContent = s; };
  // Storage can be full or switched off; naming photos must go on regardless.
  const store = {
    get: k => { try { return localStorage["tagitLite." + k] || ""; } catch { return ""; } },
    set: (k, v) => { try { v ? localStorage["tagitLite." + k] = v : localStorage.removeItem("tagitLite." + k); } catch {} },
  };
  const stored = (k, fallback) => { try { return JSON.parse(store.get(k)) ?? fallback; } catch { return fallback; } };
  const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const pool = (items, n, each) => { const left = [...items]; return Promise.all(Array.from({ length: n }, async () => { while (left.length) await each(left.shift()); })); };
  const exifOf = async p => p.exif ??= await p.file.slice(0, 131072).arrayBuffer().then(b => readExif(new Uint8Array(b)), () => ({}));

  // The open photo and the next one, decoded ahead so that Enter shows it at once.
  const views = new Map();
  function view(p) {
    if (!views.has(p)) {
      const img = el("img", { alt: p.file.name, src: URL.createObjectURL(p.file) });
      img.decode().catch(() => {});
      views.set(p, img);
    }
    return views.get(p);
  }
  function showPhoto() {
    const wanted = photos.slice(cur, cur + 2);
    for (const [p, img] of views) if (!wanted.includes(p)) { URL.revokeObjectURL(img.src); views.delete(p); }
    $("photo").replaceChildren(...wanted.slice(0, 1).map(view));
    wanted.forEach(view);
  }

  async function show() {
    const p = photos[cur], n = photos.length;
    const done = photos.filter(x => x.tag).length, non = photos.filter(x => x.tag === null).length;
    document.querySelector(".empty").hidden = !!p;
    for (const c of ["#photo", ".stage-toolbar", ".meta-overlay"]) document.querySelector(c).hidden = !p;
    $("folderName").textContent = n ? `lite · photo ${cur + 1} of ${n}` : "lite · no photos yet";
    $("barDone").style.width = (n ? 100 * done / n : 0) + "%";
    $("barNontaxa").style.width = (n ? 100 * non / n : 0) + "%";
    $("progressText").textContent = n ? `${done} named · ${non} not a taxon · ${n - done - non} to go` : "";
    $("undoBtn").disabled = !undone.length;
    $("taxonInput").value = $("qualifier").value = "";
    renderHits();
    if (!p) return;
    showPhoto();
    $("metaFile").textContent = p.file.name;
    $("metaCaption").textContent = p.tag === undefined ? "not named yet" : caption(p.tag);
    $("metaWhen").textContent = "";
    $("metaKw").textContent = pointKeywords(p).join(" · ");
    if (matchMedia("(pointer: fine)").matches) $("taxonInput").focus();
    const e = await exifOf(p);
    if (photos[cur] === p) $("metaWhen").textContent =
      [e.datetime && e.datetime.replace("T", " "), e.lat != null && `${e.lat}, ${e.lon}`].filter(Boolean).join(" · ");
  }
  const go = d => { if (photos.length) { cur = Math.min(photos.length - 1, Math.max(0, cur + d)); show(); } };
  const normTag = t => t && clean(t.name) ? { name: clean(t.name), family: clean(t.family), ...Object.fromEntries(RANKS.map(k => [k, clean(t[k])])), cf: qualifier(t.cf) } : null;
  function tag(t) {
    const p = photos[cur];
    if (!p) return;
    undone.push({ photo: p, tag: p.tag });
    p.tag = normTag(t); changes++;
    remember(p);
    if (p.tag) {
      recent = [p.tag, ...recent.filter(r => r.name !== p.tag.name)].slice(0, 8);
      store.set("recent", JSON.stringify(recent));
      renderRecent();
    }
    go(1);
  }
  function undo() {
    const last = undone.pop();
    if (!last) return;
    last.photo.tag = last.tag; changes++;
    remember(last.photo);
    cur = photos.indexOf(last.photo);
    show();
  }
  function sameAsPrevious() {
    const t = photos[cur - 1]?.tag || recent[0];
    if (t) tag({ ...t, cf: $("qualifier").value || t.cf });
  }
  const renderRecent = () => $("recent").replaceChildren(...recent.map(r => el("button", { type: "button", className: "chip-btn",
    textContent: r.name, onclick: () => tag({ ...r, cf: $("qualifier").value }) })));
  // The next photo without a name, after the current one, wrapping round.
  function nextUnnamed() {
    for (let k = 1; k <= photos.length; k++) {
      const i = (cur + k) % photos.length;
      if (photos[i].tag === undefined) { cur = i; return show(); }
    }
    say(photos.length ? "Every photo has a name." : "");
  }

  // ---- names remembered in this browser, by file name and size: the same photos added again get them back ----
  const MEMO_MAX = 10000;
  const memoKey = f => `${f.name}|${f.size}`;
  const memo = stored("names", {});
  recent = stored("recent", []).map(normTag).filter(Boolean).slice(0, 8);
  function remember(p) {
    if (p.tag === undefined) delete memo[memoKey(p.file)];
    else memo[memoKey(p.file)] = [p.tag, Date.now()];
    const keys = Object.keys(memo);
    if (keys.length > MEMO_MAX) keys.sort((a, b) => memo[a][1] - memo[b][1]).slice(0, keys.length - MEMO_MAX).forEach(k => delete memo[k]);
    store.set("names", JSON.stringify(memo));
    memoStatus();
  }
  function memoStatus() {
    const n = Object.keys(memo).length;
    $("forgetBtn").hidden = !n;
    $("forgetBtn").textContent = `Forget the ${plural(n, "remembered name")}`;
  }
  $("forgetBtn").onclick = () => {
    if (!confirm("Forget every name this browser remembers? Photos open now keep theirs until you close the page.")) return;
    for (const k of Object.keys(memo)) delete memo[k];
    store.set("names", "");
    memoStatus();
  };

  function renderHits() {
    const typed = $("taxonInput").value.trim();
    hits = search(taxa, typed);
    if (typed && !hits.some(t => t.key === fold(typed))) hits.push({ name: typed, family: "", add: true });
    sel = Math.min(sel, Math.max(0, hits.length - 1));
    $("acMenu").classList.toggle("open", hits.length > 0);
    $("acMenu").replaceChildren(...hits.map((t, i) => el("div", { className: "ac-item" + (i === sel ? " hi" : ""), onclick: () => pick(i) },
      el("span", { className: "ac-name", textContent: t.add ? `Add “${t.name}”` : t.name }),
      el("span", { className: "ac-fam", textContent: t.family }))));
  }
  const pick = i => hits[i] && tag({ ...hits[i], cf: $("qualifier").value });

  function addPhotos(files) {
    const all = [...files], jpegs = all.filter(f => f.type === "image/jpeg" || /\.jpe?g$/i.test(f.name)), first = photos.length;
    if (!all.length) return;
    const id = f => `${memoKey(f)}|${f.lastModified}`, open = new Set(photos.map(p => id(p.file)));
    const added = jpegs.filter(f => !open.has(id(f)) && open.add(id(f)));
    let restored = 0;
    for (const file of added) {
      const saved = memo[memoKey(file)];
      if (saved) restored++;
      photos.push({ file, tag: saved ? normTag(saved[0]) : undefined });
    }
    say([jpegs.length < all.length && `${all.length - jpegs.length} skipped: only JPEG photos are supported.`,
      added.length < jpegs.length && `${plural(jpegs.length - added.length, "photo")} already open.`,
      restored && `${plural(restored, "name")} restored from earlier.`].filter(Boolean).join(" "));
    if (restored) changes++;
    const next = photos.findIndex((p, i) => i >= first && p.tag === undefined);
    if (added.length) cur = next >= 0 ? next : first;
    show();
    if (coord) matchList();
  }

  // ---- export ---------------------------------------------------------------
  function download(blob, name) {
    const a = el("a", { href: URL.createObjectURL(blob), download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  // A photo is exported once it has a name, is marked not a taxon, or gets keywords from the coordinate list.
  async function exportable() {
    await matching;
    const out = photos.map(p => ({ p, tag: p.tag, extra: pointKeywords(p) })).filter(o => o.tag !== undefined || (coord?.unnamed && o.extra.length));
    if (!out.length) throw new Error("no photos are named yet");
    return out;
  }
  // add(path, bytes, date) stores a copy and returns the path it got.
  async function exportAll(how, add, addTable) {
    const at = changes, items = await exportable(), used = new Set(), rows = [];
    let bad = 0;
    for (const { p, tag, extra } of items) {
      let u8;
      try { u8 = writeMeta(new Uint8Array(await p.file.arrayBuffer()), tag === undefined ? null : caption(tag), tag === undefined ? extra : keywords(tag, extra)); }
      catch { bad++; continue; }
      const file = await add(outPath(tag, p.file.name, $("bySpecies").checked, $("rename").checked, used), u8, new Date(p.file.lastModified));
      rows.push({ file, tag, exif: await exifOf(p), extra });
      say(`Writing ${rows.length} of ${items.length}…`);
    }
    if (!rows.length) throw new Error("the photos could not be read");
    await addTable(rows.filter(r => r.tag !== null));
    exported = at;
    countExport(how, rows);
    return `${plural(rows.length, "photo")} and the table exported` + (bad ? `, ${bad} unreadable` : "") + ".";
  }
  const exportButtons = ["dirBtn", "zipBtn", "csvBtn"].map($);
  async function run(job) {
    for (const b of exportButtons) b.disabled = true;
    try { say(await job()); }
    catch (e) {
      say(e.name === "AbortError" ? "" : "Not exported: " + e.message);
      if (e.name !== "AbortError") lastError = `export: ${e.name}: ${e.message}`;
    }
    for (const b of exportButtons) b.disabled = false;
  }
  $("zipBtn").onclick = () => run(async () => {
    const z = zipper();
    const done = await exportAll("zip", (path, u8, date) => { z.add(path, u8, date); return path; }, rows => z.add("tagit.csv", te.encode(toCsv(rows)), new Date()));
    download(z.blob(), "tagit.zip");
    return done;
  });
  $("dirBtn").hidden = !window.showDirectoryPicker;
  $("dirBtn").onclick = () => run(async () => {
    const root = await showDirectoryPicker({ mode: "readwrite" });
    const fileAt = async (path, create) => {
      const names = path.split("/");
      let d = root;
      for (const s of names.slice(0, -1)) d = await d.getDirectoryHandle(s, { create: true });
      return d.getFileHandle(names.at(-1), { create }).catch(e => { if (!create && e.name === "NotFoundError") return null; throw e; });
    };
    const write = async (path, data) => { const w = await (await fileAt(path, true)).createWritable(); await w.write(data); await w.close(); };
    // The first of path, path_2, path_3… that is free or that `mine` accepts, so another photo's copy is never overwritten.
    const place = async (path, mine) => {
      for (let i = 1; ; i++) {
        const f = await (await fileAt(numbered(path, i)))?.getFile();
        if (!f?.size || await mine(f)) return numbered(path, i);
      }
    };
    // Tagging leaves the picture data alone: the same last bytes mean the same photo, exported before.
    const samePicture = u8 => async f => {
      const n = Math.min(4096, f.size, u8.length), end = new Uint8Array(await f.slice(f.size - n).arrayBuffer());
      return end.every((b, i) => b === u8[u8.length - n + i]);
    };
    return exportAll("folder", async (path, u8) => { path = await place(path, samePicture(u8)); await write(path, u8); return path; }, async rows => {
      let text = toCsv(rows);
      const path = await place("tagit.csv", async f => { const joined = toCsv(rows, await f.text()); text = joined ?? text; return joined !== null; });
      await write(path, text);
    });
  });
  $("csvBtn").onclick = () => run(async () => {
    const rows = [];
    for (const { p, tag, extra } of await exportable()) if (tag !== null) rows.push({ file: p.file.name, tag, exif: await exifOf(p), extra });
    if (!rows.length) throw new Error("no photos are named yet");
    download(new Blob([toCsv(rows)], { type: "text/csv" }), "tagit.csv");
    countExport("table", rows);
    return `Table with ${plural(rows.length, "row")} downloaded.`;
  });

  // ---- wiring ---------------------------------------------------------------
  $("addBtn").onclick = $("emptyAdd").onclick = () => $("files").click();
  $("files").onchange = e => { addPhotos(e.target.files); e.target.value = ""; };
  document.ondragover = e => e.preventDefault();
  document.ondrop = e => { e.preventDefault(); addPhotos(e.dataTransfer.files); };
  $("prevBtn").onclick = () => go(-1);
  $("nextBtn").onclick = () => go(1);
  $("undetBtn").onclick = () => tag(null);
  $("copyLastBtn").onclick = sameAsPrevious;
  $("undoBtn").onclick = undo;
  $("taxonInput").oninput = () => { sel = 0; renderHits(); };
  $("taxonInput").onkeydown = e => {
    const empty = !e.target.value;
    if (e.key === "Enter") pick(sel);
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") { sel = Math.max(0, sel + (e.key === "ArrowDown" ? 1 : -1)); renderHits(); e.preventDefault(); }
    else if (empty && e.key === "ArrowLeft") go(-1);
    else if (empty && e.key === "ArrowRight") go(1);
    else if (empty && e.key === "?") { e.preventDefault(); $("keysDialog").showModal(); }
  };
  // ⌥/Alt + letter, as in the web app; read from e.code, since ⌥N types a character on a Mac.
  const ALT = { KeyN: () => tag(null), KeyS: sameAsPrevious, KeyJ: nextUnnamed, KeyU: undo,
    KeyC: () => { $("qualifier").value = $("qualifier").value ? "" : "cf."; } };
  document.addEventListener("keydown", e => {
    const body = e.target === document.body;
    if (document.querySelector("dialog[open]")) return;
    if (e.altKey && !e.metaKey && !e.ctrlKey && ALT[e.code]) { e.preventDefault(); ALT[e.code](); }
    else if (body && e.key === "?") $("keysDialog").showModal();
    else if (body && e.key === "ArrowLeft") go(-1);
    else if (body && e.key === "ArrowRight") go(1);
    else if (body && e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) $("taxonInput").focus();
  });
  onbeforeunload = e => { if (changes !== exported && !mailing) e.preventDefault(); };

  // ---- species lists: from the source to this browser, cached here; tagit lite hosts none ----
  const memory = new Map();                                        // fallback where the Cache API is missing (no https)
  const cache = async () => window.caches ? caches.open("tagit-lite-lists").catch(() => null) : null;
  const listUrl = name => "list/" + encodeURIComponent(name);
  async function listNames() {
    const c = await cache(), kept = c ? (await c.keys()).map(r => decodeURIComponent(r.url.split("/list/").pop())) : [];
    return [...new Set([...kept, ...memory.keys()])].sort();
  }
  async function listText(name) {
    if (memory.has(name)) return memory.get(name);
    const r = name && await (await cache())?.match(listUrl(name));
    return r ? r.text() : "";
  }
  async function saveList(name, text) {
    memory.set(name, text);
    try { await (await cache())?.put(listUrl(name), new Response(text, { headers: { "content-type": "text/csv" } })); } catch {}
  }
  async function useList(name) {
    const text = await listText(name), opt = (value, textContent) => el("option", { value, textContent });
    taxa = text ? readList(text) : [];
    store.set("list", text ? name : "");
    $("listSelect").replaceChildren(opt("", "None: type names freely"), ...(await listNames()).map(n => opt("use:" + n, n)), opt("add", "Add a list…"));
    $("listSelect").value = text ? "use:" + name : "";
    const ranked = taxa.filter(t => t.kingdom).length;
    $("listNote").textContent = text ? `${taxa.length} names${ranked < taxa.length ? `, ${taxa.length - ranked} without higher ranks` : ""}. Cached in this browser: works offline.` : "";
    $("listRemove").hidden = !text;
    renderHits();
  }
  $("listSelect").onchange = () => {
    const [kind, name] = $("listSelect").value.split(/:(.*)/);
    if (kind === "add") openLists();
    else useList(name || "");
  };
  $("listRemove").onclick = async () => {
    const name = store.get("list");
    memory.delete(name);
    await (await cache())?.delete(listUrl(name));
    useList("");
  };

  // ---- adding a list ------------------------------------------------------------
  // Info Flora and info fauna send no cross-origin permission, so a page cannot fetch their files: the user
  // downloads the file from the source and loads it here. GBIF and its ChecklistBank allow it.
  const PRESETS = [
    { name: "Vascular plants · Switzerland (Info Flora Checklist 2017)", by: "infoflora.ch",
      url: "https://www.infoflora.ch/de/assets/content/documents/download/Checklist_2017_simple_version_20230503.xlsx" },
    { name: "Grasshoppers · Switzerland (Fauna Indicativa v3)", by: "infofauna.ch",
      url: "https://www.infofauna.ch/sites/default/files/files/publications/fauna_indicativa_heusch_v3.xlsx" },
    { name: "Dragonflies · Switzerland (Fauna Indicativa)", by: "infofauna.ch",
      url: "https://www.infofauna.ch/sites/default/files/files/publications/fauna_indicativa_libellen.xlsx" },
    { name: "Butterflies and burnets · Switzerland (Fauna Indicativa 2024)", by: "infofauna.ch",
      url: "https://www.infofauna.ch/sites/default/files/files/publications/fauna_indicativa_tagfalter_et_zygaenidae_2024.xlsx" },
    { name: "Ground beetles · Switzerland (Fauna Indicativa)", by: "infofauna.ch", family: "Carabidae",
      url: "https://www.infofauna.ch/sites/default/files/files/publications/fauna_indicativa_laufkafer.xlsx" },
    { name: "Molluscs · Switzerland (Fauna Indicativa 2024)", by: "infofauna.ch",
      url: "https://www.infofauna.ch/sites/default/files/files/publications/fauna_indicativa_mollusca_20240621_version1.xlsx" },
  ];
  const GBIF = "https://api.gbif.org/v1/", BACKBONE = "https://api.checklistbank.org/dataset/53147/";
  const GROUPS = { birds: "Aves", mammals: "Mammalia", bats: "Chiroptera", amphibians: "Amphibia", frogs: "Anura",
    ants: "Formicidae", "butterflies and moths": "Lepidoptera", dragonflies: "Odonata",
    grasshoppers: "Orthoptera", beetles: "Coleoptera", flies: "Diptera", spiders: "Araneae", snails: "Gastropoda",
    orchids: "Orchidaceae", grasses: "Poaceae", sedges: "Cyperaceae", ferns: "Polypodiopsida", mosses: "Bryophyta",
    conifers: "Pinopsida", "vascular plants": "Tracheophyta", fungi: "Fungi" };
  let abort = new AbortController(), pending = null;
  const ask = async url => {
    const r = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer", signal: abort.signal });
    if (!r.ok) throw new Error(`${new URL(url).hostname} answered ${r.status}`);
    return r;
  };
  const listSay = s => { $("listMsg").textContent = s; };

  $("presets").replaceChildren(...PRESETS.map(p => el("div", { className: "preset" },
    el("span", { className: "preset-name" }, p.name, el("small", { textContent: p.by })),
    el("a", { className: "btn small", href: p.url, target: "_blank", rel: "noopener noreferrer", textContent: "1 · Download ↗", title: "The original file, from " + p.by }),
    el("button", { type: "button", className: "btn small", textContent: "2 · Load", title: "Load the file you downloaded", onclick: () => { pending = p; $("listFile").click(); } }))));
  $("ownBtn").onclick = () => { pending = null; $("listFile").click(); };
  $("gbifGroups").replaceChildren(...Object.keys(GROUPS).map(value => el("option", { value })));

  async function openLists() {
    abort = new AbortController();
    listSay(""); busy(false);
    $("listDialog").showModal();
    if ($("gbifCountry").options.length > 1) return;
    try {
      const countries = (await (await ask(GBIF + "enumeration/country")).json())
        .filter(c => /^[A-Z]{2}$/.test(c.iso2)).sort((a, b) => a.title.localeCompare(b.title));
      $("gbifCountry").append(...countries.map(c => el("option", { value: c.iso2, textContent: clean(c.title) })));
    } catch {}
  }
  const busy = on => { for (const b of $("listDialog").querySelectorAll("button:not(#listClose)")) b.disabled = on; };

  // Order, class, phylum and kingdom from the GBIF backbone: one small request per family, then per genus for
  // the taxa whose family it does not know (the backbone has no subfamilies, which some lists use as the family).
  async function addRanks(list) {
    const lookup = async (rank, nameOf) => {
      const names = [...new Set(list.filter(t => !t.kingdom && nameOf(t)).map(nameOf))], found = new Map();
      let done = 0;
      await pool(names, 6, async name => {
        try {
          const m = await (await ask(`${BACKBONE}match/nameusage?q=${encodeURIComponent(name)}&rank=${rank}`)).json();
          const ranks = (m.usage?.classification || []).filter(c => RANKS.includes(c.rank));
          if (ranks.length) found.set(name, Object.fromEntries(ranks.map(c => [c.rank, clean(c.name).split(" ")[0]])));
        } catch (e) { if (e.name === "AbortError") throw e; }
        listSay(`Looking up higher ranks: ${++done} of ${names.length} ${rank === "family" ? "families" : "genera"}…`);
      });
      for (const t of list) for (const k of RANKS) t[k] ||= found.get(nameOf(t))?.[k] || "";
    };
    await lookup("family", t => t.family);
    await lookup("genus", t => t.name.split(" ")[0].replace(/^×/, ""));
  }
  async function importList(name, list) {
    if (!list.length) throw new Error("no species names found. The file needs a taxon column, or genus and species columns.");
    await addRanks(list);
    await saveList(name, listCsv(list));
    await useList(name);
    $("listDialog").close();
  }
  async function job(work) {
    busy(true);
    try { await work(); }
    catch (e) { if (e.name !== "AbortError") listSay(e instanceof TypeError ? "The source could not be reached. Check the connection." : "Not added: " + e.message); }
    busy(false);
  }

  // A CSV, TSV or Excel file -> its worksheets, each an array of rows.
  async function readTables(f) {
    if (f.size > 50e6) throw new Error("the file is larger than 50 MB");
    const head = new Uint8Array(await f.slice(0, 2).arrayBuffer());
    return head[0] === 0x50 && head[1] === 0x4B ? readXlsx(await f.arrayBuffer()) : [parseCsv(await f.text())];     // "PK": a zipped workbook
  }
  $("listFile").onchange = e => {
    const f = e.target.files[0], preset = pending;
    e.target.value = "";
    if (f) job(async () => {
      listSay(`Reading ${f.name}…`);
      const sheets = await readTables(f);
      let list = [];
      for (const rows of sheets) if (!list.length) list = tableToTaxa(rows, sheets.length > 1);
      if (preset?.family) for (const t of list) t.family ||= preset.family;
      await importList(preset?.name || clean(f.name.replace(/\.[^.]+$/, "")), list);
    });
  };

  // GBIF: the species of a group, worldwide or recorded in one country. Three requests: the group's key (GBIF),
  // its species as one text file (ChecklistBank, the GBIF backbone), for a country the species recorded there.
  $("gbifGo").onclick = () => job(async () => {
    const typed = $("gbifTaxon").value.trim(), country = $("gbifCountry").value;
    if (!typed) throw new Error("type a group first.");
    listSay("Looking up the group…");
    const wanted = GROUPS[typed.toLowerCase()] || typed, ranks = ["KINGDOM", "PHYLUM", "CLASS", "ORDER", "FAMILY", "GENUS"];
    let m = await (await ask(GBIF + "species/match?verbose=true&name=" + encodeURIComponent(wanted))).json();
    if (m.matchType === "NONE") m = (m.alternatives || [])                                    // a name shared by several groups: take the highest
      .filter(a => a.status === "ACCEPTED" && ranks.includes(a.rank) && (a.canonicalName || "").toLowerCase() === wanted.toLowerCase())
      .sort((a, b) => ranks.indexOf(a.rank) - ranks.indexOf(b.rank))[0] || m;
    const key = +(m.acceptedUsageKey || m.usageKey), group = clean(m.canonicalName || "");
    if (!key || !group || m.matchType === "NONE" || m.matchType === "HIGHERRANK") throw new Error(`GBIF does not know “${typed}”. Try the scientific name, such as Aves or Formicidae.`);
    const total = (await (await ask(`${BACKBONE}nameusage/search?TAXON_ID=${key}&rank=species&status=accepted&limit=0`)).json()).total;
    if (total > (country ? 500000 : 200000)) throw new Error(`${group} has ${total} species. Choose a narrower group${country ? "" : " or a country"}.`);
    let here = null;
    if (country) {
      listSay(`${group}: asking which species are recorded there…`);
      const f = await (await ask(`${GBIF}occurrence/search?taxonKey=${key}&country=${country}&limit=0&facet=speciesKey&facetLimit=500000`)).json();
      here = new Set((f.facets?.[0]?.counts || []).map(c => +c.name));
      if (!here.size) throw new Error(`GBIF has no ${group} records there.`);
    }
    const reader = (await ask(`${BACKBONE}export.txt?taxonID=${key}&rank=family&rank=species&synonyms=false&showID=true`)).body.getReader();
    const decoder = new TextDecoder();
    let text = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
      listSay(`${group}: ${Math.round(text.length / 1024)} KB of names received…`);
    }
    const list = parseTree(text, here).map(([name, family]) => ({ name, family }));
    await importList(`${group} · ${country ? $("gbifCountry").selectedOptions[0].textContent : "world"} (GBIF)`, list);
  });
  $("listClose").onclick = () => $("listDialog").close();
  $("listDialog").onclose = () => { abort.abort(); if ($("listSelect").value === "add") useList(store.get("list")); };

  // ---- coordinate list: keywords such as plot:A12 for the photos taken at each point --------
  // draft: the dialog's choices, { rows, name, by, x, y, label, date, dist, days, gap, cols, unnamed };
  // coord: the draft in use, with its points; found: photo -> its match; matching: the promise of `found`.
  let coord = null, draft = null, found = new Map(), matching = null;
  function pointKeywords(p) { return found.get(p)?.point?.keywords || []; }
  async function matchTo(points, opts) {
    const now = [...photos];
    await pool(now, 8, exifOf);
    const m = matchPoints(now.map(p => ({ name: p.file.name, ...p.exif })), points, opts);
    return new Map(now.map((p, i) => [p, m[i]]));
  }
  function matchList() {
    const using = coord;
    const mine = matching = (using ? matchTo(using.points, using) : Promise.resolve(new Map())).then(m => {
      if (mine !== matching) return matching;                          // a newer list or more photos: theirs counts
      found = m;
      const n = [...m.values()].filter(v => v?.point?.keywords.length).length;
      $("coordNote").textContent = using ? `${using.name}: ${plural(using.points.length, "point")}, ${n} of ${plural(photos.length, "photo")} matched.` : "";
      $("coordBtn").textContent = using ? "Change the coordinate list…" : "Keywords from a coordinate list…";
      if (photos[cur]) $("metaKw").textContent = pointKeywords(photos[cur]).join(" · ");
    });
    return mine;
  }
  $("coordBtn").onclick = () => { draft = coord && { ...coord }; $("coordSummary").textContent = ""; fillCoord(); $("coordDialog").showModal(); };
  $("coordFileBtn").onclick = () => $("coordFile").click();
  $("coordFile").onchange = async e => {
    const f = e.target.files[0];
    e.target.value = "";
    if (!f) return;
    try {
      const rows = ((await readTables(f)).find(s => s.length > 1) || []).filter(r => r.some(c => clean(c)));
      if (rows.length < 2) throw new Error("the file has no rows under its header");
      const g = guessCoordColumns(rows[0]);
      draft = { rows, name: clean(f.name), by: g.x < 0 && g.y < 0 && g.label >= 0 ? "name" : "gps", x: Math.max(0, g.x), y: Math.max(0, g.y),
        label: Math.max(0, g.label), date: g.date, dist: 25, days: 0, gap: 0, unnamed: true, cols: g.label >= 0 ? [g.label] : [] };
    } catch (err) { draft = null; $("coordSummary").textContent = "Not read: " + err.message; }
    fillCoord();
  };
  // draft -> controls
  function fillCoord() {
    $("coordCols").hidden = !draft;
    $("coordApply").disabled = true;
    $("coordRemove").hidden = !coord;
    $("coordFileInfo").textContent = draft ? draft.name : "CSV, TSV or Excel, one row per point.";
    if (!draft) return;
    const names = draft.rows[0].map((h, i) => clean(h) || `column ${i + 1}`), options = names.map((h, i) => [i, h]);
    for (const [id, k] of [["coordX", "x"], ["coordY", "y"], ["coordLabel", "label"], ["coordDate", "date"]]) {
      $(id).replaceChildren(...(k === "date" ? [[-1, "Ignore dates"], ...options] : options).map(([value, textContent]) => el("option", { value, textContent })));
      $(id).value = draft[k];
    }
    $("coordBy").value = draft.by; $("coordDist").value = draft.dist; $("coordDays").value = draft.days;
    $("coordTimed").checked = !!draft.gap; $("coordGap").value = draft.gap || 30; $("coordUnnamed").checked = draft.unnamed;
    $("coordAttrs").replaceChildren(...names.map((h, i) => el("label", { className: "check" },
      el("input", { type: "checkbox", value: i, checked: draft.cols.includes(i) }), el("span", { textContent: (keywordPrefix(h) || "(no prefix)") + ":value" }))));
    summary();
  }
  // controls -> draft
  function readCoord() {
    const number = (id, min, fallback) => $(id).value === "" ? fallback : Math.max(min, +$(id).value || 0);
    Object.assign(draft, { by: $("coordBy").value, x: +$("coordX").value, y: +$("coordY").value, label: +$("coordLabel").value, date: +$("coordDate").value,
      dist: number("coordDist", 1, 25), days: number("coordDays", 0, 0), gap: $("coordTimed").checked ? number("coordGap", 1, 30) : 0, unnamed: $("coordUnnamed").checked,
      cols: [...$("coordAttrs").querySelectorAll("input:checked")].map(b => +b.value) });
  }
  let summaryTurn = 0;
  async function summary() {
    const turn = ++summaryTurn, d = draft, gps = d.by === "gps", { points, bad } = toPoints(d.rows, d);
    for (const e of $("coordCols").querySelectorAll("[data-by]")) e.hidden = e.dataset.by !== d.by;
    $("coordDays").disabled = d.date < 0; $("coordGap").disabled = !d.gap;
    $("coordApply").disabled = !points.length || !d.cols.length;
    const m = [...(await matchTo(points, d)).entries()], count = test => m.filter(([p, v]) => test(v, p)).length;
    if (turn !== summaryTurn) return;                                  // a later choice is being counted
    const n = count(v => v?.point), timed = count(v => v?.timed), rivals = count(v => v?.rival), blind = count((v, p) => p.exif.lat == null && !v);
    $("coordSummary").textContent = !points.length ? (gps ? "No row has usable coordinates. Check the two coordinate columns." : "No row has a point name. Check that column.") : [
      plural(points.length, "point") + (bad ? ` (${plural(bad, "row")} without ${gps ? "usable coordinates" : "a name"})` : "") + ".",
      !m.length ? "Add photos to see how many match." : `${n} of ${plural(m.length, "photo")} ${n === 1 ? "matches" : "match"}${timed ? `, ${timed} of them by time` : ""}.`,
      rivals && (gps ? `${rivals} with a second point within reach: the nearest is taken.` : `${rivals} left out: several rows with different values fit.`),
      gps && blind && `${blind} without GPS left out.`,
      !d.cols.length && "Tick at least one column.",
    ].filter(Boolean).join(" ");
  }
  $("coordCols").oninput = () => { readCoord(); summary(); };
  $("coordApply").onclick = () => {
    coord = { ...draft, points: toPoints(draft.rows, draft).points };
    changes++;
    $("coordDialog").close();
    matchList();
  };
  $("coordRemove").onclick = () => { coord = draft = null; changes++; $("coordDialog").close(); matchList(); };
  $("coordCancel").onclick = () => $("coordDialog").close();

  // ---- feedback: a message in the user's own mail program; the page itself sends nothing ----
  const MAIL = "tagit.feedback@gmail.com", VERSION = document.currentScript.src.split("v=")[1] || "?";
  let lastError = "", mailing = false;
  addEventListener("error", e => { lastError = `${e.message} (line ${e.lineno})`; });
  addEventListener("unhandledrejection", e => { lastError = String(e.reason); });
  // Shown in the dialog word for word. Never photos, file names, species or places.
  const details = () => [`tagit lite ${VERSION}`, `Browser: ${navigator.userAgent}`, `Window: ${innerWidth} × ${innerHeight}`,
    `Photos open: ${photos.length}`, `Names in the species list: ${taxa.length}`, `Coordinate list: ${coord ? "yes" : "no"}`, `Last error: ${lastError || "none"}`].join("\n");
  const message = () => $("fbText").value.trim() + ($("fbDetails").checked ? "\n\n---\n" + $("fbInfo").textContent : "");
  const fbReady = () => { $("fbMail").disabled = $("fbCopy").disabled = !$("fbText").value.trim(); $("fbInfo").hidden = !$("fbDetails").checked; };
  $("fbBtn").onclick = () => { $("fbInfo").textContent = details(); $("fbMsg").textContent = ""; fbReady(); $("fbDialog").showModal(); };
  $("fbDialog").oninput = fbReady;
  $("fbClose").onclick = () => $("fbDialog").close();
  $("fbMail").onclick = () => {
    mailing = true;                                                  // some browsers take a mail link for leaving the page
    setTimeout(() => { mailing = false; }, 1000);
    el("a", { href: `mailto:${MAIL}?subject=${encodeURIComponent(`tagit lite: ${$("fbKind").value}`)}&body=${encodeURIComponent(message().replace(/\n/g, "\r\n"))}` }).click();
    $("fbMsg").textContent = `Send it from your mail program. If none opened, copy the message and send it to ${MAIL}.`;
  };
  $("fbCopy").onclick = async () => {
    try { await navigator.clipboard.writeText(message()); $("fbMsg").textContent = `Copied. Send it to ${MAIL}.`; }
    catch { $("fbText").select(); $("fbMsg").textContent = `The browser did not allow copying. Copy the selected text and send it to ${MAIL}.`; }
  };

  // ---- usage: anonymous counts at GoatCounter: the page opened; and per export, how, from which kind of list and which
  // broad groups were in it. Never species, places, file names or how many photos. ----
  // Only on the public page, and not when the browser asks not to be tracked. A blocked or failed count changes nothing.
  let counting = Promise.resolve();
  function count(what) {
    if (location.hostname !== "marco-barandun.github.io" || navigator.doNotTrack === "1" || navigator.globalPrivacyControl) return;
    counting = counting.then(() => {                                 // spaced out: GoatCounter takes about 4 requests a second
      fetch(`https://tagit.goatcounter.com/count?p=lite-${what}&e=true`, { mode: "no-cors", credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store", keepalive: true }).catch(() => {});
      return new Promise(r => setTimeout(r, 400));
    });
  }
  function countExport(how, rows) {
    const list = store.get("list"), source = !list ? "none" : PRESETS.some(p => p.name === list) ? "swiss" : list.endsWith("(GBIF)") ? "gbif" : "own";
    const groups = new Set(rows.filter(r => r.tag).map(r => groupOf(r.tag)));
    for (const what of ["export", "how-" + how, "list-" + source, ...(coord ? ["points"] : []), ...[...groups].map(g => "group-" + g)]) count(what);
  }

  // ---- intro, shortcuts, offline -----------------------------------------------
  $("nextUnnamedBtn").onclick = nextUnnamed;
  $("keysBtn").onclick = () => $("keysDialog").showModal();
  $("keysClose").onclick = () => $("keysDialog").close();
  // Installable and usable offline: the service worker keeps this page's own files (never photos or lists).
  // Trusted Types (required by the page's policy) let only this one script URL through.
  if ("serviceWorker" in navigator && isSecureContext) {
    const policy = window.trustedTypes?.createPolicy("tagit-lite-sw", { createScriptURL: u => { if (u !== "sw.js") throw new TypeError("not allowed"); return u; } });
    navigator.serviceWorker.register(policy ? policy.createScriptURL("sw.js") : "sw.js").catch(() => {});
  }
  $("helpBtn").onclick = $("emptyHelp").onclick = () => $("helpDialog").showModal();
  $("helpClose").onclick = () => $("helpDialog").close();
  if (!store.get("seen")) { store.set("seen", "1"); $("helpDialog").showModal(); }

  useList(store.get("list"));
  renderRecent(); memoStatus();
  show();
  count("open");
}
