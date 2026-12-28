// node scripts/usage-report.js <folder> — what lite counts at GoatCounter, written as USAGE.md with its charts (SVG, light and dark).
// Needs GOATCOUNTER_TOKEN, an API token that may only read statistics. Run weekly by .github/workflows/usage-report.yml.
const fs = require("fs"), path = require("path");
const API = "https://tagit.goatcounter.com/api/v0/stats/", WEEKS = 12, DAY = 864e5;
const FEW = 5;                                                       // the report is public: countries with fewer openings are grouped
// Everything lite sends, see countExport() in app.js. Anybody can send a count, so other names never get into the public report.
const KNOWN = {
  "lite-how-": ["folder", "zip", "table"],
  "lite-list-": ["gbif", "swiss", "own", "none"],
  "lite-group-": ["plants", "fungi", "birds", "mammals", "amphibians-reptiles", "insects", "arachnids", "other-animals", "other", "unknown"],
};
const iso = t => new Date(t).toISOString().slice(0, 10);
const nice = t => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const sum = a => a.reduce((x, y) => x + y, 0);
const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// The Monday (UTC) on or before `now`: only whole weeks are reported.
function thisMonday(now) { const t = Math.floor(now / DAY) * DAY; return t - (new Date(t).getUTCDay() + 6) % 7 * DAY; }

// hits: GoatCounter's list, [{ path, stats: [{ day, daily }] }]; opened, exported: its countries, [{ name, count }], for each of the two
function summarise(hits, opened, exported, now) {
  const end = thisMonday(now), start = end - WEEKS * 7 * DAY;
  const perWeek = p => {
    const weeks = Array(WEEKS).fill(0);
    for (const s of hits.find(h => h.path === p)?.stats || []) {
      const i = Math.floor((Date.parse(s.day.slice(0, 10)) - start) / (7 * DAY));
      if (i >= 0 && i < WEEKS) weeks[i] += s.daily;
    }
    return weeks;
  };
  const byPrefix = p => KNOWN[p].map(name => [name.replace(/-/g, " "), sum(perWeek(p + name))])
    .filter(([, n]) => n).sort((a, b) => b[1] - a[1]);
  const located = c => c.name && c.name !== "(unknown)";              // GoatCounter's name for a visit it can't place
  const exportsOf = new Map(exported.map(c => [c.name, c.count])), named = opened.filter(c => located(c) && c.count >= FEW).sort((a, b) => b.count - a.count);
  const countries = named.map(c => ({ name: c.name, opens: c.count, exports: exportsOf.get(c.name) || 0 }));
  const others = sum(opened.map(c => c.count)) - sum(countries.map(c => c.opens));
  if (others) countries.push({ name: `Other or unknown`, opens: others, exports: Math.max(0, sum(exported.map(c => c.count)) - sum(countries.map(c => c.exports))) });
  return { now, end, weeks: Array.from({ length: WEEKS }, (_, i) => start + i * 7 * DAY), opens: perWeek("lite-open"), exports: perWeek("lite-export"),
    countries, reached: opened.filter(located).length, groups: byPrefix("lite-group-"), lists: byPrefix("lite-list-"), how: byPrefix("lite-how-"), points: sum(perWeek("lite-points")) };
}

