# DAS LABS visualisation upgrade, Phase 1

Working record of the visual identity, workspace and 3D programme. Updated with every batch. Nothing here is deployed.

Rollback point: git tag `baseline-visual-phase1`.

## State by milestone

| Milestone | State | Notes |
|---|---|---|
| M1 audit, baselines, regression fixtures, tokens | Done | 37 frozen solver outputs, `tests/test_solver_freeze.py`. Before screenshots kept outside the repo. |
| M2 materials, lighting, quality, loading | Not started | |
| M3 homepage sequence | Not started | The page still has the earlier design. |
| M4 workspace in the three labs | Implemented | Shared shell, inputs, inspector, projects, layouts, palette, undo. |
| M5 3D inspection | Not started | The earlier viewer tools are still there. The motors viewer has none. |
| M6 plots, linked selection, provenance, export | Partial | Plots and exports done. Compressor map and sensitivity chart still use the old canvas code. The 3D view does not yet load the console's own engine in PropulsionLab and ThrustLab. |
| M7 performance, accessibility, other browsers | Not started | |

## Architecture

- `app/static/ds/tokens.css`: colours, type, spacing and motion for all labs. Each lab sets its accent and chart colours only.
- `app/static/ds/workspace.js` and `.css`: the application shell. It moves the page's existing elements into panes, so ids, handlers and solver code are unchanged and the page still reads without JavaScript.
- `app/static/ds/lab-{propulsion,piston,thrust}.js`: one adapter per lab, stating what goes where and how to read and write its state.
- `app/static/ds/fields.js`: typing on a slider's value, steps, range messages, reset, lock, details card.
- `app/static/ds/plot.js`: the one chart (SVG). Replaces the canvas and SVG drawing code each lab had.
- Labs announce each solve with `das:solved` and expose `PropulsionLab`, `PistonLab` and `ThrustState`.

## Decisions

- Piston accent is `#d48a5a`, not the brief's `#D9A16C`, and the warning colour is `#f2c744`, not `#E5B765`. The brief's pair were 9 degrees of hue apart, so an accent could be read as a warning.
- Metrics no longer count up. A number appears as the solver returned it.
- A failed sweep case is a gap in the curve, not a line drawn across it.
- The engine comparison uses two charts, one per unit, instead of two bar sets on one unlabelled scale.
- No new runtime dependency. Fonts are served from the app instead of Google Fonts.

## Tests

- `python -m pytest`: whole suite.
- `tests/test_solver_freeze.py`: the eleven jet, ten piston and seven liquid rocket gallery engines and the nine solid, hybrid and electric presets, relative tolerance 1e-9.
- `node tests/e2e/workspace.cjs`: drives the three workspaces in a browser. Chromium: 72 of 72. Firefox and WebKit: not run, they are not installed on this machine.

## Known limits

- Phone and tablet layouts have been looked at in emulation only.
- Projects are kept in the browser's local storage; clearing it loses them unless they were exported.

## Next steps

1. Viewers: load the console's exact engine, assembly tree, cameras, sections, measurement, motors page included.
2. Materials, lighting presets, quality settings, loading and recovery.
3. Homepage sequence.
4. Performance, accessibility and other browsers.
