/* Ottawa Mobility MVP - Reroute-style planner: schematic map, layers panel, summary panel.
 * Layout and interaction are modelled on GovTech Singapore's Reroute (scenario / service / direction bar,
 * KPI strip, map with selectable stops, right-hand summary), customised for Ottawa:
 * Bus-to-O-Train transfers on Routes 98 and 99, winter weather, snow-clearing and accessibility layers.
 * Geometry, stop IDs, rider volumes and sidewalk data are DUMMY. Outcome rates come from model.js.
 * Depends on model.js (OttawaModel). Booted by app.js once the simulation is ready (OttawaApp).
 */
(function () {
  'use strict';
  var M = window.OttawaModel;
  var NS = 'http://www.w3.org/2000/svg';

  // ---------- dummy network (schematic coordinates in a 960 x 600 box) ----------
  var LINE1 = [[70, 200], [170, 200], [250, 208], [330, 215], [400, 222], [470, 230], [540, 236], [600, 234], [660, 226], [730, 218], [790, 196], [840, 180], [900, 166]];
  var LINE1_NAMES = { 0: "Tunney's Pasture", 1: 'Bayview', 5: 'Rideau', 7: 'Lees', 8: 'Hurdman', 12: 'Blair' };
  var LINE2 = [[170, 200], [180, 262], [235, 325], [300, 385], [345, 430], [375, 470], [400, 500], [425, 525], [445, 545], [470, 560]];
  var LINE2_NAMES = { 2: 'Carleton', 6: 'South Keys', 9: 'Limebank' };
  var ROUTES = {
    hurdman: { label: 'Route 98', pts: [[860, 440], [810, 390], [770, 340], [728, 296], [700, 270], [684, 258]], f: [0, 0.2, 0.4, 0.6, 0.8, 1], idBase: 2101, station: LINE1[8], walk: [[684, 258], [684, 242], [664, 242], [664, 230]], line: 'Line 1' },
    limebank: { label: 'Route 99', pts: [[90, 470], [150, 520], [240, 548], [330, 566], [400, 578], [440, 578]], f: [0, 0.2, 0.4, 0.6, 0.8, 1], idBase: 3101, station: LINE2[9], walk: [[440, 578], [440, 566], [466, 566], [468, 562]], line: 'Line 2' }
  };
  var OTHER = [
    [[500, 70], [505, 150], [480, 232]], [[300, 330], [240, 420], [170, 470], [110, 430]], [[760, 340], [830, 300], [930, 290]],
    [[610, 300], [630, 410], [710, 470], [760, 540]], [[380, 405], [520, 435], [640, 485], [720, 560]], [[240, 150], [330, 213]], [[560, 40], [600, 232]]
  ];
  var CANDIDATES = [
    { id: 'T-BLR', name: 'Blair', p: LINE1[12], line: 'Line 1' }, { id: 'T-TUN', name: "Tunney's Pasture", p: LINE1[0], line: 'Line 1' },
    { id: 'T-LEE', name: 'Lees', p: LINE1[7], line: 'Line 1' }, { id: 'T-SKY', name: 'South Keys', p: LINE2[6], line: 'Line 2' },
    { id: 'T-CAR', name: 'Carleton', p: LINE2[2], line: 'Line 2' }
  ];
  var SNOWSEG = [ // sidewalk clearing priority A (cleared first) .. C (last), dummy
    { pts: [[860, 440], [810, 390], [770, 340]], pr: 'C' }, { pts: [[770, 340], [728, 296], [700, 270]], pr: 'B' }, { pts: [[700, 270], [684, 258]], pr: 'A' },
    { pts: [[684, 258], [684, 242], [664, 242], [664, 230]], pr: 'B' },
    { pts: [[90, 470], [150, 520], [240, 548]], pr: 'C' }, { pts: [[240, 548], [330, 566], [400, 578]], pr: 'B' }, { pts: [[400, 578], [440, 578]], pr: 'A' },
    { pts: [[440, 578], [440, 566], [466, 566], [468, 562]], pr: 'C' }
  ];
  var PR_COL = { A: '#2f7d5b', B: '#d69e2e', C: '#c05621' };
  var RIDERS = { hurdman: 3800, limebank: 2600 };        // transfer riders per day (dummy)
  var MIX = { nadia: 0.10, amir: 0.40, sarah: 0.50 };     // share of riders by type (dummy)

  // ---------- geometry helpers ----------
  function polyD(p) { return p.map(function (q, i) { return (i ? 'L' : 'M') + q[0] + ' ' + q[1]; }).join(' '); }
  function polyLen(p) { var L = 0; for (var i = 1; i < p.length; i++) L += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return L; }
  function along(p, f) {
    var d = Math.max(0, Math.min(1, f)) * polyLen(p);
    for (var i = 1; i < p.length; i++) {
      var sl = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
      if (d <= sl || i === p.length - 1) {
        var g = sl ? d / sl : 0;
        return [p[i - 1][0] + (p[i][0] - p[i - 1][0]) * g, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * g, Math.atan2(p[i][1] - p[i - 1][1], p[i][0] - p[i - 1][0]) * 180 / Math.PI];
      }
      d -= sl;
    }
    return [p[0][0], p[0][1], 0];
  }
  function S(tag, attrs, parent, text) {
    var e = document.createElementNS(NS, tag);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }
  function $(id) { return document.getElementById(id); }
  function pc(x) { return Math.round(x * 100) + '%'; }
  function mmss(s) { s = Math.round(Math.abs(s)); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); }
  function fmt(n) { return Math.round(n).toLocaleString('en-CA'); }

  // ---------- stops (dummy IDs and volumes, deterministic) ----------
  var STOPS = [];
  (function () {
    var rng = M.mulberry32(2026);
    Object.keys(ROUTES).forEach(function (h) {
      var R = ROUTES[h], ws = R.f.map(function (f, i) { return i === R.f.length - 1 ? 0 : 0.6 + rng(); });
      var tot = ws.reduce(function (a, b) { return a + b; }, 0);
      R.f.forEach(function (f, i) {
        var last = i === R.f.length - 1, p = along(R.pts, f), riders = last ? RIDERS[h] : Math.round(RIDERS[h] * ws[i] / tot);
        STOPS.push({
          id: last ? 'H-' + R.label.slice(-2) : String(R.idBase + i), hub: h, kind: last ? 'bay' : 'feeder',
          name: last ? M.CONFIG.hubs[h].name + ' bus bay' : 'Stop ' + (R.idBase + i), x: p[0], y: p[1],
          riders: riders, alight: Math.round(riders * 0.85), acc: last || rng() > 0.25
        });
      });
    });
    CANDIDATES.forEach(function (c) { STOPS.push({ id: c.id, hub: null, kind: 'cand', name: c.name + ' station', x: c.p[0], y: c.p[1], line: c.line, acc: true }); });
  })();
  function stopById(id) { return STOPS.filter(function (s) { return s.id === id; })[0]; }

  // ---------- state ----------
  var snap = null, sums = {}, plan = 'opt', sel = 'H-98', pickMode = 'stop';
  var LAYERS = [
    { g: 'Network' },
    { k: 'routes', label: 'Pilot bus routes (98, 99)', sw: '#7a1c1c', on: true },
    { k: 'other', label: 'Other bus routes (context)', sw: '#b4b9c2', on: true },
    { k: 'otrain', label: 'O-Train Line 1 and Line 2', sw: '#c8102e', on: true },
    { k: 'stops', label: 'Bus stops and IDs', sw: '#222', on: true },
    { k: 'walk', label: 'Transfer walking paths', sw: '#6b7280', on: true },
    { g: 'Conditions' },
    { k: 'weather', label: 'Weather and snowfall', sw: '#9db8d9', on: true },
    { k: 'snowclr', label: 'Sidewalk clearing priority', sw: '#2f7d5b', on: false, dummy: true },
    { k: 'live', label: 'Live vehicles and transfers', sw: '#334155', on: true },
    { g: 'Analysis' },
    { k: 'risk', label: 'Transfer risk (missed connections)', sw: '#b42318', on: true },
    { k: 'access', label: 'Stop accessibility', sw: '#1d4ed8', on: false, dummy: true }
  ];
  var layerOn = {}; LAYERS.forEach(function (l) { if (l.k) layerOn[l.k] = l.on; });
  var G = {}, view = { x: 0, y: 0, w: 960, h: 600 }, svg, tally = { ok: 0, miss: 0, cancel: 0 };

  // ---------- outcomes from the simulation ----------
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

  // ---------- build the static map ----------
  function build() {
    svg = $('rrSvg');
    svg.innerHTML = '';
    ['base', 'other', 'snowclr', 'routes', 'otrain', 'walk', 'risk', 'stops', 'access', 'live', 'fx', 'hit'].forEach(function (k) { G[k] = S('g', { id: 'g_' + k }, svg); });
    var b = G.base;
    S('rect', { width: 960, height: 600, fill: '#e9ecee' }, b);
    [['M60 80 C 120 60 200 70 230 120 L 200 170 C 140 160 80 140 60 80 Z'], ['M270 360 C 330 340 360 380 340 420 C 310 440 270 410 270 360 Z'], ['M700 470 C 780 440 880 470 900 540 L 760 590 C 720 560 690 520 700 470 Z'], ['M560 120 C 600 100 640 130 620 170 C 590 180 560 160 560 120 Z']]
      .forEach(function (d) { S('path', { d: d[0], fill: '#d6e6cd' }, b); });
    // streets
    var grid = [[[0, 120], [960, 150]], [[0, 300], [960, 320]], [[0, 420], [960, 400]], [[0, 520], [960, 500]], [[120, 0], [140, 600]], [[300, 0], [290, 600]], [[420, 0], [430, 600]], [[560, 0], [570, 600]], [[760, 0], [780, 600]], [[880, 0], [860, 600]], [[0, 580], [520, 100]], [[400, 600], [960, 280]]];
    grid.forEach(function (l, i) { S('path', { d: polyD(l), stroke: '#fbfbfc', 'stroke-width': i < 4 ? 5 : 3, fill: 'none', opacity: 0.9 }, b); });
    // water
    S('path', { d: 'M0 0 L960 0 L960 66 C 820 38 700 88 560 58 C 430 30 300 92 150 68 C 90 60 40 72 0 92 Z', fill: '#bcd7ee' }, b);
    S('path', { d: 'M600 50 C 622 120 600 190 628 250 C 650 320 690 380 670 470 C 660 520 690 560 700 600', fill: 'none', stroke: '#bcd7ee', 'stroke-width': 10, 'stroke-linecap': 'round' }, b);
    S('path', { d: 'M500 66 C 506 130 496 190 480 240 C 440 290 380 310 330 330', fill: 'none', stroke: '#bcd7ee', 'stroke-width': 6, 'stroke-linecap': 'round' }, b);
    S('text', { x: 300, y: 36, 'font-size': 12, fill: '#6b8db0', 'font-style': 'italic' }, b, 'Ottawa River');
    S('text', { x: 636, y: 330, 'font-size': 11, fill: '#6b8db0', 'font-style': 'italic', transform: 'rotate(70 636 330)' }, b, 'Rideau River');
    S('text', { x: 392, y: 176, 'font-size': 12, fill: '#9aa0a8', 'letter-spacing': 3 }, b, 'DOWNTOWN');
    // other routes
    OTHER.forEach(function (p) { S('path', { d: polyD(p), fill: 'none', stroke: '#b4b9c2', 'stroke-width': 2.5, 'stroke-linejoin': 'round' }, G.other); });
    // sidewalk clearing (redrawn on update)
    // pilot routes
    Object.keys(ROUTES).forEach(function (h) {
      var R = ROUTES[h];
      S('path', { d: polyD(R.pts), fill: 'none', stroke: '#fff', 'stroke-width': 8, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, G.routes);
      S('path', { d: polyD(R.pts), fill: 'none', stroke: '#7a1c1c', 'stroke-width': 4.5, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, G.routes);
      var s = R.pts[0];
      S('rect', { x: s[0] - 14, y: s[1] - 22, width: 28, height: 16, rx: 4, fill: '#7a1c1c' }, G.routes);
      S('text', { x: s[0], y: s[1] - 10, 'font-size': 11, 'font-weight': 700, fill: '#fff', 'text-anchor': 'middle' }, G.routes, R.label.slice(-2));
    });
    // O-Train
    [[LINE1, '#c8102e', LINE1_NAMES, 'Line 1'], [LINE2, '#2f9e44', LINE2_NAMES, 'Line 2']].forEach(function (L) {
      S('path', { d: polyD(L[0]), fill: 'none', stroke: '#fff', 'stroke-width': 10, 'stroke-linejoin': 'round' }, G.otrain);
      S('path', { d: polyD(L[0]), fill: 'none', stroke: L[1], 'stroke-width': 5.5, 'stroke-linejoin': 'round' }, G.otrain);
      L[0].forEach(function (p, i) {
        S('circle', { cx: p[0], cy: p[1], r: 3.6, fill: '#fff', stroke: '#444', 'stroke-width': 1.4 }, G.otrain);
        if (L[2][i]) S('text', { x: p[0] + (L[3] === 'Line 1' && i > 6 ? 0 : 7), y: p[1] + (L[3] === 'Line 1' ? (i > 6 ? -14 : -9) : 4), 'font-size': 10, fill: '#333', 'text-anchor': L[3] === 'Line 1' && i > 6 ? 'middle' : 'start', 'paint-order': 'stroke', stroke: '#fff', 'stroke-width': 3 }, G.otrain, L[2][i]);
      });
      var e = L[0][0];
      S('rect', { x: e[0] - 30, y: e[1] + (L[3] === 'Line 1' ? 12 : -26), width: 40, height: 14, rx: 7, fill: L[1] }, G.otrain);
      S('text', { x: e[0] - 10, y: e[1] + (L[3] === 'Line 1' ? 22 : -16), 'font-size': 9.5, 'font-weight': 700, fill: '#fff', 'text-anchor': 'middle' }, G.otrain, L[3]);
    });
    // walking paths
    Object.keys(ROUTES).forEach(function (h) {
      S('path', { d: polyD(ROUTES[h].walk), fill: 'none', stroke: '#444', 'stroke-width': 2.6, 'stroke-dasharray': '4 3' }, G.walk);
      var w = ROUTES[h].walk[1];
      S('text', { x: w[0] + (h === 'hurdman' ? 12 : -12), y: w[1] + 20, 'font-size': 10, fill: '#222', 'text-anchor': h === 'hurdman' ? 'start' : 'end', 'font-weight': 600, 'paint-order': 'stroke', stroke: '#fff', 'stroke-width': 3 }, G.walk, M.CONFIG.hubs[h].dist + ' m walk');
    });
    drawViewBox();
  }

  // ---------- layers that change with the scenario ----------
  function drawDynamic() {
    var snow = snap.snow;
    // snow clearing priority
    G.snowclr.innerHTML = '';
    SNOWSEG.forEach(function (s) {
      S('path', { d: polyD(s.pts), fill: 'none', stroke: PR_COL[s.pr], 'stroke-width': 9, opacity: 0.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, G.snowclr);
      var buried = (s.pr === 'C' && snow >= 1) || (s.pr === 'B' && snow >= 2) || (s.pr === 'A' && snow >= 3);
      if (buried) S('path', { d: polyD(s.pts), fill: 'none', stroke: '#fff', 'stroke-width': 4, 'stroke-dasharray': '2 5', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, G.snowclr);
    });
    var lg = S('g', {}, G.snowclr);
    ['A', 'B', 'C'].forEach(function (k, i) {
      S('rect', { x: 14, y: 470 + i * 16, width: 16, height: 8, rx: 3, fill: PR_COL[k] }, lg);
      S('text', { x: 36, y: 478 + i * 16, 'font-size': 10, fill: '#333', 'paint-order': 'stroke', stroke: '#fff', 'stroke-width': 3 }, lg, 'Priority ' + k + (k === 'A' ? ' (cleared first)' : k === 'C' ? ' (cleared last)' : '') + (snow ? '  |  dotted = still snow-covered' : ''));
    });
    // transfer risk halos
    G.risk.innerHTML = '';
    Object.keys(ROUTES).forEach(function (h) {
      var o = outcomes(sumFor(h), plan), miss = 1 - o.ok, st = ROUTES[h].station;
      var col = miss < 0.25 ? '#2f7d5b' : miss < 0.5 ? '#d69e2e' : '#b42318';
      var r = 16 + 70 * miss;
      S('circle', { cx: st[0], cy: st[1], r: r, fill: col, 'fill-opacity': 0.2, stroke: col, 'stroke-width': 2 }, G.risk);
      var lab = S('g', {}, G.risk);
      var tx = st[0] + (h === 'hurdman' ? 0 : 0), ty = st[1] + r + 13;
      S('rect', { x: tx - 36, y: ty - 11, width: 72, height: 16, rx: 8, fill: col }, lab);
      S('text', { x: tx, y: ty + 1, 'font-size': 10.5, 'font-weight': 700, fill: '#fff', 'text-anchor': 'middle' }, lab, pc(miss) + ' miss');
    });
    CANDIDATES.forEach(function (c) {
      S('circle', { cx: c.p[0], cy: c.p[1], r: 15, fill: 'none', stroke: '#8a8f98', 'stroke-width': 1.5, 'stroke-dasharray': '3 3' }, G.risk);
      S('text', { x: c.p[0], y: c.p[1] - 19, 'font-size': 9, fill: '#6b7280', 'text-anchor': 'middle', 'paint-order': 'stroke', stroke: '#fff', 'stroke-width': 3 }, G.risk, 'not yet simulated');
    });
    // stops, tags, accessibility
    G.stops.innerHTML = ''; G.access.innerHTML = ''; G.hit.innerHTML = '';
    STOPS.forEach(function (s) {
      var isSel = s.id === sel, route = s.hub ? ROUTES[s.hub] : null;
      if (s.kind !== 'cand') {
        S('circle', { cx: s.x, cy: s.y, r: s.kind === 'bay' ? 7 : 5, fill: '#fff', stroke: '#7a1c1c', 'stroke-width': s.kind === 'bay' ? 3 : 2.2 }, G.stops);
        if (!isSel) S('text', { x: s.x + 8, y: s.y - 8, 'font-size': 9, fill: '#333', 'paint-order': 'stroke', stroke: '#fff', 'stroke-width': 3 }, G.stops, s.id);
        S('circle', { cx: s.x, cy: s.y, r: 8.5, fill: 'none', stroke: s.acc ? '#1d4ed8' : '#d97706', 'stroke-width': 2, 'stroke-dasharray': s.acc ? 'none' : '2 2' }, G.access);
      }
      if (isSel) {
        S('circle', { cx: s.x, cy: s.y, r: 12, fill: 'none', stroke: '#111', 'stroke-width': 2, 'pointer-events': 'none' }, G.hit);
        var w = 8 + s.id.length * 6.4;
        S('rect', { x: s.x - w / 2, y: s.y - 34, width: w, height: 17, rx: 3, fill: '#111', 'pointer-events': 'none' }, G.hit);
        S('text', { x: s.x, y: s.y - 21.5, 'font-size': 10.5, 'font-weight': 700, fill: '#fff', 'text-anchor': 'middle', 'pointer-events': 'none' }, G.hit, s.id);
        S('path', { d: 'M' + (s.x - 4) + ' ' + (s.y - 17) + ' L' + s.x + ' ' + (s.y - 12) + ' L' + (s.x + 4) + ' ' + (s.y - 17) + ' Z', fill: '#111', 'pointer-events': 'none' }, G.hit);
      }
      var hit = S('circle', { cx: s.x, cy: s.y, r: 13, fill: 'transparent', class: 'stop', 'data-id': s.id, tabindex: 0, role: 'button', 'aria-label': 'Select ' + s.name + ' ' + s.id }, G.hit);
      S('title', {}, hit, s.name + ' (' + s.id + ')' + (s.kind === 'cand' ? ' - phase 2 candidate' : ''));
    });
    applyLayers();
  }
  function applyLayers() {
    var map = { routes: 'routes', other: 'other', otrain: 'otrain', snowclr: 'snowclr', walk: 'walk', risk: 'risk', access: 'access', live: 'live', stops: 'stops' };
    Object.keys(map).forEach(function (k) { G[map[k]].style.display = layerOn[k] ? '' : 'none'; });
    G.fx.style.display = layerOn.live ? '' : 'none';
    $('rrSnow').style.display = layerOn.weather ? '' : 'none';
  }

  // ---------- zoom and pan ----------
  function drawViewBox() { svg.setAttribute('viewBox', view.x + ' ' + view.y + ' ' + view.w + ' ' + view.h); }
  function clampView() {
    view.w = Math.max(240, Math.min(960, view.w)); view.h = view.w * 0.625;
    view.x = Math.max(0, Math.min(960 - view.w, view.x)); view.y = Math.max(0, Math.min(600 - view.h, view.y));
  }
  var anim = null;
  function setView(x, y, w, quick) {
    var from = { x: view.x, y: view.y, w: view.w }, to = { x: x, y: y, w: w };
    cancelAnimationFrame(anim);
    if (quick) { view.x = x; view.y = y; view.w = w; clampView(); drawViewBox(); return; }
    var t0 = performance.now();
    (function step(now) {
      var f = Math.min(1, (now - t0) / 380), e = f < .5 ? 2 * f * f : 1 - Math.pow(-2 * f + 2, 2) / 2;
      view.x = from.x + (to.x - from.x) * e; view.y = from.y + (to.y - from.y) * e; view.w = from.w + (to.w - from.w) * e; clampView(); drawViewBox();
      if (f < 1) anim = requestAnimationFrame(step);
    })(t0);
  }
  function zoomAt(cx, cy, k) { var w = view.w * k; setView(cx - (cx - view.x) * k, cy - (cy - view.y) * k, w, true); }
  function focusSel() { var s = stopById(sel); if (!s) return; var w = 360; setView(s.x - w / 2, s.y - w * 0.3125, w); }
  function wireMap() {
    var drag = null;
    svg.addEventListener('pointerdown', function (e) { if (e.target.classList && e.target.classList.contains('stop')) return; drag = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false }; svg.setPointerCapture(e.pointerId); svg.classList.add('drag'); });
    svg.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var k = view.w / svg.clientWidth, dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
      view.x = drag.vx - dx * k; view.y = drag.vy - dy * k; clampView(); drawViewBox();
    });
    function end() { drag = null; svg.classList.remove('drag'); }
    svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);
    svg.addEventListener('wheel', function (e) {
      e.preventDefault();
      var r = svg.getBoundingClientRect(), cx = view.x + (e.clientX - r.left) / r.width * view.w, cy = view.y + (e.clientY - r.top) / r.height * view.h;
      zoomAt(cx, cy, e.deltaY < 0 ? 0.85 : 1.18);
    }, { passive: false });
    svg.addEventListener('click', function (e) { var id = e.target.getAttribute && e.target.getAttribute('data-id'); if (id) pick(id); });
    svg.addEventListener('keydown', function (e) { if ((e.key === 'Enter' || e.key === ' ') && e.target.getAttribute('data-id')) { e.preventDefault(); pick(e.target.getAttribute('data-id')); } });
    $('zIn').onclick = function () { zoomAt(view.x + view.w / 2, view.y + view.h / 2, 0.7); };
    $('zOut').onclick = function () { zoomAt(view.x + view.w / 2, view.y + view.h / 2, 1.4); };
    $('zFit').onclick = focusSel;
    $('tabStop').onclick = function () { pickMode = 'stop'; $('tabStop').classList.add('on'); $('tabHub').classList.remove('on'); };
    $('tabHub').onclick = function () { pickMode = 'hub'; $('tabHub').classList.add('on'); $('tabStop').classList.remove('on'); var s = stopById(sel); if (s && s.kind === 'feeder') pick('H-' + ROUTES[s.hub].label.slice(-2)); };
  }
  function pick(id) {
    var s = stopById(id); if (!s) return;
    if (pickMode === 'hub' && s.kind === 'feeder') s = stopById('H-' + ROUTES[s.hub].label.slice(-2));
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
    var h = snap.hub, so = sumFor(h), o = outcomes(so, plan), ob = outcomes(so, 'base');
    var tot = RIDERS[h], aff = tot * (1 - o.ok), affB = tot * (1 - ob.ok);
    var nadia = so.personas.nadia[plan];
    function chip(col, ic, n, lab, sub) { return '<div class="rr-chip"><span class="ic" style="color:' + col + ';border-color:' + col + '">' + ic + '</span><span class="t">' + n + '<small>' + lab + (sub ? ' ' + sub : '') + '</small></span></div>'; }
    var box = $('rrKpis');
    box.innerHTML =
      '<div class="rr-big"><span class="n">' + fmt(tot) + '</span><span class="l">total transfer<br>riders per day <span class="rr-dummy">DUMMY</span></span></div>' +
      '<div class="rr-big"><span class="n sm">' + fmt(aff) + '</span><span class="l">(' + (100 * (1 - o.ok)).toFixed(1) + '%)<br>stranded per day' + (plan === 'opt' ? '<br><b style="color:#2f7d5b">' + fmt(affB - aff) + ' fewer than today</b>' : '') + '</span></div>' +
      chip('#2f7d5b', '&#10003;', fmt(tot * o.ok) + ' (' + (o.ok * 100).toFixed(1) + '%)', 'made the train') +
      chip('#b7791f', '&#9201;', fmt(tot * o.miss) + ' (' + (o.miss * 100).toFixed(1) + '%)', 'missed it, bus ran') +
      chip('#b42318', '&#10005;', fmt(tot * o.cancel) + ' (' + (o.cancel * 100).toFixed(1) + '%)', 'bus cancelled') +
      chip('#1d4ed8', '&#9855;', pc(nadia.success), 'walker rider connects') +
      chip('#475569', '&#8987;', mmss(o.wait), 'avg wait at transfer') +
      '<button type="button" class="btn ghost rr-csv" id="rrCsv">Download CSV</button>';
    $('rrCsv').onclick = exportCsv;
  }
  function exportCsv() {
    var h = snap.hub, rows = [['service', 'weather', 'rider', 'plan', 'success_pct', 'missed_bus_ran_pct', 'bus_cancelled_pct', 'avg_wait_s', 'avg_trip_min', 'note']];
    snap.cfg.weather.forEach(function (w) {
      var s = M.summary(snap.cfg, h, w.id, 1000, 1);
      Object.keys(s.personas).forEach(function (k) {
        ['base', 'opt'].forEach(function (m) {
          var p = s.personas[k][m];
          rows.push([snap.cfg.hubs[h].bus, w.name, snap.cfg.personas[k].name, m === 'base' ? 'today' : 'digital twin', (p.success * 100).toFixed(1), (p.missRan * 100).toFixed(1), (p.cancelMiss * 100).toFixed(1), Math.round(p.wait), (p.total / 60).toFixed(1), 'dummy model values']);
        });
      });
    });
    var csv = rows.map(function (r) { return r.join(','); }).join('\n');
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'ottawa-transfer-twin-' + h + '.csv';
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  // ---------- summary panel (right side) ----------
  function renderSummary() {
    var s = stopById(sel), box = $('rrSum'), cfg = snap.cfg;
    if (!s) { box.innerHTML = ''; return; }
    if (s.kind === 'cand') {
      box.innerHTML = '<h3 class="rr-sumh"><div class="a">Summary</div><div class="b">' + s.name + ' (' + s.id + ')</div></h3><div class="rr-sumb">' +
        '<div class="rr-alt"><span class="l">Serves</span><span class="rr-pill on">' + s.line + '</span></div>' +
        '<p><b>Phase 2 candidate.</b> This transfer is not simulated in the MVP. The pilot proves the method on Hurdman (Route 98) and Limebank (Route 99) first, then expands only if the month-18 gate passes.</p>' +
        '<p class="rr-hint">What the twin would need here: OC Transpo GTFS and GTFS Realtime for connecting routes, tap-on and tap-off counts, and the City\'s sidewalk and snow-clearing layers around the station.</p>' +
        '<button type="button" class="btn ghost" id="rrBack">Back to the pilot hub</button></div>';
      $('rrBack').onclick = function () { pick('H-' + ROUTES[snap.hub].label.slice(-2)); };
      return;
    }
    var h = s.hub, hc = cfg.hubs[h], so = sumFor(h), o = outcomes(so, plan), ob = outcomes(so, 'base');
    var riders = s.riders, aff = riders * (1 - o.ok), uaf = riders * o.ok;
    var bay = s.kind === 'bay';
    var gapOpt = M.plannedGap(cfg, 'opt', h, 'nadia', snap.snow, 0.5), walkN = M.walkMean(cfg, h, 'nadia', snap.snow);
    var persons = Object.keys(so.personas).map(function (k) {
      var p = so.personas[k], c = cfg.personas[k];
      return '<tr><td><b style="color:' + c.color + '">' + c.name + '</b> <span style="color:var(--mute)">' + pc(MIX[k]) + '</span></td><td>' + pc(p.base.success) + '</td><td style="color:' + (p.opt.success >= p.base.success ? '#2f7d5b' : '#b42318') + '"><b>' + pc(p.opt.success) + '</b></td><td>' + mmss(p[plan].wait) + '</td></tr>';
    }).join('');
    function row(col, ic, label, v, pills) { return '<div class="rr-row"><span class="ic" style="color:' + col + ';border-color:' + col + '">' + ic + '</span><span class="c">' + fmt(riders * v) + ' (' + (v * 100).toFixed(1) + '%)<br><span style="font-weight:400;color:var(--mute);font-size:10px">' + label + '</span></span>' + pills + '</div>'; }
    var bus = '<span class="rr-pill on">' + hc.bus.replace('Route ', 'R') + '</span>', train = '<span class="rr-pill on">' + hc.train + '</span>', walk = '<span class="rr-pill walk">walk ' + hc.dist + ' m</span>';
    box.innerHTML =
      '<h3 class="rr-sumh"><div class="a">Summary</div><div class="b">of selected ' + (bay ? 'transfer hub' : 'bus stop') + ' &middot; ' + (plan === 'opt' ? 'with the digital twin' : "today's timetable") + '</div></h3>' +
      '<div class="rr-sumb">' +
      '<div class="rr-alt"><span class="l">Stop</span><b>' + s.id + '</b>&nbsp;' + s.name + '</div>' +
      '<div class="rr-alt"><span class="l">Available<br>alternatives</span>' + bus + train + '<span class="rr-pill">backup bus</span><span class="rr-pill">next ' + hc.bus.replace('Route ', 'R') + ' (+' + Math.round(cfg.nextBusGap / 60) + ' min)</span></div>' +
      '<div class="rr-num"><span class="n">' + fmt(riders) + '</span><span class="m">&#9786; riders per day<br>Board: ' + (bay ? fmt(s.alight) : fmt(riders)) + ' &nbsp; Alight: ' + (bay ? fmt(riders) : fmt(s.alight)) + ' <span class="rr-dummy">DUMMY</span></span></div>' +
      '<div class="rr-tab2"><div class="on"><b>' + fmt(aff) + '</b>stranded</div><div><b>' + fmt(uaf) + '</b>made the train</div></div>' +
      '<div class="rr-out">' +
      row('#2f7d5b', '&#10003;', 'made the planned train', o.ok, bus + walk + train) +
      row('#b7791f', '&#9201;', 'missed it, bus ran', o.miss, bus + walk + '<span class="rr-pill amb">next ' + hc.train.replace('Line ', 'L') + ' +' + mmss(hc.headway) + '</span>') +
      row('#b42318', '&#10005;', 'bus cancelled', o.cancel, '<span class="rr-pill bad">' + hc.bus.replace('Route ', 'R') + ' +' + Math.round(cfg.nextBusGap / 60) + ' min</span>' + walk + train) +
      '</div>' +
      '<table class="rr-ptab"><tr><th style="text-align:left">Rider type</th><th>Today</th><th>Twin</th><th>Wait</th></tr>' + persons + '</table>' +
      '<div class="rr-hint"><b>Planned bus-to-train gap.</b> Today: random 4 to 8 minutes while the app promises 6. Twin: ' + mmss(gapOpt) + ' for Nadia (walk ' + mmss(walkN) + ' plus spare time), never less than 6 minutes for anyone.' + (bay ? '' : ' Riders from this stop share the ' + hc.name + ' transfer result.') + '</div>' +
      '</div>';
  }

  // ---------- live vehicles, transfer events, snow ----------
  var vehicles = [], trains = [], rngLive = M.mulberry32(77), snowCv, snowCtx, flakes = [];
  var RUN = 10, DWELL = 2.4;
  function initVehicles() {
    G.live.innerHTML = '';
    Object.keys(ROUTES).forEach(function (h, hi) {
      [0, 0.5].forEach(function (off) {
        var e = S('g', {}, G.live);
        S('rect', { x: -9, y: -4.5, width: 18, height: 9, rx: 2.5, fill: '#7a1c1c', stroke: '#fff', 'stroke-width': 1 }, e);
        S('rect', { x: -6, y: -2.5, width: 4, height: 3, fill: '#f3d9d9' }, e); S('rect', { x: 0, y: -2.5, width: 4, height: 3, fill: '#f3d9d9' }, e); S('rect', { x: 6, y: -2.5, width: 2.5, height: 3, fill: '#f3d9d9' }, e);
        vehicles.push({ h: h, el: e, off: (off + hi * 0.23) * (RUN + DWELL) * 1000, cyc: -1, out: 'ok', fired: false });
      });
    });
    [[LINE1, 26, 0, 0], [LINE1, 26, 1, 0], [LINE2, 22, 0, 0.5], [LINE2, 22, 1, 0.5]].forEach(function (t) {
      var e = S('g', {}, G.live);
      S('rect', { x: -14, y: -3.8, width: 28, height: 7.6, rx: 3, fill: '#334155', stroke: '#fff', 'stroke-width': 1 }, e);
      for (var i = -2; i <= 2; i++) S('rect', { x: i * 5 - 1.6, y: -1.8, width: 3.2, height: 3, fill: '#cbd5e1' }, e);
      trains.push({ pts: t[0], T: t[1], off: t[2] + t[3], el: e });
    });
  }
  function sampleOutcome(h) {
    var o = outcomes(sumFor(h), plan), r = rngLive();
    return r < o.ok ? 'ok' : r < o.ok + o.cancel ? 'cancel' : 'miss';
  }
  function fire(v) {
    var st = ROUTES[v.h].station, col = v.out === 'ok' ? '#2f7d5b' : v.out === 'miss' ? '#d69e2e' : '#b42318';
    var txt = v.out === 'ok' ? 'connected' : v.out === 'miss' ? 'missed train' : 'bus cancelled';
    tally[v.out]++;
    S('circle', { cx: st[0], cy: st[1], r: 16, fill: 'none', stroke: col, 'stroke-width': 4, class: 'rr-pulse' }, G.fx);
    var t = S('text', { x: st[0] + 20, y: st[1] + 3, 'font-size': 11, 'font-weight': 700, fill: col, class: 'rr-rise', 'paint-order': 'stroke', stroke: '#fff', 'stroke-width': 3 }, G.fx, txt);
    setTimeout(function () { while (G.fx.children.length > 24) G.fx.removeChild(G.fx.firstChild); }, 2000);
    renderTally();
  }
  function renderTally() {
    var n = tally.ok + tally.miss + tally.cancel;
    $('rrTally').innerHTML = n ? '<b>' + Math.round(100 * tally.ok / n) + '%</b> connected in this live run &middot; ' + n + ' transfers<br><span style="color:#6b7280">' + tally.miss + ' missed, ' + tally.cancel + ' bus cancelled. Sampled from the same model.</span>' : 'Live run starting...';
  }
  function resetTally() { tally = { ok: 0, miss: 0, cancel: 0 }; renderTally(); }
  function frame(now) {
    if (layerOn.live && snap) {
      vehicles.forEach(function (v) {
        var cl = (RUN + DWELL) * 1000, c = Math.floor((now + v.off) / cl), u = ((now + v.off) % cl) / 1000;
        if (c !== v.cyc) { v.cyc = c; v.out = sampleOutcome(v.h); v.fired = false; }
        var f = Math.min(1, u / RUN), p = along(ROUTES[v.h].pts, f), a = 1;
        if (v.out === 'cancel') a = u < 5 ? 1 : Math.max(0, 1 - (u - 5) / 1.5);
        v.el.setAttribute('transform', 'translate(' + p[0] + ' ' + p[1] + ') rotate(' + p[2] + ')');
        v.el.setAttribute('opacity', u > RUN + DWELL - 0.5 ? Math.max(0, (RUN + DWELL - u) / 0.5) : a);
        if (!v.fired && u >= RUN) { v.fired = true; fire(v); }
      });
      trains.forEach(function (t) {
        var ph = ((now / 1000) / t.T + t.off) % 2, f = ph < 1 ? ph : 2 - ph, p = along(t.pts, f);
        t.el.setAttribute('transform', 'translate(' + p[0] + ' ' + p[1] + ') rotate(' + (ph < 1 ? p[2] : p[2] + 180) + ')');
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
    snowCtx.fillStyle = 'rgba(186,205,230,' + (0.06 * lv) + ')'; snowCtx.fillRect(0, 0, w, h);
    var n = lv * 70, t = now / 1000;
    snowCtx.fillStyle = 'rgba(255,255,255,.92)';
    for (var i = 0; i < n; i++) {
      var sp = 24 + (i % 7) * 7 + lv * 10, x = ((i * 137.5 + Math.sin(t * 0.8 + i) * 18 + t * lv * 9) % w + w) % w, y = (i * 61.3 + t * sp) % h;
      snowCtx.beginPath(); snowCtx.arc(x, y, 1.4 + (i % 3) * 0.5, 0, 6.3); snowCtx.fill();
    }
  }
  function sizeCanvas() { var m = $('rrMap'); snowCv.width = m.clientWidth; snowCv.height = m.clientHeight; }

  // ---------- update from the app ----------
  function update(s) {
    var first = !snap;
    snap = s;
    $('rrSvc').value = s.hub; $('rrWx').value = String(s.snow);
    if (!stopById(sel) || (stopById(sel).hub && stopById(sel).hub !== s.hub)) sel = 'H-' + ROUTES[s.hub].label.slice(-2);
    drawDynamic(); renderKpis(); renderSummary();
    if (first) { resetTally(); }
  }
  function boot() {
    buildLayers(); build(); wireMap();
    snowCv = $('rrSnow'); snowCtx = snowCv.getContext('2d'); sizeCanvas(); window.addEventListener('resize', sizeCanvas);
    initVehicles();
    var cfg = M.CONFIG;
    $('rrSvc').innerHTML = Object.keys(cfg.hubs).map(function (k) { return '<option value="' + k + '">' + cfg.hubs[k].bus + ' to ' + cfg.hubs[k].train + ' at ' + cfg.hubs[k].name + '</option>'; }).join('');
    $('rrWx').innerHTML = cfg.weather.map(function (w) { return '<option value="' + w.id + '">' + w.name + '</option>'; }).join('');
    $('rrSvc').onchange = function () { resetTally(); window.OttawaApp.setScenario(this.value, snap.persona, snap.snow); };
    $('rrWx').onchange = function () { resetTally(); window.OttawaApp.setScenario(snap.hub, snap.persona, Number(this.value)); };
    $('rrPlan').onchange = function () { plan = this.value; resetTally(); drawDynamic(); renderKpis(); renderSummary(); };
    window.OttawaApp.onUpdate(function (s) { var changed = !snap || snap.hub !== s.hub || snap.snow !== s.snow; update(s); if (changed) resetTally(); });
    requestAnimationFrame(frame);
    window.OttawaMapApi = { setLayer: setLayer, pick: pick, focus: focusSel, setPlan: function (p) { plan = p; $('rrPlan').value = p; resetTally(); drawDynamic(); renderKpis(); renderSummary(); }, resetView: function () { setView(0, 0, 960); }, get plan() { return plan; } };
  }
  window.OttawaMap = { boot: boot };
})();
