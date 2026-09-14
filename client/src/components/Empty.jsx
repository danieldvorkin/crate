import { Link } from 'react-router';
import { Disc } from './Disc.jsx';

/** An empty screen is an invitation to act. */
export function Empty({ title, children, action }) {
  return (
    <div className="empty">
      <div className="empty__art">
        <Disc size="lg" />
      </div>
      <h2 className="empty__title display">{title}</h2>
      <p>{children}</p>
      {action && (
        <Link to={action.to} className="btn btn--secondary">
          {action.label}
        </Link>
      )}
    </div>
  );
}
