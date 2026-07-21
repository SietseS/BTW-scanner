export interface PaymentCard {
  id: string;
  last4: string;
  label: string;
  /**
   * false = privékaart. Een privékaart is VOLLEDIG uitgesloten:
   *  - niet selecteerbaar in het kostenformulier (zie selectableCards),
   *  - wordt nooit door OCR auto-gekozen (zie matchSelectableCard),
   *  - bestaande records met deze kaart blijven leesbaar (cardLabel werkt),
   *    maar zijn nooit BTW-terugvorderbaar (zie cardAllowsCashback).
   *
   * ►► Een kaart uitsluiten of toevoegen doe je uitsluitend HIER, in deze
   *    registry — zet `cashbackEligible: false` en de rest volgt overal.
   */
  cashbackEligible: boolean;
}

/**
 * De uitgesloten privékaarten komen uit de omgeving (env), NIET uit de broncode,
 * zodat echte kaartnummers nooit in versiebeheer/GitHub belanden. Zet ze in een
 * lokaal `.env`-bestand (gitignored) — zie `.env.example` voor het formaat:
 *
 *   VITE_EXCLUDED_CARDS="1234:Bank ••1234 (privé);5678:Creditcard ••5678 (privé)"
 *
 * Formaat: "<laatste 4 cijfers>:<label>" per kaart, kaarten gescheiden door ";".
 * Zonder waarde zijn er simpelweg geen uitgesloten kaarten (alles telt als zakelijk).
 */
export function parseExcludedCards(raw: string | undefined): PaymentCard[] {
  if (!raw) return [];
  return raw
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((entry) => {
      const sep = entry.indexOf(':');
      const last4 = (sep === -1 ? entry : entry.slice(0, sep)).trim();
      const label = sep === -1 ? `Privékaart ••${last4}` : entry.slice(sep + 1).trim();
      return { id: `priv_${last4}`, last4, label, cashbackEligible: false };
    });
}

// Alle bekende kaarten = de uitgesloten privékaarten uit de env. Elke andere
// kaart (of geen kaart) telt als zakelijk en is BTW-terugvorderbaar.
export const paymentCards: PaymentCard[] = parseExcludedCards(
  import.meta.env.VITE_EXCLUDED_CARDS as string | undefined
);

/** Sentinel voor "andere / zakelijke kaart" — terugvorderbaar. */
export const OTHER_CARD_ID = 'other';

export function cardById(id?: string): PaymentCard | undefined {
  return paymentCards.find((c) => c.id === id);
}

/** Kaarten die in de UI gekozen mogen worden: alléén niet-privé kaarten. */
export function selectableCards(): PaymentCard[] {
  return paymentCards.filter((c) => c.cashbackEligible);
}

/**
 * De uitgesloten privékaarten — nooit selecteerbaar, nooit BTW-terugvorderbaar.
 * Alleen om ze in de UI zichtbaar te tonen zodat de gebruiker visueel kan
 * controleren met welke kaart er (niet) betaald is.
 */
export function excludedCards(): PaymentCard[] {
  return paymentCards.filter((c) => !c.cashbackEligible);
}

/**
 * OCR-match op de laatste 4 cijfers van de PAN. Privékaarten worden bewust
 * NOOIT gematcht voor auto-selectie; is de detectie een privékaart, dan komt
 * die terug als `privateCard` zodat de UI kan waarschuwen zonder te selecteren.
 */
export function matchSelectableCard(last4?: string): {
  card?: PaymentCard;
  privateCard?: PaymentCard;
} {
  if (!last4) return {};
  const hit = paymentCards.find((c) => c.last4 === last4);
  if (!hit) return {};
  return hit.cashbackEligible ? { card: hit } : { privateCard: hit };
}

export function cardLabel(id?: string): string {
  if (!id || id === OTHER_CARD_ID) return 'Andere / zakelijke kaart';
  return cardById(id)?.label ?? 'Onbekend';
}

/** Een bekende privékaart blokkeert teruggave; al het andere is terugvorderbaar. */
export function cardAllowsCashback(cardId?: string): boolean {
  const c = cardById(cardId);
  return c ? c.cashbackEligible : true;
}
