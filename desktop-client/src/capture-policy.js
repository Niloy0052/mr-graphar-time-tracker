export const STATUS_INTERVAL_MS = 30_000;
// Keep capture timing unpredictable while averaging five minutes over time.
// The desktop UI intentionally does not expose the next capture timestamp.
export const MIN_CAPTURE_MINUTES = 1;
export const MAX_CAPTURE_MINUTES = 9;

export function captureDelay(randomValue = Math.random()) {
  const safeRandom = Math.min(0.999999, Math.max(0, Number(randomValue) || 0));
  const minutes = MIN_CAPTURE_MINUTES + Math.floor(safeRandom * (MAX_CAPTURE_MINUTES - MIN_CAPTURE_MINUTES + 1));
  return minutes * 60_000;
}

export function shouldCapture({ authenticated, screenLocked, serverActive }) {
  return Boolean(authenticated && !screenLocked && serverActive);
}
