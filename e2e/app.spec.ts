import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

/**
 * De volledige gebruikersflow, end-to-end met échte on-device OCR:
 * bon uploaden → OCR-voorinvulling controleren → formulier corrigeren →
 * opslaan → verschijnt in overzicht én grootboek met juiste totalen →
 * CSV-export klopt → PDF genereren → foto verwijderen (invariant) →
 * kostenpost verwijderen.
 */

const SHELL_JPG = join(here, 'fixtures', 'shell.jpg');
const AVIA_HEIC = join(here, '..', 'receipts', 'IMG_8314.HEIC');

// Vers profiel per test: IndexedDB leeg → de app begint zonder bonnen.
test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('BTW Scanner')).toBeVisible();
});

test('volledige bonnenflow: upload → OCR → corrigeren → opslaan → totalen → PDF → opruimen', async ({
  page,
}) => {
  await expect(page.getByText('Nog geen bonnen.')).toBeVisible();

  // -- Bon uploaden
  await page.getByRole('button', { name: 'Bon toevoegen' }).click();
  await expect(page).toHaveURL(/\/capture/);
  await page.locator('input[type=file]').setInputFiles(SHELL_JPG);
  await expect(page.locator('img.preview-img')).toBeVisible();

  // -- OCR draaien
  await page.getByRole('button', { name: '✓ Doorgaan' }).click();
  await expect(page).toHaveURL(/\/determine/, { timeout: 90_000 });

  // -- OCR-voorinvulling: bedragen van de echte Shell-bon (€ 124,00 / € 21,52)
  const totalInput = page.locator('.amount-row', { hasText: 'Totaal' }).locator('input');
  const btw21Input = page.locator('.amount-row', { hasText: '21% BTW' }).locator('input');
  await expect(totalInput).toHaveValue('124');
  await expect(btw21Input).toHaveValue('21.52');
  await expect(page.locator('input[type=date]')).toHaveValue('2026-07-06');
  // OCR-herkomst is zichtbaar; het herstelde totaal staat als "controleer dit" gemarkeerd
  await expect(page.locator('.ocr-chip').first()).toBeVisible();
  await expect(page.locator('.warn-box').filter({ hasText: 'netto + BTW' })).toBeVisible();
  // Kostensoort-suggestie: Brandstof
  await expect(page.getByRole('button', { name: /Brandstof/ })).toBeVisible();

  // -- Privékaart-uitsluiting: OCR ziet ••3902 (privé) → waarschuwing, maar de
  //    kaart wordt NIET auto-gekozen: "Zakelijke / andere kaart" blijft de keuze.
  await expect(
    page.locator('.warn-box').filter({ hasText: 'ABN AMRO ••3902 (privé)' })
  ).toBeVisible();
  const bizCard = page.getByRole('button', { name: /Zakelijke \/ andere kaart/ });
  const privCard = page.getByRole('button', { name: /Privé \(uitgesloten kaart\)/ });
  await expect(bizCard).toHaveClass(/selected/);
  await expect(privCard).not.toHaveClass(/selected/);

  // -- Corrigeren zoals een echte gebruiker: winkel en omschrijving aanvullen
  const storeInput = page.locator('.field', { hasText: 'Winkel' }).locator('input');
  await expect(storeInput).toHaveValue('Shell');
  await storeInput.fill('Shell Express Lochem');
  await page.locator('.field', { hasText: 'Omschrijving' }).locator('input').fill('Tanken E2E');

  // -- Opslaan → detailpagina
  await page.getByRole('button', { name: '💾 Opslaan' }).click();
  await expect(page).toHaveURL(/\/cost\//);
  await expect(page.getByText('Tanken E2E').first()).toBeVisible();
  await expect(page.getByText(/€\s?124,00/).first()).toBeVisible();
  await expect(page.getByText(/€\s?102,48/).first()).toBeVisible();
  await expect(page.getByText('BTW terugvorderbaar')).toBeVisible();
  const costUrl = page.url();

  // -- Overzicht: kwartaalkop met dezelfde totalen
  await page.goto('/');
  await expect(page.getByText('Q3')).toBeVisible();
  await expect(page.locator('.quarter-header .big')).toHaveText(/€\s?124,00/);
  await expect(page.locator('.quarter-header .btw')).toHaveText(/€\s?21,52/);
  await expect(page.getByText('Tanken E2E')).toBeVisible();

  // -- Grootboek: identieke totalen in de voetregel + terugvorderbare BTW
  await page.getByRole('button', { name: 'Overzicht' }).click();
  await expect(page).toHaveURL(/\/ledger/);
  const foot = page.locator('tfoot tr');
  await expect(foot).toContainText('Totaal (1)');
  await expect(foot).toContainText(/€\s?102,48/);
  await expect(foot).toContainText(/€\s?21,52/);
  await expect(foot).toContainText(/€\s?124,00/);
  await expect(page.getByText(/Terugvorderbare BTW/)).toContainText(/€\s?21,52/);

  // -- CSV-export bevat exact dezelfde bedragen
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'CSV', exact: true }).click(),
  ]);
  const csv = readFileSync((await download.path())!, 'utf8');
  expect(csv).toContain('totaal_incl_btw');
  const row = csv.split('\r\n').find((l) => l.includes('Tanken E2E'))!;
  expect(row).toContain('124.00');
  expect(row).toContain('21.52');
  expect(row).toContain('102.48');
  expect(row).toContain('ja'); // btw_terugvorderbaar

  // -- Grootboek-filters: zoektekst + bedragbereik vinden de bon; buiten bereik niet
  await page.getByPlaceholder('Zoek in omschrijving of winkel…').fill('tanken e2e');
  await expect(foot).toContainText('Totaal (1)');
  await page.getByPlaceholder('max').fill('50');
  await expect(page.getByText('Geen kosten voor deze filters.')).toBeVisible();
  await page.getByRole('button', { name: '✕ Filters wissen' }).click();
  await expect(foot).toContainText('Totaal (1)');

  // -- PDF maken; pas daarna mag de foto weg (invariant)
  await page.goto(costUrl);
  await expect(page.getByRole('button', { name: '🗑 Originele afbeelding verwijderen' })).toHaveCount(0);
  const popupPromise = page.waitForEvent('popup').catch(() => null); // PDF opent in nieuw tabblad
  await page.getByRole('button', { name: '📄 PDF maken' }).click();
  await expect(page.getByRole('button', { name: 'PDF bekijken' })).toBeVisible({ timeout: 30_000 });
  await popupPromise;

  // -- Foto verwijderen: altijd via expliciete bevestiging
  await page.getByRole('button', { name: '🗑 Originele afbeelding verwijderen' }).click();
  await expect(page.getByText('Afbeelding verwijderen?')).toBeVisible();
  await page.getByRole('button', { name: 'Annuleren' }).click(); // annuleren doet niets
  await expect(page.locator('.card img.preview-img')).toBeVisible();
  await page.getByRole('button', { name: '🗑 Originele afbeelding verwijderen' }).click();
  await page.getByRole('button', { name: 'Verwijderen', exact: true }).click();
  await expect(page.getByText('Originele afbeelding verwijderd — gearchiveerd als PDF.')).toBeVisible();

  // -- Kostenpost verwijderen: record + blobs weg, terug naar lege staat
  await page.getByRole('button', { name: 'Kostenpost verwijderen' }).click();
  await expect(page.getByText('Kostenpost verwijderen?')).toBeVisible();
  await page.getByRole('button', { name: 'Verwijderen', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByText('Nog geen bonnen.')).toBeVisible();
});

