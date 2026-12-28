// node test.js [photo.jpg]  — checks lite against ../web/spec, and round-trips a JPEG (through exiftool when installed).
const fs = require("fs"), path = require("path"), assert = require("assert"), { execFileSync } = require("child_process");
const L = require("./app.js");
const spec = path.join(__dirname, "../web/spec/vectors");

// search: same names, same order as the spec (lite has no typo-tolerant fill)
const s = JSON.parse(fs.readFileSync(path.join(spec, "search.json")));
const taxa = L.readList(L.listCsv(s.names.map(name => ({ name }))));
let n = 0;
for (const c of s.cases) {
  assert.deepStrictEqual(L.search(taxa, c.input.query, s.limit).map(t => t.name), c.expect.names.filter(x => !c.expect.fuzzy.includes(x)), c.name);
  n++;
}

// caption and keywords: the vectors lite covers (one taxon, no groups, stars, kept keywords or iNaturalist marks) match exactly
for (const v of JSON.parse(fs.readFileSync(path.join(spec, "encode.json")))) {
  const i = v.input;
  if (i.taxa.length > 1 || !["tagged", "nontaxa"].includes(i.status) || i.note || i.groups.length || i.keep.length || i.rating ||
    i.obsGroup || i.inatId || i.inatPhoto || i.inatGeo || i.inatNever || i.hold || i.organism || i.gpsSet) continue;
  const tag = i.taxa[0] ? { name: i.taxa[0].name, family: i.taxa[0].family || "", ...(i.taxa[0].ranks || {}), cf: i.cf } : null;
  assert.strictEqual(L.caption(tag), v.expect.caption, v.name);
  assert.deepStrictEqual(L.keywords(tag).sort(), [...v.expect.keywords].sort(), v.name);
  n++;
}
assert.deepStrictEqual(L.keywords({ name: "Carex flava", family: "Cyperaceae" }, ["plot:A1"]), ["Carex flava", "Carex", "Cyperaceae", "plot:A1", "tagit:tagged"]);

// names and tables
assert.strictEqual(L.cleanName("Rosa canina subsp. dumetorum (Thuill.) Ces."), "Rosa canina subsp. dumetorum");
assert.strictEqual(L.cleanName("Asplenium ×alternifolium Wulfen"), "Asplenium ×alternifolium");
assert.strictEqual(L.cleanName("Achillea millefolium agg."), "Achillea millefolium");
assert.strictEqual(L.cleanName("Nom du taxon"), "Nom du");                       // why a second header line is skipped by its words
assert.deepStrictEqual(L.parseCsv('a;b\n"x;1";"say ""hi"""\r\n'), [["a", "b"], ["x;1", 'say "hi"']]);
assert.deepStrictEqual(L.tableToTaxa([["Checklist"], ["Taxonname", "Familie"], ["Nom du taxon", "Famille"], ["Abies alba Mill.", "Pinaceae"], ["Abies alba", "Pinaceae"]], true),
  [{ name: "Abies alba", family: "Pinaceae", order: "", class: "", phylum: "", kingdom: "" }]);
assert.deepStrictEqual(L.tableToTaxa([["Gattung", "Art/Aggregat", "Familie"], ["Acheta", "domesticus", "Gryllidae"], ["Acheta", "", "Gryllidae"]], true).map(t => t.name), ["Acheta domesticus"]);
assert.deepStrictEqual(L.tableToTaxa([["x"], ["y"]], true), []);
const stored = L.readList(L.listCsv([{ name: "Drosera rotundifolia", family: "Droseraceae", order: "Caryophyllales", class: "Magnoliopsida", phylum: "Tracheophyta", kingdom: "Plantae" }]));
assert.strictEqual(stored[0].kingdom, "Plantae");
assert.strictEqual(stored[0].order, "Caryophyllales");

// coordinate list
const bern = L.lv95ToWgs84(2600000, 1200000);
assert.ok(Math.abs(bern.lat - 46.95108) < 1e-4 && Math.abs(bern.lon - 7.43864) < 1e-4, JSON.stringify(bern));
assert.deepStrictEqual(L.toWgs84(600000, 200000), bern);
assert.strictEqual(L.coordNumber("2'600'000"), 2600000);
assert.strictEqual(L.coordNumber("8,54 W"), -8.54);
assert.deepStrictEqual(L.toWgs84(200000, 600000), bern);                       // easting and northing swapped
assert.deepStrictEqual(["2026-05-03", "3.5.2026", "03/05/2026 14:00", "46145", "31.2.2026", "2026-02-30", "", "plot 7"].map(L.parseDay),
  ["2026-05-03", "2026-05-03", "2026-05-03", "2026-05-03", null, null, null, null]);
