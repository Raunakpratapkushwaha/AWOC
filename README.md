# ABES Winter of Code 2027: website

A static site with no build step. A meadow photo with a retro computer sits behind the whole page. As you scroll:
- the time of day moves from morning to day, sunset, dusk and night;
- the camera pans and zooms so the computer moves between sections;
- the computer's screen switches to a new animation for each section.

## Files

```
awoc-site/
├── index.html          page structure and all copy
├── css/style.css       all styles (colours and fonts are at the top in :root)
├── js/config.js        ← EDIT THIS: Unstop link, Discord, socials, email, dates, timeline
├── js/scene.js         the meadow scene: camera, time-of-day grading, seeds, fireflies
├── js/channels.js      what the computer screen shows in each section
├── assets/meadow.jpg   the background photo
├── js/main.js          nav, countdown, timeline, points calculator, scroll reveal
└── assets/favicon.svg
```

## Tracking system

Sign-in with GitHub, Unstop linking, Track A/B tracking, mentor review and the leaderboard: see [BACKEND.md](BACKEND.md). The inner pages are `login.html`, `dashboard.html`, `leaderboard.html`, `admin.html`, `rules.html` (the rulebook) and `orgs.html` (eligible GSoC orgs). Until the Supabase placeholders in `js/config.js` are filled in, they show "opens 25 Jan" messages instead of failing.

## Before launch (12 Dec 2026)

In `js/config.js`:
- `registerUrl`: the real Unstop listing URL
- `discordUrl`: the Discord invite
- `sponsorEmail`: the address sponsors should write to
- `social`: LinkedIn, Instagram, X and GitHub links

In `index.html`:
- When a sponsor signs, replace a "Your logo here" slot in the Partners section and the hackathon line "Sponsor problem statements and APIs will be announced here."

## Swapping the photo

The current `assets/meadow.jpg` was cleaned from a screenshot, so faint traces of the old title remain on the hills. For the best result, use the original image without any text:

1. Save it as `assets/meadow.jpg`.
2. In `js/config.js`, set `photo.w` and `photo.h` to its size in pixels.
3. Set `screen` to the screen's left, top, right and bottom edges, in pixels.
4. Set `focus` to the computer's centre and `computerWidth` to its width, both in pixels.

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
- Visitors who have "reduce motion" turned on get a still version without the animation.
- Some browsers block a page opened straight from disk from reading the photo's pixels. The dusk and night colour drain then switches off, and everything else still works. Serving the folder (below) avoids this.
- Fonts (Instrument Serif, Inter, JetBrains Mono) load from Google Fonts.
