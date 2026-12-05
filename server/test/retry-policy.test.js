import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AUTO_RETRY_DELAYS_MS, autoRetryPlan, isRetryable } from '../src/lib/retry-policy.js';

test('random failures are retryable', () => {
  for (const e of [
    'HTTP Error 403: Forbidden',
    'HTTP Error 429: Too Many Requests',
    'TimeoutError: The read operation timed out',
    'AudioProviderError: YT-DLP download error',
    'JSONDecodeError: Expecting value: line 1 column 1',
    'FFmpegError: Failed to convert',
    '',
    undefined,
  ]) {
    assert.equal(isRetryable(e), true, e);
  }
});

test('failures blocked by design are not retryable', () => {
  for (const e of [
    'DownloadError: ERROR: [youtube] abc: Video unavailable',
    'This video is not available',
    'Private video. Sign in if you have been granted access to this video',
    'This video has been removed by the uploader',
    'This video is no longer available due to a copyright claim',
    'The uploader has not made this video available in your country',
    'Sign in to confirm your age',
    'Sign in to confirm you’re not a bot',
    'Join this channel to get access to members-only content',
    'This video is only available to Music Premium members',
    "Video unavailable. This content isn't available.",
    'LookupError: No results found for song: Rossi. - Home',
  ]) {
    assert.equal(isRetryable(e), false, e);
  }
});

const job = (over = {}) => ({
  status: 'done',
  autoRetry: 0,
  tracks: [
    { id: 'transient', status: 'failed', retryable: true },
    { id: 'blocked', status: 'failed', retryable: false },
    { id: 'crashed', status: 'failed' }, // never got an error event (worker died)
    { id: 'landed', status: 'done' },
  ],
  ...over,
});

test('plan retries transient failures and backs off each round', () => {
  const plan = autoRetryPlan(job());
  assert.deepEqual(plan.tracks.map((t) => t.id), ['transient', 'crashed']);
  assert.equal(plan.round, 1);
  assert.equal(plan.delayMs, AUTO_RETRY_DELAYS_MS[0]);
  assert.equal(autoRetryPlan(job({ autoRetry: 2 })).delayMs, AUTO_RETRY_DELAYS_MS[2]);
});

test('no plan when out of rounds, cancelled, or nothing transient failed', () => {
  assert.equal(autoRetryPlan(job({ autoRetry: AUTO_RETRY_DELAYS_MS.length })), null);
  assert.equal(autoRetryPlan(job({ status: 'cancelled' })), null);
  assert.equal(autoRetryPlan(job({ tracks: [{ status: 'failed', retryable: false }, { status: 'done' }] })), null);
});
