import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

// Point the server at a throwaway data dir and a fake worker before it loads.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'crate-test-'));
process.env.CRATE_DATA_DIR = path.join(tmp, 'data');
process.env.CRATE_LIBRARY_DIR = path.join(tmp, 'library');
process.env.SPOTDL_PYTHON = fileURLToPath(new URL('./fixtures/fake-worker.mjs', import.meta.url));
delete process.env.CRATE_PASSWORD;

const { detectEngine } = await import('../src/lib/python.js');
const { jobs } = await import('../src/lib/jobs.js');

const track = (id) => ({ id, url: `https://open.spotify.com/track/${id}`, name: id, artists: ['Rossi.'], raw: { name: id } });
const settled = (job) =>
  new Promise((resolve) => {
    const t = setInterval(() => ['done', 'failed'].includes(job.status) && (clearInterval(t), resolve()), 20);
  });

test('a transient failure queues a delayed retry; a blocked one does not', async () => {
  assert.equal((await detectEngine()).ok, true);
  const job = jobs.create({ tracks: [track('ok'), track('transient'), track('blocked'), track('flaky')], source: { kind: 'playlist', name: 'Test' } });
  await settled(job);

  assert.deepEqual(
    Object.fromEntries(job.tracks.map((t) => [t.id, [t.status, t.retryable]])),
    { ok: ['done', undefined], transient: ['failed', true], blocked: ['failed', false], flaky: ['failed', true] },
  );
  const retry = jobs.list().find((j) => j.autoRetry === 1);
  assert.ok(retry, 'an automatic retry was queued');
  assert.equal(retry.status, 'queued'); // held, not started
  assert.deepEqual(retry.tracks.map((t) => t.id), ['transient', 'flaky']);
  assert.ok(retry.notBefore - Date.now() > 55_000);

  // Retrying by hand replaces the waiting automatic retry instead of doubling it.
  const manual = jobs.retry(job.id);
  assert.equal(jobs.get(retry.id), null);
  assert.equal(jobs.list().filter((j) => j.retryOf === job.id).length, 0);
  jobs.cancel(manual.id);
});

test('a waiting job starts on its own once it is due', async () => {
  const job = jobs.create({ tracks: [track('ok2')], source: null, notBefore: Date.now() + 300 });
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(job.status, 'queued');
  await settled(job);
  assert.equal(job.status, 'done');
});
