export const STATUS_INTERVAL_MS = 30_000;
export const MIN_CAPTURE_MINUTES = 10;
export const MAX_CAPTURE_MINUTES = 30;

export function captureDelay(randomValue = Math.random()) {
  const safeRandom = Math.min(0.999999, Math.max(0, Number(randomValue) || 0));
  const minutes = MIN_CAPTURE_MINUTES + Math.floor(safeRandom * (MAX_CAPTURE_MINUTES - MIN_CAPTURE_MINUTES + 1));
  return minutes * 60_000;
}

export function shouldCapture({ authenticated, screenLocked, serverActive }) {
  return Boolean(authenticated && !screenLocked && serverActive);
}
