import { Link } from 'react-router';
import { useApp } from '../store/app.jsx';
import { Icon } from './Icons.jsx';

export function Toasts() {
  const { toasts, dismissToast, nowPlaying } = useApp();
  if (!toasts.length) return null;
  return (
    <div className={`toasts ${nowPlaying ? 'toasts--lifted' : ''}`} role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind === 'err' ? 'toast--err' : ''}`}>
          <span>{t.message}</span>
          {t.action && (
            <Link to={t.action.to} onClick={() => dismissToast(t.id)}>
              {t.action.label}
            </Link>
          )}
          <button className="btn btn--ghost btn--icon btn--sm" onClick={() => dismissToast(t.id)} aria-label="Dismiss" style={{ color: 'inherit' }}>
            <Icon.X />
          </button>
        </div>
      ))}
    </div>
  );
}
