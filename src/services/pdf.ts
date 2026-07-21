import { CostRecord } from '../types';
import { findCategory } from '../constants/categories';
import { paymentMethodLabel } from '../constants/paymentMethods';
import { cardLabel } from '../constants/cards';

function euro(n: number): string {
  return `EUR ${n.toFixed(2)}`;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(new Error('Kon afbeelding niet lezen'));
    r.readAsDataURL(blob);
  });
}

function imageSize(dataUrl: string): Promise<{ w: number; h: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
    img.onerror = () => reject(new Error('Kon afbeelding niet laden'));
    img.src = dataUrl;
  });
}

/** Build a one-page A4 PDF archive of a cost, with the receipt image embedded. */
export async function generateCostPdf(record: CostRecord, image?: Blob): Promise<Blob> {
  const { jsPDF } = await import('jspdf'); // dynamisch: houdt de startbundel klein
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const margin = 16;
  let y = margin;

  doc.setFontSize(20);
  doc.setFont('helvetica', 'bold');
  doc.text('Kostenbon', margin, y);
  y += 8;
  doc.setDrawColor(200);
  doc.line(margin, y, pageW - margin, y);
  y += 8;

  const rows: Array<[string, string]> = [
    ['Winkel', record.storeName || '-'],
    ['Omschrijving', record.description || '-'],
    ['Datum', `${record.date}  (Q${record.quarter} ${record.year})`],
    ['Categorie', findCategory(record.categoryId)?.label ?? record.categoryId],
    ['Betaald met', paymentMethodLabel(record.paymentMethod)],
    ['Betaalkaart', cardLabel(record.cardId)],
    ['Totaal incl. BTW', euro(record.totalInclBtw)],
    ['Netto', euro(record.netto)],
    ['BTW 21%', euro(record.btw21)],
    ['BTW 9%', euro(record.btw9)],
    ['BTW totaal', euro(record.totalBtw)],
    ['Vrijgesteld van BTW', record.btwExempt ? 'ja' : 'nee'],
    ['BTW verlegd', record.btwReversed ? 'ja' : 'nee'],
    ['Aftrekbaar', record.isDeductible ? 'ja' : 'nee'],
    ['BTW terugvorderbaar', record.cashbackEligible ? 'ja' : 'nee'],
  ];

  doc.setFontSize(11);
  for (const [k, v] of rows) {
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(120);
    doc.text(k, margin, y);
    doc.setTextColor(20);
    doc.setFont('helvetica', 'bold');
    doc.text(v, margin + 55, y);
    y += 7;
  }

  y += 4;
  if (image) {
    try {
      const dataUrl = await blobToDataUrl(image);
      const { w, h } = await imageSize(dataUrl);
      const maxW = pageW - margin * 2;
      const maxH = doc.internal.pageSize.getHeight() - y - margin;
      const scale = Math.min(maxW / w, maxH / h);
      const drawW = w * scale;
      const drawH = h * scale;
      doc.setDrawColor(220);
      doc.text('Bon:', margin, y);
      y += 4;
      doc.addImage(dataUrl, 'JPEG', margin, y, drawW, drawH);
    } catch {
      doc.setTextColor(150);
      doc.text('(bon-afbeelding kon niet worden ingesloten)', margin, y);
    }
  }

  return doc.output('blob');
}

/** Open a PDF blob in a new browser tab for review. */
export function openPdf(blob: Blob): void {
  const url = URL.createObjectURL(blob);
  window.open(url, '_blank');
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
