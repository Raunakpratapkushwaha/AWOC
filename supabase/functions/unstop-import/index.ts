// Organisers upload Unstop's participant export (CSV) from /admin. Unstop has no API, so this replaces a scheduled import.
// Column names are guessed from the header; set UNSTOP_ID_COLUMN / UNSTOP_EMAIL_COLUMN if the guess is wrong.
import { admin, caller, handler, HttpError, json, staffRole } from "../_shared/util.ts";

function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell); if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}

const pick = (header: string[], forced: string | undefined, ...patterns: RegExp[]) => {
  if (forced) return header.findIndex((h) => h.trim().toLowerCase() === forced.toLowerCase());
  for (const re of patterns) { const i = header.findIndex((h) => re.test(h.trim())); if (i >= 0) return i; }
  return -1;
};

Deno.serve(handler(async (req) => {
  const db = admin();
  const user = await caller(req, db);
  const role = await staffRole(db, user.id);
  if (role !== "lead" && role !== "organiser") throw new HttpError(403, "Only a mentor lead or organiser can import registrations.");
  const { csv } = await req.json();
  const rows = parseCsv(String(csv ?? "").replace(/^﻿/, ""));
  if (rows.length < 2) throw new HttpError(400, "The file has no rows.");
  const header = rows[0];
  const iEmail = pick(header, Deno.env.get("UNSTOP_EMAIL_COLUMN"), /^e-?mail/i, /e-?mail/i);
  const iId = pick(header, Deno.env.get("UNSTOP_ID_COLUMN"), /^(unstop|registration|reg\.?|participant|candidate|user)\s*(id|no\.?|number)$/i, /registration.*id/i, /^id$/i);
  const iName = pick(header, undefined, /^(full\s*)?name$/i, /name/i);
  const iCollege = pick(header, undefined, /college|institute|university|organi[sz]ation/i);
  if (iEmail < 0 || iId < 0) {
    throw new HttpError(400, `Couldn't find the ${iEmail < 0 ? "email" : "registration ID"} column. Columns in this file: ${header.join(", ")}`);
  }

  const seen = new Map<string, any>();
  for (const r of rows.slice(1)) {
    const id = (r[iId] ?? "").trim(), email = (r[iEmail] ?? "").trim().toLowerCase();
    if (!id || !email) continue;
    seen.set(id, { unstop_id: id, email, name: iName >= 0 ? r[iName]?.trim() || null : null,
      college: iCollege >= 0 ? r[iCollege]?.trim() || null : null,
      raw: Object.fromEntries(header.map((h, k) => [h, r[k] ?? ""])), imported_at: new Date().toISOString() });
  }
  const list = [...seen.values()];
  for (let i = 0; i < list.length; i += 500) {
    const { error } = await db.from("unstop_registrations").upsert(list.slice(i, i + 500));
    if (error) throw error;
  }
  const { data: linked } = await db.rpc("rematch_unstop");
  return json({ imported: list.length, newlyLinked: linked ?? 0,
    columns: { id: header[iId], email: header[iEmail], name: header[iName] ?? null, college: header[iCollege] ?? null } });
}));
