import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { createClient } from "@supabase/supabase-js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, "../..");

// Load root .env first; fall back to supabase/functions/.env if present
dotenv.config({ path: path.join(ROOT, ".env") });
const fnEnv = path.join(ROOT, "supabase", "functions", ".env");
if (fs.existsSync(fnEnv)) dotenv.config({ path: fnEnv, override: false });

export function getEnv(name, fallback = "") {
  return (process.env[name] ?? fallback).trim();
}

export function getWindowConfig() {
  const enabled = getEnv("PR_WINDOW_ENABLED", "true").toLowerCase() !== "false";
  const startIso = getEnv("PR_WINDOW_START", "2027-02-01T00:00:00+05:30");
  const endIso = getEnv("PR_WINDOW_END", "2027-02-28T23:59:59+05:30");
  const startMs = Date.parse(startIso);
  const endMs = Date.parse(endIso);
  const toSearchUtc = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");

  return {
    enabled,
    startIso,
    endIso,
    startMs,
    endMs,
    searchRange: enabled ? `${toSearchUtc(startMs)}..${toSearchUtc(endMs)}` : "",
    inWindow(iso) {
      if (!enabled) return true;
      if (!iso) return false;
      const t = Date.parse(iso);
      return Number.isFinite(t) && t >= startMs && t <= endMs;
    },
  };
}

let adminClient = null;
export function getSupabaseAdmin() {
  if (adminClient) return adminClient;
  const url = getEnv("SUPABASE_URL");
  const key = getEnv("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) return null;
  adminClient = createClient(url, key, { auth: { persistSession: false } });
  return adminClient;
}

let publicClient = null;
export function getSupabasePublic() {
  if (publicClient) return publicClient;
  const url = getEnv("SUPABASE_URL");
  const key = getEnv("SUPABASE_ANON_KEY");
  if (!url || !key) return null;
  publicClient = createClient(url, key, { auth: { persistSession: false } });
  return publicClient;
}

export function getSupabaseForToken(token) {
  const url = getEnv("SUPABASE_URL");
  const key = getEnv("SUPABASE_ANON_KEY");
  if (!url || !key || !token) return null;
  return createClient(url, key, {
    auth: { persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
}
