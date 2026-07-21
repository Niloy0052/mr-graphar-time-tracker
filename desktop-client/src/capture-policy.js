export const STATUS_INTERVAL_MS = 30_000;

export function captureDelay(intervalMinutes) {
  const safeMinutes = Math.min(60, Math.max(5, Number(intervalMinutes) || 20));
  return safeMinutes * 60_000;
}

export function shouldCapture({ authenticated, monitoringEnabled, screenLocked, serverActive }) {
  return Boolean(authenticated && monitoringEnabled && !screenLocked && serverActive);
}
