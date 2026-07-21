import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../state';
import { CostRecord } from '../types';
import { findCategory, productCategories } from '../constants/categories';
import { paymentMethods } from '../constants/paymentMethods';
import { paymentCards, cardLabel } from '../constants/cards';
import { getSortDir, setSortDir, sortByDate, rewriteBoundFiles, SortDir } from '../services/store';
import { downloadCsv, downloadXlsx } from '../services/export';
import { getBindingStatus, subscribeBindings, BindingStatus } from '../services/files';
import { sumCosts } from '../services/totals';
import { parseAmountInput } from '../util/money';
import { euro, formatDate, formatTime } from '../util/format';
import TopBar from '../components/TopBar';

const NO_FILTERS = {
  year: 'all',
  quarter: 'all',
  category: 'all',
  payment: 'all', // "pm:<id>" of "card:<id>"
  from: '',
  to: '',
  min: '',
  max: '',
  search: '',
};

type Filters = typeof NO_FILTERS;

function applyFilters(costs: CostRecord[], f: Filters): CostRecord[] {
  const search = f.search.trim().toLowerCase();
  const min = f.min === '' ? undefined : parseAmountInput(f.min);
  const max = f.max === '' ? undefined : parseAmountInput(f.max);
  return costs.filter((c) => {
    if (f.year !== 'all' && String(c.year) !== f.year) return false;
    if (f.quarter !== 'all' && String(c.quarter) !== f.quarter) return false;
    if (f.category !== 'all' && c.categoryId !== f.category) return false;
    if (f.payment.startsWith('pm:') && c.paymentMethod !== f.payment.slice(3)) return false;
    if (f.payment.startsWith('card:') && (c.cardId ?? 'other') !== f.payment.slice(5)) return false;
    if (f.from && c.date < f.from) return false;
    if (f.to && c.date > f.to) return false;
    if (min !== undefined && c.totalInclBtw < min) return false;
    if (max !== undefined && c.totalInclBtw > max) return false;
    if (search) {
      const hay = `${c.description} ${c.storeName ?? ''}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });
}

export default function LedgerView() {
  const { costs } = useApp();
  const navigate = useNavigate();
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [sortDir, setSort] = useState<SortDir>(getSortDir());
  const [binding, setBinding] = useState<BindingStatus | null>(null);
  const [exportKind, setExportKind] = useState<'csv' | 'xlsx' | null>(null);

  const set = (patch: Partial<Filters>) => setFilters((prev) => ({ ...prev, ...patch }));
  const filtersActive = useMemo(
    () => JSON.stringify(filters) !== JSON.stringify(NO_FILTERS),
    [filters]
  );

  const changeSort = (dir: SortDir) => {
    setSort(dir);
    setSortDir(dir);
    void rewriteBoundFiles(); // gekoppeld bestand in dezelfde volgorde houden
  };

  useEffect(() => {
    let active = true;
    const refresh = () => void getBindingStatus().then((s) => active && setBinding(s));
    refresh();
    const unsub = subscribeBindings(refresh);
    return () => {
      active = false;
      unsub();
    };
  }, []);

  const years = useMemo(
    () => [...new Set(costs.map((c) => c.year))].sort((a, b) => b - a),
    [costs]
  );
  const usedCategories = useMemo(() => [...new Set(costs.map((c) => c.categoryId))], [costs]);
  const usedCards = useMemo(
    () => [...new Set(costs.map((c) => c.cardId ?? 'other'))],
    [costs]
  );

  const filtered = sortByDate(applyFilters(costs, filters), sortDir);
  const totals = sumCosts(filtered);

  // Export: bij actieve filters kiest de gebruiker "alles" of "gefilterd".
  const startExport = (kind: 'csv' | 'xlsx') => {
    if (filtersActive) setExportKind(kind);
    else void doExport(kind, 'all');
  };
  const doExport = async (kind: 'csv' | 'xlsx', which: 'all' | 'filtered') => {
    setExportKind(null);
    const rows = which === 'all' ? sortByDate(costs, sortDir) : filtered;
    const name = which === 'all' ? 'kosten' : 'kosten-gefilterd';
    if (kind === 'csv') downloadCsv(rows, `${name}.csv`);
    else await downloadXlsx(rows, `${name}.xlsx`);
  };

  const boundNames = [binding?.csvName, binding?.xlsxName].filter(Boolean).join(' & ');

  return (
    <>
      <TopBar
        title="Kostenoverzicht"
        back="/"
        actions={
          <>
            <button onClick={() => startExport('csv')}>CSV</button>
            <button onClick={() => startExport('xlsx')}>Excel</button>
          </>
        }
      />
      <div className="content">
        <div className="filters">
          <select value={filters.year} onChange={(e) => set({ year: e.target.value })}>
            <option value="all">Alle jaren</option>
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
          <select value={filters.quarter} onChange={(e) => set({ quarter: e.target.value })}>
            <option value="all">Alle kwartalen</option>
            {[1, 2, 3, 4].map((q) => (
              <option key={q} value={q}>
                Q{q}
              </option>
            ))}
          </select>
          <select value={filters.category} onChange={(e) => set({ category: e.target.value })}>
            <option value="all">Alle soorten</option>
            {productCategories
              .filter((c) => usedCategories.includes(c.id))
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
          </select>
          <select value={filters.payment} onChange={(e) => set({ payment: e.target.value })}>
            <option value="all">Alle betalingen</option>
            <optgroup label="Betaalmethode">
              {paymentMethods.map((m) => (
                <option key={m.id} value={`pm:${m.id}`}>
                  {m.label}
                </option>
              ))}
            </optgroup>
            <optgroup label="Betaalkaart">
              {usedCards.map((id) => (
                <option key={id} value={`card:${id}`}>
                  {id === 'other'
                    ? cardLabel(undefined)
                    : paymentCards.find((c) => c.id === id)?.label ?? 'Onbekende kaart'}
                </option>
              ))}
            </optgroup>
          </select>
          <span className="range">
            <input
              type="date"
              value={filters.from}
              onChange={(e) => set({ from: e.target.value })}
              title="Vanaf datum"
            />
            t/m
            <input
              type="date"
              value={filters.to}
              onChange={(e) => set({ to: e.target.value })}
              title="Tot en met datum"
            />
          </span>
          <span className="range">
            €
            <input
              type="number"
              placeholder="min"
              value={filters.min}
              onChange={(e) => set({ min: e.target.value })}
            />
            –
            <input
              type="number"
              placeholder="max"
              value={filters.max}
              onChange={(e) => set({ max: e.target.value })}
            />
          </span>
          <input
            className="grow"
            type="search"
            placeholder="Zoek in omschrijving of winkel…"
            value={filters.search}
            onChange={(e) => set({ search: e.target.value })}
          />
          <select value={sortDir} onChange={(e) => changeSort(e.target.value as SortDir)}>
            <option value="newest">Nieuwste eerst</option>
            <option value="oldest">Oudste eerst</option>
          </select>
          {filtersActive && (
            <button className="filter-reset" onClick={() => setFilters(NO_FILTERS)}>
              ✕ Filters wissen
            </button>
          )}
        </div>

        {binding?.supported && boundNames && (
          <p className="sync-status">
            {binding.needsResume ? '⏸' : '✓'} Gekoppeld aan {boundNames}
            {binding.lastSyncedAt && ` · laatst bijgewerkt ${formatTime(binding.lastSyncedAt)}`}
            {binding.needsResume && ' · koppeling pauzeert — hervat via Instellingen'}
          </p>
        )}

        <div className="card" style={{ padding: 0 }}>
          <div className="table-scroll">
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>Datum</th>
                  <th>Omschrijving</th>
                  <th>Soort</th>
                  <th className="num">Netto</th>
                  <th className="num">BTW</th>
                  <th className="num">Totaal</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((c) => {
                  const cat = findCategory(c.categoryId);
                  return (
                    <tr
                      key={c.id}
                      style={{ cursor: 'pointer' }}
                      onClick={() => navigate(`/cost/${c.id}`)}
                    >
                      <td>{formatDate(c.date)}</td>
                      <td>{c.description || cat?.label}</td>
                      <td>{cat ? `${cat.icon} ${cat.label}` : c.categoryId}</td>
                      <td className="num">{euro(c.netto)}</td>
                      <td className="num">{euro(c.totalBtw)}</td>
                      <td className="num">{euro(c.totalInclBtw)}</td>
                    </tr>
                  );
                })}
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={6} className="muted" style={{ textAlign: 'center' }}>
                      Geen kosten voor deze filters.
                    </td>
                  </tr>
                )}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={3}>Totaal ({totals.count})</td>
                  <td className="num">{euro(totals.netto)}</td>
                  <td className="num">{euro(totals.btw)}</td>
                  <td className="num">{euro(totals.total)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        <p style={{ fontWeight: 700 }}>
          Terugvorderbare BTW (Belastingdienst): {euro(totals.reclaimable)}
        </p>
        <p className="muted">
          Bestandskoppeling en opslagbeheer vind je onder ⚙️ Instellingen.
        </p>
      </div>

      {exportKind && (
        <div className="modal-overlay" onClick={() => setExportKind(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 420 }}>
            <h3 style={{ marginTop: 0 }}>Wat wil je exporteren?</h3>
            <p className="muted">
              Er zijn filters actief. Exporteer alles, of alleen de {filtered.length} gefilterde
              kostenpost{filtered.length === 1 ? '' : 'en'}.
            </p>
            <div style={{ display: 'flex', gap: 12, marginTop: 16 }}>
              <button className="btn outline" onClick={() => void doExport(exportKind, 'filtered')}>
                Alleen gefilterd ({filtered.length})
              </button>
              <button className="btn" onClick={() => void doExport(exportKind, 'all')}>
                Alles ({costs.length})
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
