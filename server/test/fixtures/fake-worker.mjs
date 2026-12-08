#!/usr/bin/env node
// Stands in for Python + worker.py in tests. "status" reports a working engine;
// "download" settles each track by the last segment of its url: ok, transient, blocked or flaky.
const out = (o) => process.stdout.write(JSON.stringify(o) + '\n');
const args = process.argv.slice(2);
const FAILURES = {
  transient: 'TimeoutError: The read operation timed out',
  blocked: 'DownloadError: ERROR: [youtube] abc: Video unavailable',
};

if (args.includes('status')) out({ type: 'status', python: '3.12', spotdl: 'fake' });

// "serve": answers ping, never answers anything else; FAKE_SERVE_CRASH makes it die before it's ready.
if (args.includes('serve')) {
  if (process.env.FAKE_SERVE_CRASH) process.exit(3);
  out({ type: 'ready' });
  const { createInterface } = await import('node:readline');
  createInterface({ input: process.stdin }).on('line', (line) => {
    const req = JSON.parse(line);
    if (req.cmd === 'ping') out({ type: 'pong', id: req.id });
  });
}

if (args.includes('download')) {
  let input = '';
  process.stdin.on('data', (c) => (input += c));
  process.stdin.on('end', () => {
    for (const { url } of JSON.parse(input).songs) {
      const kind = url.split('/').pop().replace(/\d+$/, '');
      if (kind === 'flaky') {
        // a random failure on one pass, then a blocked one on the last
        for (const root of [FAILURES.transient, FAILURES.blocked]) out({ type: 'song_error', url, error: root, root, chain: [root] });
        out({ type: 'progress', url, message: 'Error', progress: 0 });
      } else if (FAILURES[kind]) {
        const chain = ['AudioProviderError: YT-DLP download error', FAILURES[kind]];
        out({ type: 'song_error', url, error: chain[0], root: chain[1], chain });
        out({ type: 'progress', url, message: 'Error', progress: 0 });
      } else {
        out({ type: 'progress', url, message: 'Done', progress: 100, path: `/tmp/${kind}.mp3` });
      }
    }
    out({ type: 'done', results: [], errors: [] });
  });
}
