import { useState } from 'react';
import { ProductCategory } from '../types';
import { productCategories, findCategory } from '../constants/categories';

interface Props {
  selectedId?: string;
  onSelect: (category: ProductCategory) => void;
  customCategories: ProductCategory[];
  onAddCustom: (category: ProductCategory) => void;
}

const QUICK_ICONS = ['🏷️', '💼', '🛠️', '📝', '🔖', '⭐', '🏪', '🧰'];

export default function CategoryPicker({
  selectedId,
  onSelect,
  customCategories,
  onAddCustom,
}: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [showCustom, setShowCustom] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customIcon, setCustomIcon] = useState('🏷️');

  const selected = findCategory(selectedId, customCategories);
  const all = [...productCategories, ...customCategories];
  const filtered = all.filter((c) =>
    c.label.toLowerCase().includes(query.toLowerCase())
  );

  const pick = (c: ProductCategory) => {
    onSelect(c);
    setOpen(false);
    setQuery('');
  };

  const addCustom = () => {
    if (!customName.trim()) return;
    const cat: ProductCategory = {
      id: `custom_${Date.now()}`,
      label: customName.trim(),
      icon: customIcon,
      isCustom: true,
    };
    onAddCustom(cat);
    onSelect(cat);
    setCustomName('');
    setCustomIcon('🏷️');
    setShowCustom(false);
    setOpen(false);
  };

  return (
    <div className="field">
      <label>Kostensoort</label>
      <button
        type="button"
        className="btn outline"
        style={{ justifyContent: 'space-between' }}
        onClick={() => setOpen(true)}
      >
        <span>
          {selected ? `${selected.icon}  ${selected.label}` : 'Kies een categorie…'}
        </span>
        <span>›</span>
      </button>

      {open && (
        <div className="modal-overlay" onClick={() => setOpen(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 12,
              }}
            >
              <strong style={{ fontSize: 18 }}>Categorie kiezen</strong>
              <button className="btn outline" style={{ width: 'auto' }} onClick={() => setOpen(false)}>
                Sluiten
              </button>
            </div>

            {!showCustom ? (
              <>
                <div className="field">
                  <input
                    type="text"
                    placeholder="Zoek categorie…"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </div>
                <div className="category-grid">
                  {filtered.map((c) => (
                    <button
                      type="button"
                      key={c.id}
                      className={`category-item${c.id === selectedId ? ' selected' : ''}`}
                      onClick={() => pick(c)}
                    >
                      <span className="cicon">{c.icon}</span>
                      {c.label}
                    </button>
                  ))}
                </div>
                {filtered.length === 0 && (
                  <p className="muted" style={{ textAlign: 'center' }}>
                    Geen categorie gevonden
                  </p>
                )}
                <button
                  className="btn"
                  style={{ marginTop: 16 }}
                  onClick={() => setShowCustom(true)}
                >
                  + Eigen categorie aanmaken
                </button>
              </>
            ) : (
              <>
                <div className="field">
                  <label>Naam</label>
                  <input
                    type="text"
                    autoFocus
                    placeholder="Bijv. Gereedschap…"
                    value={customName}
                    onChange={(e) => setCustomName(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Icoon</label>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {QUICK_ICONS.map((ic) => (
                      <button
                        type="button"
                        key={ic}
                        className={`category-item${customIcon === ic ? ' selected' : ''}`}
                        style={{ width: 48 }}
                        onClick={() => setCustomIcon(ic)}
                      >
                        {ic}
                      </button>
                    ))}
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 12, marginTop: 16 }}>
                  <button className="btn outline" onClick={() => setShowCustom(false)}>
                    Annuleren
                  </button>
                  <button className="btn" disabled={!customName.trim()} onClick={addCustom}>
                    Toevoegen
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
