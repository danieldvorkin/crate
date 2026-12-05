import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

// A jobs.json as a restart finds it: an automatic retry still waiting, a job cut off mid-run,
// and a hosted retry whose temp folder is wiped on start.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'crate-test-'));
process.env.CRATE_DATA_DIR = path.join(tmp, 'data');
process.env.CRATE_LIBRARY_DIR = path.join(tmp, 'library');
process.env.SPOTDL_PYTHON = fileURLToPath(new URL('./fixtures/fake-worker.mjs', import.meta.url));
delete process.env.CRATE_PASSWORD;

const saved = (id, extra) => ({
  id,
  title: id,
  destination: process.env.CRATE_LIBRARY_DIR,
  options: { format: 'mp3', bitrate: '320k' },
  tracks: [{ id, url: `https://open.spotify.com/track/${id}`, name: id, artists: [], status: 'pending', raw: { name: id } }],
  counts: { total: 1, done: 0, skipped: 0, failed: 0 },
  logs: [],
  ...extra,
});
fs.mkdirSync(process.env.CRATE_DATA_DIR, { recursive: true });
fs.mkdirSync(process.env.CRATE_LIBRARY_DIR, { recursive: true });
fs.writeFileSync(
  path.join(process.env.CRATE_DATA_DIR, 'jobs.json'),
  JSON.stringify([
    saved('ok1', { status: 'queued', autoRetry: 1, notBefore: Date.now() + 200 }),
    saved('ok2', { status: 'running' }),
    saved('ok3', { status: 'queued', autoRetry: 1, notBefore: Date.now() + 200, tempRoot: path.join(tmp, 'gone') }),
  ]),
);

const { detectEngine } = await import('../src/lib/python.js');
const { jobs } = await import('../src/lib/jobs.js');

test('a waiting automatic retry survives a restart and runs once due', async () => {
  assert.equal(jobs.get('ok2').status, 'failed'); // had started, so it's interrupted
  assert.equal(jobs.get('ok3').status, 'failed'); // hosted: its temp folder didn't survive
  const waiting = jobs.get('ok1');
  assert.equal(waiting.status, 'queued');

  assert.equal((await detectEngine()).ok, true);
  jobs.resume();
  await new Promise((resolve) => {
    const t = setInterval(() => waiting.status === 'done' && (clearInterval(t), resolve()), 20);
  });
});
