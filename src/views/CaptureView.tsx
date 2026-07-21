import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../state';
import { toDisplayableBlob, rotateBlob } from '../services/image';
import { analyzeReceipt } from '../services/ocr';
import BlobImage from '../components/BlobImage';
import TopBar from '../components/TopBar';

export default function CaptureView() {
  const navigate = useNavigate();
  const { setPending } = useApp();
  const [blob, setBlob] = useState<Blob | null>(null);
  const [drag, setDrag] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const handleFile = async (file: File) => {
    setError(null);
    setBusy('Afbeelding verwerken…');
    try {
      const displayable = await toDisplayableBlob(file);
      setBlob(displayable);
    } catch (e) {
      setError((e as Error).message || 'Kon de afbeelding niet verwerken.');
    } finally {
      setBusy(null);
    }
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDrag(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void handleFile(file);
  };

  const rotate = async (deg: number) => {
    if (!blob) return;
    setBusy('Draaien…');
    try {
      setBlob(await rotateBlob(blob, deg));
    } finally {
      setBusy(null);
    }
  };

  const confirm = async () => {
    if (!blob) return;
    setError(null);
    setBusy('Bon lezen…');
    try {
      const { parsed } = await analyzeReceipt(blob, {
        autoOrient: true,
        onProgress: (status, p) =>
          setBusy(`Bon lezen… ${status} ${Math.round(p * 100)}%`),
      });
      setPending({ imageBlob: blob, parsed });
      navigate('/determine');
    } catch (e) {
      setError((e as Error).message || 'OCR mislukt — je kunt de waarden handmatig invullen.');
      setPending({ imageBlob: blob });
      navigate('/determine');
    } finally {
      setBusy(null);
    }
  };

  const manual = () => {
    setPending({});
    navigate('/determine');
  };

  return (
    <>
      <TopBar title="Bon toevoegen" back="/" />
      <div className="content">
        {!blob ? (
          <>
            <div
              className={`dropzone${drag ? ' drag' : ''}`}
              onDragOver={(e) => {
                e.preventDefault();
                setDrag(true);
              }}
              onDragLeave={() => setDrag(false)}
              onDrop={onDrop}
              onClick={() => fileInput.current?.click()}
            >
              <div className="big-icon">🧾</div>
              <p>
                <strong>Sleep hier een bon</strong> of klik om te uploaden
              </p>
              <p className="muted">Foto (ook iPhone HEIC) of scan</p>
            </div>
            <input
              ref={fileInput}
              type="file"
              accept="image/*,.heic,.heif"
              style={{ display: 'none' }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleFile(f);
              }}
            />
            <button className="btn outline" style={{ marginTop: 16 }} onClick={manual}>
              Handmatig invoeren (zonder bon)
            </button>
          </>
        ) : (
          <>
            <BlobImage blob={blob} alt="Bon" className="preview-img" />
            <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
              <button className="btn outline" onClick={() => rotate(-90)} disabled={!!busy}>
                ↺ Links
              </button>
              <button className="btn outline" onClick={() => rotate(90)} disabled={!!busy}>
                ↻ Rechts
              </button>
            </div>
            <div style={{ display: 'flex', gap: 12 }}>
              <button className="btn danger" onClick={() => setBlob(null)} disabled={!!busy}>
                ✗ Opnieuw
              </button>
              <button className="btn" onClick={confirm} disabled={!!busy}>
                ✓ Doorgaan
              </button>
            </div>
          </>
        )}

        {busy && (
          <p className="muted" style={{ marginTop: 16 }}>
            <span className="spinner" /> {busy}
          </p>
        )}
        {error && (
          <p style={{ color: 'var(--error)', marginTop: 16 }}>{error}</p>
        )}
      </div>
    </>
  );
}
