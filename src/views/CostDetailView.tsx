import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useApp } from '../state';
import { CostRecord } from '../types';
import { findCategory } from '../constants/categories';
import { paymentMethodLabel, paymentMethodIcon } from '../constants/paymentMethods';
import { cardLabel } from '../constants/cards';
import {
  getCost,
  getImage,
  getPdf,
  putPdf,
  patchRecord,
  deleteCost,
  deleteImageBlob,
} from '../services/store';
import { generateCostPdf, openPdf } from '../services/pdf';
import { euro, formatDate } from '../util/format';
import BlobImage from '../components/BlobImage';
import TopBar from '../components/TopBar';

export default function CostDetailView() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { setPending, reloadCosts } = useApp();

  const [record, setRecord] = useState<CostRecord | null>(null);
  const [image, setImage] = useState<Blob | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmImg, setConfirmImg] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    const rec = await getCost(id);
    setRecord(rec ?? null);
    if (rec && !rec.imageDeleted) setImage((await getImage(id)) ?? null);
    else setImage(null);
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (!record) {
    return (
      <>
        <TopBar title="Kosten" back="/" />
        <div className="content">
          <p className="muted">Niet gevonden.</p>
        </div>
      </>
    );
  }

  const cat = findCategory(record.categoryId);

  const makePdf = async () => {
    setBusy('PDF maken…');
    try {
      const img = record.imageDeleted ? undefined : (await getImage(id)) ?? undefined;
      const pdf = await generateCostPdf(record, img);
      await putPdf(id, pdf);
      await patchRecord(id, { pdfGenerated: true });
      await reloadCosts();
      await load();
      openPdf(pdf);
    } finally {
      setBusy(null);
    }
  };

  const viewPdf = async () => {
    const pdf = await getPdf(id);
    if (pdf) openPdf(pdf);
  };

  const doDeleteImage = async () => {
    setConfirmImg(false);
    setBusy('Afbeelding verwijderen…');
    try {
      await deleteImageBlob(id); // dwingt de PDF-eerst-invariant af
      await reloadCosts();
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const doDeleteCost = async () => {
    setConfirmDelete(false);
    setBusy('Kostenpost verwijderen…');
    try {
      await deleteCost(id); // record + foto + PDF weg, CSV/XLSX direct bijgewerkt
      await reloadCosts();
      navigate('/', { replace: true });
    } finally {
      setBusy(null);
    }
  };

  const edit = () => {
    setPending({ editId: id });
    navigate('/determine');
  };

  const newReceipt = () => {
    setPending(null); // schone start voor de volgende bon
    navigate('/capture');
  };

  const rows: Array<[string, string]> = [
    ['Totaal', euro(record.totalInclBtw)],
    ['Netto', euro(record.netto)],
    ['BTW 21%', euro(record.btw21)],
    ['BTW 9%', euro(record.btw9)],
    ['BTW totaal', euro(record.totalBtw)],
    ['Datum', `${formatDate(record.date)} · Q${record.quarter} ${record.year}`],
    ['Soort', cat ? `${cat.icon} ${cat.label}` : record.categoryId],
    ['Betaald met', `${paymentMethodIcon(record.paymentMethod)} ${paymentMethodLabel(record.paymentMethod)}`],
    ['Betaalkaart', cardLabel(record.cardId)],
    ['Aftrekbaar', record.isDeductible ? 'Ja' : 'Nee'],
    ['BTW terugvorderbaar', record.cashbackEligible ? 'Ja' : 'Nee'],
  ];
  if (record.btwExempt) rows.push(['BTW', 'Vrijgesteld (geen BTW van toepassing)']);
  if (record.btwReversed) rows.push(['BTW', 'Verlegd (BTW verlegd naar de afnemer)']);

  return (
    <>
      <TopBar
        title={record.description || cat?.label || 'Kosten'}
        back="/"
        actions={<button onClick={edit}>Wijzigen</button>}
      />
      <div className="content">
        <div className="card">
          <div className="detail-grid">
            {rows.map(([k, v], i) => (
              <div key={i}>
                <div className="k">{k}</div>
                <div className="v">{v}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="card">
          <p className="section-title">Bon</p>
          {image ? (
            <BlobImage blob={image} alt="Bon" className="preview-img" />
          ) : record.imageDeleted ? (
            <p className="muted">
              Originele afbeelding verwijderd — gearchiveerd als PDF.
            </p>
          ) : (
            <p className="muted">Geen afbeelding.</p>
          )}
        </div>

        <div className="card">
          <p className="section-title">Archiveren</p>
          <button className="btn" onClick={makePdf} disabled={!!busy}>
            📄 PDF maken
          </button>
          {record.pdfGenerated && (
            <>
              <button className="btn outline" style={{ marginTop: 8 }} onClick={viewPdf}>
                PDF bekijken
              </button>
              {!record.imageDeleted && (
                <button
                  className="btn danger"
                  style={{ marginTop: 8 }}
                  onClick={() => setConfirmImg(true)}
                  disabled={!!busy}
                >
                  🗑 Originele afbeelding verwijderen
                </button>
              )}
            </>
          )}
          {!record.pdfGenerated && (
            <p className="muted" style={{ marginTop: 8 }}>
              Maak eerst een PDF; daarna kun je de originele foto verwijderen.
            </p>
          )}
        </div>

        <button className="btn" onClick={newReceipt} disabled={!!busy}>
          ➕ Nieuwe bon scannen
        </button>

        <button
          className="btn outline"
          style={{ marginTop: 8 }}
          onClick={() => setConfirmDelete(true)}
          disabled={!!busy}
        >
          Kostenpost verwijderen
        </button>

        {busy && (
          <p className="muted" style={{ marginTop: 16 }}>
            <span className="spinner" /> {busy}
          </p>
        )}
        {error && <p style={{ color: 'var(--error)', marginTop: 16 }}>{error}</p>}
      </div>

      {confirmImg && (
        <div className="modal-overlay" onClick={() => setConfirmImg(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 420 }}>
            <h3 style={{ marginTop: 0 }}>Afbeelding verwijderen?</h3>
            <p>
              Weet je zeker? De foto wordt <strong>permanent verwijderd</strong> — de
              PDF blijft bewaard.
            </p>
            <div style={{ display: 'flex', gap: 12, marginTop: 16 }}>
              <button className="btn outline" onClick={() => setConfirmImg(false)}>
                Annuleren
              </button>
              <button className="btn danger" onClick={doDeleteImage}>
                Verwijderen
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmDelete && (
        <div className="modal-overlay" onClick={() => setConfirmDelete(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 420 }}>
            <h3 style={{ marginTop: 0 }}>Kostenpost verwijderen?</h3>
            <p>
              De kostenpost verdwijnt <strong>permanent</strong> uit het overzicht, het grootboek
              en de CSV/Excel-bestanden — inclusief de bijbehorende foto en PDF.
            </p>
            <div style={{ display: 'flex', gap: 12, marginTop: 16 }}>
              <button className="btn outline" onClick={() => setConfirmDelete(false)}>
                Annuleren
              </button>
              <button className="btn danger" onClick={() => void doDeleteCost()}>
                Verwijderen
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
