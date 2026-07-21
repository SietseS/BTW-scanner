import { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../state';
import { themes, getTheme, applyTheme } from '../constants/themes';
import {
  BindingStatus,
  bindCsvFile,
  bindXlsxFile,
  getBindingStatus,
  resumeBindings,
  subscribeBindings,
  supportsFileBinding,
  unbindCsvFile,
  unbindXlsxFile,
} from '../services/files';
import { downloadCsv, downloadXlsx } from '../services/export';
import {
  StorageBreakdown,
  deleteImageBlob,
  rewriteBoundFiles,
  sortByDate,
  storageBreakdown,
} from '../services/store';
import { findCategory } from '../constants/categories';
import { euro, formatBytes, formatDate, formatTime } from '../util/format';
import TopBar from '../components/TopBar';

export default function SettingsView() {
  const { costs, reloadCosts } = useApp();
  const [theme, setTheme] = useState(getTheme());
  const [binding, setBinding] = useState<BindingStatus | null>(null);
  const [storage, setStorage] = useState<StorageBreakdown | null>(null);
  const [confirmIds, setConfirmIds] = useState<string[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const pickTheme = (id: string) => {
    applyTheme(id);
    setTheme(id);
  };

  const refreshStorage = useCallback(() => {
    void storageBreakdown().then(setStorage);
  }, []);

  useEffect(() => {
    let active = true;
    const refresh = () => void getBindingStatus().then((s) => active && setBinding(s));
    refresh();
    refreshStorage();
    const unsub = subscribeBindings(refresh);
    return () => {
      active = false;
      unsub();
    };
  }, [refreshStorage]);

  const bind = async (kind: 'csv' | 'xlsx') => {
    const ok = kind === 'csv' ? await bindCsvFile() : await bindXlsxFile();
    if (ok) await rewriteBoundFiles();
  };

  const resume = async () => {
    if (await resumeBindings()) await rewriteBoundFiles();
  };

  // Foto's die opgeruimd kunnen worden: er is nog een foto én er is al een PDF.
  const cleanable = useMemo(
    () => sortByDate(costs).filter((c) => c.imageName && !c.imageDeleted && c.pdfGenerated),
    [costs]
  );
  const withImage = useMemo(
    () => sortByDate(costs).filter((c) => c.imageName && !c.imageDeleted),
    [costs]
  );

  const bytesOf = (ids: string[]) =>
    ids.reduce((sum, id) => sum + (storage?.perRecord[id]?.imgBytes ?? 0), 0);

  const doCleanup = async () => {
    const ids = confirmIds ?? [];
    setConfirmIds(null);
    setBusy('Foto’s opruimen…');
    try {
      for (const id of ids) {
        // deleteImageBlob dwingt de PDF-invariant per record af.
        await deleteImageBlob(id);
      }
      await reloadCosts();
      refreshStorage();
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <TopBar title="Instellingen" back="/" />
      <div className="content">
        <div className="card">
          <p className="section-title">Thema</p>
          <div className="theme-grid">
            {themes.map((t) => (
              <button
                type="button"
                key={t.id}
                className={`theme-item${theme === t.id ? ' selected' : ''}`}
                onClick={() => pickTheme(t.id)}
              >
                <span className="swatch" style={{ background: t.swatch }} />
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="card">
          <p className="section-title">Bestandskoppeling</p>
          {supportsFileBinding() ? (
            <>
              {binding?.needsResume && (
                <div className="resume-banner">
                  <span>
                    De browser vraagt na een herstart opnieuw toestemming om de gekoppelde
                    bestanden bij te werken.
                  </span>
                  <button className="btn" onClick={() => void resume()}>
                    Koppeling hervatten
                  </button>
                </div>
              )}
              {binding?.lastSyncedAt && (
                <p className="sync-status">
                  Laatst bijgewerkt: {formatTime(binding.lastSyncedAt)}
                </p>
              )}
              <div className="checkbox-row" style={{ justifyContent: 'space-between' }}>
                <span>
                  {binding?.csvName ? `✓ Gekoppeld aan ${binding.csvName}` : '○ CSV niet gekoppeld'}
                </span>
                {binding?.csvName ? (
                  <button
                    className="btn outline"
                    style={{ width: 'auto', padding: '4px 10px' }}
                    onClick={() => void unbindCsvFile()}
                  >
                    Ontkoppelen
                  </button>
                ) : (
                  <button
                    className="btn"
                    style={{ width: 'auto', padding: '4px 10px' }}
                    onClick={() => void bind('csv')}
                  >
                    CSV koppelen
                  </button>
                )}
              </div>
              <div className="checkbox-row" style={{ justifyContent: 'space-between' }}>
                <span>
                  {binding?.xlsxName
                    ? `✓ Gekoppeld aan ${binding.xlsxName}`
                    : '○ Excel niet gekoppeld'}
                </span>
                {binding?.xlsxName ? (
                  <button
                    className="btn outline"
                    style={{ width: 'auto', padding: '4px 10px' }}
                    onClick={() => void unbindXlsxFile()}
                  >
                    Ontkoppelen
                  </button>
                ) : (
                  <button
                    className="btn"
                    style={{ width: 'auto', padding: '4px 10px' }}
                    onClick={() => void bind('xlsx')}
                  >
                    Excel koppelen
                  </button>
                )}
              </div>
              <p className="muted" style={{ marginBottom: 0 }}>
                Een gekoppeld bestand wordt bij <strong>elke</strong> toevoeging, wijziging of
                verwijdering automatisch herschreven. De koppeling overleeft een pagina-refresh;
                alleen na het volledig afsluiten van de browser vraagt die één keer opnieuw om
                toestemming (klik dan op “Koppeling hervatten”).
              </p>
            </>
          ) : (
            <p className="muted" style={{ marginBottom: 0 }}>
              Deze browser ondersteunt live bestandskoppeling niet. Download in plaats daarvan een
              verse kopie: dat kan hieronder of via het kostenoverzicht. Gebruik Chrome of Edge
              voor automatisch bijgewerkte bestanden.
            </p>
          )}
          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <button className="btn outline" onClick={() => downloadCsv(sortByDate(costs))}>
              ⬇ CSV downloaden
            </button>
            <button className="btn outline" onClick={() => void downloadXlsx(sortByDate(costs))}>
              ⬇ Excel downloaden
            </button>
          </div>
        </div>

        <div className="card">
          <p className="section-title">Opslag</p>
          {storage ? (
            <p style={{ marginTop: 0 }}>
              📷 Foto’s: <strong>{formatBytes(storage.imgBytes)}</strong> ({withImage.length}{' '}
              stuks) · 📄 PDF’s: <strong>{formatBytes(storage.pdfBytes)}</strong>
            </p>
          ) : (
            <p className="muted">Opslag berekenen…</p>
          )}
          {cleanable.length > 0 && (
            <button className="btn" onClick={() => setConfirmIds(cleanable.map((c) => c.id))}>
              🧹 Ruim alle foto’s met PDF op ({cleanable.length} stuks,{' '}
              {formatBytes(bytesOf(cleanable.map((c) => c.id)))})
            </button>
          )}
          {withImage.length === 0 && (
            <p className="muted" style={{ marginBottom: 0 }}>
              Er zijn geen opgeslagen foto’s.
            </p>
          )}
          <div style={{ marginTop: 8 }}>
            {withImage.map((c) => {
              const cat = findCategory(c.categoryId);
              const size = storage?.perRecord[c.id]?.imgBytes ?? 0;
              return (
                <div className="storage-row" key={c.id}>
                  <span>{cat?.icon ?? '🧾'}</span>
                  <div className="grow">
                    <div className="desc">
                      {c.description || cat?.label} · {euro(c.totalInclBtw)}
                    </div>
                    <div className="sub">
                      {formatDate(c.date)} · foto {formatBytes(size)}
                      {!c.pdfGenerated && ' · nog geen PDF'}
                    </div>
                  </div>
                  {c.pdfGenerated ? (
                    <button className="btn danger" onClick={() => setConfirmIds([c.id])}>
                      Foto opruimen
                    </button>
                  ) : (
                    <span className="sub" title="Maak eerst een PDF via de kostenpost">
                      eerst PDF
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {busy && (
          <p className="muted">
            <span className="spinner" /> {busy}
          </p>
        )}
      </div>

      {confirmIds && (
        <div className="modal-overlay" onClick={() => setConfirmIds(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 460 }}>
            <h3 style={{ marginTop: 0 }}>
              {confirmIds.length === 1
                ? 'Foto verwijderen?'
                : `${confirmIds.length} foto’s verwijderen?`}
            </h3>
            <p>
              De originele foto{confirmIds.length === 1 ? ' wordt' : '’s worden'}{' '}
              <strong>permanent verwijderd</strong> ({formatBytes(bytesOf(confirmIds))} komt vrij).
              De PDF-archieven en de kostenposten zelf blijven bewaard.
            </p>
            <div style={{ display: 'flex', gap: 12, marginTop: 16 }}>
              <button className="btn outline" onClick={() => setConfirmIds(null)}>
                Annuleren
              </button>
              <button className="btn danger" onClick={() => void doCleanup()}>
                Verwijderen
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
