// Tests run without tracedeck/.env: vite.config.ts requires its keys (SSoT,
// no fallbacks), so vitest gets this config instead of loading that one.
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
});
