import fs from 'node:fs';
import path from 'node:path';
import archiver from 'archiver';

/**
 * Hand files to the browser. Single files go as attachments; sets of files
 * stream as a zip (stored, not deflated — audio doesn't compress and the
 * user is waiting).
 */

function safeName(name) {
  return (
    String(name || '')
      .replace(/[/\\:*?"<>|]/g, '-')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/^\.+/, '') // no ".." zip entries, no hidden files
      .slice(0, 120) || 'crate'
  );
}

export function sendFile(res, file) {
  if (!fs.existsSync(file)) return res.status(404).json({ error: 'That file is gone.' });
  res.download(file, path.basename(file), { dotfiles: 'deny' });
}

/**
 * Stream a zip of `entries` — [{ file, name }] — under an optional top-level
 * folder so it unzips into place (e.g. Housewerk/Artist - Title.mp3).
 */
export function sendZip(res, { zipName, folder, entries }) {
  const present = entries.filter((e) => fs.existsSync(e.file));
  if (!present.length) return res.status(404).json({ error: 'None of those files are on disk any more.' });

  res.attachment(`${safeName(zipName)}.zip`);
  res.setHeader('Cache-Control', 'no-store');

  const archive = archiver('zip', { zlib: { level: 0 }, store: true });
  archive.on('error', (err) => {
    console.error('zip error', err);
    if (!res.headersSent) res.status(500).json({ error: err.message });
    else res.destroy();
  });
  res.on('close', () => archive.destroy());
  archive.pipe(res);

  const prefix = folder ? `${safeName(folder)}/` : '';
  for (const e of present) archive.file(e.file, { name: prefix + (e.name || path.basename(e.file)) });
  archive.finalize();
}
