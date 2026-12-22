# Visual programme

Extends DEVELOPMENT_ROADMAP.md. It covers how DAS LABS looks and how its models are inspected. It changes no equation,
input or result: rendering reads solver output and never feeds back into it.

## Rules

1. A shape on screen is either computed or illustrative, and the page says which. Station values, shaft speeds, piston
   and valve positions, grain burn-back and port growth are computed. Engine geometry is representative, not a maker's
   drawing. Plumes, flames and flow streaks are illustrations set from solved states.
2. Motion follows a user action or a simulation state. The home page draws only while it is being scrolled.
3. Results on screen are the solver's. The home page poses its engines from `teardown/home-3d/solved.json`, and
   `tests/test_home.py` fails if the solvers stop agreeing with that file.
4. Quality drops before frame rate does, and a device that cannot run the 3D gets stills with the same content.
5. Reduced-motion settings are honoured: no tours, no camera flights, and stills on the home page.

## Design tokens

| | PropulsionLab | PistonLab | ThrustLab |
|---|---|---|---|
| Accent | ice blue `#7ba7eb` | copper `#d9824a` | violet `#a78bfa` |

Status colours are shared and reserved for engineering conditions: caution `#f2c744`, critical `#ff6b62`, pass
`#84cc8a`. Cautions carry a triangle and critical messages a diamond, so the level never rests on colour alone.
Before this, PistonLab's accent `#e8923e` and the caution colour `#d4a155` were close enough to be confused.

## Done

- **3D viewers (jet, piston, liquid rocket):** a View tab with perspective and orthographic cameras; shaded, blueprint
  and wireframe drawing; ghosting or isolating around a selected part; three movable section planes with hatched cut
  faces; clickable station planes (jet and rocket); a live cross-section; and comparison of a changed point with the
  design point as an outline and a table.
- **Entry:** one engine fills the screen under a single light that the pointer moves; choosing a lab cuts that engine
  away along its axis and brings in the lab's own. Without 3D, the same views are stills.
- **Home page, below the entry:** the CFM56-7B, F136 and Merlin 1D models, driven by scroll: camera, section plane, shaft angle and
  exploded assembly. ThrustLab is marked "In development".
- **Workstation layer (consoles and those viewers):** command palette (Ctrl K), shortcut list (?), presentation mode
  (Shift P), PNG export of canvas charts and SVG export of vector charts.
- **Weight:** fonts are shared cached files instead of being embedded, about 150 KB less per viewer page. The home page
  loads its 3D after the page itself, one engine at a time.

## Measured

Taken on the development PC (Windows, Chromium, 1440 x 900) on 2026-12-22. No phone or low-power laptop has been tested.

| Check | Result |
|---|---|
| Home page scrolled end to end in 6 s | two runs: 362 and 359 frames, median 16.7 ms, slowest frame 16.8 and 33.3 ms |
| Same, before shaders were prepared in advance | one freeze of 3.1 s |
| WebGL disabled, or software rendering | stills shown, no 3D script downloaded |

## Not done

In the order proposed:

1. Real-device testing on a phone and an integrated-GPU laptop, then tuning of the quality tiers.
2. View tools on the solid, hybrid and electric motors page.
3. SVG export for the canvas charts in PropulsionLab and PistonLab. They export PNG at screen resolution today, which is
   too coarse for print at full width.
4. Light theme for consoles and charts, checked for contrast.
5. Resizable and dockable panels, with the layout remembered.
6. Experiment explorer: saved runs with inputs, solver version and fidelity level, compared side by side.
7. Convergence and uncertainty views, only for solvers that report residuals or ranges.
8. Timelines for the transient solvers, and smooth chart transitions between two valid results.

Each is finished when it works in all the labs it applies to, by keyboard, with reduced motion, and has a test.
