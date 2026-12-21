import path from "node:path";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Ports and proxy target come from tracedeck/.env (SSoT) — see
// docs/archive/blackboard/tracedeck/phase-2/env-ssot.md. No hardcoded
// duplicates: a missing key fails the build instead of falling back.
// envDir is the app root (one level up from this package), not this
// package's own cwd, since the .env file is shared across web/server/grafana.
// The Docker build has no .env; it passes the Grafana keys as ENV, which
// loadEnv(…, "") also reads.
const ENV_DIR = path.resolve(process.cwd(), "..");

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, ENV_DIR, "");
  const need = (key: string): string => {
    const v = env[key];
    if (!v) throw new Error(`tracedeck/web: ${key} is not set (tracedeck/.env or build ENV)`);
    return v;
  };
  // Ports only matter to the dev server; the production build never serves.
  const webPort = command === "serve" ? Number(need("TRACEDECK_WEB_PORT")) : 0;
  // The API the dev server proxies to, by name (e.g. http://adagio.local:14550).
  const apiUrl = command === "serve" ? need("TRACEDECK_DEV_API_URL") : "";
  const grafanaPort = need("GRAFANA_PORT");
  const grafanaMetricsUid = need("GRAFANA_DASH_METRICS_UID");
  const grafanaTracesUid = need("GRAFANA_DASH_TRACES_UID");
  // Full Grafana base URL from .env (e.g. http://adagio.local:<port>); empty =
  // the page derives it from the browser's own host + GRAFANA_PORT.
  const grafanaUrl = env.GRAFANA_URL ?? "";

  return {
    envDir: ENV_DIR,
    // Client code can't read unprefixed .env keys via import.meta.env at
    // runtime (Vite only auto-exposes VITE_-prefixed keys) — `define` maps
    // the existing SSoT keys onto VITE_-prefixed import.meta.env reads at
    // build time instead of duplicating literal values in source (SSoT rule).
    define: {
      "import.meta.env.VITE_GRAFANA_PORT": JSON.stringify(grafanaPort),
      "import.meta.env.VITE_GRAFANA_DASH_METRICS_UID": JSON.stringify(grafanaMetricsUid),
      "import.meta.env.VITE_GRAFANA_DASH_TRACES_UID": JSON.stringify(grafanaTracesUid),
      "import.meta.env.VITE_GRAFANA_URL": JSON.stringify(grafanaUrl),
    },
    plugins: [react(), tailwindcss()],
    server: {
      // Reachable from the LAN, like every org server.
      host: command === "serve" ? need("TRACEDECK_SERVER_HOST") : undefined,
      port: webPort,
      strictPort: true,
      proxy: {
        "/api": {
          target: apiUrl,
          changeOrigin: true,
        },
      },
    },
    build: {
      target: "es2023",
    },
  };
});
