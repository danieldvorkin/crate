/**
 * A record. Album art is the label, black vinyl around it, a hole in the
 * middle. Spins while `spinning`; the ring around the edge fills with
 * `progress` (0–100) and takes on the colour of `state`.
 */
export function Disc({ src, alt = '', size = 'md', spinning = false, progress = null, state = null, className = '' }) {
  const classes = ['disc', `disc--${size}`, spinning && 'disc--spinning', state && `disc--${state}`, className]
    .filter(Boolean)
    .join(' ');
  return (
    <span className={classes} style={progress != null ? { '--progress': progress } : undefined} aria-hidden={alt ? undefined : true}>
      <span className="disc__platter">
        {src ? <img className="disc__label" src={src} alt={alt} loading="lazy" draggable={false} /> : <span className="disc__label disc__label--blank" />}
        <span className="disc__hole" />
      </span>
      {progress != null && <span className="disc__ring" />}
    </span>
  );
}
