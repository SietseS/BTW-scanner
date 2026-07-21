export interface ProductCategory {
  id: string;
  label: string;
  icon: string;
  isCustom?: boolean;
}

export type PaymentMethodId = 'cash_private' | 'bank' | 'creditcard' | 'unpaid';

export interface PaymentMethod {
  id: PaymentMethodId;
  label: string;
  icon: string;
  /** Korte toelichting onder het label: welke kaarten/vormen hieronder vallen. */
  hint?: string;
}

export interface CostRecord {
  id: string;
  date: string; // YYYY-MM-DD
  year: number; // derived at write time
  quarter: 1 | 2 | 3 | 4; // derived at write time
  description: string; // omschrijving
  storeName?: string; // OCR-detected, editable
  totalInclBtw: number;
  btw21: number;
  btw9: number;
  btwExempt: boolean; // Vrijgesteld van BTW
  btwReversed: boolean; // BTW verlegd
  totalBtw: number; // derived = btw21 + btw9
  netto: number; // derived = totalInclBtw - totalBtw
  paymentMethod: PaymentMethodId;
  cardId?: string; // which payment card (identifies private cards for cashback)
  categoryId: string; // kostensoort
  isDeductible: boolean;
  cashbackEligible: boolean; // derived: is the BTW reclaimable from the Belastingdienst
  imageName?: string; // receipt image blob in IndexedDB, keyed by id; cleared when deleted
  pdfGenerated: boolean; // a PDF archive has been produced + approved
  imageDeleted: boolean; // original image removed after PDF approval (user-confirmed)
  createdAt: string; // ISO
}

/** A cost before derived fields + id/createdAt are stamped on save. */
export type CostDraft = Omit<
  CostRecord,
  'id' | 'year' | 'quarter' | 'totalBtw' | 'netto' | 'cashbackEligible' | 'createdAt'
>;

/** Fields the OCR parser can pre-fill; used to flag "controleer dit" per field. */
export type ParsedField = 'total' | 'btw21' | 'btw9' | 'date' | 'storeName';

/**
 * Values the OCR parser may extract from a receipt. All optional / best-effort:
 * every value is a suggestion the user verifies in the form. Fields listed in
 * `checkFields` failed a consistency check and are highlighted; `warnings`
 * carries the matching Dutch messages.
 */
export interface ParsedReceipt {
  total?: number;
  btw21?: number;
  btw9?: number;
  date?: string; // YYYY-MM-DD, only when plausible (not future, not ancient)
  storeName?: string; // only when a recognizable name was found
  cardLast4?: string; // last 4 digits of the masked PAN, if detected
  paymentMethod?: PaymentMethodId; // suggestion from receipt text
  categoryId?: string; // kostensoort suggestion (tanken → Brandstof, …)
  warnings: string[];
  checkFields: ParsedField[];
  rawText: string;
}
