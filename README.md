# Ottawa Mobility Digital Twin - MVP

Working prototype for **ABZ Consulting (Group C2)**, Telfer Internal Case Competition, 28 Nov 2026.
"Simulate first, launch second": a digital twin of the bus-to-O-Train transfer on Routes 98 and 99.

- Side-by-side animated replay of the same winter day: today's plan vs the digital-twin plan
- 3 personas (Nadia with a walker, Amir, Sarah), 2 transfer hubs, 4 weather levels
- 1,500-day Monte Carlo results, KPI targets from the deck, stress test, assumption sliders
- Guided ~75 s demo mode (button at the top)

**All service levels, distances, delays and effect sizes are DUMMY / illustrative.** Only figures taken from the team deck are real (Route 98 ~13% / Route 99 ~22% cancellations, 467 of 520 buses, budget and ROI).

## Run
    python -m http.server 5188
    # open http://localhost:5188
    node check.js   # model sanity checks

No build step, no dependencies. `model.js` = pure model (assumptions in CONFIG), `app.js` = UI/animation.
Backlog and log: `IMPROVEMENTS.md`. Visual approach inspired by GovTech Singapore style bus-simulation twins.

## v0.4 layout (Reroute-style)
Top: scenario, service, weather and direction bar, then a KPI strip (riders per day, stranded, outcome chips, CSV export). Middle: schematic Ottawa map with a Layers panel and a Summary of the selected stop on the right. Below: the minute-by-minute transfer view, stress test, assumption sliders, tornado chart, judge Q&A and business case. Map shape, stop IDs and volumes are dummy data. Reference: GovTech Singapore's Reroute (tech.gov.sg TechNews, 20 March 2019).
