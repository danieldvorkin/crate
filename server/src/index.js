import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { CLIENT_DIST, HOST, HOSTED, PORT } from './config.js';
import { requireAuth } from './lib/auth.js';
import { detectEngine } from './lib/python.js';
import { getSettings } from './lib/settings.js';
import api from './routes/api.js';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1); // Fly / Railway / nginx terminate TLS in front of us
app.use(express.json({ limit: '5mb' }));

app.use('/api', requireAuth, api);
app.use('/api', (_req, res) => res.status(404).json({ error: 'No such endpoint.' }));

// Production: serve the built client and let React Router own the URL space.
if (fs.existsSync(CLIENT_DIST)) {
  app.use(express.static(CLIENT_DIST, { index: false, maxAge: '1h' }));
  app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(path.join(CLIENT_DIST, 'index.html')));
}

// Errors: always JSON, never an HTML stack trace.
// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: err.message, fields: err.fields, trace: err.trace });
});

const server = app.listen(PORT, HOST, async () => {
  const engine = await detectEngine();
  const settings = getSettings();
  console.log(`\n  Crate server  →  http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}${HOSTED ? '  (hosted mode: password required)' : ''}`);
  console.log(`  Library       →  ${settings.libraryDir}`);
  if (engine.ok) {
    console.log(`  Engine        →  spotdl ${engine.spotdl} · Python ${engine.pythonVersion} (${engine.python})`);
    if (!engine.ffmpeg) console.log('  ⚠ ffmpeg not found — downloads will fail until it is installed');
    if (!engine.deno) console.log('  ⚠ Deno not found — install it from Settings for reliable YouTube downloads');
  } else {
    console.log('  ⚠ No Python with spotdl found. Set SPOTDL_PYTHON to the interpreter inside your spotdl venv.');
  }
  console.log('');
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\n  Port ${PORT} is already in use — another Crate server is probably running.`);
    console.error(`  Stop it with:  lsof -ti:${PORT} | xargs kill\n  Or pick a port: PORT=3334 npm run dev\n`);
    process.exit(1);
  }
  throw err;
});
