# Timeline Reel

Turns a Google Maps Timeline export into a vertical video of your trips on a satellite globe.
Runs entirely in the browser: the export is parsed, reviewed and drawn on the user's device.

    npm install
    npm run dev        # http://127.0.0.1:5199
    npm test
    npm run build && npm run e2e   # drives the built app in Chrome, desktop and phone; FILE=<export> adds a real one
    npm run wifi       # serve the build to phones on this Wi-Fi
    npm run inspect -- <Timeline.json> [km]   # print what trip detection finds

## How it fits together

- `src/timeline/parse.ts` reads the iPhone, Android and older Takeout formats into position fixes.
- `src/timeline/detect.ts` finds home, trips, stops and transport. Guesses are recorded as flags that the review screen shows.
- `src/timeline/geo.ts` names places from a bundled gazetteer (`public/geo`, rebuilt by `scripts/build-geo.py`).
- `src/edits.ts` holds every change the user makes, as pure functions, apart from what was detected.
- `src/ui/` is the review screen, built from shadcn/ui components in `src/components/ui`.
- `src/landing/` is the start page. `content.ts` has its words and `scene.ts` its Three.js scene.
- `src/engine/` draws the reel. Every frame is a pure function of its number, onto one 1080x1920 canvas.
- `src/engine/export.ts` encodes that canvas to MP4 with WebCodecs; `score.ts` synthesises the music.
- `scripts/prerender.tsx` runs after the build and writes the start page, search metadata and security policy into `dist/index.html`.

## Deploying

    SITE_URL=https://your-domain npm run build    # static files in dist/

`SITE_URL` fills in the canonical link, sitemap and link-preview image. It may include a path (`https://name.github.io/timeline-reel`), and the app is then built to live there.

Every push to `main` runs `.github/workflows/deploy.yml`, which tests, builds and publishes to GitHub Pages.

## Privacy

- Stops are drawn at town centres or on a coarse grid, never at a recorded point. Recorded tracks are only drawn more than 4 km from a stop.
- The page contacts two outside servers: tiles.maps.eox.at for satellite tiles, which reveal the regions visited, and GoatCounter for anonymous counts. The built page's Content-Security-Policy blocks every other destination; keep it that way.
- `src/count.ts` lists everything that may be counted. Never add anything taken from a person's file. Counting is off unless `COUNTER_URL` is set at build time; the deploy workflow reads it from the repository variable of that name.
- `.gitignore` excludes Timeline exports. Never commit one; tests, and the clip in `public/demo`, use the made-up traveller in `src/sample.ts`.

## Not done yet

- Real road shapes: where the export has no track, the route is a plain curve.
- Tile hosting. The public EOX server is fine for development but not for an app's traffic.
- Testing on real phones, tablets and Safari. So far only Chrome, with emulated screen sizes.
