const GRAFANA_PORT = import.meta.env.VITE_GRAFANA_PORT;
const METRICS_UID = import.meta.env.VITE_GRAFANA_DASH_METRICS_UID;
const TRACES_UID = import.meta.env.VITE_GRAFANA_DASH_TRACES_UID;

/** Grafana base URL from .env GRAFANA_URL (SSoT, injected via vite.config.ts
 *  `define`). Without it, the browser's own host serves GRAFANA_PORT, so a LAN
 *  client never gets pointed at its own loopback. */
function grafanaBase(): string {
  const configured = import.meta.env.VITE_GRAFANA_URL;
  if (configured) return configured.replace(/\/+$/, "");
  return `${window.location.protocol}//${window.location.hostname}:${GRAFANA_PORT}`;
}

export function GrafanaPage() {
  const base = grafanaBase();
  return (
    <div className="grid h-full grid-rows-2 gap-px bg-[var(--color-border-primary)]">
      <iframe title="tracedeck metrics" className="h-full w-full border-0 bg-[var(--color-bg-primary)]" src={`${base}/d/${METRICS_UID}?kiosk`} />
      <iframe title="tracedeck traces" className="h-full w-full border-0 bg-[var(--color-bg-primary)]" src={`${base}/d/${TRACES_UID}?kiosk`} />
    </div>
  );
}
