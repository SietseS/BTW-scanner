import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../state';
import { CostDraft, ParsedField, PaymentMethodId, ProductCategory } from '../types';
import { paymentMethods } from '../constants/paymentMethods';
import {
  excludedCards,
  matchSelectableCard,
  cardAllowsCashback,
  OTHER_CARD_ID,
} from '../constants/cards';
import { deductibleByDefault, findCategory } from '../constants/categories';
import { addCost, updateCost, getCost, getImage, isCashbackEligible } from '../services/store';
import { btwShare, parseAmountInput } from '../util/money';
import { todayIso } from '../util/format';
import CategoryPicker from '../components/CategoryPicker';
import BlobImage from '../components/BlobImage';
import TopBar from '../components/TopBar';

function money(n: number | undefined): string {
  return n === undefined || n === 0 ? '' : String(n);
}

/** Welke velden heeft OCR vooringevuld? (chip verdwijnt zodra de gebruiker typt) */
type OcrField = ParsedField | 'payment' | 'card' | 'category';

/** Alleen bij een kaartbetaling (pin/bank of creditcard) speelt de privékaart-vraag. */
function methodUsesCard(id: PaymentMethodId): boolean {
  return id === 'bank' || id === 'creditcard';
}

export default function DetermineCostView() {
  const navigate = useNavigate();
  const { pending, setPending, reloadCosts } = useApp();

  const [date, setDate] = useState(todayIso());
  const [description, setDescription] = useState('');
  const [storeName, setStoreName] = useState('');
  const [total, setTotal] = useState('');
  const [btw21, setBtw21] = useState('');
  const [btw9, setBtw9] = useState('');
  const [exempt, setExempt] = useState(false);
  const [reversed, setReversed] = useState(false);
  const [categoryId, setCategoryId] = useState<string>('');
  const [payment, setPayment] = useState<PaymentMethodId>('bank');
  const [cardId, setCardId] = useState<string>(OTHER_CARD_ID);
  const [deductible, setDeductible] = useState(false);
  const [custom, setCustom] = useState<ProductCategory[]>([]);
  const [imageBlob, setImageBlob] = useState<Blob | null>(null);
  const [ocrFields, setOcrFields] = useState<Set<OcrField>>(new Set());
  const [checkFields, setCheckFields] = useState<Set<ParsedField>>(new Set());
  const [warnings, setWarnings] = useState<string[]>([]);
  const [privateCardNote, setPrivateCardNote] = useState<string | null>(null);
  const [detectedPrivateCardId, setDetectedPrivateCardId] = useState<string | null>(null);
  const editId = pending?.editId;

  // Wacht: zonder pending-context is de gebruiker hier direct naartoe genavigeerd.
  useEffect(() => {
    if (!pending) navigate('/capture', { replace: true });
  }, [pending, navigate]);

  const fromOcr = (field: OcrField) => ocrFields.has(field);
  const touch = (field: OcrField) => {
    setOcrFields((prev) => {
      if (!prev.has(field)) return prev;
      const next = new Set(prev);
      next.delete(field);
      return next;
    });
    if (field === 'total' || field === 'btw21' || field === 'btw9' || field === 'date' || field === 'storeName') {
      setCheckFields((prev) => {
        if (!prev.has(field)) return prev;
        const next = new Set(prev);
        next.delete(field);
        return next;
      });
    }
  };

  // Initialiseer vanuit een bestaand record (wijzigen) of de OCR-parse (nieuw).
  useEffect(() => {
    let cancelled = false;
    async function init() {
      if (editId) {
        const rec = await getCost(editId);
        if (!rec || cancelled) return;
        setDate(rec.date);
        setDescription(rec.description);
        setStoreName(rec.storeName ?? '');
        setTotal(money(rec.totalInclBtw));
        setBtw21(money(rec.btw21));
        setBtw9(money(rec.btw9));
        setExempt(rec.btwExempt);
        setReversed(rec.btwReversed);
        setCategoryId(rec.categoryId);
        setPayment(rec.paymentMethod);
        setCardId(rec.cardId ?? OTHER_CARD_ID);
        setDeductible(rec.isDeductible);
        const img = await getImage(editId);
        if (!cancelled) setImageBlob(img ?? null);
        return;
      }
      const p = pending?.parsed;
      if (pending?.imageBlob) setImageBlob(pending.imageBlob);
      if (!p) return;

      const filled = new Set<OcrField>();
      if (p.date) {
        setDate(p.date);
        filled.add('date');
      } else {
        // Geen plausibele datum op de bon: bewust leeg laten zodat de
        // gebruiker zelf kiest (beter leeg dan fout).
        setDate('');
      }
      if (p.storeName) {
        setStoreName(p.storeName);
        filled.add('storeName');
      }
      if (p.total) {
        setTotal(String(p.total));
        filled.add('total');
      }
      if (p.btw21) {
        setBtw21(String(p.btw21));
        filled.add('btw21');
      }
      if (p.btw9) {
        setBtw9(String(p.btw9));
        filled.add('btw9');
      }
      if (p.paymentMethod) {
        setPayment(p.paymentMethod);
        filled.add('payment');
      }
      if (p.cardLast4) {
        // Privékaarten worden hier bewust NOOIT geselecteerd (zie cards.ts).
        const match = matchSelectableCard(p.cardLast4);
        if (match.card) {
          setCardId(match.card.id);
          filled.add('card');
        } else if (match.privateCard) {
          // Bewust NIET auto-selecteren (invariant): alleen onthouden zodat de
          // gebruiker met één klik "privé betaald" kan bevestigen, plus waarschuwen.
          setDetectedPrivateCardId(match.privateCard.id);
          setPrivateCardNote(
            `Deze bon lijkt betaald met ${match.privateCard.label} — die kaart is uitgesloten van BTW-teruggave. Bevestig hieronder of dit klopt.`
          );
        }
      }
      if (p.categoryId) {
        setCategoryId(p.categoryId);
        setDeductible(deductibleByDefault.has(p.categoryId));
        filled.add('category');
      }
      setOcrFields(filled);
      setCheckFields(new Set(p.checkFields));
      setWarnings(p.warnings);
    }
    void init();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editId]);

  const totalNum = parseAmountInput(total);
  const btwTotal = useMemo(
    () => parseAmountInput(btw21) + parseAmountInput(btw9),
    [btw21, btw9]
  );
  const netto = Math.max(0, totalNum - btwTotal);
  const cashback = isCashbackEligible({
    btw21: parseAmountInput(btw21),
    btw9: parseAmountInput(btw9),
    btwExempt: exempt,
    btwReversed: reversed,
    cardId,
  });

  const fillBtw = (rate: 21 | 9) => {
    if (totalNum <= 0) return;
    const amount = btwShare(totalNum, rate);
    if (rate === 21) {
      setBtw21(String(amount));
      touch('btw21');
    } else {
      setBtw9(String(amount));
      touch('btw9');
    }
  };

  const onSelectCategory = (c: ProductCategory) => {
    setCategoryId(c.id);
    setDeductible(deductibleByDefault.has(c.id));
    touch('category');
  };

  // De betaling-vraag is één duidelijke keuze: zakelijke/andere kaart
  // (BTW terugvorderbaar) óf een van de uitgesloten privékaarten (geen
  // teruggave). "Privé" is waar als de gekozen kaart een privékaart is.
  const usesCard = methodUsesCard(payment);
  const paidPrivate = !cardAllowsCashback(cardId);
  // Welke privékaart-id koppelen we aan de "privé"-knop? Voorkeur: de door OCR
  // herkende kaart, anders de al gekozen privékaart (bij wijzigen), anders de
  // eerste uitgesloten kaart als redelijke standaard.
  const privateCardId =
    detectedPrivateCardId ?? (paidPrivate ? cardId : excludedCards()[0]?.id ?? OTHER_CARD_ID);

  const valid = totalNum > 0 && !!categoryId && !!date;

  const save = async () => {
    if (!valid) return;
    const catLabel = findCategory(categoryId, custom)?.label ?? '';
    const draft: CostDraft = {
      date,
      description: description.trim() || catLabel,
      storeName: storeName.trim() || undefined,
      totalInclBtw: totalNum,
      btw21: parseAmountInput(btw21),
      btw9: parseAmountInput(btw9),
      btwExempt: exempt,
      btwReversed: reversed,
      paymentMethod: payment,
      cardId,
      categoryId,
      isDeductible: deductible,
      pdfGenerated: false,
      imageDeleted: false,
    };

    let id = editId;
    if (editId) {
      await updateCost(editId, draft);
    } else {
      const rec = await addCost(draft, imageBlob ?? undefined);
      id = rec.id;
    }
    await reloadCosts();
    setPending(null);
    navigate(id ? `/cost/${id}` : '/', { replace: true });
  };

  const chip = (field: OcrField) =>
    fromOcr(field) ? <span className="ocr-chip" title="Door OCR ingevuld — controleer">OCR</span> : null;
  const checkClass = (field: ParsedField) => (checkFields.has(field) ? ' check' : '');

  return (
    <>
      <TopBar title={editId ? 'Kosten wijzigen' : 'Kosten bepalen'} back="/capture" />
      <div className="content">
        {imageBlob && <BlobImage blob={imageBlob} alt="Bon" className="preview-img" />}

        {warnings.length > 0 && (
          <div className="warn-box">
            <strong>Controleer de gemarkeerde velden:</strong>
            <ul>
              {warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </div>
        )}
        {privateCardNote && <div className="warn-box">⚠️ {privateCardNote}</div>}
        {ocrFields.size > 0 && (
          <p className="muted" style={{ marginTop: 0 }}>
            Velden met <span className="ocr-chip">OCR</span> zijn automatisch ingevuld — controleer
            ze; zodra je iets aanpast, is het jouw waarde.
          </p>
        )}

        <div className="card">
          <div className="field">
            <label>Datum {chip('date')}</label>
            <input
              className={checkClass('date').trim()}
              type="date"
              value={date}
              onChange={(e) => {
                setDate(e.target.value);
                touch('date');
              }}
            />
          </div>
          <div className="field">
            <label>Winkel {chip('storeName')}</label>
            <input
              className={checkClass('storeName').trim()}
              type="text"
              value={storeName}
              placeholder="Bijv. Shell Express Lochem"
              onChange={(e) => {
                setStoreName(e.target.value);
                touch('storeName');
              }}
            />
          </div>
          <div className="field">
            <label>Omschrijving</label>
            <input
              type="text"
              value={description}
              placeholder="Bijv. Tanken"
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
        </div>

        <div className="card">
          <p className="section-title">Bedragen</p>
          <div className="amount-row" style={{ marginBottom: 12 }}>
            <span className="label">Totaal (incl. BTW) {chip('total')}</span>
            <input
              className={checkClass('total').trim()}
              type="number"
              step="0.01"
              inputMode="decimal"
              value={total}
              onChange={(e) => {
                setTotal(e.target.value);
                touch('total');
              }}
            />
          </div>
          <div className="amount-row" style={{ marginBottom: 12 }}>
            <span className="label">21% BTW {chip('btw21')}</span>
            <button
              type="button"
              className="calc-btn"
              title="Bereken 21% BTW uit totaal (21/121)"
              onClick={() => fillBtw(21)}
            >
              🧮
            </button>
            <input
              className={checkClass('btw21').trim()}
              type="number"
              step="0.01"
              inputMode="decimal"
              value={btw21}
              onChange={(e) => {
                setBtw21(e.target.value);
                touch('btw21');
              }}
            />
          </div>
          <div className="amount-row" style={{ marginBottom: 12 }}>
            <span className="label">9% BTW {chip('btw9')}</span>
            <button
              type="button"
              className="calc-btn"
              title="Bereken 9% BTW uit totaal (9/109)"
              onClick={() => fillBtw(9)}
            >
              🧮
            </button>
            <input
              className={checkClass('btw9').trim()}
              type="number"
              step="0.01"
              inputMode="decimal"
              value={btw9}
              onChange={(e) => {
                setBtw9(e.target.value);
                touch('btw9');
              }}
            />
          </div>
          <p className="muted" style={{ margin: '4px 0 12px' }}>
            Netto € {netto.toFixed(2)} · BTW totaal € {btwTotal.toFixed(2)}
          </p>
          <div className="checkbox-row">
            <input
              id="exempt"
              type="checkbox"
              checked={exempt}
              onChange={(e) => setExempt(e.target.checked)}
            />
            <label htmlFor="exempt" style={{ margin: 0 }}>
              Vrijgesteld van BTW{' '}
              <span className="muted">(geen BTW van toepassing — bijv. zorg, onderwijs, verzekeringen)</span>
            </label>
          </div>
          <div className="checkbox-row">
            <input
              id="reversed"
              type="checkbox"
              checked={reversed}
              onChange={(e) => setReversed(e.target.checked)}
            />
            <label htmlFor="reversed" style={{ margin: 0 }}>
              BTW verlegd{' '}
              <span className="muted">(BTW verlegd naar de afnemer — bijv. onderaanneming of buitenland)</span>
            </label>
          </div>
        </div>

        <div className="card">
          <p className="section-title">Betaling {chip('payment')}</p>
          <div className="method-grid">
            {paymentMethods.map((m) => (
              <button
                type="button"
                key={m.id}
                className={`method-item${payment === m.id ? ' selected' : ''}`}
                onClick={() => {
                  setPayment(m.id);
                  touch('payment');
                  // Contant / nog niet betaald: er is geen kaart, dus geen
                  // privékaart-keuze — terug naar de zakelijke standaard.
                  if (!methodUsesCard(m.id)) {
                    setCardId(OTHER_CARD_ID);
                    touch('card');
                  }
                }}
              >
                <span style={{ fontSize: 20 }}>{m.icon}</span>
                <span className="method-text">
                  <span className="method-label">{m.label}</span>
                  {m.hint && <span className="method-hint">{m.hint}</span>}
                </span>
              </button>
            ))}
          </div>

          {usesCard && (
            <>
              <div className="field" style={{ marginTop: 16, marginBottom: 0 }}>
                <label>Met welke kaart betaald? {chip('card')}</label>
                <div className="method-grid">
                  <button
                    type="button"
                    className={`method-item${!paidPrivate ? ' selected' : ''}`}
                    onClick={() => {
                      setCardId(OTHER_CARD_ID);
                      touch('card');
                    }}
                  >
                    <span style={{ fontSize: 20 }}>💳</span>
                    <span className="method-text">
                      <span className="method-label">Zakelijke / andere kaart</span>
                      <span className="method-hint">BTW terugvorderbaar</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className={`method-item${paidPrivate ? ' selected' : ''}`}
                    onClick={() => {
                      setCardId(privateCardId);
                      touch('card');
                    }}
                  >
                    <span style={{ fontSize: 20 }}>🚫</span>
                    <span className="method-text">
                      <span className="method-label">Privé (uitgesloten kaart)</span>
                      <span className="method-hint">Geen BTW-teruggave</span>
                    </span>
                  </button>
                </div>
              </div>

              <div className="excluded-cards" style={{ marginTop: 12 }}>
                <span className="excluded-cards-title">🚫 Uitgesloten privékaarten:</span>
                <ul>
                  {excludedCards().map((c) => (
                    <li key={c.id}>{c.label}</li>
                  ))}
                </ul>
                <span className="muted">
                  Betaald met een van deze twee kaarten? Kies dan “Privé (uitgesloten kaart)”
                  hierboven — dan wordt de BTW niet als terugvorderbaar geboekt.
                </span>
              </div>
            </>
          )}

          <p
            className="badge"
            style={{
              marginTop: 12,
              background: cashback ? 'var(--btw-zero)' : 'var(--text-secondary)',
            }}
          >
            {cashback ? '✓ BTW terugvorderbaar' : '✗ Geen BTW-teruggave'}
          </p>
        </div>

        <div className="card">
          <CategoryPicker
            selectedId={categoryId}
            onSelect={onSelectCategory}
            customCategories={custom}
            onAddCustom={(c) => setCustom((prev) => [...prev, c])}
          />
          {fromOcr('category') && (
            <p className="muted" style={{ margin: '4px 0 8px' }}>
              <span className="ocr-chip">OCR</span> Kostensoort voorgesteld op basis van de bon.
            </p>
          )}
          <div className="checkbox-row" style={{ marginTop: 8 }}>
            <input
              id="deductible"
              type="checkbox"
              checked={deductible}
              onChange={(e) => setDeductible(e.target.checked)}
            />
            <label htmlFor="deductible" style={{ margin: 0 }}>
              Zakelijk aftrekbaar{' '}
              <span className="muted">
                (telt als zakelijke kost voor de inkomstenbelasting — staat los van de BTW-teruggave
                en van de betaalkaart hierboven)
              </span>
            </label>
          </div>
        </div>

        <button className="btn" disabled={!valid} onClick={save}>
          💾 Opslaan
        </button>
        {!valid && (
          <p className="muted" style={{ marginTop: 8 }}>
            Vul minimaal een datum, totaalbedrag en kostensoort in.
          </p>
        )}
      </div>
    </>
  );
}
