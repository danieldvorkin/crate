import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';

const AppContext = createContext(null);

/**
 * App-wide state that isn't the job queue: engine status, settings,
 * destination folders, the audio player, and toasts.
 */
export function AppProvider({ children }) {
  const [status, setStatus] = useState(null); // { engine, settings, formats, bitrates }
  const [folders, setFolders] = useState({ root: '', folders: [] });
  const [toasts, setToasts] = useState([]);
  const [nowPlaying, setNowPlaying] = useState(null); // library track
  const toastId = useRef(0);

  const refreshStatus = useCallback(async (refresh = false) => {
    const s = await api.status(refresh);
    setStatus(s);
    return s;
  }, []);

  const refreshFolders = useCallback(async () => {
    const f = await api.folders();
    setFolders(f);
    return f;
  }, []);

  useEffect(() => {
    refreshStatus().catch(() => {});
    refreshFolders().catch(() => {});
  }, [refreshStatus, refreshFolders]);

  const toast = useCallback((message, { kind = 'info', action, ttl = 4500 } = {}) => {
    const id = ++toastId.current;
    setToasts((list) => [...list.slice(-2), { id, message, kind, action }]);
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), ttl);
    return id;
  }, []);

  const dismissToast = useCallback((id) => setToasts((list) => list.filter((t) => t.id !== id)), []);

  const updateSettings = useCallback(async (patch) => {
    const settings = await api.updateSettings(patch);
    setStatus((s) => (s ? { ...s, settings } : s));
    return settings;
  }, []);

  const value = useMemo(
    () => ({
      status,
      engine: status?.engine || null,
      settings: status?.settings || null,
      formats: status?.formats || [],
      bitrates: status?.bitrates || [],
      refreshStatus,
      updateSettings,
      folders,
      refreshFolders,
      toasts,
      toast,
      dismissToast,
      nowPlaying,
      setNowPlaying,
    }),
    [status, refreshStatus, updateSettings, folders, refreshFolders, toasts, toast, dismissToast, nowPlaying],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
