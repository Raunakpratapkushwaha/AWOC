import fs from "node:fs";
import path from "node:path";
import * as XLSX from "xlsx";
import { ROOT, getEnv } from "./config.js";
import { buildActivitySheets } from "./workbook.js";

export function buildWorkbook(tabs) {
  const wb = XLSX.utils.book_new();
  for (const tab of tabs) {
    const ws = XLSX.utils.aoa_to_sheet(tab.rows);
    XLSX.utils.book_append_sheet(wb, ws, tab.title.slice(0, 31));
  }
  return wb;
}

export async function generateExcelBuffer(db) {
  const tabs = await buildActivitySheets(db);
  const wb = buildWorkbook(tabs);
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
}

export async function writeExcelToDisk(db) {
  const relPath = getEnv("EXCEL_OUTPUT_PATH", "exports/awoc-github-leaderboard.xlsx");
  const absPath = path.isAbsolute(relPath) ? relPath : path.join(ROOT, relPath);
  fs.mkdirSync(path.dirname(absPath), { recursive: true });
  const tabs = await buildActivitySheets(db);
  const wb = buildWorkbook(tabs);
  XLSX.writeFile(wb, absPath);
  return {
    path: absPath,
    rows: Object.fromEntries(tabs.map((t) => [t.title, Math.max(0, t.rows.length - 1)])),
  };
}