// ---- charts -------------------------------------------------------------------
const THEMES = {
  light: { surface: "#ffffff", line: "#e3e7de", ink: "#1a201c", muted: "#5f6b62", opens: "#2f8f5b", exports: "#6d5bd0" },
  dark: { surface: "#171b15", line: "#333a30", ink: "#e9ece6", muted: "#9aa397", opens: "#3a9d66", exports: "#8b7bea" },
};
const W = 840, PAD = 28;
const text = (x, y, s, fill, size = 13, more = "") => `<text x="${x}" y="${y}" fill="${fill}" font-size="${size}" ${more}>${esc(s)}</text>`;
const card = (c, height, label, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${height}" width="${W}" height="${height}" role="img" aria-label="${esc(label)}" ` +
  `font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif">\n<rect x=".5" y=".5" width="${W - 1}" height="${height - 1}" rx="14" fill="${c.surface}" stroke="${c.line}"/>\n${body.join("\n")}\n</svg>\n`;
// A column (up) or bar (right) with a rounded end, square at the baseline.
const column = (x, base, w, h, fill) => { const r = Math.min(4, h, w / 2); return h ? `<path fill="${fill}" d="M${x} ${base}V${base - h + r}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}V${base}z"/>` : ""; };
const bar = (x, y, w, h, fill) => { const r = Math.min(4, w); return w ? `<path fill="${fill}" d="M${x} ${y}h${w - r}q${r} 0 ${r} ${r}v${h - 2 * r}q0 ${r} ${-r} ${r}H${x}z"/>` : ""; };
// The axis top: the smallest 4 × 1, 2 or 5 × 10ⁿ that holds the highest value.
function axisStep(max) { for (let p = 1; ; p *= 10) for (const m of [1, 2, 5]) if (m * p * 4 >= max) return m * p; }

function weekChart(u, c) {
  const last = WEEKS - 1, tile = (i, label, n, note) => { const x = PAD + i * 264; return [text(x, 42, label, c.muted), text(x, 78, n.toLocaleString("en"), c.ink, 32, 'font-weight="650"'), text(x, 100, note, c.muted, 12)]; };
  const before = a => `${a[last - 1].toLocaleString("en")} the week before`;
  const left = PAD + 34, base = 356, top = 176, slot = (W - PAD - left) / WEEKS, step = axisStep(Math.max(...u.opens, ...u.exports)), y = n => (base - top) * n / (4 * step);
  const legend = (x, label, fill) => `<rect x="${x}" y="136" width="10" height="10" rx="3" fill="${fill}"/>` + text(x + 16, 145.5, label, c.muted, 12.5);
  return card(c, 396, `Openings and exports per week, ${WEEKS} weeks`, [
    ...tile(0, "Opened last week", u.opens[last], before(u.opens)), ...tile(1, "Exported last week", u.exports[last], before(u.exports)),
    ...tile(2, `Opened in ${WEEKS} weeks`, sum(u.opens), u.reached ? `from ${u.reached} ${u.reached === 1 ? "country" : "countries"}` : "no country known yet"),
    legend(left, "Opened", c.opens), legend(left + 84, "Exported", c.exports),
    ...[0, 1, 2, 3, 4].map(i => `<path d="M${left} ${base - y(i * step) + .5}H${W - PAD}" stroke="${c.line}"/>` + text(left - 10, base - y(i * step) + 4, (i * step).toLocaleString("en"), c.muted, 11.5, 'text-anchor="end"')),
    ...u.weeks.map((t, i) => { const x = left + i * slot + slot / 2; return column(x - 21, base, 20, y(u.opens[i]), c.opens) + column(x + 1, base, 20, y(u.exports[i]), c.exports) + text(x, base + 22, nice(t), c.muted, 11.5, 'text-anchor="middle"'); }),
  ]);
}
function countryChart(u, c) {
  const rows = u.countries.slice(0, 10), max = Math.max(1, ...rows.map(r => r.opens)), left = 210, h = 30;
  return card(c, 58 + Math.max(1, rows.length) * h + 14, `Openings by country, ${WEEKS} weeks`, [text(PAD, 34, `Opened, by country, last ${WEEKS} weeks${u.countries.length > rows.length ? ` (the first ${rows.length}; all in the table below)` : ""}`, c.ink, 14, 'font-weight="650"'),
    ...(rows.length ? rows.map((r, i) => { const y = 58 + i * h, w = Math.max(2, (W - left - PAD - 60) * r.opens / max);
      return text(left - 12, y + 14, r.name.length > 26 ? r.name.slice(0, 25) + "…" : r.name, c.ink, 13, 'text-anchor="end"') + bar(left, y, w, 18, c.opens) + text(left + w + 8, y + 14, r.opens.toLocaleString("en"), c.muted, 12.5); })
      : [text(PAD, 72, "Nobody has opened it yet.", c.muted)])]);
}

// ---- the page -----------------------------------------------------------------
function report(u) {
  const picture = (name, alt) => `<picture>\n  <source media="(prefers-color-scheme: dark)" srcset="${name}-dark.svg">\n  <img alt="${alt}" src="${name}-light.svg">\n</picture>`;
  const table = (head, rows) => [`| ${head.join(" | ")} |`, `|---|${"---:|".repeat(head.length - 1)}`, ...rows.map(r => `| ${r.join(" | ")} |`), ``];
  const part = (title, rows) => rows.length ? [`### ${title}`, ``, ...table(["", "Exports"], rows)] : [];
  const only = r => Math.max(0, r.opens - r.exports);
  const details = [...part("What was in the photos", u.groups), ...part("Species list", u.lists), ...part("Exported as", u.how), ...part("Coordinate list", u.points ? [["used", u.points]] : [])];
  return [`# tagit lite: usage`, ``, `Weeks up to Sunday ${nice(u.end - DAY)}. Updated every Monday, last on ${iso(u.now)}.`, ``, picture("weeks", "Openings and exports per week"), ``,
    `## Where it was opened`, ``, `Every opening of the page counts, also when nothing was done with it.`, ``, picture("countries", "Openings by country"), ``,
    ...(u.countries.length ? table(["Country", "Opened", "Exported", "Opened only"], u.countries.map(r => [r.name.replace(/\|/g, ""), r.opens, r.exports, only(r)])) : []),
    `Countries with fewer than ${FEW} openings are together under “Other or unknown”.`, ``,
    ...(details.length ? [`## What was exported`, ``, ...details] : []),
    `<details><summary>Every week in numbers</summary>`, ``, ...table(["Week from", "Opened", "Exported"], u.weeks.map((t, i) => [iso(t), u.opens[i], u.exports[i]]).reverse()), `</details>`, ``,
    `<sub>Counted by GoatCounter without cookies. Several openings within one visit count once; coming back later counts again. Missing: browsers that ask not to be tracked, block the counter or are offline.</sub>`, ``].join("\n");
}
function files(u) {
  const out = { "USAGE.md": report(u) };
  for (const [name, c] of Object.entries(THEMES)) { out[`weeks-${name}.svg`] = weekChart(u, c); out[`countries-${name}.svg`] = countryChart(u, c); }
  return out;
}

async function main(folder) {
  const token = (process.env.GOATCOUNTER_TOKEN || "").trim();        // a line break pasted along would break the request
  const now = Date.now(), end = thisMonday(now), first = iso(end - WEEKS * 7 * DAY), last = iso(end - DAY);
  const get = async (page, from, to, query = "") => {
    const r = await fetch(`${API}${page}?start=${first}T${from}Z&end=${last}T${to}Z&limit=100${query}`, { headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" } });
    if (!r.ok) throw new Error(`GoatCounter answered ${r.status} for ${page}: ${(await r.text()).slice(0, 200)}`);
    return r.json();
  };
  const hits = (await get("hits", "00:00:00", "23:00:00")).hits || [];
  // The account also counts the full web app, so countries are asked for lite's own counts only.
  // They come as whole days in the account's time zone, where Sunday 23:00 UTC may be Monday; noon is the same day in nearly all zones.
  const countries = async p => { const h = hits.find(x => x.path === p); return h ? (await get("locations", "12:00:00", "12:00:00", `&include_paths=${h.path_id}`)).stats || [] : []; };
  const u = summarise(hits, await countries("lite-open"), await countries("lite-export"), now);
  fs.mkdirSync(folder, { recursive: true });
  for (const [name, content] of Object.entries(files(u))) fs.writeFileSync(path.join(folder, name), content);
}

if (require.main === module) main(process.argv[2] || ".").catch(e => { console.log(`::error::${e.message.replace(/\s+/g, " ")}`); process.exit(1); });    // shown on the run's page
module.exports = { KNOWN, thisMonday, summarise, files };
