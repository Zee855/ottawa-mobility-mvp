/* Ottawa Mobility MVP - simulation model (ABZ Consulting, Group C2)
 * ALL NUMBERS ARE DUMMY / ILLUSTRATIVE unless marked "deck" (taken from our slides).
 * Pure functions, no DOM, so it runs in the browser and in Node (npm test = node check.js).
 *
 * Idea: replay the SAME bad winter day twice, with the same random draws:
 *   "base" = today's timetable (not synced to trains, generic 6-minute transfer)
 *   "opt"  = simulator-optimised plan (bus timing synced to train departures,
 *            transfer time sized to each rider's real walking speed, storm plan)
 */
(function (root) {
  'use strict';

  var CONFIG = {
    // Hubs from the deck pilot: Route 98 -> Line 1 at Hurdman, Route 99 -> Line 2 at Limebank
    hubs: {
      hurdman: {
        name: 'Hurdman', bus: 'Route 98', train: 'Line 1',
        headway: 300,      // s between trains (dummy)
        dist: 150,         // m bus bay -> platform (dummy)
        busRide: 1320,     // s (dummy)
        trainRide: 960,    // s (dummy)
        cancelBase: 0.13   // deck: Route 98 ~13% cancellations in 2026
      },
      limebank: {
        name: 'Greenboro', bus: 'Route 99', train: 'Line 2',   // real Route 99 (OSM) ends at Greenboro on Line 2; the deck said Limebank
        headway: 360, dist: 120, busRide: 1080, trainRide: 840,
        cancelBase: 0.22   // deck: Route 99 ~22% cancellations at peak
      }
    },
    personas: {
      nadia: { name: 'Nadia', role: 'Senior with a walker', speed: 0.55, snowWalk: 0.45, snowDetour: 40, color: '#7a1c1c' },
      amir:  { name: 'Amir',  role: 'Student',              speed: 1.35, snowWalk: 0.20, snowDetour: 0,  color: '#c2410c' },
      sarah: { name: 'Sarah', role: 'Government worker',    speed: 1.40, snowWalk: 0.20, snowDetour: 0,  color: '#1d4ed8' }
    },
    weather: [
      { id: 0, name: 'Clear' },
      { id: 1, name: 'Snowfall' },
      { id: 2, name: 'Heavy snow' },
      { id: 3, name: 'Storm' }
    ],
    dwell: 20,          // s to get off the bus
    tolerance: 15,      // s before departure you must be on the platform
    nextBusGap: 900,    // s until the next bus if one is cancelled (15 min, dummy)
    delay: { meanBase: 30, meanSnow: 60, sdBase: 60, sdSnow: 45, minEarly: -30 },
    cancelSnowFactor: 0.5,
    cancelMax: 0.6,
    walkNoise: 0.08,
    baseGapMin: 240, baseGapMax: 480,   // base plan: bus->train gap is random 4-8 min (app says 6)
    // Levers of the optimised plan: these are the assumptions the sliders test
    opt: {
      minGap: 360,          // s floor = today's generic 6-minute transfer
      buffer: 120,          // s of spare time added to walk time (dummy)
      bufferPerSnow: 45,    // s extra per snow level
      delayMeanCut: 0.50,   // 50% less average lateness (signal priority + AI arrival prediction)
      delaySdCut: 0.30,     // 30% less lateness spread
      cancelCut: 0.40       // 40% fewer cancellations (timetable matched to real bus availability)
    }
  };

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function gauss(r) {
    var u = 0, v = 0;
    while (u === 0) u = r();
    while (v === 0) v = r();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }
  // One "day" of randomness, shared by both plans so the comparison is paired.
  function draw(r) { return { z1: gauss(r), u: r(), z2: gauss(r), g: r() }; }

  function walkMean(cfg, hubKey, personaKey, snow) {
    var h = cfg.hubs[hubKey], p = cfg.personas[personaKey];
    return h.dist / p.speed * (1 + p.snowWalk * snow) + p.snowDetour * snow;
  }

  function delayParams(cfg, mode, snow) {
    var d = cfg.delay;
    var mean = d.meanBase + d.meanSnow * snow;
    var sd = d.sdBase + d.sdSnow * snow;
    if (mode === 'opt') { mean *= (1 - cfg.opt.delayMeanCut); sd *= (1 - cfg.opt.delaySdCut); }
    return { mean: mean, sd: sd };
  }
  function cancelProb(cfg, mode, hubKey, snow) {
    var p = cfg.hubs[hubKey].cancelBase * (1 + cfg.cancelSnowFactor * snow);
    if (mode === 'opt') p *= (1 - cfg.opt.cancelCut);
    return Math.min(cfg.cancelMax, p);
  }
  // Gap (s) between the bus's SCHEDULED arrival and the train the plan tells the rider to take
  function plannedGap(cfg, mode, hubKey, personaKey, snow, g) {
    if (mode === 'base') return cfg.baseGapMin + (cfg.baseGapMax - cfg.baseGapMin) * g;
    // Never plan a shorter transfer than today's standard (guard: no rider worse off)
    return Math.max(cfg.opt.minGap, walkMean(cfg, hubKey, personaKey, snow) + cfg.opt.buffer + cfg.opt.bufferPerSnow * snow);
  }

  // Simulate one trip. t = 0 is the bus's scheduled arrival at the hub.
  function simulate(cfg, mode, hubKey, personaKey, snow, d) {
    var h = cfg.hubs[hubKey];
    var dp = delayParams(cfg, mode, snow);
    var delay = Math.max(cfg.delay.minEarly, dp.mean + dp.sd * d.z1);
    var cancelled = d.u < cancelProb(cfg, mode, hubKey, snow);
    var A = (cancelled ? cfg.nextBusGap : 0) + delay;            // actual bus arrival
    var wm = walkMean(cfg, hubKey, personaKey, snow);
    var walk = Math.max(0.7 * wm, wm * (1 + cfg.walkNoise * d.z2));
    var reach = A + cfg.dwell + walk;                            // when rider is on the platform
    var D = plannedGap(cfg, mode, hubKey, personaKey, snow, d.g); // intended train departure
    var dep = D;
    if (reach > D - cfg.tolerance) dep = D + Math.ceil((reach + cfg.tolerance - D) / h.headway) * h.headway;
    var connected = dep === D;
    return {
      mode: mode, hub: hubKey, persona: personaKey, snow: snow,
      delay: delay, cancelled: cancelled, A: A, walk: walk, wm: wm, reach: reach,
      D: D, dep: dep, connected: connected,
      wait: dep - reach,
      total: h.busRide + dep + h.trainRide,
      headway: h.headway
    };
  }

  function pct(x) { return Math.round(x * 1000) / 10; }

  // Monte Carlo over n days for one cell. Paired draws: same seed for both plans.
  function monteCarlo(cfg, mode, hubKey, personaKey, snow, n, seed) {
    var r = mulberry32((seed || 1) * 7919 + snow * 101 + (hubKey === 'hurdman' ? 1 : 2) * 13);
    var ok = 0, wait = 0, total = 0, canc = 0, cancMiss = 0;
    for (var i = 0; i < n; i++) {
      var s = simulate(cfg, mode, hubKey, personaKey, snow, draw(r));
      if (s.connected) ok++;
      if (s.cancelled) canc++;
      if (s.cancelled && !s.connected) cancMiss++;
      wait += s.wait; total += s.total;
    }
    // outcomes are exclusive: connected, cancelMiss (bus cancelled and rider missed), missRan (bus ran, rider missed)
    return { success: ok / n, wait: wait / n, total: total / n, cancelled: canc / n, cancelMiss: cancMiss / n, missRan: 1 - ok / n - cancMiss / n, n: n };
  }

  // Everything the dashboard shows for one hub + weather level
  function summary(cfg, hubKey, snow, n, seed) {
    var out = { personas: {}, hub: hubKey, snow: snow };
    Object.keys(cfg.personas).forEach(function (pk) {
      var b = monteCarlo(cfg, 'base', hubKey, pk, snow, n, seed);
      var o = monteCarlo(cfg, 'opt', hubKey, pk, snow, n, seed);
      out.personas[pk] = { base: b, opt: o, upliftPts: pct(o.success - b.success) };
    });
    var ks = Object.keys(out.personas);
    out.avgBase = ks.reduce(function (s, k) { return s + out.personas[k].base.success; }, 0) / ks.length;
    out.avgOpt = ks.reduce(function (s, k) { return s + out.personas[k].opt.success; }, 0) / ks.length;
    out.upliftPts = pct(out.avgOpt - out.avgBase);
    out.noOneWorse = ks.every(function (k) { return out.personas[k].opt.success >= out.personas[k].base.success - 0.005; });
    return out;
  }

  // Winter gap = success on a clear day minus success on a bad (level 2) day, averaged over personas.
  function winterGap(cfg, hubKey, n, seed) {
    var clear = summary(cfg, hubKey, 0, n, seed), bad = summary(cfg, hubKey, 2, n, seed);
    var gb = (clear.avgBase - bad.avgBase) * 100, go = (clear.avgOpt - bad.avgOpt) * 100;
    return { base: gb, opt: go, cutPct: gb > 0 ? (1 - go / gb) * 100 : 0 };
  }

  // Deck numbers for the business-case strip (from the slides)
  var DECK = {
    invest: 4.1, opexPerYear: 1.8, pilotOpexPerYear: 1.4, expansion: 0.5,
    fiveYearSpend: 10.8, fiveYearCashSaved: 13.2, cashRoiPct: 21, breakEvenYear: 4,
    riderTimeValuePerYear: 9.2, cityCashPerYear: 4.4, timeValuePerHour: 20,
    buses: { available: 467, scheduled: 520 }
  };

  var api = {
    CONFIG: CONFIG, DECK: DECK, clone: clone, mulberry32: mulberry32, draw: draw,
    simulate: simulate, monteCarlo: monteCarlo, summary: summary, winterGap: winterGap,
    walkMean: walkMean, plannedGap: plannedGap, delayParams: delayParams, cancelProb: cancelProb, pct: pct
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.OttawaModel = api;
})(typeof window !== 'undefined' ? window : this);