const rows = [["Plot ID", "Lat", "Lon", "Habitat type", "Date"], ["A1", "46.95108", "7.43864", "Magerwiese", ""], ["A2", "x", "7", "", ""], ["A3", "46.96", "7.44", "", ""]];
const pts = L.toPoints(rows, { x: 2, y: 1, label: 0, cols: [0, 3] });
assert.strictEqual(pts.bad, 1);
assert.deepStrictEqual(pts.points.map(p => p.keywords), [["plot-id:A1", "habitat-type:Magerwiese"], ["plot-id:A3"]]);
assert.deepStrictEqual(L.guessCoordColumns(["Plot", "Breite", "X", "Datum"]), { y: 1, x: 2, label: 0, date: 3 });

// matching a coordinate list: the web app's own code (coordattr.js) must give the same answers
global.window = {};
require("../web/docs/coordattr.js");
const W = window.TagCoordAttr;
let seed = 7;
const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
const table = [["plot", "lat", "lon", "date"], ...Array.from({ length: 300 }, (_, i) => ["P" + i % 120, 46.9 + rnd() * 0.01, 7.4 + rnd() * 0.01, `2026-05-0${1 + Math.floor(rnd() * 4)}`].map(String))];
const shots = Array.from({ length: 400 }, (_, i) => ({ name: `${["P", "x-P", "AP"][i % 3]}${i % 130}_${i}.jpg`, datetime: `2026-05-0${1 + i % 4}T10:${String(i % 60).padStart(2, "0")}:00`,
  ...(i % 5 ? { lat: 46.9 + rnd() * 0.01, lon: 7.4 + rnd() * 0.01 } : {}) }));
const objects = table.slice(1).map(r => Object.fromEntries(table[0].map((h, i) => [h, r[i]])));
const webShots = shots.map(p => ({ name: p.name, lat: p.lat, lon: p.lon, day: p.datetime.slice(0, 10) }));
for (const date of [-1, 3]) for (const days of [0, 1]) {
  const web = W.toPoints(objects, { x: "lon", y: "lat", crs: "wgs84", label: "plot", date: date < 0 ? "" : "date", attrs: [{ column: "plot", prefix: "plot" }] }).points;
  const lite = by => L.toPoints(table, { by, x: 2, y: 1, label: 0, date, cols: [0] }).points, opts = { dayTolerance: days };
  const gps = L.matchPoints(shots, lite("gps"), { dist: 60, days }), names = L.matchPoints(shots, lite("name"), { by: "name", days });
  W.matchPhotos(webShots, web, opts).forEach((m, i) => {
    const c = W.classify(m, 60);
    assert.deepStrictEqual(gps[i] && [gps[i].point.keywords, gps[i].rival], c === "ok" || c === "ambiguous" ? [web[m.point].keywords, c === "ambiguous"] : null, `gps ${i}`);
  });
  W.matchByName(webShots, web, opts).forEach((m, i) => assert.deepStrictEqual(names[i] && names[i].point?.keywords, m && web[m.point].keywords, `name ${i}`));
  assert.ok(gps.some(Boolean) && names.some(Boolean));
}
assert.ok(L.nameHas("x-FLE001.jpg", "fle001") && !L.nameHas("FLE0012.jpg", "fle001") && !L.nameHas("AFLE001.jpg", "fle001") && !L.nameHas("a.jpg", ""));
const twice = L.toPoints([["site", "habitat"], ["A1", "fen"], ["A1", "bog"], ["A1-2", "wood"]], { by: "name", label: 0, cols: [1] }).points;
assert.deepStrictEqual(L.matchPoints([{ name: "A1.jpg" }, { name: "A1-2.jpg" }], twice, { by: "name" }).map(m => m.point?.keywords), [undefined, ["habitat:wood"]]);
// photos without GPS, by time: between two at A1 yes; between A1 and A3, before the first or too long after, no
const at = (time, lat, lon) => ({ name: "", datetime: `2026-05-03T${time}`, lat, lon });
const timed = L.matchPoints([at("10:00:00", 46.95108, 7.43864), at("10:05:00"), at("10:10:00", 46.95108, 7.43864), at("10:12:00"), at("10:20:00", 46.96, 7.44), at("09:00:00"), at("12:00:00")], pts.points, { dist: 25, gap: 30 });
assert.deepStrictEqual(timed.map(m => m?.point.keywords[0]), ["plot-id:A1", "plot-id:A1", "plot-id:A1", undefined, "plot-id:A3", undefined, undefined]);

