import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'crate-test-'));
process.env.CRATE_DATA_DIR = path.join(tmp, 'data');
process.env.CRATE_LIBRARY_DIR = path.join(tmp, 'library');
process.env.SPOTDL_PYTHON = fileURLToPath(new URL('./fixtures/fake-worker.mjs', import.meta.url));
delete process.env.CRATE_PASSWORD;

const { detectEngine } = await import('../src/lib/python.js');
const { queryWorker } = await import('../src/lib/query-worker.js');

test('a timed-out request fails the others on that worker at once, so their timers cannot kill the next one', async () => {
  assert.equal((await detectEngine()).ok, true);
  const slow = queryWorker.request('hang', {}, { timeoutMs: 5000 });
  await assert.rejects(queryWorker.request('hang', {}, { timeoutMs: 100 }), /Timed out/);
  const t0 = Date.now();
  await assert.rejects(slow, /restarted/);
  assert.ok(Date.now() - t0 < 1000, 'failed fast instead of waiting out its own timeout');
  assert.equal((await queryWorker.request('ping')).type, 'pong'); // a fresh worker answers
  queryWorker.stop();
});

test('a worker that dies before it is ready fails the request instead of hanging for a minute', async () => {
  process.env.FAKE_SERVE_CRASH = '1';
  const t0 = Date.now();
  await assert.rejects(queryWorker.request('ping'), /stopped \(exit 3\)/);
  assert.ok(Date.now() - t0 < 5000);
  delete process.env.FAKE_SERVE_CRASH;
  assert.equal((await queryWorker.request('ping')).type, 'pong'); // and the next request respawns it
  queryWorker.stop();
});
