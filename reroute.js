/* Ottawa Mobility MVP - demand + season route optimizer (ABZ Consulting, Group C2)
 * Second job of the digital twin (the first is timing buses to trains, model.js):
 * re-shape a bus route to where demand is, for each season and time of day, and pick the most efficient variant.
 *
 * REAL: route alignments, stop locations and names, O-Train stations, places near the routes (OpenStreetMap, OSRM).
 * DUMMY: every demand volume, seasonal multiplier, speed, fleet and cost value below. In the pilot these come from
 * tap-on/tap-off (where riders actually start and end), GTFS Realtime (real run times), weather history and the
 * City's winter maintenance layers.
 *
 * Method: build candidate variants (stop consolidation levels x detours to demand generators), then run a rider-level
 * Monte Carlo for each: walk to the nearest served stop (shorter catchment and slower walking in winter), wait half a
 * headway, ride to the O-Train hub, and make or miss the train using the transfer success from model.js.
 * Score = rider minutes + penalty for riders the route no longer reaches + bus-hours converted to rider minutes.
 */
(function (root) {
  'use strict';
  var NET = root.OTTAWA_NET || (typeof require !== 'undefined' ? require('./data/ottawa-net.js') : null);
  var M = root.OttawaModel || (typeof require !== 'undefined' ? require('./model.js') : null);

  var SEASONS = [
    { id: 'winter', name: 'Winter', walk: 0.75, catchment: 400, speed: 0.85, dwell: 1.25, delaySd: 150 },
    { id: 'spring', name: 'Spring', walk: 0.95, catchment: 550, speed: 0.97, dwell: 1.05, delaySd: 90 },
    { id: 'summer', name: 'Summer', walk: 1.00, catchment: 600, speed: 1.00, dwell: 1.00, delaySd: 80 },
    { id: 'fall', name: 'Fall', walk: 0.97, catchment: 550, speed: 0.97, dwell: 1.05, delaySd: 90 }
  ];
  var PERIODS = [
    { id: 'am', name: 'AM peak (6-9)', hours: 3, headway: 600 },
    { id: 'mid', name: 'Midday (9-15)', hours: 6, headway: 900 },
    { id: 'pm', name: 'PM peak (15-18)', hours: 3, headway: 600 }
  ];
  // riders per hour at a typical demand node, by type and period, times a season factor (all dummy)
  var PROFILE = {
    home:     { am: 1.0, mid: 0.35, pm: 0.85, s: { winter: 1.00, spring: 0.95, summer: 0.80, fall: 1.00 }, base: 14 },
    hospital: { am: 0.8, mid: 1.00, pm: 0.80, s: { winter: 1.05, spring: 1.00, summer: 1.00, fall: 1.00 }, base: 110 },
    campus:   { am: 1.0, mid: 0.60, pm: 0.80, s: { winter: 1.00, spring: 0.45, summer: 0.20, fall: 1.05 }, base: 140 },
    mall:     { am: 0.2, mid: 1.00, pm: 0.80, s: { winter: 1.15, spring: 0.95, summer: 0.95, fall: 1.00 }, base: 45 },
    arena:    { am: 0.2, mid: 0.50, pm: 1.00, s: { winter: 1.80, spring: 0.80, summer: 0.55, fall: 1.00 }, base: 40 },
    station:  { am: 1.0, mid: 0.50, pm: 1.00, s: { winter: 1.00, spring: 1.00, summer: 0.90, fall: 1.00 }, base: 40 }
  };
  var P = {
    walkSpeed: 1.25,        // m/s, healthy adult, summer
    walkDetour: 1.3,        // street network vs straight line
    busSpeed: 6.4,          // m/s average moving speed incl. traffic (about 23 km/h)
    dwell: 22,              // s per served stop
    layover: 600,           // s per round trip
    serviceHours: 17,       // per day
    unservedPenalty: 90,    // rider minutes charged for each rider the route no longer reaches (they drive, or make a much longer trip)
    busHourMinutes: 450,    // one bus-hour (~$150) expressed in rider minutes at $20/hr
    consolidation: [0, 300, 450],
    riders: 2500            // simulated riders per variant
  };
  var HUB = { r98: 'hurdman', r99: 'limebank' };

  function dist(a, b) { return Math.hypot((a.lat - b.lat) * 111000, (a.lon - b.lon) * 78600); }

  // demand nodes for a route: every real stop (homes around it) + real generators nearby
  function demandNodes(rk, season, period) {
    var R = NET.routes[rk], rng = M.mulberry32(rk === 'r98' ? 98 : 99), nodes = [];
    R.stops.forEach(function (s, i) {
      if (i === R.stops.length - 1) return;                 // the hub itself
      var pr = PROFILE.home, w = 0.4 + 1.6 * rng();         // dummy spread between stops
      nodes.push({ kind: 'home', name: s.n, lat: s.lat, lon: s.lon, stop: i, perHour: pr.base * w * pr[period] * pr.s[season] });
    });
    NET.generators[rk].forEach(function (g) {
      var pr = PROFILE[g.t];
      nodes.push({ kind: g.t, name: g.n, lat: g.lat, lon: g.lon, stop: -1, perHour: pr.base * pr[period] * pr.s[season] });
    });
    return nodes;
  }

  function variants(rk) {
    var R = NET.routes[rk], dets = NET.detours.filter(function (d) { return d.route === rk; });
    var homeW = demandNodes(rk, 'fall', 'am').filter(function (n) { return n.kind === 'home'; }).map(function (n) { return n.perHour; }).sort(function (a, b) { return a - b; });
    var lowCut = homeW[Math.floor(homeW.length * 0.6)];
    var out = [];
    P.consolidation.forEach(function (gap) {
      var skipped = [];
      if (gap) {
        var last = R.stops[0], wts = demandNodes(rk, 'fall', 'am');
        for (var i = 1; i < R.stops.length - 1; i++) {
          var s = R.stops[i], w = wts[i] ? wts[i].perHour : 0;
          if (dist(s, last) < gap && w < lowCut) skipped.push(i); else last = s;
        }
      }
      [null].concat(dets).forEach(function (d) {
        var label = (gap ? 'Merge close, quiet stops (<' + gap + ' m)' : 'All current stops') + (d ? ' + detour via ' + d.gen.replace('The Ottawa Hospital - ', 'Ottawa Hospital ') : '');
        out.push({ id: gap + '|' + (d ? d.gen : '-'), gap: gap, skipped: skipped, detour: d, label: label, current: !gap && !d });
      });
    });
    return out;
  }

  function evaluate(rk, v, season, period, opts) {
    opts = opts || {};
    var R = NET.routes[rk], se = SEASONS.filter(function (s) { return s.id === season; })[0], pe = PERIODS.filter(function (p) { return p.id === period; })[0];
    var nodes = demandNodes(rk, season, period), rng = M.mulberry32((opts.seed || 1) * 131 + (rk === 'r98' ? 1 : 2));
    var served = R.stops.map(function (s, i) { return v.skipped.indexOf(i) < 0; });
    var nServed = served.filter(Boolean).length;
    var extra = v.detour ? v.detour.extra : 0, after = v.detour ? v.detour.after : -1;
    var len = R.len + extra;
    var oneWay = len / (P.busSpeed * se.speed) + P.dwell * se.dwell * nServed;
    var cycle = 2 * oneWay + P.layover, buses = Math.ceil(cycle / pe.headway);
    var busHours = buses * pe.hours;
    var pT = opts.pTransfer == null ? 0.8 : opts.pTransfer, trainHw = opts.trainHeadway || 300;
    var total = nodes.reduce(function (a, n) { return a + n.perHour; }, 0) * pe.hours;
    var per = total / P.riders, sumMin = 0, ok = 0, lost = 0, walkSum = 0;
    // cumulative weights for sampling riders from nodes
    var cw = [], acc = 0; nodes.forEach(function (n) { acc += n.perHour; cw.push(acc); });
    for (var r = 0; r < P.riders; r++) {
      var x = rng() * acc, k = 0; while (cw[k] < x) k++;
      var n = nodes[k], best = null, bi = -1;
      // the detour stop serves its generator directly
      if (v.detour && n.name === v.detour.gen) { best = 40; bi = after + 0.5; }
      else {
        for (var i = 0; i < R.stops.length - 1; i++) if (served[i]) { var dd = dist(n, R.stops[i]) * P.walkDetour; if (best === null || dd < best) { best = dd; bi = i; } }
      }
      var catchment = se.catchment * (n.kind === 'home' ? 1 : 1.5);
      if (best > catchment) { lost++; continue; }
      var wf = Math.exp(0.18 * (rng() + rng() + rng() - 1.5));                 // rider-to-rider walking speed spread
      var walk = best / (P.walkSpeed * se.walk * wf);
      var wait = rng() * pe.headway;                                         // random arrival at the stop
      var fromM = bi === after + 0.5 ? R.stops[after].m + 1 : R.stops[Math.floor(bi)].m;
      var ride = (R.len - fromM + (bi <= after ? extra : 0)) / (P.busSpeed * se.speed);
      var stopsLeft = 0; for (var j = Math.ceil(bi); j < R.stops.length; j++) if (served[j]) stopsLeft++;
      ride += stopsLeft * P.dwell * se.dwell + Math.max(-60, se.delaySd * (rng() + rng() + rng() - 1.5) * 1.4);
      var transfer = rng() < pT ? 0 : trainHw;
      var mins = (walk + wait + ride + transfer) / 60;
      sumMin += mins; ok++; walkSum += walk;
    }
    var servedRiders = ok * per, lostRiders = lost * per;
    var J = sumMin * per + lostRiders * P.unservedPenalty + busHours * P.busHourMinutes;
    return {
      id: v.id, label: v.label, current: v.current, skipped: v.skipped, detour: v.detour, gap: v.gap,
      riders: servedRiders, lost: lostRiders, avgMin: ok ? sumMin / ok : 0, avgWalkMin: ok ? walkSum / ok / 60 : 0,
      buses: buses, busHours: busHours, perBusHour: servedRiders / busHours, cycleMin: cycle / 60, J: J, stops: nServed
    };
  }

  // One persona's trip on a route variant (deterministic, average day). Origins are real places on each route.
  // Nadia lives by a quiet stop that merging can remove (the honest trade-off), Amir starts at a campus, Sarah commutes.
  var PERSONA_TRIP = {
    r98: { nadia: { stop: 14 }, amir: { gen: 'Carleton University' }, sarah: { stop: 5 } },
    r99: { nadia: { stop: 12 }, amir: { stop: 4 }, sarah: { stop: 1 } }
  };
  var PERSONA_WALK = { nadia: { speed: 0.55, reach: 450 }, amir: { speed: 1.35, reach: 900 }, sarah: { speed: 1.40, reach: 900 } };
  function personaTrip(rk, v, season, period, pk, opts) {
    opts = opts || {};
    var R = NET.routes[rk], se = SEASONS.filter(function (s) { return s.id === season; })[0], pe = PERIODS.filter(function (p) { return p.id === period; })[0];
    var o = PERSONA_TRIP[rk][pk], pw = PERSONA_WALK[pk];
    var origin = o.gen ? NET.generators[rk].filter(function (g) { return g.n === o.gen; })[0] : R.stops[o.stop];
    var originName = o.gen ? o.gen : 'home near ' + R.stops[o.stop].n;
    var extra = v.detour ? v.detour.extra : 0, after = v.detour ? v.detour.after : -1;
    var best = null, bi = -1;
    if (v.detour && o.gen && v.detour.gen === o.gen) { best = 40; bi = after + 0.5; }
    else for (var i = 0; i < R.stops.length - 1; i++) if (v.skipped.indexOf(i) < 0) {
      var dd = (o.stop === i ? 30 : dist(origin, R.stops[i]) * P.walkDetour);
      if (best === null || dd < best) { best = dd; bi = i; }
    }
    var reach = pw.reach * (se.id === 'winter' ? 0.8 : 1);
    var boardAt = bi === after + 0.5 ? 'new detour stop at ' + v.detour.gen : R.stops[bi].n;
    var walk = best / (pw.speed * se.walk);
    var wait = pe.headway / 2;
    var fromM = bi === after + 0.5 ? R.stops[after].m + 1 : R.stops[Math.floor(bi)].m;
    var ride = (R.len - fromM + (bi <= after ? extra : 0)) / (P.busSpeed * se.speed);
    var stopsLeft = 0; for (var j = Math.ceil(bi); j < R.stops.length; j++) if (v.skipped.indexOf(j) < 0) stopsLeft++;
    ride += stopsLeft * P.dwell * se.dwell;
    var pT = opts.pTransfer == null ? 0.8 : opts.pTransfer, transfer = (1 - pT) * (opts.trainHeadway || 300);
    return {
      persona: pk, origin: originName, boardAt: boardAt, walkM: best, reached: best <= reach,
      walkMin: walk / 60, waitMin: wait / 60, rideMin: ride / 60, transferMin: transfer / 60,
      totalMin: (walk + wait + ride + transfer) / 60, pTransfer: pT
    };
  }

  function optimize(rk, season, period, opts) {
    var res = variants(rk).map(function (v) { return evaluate(rk, v, season, period, opts); });
    var cur = res.filter(function (r) { return r.current; })[0];
    res.sort(function (a, b) { return a.J - b.J; });
    return { route: rk, hub: HUB[rk], season: season, period: period, variants: res, best: res[0], current: cur, evaluated: res.length * P.riders };
  }

  var api = { SEASONS: SEASONS, PERIODS: PERIODS, PROFILE: PROFILE, PARAMS: P, HUB: HUB, NET: NET, demandNodes: demandNodes, variants: variants, evaluate: evaluate, optimize: optimize, personaTrip: personaTrip, PERSONA_TRIP: PERSONA_TRIP };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.OttawaReroute = api;
})(typeof window !== 'undefined' ? window : this);
