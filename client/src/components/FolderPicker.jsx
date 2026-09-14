import { useState } from 'react';
import { api } from '../api.js';
import { useApp } from '../store/app.jsx';
import { Icon } from './Icons.jsx';

/**
 * Choose which folder inside the library a download lands in.
 * "" means the library root. Offers a one-line "new folder" flow inline.
 */
export function FolderPicker({ value, onChange, size = 'md' }) {
  const { folders, refreshFolders, toast } = useApp();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  const rootName = folders.root ? folders.root.split('/').pop() : 'Library';

  async function create(e) {
    e.preventDefault();
    if (!name.trim()) return setCreating(false);
    setBusy(true);
    try {
      const folder = await api.createFolder(name);
      await refreshFolders();
      onChange(folder.name);
      setCreating(false);
      setName('');
    } catch (err) {
      toast(err.message, { kind: 'err' });
    } finally {
      setBusy(false);
    }
  }

  if (creating) {
    return (
      <form onSubmit={create} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <input
          autoFocus
          className={`input ${size === 'sm' ? 'select--sm' : ''}`}
          placeholder="New folder name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && setCreating(false)}
          style={{ width: 180, height: size === 'sm' ? 32 : 40 }}
          aria-label="New folder name"
        />
        <button type="submit" className={`btn btn--primary ${size === 'sm' ? 'btn--sm' : ''}`} disabled={busy}>
          Create
        </button>
        <button type="button" className={`btn btn--ghost ${size === 'sm' ? 'btn--sm' : ''}`} onClick={() => setCreating(false)}>
          Cancel
        </button>
      </form>
    );
  }

  return (
    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
      <select
        className={`select ${size === 'sm' ? 'select--sm' : ''}`}
        value={value}
        onChange={(e) => (e.target.value === '__new__' ? setCreating(true) : onChange(e.target.value))}
        aria-label="Save to folder"
      >
        <option value="">{rootName} (root)</option>
        {folders.folders.map((f) => (
          <option key={f.name} value={f.name}>
            {f.name}
          </option>
        ))}
        <option value="__new__">＋ New folder…</option>
      </select>
      <button type="button" className={`btn btn--ghost btn--icon ${size === 'sm' ? 'btn--sm' : ''}`} onClick={() => setCreating(true)} title="New folder" aria-label="New folder">
        <Icon.Plus />
      </button>
    </div>
  );
}
