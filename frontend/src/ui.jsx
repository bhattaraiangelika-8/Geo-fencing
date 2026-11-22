// Small shared pieces: icons, ear-tag chip, status pill.

const PATHS = {
  map: 'M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2Zm0 0v14m6-12v14',
  replay: 'M3 12a9 9 0 1 0 3-6.7M3 4v5h5M12 8v4l3 2',
  fence: 'M4 20V8l2-3 2 3v12M16 20V8l2-3 2 3v12M4 11h16M4 16h16',
  cow: 'M5 8c-1.5 0-3-1-3-3 2 0 3 1 3.5 2M19 8c1.5 0 3-1 3-3-2 0-3 1-3.5 2M6 7h12l-1 9a4 4 0 0 1-4 3h-2a4 4 0 0 1-4-3L6 7Zm3 9h.01M15 16h.01',
  bell: 'M6 16V11a6 6 0 1 1 12 0v5l2 2H4l2-2Zm4 4h4',
  flask: 'M9 3h6M10 3v6L4.5 18.5A1.6 1.6 0 0 0 6 21h12a1.6 1.6 0 0 0 1.5-2.5L14 9V3M7 15h10',
  locate: 'M12 2v3M12 19v3M2 12h3M19 12h3M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm0-3a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z',
  frame: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5M8 8h8v8H8z',
  layers: 'm12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5',
  spot: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4a5 5 0 1 0 0 10 5 5 0 0 0 0-10Z',
  plus: 'M12 5v14M5 12h14',
  edit: 'M4 20h4L19 9l-4-4L4 16v4Zm9-13 4 4',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  out: 'M10 17l5-5-5-5M15 12H3M15 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4',
  play: 'M7 4v16l13-8L7 4Z',
  pause: 'M7 4h4v16H7zM13 4h4v16h-4z',
  download: 'M12 4v11m0 0-4-4m4 4 4-4M4 20h16',
  close: 'M6 6l12 12M18 6 6 18',
  circle: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 8v2',
  polygon: 'M12 3 21 9l-3 11H6L3 9l9-6Z',
}

export function Icon({ name, size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="icon">
      <path d={PATHS[name]} />
    </svg>
  )
}

const LABEL = { in: 'Inside', out: 'Outside', stale: 'No signal', none: 'No data' }

// The cattle unit's ID shown the way it looks in the field: on an ear tag.
export function EarTag({ tag, status = 'plain', small }) {
  return <span className={`eartag s-${status}${small ? ' eartag-sm' : ''}`}><i aria-hidden="true" /><b>{tag}</b></span>
}

export function StatusPill({ status }) {
  return <span className={`pill pill-${status}`}>{status === 'out' && <span aria-hidden="true">▲ </span>}{LABEL[status]}</span>
}
