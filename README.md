# tagit lite

The free, minimal tagit: name JPEG photos from a species list and get named
copies sorted into folders, plus a species × coordinate × date table. Same look
and layout as the web app (`styles.css` is cut down from `../web/docs/styles.css`).
One page, one script, no dependencies, no build, nothing uploaded. Works in any
current browser, desktop or phone. *How it works* in the app bar explains the
four steps; it opens by itself on the first visit.

Run: serve this folder (`python3 -m http.server 8778`) and open it, or host it
as static files. Test: `node test.js [photo.jpg]` (uses `../web/spec`, and
exiftool when a photo is given; with the source files in `scratch/src/`
it also checks that reading them gives the web app's prepared lists).

## What it does

1. Under **Species list → Add a list…**: a Swiss checklist (Info Flora,
   Fauna Indicativa), any group and region from GBIF, or your own CSV, TSV or
   Excel file. Or type names freely. Lists are cached in the browser and work
   offline afterwards.
2. Add photos (file picker or drag and drop).
3. Type an abbreviation (`dro rot`), Enter: named, next photo.
   Also: *cf.* and *aff.*, *Same as previous*, *Not a taxon*, *Undo*, ← →.
   ⌥J (or the ⏭ button on the photo) jumps to the next photo without a name;
   `?` lists every shortcut (⌥S same as previous, ⌥N not a taxon, ⌥C cf., ⌥U undo,
   the same keys as the web app).
   Optionally, **Keywords from a coordinate list…** (see below).
4. Export: **Save into a folder** where the browser can write to disk (Chrome,
   Edge, Brave, Arc on desktop). Everywhere else a web page can only hand over
   one file at a time, so **Download all as one ZIP file** packs the same
   folders into `tagit.zip`; unpacking it gives the folders.
   **Download table (CSV)** gives the table alone.

Output, same layout as tagit:

    _tagged/Drosera rotundifolia/IMG_0012.jpg     one folder per species (option)
    _tagged/IMG_0012.jpg                          or all together
    _nontaxa/IMG_0031.jpg
    tagit.csv                                     one row per named photo (below)

`tagit.csv`: file, taxon, cf, family, order, class, phylum, kingdom, datetime,
latitude, longitude, point_keywords. Date and coordinates are read from each
photo's EXIF; a photo without them keeps its row with those cells empty.

Each copy carries the caption `Drosera rotundifolia (Droseraceae)` and the
keywords species, genus, family, order, class, phylum, kingdom, any coordinate
list keywords, and `tagit:tagged`, in XMP and IPTC, as `../web/spec` defines
them (the single-taxon vectors are checked for an exact match). Originals are never changed. Photos
without a name are left out, unless a coordinate list gives them keywords.

Exporting again into the same folder replaces a photo's earlier copy, never
another photo's (that one gets `_2`), and `tagit.csv` keeps the rows of earlier
exports.

## Species lists

No list ships with lite and none is hosted with it: each list comes from its
source to the user's browser and is cached there (Cache API,
`tagit-lite-lists`; *Remove this list* deletes it). Stored as
`taxon,family,order,class,phylum,kingdom`.

**Swiss checklists.** Info Flora's *Checklist 2017* and info fauna's *Fauna
Indicativa* tables (grasshoppers, dragonflies, butterflies and burnets, ground
beetles, molluscs). Neither site sends a cross-origin permission, so a page
cannot fetch the files: *1 · Download* opens the original `.xlsx` on the
source site, *2 · Load* reads it. Lite reads Excel itself (unzipped with the
browser's own `DecompressionStream`, cells taken from the sheet XML; no
library) and finds the header row by its names, so the files are read as
published. The checklist gives exactly the 4 196 names and the grasshopper table
the 112 names of the web app's prepared lists.

**GBIF.** A group (`birds`, `ants`, or any scientific name such as
`Orchidaceae`) and a region. At most three requests:

1. `api.gbif.org/v1/species/match`: the group's key.
2. `api.checklistbank.org/dataset/53147/export.txt`: the group's species and
   families in the GBIF Backbone Taxonomy, as one plain-text file (birds of the
   world: under 1 MB).
3. For a country, `api.gbif.org/v1/occurrence/search` with a `speciesKey`
   facet: the species with records there. The list is cut down to those.

World lists hold every accepted species of the backbone, extinct ones included;
doubtful names are dropped. Country lists reflect GBIF records, so they include
cultivated and stray species. A group may have up to 200 000 species worldwide,
or 500 000 when a country is chosen (vascular plants of Switzerland: a 28 MB
download, about 15 s).

**Own file.** CSV, TSV or Excel with a taxon column, or genus and species
columns (English, German, French or Italian headers), optionally family and the
higher ranks. Authors are stripped (`Abies alba Mill.` → `Abies alba`);
`subsp.`, `var.`, `f.` and hybrids are kept.

**Higher ranks.** Whatever a list lacks is looked up in the GBIF backbone
(ChecklistBank `match/nameusage`), one request per family, then per genus for
names whose family the backbone does not know (it has no subfamilies, which
Fauna Indicativa uses for Catantopinae). The Info Flora checklist: 162
families, about 3 s. Names typed freely get no higher ranks.

## Remembered names

