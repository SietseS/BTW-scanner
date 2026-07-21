import { describe, expect, it } from 'vitest';
import {
  OTHER_CARD_ID,
  cardAllowsCashback,
  cardLabel,
  matchSelectableCard,
  paymentCards,
  selectableCards,
} from './cards';

// De twee privékaarten zijn een harde eis: volledig uitgesloten van selectie,
// OCR-auto-keuze en BTW-teruggave — maar bestaande records blijven leesbaar.
const privateCards = paymentCards.filter((c) => !c.cashbackEligible);

describe('privékaarten zijn volledig uitgesloten', () => {
  it('de registry bevat de twee (uit env geladen) privékaarten', () => {
    // De echte kaarten komen uit VITE_EXCLUDED_CARDS; in de tests zijn dat de
    // verzonnen waarden uit vitest.config.ts. Zo staan er geen echte nummers in.
    expect(privateCards.map((c) => c.last4).sort()).toEqual(['1234', '5678']);
  });

  it('privékaarten zijn nooit selecteerbaar in de UI', () => {
    const ids = selectableCards().map((c) => c.id);
    for (const c of privateCards) expect(ids).not.toContain(c.id);
  });

  it('OCR mag een privékaart nooit auto-kiezen (wel herkennen voor de waarschuwing)', () => {
    for (const c of privateCards) {
      const match = matchSelectableCard(c.last4);
      expect(match.card).toBeUndefined();
      expect(match.privateCard?.id).toBe(c.id);
    }
  });

  it('onbekende laatste-4 matcht niets', () => {
    expect(matchSelectableCard('9999')).toEqual({});
    expect(matchSelectableCard(undefined)).toEqual({});
  });

  it('een privékaart blokkeert BTW-teruggave; al het andere niet', () => {
    for (const c of privateCards) expect(cardAllowsCashback(c.id)).toBe(false);
    expect(cardAllowsCashback(OTHER_CARD_ID)).toBe(true);
    expect(cardAllowsCashback(undefined)).toBe(true);
    expect(cardAllowsCashback('toekomstige_zakelijke_kaart')).toBe(true);
  });

  it('bestaande records met een privékaart blijven leesbaar (label werkt)', () => {
    for (const c of privateCards) expect(cardLabel(c.id)).toBe(c.label);
    expect(cardLabel(undefined)).toBe('Andere / zakelijke kaart');
  });
});