// paths
const used = new Set(), tag = { name: "Carex sp.", family: "Cyperaceae" };
assert.strictEqual(L.outPath(tag, "IMG_1.JPG", true, false, used), "_tagged/Carex sp/IMG_1.JPG");
assert.strictEqual(L.outPath(tag, "IMG_1.JPG", true, false, used), "_tagged/Carex sp/IMG_1_2.JPG");
assert.strictEqual(L.outPath(tag, "a.b.jpg", false, true, used), "_tagged/Carex_sp_a.b.jpg");
assert.strictEqual(L.outPath(undefined, "x.jpg", true, true, used), "x.jpg");
assert.strictEqual(L.outPath(undefined, "X.jpg", true, true, used), "X_2.jpg");
assert.strictEqual(L.outPath(null, "x.jpg", true, true, used), "_nontaxa/x.jpg");
assert.strictEqual(L.outPath({ name: "../..", family: "" }, "../../etc/x.jpg", true, false, used), "_tagged/-/-..-etc-x.jpg");   // no separator survives, so no path can climb out
assert.strictEqual(L.outPath({ name: "..", family: "" }, "..", true, false, used), "_tagged/unnamed/unnamed");
assert.strictEqual(L.toCsv([{ file: "a.jpg", tag: { name: "=HYPERLINK(1)", family: "-x" }, exif: { lat: -4.5, lon: 8 }, extra: ["=cmd"] }]).split("\n")[1], "a.jpg,'=HYPERLINK(1),,'-x,,,,,,-4.5,8,'=cmd");
assert.strictEqual(L.tableToTaxa([["taxon"], ["Carex\u0007 flava"]])[0].name, "Carex flava");
// a second export into the same folder keeps the table's other rows
const line = (file, name) => ({ file, tag: name && { name, family: "" }, exif: {}, extra: ["plot:A, 1"] });
const joined = L.toCsv([line("b.jpg", "Carex nigra"), line("c.jpg")], L.toCsv([line("a.jpg", "Carex flava"), line("b.jpg", "Carex alba")]));
assert.deepStrictEqual(L.parseCsv(joined).slice(1).map(r => [r[0], r[1], r[11]]), [["a.jpg", "Carex flava", "plot:A, 1"], ["b.jpg", "Carex nigra", "plot:A, 1"], ["c.jpg", "", "plot:A, 1"]]);
assert.strictEqual(L.toCsv([line("a.jpg", "Carex flava")], "some,other,table\n1,2,3\n"), null);

// a JPEG with nothing in it: "$&" stays as typed; a photo without a name keeps its caption and keywords
const has = (u8, text) => Buffer.from(u8).includes(Buffer.from(text));
const bare = new Uint8Array([0xFF, 0xD8, 0xFF, 0xDA, 0, 2, 1, 2, 3, 0xFF, 0xD9]);
const named = L.writeMeta(L.writeMeta(bare, "First", ["x"]), "Price $& $1", ["old", "plot:A0", "Käfer"]);
assert.ok(has(named, ">Price $&amp; $1<") && !has(named, "First"));
const more = L.writeMeta(named, null, ["plot:A1"]);
assert.ok(has(more, ">Price $&amp; $1<") && has(more, "<rdf:li>old</rdf:li><rdf:li>Käfer</rdf:li><rdf:li>plot:A1</rdf:li>") && !has(more, "plot:A0"));
assert.strictEqual(L.crc32(Buffer.from("123456789")), 0xCBF43926);

