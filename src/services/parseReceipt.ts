import { ParsedField, ParsedReceipt, PaymentMethodId } from '../types';
import { round2 } from '../util/money';

/**
 * Best-effort parser voor (ruizige) Nederlandse bon-OCR-tekst. Kernprincipes:
 *
 *  1. Elke waarde is een SUGGESTIE — het formulier blijft volledig bewerkbaar.
 *  2. Valideren boven overnemen: datums moeten plausibel zijn, bedragen moeten
 *     onderling kloppen (21%-BTW ≈ 21/121 van het totaal, netto + BTW = totaal),
 *     winkelnamen alleen bij een herkenbare regel. Een leeg veld is beter dan
 *     onzin die de gebruiker moet terugdraaien.
 *  3. Echte OCR-ruis wordt verwacht en opgevangen: het BTW-percentage kan
 *     verminken ("21.00" → "Ze"), decimale punten kunnen wegvallen
 *     ("21,52" → "2152", "102,48" → "10248"). Zie de fixtures in __fixtures__/.
 *
 * Deze module is bewust puur (geen tesseract, geen DOM) zodat hij in Vitest
 * tegen echte OCR-teksten getest wordt.
 */

export interface ParseOptions {
  /** "Vandaag" voor datumvalidatie — injecteerbaar voor tests. */
  now?: Date;
}

// ---- bedragen ---------------------------------------------------------------

// Geldbedrag: "128.11", "124,00", "1.234,56" — en met OCR-spatieruis na het
// decimaalteken: "102. 48". Bewust NIET: "2.679" (3 decimalen = literprijs/
// volume, geen geld) of losse gehele getallen.
const MONEY_RE = /(?<!\d)(\d{1,3}(?:\.\d{3})+,\s?\d{2}|\d{1,4}[.,]\s?\d{2})(?!\d)/g;

/** Normaliseer een NL/gemengde geldnotatie naar een getal. */
export function normalizeAmount(raw: string): number | undefined {
  let s = raw.replace(/[^\d.,]/g, '');
  if (!s) return undefined;
  const hasDot = s.includes('.');
  const hasComma = s.includes(',');
  if (hasDot && hasComma) {
    // Het meest rechtse scheidingsteken is het decimaalteken.
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(/,/g, '');
  } else if (hasComma) {
    s = s.replace(',', '.');
  }
  const n = parseFloat(s);
  return Number.isFinite(n) && n < 100000 ? n : undefined;
}

function moneyOnLine(line: string): number[] {
  return [...line.matchAll(MONEY_RE)]
    .map((m) => normalizeAmount(m[1]))
    .filter((n): n is number => n !== undefined);
}

/**
 * Zoals moneyOnLine, maar met de gedocumenteerde OCR-ruisgevallen: is er geen
 * net bedrag, lees dan een euro-geprefixt geheel getal als centen
 * ("€ 2152" → 21.52 — de decimale punt is door OCR weggevallen).
 */
export function readAmounts(line: string): number[] {
  const strict = moneyOnLine(line);
  if (strict.length) return strict;
  // Het valutateken mag geen letterstaart van een woord zijn ("code 543814"),
  // en na de cijfers mag geen decimaalteken meer komen ("€ 102. 48" is een
  // gewoon bedrag met spatieruis, geen weggevallen decimaalpunt).
  return [...line.matchAll(/(?<![\p{L}\d])[€£eE]\s?(\d{3,6})(?![\d.,])/gu)]
    .map((m) => Number(m[1]) / 100)
    .filter((n) => Number.isFinite(n) && n < 100000);
}

// ---- datums -----------------------------------------------------------------

const MONTHS: Record<string, string> = {
  jan: '01', feb: '02', mrt: '03', maa: '03', apr: '04', mei: '05', jun: '06',
  jul: '07', aug: '08', sep: '09', okt: '10', nov: '11', dec: '12',
};

const NOT_A_RECEIPT_DATE = /vervaldatum|geldig\s*(tot|t\/m)|expir|exp\.?\s*date|houdbaar/i;