Every name is stored in the browser (`localStorage`, `tagitLite.names`) under the
photo's file name and size, with the recently used names. After a reload, or on
another day, adding the same photos gives them their names back ("3 names
restored from earlier") and opens the first one still without a name. Name and
size rather than the modification date, because phones' photo pickers change
the date. Up to 10 000 names are kept, the oldest dropped first; *Forget the …
remembered names* under the progress bar clears them. The named copies
themselves exist only once exported.

## Offline and installable

`manifest.webmanifest` and `sw.js` make lite an installable web app (Add to
Home Screen on a phone, Install in Chrome or Edge) that opens without a
connection. The service worker keeps only the page's own files
(`tagit-lite-shell-v1`), network first, so a new version shows as soon as there
is a connection and the cache name never needs changing; photos, species lists
and requests to other sites pass by untouched. Cached species lists work
offline too; GBIF downloads need a connection. Icons: `node scripts/make-icons.js`
draws the web app's leaf into `icons/`.

## Coordinate list

*Keywords from a coordinate list…* takes a CSV, TSV or Excel table of points
(plots, sites…), one per row, and writes the columns you tick as keywords
(`prefix:value`, the prefix made from the column name). The rules are the web
app's; `test.js` compares the two. A photo finds its point

- **by GPS**: the nearest point within a distance (25 m by default), in WGS84
  degrees, Swiss LV95 or LV03, told apart by their ranges. If another point with
  other values is also within reach, the nearest is taken and the dialog says so.
- **by time**, for photos without GPS (optional): the point of the located photos
  just before and just after, if both went to the same one.
- **by name**: the point's name is in the file name (`FLE001_2024.jpg`), as a
  whole code. If rows with different values fit, the photo is left out.

With a date column, a point takes only photos of its day, give or take some days.
The dialog counts the matches before you accept. Matched photos can be exported
without a species name: they go beside the folders and keep their own caption and
keywords. The list stays in the session.

Left to the full app: other coordinate systems, GeoJSON, the distance histogram,
writing a point's coordinates into photos, matching by visit or burst.

## Feedback and usage counts

*Send feedback* writes a message in the user's own mail program, to
tagit.feedback@gmail.com, or copies it. The page sends nothing itself. Technical
details (version, browser, window, number of photos and names, last error) are
shown in full and can be left out.

Counted at GoatCounter, each as one plain request without cookies, a script or a
referrer:

- `lite-open`: the page was opened
- `lite-export`: an export finished, with `lite-how-…` (folder, zip, table),
  `lite-list-…` (gbif, swiss, own, none), `lite-points` (a coordinate list was
  used) and `lite-group-…` for each broad group in it (plants, fungi, birds,
  mammals, amphibians-reptiles, insects, arachnids, other-animals, other; unknown
  for names without higher ranks)

Never species, places, file names or the number of photos. As with any request,
GoatCounter's server sees the IP address and browser; it derives the country.
Counted only on marco-barandun.github.io, and not when the browser sends Do Not
Track or Global Privacy Control.

Every Monday `.github/workflows/usage-report.yml` writes a
[report with charts](https://github.com/marco-barandun/tagit/blob/usage-report/USAGE.md)
of the last 12 weeks to the branch `usage-report` (always a single commit):
openings and exports per week and by country, countries with fewer than 5 openings
grouped. Anybody can send a count to the site, so only names listed in `KNOWN` in
`scripts/usage-report.js` are printed; `test.js` checks that they match the app. It needs the repository secret `GOATCOUNTER_TOKEN`, a
GoatCounter API token that may only read statistics.

## Security

- A Content-Security-Policy in `index.html` allows scripts, styles and the font
  from this folder only, images from the chosen photos only, and connections to
  `api.gbif.org`, `api.checklistbank.org` and `tagit.goatcounter.com` only. No inline script, no
  third-party code, no cookies. Trusted Types are required, and
  the page builds its interface with `textContent`, never HTML strings.
- Photos, names and coordinates never leave the device. The GBIF requests carry
  the group and the country, without credentials or a referrer.
- Excel files are read without a library; decompressed parts are capped at
  64 MB and files at 50 MB.
- Text from GBIF, a file or the keyboard is stripped of control characters and
  capped at 200 characters before use, and escaped when written into XMP.
- Exported paths cannot leave the export folder: separators and leading dots are
  removed from species and file names. Table cells that would start a
  spreadsheet formula (`=`, `+`, `-`, `@`) are prefixed with `'`.
- The page refuses to run inside a frame.
- Trusted Types allow a single policy, `tagit-lite-sw`, which lets through only
  the script URL `sw.js`; the service worker answers only for this site's own
  files.
- Left to the host: serve over HTTPS (needed for the list cache) and, where the
  host allows headers, add `X-Content-Type-Options: nosniff` and
  `frame-ancestors 'none'`; a `<meta>` policy cannot set those.

## What was weighed

Kept, because each costs a few lines and the tool is awkward without it:
*cf.* and *aff.*, undo, not a taxon, same as previous (bursts), free-text names, own CSV or Excel,
higher-rank keywords, keywords from a coordinate list, species
in the file name (for software that ignores metadata), recently used names,
photo date and place on the photo, remembering the chosen list, removing a
list, a warning before leaving with unexported work, remembered names, offline
use, jump to the next unnamed photo, a shortcut sheet.

Left to the full app: Apple Photos, iNaturalist, GPS and maps, ratings,
keyword groups (phenology, view), several taxa per photo, notes,
rotate, gallery, typo-tolerant search, EXIF
ImageDescription, light/dark switch (lite follows the system), HEIC/RAW.

## Limits

- JPEG only. A named photo's keywords and caption are replaced; other metadata is kept.
- A reload keeps the names (see above) but not the photos: add them again.
- One ZIP holds up to 4 GB; on a phone, export in batches of a few hundred.

## License

All rights reserved. No use, copying, modification or redistribution without written
permission; see [LICENSE](LICENSE). Third-party parts stay under their own licences.
