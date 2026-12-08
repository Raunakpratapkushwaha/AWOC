import fs from "node:fs";
import path from "node:path";
import express from "express";
import app from "./app.js";
import { ROOT, getEnv } from "./lib/config.js";

// Serve only public frontend assets and HTML pages (never .env, server/, or supabase/)
for (const dir of ["css", "js", "assets"]) {
  app.use(`/${dir}`, express.static(path.join(ROOT, dir)));
}
app.get("/data/orgs.json", (_req, res) => res.sendFile(path.join(ROOT, "data", "orgs.json")));
app.get("/data/tracked-repos.json", (_req, res) => res.sendFile(path.join(ROOT, "data", "tracked-repos.json")));

const HTML_PAGES = new Set(["index", "login", "dashboard", "leaderboard", "admin", "rules", "orgs"]);

app.get("/", (_req, res) => res.sendFile(path.join(ROOT, "index.html")));
app.get("/:page", (req, res, next) => {
  const slug = String(req.params.page).replace(/\.html$/i, "");
  if (!HTML_PAGES.has(slug)) return next();
  const file = path.join(ROOT, `${slug}.html`);
  if (!fs.existsSync(file)) return next();
  res.sendFile(file);
});

const port = Number(getEnv("PORT", "8000")) || 8000;
app.listen(port, () => {
  console.log(`AWoC 2027 Node.js server running at http://localhost:${port}`);
});