test('HEIC-upload (iPhone-foto) wordt in de browser naar JPEG geconverteerd', async ({ page }) => {
  await page.getByRole('button', { name: 'Bon toevoegen' }).click();
  await page.locator('input[type=file]').setInputFiles(AVIA_HEIC);
  // heic-to (libheif-WASM) decodeert de HEIC; de preview verschijnt.
  await expect(page.locator('img.preview-img')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: '✗ Opnieuw' }).click();
  await expect(page.getByText('Sleep hier een bon')).toBeVisible();
});

test('instellingen: themakiezer werkt en opslagbeheer toont de stand', async ({ page }) => {
  await page.getByRole('button', { name: 'Instellingen' }).click();
  await expect(page).toHaveURL(/\/settings/);

  // Thema wisselen zet data-theme op <html> en overleeft navigatie.
  await page.getByRole('button', { name: 'Zeegroen' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'zeegroen');
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'zeegroen');

  // Opslagbeheer: zonder bonnen geen foto's.
  await page.goto('/settings');
  await expect(page.getByText('Opslag', { exact: true })).toBeVisible();
  await expect(page.getByText('Er zijn geen opgeslagen foto’s.')).toBeVisible();
  // Terug naar het standaardthema voor de overige tests.
  await page.getByRole('button', { name: 'Groen', exact: true }).click();
});

test('handmatige invoer zonder bon + verwijderen werkt ook lang na toevoegen', async ({ page }) => {
  await page.getByRole('button', { name: 'Bon toevoegen' }).click();
  await page.getByRole('button', { name: 'Handmatig invoeren (zonder bon)' }).click();
  await expect(page).toHaveURL(/\/determine/);

  await page
    .locator('.amount-row', { hasText: 'Totaal' })
    .locator('input')
    .fill('21.49');
  await page.locator('.amount-row', { hasText: '21% BTW' }).locator('button.calc-btn').click();
  await expect(page.locator('.amount-row', { hasText: '21% BTW' }).locator('input')).toHaveValue(
    '3.73' // 21/121 van € 21,49, afgerond op centen
  );
  await page.getByRole('button', { name: /Kies een categorie/ }).click();
  await page.getByPlaceholder('Zoek categorie…').fill('parkeren');
  await page.getByRole('button', { name: /Parkeren/ }).click();
  await page.getByRole('button', { name: '💾 Opslaan' }).click();
  await expect(page).toHaveURL(/\/cost\//);

  // Verwijderen kan altijd, met bevestiging.
  await page.getByRole('button', { name: 'Kostenpost verwijderen' }).click();
  await page.getByRole('button', { name: 'Verwijderen', exact: true }).click();
  await expect(page.getByText('Nog geen bonnen.')).toBeVisible();
});
