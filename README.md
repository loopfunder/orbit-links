# Orbit Links

Follow a faint source across several observing nights, fit its orbit, and add a verified path to a shared map of the solar system. The atlas opens with three linked orbits. Select one to blink through the plates, compare measured and predicted positions, and inspect the six orbital elements.

Wave-1 fields are reproducible synthetic sky-survey benchmarks modeled on real observing cadences; if archival telescope detections are added later, an accepted linkage is a mathematical candidate orbit, not an IAU-confirmed asteroid discovery.

## Contribute one linkage

Pick one of 30 survey slots. Each has a specific sky position, a pinned field with a rough trial orbit, a cadence target and a residual ceiling. Save one new JSON file at its assigned path. The desk checks it offline against the accepted inventory. Start with the [desk](https://loopfunder.com/help-build/orbit-links), [format and worked example](docs/FORMAT.md), [quality thresholds](docs/QUALITY.md) and [pull request instructions](CONTRIBUTING.md).

Use the first exposure to find a few plausible sources near the assigned anchor. For each one, compare its offset east and north of the trial prediction on successive nights. Follow offsets that drift smoothly, and refit each candidate track before choosing one. In the accepted *Steep Northern Climber* survey, the first observation was 1,337 arcseconds from the trial position. On night four another source passed just 169 arcseconds from the trial, while the fitted track lay 1,460 arcseconds away. The accepted fit reproduces every linked observation to within 0.50 arcseconds. [Worked fitting instructions](docs/FORMAT.md#recover-a-first-track)

## Run locally

Use Node 22. No install step. The included index and images work on any static HTTP host, including a subdirectory. For local changes, regenerate the index and start a server.

```sh
npm run registry
npm run serve
```

Visit `http://localhost:8080/` or `http://localhost:8080/#o003`. Use the arrow keys to step through nights and Space to toggle playback. Night playback starts paused. The solar-system map can play or pause its 24-day ephemeris and starts still when reduced motion is enabled. The complete trail and a table of every observation remain visible. Every map orbit also has a keyboard-accessible text link.

```sh
npm run check -- orbits/o001.json
npm test
```

Use `ORBIT_LINKS_NO_GIT=1 npm test` for a checkout where Git must stay unused. Only the history-backed and real-repository integration cases skip. Direct gate, workflow, receipt, verdict, scientific cross-checks and registry tests still run.

## Repository

| Path | Contents |
| --- | --- |
| orbits/ | Accepted JSON and the generated public index |
| fields/ | Six pinned survey catalogues, daily Earth vectors and approximate search priors |
| desk/items/ | Base-branch slot rules, difficulty, effort and previews |
| src/kepler.js | Mechanics shared by the checker and instruments |
| tools/desk-check/ | Trusted gate, orbit checker and local wrapper |
| tools/refine-orbit.mjs | Least-squares helper for a proposed association |
| tools/registry/, tools/make-thumbs.mjs | Publication, attribution and deterministic thumbnails |
| test/ | Independent orbital predictions, calibration examples and rejection cases |

The local index credits the three seed slots to Loopfunder and uses unknown for other additions without history. Pages rebuilds attribution from the latest adding commit, honours desk builder credit, checks the combined inventory and generates thumbnails before staging the site. Seed slots are creator-reserved.

## Creator setup

Enable GitHub Actions Pages on a public repository, allow fork pull request checks with read-only permissions, and require the trusted desk check and review on protected files. Block force pushes and deletion on main. Restrict bypass to the creator and grant the desk app access to its managed branches. The desk should recheck the exact candidate against the current base when merging.

Code is Apache-2.0. Survey and linkage content is CC BY 4.0. Retain the listed contributor credit when reusing a linkage. [Code licence](LICENSE) · [Content licence](LICENSE-ORBITS) · [Notice](NOTICE)

## Follow a survey

Select a point on the sky chart or choose its name from the pointing list. The anchors show right ascension and declination from the published survey brief. Fitted orbits appear separately in the heliocentric atlas. A free pointing opens its picture, tier, estimated time and direct reservation link. While a fit is being checked, its marker and the activity list display its state. The accepted trajectory and its credit come from the published orbit index.

Use **Replay the build** or open `?replay=1#atlas` to scrub through placements and removals. A historical pointing can appear on the sky sheet even when its old orbital solution is unavailable. If history cannot load, the player uses the published solutions in deterministic order. Reduced motion starts the player paused and disables visitor sharing until selected. The visitor control shows other viewers at their survey coordinates when the optional desk service is available.

For a local Pages-layout preview, run `node tools/registry/build-orbits-index.mjs` in a Git checkout, then `node tools/preview-survey.mjs`. With existing Playwright, Chromium and ffmpeg, run `node tools/make-replay.mjs` for `shots/replay.webm` and `shots/replay.jpg`. Pass `--out src` to refresh the copies served with the viewer. The capture uses the public desk timeline and published catalogue data. Both the recorder and the optional headless test, `node tools/verify-live-survey.mjs`, accept `--playwright /path/to/index.mjs --browser /path/to/chromium`.