assert.deepStrictEqual(L.parseTree([
  "Zus solus Auth, 1900 [species] {ID=9}", "Aidae Auth [family] {ID=1}", "  Aus (Bus) cus (L., 1758) [species] {ID=2}", "  ?Aus dubius X [species] {ID=3}",
  "  Aus × hybridus Y [species] {ID=4}", "  Aus lönnbergi Z [species] {ID=5}", "  BOLD:AA1 [unranked]", "Unplaced alone K [species] {ID=6}"].join("\n"), new Set([2, 4, 5, 6, 9])),
  [["Aus × hybridus", "Aidae"], ["Aus cus", "Aidae"], ["Aus lönnbergi", "Aidae"], ["Unplaced alone", ""], ["Zus solus", ""]]);

assert.deepStrictEqual([{ kingdom: "Plantae" }, { kingdom: "Animalia", class: "Aves" }, { kingdom: "Animalia" }, { kingdom: "Chromista" }, {}].map(L.groupOf), ["plants", "birds", "other-animals", "other", "unknown"]);

// weekly usage report: whole weeks, Monday to Sunday, other paths ignored
const U = require("./scripts/usage-report.js"), monday = Date.parse("2026-12-28T05:17:00Z");
assert.strictEqual(new Date(U.thisMonday(monday - 864e5)).toISOString().slice(0, 10), "2026-12-21");
const day = (path, ...stats) => ({ path, stats: stats.map(([d, daily]) => ({ day: d, daily })) });
const usage = U.files(U.summarise([day("/tagit/", ["2026-12-22", 99]), day("lite-export", ["2026-12-27", 2]), day("lite-group-other-animals", ["2026-12-22", 3]),
  ...["group-[click](https://evil.example)", "list-evil", "how-evil", "group-constructor"].map(p => day("lite-" + p, ["2026-12-22", 9])),
  day("lite-open", ["2026-12-20", 4], ["2026-12-21", 5], ["2026-12-27", 1], ["2026-12-28", 50])],
  [{ name: "Switzerland", count: 8 }, { name: "Peru", count: 1 }, { name: "(unknown)", count: 7 }], [{ name: "Switzerland", count: 2 }, { name: "Peru", count: 1 }], monday));
