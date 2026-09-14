const base = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.75, strokeLinecap: 'round', strokeLinejoin: 'round', viewBox: '0 0 24 24', 'aria-hidden': true };

export const Icon = {
  Search: (p) => (
    <svg {...base} {...p}>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  ),
  Download: (p) => (
    <svg {...base} {...p}>
      <path d="M12 4v11m0 0 4-4m-4 4-4-4M5 20h14" />
    </svg>
  ),
  Play: (p) => (
    <svg {...base} {...p} fill="currentColor" stroke="none">
      <path d="M7 5.5v13a.75.75 0 0 0 1.14.64l10.5-6.5a.75.75 0 0 0 0-1.28l-10.5-6.5A.75.75 0 0 0 7 5.5Z" />
    </svg>
  ),
  Pause: (p) => (
    <svg {...base} {...p} fill="currentColor" stroke="none">
      <rect x="6" y="5" width="4" height="14" rx="1" />
      <rect x="14" y="5" width="4" height="14" rx="1" />
    </svg>
  ),
  Prev: (p) => (
    <svg {...base} {...p} fill="currentColor" stroke="none">
      <path d="M6 5.5h2v13H6zM18 5.9v12.2a.75.75 0 0 1-1.16.63l-8.5-6.1a.75.75 0 0 1 0-1.26l8.5-6.1A.75.75 0 0 1 18 5.9Z" />
    </svg>
  ),
  Next: (p) => (
    <svg {...base} {...p} fill="currentColor" stroke="none">
      <path d="M16 5.5h2v13h-2zM6 5.9v12.2a.75.75 0 0 0 1.16.63l8.5-6.1a.75.75 0 0 0 0-1.26l-8.5-6.1A.75.75 0 0 0 6 5.9Z" />
    </svg>
  ),
  X: (p) => (
    <svg {...base} {...p}>
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  ),
  Chevron: (p) => (
    <svg {...base} {...p}>
      <path d="m6 9 6 6 6-6" />
    </svg>
  ),
  Retry: (p) => (
    <svg {...base} {...p}>
      <path d="M4 12a8 8 0 0 1 13.66-5.66L20 8.5M20 4v4.5h-4.5M20 12a8 8 0 0 1-13.66 5.66L4 15.5M4 20v-4.5h4.5" />
    </svg>
  ),
  Folder: (p) => (
    <svg {...base} {...p}>
      <path d="M3 7.5A1.5 1.5 0 0 1 4.5 6h4.7l2 2h8.3A1.5 1.5 0 0 1 21 9.5v8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5v-10Z" />
    </svg>
  ),
  Reveal: (p) => (
    <svg {...base} {...p}>
      <path d="M14 4h6v6M20 4l-9 9M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5" />
    </svg>
  ),
  Trash: (p) => (
    <svg {...base} {...p}>
      <path d="M4 7h16M9 7V4.5h6V7M6.5 7l.8 12.5a1 1 0 0 0 1 .9h7.4a1 1 0 0 0 1-.9L17.5 7M10 11v6M14 11v6" />
    </svg>
  ),
  Plus: (p) => (
    <svg {...base} {...p}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  ),
  Check: (p) => (
    <svg {...base} {...p}>
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </svg>
  ),
  Link: (p) => (
    <svg {...base} {...p}>
      <path d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1.5 1.5M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1.5-1.5" />
    </svg>
  ),
  // A record spindle pin: an outline ring for unpinned, filled for pinned.
  Pin: (p) => (
    <svg {...base} {...p}>
      <circle cx="12" cy="9" r="4" />
      <path d="M12 13v7" />
    </svg>
  ),
  PinFilled: (p) => (
    <svg {...base} {...p}>
      <circle cx="12" cy="9" r="4" fill="currentColor" />
      <circle cx="12" cy="9" r="1.4" fill="var(--label, #fff)" stroke="none" />
      <path d="M12 13v7" />
    </svg>
  ),
  Clock: (p) => (
    <svg {...base} {...p}>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </svg>
  ),
};
