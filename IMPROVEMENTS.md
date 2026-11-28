# Ottawa Mobility MVP - improvement backlog and log

Owner: Zeina (ABZ Consulting, Group C2). Competition: Telfer Internal Case Competition, **Sat 28 Nov 2026**.
Goal: a 60-90 second live demo for judges. Judges score (rubric, 95 pts): problem and solution (25), implementation/adoption/evaluation (25), budget and value (20), presentation and integration (5), Q&A defence (20).
Reference: GovTech Singapore bus-simulation / digital-twin style (animated vehicles, scenario controls, live KPI panel).

## How to run
- `node check.js` (model sanity checks, must print "All checks passed")
- Serve: `python -m http.server 5188 --directory ottawa-mvp` (launch config `ottawa-mvp` in `.claude/launch.json`) then open http://localhost:5188
- Files: `model.js` (pure model, all dummy numbers in CONFIG), `app.js` (UI + animation), `index.html`

## Rules for every improvement run
1. Read this file first. Take the next 2-3 unchecked items, top to bottom.
2. Keep it a single static site (no build step, no network dependencies). Must work from a local file server and on a laptop at the competition.
3. All numbers stay labelled DUMMY unless taken from the deck (Route 98 ~13% / 99 ~22% cancellations, 467 of 520 buses, $4.1M invest, $1.8M/yr, $13.2M vs $10.8M, +21% ROI, break-even year 4, $9.2M/yr rider time at $20/hr).
4. After changes: run `node check.js`, load the page, check the console for errors, check desktop width (1280) and a narrow width (390).
5. Only touch files inside this folder (its own git repo, remote `origin` = private GitHub repo). At the end of each run: `git add -A`, commit with a clear message, `git push` to `main`. Never commit secrets. Add a line to the log below for each run.
6. Honesty over polish: never claim a result the model does not produce. Keep assumptions visible and testable.

## Backlog (highest value first)
- [x] (done 2026-11-26, v0.2) **Guided demo mode** ("Start 90-second demo"): auto-plays a scripted tour with captions: problem (Nadia misses her train) -> today's plan fails -> digital twin plan works -> bad-weather stress test -> assumption slider (pessimistic) -> business case. Big caption bar, large text readable from the back of a room, ESC to exit.
- [x] (done 2026-11-27, v0.3) **Q&A defence panel** (rubric criterion 5): likely judge questions with a one-line evidence-backed answer and a button that sets the sliders to show it (e.g. "What if the twin only delivers half the gain?" -> pessimistic preset; "Does it hurt other riders?" -> table; "Why not just buy more buses?" -> options table from deck: simulation 4.25/5).
- [x] (done 2026-11-27, v0.3) **Sensitivity tornado chart**: which assumption moves transfer success the most (rubric criterion 3: tests key assumptions).
- [x] (done 2026-11-27, v0.4) **Reroute-style planner** (user asked to match GovTech Reroute): top bar Scenario/Service/Weather/Direction, KPI strip with outcome chips + CSV, schematic Ottawa map (Line 1, Line 2, Routes 98/99, stop IDs), right side Layers panel (13 toggles) + Summary of selected stop, live vehicles sampling the model, zoom/pan, map step added to the guided demo.
- [ ] **18-month checkpoint view**: baseline vs decision gates from the deck (month 9 within 10% of real run times; month 18 expand/modify/stop) with the KPI thresholds shown as pass/fail against the current simulation.
- [~] (390px overflow fixed 2026-11-27; 768 and 1920 still unchecked) Responsive/mobile polish and a print-friendly layout; check 390px, 768px, 1280px, 1920px.
- [ ] Accessibility pass: keyboard control of all buttons, aria-live on status messages, colour-contrast, reduced-motion option.
- [ ] Add a "data sources" drawer: what real data would replace the dummy values (OC Transpo GTFS and GTFS Realtime, tap-on/tap-off, GeoOttawa winter cycling/sidewalk layers, City snow-clearing priorities) and who controls each (case Exhibit 1).
- [ ] Equity view: show who is left out (no smartphone, language, mobility) and how the plan serves them (rubric criterion 2).
- [ ] Screenshots of the MVP saved to `ottawa-mvp/screens/` for the deck slide placeholder "[Add MVP screenshot or live demo here]" (desktop 1280 wide, key states: base fails, twin connects, stress chart, sliders).
- [ ] A backup screen-recording script/instructions in README (live demos fail; 60 s recorded fallback).
- [ ] Performance: make sure animation stays smooth at 1080p; avoid re-running Monte Carlo on every slider tick (debounce).

## Log
- 2026-11-26: v0.1 built: model.js (paired Monte Carlo, 2 hubs, 3 personas, 4 weather levels), animated side-by-side panels (today vs digital twin), KPI cards vs deck targets, persona table, weather stress chart, assumption sliders with pessimistic/base/optimistic presets, deck business-case strip.
- 2026-11-26: v0.2: guided demo (8 captioned steps, ~75 s, Next/Esc/arrow keys). Found by the pessimistic preset that tight sizing hurt fast walkers (Amir/Sarah worse off); fixed with a minimum transfer floor (minGap = today's 6 min) and added a pessimistic-case check to check.js. Winter gap cut is now 53-55% (target 50%): thin margin, watch it. Weakest: Q&A panel, sensitivity chart, mobile layout untested.
- 2026-11-27: v0.3 (run by Claude directly: the scheduled run stopped at a permission prompt and made no changes): Q&A defence panel (7 judge questions with buttons that drive the demo), sensitivity tornado chart (cancellations avoided and bus lateness matter most; Nadia's speed matters least), button renamed 75-second, mobile 390px overflow fixed. Weakest: 18-month checkpoint view, equity view, data-sources drawer, accessibility, screenshots for the deck, backup recording.
- 2026-11-27: v0.4: rebuilt the top of the page to match GovTech Singapore's Reroute (map-first layout, layers and summary on the side) with Ottawa layers: transfer risk, snow-clearing priority, accessibility, weather, live vehicles. Map geometry is schematic and dummy; outcome rates come from model.js (monteCarlo now also returns cancelMiss and missRan). Guided demo now has 10 steps (~90 s). Not done: 768/1920 checks of the new planner, real basemap tiles, screenshots saved to screens/.
- 2026-11-27: v0.5: real Ottawa map (Leaflet + OSM tiles, real Route 98/99 stops and street paths, O-Train stations), demand + season route optimizer (reroute.js: stop merging and real-street detours ranked by simulated riders, trip time and bus-hours), data-sources slide, explanations under every section, Q&A moved to docs/Judge-QA.docx. Route 99 hub is Greenboro (real OSM alignment), the deck said Limebank. Map tiles need internet; open the page once at the venue so tiles cache.

- v0.6: simulated route change. Picking a service, season or time re-runs the optimizer, draws old route (grey dashed) vs new route (green, animated) with removed stops marked, and compares route metrics and each persona's own trip (boarding stop, walk, door-to-train time) with an accessibility watch-out.
- v0.7: Simulate button. Ranks every route shape, draws the top 3 on the map in different colours (today grey dashed, removed stops as coloured x), and the side panel explains why each wins with metrics and per-persona impact.
- v0.8: plain-language Simulate panel (map colour legend, 3 steps, simple titles, one-line verdict, vs-today chips, details folded away); top 3 now 3 different street paths