for (const line of ["| 2026-12-21 | 6 | 2 |", "| 2026-12-14 | 4 | 0 |", "| Switzerland | 8 | 2 | 6 |", "| Other or unknown | 8 | 1 | 7 |", "| other animals | 3 |"]) assert.ok(usage["USAGE.md"].includes(line), line);
assert.ok(usage["weeks-light.svg"].includes("from 2 countries") && !Object.values(usage).join().includes("(unknown)"));
assert.ok(!Object.values(usage).join().match(/evil|constructor/), "made-up counts stay out of the public report");
// every name the app sends is known to the report
const appCode = fs.readFileSync(path.join(__dirname, "app.js"), "utf8"), quoted = s => [...s.matchAll(/"([a-z-]+)"/g)].map(m => m[1]);
const codeLine = start => { const l = appCode.split("\n").find(x => x.includes(start)); assert.ok(l, start); return l; };
const groupCode = appCode.slice(appCode.indexOf("const CLASS_GROUPS"), appCode.indexOf("const groupOf")) + codeLine("const groupOf");
assert.deepStrictEqual([...new Set(quoted(groupCode))].sort(), [...U.KNOWN["lite-group-"]].sort());
assert.deepStrictEqual(quoted(codeLine('source = !list ?').split("source = ")[1]).sort(), [...U.KNOWN["lite-list-"]].sort());
assert.deepStrictEqual([...appCode.matchAll(/(?:exportAll|countExport)\("([a-z-]+)"/g)].map(m => m[1]).sort(), [...U.KNOWN["lite-how-"]].sort());
assert.ok(!Object.values(usage).join().includes("Peru") && !Object.values(usage).join().match(/NaN|undefined/));
assert.ok(U.files(U.summarise([], [], [], monday))["countries-light.svg"].includes("Nobody has opened it yet"));

// the Swiss source files, read as the app reads them: compared with the web app's prepared lists
const src = path.join(__dirname, "scratch/src"), web = path.join(__dirname, "../web/docs/taxonomies");
const fromXlsx = async f => { for (const rows of await L.readXlsx(new Uint8Array(fs.readFileSync(path.join(src, f))))) { const t = L.tableToTaxa(rows, true); if (t.length) return t; } return []; };
const webList = f => fs.readFileSync(path.join(web, f), "utf8").trim().split("\n").slice(1).map(l => l.split(",").slice(0, 2).join("|")).sort();
const sources = [["orig_checklist.xlsx", "taxonomy_Plants_InfoFlora_Checklist_2017.csv"], ["orig_heusch.xlsx", "taxonomy_Grasshoppers_FaunaIndicativa_v3.csv"]];
const xlsxChecks = Promise.all(sources.filter(([f]) => fs.existsSync(path.join(src, f))).map(async ([f, w]) => {
  assert.deepStrictEqual((await fromXlsx(f)).map(t => t.name + "|" + t.family).sort(), webList(w), f);
  console.log("xlsx:", f, "matches", w);
}));

// JPEG round trip: tag twice, the second replaces the first and keeps foreign fields
const file = process.argv[2];
if (file) {
  const tmp = path.join(__dirname, "scratch");
  fs.mkdirSync(tmp, { recursive: true });
  const a = path.join(tmp, "a.jpg"), b = path.join(tmp, "b.jpg");
  fs.copyFileSync(file, a);
  execFileSync("exiftool", ["-overwrite_original", "-IPTC:By-line=Someone", "-XMP-dc:Creator=Someone", "-XMP-dc:Subject=old", "-IPTC:Keywords=old", a]);
  const once = L.writeMeta(new Uint8Array(fs.readFileSync(a)), "Wrong name", ["Wrong"]);
  const t = { name: "Zürichia testii", family: "Testaceae", cf: true };
  fs.writeFileSync(b, L.writeMeta(once, L.caption(t), L.keywords(t)));
  const m = JSON.parse(execFileSync("exiftool", ["-j", "-a", "-G1", "-struct", "-validate", "-all", b]))[0];
  const want = ["Zürichia testii", "Zürichia", "Testaceae", "tagit:tagged"];
  assert.strictEqual(m["IPTC:Caption-Abstract"], "Zürichia cf. testii (Testaceae)");
  assert.strictEqual(m["XMP-dc:Description"], "Zürichia cf. testii (Testaceae)");
  assert.deepStrictEqual(m["IPTC:Keywords"], want);
  assert.deepStrictEqual(m["XMP-dc:Subject"], want);
  assert.strictEqual(m["IPTC:By-line"], "Someone");
  assert.deepStrictEqual(m["XMP-dc:Creator"], ["Someone"]);
  assert.ok(!m["ExifTool:Error"], m["ExifTool:Error"]);

  // EXIF date and coordinates survive tagging and match exiftool
  const x = JSON.parse(execFileSync("exiftool", ["-j", "-n", "-DateTimeOriginal", "-GPSLatitude", "-GPSLongitude", b]))[0];
  const e = L.readExif(new Uint8Array(fs.readFileSync(b)));
  assert.strictEqual(e.datetime, x.DateTimeOriginal.replace(/^(\d+):(\d+):(\d+) /, "$1-$2-$3T"));
  assert.ok(Math.abs(e.lat - x.GPSLatitude) < 1e-5 && Math.abs(e.lon - x.GPSLongitude) < 1e-5, JSON.stringify([e, x]));
  assert.strictEqual(L.toCsv([{ file: 'a "b", c.jpg', tag: t, exif: e }]).split("\n")[1],
    `"a ""b"", c.jpg",Zürichia testii,cf.,Testaceae,,,,,${e.datetime},${e.lat},${e.lon},`);
  console.log("exif:", JSON.stringify(e));

  const z = L.zipper();
  z.add("_tagged/Zürichia testii/b.jpg", new Uint8Array(fs.readFileSync(b)), new Date());
  z.add("_nontaxa/a.jpg", new Uint8Array(fs.readFileSync(a)), new Date());
  z.blob().arrayBuffer().then(buf => {
    fs.writeFileSync(path.join(tmp, "t.zip"), Buffer.from(buf));
    console.log(execFileSync("unzip", ["-t", path.join(tmp, "t.zip")]).toString().trim());
  });
  n++;
}
xlsxChecks.then(() => console.log(`ok: ${n} checks`), e => { console.error(e); process.exit(1); });
