import { useState } from 'react';
import { useApp } from '../store/app.jsx';
import { Disc } from './Disc.jsx';

/** The gate on a hosted crate. One password, remembered for 30 days. */
export function Login() {
  const { login } = useApp();
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    if (!password) return;
    setBusy(true);
    setError('');
    try {
      await login(password);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <main className="page login">
      <form className="login__card panel" onSubmit={submit}>
        <div className="login__disc">
          <Disc size="xl" spinning={busy} />
        </div>
        <div className="eyebrow">Private</div>
        <h1 className="display login__title">This crate is locked</h1>
        <p className="muted">Enter the password to search, download, and browse the library.</p>
        <div className="login__row">
          <input
            type="password"
            className="input"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password"
            autoFocus
            autoComplete="current-password"
            aria-label="Password"
            aria-invalid={Boolean(error)}
          />
          <button type="submit" className="btn btn--primary" disabled={busy || !password}>
            {busy ? <span className="spinner" /> : null}
            {busy ? 'Opening' : 'Open'}
          </button>
        </div>
        {error && <div className="field__error">{error}</div>}
      </form>
    </main>
  );
}
