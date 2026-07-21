import { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';

interface Props {
  title: string;
  back?: string | (() => void);
  actions?: ReactNode;
}

export default function TopBar({ title, back, actions }: Props) {
  const navigate = useNavigate();
  const onBack =
    typeof back === 'function' ? back : back ? () => navigate(back) : undefined;
  return (
    <div className="topbar">
      {onBack ? (
        <button className="back" onClick={onBack} aria-label="Terug">
          ‹
        </button>
      ) : (
        <span style={{ width: 12 }} />
      )}
      <h1>{title}</h1>
      <div className="actions">{actions ?? <span style={{ width: 12 }} />}</div>
    </div>
  );
}
