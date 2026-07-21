import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../state';
import { findCategory } from '../constants/categories';
import { groupByQuarter } from '../services/totals';
import { getBindingStatus, resumeBindings, subscribeBindings } from '../services/files';
import { rewriteBoundFiles } from '../services/store';
import { euro, formatDate } from '../util/format';
import TopBar from '../components/TopBar';

export default function OverviewView() {
  const { costs, loading } = useApp();
  const navigate = useNavigate();
  const groups = groupByQuarter(costs);
  const [needsResume, setNeedsResume] = useState(false);

  // Na een herstart staat de bestandskoppeling op "prompt": de browser eist
  // een klik voordat we weer mogen schrijven. Vandaar deze banner.
  useEffect(() => {
    let active = true;
    const refresh = () =>
      void getBindingStatus().then((s) => active && setNeedsResume(s.needsResume));
    refresh();
    const unsub = subscribeBindings(refresh);
    return () => {
      active = false;
      unsub();
    };
  }, []);

  const resume = async () => {
    if (await resumeBindings()) await rewriteBoundFiles();
  };

  return (
    <>
      <TopBar
        title="BTW Scanner"
        actions={
          <>
            <button onClick={() => navigate('/ledger')}>Overzicht</button>
            <button onClick={() => navigate('/settings')} aria-label="Instellingen">
              ⚙️
            </button>
          </>
        }
      />
      <div className="content">
        {needsResume && (
          <div className="resume-banner">
            <span>
              De koppeling met kosten.csv/kosten.xlsx pauzeert na een herstart van de browser.
            </span>
            <button className="btn" onClick={() => void resume()}>
              Koppeling hervatten
            </button>
          </div>
        )}
        {loading ? (
          <p className="muted">Laden…</p>
        ) : groups.length === 0 ? (
          <div className="empty-state">
            <div className="big-icon">🧾</div>
            <p>Nog geen bonnen.</p>
            <p className="muted">Tik op + om een bon toe te voegen.</p>
          </div>
        ) : (
          groups.map((g) => (
            <div key={g.key} style={{ marginBottom: 24 }}>
              <div className="quarter-header">
                <div className="q">
                  Q{g.quarter}
                  <small>{g.year}</small>
                </div>
                <div className="totals">
                  <div className="big">{euro(g.totals.total)}</div>
                  <div className="btw">{euro(g.totals.btw)} BTW</div>
                </div>
              </div>
              <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
                {g.costs.map((c) => {
                  const cat = findCategory(c.categoryId);
                  return (
                    <div
                      key={c.id}
                      className="cost-row"
                      onClick={() => navigate(`/cost/${c.id}`)}
                    >
                      <span className="icon">{cat?.icon ?? '🧾'}</span>
                      <div className="grow">
                        <div className="desc">
                          {c.description || cat?.label || 'Kostenpost'}
                        </div>
                        <div className="sub">{formatDate(c.date)}</div>
                      </div>
                      <div className="amount">{euro(c.totalInclBtw)}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>
      <button className="fab" onClick={() => navigate('/capture')} aria-label="Bon toevoegen">
        +
      </button>
    </>
  );
}
