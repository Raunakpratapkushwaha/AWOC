// Generates and returns an Excel (.xlsx) workbook with all tracked GitHub participant stats,
// public repositories, and coding-window PRs (1–28 Feb 2027 IST). Staff only.
import * as XLSX from "npm:xlsx@0.18.5";
import { admin, caller, cors, handler, HttpError, staffRole } from "../_shared/util.ts";
import { buildActivitySheets } from "../_shared/workbook.ts";

Deno.serve(handler(async (req) => {
  const db = admin();
  const user = await caller(req, db);
  const role = await staffRole(db, user.id);
  if (!role) throw new HttpError(403, "Only mentors and organisers can export participant spreadsheets.");

  const tabs = await buildActivitySheets(db);
  const wb = XLSX.utils.book_new();
  for (const tab of tabs) {
    const ws = XLSX.utils.aoa_to_sheet(tab.rows);
    XLSX.utils.book_append_sheet(wb, ws, tab.title.slice(0, 31));
  }
  const buf = XLSX.write(wb, { type: "uint8array", bookType: "xlsx" }) as Uint8Array;

  return new Response(buf, {
    status: 200,
    headers: {
      ...cors,
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="awoc-2027-github-activity.xlsx"',
    },
  });
}));
