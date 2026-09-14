/** Thin fetch wrapper: JSON in, JSON out, errors as Error with .status/.fields. */
async function request(method, url, body, signal) {
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal,
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.fields = data.fields;
    throw err;
  }
  return data;
}

export const api = {
  status: (refresh = false) => request('GET', `/api/status${refresh ? '?refresh=1' : ''}`),
  installDeno: () => request('POST', '/api/engine/install-deno'),

  search: (q, signal) => request('GET', `/api/search?q=${encodeURIComponent(q)}`, undefined, signal),
  resolve: (url, signal) => request('GET', `/api/resolve?url=${encodeURIComponent(url)}`, undefined, signal),

  jobs: () => request('GET', '/api/jobs'),
  createJob: (payload) => request('POST', '/api/jobs', payload),
  cancelJob: (id) => request('POST', `/api/jobs/${id}/cancel`),
  retryJob: (id) => request('POST', `/api/jobs/${id}/retry`),
  removeJob: (id) => request('DELETE', `/api/jobs/${id}`),
  clearFinished: () => request('POST', '/api/jobs/clear-finished'),

  settings: () => request('GET', '/api/settings'),
  updateSettings: (patch) => request('PUT', '/api/settings', patch),

  folders: () => request('GET', '/api/folders'),
  createFolder: (name) => request('POST', '/api/folders', { name }),

  library: () => request('GET', '/api/library'),
  reveal: (path) => request('POST', '/api/library/reveal', { path }),
  deleteFile: (path) => request('DELETE', `/api/library/file?path=${encodeURIComponent(path)}`),
  coverUrl: (path) => `/api/library/cover?path=${encodeURIComponent(path)}`,
  streamUrl: (path) => `/api/library/stream?path=${encodeURIComponent(path)}`,
};
