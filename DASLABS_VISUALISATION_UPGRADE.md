# DAS LABS visualisation upgrade, Phase 1

Working record of the visual identity, workspace and 3D programme. Updated with every batch. Deployed to daslabs.uk on 22 December 2026 as Fly release 48; release 47 is the one before it.

Rollback point: git tag `baseline-visual-phase1`.

## State by milestone

| Milestone | State | Notes |
|---|---|---|
| M1 audit, baselines, regression fixtures, tokens | Done | 37 frozen solver outputs, `tests/test_solver_freeze.py`. Before screenshots kept outside the repo. |
| M2 materials, lighting, quality, loading | Implemented | Named alloys in `teardown/shared/alloys.js`, eight lighting environments (five of them the brief's presets), five quality settings, context-loss recovery. Normal and roughness maps are generated in code. |
| M3 homepage sequence | Implemented | One unbroken shot over six chapters: front, whole, casing opened by turning section planes, hot section, taken apart, laboratories. Chapter buttons and a slider drive the same position. Stills version without 3D or with reduced motion. Not done: transparent casings and isolating one part on the homepage (both exist in the viewers). |
| M4 workspace in the three labs | Implemented | Shared shell, inputs, inspector, projects, layouts, palette, undo. |
| M5 3D inspection | Implemented | One set of tools in all four viewers, motors included. |
| M6 plots, linked selection, provenance, export | Implemented | Every chart is the shared plot, the compressor map and sensitivity ranking included. Stations, crank angle and burn time are linked both ways with the 3D view where the solver has them. Any input can go back to its baseline value. |
| M7 performance, accessibility, other browsers | Partial | Measured on one machine, see below. Chromium and Edge only. No screen reader or real phone or tablet has been used. |

## Architecture

- `app/static/ds/tokens.css`: colours, type, spacing and motion for all labs. Each lab sets its accent and chart colours only.
- `app/static/ds/workspace.js` and `.css`: the application shell. It moves the page's existing elements into panes, so ids, handlers and solver code are unchanged and the page still reads without JavaScript.
- `app/static/ds/lab-{propulsion,piston,thrust}.js`: one adapter per lab, stating what goes where and how to read and write its state.
- `app/static/ds/fields.js`: typing on a slider's value, steps, range messages, reset, lock, details card.
- `app/static/ds/plot.js`: the one chart (SVG). Replaces the canvas and SVG drawing code each lab had.
- `teardown/shared/`: the 3D tools, used by all four viewers. `rig.js` pointer and touch, `navigate.js` cameras and cube, `assembly.js` parts tree, `viewtools.js` planes, drawing modes, selection outline and quality, `explode.js`, `markup.js` measuring, notes and pictures, `inspect.js` the panel that holds them, `alloys.js` materials, `environments.js` lighting.
- Each viewer adds only its geometry, its solver link and its own panels. The two ThrustLab viewers also share one stage.
- Labs announce each solve with `das:solved` and expose `PropulsionLab`, `PistonLab` and `ThrustState`.

## Decisions

- Piston accent is `#d48a5a`, not the brief's `#D9A16C`, and the warning colour is `#f2c744`, not `#E5B765`. The brief's pair were 9 degrees of hue apart, so an accent could be read as a warning.
- Metrics no longer count up. A number appears as the solver returned it.
- A failed sweep case is a gap in the curve, not a line drawn across it.
- The engine comparison uses two charts, one per unit, instead of two bar sets on one unlabelled scale.
- The 3D view in a console draws the inputs that were solved, not the ones being typed. The status bar says when the two differ.
- The engine opens in the console's 3D view only once it is the console's own engine; until then the loading cover stays.
- Electric thrusters have no published dimensions to draw from, so measuring is refused there rather than giving a number.
- Inspection, high contrast and neutral lighting turn glow and heat haze off.
- No new runtime dependency. Fonts are served from the app instead of Google Fonts.

- The homepage camera is interpolated in azimuth, elevation and distance rather than with quaternions. It is one path with no cuts, and the horizon never tilts.
- A new cut in the jet and rocket viewers rebuilds geometry. The button shows as pressed first, so a click answers at once.
- The orientation cube's faces are smaller than 24 px at some angles; the same views are full-size buttons in the View tab.
- Phones still get PropulsionLab's own phone console at `/m`, with a link to the full one. PistonLab and ThrustLab use the shared workspace on phones.

## Tests

- `python -m pytest`: 1,249 passed.
- `tests/test_solver_freeze.py`: 37 of 37. Eleven jet, ten piston and seven liquid rocket gallery engines and nine solid, hybrid and electric presets, relative tolerance 1e-9. No Python file outside `tests/` and `teardown/` has changed since the baseline tag.
- `node tests/e2e/workspace.cjs`: the three workspaces, 94 of 94 in Chromium and in Edge. Includes both guided tours.
- `node tests/e2e/viewers.cjs`: the inspection tools, the loading cover and the no-WebGL message on five viewer pages, 122 of 122 in Chromium. In Edge the jet and piston pages were run, 49 of 49.
- `node tests/e2e/home.cjs`: 27 of 27 in Chromium and in Edge.
- `node tests/e2e/access.cjs chromium names`: control names, unique ids, headings, landmarks, text contrast of 4.5:1 and target size on thirteen pages, desktop and phone width. Clean. It cannot judge text over pictures.
- `node tests/e2e/access.cjs chromium sizes`: thirteen sizes from 3840x2160 to 360x640. No sideways overflow and no control out of reach.
- Set `CHANNEL=msedge` to run any of these in Edge. Firefox and WebKit are not installed on this machine and have not been run.

## Performance

Measured on this machine (RTX 4070 Laptop GPU, local server, 1440x900, empty cache). These are lab figures from one computer, not from visitors.

| Page | LCP | CLS | Slowest click | Frame rate |
|---|---|---|---|---|
| Home | 0.52 s | 0.001 | 32 ms | 60 |
| PropulsionLab | 0.59 s | 0.001 | 56 ms | 60 |
| PistonLab | 0.43 s | 0.003 | 64 ms | 60 |
| ThrustLab | 1.10 s | 0.002 | 32 ms | 60 |
| Jet 3D | 0.87 s | 0.009 | 56 ms | 60 |
| Piston 3D | 0.39 s | 0.014 | 48 ms | 60 |
| Rocket 3D | 0.38 s | 0.009 | 32 ms | 60 |
| Motors 3D | 0.67 s | 0.008 | 48 ms | 60 |

- Before this pass: PropulsionLab CLS 0.117, and changing the jet viewer's cut took about 600 ms to answer.
- 60 frames a second at 3840x2160 on the homepage and on the jet, piston and rocket viewers. 60 is the display's limit here, so there may be more in hand.
- Processor slowed to a quarter: the jet, piston and rocket viewers start at 20 to 37 and settle at 36 to 40 once automatic quality has stepped down. The homepage held 30 at phone width, with single frames of up to 100 ms.

## Known limits

- Phone and tablet layouts have been looked at in emulation only.
- No light theme.
- Projects are kept in the browser's local storage; clearing it loses them unless they were exported.

## Scientific wording to review (nothing changed here)

- `methodology.html` says every engine but the turbojet is constant-property throughout and that no engine has been compared with manufacturer data. The turbofan now has a Level 1 property model, and 26 turbofans are compared with the ICAO databank. The page is out of date.
- Homepage and console quote the same turbofan comparison in two ways: mean absolute error (19% and 9%) and mean signed error (19% and 8%). Both are right; one form everywhere would be clearer.
- PistonLab has not been compared with a measured engine.

## Next steps

1. Firefox and WebKit runs, and a real phone and tablet.
2. A pass with a screen reader.
3. Bring `methodology.html` up to date.
