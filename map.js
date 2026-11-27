/* Ottawa Mobility MVP - Reroute-style planner on a real map of Ottawa.
 * Layout follows GovTech Singapore's Reroute (scenario / service / direction bar, KPI strip, map with selectable stops,
 * summary on the side), customised for Ottawa with winter, demand and transfer layers.
 * REAL: basemap (OpenStreetMap / CARTO tiles), Route 98 and 99 alignments and stops, O-Train stations, demand generators.
 * DUMMY: rider volumes, sidewalk priorities, accessibility flags. Outcome rates come from model.js and reroute.js.
 */
(function () {
  'use strict';
  var M = window.OttawaModel, RR = window.OttawaReroute, NET = window.OTTAWA_NET;
  var ROUTE_OF = { hurdman: 'r98', limebank: 'r99' }, HUB_OF = { r98: 'hurdman', r99: 'limebank' };
  var LINE_OF = { hurdman: 'l1', limebank: 'l2' };
  var MIX = { nadia: 0.10, amir: 0.40, sarah: 0.50 };     // share of riders by type (dummy)
  var PR_COL = { A: '#2f7d5b', B: '#d69e2e', C: '#c05621' };

  function $(id) { return document.getElementById(id); }
  function pc(x) { return Math.round(x * 100) + '%'; }
  function mmss(s) { s = Math.round(Math.abs(s)); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); }
  function fmt(n) { return Math.round(n).toLocaleString('en-CA'); }
  function ll(p) { return [p.lat, p.lon]; }
  function lineLen(pts) { var L = 0; for (var i = 1; i < pts.length; i++) L += dm(pts[i - 1], pts[i]); return L; }
  function dm(a, b) { return Math.hypot((a[0] - b[0]) * 111000, (a[1] - b[1]) * 78600); }
  function along(pts, f) {
    var d = Math.max(0, Math.min(1, f)) * lineLen(pts);
    for (var i = 1; i < pts.length; i++) {
      var s = dm(pts[i - 1], pts[i]);
      if (d <= s || i === pts.length - 1) { var g = s ? d / s : 0; return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * g, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * g]; }
      d -= s;
    }
    return pts[0];
  }

  // ---------- stops (real) with dummy rider volumes ----------
  var STOPS = [];
  (function () {
    Object.keys(NET.routes).forEach(function (rk) {
      var R = NET.routes[rk], nodes = RR.demandNodes(rk, 'fall', 'am'), rng = M.mulberry32(rk === 'r98' ? 7 : 8);
      var w = R.stops.map(function (s, i) { return nodes[i] && nodes[i].kind === 'home' ? nodes[i].perHour : 0; });
      var tot = w.reduce(function (a, b) { return a + b; }, 0), daily = rk === 'r98' ? 3800 : 2600;
      R.stops.forEach(function (s, i) {
        var bay = i === R.stops.length - 1, riders = bay ? daily : Math.round(daily * w[i] / tot);
        STOPS.push({ id: rk + ':' + i, rk: rk, idx: i, hub: HUB_OF[rk], kind: bay ? 'bay' : 'feeder', name: s.n, ref: s.ref || '-', lat: s.lat, lon: s.lon, riders: riders, alight: Math.round(riders * 0.85), acc: bay || rng() > 0.2 });
      });
    });
    ['l1', 'l2'].forEach(function (lk) {
      NET.rail[lk].forEach(function (s, i) {
        if (/Hurdman|Greenboro/.test(s.n)) return;
        STOPS.push({ id: lk + ':' + i, kind: 'cand', name: s.n + ' station', ref: lk === 'l1' ? 'Line 1' : 'Line 2', lat: s.lat, lon: s.lon, line: lk === 'l1' ? 'Line 1' : 'Line 2' });
      });
    });
  })();
  function stopById(id) { for (var i = 0; i < STOPS.length; i++) if (STOPS[i].id === id) return STOPS[i]; return null; }
  function hubStopId(hub) { var rk = ROUTE_OF[hub]; return rk + ':' + (NET.routes[rk].stops.length - 1); }
  function station(hub) { var lk = LINE_OF[hub], re = hub === 'hurdman' ? /Hurdman/ : /Greenboro/; return NET.rail[lk].filter(function (s) { return re.test(s.n); })[0]; }

  // ---------- state ----------
  var snap = null, sums = {}, plan = 'rr', sel = 'r98:39', pickMode = 'stop', season = 'winter', period = 'am', opt = {}, shownVariant = null;
  var LAYERS = [
    { g: 'Network' },
    { k: 'routes', label: 'Bus routes 98 and 99 (today)', sw: '#7a1c1c', on: true },
    { k: 'reroute', label: 'Optimized route for the season', sw: '#2f7d5b', on: true },
    { k: 'otrain', label: 'O-Train Line 1 and Line 2', sw: '#c8102e', on: true },
    { k: 'stops', label: 'Bus stops (real stop codes)', sw: '#222', on: true },
    { k: 'walk', label: 'Transfer walking paths', sw: '#6b7280', on: true },
    { g: 'Demand and conditions' },
    { k: 'demand', label: 'Rider demand (tap-on / tap-off)', sw: '#7c3aed', on: true, dummy: true },
    { k: 'weather', label: 'Weather and snowfall', sw: '#9db8d9', on: true },
    { k: 'snowclr', label: 'Sidewalk clearing priority', sw: '#2f7d5b', on: false, dummy: true },
    { k: 'live', label: 'Live vehicles and transfers', sw: '#334155', on: true },
    { g: 'Analysis' },
    { k: 'risk', label: 'Transfer risk (missed connections)', sw: '#b42318', on: true },
    { k: 'cand', label: 'Next stations to simulate (phase 2)', sw: '#8a8f98', on: false },
    { k: 'access', label: 'Stop accessibility', sw: '#1d4ed8', on: false, dummy: true }
  ];
  var layerOn = {}; LAYERS.forEach(function (l) { if (l.k) layerOn[l.k] = l.on; });
  var map, G = {}, tally = { ok: 0, miss: 0, cancel: 0 };

  // ---------- outcomes from the transfer model ----------
  function sync() { return plan === 'base' ? 'base' : 'opt'; }
  function outcomes(sumObj, which) {
    var o = { ok: 0, miss: 0, cancel: 0, wait: 0 };
    Object.keys(MIX).forEach(function (k) {
      var p = sumObj.personas[k][which];
      o.ok += MIX[k] * p.success; o.cancel += MIX[k] * p.cancelMiss; o.miss += MIX[k] * p.missRan; o.wait += MIX[k] * p.wait;
    });
    return o;
  }
  function sumFor(h) {
    if (snap.hub === h) return snap.sum;
    var key = h + snap.snow + JSON.stringify(snap.cfg.opt) + snap.cfg.personas.nadia.speed;
    if (!sums[h] || sums[h].key !== key) sums[h] = { key: key, v: M.summary(snap.cfg, h, snap.snow, 700, 1) };
    return sums[h].v;
  }
  function optFor(rk) {
    var h = HUB_OF[rk], pT = outcomes(sumFor(h), sync()).ok;
    var key = rk + season + period + pT.toFixed(3);
    if (!opt[rk] || opt[rk].key !== key) opt[rk] = { key: key, v: RR.optimize(rk, season, period, { pTransfer: pT, trainHeadway: snap.cfg.hubs[h].headway }) };
    return opt[rk].v;
  }
  function variantFor(rk) {
    var o = optFor(rk);
    if (plan !== 'rr') return o.current;
    if (shownVariant && shownVariant.rk === rk) { var v = o.variants.filter(function (x) { return x.id === shownVariant.id; })[0]; if (v) return v; }
    return o.best;
  }

  // ---------- map ----------
  function build() {
    map = L.map('rrMap', { zoomControl: false, attributionControl: true, preferCanvas: false, scrollWheelZoom: true }).setView([45.355, -75.665], 12);
    L.control.zoom({ position: 'topright' }).addTo(map);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, className: 'rr-tiles',
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors. Routes: OSM, OSRM.'
    }).addTo(map);
    [['pDemand', 410], ['pRoutes', 420], ['pRail', 430], ['pRisk', 440], ['pStops', 450], ['pLive', 460], ['pSel', 470]].forEach(function (p) { map.createPane(p[0]).style.zIndex = p[1]; });
    ['routes', 'reroute', 'otrain', 'stops', 'walk', 'demand', 'snowclr', 'live', 'risk', 'cand', 'access', 'sel'].forEach(function (k) { G[k] = L.layerGroup().addTo(map); });

    // today's routes
    Object.keys(NET.routes).forEach(function (rk) {
      var R = NET.routes[rk];
      L.polyline(R.geom, { pane: 'pRoutes', color: '#fff', weight: 8, opacity: 0.9 }).addTo(G.routes);
      L.polyline(R.geom, { pane: 'pRoutes', color: '#7a1c1c', weight: 4.5, opacity: 0.9 }).addTo(G.routes);
      L.marker(R.geom[0], { pane: 'pStops', icon: L.divIcon({ className: '', html: '<span class="rr-rbadge">' + rk.slice(1) + '</span>', iconSize: [30, 18], iconAnchor: [15, 26] }) }).addTo(G.routes);
    });
    // O-Train
    [['l1', '#c8102e', 'Line 1'], ['l2', '#2f9e44', 'Line 2']].forEach(function (x) {
      var pts = NET.rail[x[0]].map(ll);
      L.polyline(pts, { pane: 'pRail', color: '#fff', weight: 10, opacity: 0.95 }).addTo(G.otrain);
      L.polyline(pts, { pane: 'pRail', color: x[1], weight: 5.5 }).addTo(G.otrain);
      NET.rail[x[0]].forEach(function (s, i) {
        var m = L.circleMarker(ll(s), { pane: 'pRail', radius: 4, color: '#333', weight: 1.5, fillColor: '#fff', fillOpacity: 1 }).addTo(G.otrain);
        var key = /Hurdman|Greenboro|Blair|Tunney|Bayview|Limebank|Rideau|South Keys/.test(s.n);
        m.bindTooltip(s.n + ' (' + x[2] + ')', { permanent: key, direction: 'right', className: 'rr-tt', offset: [6, 0] });
      });
    });
    // transfer walking paths: last bus stop -> O-Train platform
    ['hurdman', 'limebank'].forEach(function (h) {
      var b = NET.routes[ROUTE_OF[h]].stops.slice(-1)[0], st = station(h);
      L.polyline([ll(b), ll(st)], { pane: 'pStops', color: '#333', weight: 3, dashArray: '5 5' }).addTo(G.walk)
        .bindTooltip(snap ? snap.cfg.hubs[h].dist + ' m walk' : 'transfer walk', { permanent: false });
    });
    map.on('click', function () { /* keep selection */ });
    $('tabStop').onclick = function () { pickMode = 'stop'; $('tabStop').classList.add('on'); $('tabHub').classList.remove('on'); };
    $('tabHub').onclick = function () { pickMode = 'hub'; $('tabHub').classList.add('on'); $('tabStop').classList.remove('on'); var s = stopById(sel); if (s && s.kind === 'feeder') pick(hubStopId(s.hub)); };
    $('zFit').onclick = focusSel;
  }

  function drawDynamic() {
    var snow = snap.snow;
    // stops + accessibility
    G.stops.clearLayers(); G.access.clearLayers(); G.cand.clearLayers(); G.sel.clearLayers();
    var shown = {};
    Object.keys(NET.routes).forEach(function (rk) { var v = variantFor(rk); shown[rk] = v; });
    STOPS.forEach(function (s) {
      if (s.kind === 'cand') {
        L.circle(ll(s), { pane: 'pRisk', radius: 350, color: '#8a8f98', weight: 1.5, dashArray: '4 4', fill: false }).addTo(G.cand)
          .bindTooltip(s.name + ': not simulated yet (phase 2)').on('click', function () { pick(s.id); });
        return;
      }
      var skipped = shown[s.rk].skipped.indexOf(s.idx) >= 0;
      var m = L.circleMarker(ll(s), { pane: 'pStops', radius: s.kind === 'bay' ? 7 : 4.5, color: skipped ? '#9aa0a8' : '#7a1c1c', weight: s.kind === 'bay' ? 3 : 2, fillColor: '#fff', fillOpacity: 1, dashArray: skipped ? '2 2' : null });
      m.bindTooltip((skipped ? 'MERGED in this plan: ' : '') + s.name + ' (stop ' + s.ref + ')', { direction: 'top' });
      m.on('click', function (e) { L.DomEvent.stopPropagation(e); pick(s.id); });
      m.addTo(G.stops);
      L.circleMarker(ll(s), { pane: 'pDemand', radius: 9, color: s.acc ? '#1d4ed8' : '#d97706', weight: 2, fill: false, dashArray: s.acc ? null : '3 3' }).addTo(G.access);
    });
    var cur = stopById(sel);
    if (cur) {
      L.circleMarker(ll(cur), { pane: 'pSel', radius: 12, color: '#111', weight: 2.5, fill: false }).addTo(G.sel);
      L.marker(ll(cur), { pane: 'pSel', interactive: false, icon: L.divIcon({ className: '', html: '<span class="rr-tag">' + (cur.kind === 'cand' ? cur.name.replace(' station', '') : cur.ref) + '</span>', iconSize: [80, 20], iconAnchor: [40, 34] }) }).addTo(G.sel);
    }
    // optimized route: detour path and merged stops
    G.reroute.clearLayers();
    Object.keys(NET.routes).forEach(function (rk) {
      var v = optFor(rk).best, show = plan === 'rr' ? shown[rk] : v;
      if (show.detour) {
        L.polyline(show.detour.geom, { pane: 'pRoutes', color: '#fff', weight: 9 }).addTo(G.reroute);
        L.polyline(show.detour.geom, { pane: 'pRoutes', color: '#2f7d5b', weight: 5, dashArray: plan === 'rr' ? null : '8 6' }).addTo(G.reroute)
          .bindTooltip((plan === 'rr' ? 'Detour in this plan: via ' : 'Suggested detour: via ') + show.detour.gen + ' (+' + (show.detour.extra / 1000).toFixed(1) + ' km)');
        var g = NET.generators[rk].filter(function (x) { return x.n === show.detour.gen; })[0];
        if (g) L.marker([g.lat, g.lon], { pane: 'pStops', icon: L.divIcon({ className: '', html: '<span class="rr-gen">+ ' + g.n.replace('The Ottawa Hospital - ', 'Ottawa Hospital ') + '</span>', iconSize: [10, 10], iconAnchor: [-6, 10] }) }).addTo(G.reroute);
      }
    });
    // demand bubbles (season + time of day)
    G.demand.clearLayers();
    Object.keys(NET.routes).forEach(function (rk) {
      RR.demandNodes(rk, season, period).forEach(function (n) {
        var r = Math.sqrt(n.perHour) * (n.kind === 'home' ? 2.2 : 2.6);
        L.circleMarker([n.lat, n.lon], { pane: 'pDemand', radius: r, color: '#7c3aed', weight: n.kind === 'home' ? 0 : 1.5, fillColor: '#7c3aed', fillOpacity: n.kind === 'home' ? 0.16 : 0.28 })
          .bindTooltip(n.name + ': about ' + Math.round(n.perHour) + ' riders per hour (' + n.kind + ', dummy volume)').addTo(G.demand);
      });
    });
    // sidewalk clearing priority along routes (dummy): first third C, middle B, last stretch A; walk paths per hub
    G.snowclr.clearLayers();
    Object.keys(NET.routes).forEach(function (rk) {
      var g = NET.routes[rk].geom, n = g.length, parts = [[0, 0.4, 'C'], [0.4, 0.85, 'B'], [0.85, 1, 'A']];
      parts.forEach(function (p) {
        var seg = g.slice(Math.floor(p[0] * (n - 1)), Math.ceil(p[1] * (n - 1)) + 1);
        L.polyline(seg, { pane: 'pDemand', color: PR_COL[p[2]], weight: 11, opacity: 0.55 }).addTo(G.snowclr).bindTooltip('Sidewalk priority ' + p[2] + ' (dummy)');
        var buried = (p[2] === 'C' && snow >= 1) || (p[2] === 'B' && snow >= 2) || (p[2] === 'A' && snow >= 3);
        if (buried) L.polyline(seg, { pane: 'pDemand', color: '#fff', weight: 4, dashArray: '2 7' }).addTo(G.snowclr);
      });
    });
    // transfer risk
    G.risk.clearLayers();
    ['hurdman', 'limebank'].forEach(function (h) {
      var o = outcomes(sumFor(h), sync()), miss = 1 - o.ok, st = station(h);
      var col = miss < 0.25 ? '#2f7d5b' : miss < 0.5 ? '#d69e2e' : '#b42318';
      L.circle(ll(st), { pane: 'pRisk', radius: 250 + 1400 * miss, color: col, weight: 2, fillColor: col, fillOpacity: 0.18 }).addTo(G.risk)
        .bindTooltip(snap.cfg.hubs[h].name + ': ' + pc(miss) + ' of transfers miss the planned train', { permanent: true, direction: 'bottom', className: 'rr-tt rr-tt-risk', offset: [0, 18] });
    });
    applyLayers();
  }
  function applyLayers() {
    Object.keys(G).forEach(function (k) {
      if (k === 'sel') return;
      var on = layerOn[k] !== false;
      if (on && !map.hasLayer(G[k])) map.addLayer(G[k]);
      if (!on && map.hasLayer(G[k])) map.removeLayer(G[k]);
    });
    $('rrSnow').style.display = layerOn.weather ? '' : 'none';
  }
  function focusSel() { var s = stopById(sel); if (s) map.flyTo(ll(s), 15, { duration: 0.6 }); }
  function fitService() {
    var R = NET.routes[ROUTE_OF[snap.hub]];
    map.flyToBounds(L.latLngBounds(R.geom).extend(ll(station(snap.hub))).pad(0.12), { duration: 0.6 });
  }
  function pick(id) {
    var s = stopById(id); if (!s) return;
    if (pickMode === 'hub' && s.kind === 'feeder') s = stopById(hubStopId(s.hub));
    sel = s.id;
    if (s.hub && s.hub !== snap.hub) { window.OttawaApp.setScenario(s.hub, snap.persona, snap.snow); return; }
    drawDynamic(); renderSummary();
  }

  // ---------- layers panel ----------
  function buildLayers() {
    var box = $('rrLayers'); box.innerHTML = '';
    LAYERS.forEach(function (l) {
      if (l.g) { var g = document.createElement('div'); g.className = 'rr-lg'; g.textContent = l.g; box.appendChild(g); return; }
      var row = document.createElement('label'); row.className = 'rr-ly';
      var cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = l.on; cb.id = 'ly_' + l.k;
      cb.onchange = function () { layerOn[l.k] = cb.checked; applyLayers(); };
      var sw = document.createElement('span'); sw.className = 'sw'; sw.style.background = l.sw;
      var t = document.createElement('span'); t.textContent = l.label;
      row.appendChild(cb); row.appendChild(sw); row.appendChild(t);
      if (l.dummy) { var d = document.createElement('small'); d.textContent = 'dummy data'; row.appendChild(d); }
      box.appendChild(row);
    });
  }
  function setLayer(k, on) { layerOn[k] = on; var cb = $('ly_' + k); if (cb) cb.checked = on; applyLayers(); }

  // ---------- KPI strip ----------
  function renderKpis() {
    var h = snap.hub, rk = ROUTE_OF[h], so = sumFor(h), o = outcomes(so, sync()), ob = outcomes(so, 'base');
    var op = optFor(rk), v = variantFor(rk), cur = op.current;
    var tot = v.riders, aff = tot * (1 - o.ok), affB = cur.riders * (1 - ob.ok);
    var nadia = so.personas.nadia[sync()];
    function chip(col, ic, n, lab) { return '<div class="rr-chip"><span class="ic" style="color:' + col + ';border-color:' + col + '">' + ic + '</span><span class="t">' + n + '<small>' + lab + '</small></span></div>'; }
    var per = RR.PERIODS.filter(function (p) { return p.id === period; })[0].name.replace(/ \(.*/, '');
    $('rrKpis').innerHTML =
      '<div class="rr-big"><span class="n">' + fmt(tot) + '</span><span class="l">riders reached<br>' + per + ', ' + season + ' <span class="rr-dummy">DUMMY</span>' + (plan === 'rr' && Math.round(tot - cur.riders) ? '<br><b style="color:#2f7d5b">' + (tot >= cur.riders ? '+' : '') + fmt(tot - cur.riders) + ' vs today\'s route</b>' : '') + '</span></div>' +
      '<div class="rr-big"><span class="n sm">' + fmt(aff) + '</span><span class="l">(' + (100 * (1 - o.ok)).toFixed(1) + '%)<br>miss their train' + (plan !== 'base' ? '<br><b style="color:#2f7d5b">' + fmt(affB - aff) + ' fewer than today</b>' : '') + '</span></div>' +
      chip('#2f7d5b', '&#10003;', fmt(tot * o.ok) + ' (' + (o.ok * 100).toFixed(1) + '%)', 'made the train') +
      chip('#b7791f', '&#9201;', fmt(tot * o.miss) + ' (' + (o.miss * 100).toFixed(1) + '%)', 'missed it, bus ran') +
      chip('#b42318', '&#10005;', fmt(tot * o.cancel) + ' (' + (o.cancel * 100).toFixed(1) + '%)', 'bus cancelled') +
      chip('#1d4ed8', '&#9855;', pc(nadia.success), 'walker rider connects') +
      chip('#475569', '&#128652;', v.buses + (plan === 'rr' && v.buses !== cur.buses ? ' (was ' + cur.buses + ')' : ''), 'buses needed') +
      chip('#7c3aed', '&#9889;', v.perBusHour.toFixed(1) + (plan === 'rr' ? ' (was ' + cur.perBusHour.toFixed(1) + ')' : ''), 'riders per bus-hour') +
      '<button type="button" class="btn ghost rr-csv" id="rrCsv">Download CSV</button>';
    $('rrCsv').onclick = exportCsv;
  }
  function exportCsv() {
    var h = snap.hub, rk = ROUTE_OF[h], rows = [['section', 'service', 'season_or_weather', 'period_or_rider', 'plan', 'value_1', 'value_2', 'value_3', 'value_4', 'note']];
    snap.cfg.weather.forEach(function (w) {
      var s = M.summary(snap.cfg, h, w.id, 1000, 1);
      Object.keys(s.personas).forEach(function (k) {
        ['base', 'opt'].forEach(function (m) {
          var p = s.personas[k][m];
          rows.push(['transfer', snap.cfg.hubs[h].bus, w.name, snap.cfg.personas[k].name, m === 'base' ? 'today' : 'twin sync', 'success ' + (p.success * 100).toFixed(1) + '%', 'missed ' + (p.missRan * 100).toFixed(1) + '%', 'cancelled ' + (p.cancelMiss * 100).toFixed(1) + '%', 'wait ' + Math.round(p.wait) + ' s', 'dummy model values']);
        });
      });
    });
    RR.SEASONS.forEach(function (se) {
      RR.PERIODS.forEach(function (pe) {
        var o = RR.optimize(rk, se.id, pe.id, { pTransfer: outcomes(sumFor(h), 'opt').ok });
        [o.current, o.best].forEach(function (v, i) {
          rows.push(['route', snap.cfg.hubs[h].bus, se.name, pe.name, i ? 'best: ' + v.label.replace(/,/g, ';') : 'today', 'riders ' + Math.round(v.riders), 'avg ' + v.avgMin.toFixed(1) + ' min', 'buses ' + v.buses, 'riders/bus-hour ' + v.perBusHour.toFixed(1), 'dummy demand']);
        });
      });
    });
    var csv = rows.map(function (r) { return r.join(','); }).join('\n');
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'ottawa-transfer-twin-' + rk + '.csv';
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  // ---------- summary panel ----------
  function renderSummary() {
    var s = stopById(sel), box = $('rrSum'), cfg = snap.cfg;
    if (!s) { box.innerHTML = ''; return; }
    if (s.kind === 'cand') {
      box.innerHTML = '<h3 class="rr-sumh"><div class="a">Summary</div><div class="b">' + s.name + ' (' + s.line + ')</div></h3><div class="rr-sumb">' +
        '<p><b>Phase 2 candidate.</b> This station is not simulated in the MVP. The pilot proves the method on Routes 98 and 99 first, then expands only if the month-18 gate passes.</p>' +
        '<p class="rr-hint">What the twin would need here: GTFS and GTFS Realtime for the connecting routes, tap-on and tap-off counts, and the City\'s sidewalk and snow-clearing layers around the station.</p>' +
        '<button type="button" class="btn ghost" id="rrBack">Back to the pilot hub</button></div>';
      $('rrBack').onclick = function () { pick(hubStopId(snap.hub)); };
      return;
    }
    var h = s.hub, hc = cfg.hubs[h], so = sumFor(h), o = outcomes(so, sync()), v = variantFor(s.rk);
    var merged = v.skipped.indexOf(s.idx) >= 0, riders = s.riders, aff = riders * (1 - o.ok), uaf = riders * o.ok, bay = s.kind === 'bay';
    var gapOpt = M.plannedGap(cfg, 'opt', h, 'nadia', snap.snow, 0.5), walkN = M.walkMean(cfg, h, 'nadia', snap.snow);
    var persons = Object.keys(so.personas).map(function (k) {
      var p = so.personas[k], c = cfg.personas[k];
      return '<tr><td><b style="color:' + c.color + '">' + c.name + '</b> <span style="color:var(--mute)">' + pc(MIX[k]) + '</span></td><td>' + pc(p.base.success) + '</td><td style="color:' + (p.opt.success >= p.base.success ? '#2f7d5b' : '#b42318') + '"><b>' + pc(p.opt.success) + '</b></td><td>' + mmss(p[sync()].wait) + '</td></tr>';
    }).join('');
    function row(col, ic, label, x, pills) { return '<div class="rr-row"><span class="ic" style="color:' + col + ';border-color:' + col + '">' + ic + '</span><span class="c">' + fmt(riders * x) + ' (' + (x * 100).toFixed(1) + '%)<br><span style="font-weight:400;color:var(--mute);font-size:10px">' + label + '</span></span>' + pills + '</div>'; }
    var busP = '<span class="rr-pill on">' + hc.bus.replace('Route ', 'R') + '</span>', train = '<span class="rr-pill on">' + hc.train + '</span>', walk = '<span class="rr-pill walk">walk ' + hc.dist + ' m</span>';
    var planName = plan === 'base' ? "today's timetable" : plan === 'opt' ? 'twin: sync only' : 'twin: sync + reroute';
    box.innerHTML =
      '<h3 class="rr-sumh"><div class="a">Summary</div><div class="b">of selected ' + (bay ? 'transfer hub' : 'bus stop') + ' &middot; ' + planName + '</div></h3>' +
      '<div class="rr-sumb">' +
      '<div class="rr-alt"><span class="l">Stop</span><b>' + s.ref + '</b>&nbsp;' + s.name + '</div>' +
      (merged ? '<div class="rr-alt" style="color:#8a1c12"><span class="l">This plan</span>Merged in ' + season + ': riders walk to the next stop, buses save time.</div>' : '') +
      '<div class="rr-alt"><span class="l">Available<br>alternatives</span>' + busP + train + '<span class="rr-pill">backup bus</span><span class="rr-pill">next ' + hc.bus.replace('Route ', 'R') + ' (+' + Math.round(cfg.nextBusGap / 60) + ' min)</span></div>' +
      '<div class="rr-num"><span class="n">' + fmt(riders) + '</span><span class="m">&#9786; riders per day<br>Board: ' + (bay ? fmt(s.alight) : fmt(riders)) + ' &nbsp; Alight: ' + (bay ? fmt(riders) : fmt(s.alight)) + ' <span class="rr-dummy">DUMMY</span></span></div>' +
      '<div class="rr-tab2"><div class="on"><b>' + fmt(aff) + '</b>miss their train</div><div><b>' + fmt(uaf) + '</b>made the train</div></div>' +
      '<div class="rr-out">' +
      row('#2f7d5b', '&#10003;', 'made the planned train', o.ok, busP + walk + train) +
      row('#b7791f', '&#9201;', 'missed it, bus ran', o.miss, busP + walk + '<span class="rr-pill amb">next ' + hc.train.replace('Line ', 'L') + ' +' + mmss(hc.headway) + '</span>') +
      row('#b42318', '&#10005;', 'bus cancelled', o.cancel, '<span class="rr-pill bad">' + hc.bus.replace('Route ', 'R') + ' +' + Math.round(cfg.nextBusGap / 60) + ' min</span>' + walk + train) +
      '</div>' +
      '<table class="rr-ptab"><tr><th style="text-align:left">Rider type</th><th>Today</th><th>Twin</th><th>Wait</th></tr>' + persons + '</table>' +
      '<div class="rr-hint"><b>Planned bus-to-train gap.</b> Today: random 4 to 8 minutes while the app promises 6. Twin: ' + mmss(gapOpt) + ' for Nadia (walk ' + mmss(walkN) + ' plus spare time), never less than 6 minutes for anyone.' + (bay ? '' : ' Riders from this stop share the ' + hc.name + ' transfer result.') + '</div>' +
      '</div>';
  }

  // ---------- route optimizer table ----------
  function renderOptimizer() {
    var rk = ROUTE_OF[snap.hub], o = optFor(rk), box = $('rrOpt'); if (!box) return;
    var se = RR.SEASONS.filter(function (x) { return x.id === season; })[0], pe = RR.PERIODS.filter(function (x) { return x.id === period; })[0];
    var cur = o.current, rows = o.variants.slice(0, 7);
    if (rows.indexOf(cur) < 0) rows.push(cur);
    var showId = variantFor(rk).id;
    var h = '<table class="rr-opt"><tr><th>#</th><th style="text-align:left">Route variant (' + snap.cfg.hubs[snap.hub].bus + ', ' + se.name + ', ' + pe.name + ')</th><th>Riders reached</th><th>Avg trip</th><th>Buses</th><th>Riders per bus-hour</th><th>Score</th><th></th></tr>';
    rows.forEach(function (v) {
      var rank = o.variants.indexOf(v) + 1;
      h += '<tr class="' + (v === o.best ? 'best ' : '') + (v.id === showId && plan === 'rr' ? 'shown' : '') + '"><td>' + rank + '</td><td style="text-align:left">' + v.label + (v.current ? ' <span class="rr-pill">today</span>' : '') + (v === o.best ? ' <span class="rr-pill on">best</span>' : '') + '</td><td>' + fmt(v.riders) + '</td><td>' + v.avgMin.toFixed(1) + ' min</td><td>' + v.buses + '</td><td>' + v.perBusHour.toFixed(1) + '</td><td>' + Math.round(v.J / 1000) + 'k</td><td><button type="button" class="btn ghost" data-v="' + v.id + '">Show on map</button></td></tr>';
    });
    h += '</table>';
    box.innerHTML = h;
    var b = o.best, d = b.riders - cur.riders;
    $('rrOptNote').innerHTML = 'Simulated ' + fmt(o.evaluated) + ' rider trips across ' + o.variants.length + ' route variants in about a second. Best for ' + se.name.toLowerCase() + ', ' + pe.name.replace(/ \(.*/, '') + ': <b>' + b.label + '</b>. It reaches ' + (Math.round(d) === 0 ? 'the same riders' : d > 0 ? fmt(d) + ' more riders' : fmt(-d) + ' fewer riders') + ' with ' + b.buses + ' buses instead of ' + cur.buses + ' (' + b.perBusHour.toFixed(1) + ' vs ' + cur.perBusHour.toFixed(1) + ' riders per bus-hour). Score = rider minutes + 90 min for every rider the route no longer reaches + bus-hours converted at $20/hr; lower is better.';
    Array.prototype.forEach.call(box.querySelectorAll('[data-v]'), function (btn) {
      btn.onclick = function () { shownVariant = { rk: rk, id: btn.getAttribute('data-v') }; setPlan('rr', true); fitService(); $('planner').scrollIntoView({ behavior: 'smooth' }); };
    });
  }

  // ---------- live vehicles, transfer events, snow ----------
  var vehicles = [], trains = [], rngLive = M.mulberry32(77), snowCv, snowCtx, pulses = [];
  var RUN = 14, DWELL = 2.4;
  function routePts(rk) {
    var R = NET.routes[rk], v = variantFor(rk);
    if (!v.detour) return R.geom;
    // splice the detour path in after its stop
    var stop = R.stops[v.detour.after], next = R.stops[v.detour.after + 1], g = R.geom, i0 = 0, i1 = g.length - 1, b0 = 1e9, b1 = 1e9;
    g.forEach(function (p, i) { var a = dm(p, [stop.lat, stop.lon]), b = dm(p, [next.lat, next.lon]); if (a < b0) { b0 = a; i0 = i; } if (b < b1) { b1 = b; i1 = i; } });
    return i1 > i0 ? g.slice(0, i0 + 1).concat(v.detour.geom, g.slice(i1)) : g;
  }
  function initVehicles() {
    G.live.clearLayers(); vehicles = []; trains = [];
    Object.keys(NET.routes).forEach(function (rk, hi) {
      [0, 0.34, 0.67].forEach(function (off) {
        var mk = L.marker(NET.routes[rk].geom[0], { pane: 'pLive', interactive: false, icon: L.divIcon({ className: '', html: '<span class="rr-bus"></span>', iconSize: [14, 14], iconAnchor: [7, 7] }) }).addTo(G.live);
        vehicles.push({ rk: rk, h: HUB_OF[rk], mk: mk, off: (off + hi * 0.11) * (RUN + DWELL) * 1000, cyc: -1, out: 'ok', fired: false });
      });
    });
    [['l1', 30, 0], ['l1', 30, 1], ['l2', 24, 0.3], ['l2', 24, 1.3]].forEach(function (t) {
      var mk = L.marker(ll(NET.rail[t[0]][0]), { pane: 'pLive', interactive: false, icon: L.divIcon({ className: '', html: '<span class="rr-train"></span>', iconSize: [16, 8], iconAnchor: [8, 4] }) }).addTo(G.live);
      trains.push({ pts: NET.rail[t[0]].map(ll), T: t[1], off: t[2], mk: mk });
    });
  }
  function sampleOutcome(h) { var o = outcomes(sumFor(h), sync()), r = rngLive(); return r < o.ok ? 'ok' : r < o.ok + o.cancel ? 'cancel' : 'miss'; }
  function fire(v) {
    var st = station(v.h), col = v.out === 'ok' ? '#2f7d5b' : v.out === 'miss' ? '#d69e2e' : '#b42318';
    tally[v.out]++;
    var c = L.circleMarker(ll(st), { pane: 'pLive', radius: 8, color: col, weight: 4, fill: false, interactive: false }).addTo(G.live);
    var t = L.marker(ll(st), { pane: 'pLive', interactive: false, icon: L.divIcon({ className: '', html: '<span class="rr-ev" style="color:' + col + '">' + (v.out === 'ok' ? 'connected' : v.out === 'miss' ? 'missed train' : 'bus cancelled') + '</span>', iconSize: [100, 14], iconAnchor: [-12, 7] }) }).addTo(G.live);
    pulses.push({ c: c, t: t, t0: performance.now() });
    renderTally();
  }
  function renderTally() {
    var n = tally.ok + tally.miss + tally.cancel;
    $('rrTally').innerHTML = n ? '<b>' + Math.round(100 * tally.ok / n) + '%</b> connected in this live run &middot; ' + n + ' transfers<br><span style="color:#6b7280">' + tally.miss + ' missed, ' + tally.cancel + ' bus cancelled. Sampled from the same model.</span>' : 'Live run starting...';
  }
  function resetTally() { tally = { ok: 0, miss: 0, cancel: 0 }; renderTally(); }
  var paths = {};
  function frame(now) {
    if (layerOn.live && snap) {
      vehicles.forEach(function (v) {
        var cl = (RUN + DWELL) * 1000, c = Math.floor((now + v.off) / cl), u = ((now + v.off) % cl) / 1000;
        if (c !== v.cyc) { v.cyc = c; v.out = sampleOutcome(v.h); v.fired = false; }
        var pts = paths[v.rk] || NET.routes[v.rk].geom, p = along(pts, Math.min(1, u / RUN));
        v.mk.setLatLng(p);
        var el = v.mk.getElement();
        if (el) el.style.opacity = v.out === 'cancel' && u > 7 ? Math.max(0, 1 - (u - 7) / 1.5) : (u > RUN + DWELL - 0.5 ? Math.max(0, (RUN + DWELL - u) / 0.5) : 1);
        if (!v.fired && u >= RUN) { v.fired = true; fire(v); }
      });
      trains.forEach(function (t) { var ph = ((now / 1000) / t.T + t.off) % 2, f = ph < 1 ? ph : 2 - ph; t.mk.setLatLng(along(t.pts, f)); });
      pulses = pulses.filter(function (p) {
        var a = (now - p.t0) / 1600;
        if (a >= 1) { G.live.removeLayer(p.c); G.live.removeLayer(p.t); return false; }
        p.c.setRadius(8 + 26 * a); p.c.setStyle({ opacity: 1 - a });
        var el = p.t.getElement(); if (el) { el.style.opacity = 1 - a; el.firstChild && (el.firstChild.style.transform = 'translateY(' + (-18 * a) + 'px)'); }
        return true;
      });
    }
    drawSnow(now);
    requestAnimationFrame(frame);
  }
  function drawSnow(now) {
    if (!layerOn.weather || !snowCtx) return;
    var w = snowCv.width, h = snowCv.height, lv = snap ? snap.snow : 0;
    snowCtx.clearRect(0, 0, w, h);
    if (!lv) return;
    snowCtx.fillStyle = 'rgba(186,205,230,' + (0.07 * lv) + ')'; snowCtx.fillRect(0, 0, w, h);
    var n = lv * 70, t = now / 1000;
    snowCtx.fillStyle = 'rgba(255,255,255,.95)';
    for (var i = 0; i < n; i++) {
      var sp = 24 + (i % 7) * 7 + lv * 10, x = ((i * 137.5 + Math.sin(t * 0.8 + i) * 18 + t * lv * 9) % w + w) % w, y = (i * 61.3 + t * sp) % h;
      snowCtx.beginPath(); snowCtx.arc(x, y, 1.4 + (i % 3) * 0.5, 0, 6.3); snowCtx.fill();
    }
  }
  function sizeCanvas() { var m = $('rrMap'); snowCv.width = m.clientWidth; snowCv.height = m.clientHeight; if (map) map.invalidateSize(); }

  // ---------- update ----------
  function refreshAll() {
    Object.keys(NET.routes).forEach(function (rk) { paths[rk] = routePts(rk); });
    drawDynamic(); renderKpis(); renderSummary(); renderOptimizer();
  }
  function setPlan(p, keepVariant) {
    plan = p; $('rrPlan').value = p; if (!keepVariant) shownVariant = null; resetTally(); refreshAll();
  }
  function update(s) {
    var first = !snap, hubChanged = snap && snap.hub !== s.hub;
    snap = s;
    $('rrSvc').value = s.hub; $('rrWx').value = String(s.snow);
    var cur = stopById(sel);
    if (!cur || (cur.hub && cur.hub !== s.hub)) sel = hubStopId(s.hub);
    if (hubChanged) shownVariant = null;
    refreshAll();
    if (first) { resetTally(); }
    if (hubChanged) fitService();
  }
  function boot() {
    buildLayers(); build();
    snowCv = $('rrSnow'); snowCtx = snowCv.getContext('2d'); sizeCanvas(); window.addEventListener('resize', sizeCanvas);
    initVehicles();
    var cfg = M.CONFIG;
    $('rrSvc').innerHTML = Object.keys(cfg.hubs).map(function (k) { return '<option value="' + k + '">' + cfg.hubs[k].bus + ' to ' + cfg.hubs[k].train + ' at ' + cfg.hubs[k].name + '</option>'; }).join('');
    $('rrWx').innerHTML = cfg.weather.map(function (w) { return '<option value="' + w.id + '">' + w.name + '</option>'; }).join('');
    $('rrSeason').innerHTML = RR.SEASONS.map(function (s) { return '<option value="' + s.id + '">' + s.name + '</option>'; }).join('');
    $('rrPeriod').innerHTML = RR.PERIODS.map(function (p) { return '<option value="' + p.id + '">' + p.name + '</option>'; }).join('');
    $('rrSeason').value = season; $('rrPeriod').value = period;
    $('rrSvc').onchange = function () { resetTally(); window.OttawaApp.setScenario(this.value, snap.persona, snap.snow); };
    $('rrWx').onchange = function () { resetTally(); window.OttawaApp.setScenario(snap.hub, snap.persona, Number(this.value)); };
    $('rrPlan').onchange = function () { setPlan(this.value); };
    $('rrSeason').onchange = function () { season = this.value; shownVariant = null; resetTally(); refreshAll(); };
    $('rrPeriod').onchange = function () { period = this.value; shownVariant = null; resetTally(); refreshAll(); };
    window.OttawaApp.onUpdate(function (s) { var changed = !snap || snap.hub !== s.hub || snap.snow !== s.snow; update(s); if (changed) resetTally(); });
    fitService();
    requestAnimationFrame(frame);
    window.OttawaMapApi = {
      setLayer: setLayer, pick: function (id) { pick(id === 'H-98' ? hubStopId('hurdman') : id === 'H-99' ? hubStopId('limebank') : id); }, focus: focusSel,
      setPlan: function (p) { setPlan(p); }, setSeason: function (s, p) { season = s; if (p) period = p; $('rrSeason').value = season; $('rrPeriod').value = period; shownVariant = null; refreshAll(); },
      resetView: fitService, get plan() { return plan; }, optimize: function () { return optFor(ROUTE_OF[snap.hub]); }
    };
  }
  window.OttawaMap = { boot: boot };
})();
