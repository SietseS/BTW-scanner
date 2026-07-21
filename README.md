# BTW Scanner 🧾

Een **100% lokale** app om **Nederlandse bonnetjes vast te leggen als kostenposten met een
gecontroleerde BTW-uitsplitsing**. Je sleept een foto van een bon naar de app, de ingebouwde
tekstherkenning (OCR) vult totaalbedrag, BTW, datum en winkel alvast in, jij controleert en
corrigeert, kiest betaalwijze en kostensoort, en slaat op. Alles draait in je browser — **geen
server, geen account, geen internet nodig** — en niets van je gegevens verlaat je computer.

De bonnen worden bewaard in de browseropslag (IndexedDB) en desgewenst automatisch gespiegeld naar
altijd-actuele `kosten.csv`- en `kosten.xlsx`-bestanden, zodat je ze op een zelfgekozen moment met
je boekhouder of bedrijf kunt delen.

## Welk probleem lost het op?

Zzp'ers en kleine ondernemers moeten bonnen bewaren en de BTW correct uitsplitsen. Dat handmatig
in Excel doen is foutgevoelig en tijdrovend; cloud-boekhoudpakketten sturen je bonnen naar een
externe dienst en vragen een abonnement. BTW Scanner zit daartussenin: het **automatiseert de
invoer** (OCR + validatie die 21%-BTW, netto + BTW = totaal e.d. controleert), maar houdt **alle
data lokaal** en levert een gewoon Excel-/CSV-bestand op dat je zelf beheert en deelt.

## Functies

