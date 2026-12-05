// Failures a source causes on purpose: removed, private, region- or age-locked,
// a bot wall, or no source has the track at all. Retrying won't change the answer.
const BLOCKED =
  /video unavailable|this (video|track) is (not|no longer) available|private video|has been removed|copyright|in your country|confirm your age|age.restricted|members.only|drm protected|not a bot|premium members|content isn.t available|no results found/i;

// Waits before each automatic pass at a job's leftovers: 1, 5, then 15 minutes.
export const AUTO_RETRY_DELAYS_MS = [60_000, 5 * 60_000, 15 * 60_000];

/** Anything not blocked by design (timeouts, throttling, a dropped download) is worth another try. */
export function isRetryable(errorText) {
  return !BLOCKED.test(errorText || '');
}

/** The failed tracks worth another automatic pass, or null when there are none or the job is out of rounds. */
export function autoRetryPlan(job) {
  const round = job.autoRetry || 0;
  if (job.status === 'cancelled' || round >= AUTO_RETRY_DELAYS_MS.length) return null;
  const tracks = job.tracks.filter((t) => t.status === 'failed' && t.retryable !== false);
  return tracks.length ? { tracks, round: round + 1, delayMs: AUTO_RETRY_DELAYS_MS[round] } : null;
}
