# DAS LABS visualisation upgrade, Phase 1

Working record of the visual identity, workspace and 3D programme. Updated with every batch. Deployed to daslabs.uk on 22 December 2026 as Fly release 48, with the methodology fix following as release 49. The rebuilt homepage went live on 28 December 2026 as release 50.

Rollback point: git tag `baseline-visual-phase1`.

## State by milestone

| Milestone | State | Notes |
|---|---|---|
| M1 audit, baselines, regression fixtures, tokens | Done | 37 frozen solver outputs, `tests/test_solver_freeze.py`. Before screenshots kept outside the repo. |
| M2 materials, lighting, quality, loading | Implemented | Named alloys in `teardown/shared/alloys.js`, eight lighting environments (five of them the brief's presets), five quality settings, context-loss recovery. Normal and roughness maps are generated in code. |
| M3 homepage | Rebuilt 28 December 2026 | No live 3D. Five short films made from the viewers' own models and ThrustLab's own flow solver, beside charts of solved values: station temperature and pressure, one cylinder's cycle in step with its film, specific impulse against altitude, and the error of every compared engine. One button stops all motion. Complete without scripts, films or motion. |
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

- The homepage used to compile a 3D scene in the visitor's browser and hold it through 14 screens of scrolling. That was slow on ordinary machines, so it now plays films; live 3D stays in the viewers, one click away.
- Films are made offline by `node teardown/home-3d/film.cjs` (Edge, hardware H.264) and the numbers by `python teardown/build_home.py`. The rocket film is computed flow; the engine films are representative geometry and the page says so.
- Accessory gearboxes on the seven turbofans are sized from the gap they sit in (fan case to nacelle, or compressor to core cowl), so they are smaller than real ones; the part card says so. Before, they came through the skin. Engine computers sit on the fan case. The homepage films were made before this and leave the gearbox out.
- Contact shading in the jet viewer now sees both faces of a casing. It used to skip the nacelle and draw the outlines of the parts behind it.
- Six older stills in `app/static/home` are kept because the viewers and workspaces use them as loading covers. Their generator is in git history, before the rebuild.
- A new cut in the jet and rocket viewers rebuilds geometry. The button shows as pressed first, so a click answers at once.
- The orientation cube's faces are smaller than 24 px at some angles; the same views are full-size buttons in the View tab.
- Phones still get PropulsionLab's own phone console at `/m`, with a link to the full one. PistonLab and ThrustLab use the shared workspace on phones.

## Tests

- `python -m pytest`: 1,254 passed.
- `tests/test_solver_freeze.py`: 37 of 37. Eleven jet, ten piston and seven liquid rocket gallery engines and nine solid, hybrid and electric presets, relative tolerance 1e-9. No Python file outside `tests/` and `teardown/` has changed since the baseline tag.
- `node tests/e2e/workspace.cjs`: the three workspaces, 94 of 94 in Chromium and in Edge. Includes both guided tours.
- `node tests/e2e/viewers.cjs`: the inspection tools, the loading cover and the no-WebGL message on five viewer pages, 122 of 122 in Chromium at the last full run. The jet page has since gained ten checks that accessories stay under the skin: 35 of 35 in Edge.
- `node tests/e2e/home.cjs`: 36 of 36 in Chromium and in Edge.
- `node tests/e2e/access.cjs chromium names`: control names, unique ids, headings, landmarks, text contrast of 4.5:1 and target size on thirteen pages, desktop and phone width. Clean. It cannot judge text over pictures.
- `node tests/e2e/access.cjs chromium sizes`: thirteen sizes from 3840x2160 to 360x640. No sideways overflow and no control out of reach.
- Set `CHANNEL=msedge` to run any of these in Edge. Firefox and WebKit are not installed on this machine and have not been run.

## Performance

Measured on this machine (RTX 4070 Laptop GPU, local server, 1440x900, empty cache). These are lab figures from one computer, not from visitors.

| Page | LCP | CLS | Slowest click | Frame rate |
|---|---|---|---|---|
| Home (28 December) | 0.66 s | 0.002 | not remeasured | 60 |
| PropulsionLab | 0.59 s | 0.001 | 56 ms | 60 |
| PistonLab | 0.43 s | 0.003 | 64 ms | 60 |
| ThrustLab | 1.10 s | 0.002 | 32 ms | 60 |
| Jet 3D | 0.87 s | 0.009 | 56 ms | 60 |
| Piston 3D | 0.39 s | 0.014 | 48 ms | 60 |
| Rocket 3D | 0.38 s | 0.009 | 32 ms | 60 |
| Motors 3D | 0.67 s | 0.008 | 48 ms | 60 |

- Before this pass: PropulsionLab CLS 0.117, and changing the jet viewer's cut took about 600 ms to answer.
- 60 frames a second at 3840x2160 on the jet, piston and rocket viewers. 60 is the display's limit here, so there may be more in hand.
- Processor slowed to a quarter: the jet, piston and rocket viewers start at 20 to 37 and settle at 36 to 40 once automatic quality has stepped down.
- Homepage, new (local) against old (live site), same browser and machine, one run each. Time the page could not respond in the first seconds: 0.1 s against 1.5 s; with the processor slowed to a sixth, 0.8 s against 5.0 s, then none against 5.6 s while scrolling. Slowest 5% of frames there: 33 ms against 117 ms. Length: 4.6 screens against 13.9. Download: 0.2 MB at load against 0.5 MB, but 9.7 MB against 0.8 MB if every film is played.

## Known limits

- Phone and tablet layouts have been looked at in emulation only.
- No light theme.
- Projects are kept in the browser's local storage; clearing it loses them unless they were exported.

## Scientific wording to review (nothing changed here)

- Done: `methodology.html` now describes Level 1 and the ICAO comparison, and a test ties its figures to the solver.
- Homepage and console quote the same turbofan comparison in two ways: mean absolute error (19% and 9%) and mean signed error (19% and 8%). Both are right; one form everywhere would be clearer.
- PistonLab has not been compared with a measured engine.

## Next steps

1. Firefox and WebKit runs, and a real phone and tablet.
2. A pass with a screen reader.
