# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A **100% local, browser-based** tool (no server, no cloud, no accounts) for recording Dutch
receipts as **cost records** with a verified BTW (VAT) breakdown, modeled on the Gekko Costs app.
You drag in a receipt photo, on-device OCR (tesseract.js, fully offline) pre-fills the
total/BTW/date/store/card, you verify or correct the values, pick a payment method + category
(kostensoort), and save. Records persist in IndexedDB and are mirrored to always-current
`kosten.csv` / `kosten.xlsx` files.

All user-facing copy is Dutch. Keep it that way when adding UI. See `README.md` for the
non-technical (Dutch) user guide.

**History:** this repo once held a React Native/Expo app with an OpenAI backend; that is fully
gone. Everything runs in the browser.

## Running it

```bash
npm install        # postinstall kopieert de Tesseract-assets naar public/tesseract/
npm run dev        # Vite dev server op http://localhost:5173
npm run build      # tsc -b + vite build (productiebundel in dist/)
npm run typecheck  # tsc --noEmit (dekt ook e2e/, scripts/ en de configs)
npm test           # Vitest unit tests (src/**/*.test.ts)
npm run test:e2e   # Playwright end-to-end (start zelf een dev-server op :5175)
```

OCR is **fully offline**: worker, WASM core and Dutch traineddata are copied from node_modules
into `public/tesseract/` by `scripts/copy-tesseract-assets.mjs` (postinstall; the folder is
gitignored). No CDN is contacted at runtime. When upgrading `tesseract.js`, re-run `npm install`
so the assets stay version-matched.

## Architecture

Vite + React 18 + TypeScript SPA, client-side routing via `react-router-dom`. Views under
[src/views/](src/views/):

- **CaptureView** — drag/upload (JPEG/PNG/HEIC), rotate, confirm → runs OCR.
- **DetermineCostView** — the core form; OCR-prefilled fields carry a blue "OCR" chip until the
  user edits them, inconsistent values are amber ("controleer dit") with warnings listed on top.
- **OverviewView** (home) — costs grouped by quarter; "+" FAB → Capture; ⚙️ → Settings; shows the
  "koppeling hervatten" banner when file permissions lapsed after a browser restart.
- **CostDetailView** — one cost + its image; PDF archive; user-gated image/record deletion.
- **LedgerView** — all costs with combinable filters (jaar, kwartaal, categorie,
  betaalmethode/kaart, datumbereik, bedragbereik, vrije tekst), sums that follow the filters, and
  CSV/Excel export with an "alles of gefilterd" choice.
- **SettingsView** — theme picker, file binding controls, storage management (per-record and bulk
  photo cleanup, sizes shown).

Shared state is one React context in [src/state.tsx](src/state.tsx): `costs` plus a transient
`pending` object carrying the confirmed image blob + OCR result from CaptureView to
DetermineCostView. **Gotcha already hit:** anything handed between views this way must be real
React state listed in the context's `useMemo` deps — a ref won't re-render consumers.

## Services ([src/services/](src/services/))

- **store.ts** — IndexedDB (`idb-keyval`) is the source of truth: `CostRecord[]`, image blobs
  (`img:<id>`), PDF blobs (`pdf:<id>`). `withDerived()` is THE one place derived fields (jaar,
  kwartaal, btw_totaal, netto, btw_terugvorderbaar) are computed, at write time.
  `deleteImageBlob()` enforces the photo-deletion invariant at service level (throws without a
  PDF). `storageBreakdown()` powers the storage screen.
- **totals.ts** — `sumCosts()` / `groupByQuarter()`: the ONLY way any total is computed. Overview,
  ledger and exports all add up through here; `totals.test.ts` proves overzicht = grootboek =
  CSV = XLSX.
- **export.ts** — one `CSV_COLUMNS` definition drives both `kosten.csv` (RFC-4180, CRLF) and
  `kosten.xlsx` (SheetJS from the official CDN tarball, numeric amount columns via
  `NUMERIC_COLUMNS`). Includes `parseCsv` (round-trip tests) and `escapeCsvInjection` (cells
  starting with `=`, `+`, `@` get an apostrophe prefix). `xlsx` is imported dynamically.
- **files.ts** — File System Access binding (Chrome/Edge). Handles persist in IndexedDB and
  survive refreshes; after a browser restart permission drops to "prompt", background sync then
  skips writes and the UI shows a resume button (`resumeBindings()` must run inside a user
  gesture). `syncBoundFiles()` rewrites both files on every mutation and stamps
  `lastSyncedAt`; `subscribeBindings()` feeds live status to the views.
