// Live Google Sheets sync using a Google Service Account (Web Crypto RS256 JWT + Sheets REST v4).
// All credentials stay strictly in environment secrets; if not set, sync gracefully no-ops.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { buildActivitySheets } from "./workbook.ts";

function b64url(input: Uint8Array | string): string {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function getGoogleCreds(): { email: string; privateKey: string; sheetId: string } | null {
  const sheetId = Deno.env.get("GOOGLE_SHEET_ID")?.trim();
  if (!sheetId) return null;

  const rawJson = Deno.env.get("GOOGLE_SERVICE_ACCOUNT_JSON")?.trim();
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson);
      if (parsed.client_email && parsed.private_key) {
        return { email: parsed.client_email, privateKey: String(parsed.private_key).replace(/\\n/g, "\n"), sheetId };
      }
    } catch (_) { /* fall through to discrete env vars */ }
  }

  const email = Deno.env.get("GOOGLE_SERVICE_ACCOUNT_EMAIL")?.trim();
  const privateKey = Deno.env.get("GOOGLE_PRIVATE_KEY")?.replace(/\\n/g, "\n").trim();
  if (!email || !privateKey) return null;
  return { email, privateKey, sheetId };
}

async function getAccessToken(email: string, pemKey: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = b64url(JSON.stringify({
    iss: email,
    scope: "https://www.googleapis.com/auth/spreadsheets",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  }));
  const signingInput = `${header}.${payload}`;

  const pemBody = pemKey
    .replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "")
    .replace(/\s+/g, "");
  const der = Uint8Array.from(atob(pemBody), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey(
    "pkcs8",
    der,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(signingInput)));
  const jwt = `${signingInput}.${b64url(sig)}`;

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt,
    }),
  });
  if (!res.ok) throw new Error(`Google OAuth error ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = await res.json();
  return data.access_token;
}

export async function syncGoogleSheet(db: SupabaseClient): Promise<{ synced: boolean; reason?: string; rows?: Record<string, number> }> {
  const creds = getGoogleCreds();
  if (!creds) return { synced: false, reason: "Google Sheets credentials are not configured yet" };

  const token = await getAccessToken(creds.email, creds.privateKey);
  const base = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(creds.sheetId)}`;
  const authHeader = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

  const tabs = await buildActivitySheets(db);

  // Ensure all required tabs exist
  const metaRes = await fetch(`${base}?fields=sheets.properties.title`, { headers: { Authorization: `Bearer ${token}` } });
  if (!metaRes.ok) throw new Error(`Sheets metadata error ${metaRes.status}: ${(await metaRes.text()).slice(0, 200)}`);
  const meta = await metaRes.json();
  const existing = new Set((meta.sheets ?? []).map((s: any) => s.properties?.title));
  const missing = tabs.filter((t) => !existing.has(t.title));
  if (missing.length) {
    const addRes = await fetch(`${base}:batchUpdate`, {
      method: "POST",
      headers: authHeader,
      body: JSON.stringify({
        requests: missing.map((t) => ({ addSheet: { properties: { title: t.title } } })),
      }),
    });
    if (!addRes.ok) throw new Error(`Sheets addSheet error ${addRes.status}: ${(await addRes.text()).slice(0, 200)}`);
  }

  // Clear old data then write fresh rows
  const clearRes = await fetch(`${base}/values:batchClear`, {
    method: "POST",
    headers: authHeader,
    body: JSON.stringify({ ranges: tabs.map((t) => `'${t.title}'!A:Z`) }),
  });
  if (!clearRes.ok) throw new Error(`Sheets batchClear error ${clearRes.status}: ${(await clearRes.text()).slice(0, 200)}`);

  const updateRes = await fetch(`${base}/values:batchUpdate`, {
    method: "POST",
    headers: authHeader,
    body: JSON.stringify({
      valueInputOption: "USER_ENTERED",
      data: tabs.map((t) => ({
        range: `'${t.title}'!A1`,
        majorDimension: "ROWS",
        values: t.rows,
      })),
    }),
  });
  if (!updateRes.ok) throw new Error(`Sheets batchUpdate error ${updateRes.status}: ${(await updateRes.text()).slice(0, 200)}`);

  return {
    synced: true,
    rows: Object.fromEntries(tabs.map((t) => [t.title, Math.max(0, t.rows.length - 1)])),
  };
}