- 📷 **Bon scannen** — sleep of upload een foto (JPEG/PNG/HEIC, ook rechtstreeks iPhone-foto's).
  De OCR draait volledig offline en vult de velden voor; onzekere waarden worden gemarkeerd.
- 🧮 **BTW-hulp** — automatische invulling bij een expliciete BTW-regel op de bon, plus rekenknopjes
  voor 21% (21/121) en 9% (9/109) uit het totaal.
- ✅ **Validatie vooraf** — de parser controleert of bedragen onderling kloppen en of de datum
  plausibel is; twijfelgevallen krijgen een waarschuwing in plaats van een blinde overname.
- 💳 **Betaalwijze & privékaarten** — duidelijke keuze tussen zakelijke en uitgesloten privékaarten;
  BTW-teruggave wordt alleen geboekt wanneer dat mag.
- 📊 **Overzicht & grootboek** — kosten gegroepeerd per kwartaal en een doorzoekbaar overzicht met
  combineerbare filters (jaar, kwartaal, categorie, betaalmethode, datum- en bedragbereik).
- 📄 **PDF-archief** — maak van elke bon een PDF; daarna mag de originele foto weg om ruimte te
  besparen (altijd na bevestiging).
- 📁 **Live Excel/CSV** — `kosten.csv` en `kosten.xlsx` worden na elke wijziging automatisch
  bijgewerkt (in Chrome/Edge, zie [Systeemvereisten](#systeemvereisten--ondersteunde-apparaten)).

## Installatie

**Vereiste software:** [Node.js](https://nodejs.org) 20.19+ of 22+ (LTS aanbevolen). `npm` wordt
met Node meegeleverd.

```bash
# 1. Repository ophalen
git clone <repository-url>
cd BTW-scanner

# 2. Dependencies installeren
npm install
```

`npm install` draait automatisch een `postinstall`-script
([scripts/copy-tesseract-assets.mjs](scripts/copy-tesseract-assets.mjs)) dat de Tesseract-OCR-assets
(worker, WASM-core en Nederlandse traineddata) naar `public/tesseract/` kopieert, zodat de
tekstherkenning volledig offline werkt. Deze map is gitignored; her-installeer na een upgrade van
`tesseract.js` zodat de assets bij de versie blijven passen.

### Belangrijkste dependencies

| Pakket | Waarvoor |
| --- | --- |
| `react`, `react-dom`, `react-router-dom` | UI en client-side routing |
| `vite`, `@vitejs/plugin-react`, `typescript` | build-tooling en typechecking |
| `tesseract.js`, `@tesseract.js-data/nld` | offline OCR + Nederlandse taaldata |
| `heic-to` | HEIC (iPhone-foto's) → JPEG in de browser |
| `idb-keyval` | opslag in IndexedDB (bron van waarheid) |
| `xlsx` (SheetJS) | genereren van `kosten.xlsx` |
| `jspdf` | PDF-archief per bon |
| `vitest`, `fake-indexeddb` | unit tests |
| `@playwright/test` | end-to-end tests |

## Gebruik

| Commando | Wat het doet |
| --- | --- |
| `npm run dev` | Start de Vite-ontwikkelserver op **http://localhost:5173** en opent de browser. |
| `npm run build` | Typecheck (`tsc -b`) + productiebundel naar `dist/`. |
| `npm run preview` | Serveert de gebouwde `dist/` lokaal ter controle. |
| `npm run typecheck` | Alleen typechecken (`tsc --noEmit`), dekt ook `e2e/`, `scripts/` en de configs. |
| `npm test` | Draait de Vitest-unit-tests eenmalig. |
| `npm run test:watch` | Vitest in watch-modus. |
| `npm run test:e2e` | Playwright end-to-end (start zelf een dev-server op poort 5175). |

De gebruikelijke start:

```bash
npm run dev
```

Laat het terminalvenster open zolang je de app gebruikt; stoppen doe je met `Ctrl + C`.

### Excel-/CSV-bestand koppelen (optioneel, Chrome/Edge)

1. Ga in de app naar ⚙️ **Instellingen → Bestandskoppeling** en kies *Excel koppelen* en/of
   *CSV koppelen*.
2. Kies waar `kosten.xlsx` / `kosten.csv` moet staan (bijv. je Documenten-map).
3. Vanaf dat moment worden die bestanden bij elke toevoeging, wijziging of verwijdering herschreven.

Na het volledig afsluiten van de browser vraagt deze uit veiligheid éénmalig opnieuw om
toestemming — klik dan op **“Koppeling hervatten”** (de app toont die knop vanzelf). In browsers
zonder deze koppeling gebruik je de exportknoppen voor een verse download.

## Systeemvereisten / Ondersteunde apparaten

De app is een client-side browser-applicatie en is daardoor **platformonafhankelijk**. Er is geen
backend en geen installatie op het apparaat van de eindgebruiker nodig zodra de app gehost is.

**Ontwikkelen / zelf draaien (met Node.js):**

- Windows, macOS of Linux met Node.js 20.19+ of 22+.

**Gebruiken in de browser:**

| | Volledige functies (incl. live Excel/CSV-koppeling) | Basis (scannen, opslaan, exporteren via download) |
| --- | --- | --- |
| **Chrome / Edge (desktop)** — Windows, macOS, Linux, ChromeOS | ✅ | ✅ |
| **Firefox / Safari (desktop)** | ❌ (geen File System Access API) | ✅ |
| **Mobiel (iOS/Android)** | ❌ | ✅ |

Aandachtspunten:

- De **live bestandskoppeling** gebruikt de File System Access API, die alleen in
  **Chrome/Edge op desktop** beschikbaar is en een **beveiligde context** vereist (`localhost`
  tijdens ontwikkeling, of `https://` bij hosting). In andere browsers werkt de app volledig,
  maar exporteer je `kosten.csv`/`kosten.xlsx` handmatig via de downloadknoppen.
- **HEIC-decodering** (iPhone-foto's) gebeurt in de browser via WebAssembly en werkt overal,
  ook headless.
- Gegevens staan **per browser en per apparaat** in IndexedDB; er is geen synchronisatie tussen
  apparaten of gebruikers. Gebruik de app steeds in dezelfde browser en exporteer regelmatig als
  back-up.

## Screenshots

> De onderstaande afbeeldingen zijn placeholders. Plaats je eigen screenshots in
> [`docs/images/`](docs/images/) onder exact deze bestandsnamen.

![Screenshot hoofdscherm](docs/images/hoofdscherm.png)
*Overzicht: kosten gegroepeerd per kwartaal.*

![Screenshot bon scannen](docs/images/bon-scannen.png)
*Een bonfoto slepen of uploaden.*

![Screenshot kosten bepalen](docs/images/kosten-bepalen.png)
*Het formulier met OCR-voorinvulling, BTW-uitsplitsing en betaalwijze.*

![Screenshot grootboek](docs/images/grootboek.png)
*Doorzoekbaar kostenoverzicht met combineerbare filters.*

## Waar staan mijn gegevens?

- Bonnen, foto's en PDF's staan **alleen op deze computer**, in de opslag van je browser
  (IndexedDB), plus in het eventueel gekoppelde `kosten.csv`/`kosten.xlsx`.
- Er gaat **niets** naar internet of een clouddienst — ook de tekstherkenning draait volledig
  lokaal. De productiebundel doet geen enkele externe netwerkaanroep.
- Ruimte besparen? ⚙️ **Instellingen → Opslag** toont hoeveel de foto's innemen en ruimt ze op
  (per bon of in één keer), maar alleen voor bonnen die al als PDF zijn gearchiveerd, en altijd
  na bevestiging.

## Projectstructuur

```
src/
  views/        Schermen (Capture, DetermineCost, Overview, CostDetail, Ledger, Settings)
  components/   Herbruikbare UI (TopBar, CategoryPicker, BlobImage)
  services/     Kernlogica: OCR, parser, opslag, totalen, export, PDF, bestandskoppeling
  constants/    Kaarten, categorieën, betaalmethoden, thema's
  util/         Geld-afronding en formattering
  state.tsx     Gedeelde React-context
e2e/            Playwright-tests + fixtures
scripts/        Build-/OCR-hulpscripts (assets kopiëren, fixtures genereren)
docs/images/    Screenshots voor deze README
```

Aanvullende technische documentatie voor ontwikkelaars staat in [CLAUDE.md](CLAUDE.md).

## Ontwikkeling & tests

```bash
npm run typecheck   # types
npm test            # unit tests (parser, totalen, export, opslag, imageOps, geld)
npm run test:e2e    # end-to-end flow met echte OCR
```

De parser wordt getest tegen **echte OCR-output** die is vastgelegd in
`src/services/__fixtures__/`. Na het aanpassen van de OCR-/preprocessing-instellingen genereer je
die opnieuw met `node scripts/capture-ocr-fixtures.mjs` en maak je de parsertests weer groen.