- **image.ts** — HEIC→JPEG via `heic-to` (dynamic import; the older `heic2any` fails on real
  iPhone HEICs with ERR_LIBHEIF — don't switch back), canvas rotate/downscale, and
  `preprocessForOcr()` (see below).
- **imageOps.ts** — pure pixel math, no DOM, unit-tested: grayscale, contrast stretch, Otsu,
  adaptive (integral-image) binarization, `removeLargeBlobs` (dense crease/shadow blobs only —
  sparse text linked by a thin fold line is kept), `detectPaperRect` (find the receipt on the
  table), `estimateSkewAngle` (projection-profile deskew).
- **ocr.ts** — tesseract.js **v6** (one reusable worker via `createWorker`; logger lives on the
  worker; only `text` output; `data.confidence` still exists; PSM `SINGLE_COLUMN`). Reads both
  preprocessing candidates (binary + grayscale) and keeps the best usable score; near-empty text
  gets a HIGH confidence from Tesseract and is explicitly excluded from winning. 90/180/270°
  retries only when the upright score is weak.
- **parseReceipt.ts** — the pure parser (no tesseract import). Validation-first: dates must be
  plausible (not future, not > ~7 years old, "Vervaldatum" lines skipped) else left empty;
  amounts must be mutually consistent (21%-BTW ≈ 21/121 of total; netto + BTW = totaal; totals
  are repaired/derived from netto + BTW when the TOTAAL line is garbled) else flagged via
  `warnings` + `checkFields`; store names only when a known brand or a clean header line remains
  ("gE — Jodi á" style garbage yields an empty field). Also: masked-PAN last4 (three routes,
  incl. brand-adjacent), payment-method and category suggestions (tanken → Brandstof, parkeren →
  Parkeren, …).
- **pdf.ts** — `jspdf` (dynamic import) one-page A4 archive.

Money rounding lives in [src/util/money.ts](src/util/money.ts) (`round2`, `btwShare` for the 🧮
calculator, `parseAmountInput`) — use those, never ad-hoc `Math.round`.

## The OCR pipeline & its fixtures — the part that will bite you

`preprocessForOcr` (image.ts): find & crop the receipt (`detectPaperRect`) → redraw the crop at
OCR resolution from the source photo → grayscale → contrast stretch → adaptive binarization →
`removeLargeBlobs` → deskew. It yields **two candidates** (clean binary + stretched grayscale);
ocr.ts picks the best-scoring read. Cropping is what made OCR usable: recognizing the whole photo
drowned Tesseract in wood-grain noise (confidence ~26); the cropped pipeline reads the fixtures at
~70 in ~1-2 s.

**The parser is tested exclusively against real OCR output**, checked in at
[src/services/__fixtures__/](src/services/__fixtures__/) (`avia.ocr.txt`, `shell.ocr.txt`) and
generated by `node scripts/capture-ocr-fixtures.mjs` (spins up Vite + headless Chromium and runs
the app's actual pipeline on [e2e/fixtures/](e2e/fixtures/)). Regenerate after touching
preprocessing/OCR settings, then make the parser tests pass again. Real noise the parser handles
(all observed on these receipts — keep the test cases): VAT rate garbled (`21.00` → `Ze`/`2000`),
decimals dropped (`21,52` → `€ 2152`, read as cents), spaces inside amounts (`102. 48`),
`TOTAAL` → `TOALN` with the amount mangled (total then repaired from netto + BTW), masked PAN as
`kkkkkkkkkkk 1002` or `voids k3902f`. `scripts/debug-preprocess.mjs` dumps the preprocessed PNGs
when you need to see what Tesseract sees. Expected end-to-end values: AVIA €128,11 / €22,23 BTW
(paid with private Amex ••1002), Shell €124,00 / €21,52 BTW (paid with private ABN ••3902).

## BTW cashback & the two excluded private cards (hard requirement)

Whether BTW is reclaimable is decided by the **specific card**:
[src/constants/cards.ts](src/constants/cards.ts) is the single place to add/exclude cards. A card
with `cashbackEligible: false` (the two private cards, ••3902 and ••1002) is **fully excluded**:
not selectable in the form, never auto-picked from the OCR'd PAN (`matchSelectableCard` returns it
separately so the form can warn), and existing records keep a readable label but are never
`btw_terugvorderbaar`. Both test receipts were paid with exactly these private cards — the E2E
asserts the warning + non-selection.

## PDF archive & user-gated image deletion (invariant)

"PDF maken" stores the PDF and sets `pdfGenerated`. Only then can the original photo be deleted —
always behind an explicit confirmation dialog (detail view and storage screen), never
automatically. `deleteImageBlob()` throws without a PDF, and `store.test.ts` pins that. Deleting a
whole record (always possible, also with confirmation) removes record + photo blob + PDF blob and
rewrites the bound files.

## Tests

- **Vitest** (`npm test`, node env; setup polyfills fake-indexeddb, localStorage and Node's Blob —
  happy-dom's Blob doesn't survive fake-indexeddb's structured clone): parser vs real fixtures,
  money/calculator rounding (21/121, 9/109), withDerived + cashback rules, CSV round-trip +
  injection, XLSX numeric columns, totals consistency, deletion invariant, imageOps (incl. deskew
  sign & paper detection).
- **Playwright** (`npm run test:e2e`): the full flow with real OCR (upload shell.jpg → verify
  prefill → correct → save → overview/ledger/CSV totals → filters → PDF → photo delete → record
  delete), private-card exclusion, HEIC decode (works headless via WASM), theme picker + storage
  screen, manual entry + calculator.

When adding a dependency, remember Vite may need a dev-server restart ("Outdated Optimize Dep").
