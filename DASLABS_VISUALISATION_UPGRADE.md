# DAS LABS visualisation upgrade, Phase 1

Working record of the visual identity, workspace and 3D programme. Updated with every batch. Nothing here is deployed.

Rollback point: git tag `baseline-visual-phase1`.

## State by milestone

| Milestone | State | Notes |
|---|---|---|
| M1 audit, baselines, regression fixtures, tokens | Done | 37 frozen solver outputs, `tests/test_solver_freeze.py`. Before screenshots kept outside the repo. |
| M2 materials, lighting, quality, loading | Implemented | Named alloys in `teardown/shared/alloys.js`, eight lighting environments (five of them the brief's presets), five quality settings, context-loss recovery. Normal and roughness maps are generated in code. |
| M3 homepage sequence | Not started | The page still has the earlier design. |
| M4 workspace in the three labs | Implemented | Shared shell, inputs, inspector, projects, layouts, palette, undo. |
| M5 3D inspection | Implemented | One set of tools in all four viewers, motors included. |
| M6 plots, linked selection, provenance, export | Partial | The 3D view loads the console's solved engine in all three labs. Stations, crank angle and burn time are linked both ways where the solver has them. Compressor map and sensitivity chart still use the old canvas code. |
| M7 performance, accessibility, other browsers | Not started | |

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

## Tests

- `python -m pytest`: whole suite.
- `tests/test_solver_freeze.py`: the eleven jet, ten piston and seven liquid rocket gallery engines and the nine solid, hybrid and electric presets, relative tolerance 1e-9.
- `node tests/e2e/workspace.cjs`: drives the three workspaces in a browser. Chromium: 85 of 85.
- `node tests/e2e/viewers.cjs`: drives the inspection tools on five viewer pages. Chromium: 118 of 118.
- Firefox and WebKit: not run, they are not installed on this machine.

## Known limits

- Phone and tablet layouts have been looked at in emulation only.
- Projects are kept in the browser's local storage; clearing it loses them unless they were exported.

## Next steps

1. Homepage sequence.
2. Compressor map and sensitivity charts on the shared plot.
3. Performance, accessibility and other browsers.
