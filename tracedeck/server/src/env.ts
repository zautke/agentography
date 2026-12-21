// Config SSoT loader. Reads apps/tracedeck/.env (docs/blackboard/tracedeck/phase-2/env-ssot.md)
// via Node's built-in process.loadEnvFile — no dotenv dependency needed.
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
// src/ -> server/ -> tracedeck/
const envPath = path.resolve(here, "..", "..", ".env");
if (existsSync(envPath)) {
  process.loadEnvFile(envPath);
}

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required env var ${name} (checked ${envPath})`);
  return v;
}

function requiredNumber(name: string): number {
  const n = Number(required(name));
  if (!Number.isFinite(n) || n <= 0) throw new Error(`Env var ${name} must be a positive number`);
  return n;
}

export const env = {
  TRACEDECK_SERVER_HOST: required("TRACEDECK_SERVER_HOST"),
  TRACEDECK_SERVER_PORT: requiredNumber("TRACEDECK_SERVER_PORT"),
  /** A session not written for this long is listed "idle", not "live". */
  TRACEDECK_IDLE_AFTER_MS: requiredNumber("TRACEDECK_IDLE_AFTER_MS"),
  TRACE_DIR: required("TRACE_DIR"),
  TRACE_ROOT: required("TRACE_ROOT"),
  WEB_ROOT: process.env.WEB_ROOT,
  /** Tempo HTTP API base for the turn -> trace join (S6). Optional by design:
   *  unset turns the join off and every turn's traceId stays null. */
  TRACEDECK_TEMPO_URL: process.env.TRACEDECK_TEMPO_URL || null,
};
