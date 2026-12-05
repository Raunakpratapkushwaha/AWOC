# ABES Winter of Code 2027: website

A static site with no build step, in the "Offline" theme: a retro computer on a grassy hill under a sky that cycles from night to day to sunset and back. During the cycle the screen powers on and types out a git session.

## Files

```
awoc-site/
├── index.html          page structure and all copy
├── css/style.css       all styles (colours and fonts are at the top in :root)
├── js/config.js        ← EDIT THIS: Unstop link, Discord, socials, email, dates, timeline
├── js/scene.js         the animated hill/computer canvas (used in the hero and the footer)
├── js/main.js          nav, countdown, timeline, points calculator, scroll reveal
└── assets/favicon.svg
```

## Before launch (12 Dec 2026)

In `js/config.js`:
- `registerUrl`: the real Unstop listing URL
- `discordUrl`: the Discord invite
- `sponsorEmail`: the address sponsors should write to
- `social`: LinkedIn, Instagram, X and GitHub links

In `index.html`:
- The "Code of Conduct" footer link currently points to the FAQ. Point it at your real CoC page once you have one.
- When a sponsor signs, replace a "Your logo here" slot in the Partners section and the hackathon line "Sponsor problem statements and APIs will be announced here."

## Run locally

Open `index.html` in a browser, or serve the folder:

```
python3 -m http.server 8000
# then open http://localhost:8000
```

## Deploy (free)

- **GitHub Pages:** push the folder to a repo, then Settings → Pages → deploy from the main branch, root folder.
- **Netlify / Vercel:** drag and drop the folder, or import the repo. No build command, and the output directory is the root.

## Notes

- The countdown, the registration status line and the "Now" marker on the timeline all update automatically from the dates in `config.js` (IST).
- The animation pauses when it's off-screen and turns off for visitors who have "reduce motion" enabled.
- Fonts (Instrument Serif, Inter, JetBrains Mono) load from Google Fonts.
