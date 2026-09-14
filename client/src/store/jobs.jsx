import { createContext, useContext, useEffect, useMemo, useReducer, useRef } from 'react';
import { api } from '../api.js';

const JobsContext = createContext(null);

function reducer(state, action) {
  switch (action.type) {
    case 'snapshot':
      return { ...state, jobs: action.jobs, connected: true, loaded: true };
    case 'job': {
      const exists = state.jobs.some((j) => j.id === action.job.id);
      const jobs = exists ? state.jobs.map((j) => (j.id === action.job.id ? action.job : j)) : [action.job, ...state.jobs];
      return { ...state, jobs };
    }
    case 'removed':
      return { ...state, jobs: state.jobs.filter((j) => j.id !== action.id) };
    case 'connection':
      return { ...state, connected: action.connected };
    default:
      return state;
  }
}

/**
 * Keeps the job list in sync with the server over a single EventSource.
 * Reconnects on its own; the first snapshot after a reconnect replaces state.
 */
export function JobsProvider({ children }) {
  const [state, dispatch] = useReducer(reducer, { jobs: [], connected: false, loaded: false });
  const sourceRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    let retry = 0;
    let timer;

    const connect = () => {
      if (cancelled) return;
      const es = new EventSource('/api/events');
      sourceRef.current = es;
      es.addEventListener('snapshot', (e) => {
        retry = 0;
        dispatch({ type: 'snapshot', jobs: JSON.parse(e.data) });
      });
      es.addEventListener('job', (e) => dispatch({ type: 'job', job: JSON.parse(e.data) }));
      es.addEventListener('removed', (e) => dispatch({ type: 'removed', id: JSON.parse(e.data).id }));
      es.onerror = () => {
        dispatch({ type: 'connection', connected: false });
        es.close();
        timer = setTimeout(connect, Math.min(1000 * 2 ** retry++, 10_000));
      };
    };
    connect();
    return () => {
      cancelled = true;
      clearTimeout(timer);
      sourceRef.current?.close();
    };
  }, []);

  const value = useMemo(() => {
    const active = state.jobs.find((j) => j.status === 'running') || null;
    const queued = state.jobs.filter((j) => j.status === 'queued');
    const activeTrack = active?.tracks.find((t) => t.status === 'active') || null;
    return {
      ...state,
      active,
      queued,
      activeTrack,
      create: api.createJob,
      cancel: api.cancelJob,
      retry: api.retryJob,
      remove: api.removeJob,
      clearFinished: api.clearFinished,
    };
  }, [state]);

  return <JobsContext.Provider value={value}>{children}</JobsContext.Provider>;
}

export function useJobs() {
  const ctx = useContext(JobsContext);
  if (!ctx) throw new Error('useJobs must be used inside JobsProvider');
  return ctx;
}

/** Overall progress of a job, 0–100, weighted by track. */
export function jobProgress(job) {
  if (!job?.tracks?.length) return 0;
  const sum = job.tracks.reduce((acc, t) => acc + (t.status === 'done' || t.status === 'skipped' ? 100 : t.progress || 0), 0);
  return Math.round(sum / job.tracks.length);
}
