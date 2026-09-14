import { useEffect, useRef } from 'react';
import { api, saveToDevice } from '../api.js';
import { useApp } from '../store/app.jsx';
import { useJobs } from '../store/jobs.jsx';

/**
 * On a hosted crate the files live on the server, so the moment a job
 * finishes we hand its output to the browser — one MP3, or one zip for a
 * batch. Only jobs we watched *running* in this tab qualify, so reloading
 * the page never re-downloads history.
 */
export function AutoDownload() {
  const { hosted, toast } = useApp();
  const { jobs } = useJobs();
  const watched = useRef(new Set()); // job ids seen running in this session
  const delivered = useRef(new Set());

  useEffect(() => {
    if (!hosted) return;
    for (const job of jobs) {
      if (job.status === 'running' || job.status === 'queued') watched.current.add(job.id);
      const landed = job.counts.done + job.counts.skipped;
      if (job.status === 'done' && landed > 0 && watched.current.has(job.id) && !delivered.current.has(job.id)) {
        delivered.current.add(job.id);
        const name = landed === 1 ? job.tracks.find((t) => t.path)?.path.split('/').pop() : `${job.title}.zip`;
        saveToDevice(api.jobDownloadUrl(job.id), name);
        toast(`Saving ${name} to this device`, { action: { to: '/queue', label: 'Queue' }, ttl: 6000 });
      }
    }
  }, [jobs, hosted, toast]);

  return null;
}
