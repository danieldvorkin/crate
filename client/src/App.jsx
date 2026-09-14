import { useEffect } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router';
import { AutoDownload } from './components/AutoDownload.jsx';
import { Login } from './components/Login.jsx';
import { Player } from './components/Player.jsx';
import { Sleeve } from './components/Sleeve.jsx';
import { Toasts } from './components/Toasts.jsx';
import Library from './routes/Library.jsx';
import Queue from './routes/Queue.jsx';
import Search from './routes/Search.jsx';
import Settings from './routes/Settings.jsx';
import { Navigate } from 'react-router';
import { AppProvider, useApp } from './store/app.jsx';
import { JobsProvider, useJobs } from './store/jobs.jsx';

const TITLES = { '/': 'Search', '/queue': 'Queue', '/library': 'Library', '/settings': 'Settings' };

function DocumentTitle() {
  const { pathname } = useLocation();
  const { active } = useJobs();
  useEffect(() => {
    const page = TITLES[pathname] || 'Crate';
    const done = active ? active.counts.done + active.counts.skipped + active.counts.failed : 0;
    document.title = active ? `↓ ${done}/${active.counts.total} · ${page} — Crate` : `${page} — Crate`;
  }, [pathname, active]);
  return null;
}

function NotFound() {
  return (
    <main className="page">
      <div className="eyebrow">404</div>
      <h1 className="page-title display">Nothing in this slot</h1>
      <p className="muted" style={{ marginTop: 12 }}>
        That page doesn’t exist. Try Search, Queue, Library, or Settings above.
      </p>
    </main>
  );
}

function Shell() {
  const { auth, capabilities } = useApp();

  if (auth === 'required') {
    return (
      <>
        <Sleeve locked />
        <Login />
      </>
    );
  }
  if (auth !== 'ok') return <Sleeve locked />; // first paint while we ask the server

  return (
    <JobsProvider>
      <DocumentTitle />
      <AutoDownload />
      <Sleeve />
      <Routes>
        <Route path="/" element={<Search />} />
        <Route path="/queue" element={<Queue />} />
        <Route path="/library" element={<Library />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
      <Player />
    </JobsProvider>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AppProvider>
        <Shell />
        <Toasts />
      </AppProvider>
    </BrowserRouter>
  );
}