function isPlausibleDate(y: number, m: number, d: number, now: Date): boolean {
  if (y < 1990 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const date = new Date(y, m - 1, d);
  // JS Date corrigeert 31-02 stilzwijgend naar maart — dat is dus geen echte datum.
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return false;
  const upper = new Date(now.getTime() + 36 * 3600 * 1000); // kleine klokafwijking toestaan
  const lower = new Date(now.getFullYear() - 7, now.getMonth(), now.getDate());
  return date <= upper && date >= lower;
}

function dateCandidatesOnLine(line: string): Array<{ y: number; m: number; d: number }> {
  const out: Array<{ y: number; m: number; d: number }> = [];
  for (const m of line.matchAll(/(?<!\d)(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(?!\d)/g)) {
    let y = Number(m[3]);
    if (m[3].length === 2) y += 2000;
    out.push({ d: Number(m[1]), m: Number(m[2]), y });
  }
  for (const m of line.matchAll(/(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/g)) {
    out.push({ y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) });
  }
  for (const m of line.matchAll(/(?<!\d)(\d{1,2})\s+([a-z]{3})[a-z]*\.?\s+(\d{4})(?!\d)/gi)) {
    const mm = MONTHS[m[2].toLowerCase().slice(0, 3)];
    if (mm) out.push({ d: Number(m[1]), m: Number(mm), y: Number(m[3]) });
  }
  return out;
}

/**
 * Kies een plausibele bondatum: niet in de toekomst, niet ouder dan ~7 jaar,
 * niet van een "Vervaldatum"-achtige regel. Regels met het woord "datum"
 * winnen van losse datums elders op de bon. Geen plausibele datum → undefined.
 */
export function parseReceiptDate(
  lines: string[],
  now: Date
): { date?: string; sawImplausible: boolean } {
  let labelled: string | undefined;
  let first: string | undefined;
  let sawImplausible = false;
  for (const line of lines) {
    if (NOT_A_RECEIPT_DATE.test(line)) continue;
    for (const c of dateCandidatesOnLine(line)) {
      if (!isPlausibleDate(c.y, c.m, c.d, now)) {
        sawImplausible = true;
        continue;
      }
      const iso = `${c.y}-${String(c.m).padStart(2, '0')}-${String(c.d).padStart(2, '0')}`;
      if (/\bdatum\b/i.test(line) && !labelled) labelled = iso;
      if (!first) first = iso;
    }
  }
  return { date: labelled ?? first, sawImplausible: sawImplausible && !(labelled ?? first) };
}

// ---- betaalkaart / betaalmethode ---------------------------------------------

/**
 * Laatste 4 cijfers van de gemaskeerde PAN. OCR maakt van een sterrenreeks van
 * alles ("***********XXXX", maar ook "voids kXXXXf"), dus drie routes:
 *  1. een reeks maskeringstekens direct gevolgd door 4 cijfers;
 *  2. een "kaartnummer"-regel die op 4 cijfers eindigt;
 *  3. een losse 4-cijfergroep vlak ná een kaartmerk-regel (Mastercard/…),
 *     met een jaartal-uitsluiting zodat "2026" nooit een kaart wordt.
 */
export function parseCardLast4(text: string): string | undefined {
  const m = text.match(/[*xX•·#kKH%«»¥~=]{5,}\s*(\d{4})(?![\d.,])/);
  if (m) return m[1];

  const lines = text.split(/\r?\n/);
  const numberLine = lines.find((l) => /kaartnummer|card\s?number/i.test(l));
  const tail = numberLine?.match(/(\d{4})\s*$/);
  if (tail) return tail[1];

  const brandIdx = lines.findIndex((l) =>
    /mastercard|maestro|\bvisa\b|american\s?express|\bamex\b|v[\s-]?pay/i.test(l)
  );
  if (brandIdx !== -1) {
    for (const line of lines.slice(brandIdx, brandIdx + 4)) {
      for (const g of line.matchAll(/(?<!\d)(\d{4})(?!\d)/g)) {
        if (/^(19|20)\d{2}$/.test(g[1])) continue; // jaartal, geen kaart
        return g[1];
      }
    }
  }
  return undefined;
}

function guessPaymentMethod(text: string): PaymentMethodId | undefined {
  if (/american\s?express|amex|credit\s?card|creditcard/i.test(text)) return 'creditcard';
  if (/maestro|v[\s-]?pay|betaalpas|pinpas|mastercard|\bvisa\b|contactloos|\bpin\b/i.test(text)) return 'bank';
  if (/\bcontant\b|\bcash\b/i.test(text)) return 'cash_private';
  return undefined;
}

// ---- kostensoort-suggestie ----------------------------------------------------

const CATEGORY_HINTS: Array<[RegExp, string]> = [
  // Volgorde is betekenisvol: specifieke signalen eerst.
  [/parkeren|parkeer|parking|q-?park|apcoa|interparking|p\s?\+\s?r|slagboom|uitrijkaart/i, 'parking'],
  [/euro\s?95|\be10\b|\be5\b|diesel|super\s?98|brandstof|\bpomp\b|tanken|tankstation|\bliter\b|\/\s?l\b/i, 'fuel'],
  [/\bavia\b|\bshell\b|\besso\b|\btinq\b|\btango\b|\btexaco\b|total\s?energies|\bbp\b|\bq8\b|\bgulf\b/i, 'fuel'],
  [/\bns\b.*(trein|rit|kaartje)|ov-?chipkaart|\bgvb\b|\bret\b|\bhtm\b|arriva|connexxion|treinkaartje/i, 'public_transport'],
  [/\btaxi\b|\buber\b|\bbolt\b/i, 'taxi'],
  [/hotel|overnachting|logies/i, 'accommodation'],
  [/albert\s?heijn|\bjumbo\b|\blidl\b|\baldi\b|\bdirk\b|\bspar\b|\bvomar\b|\bcoop\b|hoogvliet|supermarkt/i, 'groceries'],
  [/postnl|\bdhl\b|\bups\b|\bdpd\b|verzendkosten|pakketzegel/i, 'shipping'],
  [/apotheek|huisarts|tandarts/i, 'medical'],
  [/restaurant|\bdiner\b|eetcafe/i, 'restaurant'],
  [/koffie|caf[eé]\b|espresso|cappuccino/i, 'cafe'],
];

/** Kostensoort-suggestie uit de bontekst (tanken → Brandstof, parkeren → Parkeren, …). */
export function guessCategoryId(text: string): string | undefined {
  for (const [re, id] of CATEGORY_HINTS) if (re.test(text)) return id;
  return undefined;
}

// ---- winkelnaam ---------------------------------------------------------------

// Bekende ketens — overal in de (ruizige) tekst gematcht, zodat een verminkte
// kopregel als "AVIA Lodhetr" alsnog een schone naam oplevert.
const STORE_BRANDS: Array<[RegExp, string]> = [
  [/\bavia\b/i, 'AVIA'],
  [/\bshell\b/i, 'Shell'],
  [/\besso\b/i, 'Esso'],
  [/\btinq\b/i, 'Tinq'],
  [/\btango\b/i, 'Tango'],
  [/\btexaco\b/i, 'Texaco'],
  [/total\s?energies/i, 'TotalEnergies'],
  [/\bbp\b/, 'BP'],
  [/\bq8\b/i, 'Q8'],
  [/\bgulf\b/i, 'Gulf'],
  [/albert\s?heijn|ah\s?to\s?go/i, 'Albert Heijn'],
  [/\bjumbo\b/i, 'Jumbo'],
  [/\blidl\b/i, 'Lidl'],
  [/\baldi\b/i, 'Aldi'],
  [/\bdirk\b/i, 'Dirk'],
  [/\bspar\b/i, 'Spar'],
  [/kruidvat/i, 'Kruidvat'],
  [/\betos\b/i, 'Etos'],
  [/\bhema\b/i, 'HEMA'],
  [/\baction\b/i, 'Action'],
  [/\bgamma\b/i, 'Gamma'],
  [/\bpraxis\b/i, 'Praxis'],
  [/hornbach/i, 'Hornbach'],
  [/\bikea\b/i, 'IKEA'],
  [/mediamarkt/i, 'MediaMarkt'],
  [/coolblue/i, 'Coolblue'],
  [/\bbol\.?\s?com\b/i, 'Bol.com'],
  [/q-?park/i, 'Q-Park'],
  [/\bapcoa\b/i, 'APCOA'],
  [/interparking/i, 'Interparking'],
  [/postnl/i, 'PostNL'],
  [/mcdonald/i, "McDonald's"],
  [/burger\s?king/i, 'Burger King'],
  [/starbucks/i, 'Starbucks'],
];

// Regels die nooit een winkelnaam zijn: adressen, telefoonnummers, KVK/BTW-
// nummers, bon-jargon.
const NOT_A_STORE_LINE =
  /^\d|\d{4}\s?[A-Z]{2}\b|(straat|weg|laan|plein|dijk|kade|singel)\b|postbus|tel[.:]|fax|www\.|@|kvk|btw[-\s]?(nr|nummer)|NL\s?\d{9}\s?B\s?\d{2}|klantenbon|kassabon|transactie|goedgekeurd|bedankt|welkom|datum|totaal|\bbtw\b|kassa|terminal|ticket|factuur|parkeren|parking|tanken|brandstof|betaald|contant/i;

function cleanStoreLine(line: string): string | undefined {
  const base = line
    .replace(/[^\p{L}\p{N} &.'-]/gu, ' ') // OCR-leestekenruis (=, |, *, …) weg
    .replace(/\s+/g, ' ')
    .trim();
  if (!base) return undefined;
  // Een naam is overwegend letters; cijferbrij en streepjescodes vallen af.
  const letters = (base.match(/\p{L}/gu) ?? []).length;
  if (letters < 4 || letters / base.replace(/\s/g, '').length < 0.6) return undefined;
  // Ruistokens van 1-2 tekens ("gE", "EE") alleen aan de RANDEN wegknippen —
  // betekenisvolle korte woorden binnenin ("De", "&") blijven staan.
  const KEEP_SHORT = ['BV', 'NV', '&', 'DE', 'HET', "'T", 'VAN', 'DEN', 'EN'];
  const keep = (t: string) => t.length >= 3 || KEEP_SHORT.includes(t.toUpperCase());
  const tokens = base.split(' ');
  while (tokens.length && !keep(tokens[0])) tokens.shift();
  while (tokens.length && !keep(tokens[tokens.length - 1])) tokens.pop();
  if (!tokens.some((t) => /\p{L}{3,}/u.test(t))) return undefined;
  let s = tokens.join(' ');
  if (s.length < 4) return undefined;
  // Als het meeste van de regel als ruis is weggeknipt was het geen naam maar
  // rommel ("gE — Jodi á" → "Jodi"): liever leeg dan onzin.
  const keptLetters = (s.match(/\p{L}/gu) ?? []).length;
  if (keptLetters / letters < 0.6) return undefined;
  // Een VOLLEDIG-hoofdletters kopregel netjes titel-casen.
  if (s === s.toUpperCase()) {
    s = s
      .split(' ')
      .map((w) => (w.length > 1 ? w[0] + w.slice(1).toLowerCase() : w))
      .join(' ');
  }
  return s.slice(0, 40);
}

// Niet-globale variant voor .test() — een /g-regex muteert lastIndex bij .test().
const MONEY_TEST = new RegExp(MONEY_RE.source);

function detectStoreName(text: string, lines: string[]): string | undefined {
  for (const [re, name] of STORE_BRANDS) if (re.test(text)) return name;
  // Geen bekende keten: probeer de bovenste regels, houd de eerste die tot
  // iets plausibels opschoont. Liever leeg dan OCR-rommel.
  for (const line of lines.slice(0, 5)) {
    if (MONEY_TEST.test(line) || NOT_A_STORE_LINE.test(line)) continue;
    const cleaned = cleanStoreLine(line);
    if (cleaned) return cleaned;
  }
  return undefined;
}

// ---- hoofdparser ---------------------------------------------------------------

// Regels waarvan de bedragen géén geld zijn (literprijs, volume, kilometers).
const NOT_MONEY_LINE = /volume|\bliter\b|\/\s?l\b|per\s?l\b|km\b|kilometer|koers/i;

// Een heel BTW-percentage: "21%", "21,00 %", "21.00" — maar niet "21.52".
const RATE_RE = /(?<!\d)(21|9|6)(?:[.,]0{1,2})?\s*%|(?<!\d)(21|9|6)[.,]0{2}(?!\d)/;

export function parseReceiptText(text: string, opts: ParseOptions = {}): ParsedReceipt {
  const now = opts.now ?? new Date();
  const normalized = text.replace(/ /g, ' ');
  const lines = normalized
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const warnings: string[] = [];
  const checkFields: ParsedField[] = [];
  const parsed: ParsedReceipt = { rawText: text, warnings, checkFields };

  // -- datum
  const { date, sawImplausible } = parseReceiptDate(lines, now);
  if (date) parsed.date = date;
  else if (sawImplausible) {
    warnings.push('De datum op de bon is onduidelijk of onwaarschijnlijk — kies zelf de datum.');
    checkFields.push('date');
  }

  // -- betaalkaart & betaalmethode
  const last4 = parseCardLast4(normalized);
  if (last4) parsed.cardLast4 = last4;
  const pm = guessPaymentMethod(normalized);
  if (pm) parsed.paymentMethod = pm;

  // -- totaal: eerst een "TOTAAL"-regel (bedrag op dezelfde of de volgende regel)
  let total: number | undefined;
  let totalSource: 'label' | 'fallback' | 'derived' | undefined;
  for (let i = 0; i < lines.length && total === undefined; i++) {
    const low = lines[i].toLowerCase();
    if (!/\btota{1,2}l\b/.test(low) || /subtot/.test(low)) continue;
    const own = readAmounts(lines[i]);
    if (own.length) {
      total = own[own.length - 1];
      totalSource = 'label';
    } else if (lines[i + 1]) {
      const next = readAmounts(lines[i + 1]);
      // Alleen als de volgende regel (vrijwel) alleen een bedrag is.
      if (next.length === 1 && lines[i + 1].replace(/[€\s.,\dl-]/gi, '').length <= 3) {
        total = next[0];
        totalSource = 'label';
      }
    }
  }

  // -- BTW-tabellen: nette percentageregels + de "netto/btw"-kopregel met de
  //    bedragen op dezelfde of de volgende regel (het percentage zelf is in
  //    echte OCR vaak verminkt, bv. "21.00" → "Ze").
  const rateRows: Array<{ rate: number; amts: number[] }> = [];
  let pairNetto: number | undefined;
  let pairBtw: number | undefined;
  let nettoKw: number | undefined;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const low = line.toLowerCase();
    if (NOT_MONEY_LINE.test(low)) continue;

    if (nettoKw === undefined && /\bnetto\b/.test(low)) {
      const a = readAmounts(line);
      if (a.length) nettoKw = a[a.length - 1];
    }

    if (pairBtw === undefined && /netto/.test(low) && /btw/.test(low)) {
      let amts = readAmounts(line);
      if (amts.length < 2 && lines[i + 1]) amts = readAmounts(lines[i + 1]);
      if (amts.length >= 2) {
        pairNetto = Math.max(...amts);
        pairBtw = Math.min(...amts);
      }
    }

    // Een tariefregel telt alleen als hijzelf óf de regel erboven BTW-context
    // heeft — zo wordt een toevallige prijs van € 21,00 geen "21%-rij", maar
    // haalt de waarderij ónder een "BTW type % Netto"-kop het wel.
    const rm = line.match(RATE_RE);
    const btwContext = /btw|%|\btype\b|tarief/i;
    if (rm && (btwContext.test(line) || (i > 0 && btwContext.test(lines[i - 1])))) {
      const rate = Number(rm[1] ?? rm[2]);
      const stripped = line.slice(0, rm.index) + ' ' + line.slice((rm.index ?? 0) + rm[0].length);
      let amts = readAmounts(stripped);
      if (!amts.length && lines[i + 1] && !RATE_RE.test(lines[i + 1])) {
        amts = readAmounts(lines[i + 1]);
      }
      if (amts.length) rateRows.push({ rate, amts });
    }
  }

  // -- fallback-totaal: hoogste geldbedrag buiten volume/prijs-per-liter-regels
  if (total === undefined) {
    const pool = lines
      .filter((l) => !NOT_MONEY_LINE.test(l.toLowerCase()))
      .flatMap((l) => moneyOnLine(l));
    if (pool.length) {
      total = Math.max(...pool);
      totalSource = 'fallback';
    }
  }

  // -- BTW-bedrag per net percentage oplossen nu het totaal bekend is. Een
  //    bedrag tot de helft van het totaal nemen we over (de consistentiecheck
  //    verderop markeert afwijkingen); daarboven is het evident rommel.
  const btwByRate: Record<number, number> = {};
  let droppedLargeBtw = false;
  for (const { rate, amts } of rateRows) {
    if (btwByRate[rate] !== undefined) continue;
    let btw: number | undefined;
    if (amts.length >= 2) btw = Math.min(...amts);
    else if (total === undefined || amts[0] <= total * 0.5) btw = amts[0];
    else droppedLargeBtw = true;
    if (btw !== undefined) btwByRate[rate] = round2(btw);
  }

  let btw21: number | undefined = btwByRate[21];
  let btw9: number | undefined = btwByRate[9] ?? btwByRate[6];
  const netto = nettoKw ?? pairNetto;

  // -- herstel BTW uit het tabel-paar of uit totaal − netto als de nette
  //    percentageregel door OCR-ruis is gesneuveld
  if (btw21 === undefined && btw9 === undefined) {
    if (droppedLargeBtw) {
      warnings.push('Een BTW-bedrag op de bon was onwaarschijnlijk groot en is genegeerd.');
    }
    const recovered =
      pairBtw ?? (total !== undefined && netto !== undefined ? round2(total - netto) : undefined);
    if (recovered !== undefined && recovered > 0) {
      // Tarief bepalen: de verhouding BTW/netto is betrouwbaarder dan een
      // (mogelijk verminkt) percentage-token.
      const base = netto ?? (total !== undefined ? total - recovered : undefined);
      const ratio = base ? recovered / base : undefined;
      if (ratio !== undefined && Math.abs(ratio - 0.09) < 0.02) btw9 = recovered;
      else if (ratio !== undefined && Math.abs(ratio - 0.21) < 0.03) btw21 = recovered;
      else if (/(?<!\d)[96][.,]0{1,2}\s*%/.test(normalized)) btw9 = recovered;
      else btw21 = recovered; // standaardtarief als redelijke aanname
    }
  }

  // -- totaal herstellen/afleiden uit netto + BTW als de rekensom dat afdwingt.
  //    De TOTAAL-regel is in echte OCR geregeld onleesbaar ("TOALN € i24.00");
  //    netto + BTW is dan een hardere bron dan "het hoogste bedrag op de bon".
  {
    const btwSum = round2((btw21 ?? 0) + (btw9 ?? 0));
    if (netto !== undefined && btwSum > 0) {
      const derived = round2(netto + btwSum);
      const mismatch = total !== undefined && Math.abs(derived - total) > 0.02;
      if (total === undefined || (mismatch && (totalSource === 'fallback' || total < netto))) {
        total = derived;
        totalSource = 'derived';
        warnings.push(
          'Het totaal was niet (goed) leesbaar; berekend als netto + BTW van de bon — controleer dit.'
        );
        checkFields.push('total');
      }
    }
    if (totalSource === 'fallback') {
      warnings.push(
        'Geen regel met "TOTAAL" gevonden; het hoogste bedrag op de bon is als totaal ingevuld — controleer dit.'
      );
      checkFields.push('total');
    }
  }

  // -- consistentie-validatie ("controleer dit" in plaats van blind overnemen)
  if (total !== undefined) {
    const btwSum = (btw21 ?? 0) + (btw9 ?? 0);
    if (btwSum >= total && btwSum > 0) {
      warnings.push('De gevonden BTW-bedragen zijn groter dan het totaal en zijn genegeerd.');
      btw21 = undefined;
      btw9 = undefined;
    } else {
      if (btw21 !== undefined && btw9 === undefined) {
        const expected = round2((total * 21) / 121);
        if (Math.abs(btw21 - expected) > Math.max(0.03, total * 0.01)) {
          warnings.push(
            `De 21%-BTW (€ ${btw21.toFixed(2)}) wijkt af van 21/121 van het totaal (€ ${expected.toFixed(2)}) — controleer de bedragen.`
          );
          checkFields.push('btw21', 'total');
        }
      }
      if (btw9 !== undefined && btw21 === undefined) {
        const expected = round2((total * 9) / 109);
        if (Math.abs(btw9 - expected) > Math.max(0.03, total * 0.01)) {
          warnings.push(
            `De 9%-BTW (€ ${btw9.toFixed(2)}) wijkt af van 9/109 van het totaal (€ ${expected.toFixed(2)}) — controleer de bedragen.`
          );
          checkFields.push('btw9', 'total');
        }
      }
      if (netto !== undefined && (btw21 !== undefined || btw9 !== undefined)) {
        const sum = round2(netto + (btw21 ?? 0) + (btw9 ?? 0));
        if (Math.abs(sum - total) > 0.02) {
          warnings.push(
            `Netto + BTW (€ ${sum.toFixed(2)}) is niet gelijk aan het totaal (€ ${total.toFixed(2)}) — controleer de bedragen.`
          );
          checkFields.push('total');
        }
      }
    }
  }

  if (total !== undefined) parsed.total = round2(total);
  if (btw21 !== undefined && btw21 > 0) parsed.btw21 = round2(btw21);
  if (btw9 !== undefined && btw9 > 0) parsed.btw9 = round2(btw9);

  // -- winkel & kostensoort
  parsed.storeName = detectStoreName(normalized, lines);
  const cat = guessCategoryId(normalized);
  if (cat) parsed.categoryId = cat;

  return parsed;
}
