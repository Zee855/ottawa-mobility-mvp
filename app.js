/* Ottawa Mobility MVP - dashboard + animation. Depends on model.js (OttawaModel). */
(function () {
  'use strict';
  var M = window.OttawaModel;
  var BASE_CFG = M.CONFIG;
  var cfg = M.clone(BASE_CFG);
  var N = 1500;               // Monte Carlo days
  var CLOCK0 = 8 * 3600 + 10 * 60; // scheduled bus arrival = 08:10:00
  var T_MIN = -150;

  var state = { hub: 'hurdman', persona: 'nadia', snow: 1, speed: 30, playing: true, seed: 1, t: T_MIN, mode: 'story' };
  var runs = null, tMax = 600, sum = null, tornadoTimer = null;

  // ---------- helpers ----------
  function $(id) { return document.getElementById(id); }
  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
  function lerp(a, b, f) { return a + (b - a) * f; }
  function mmss(s) { s = Math.round(Math.abs(s)); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); }
  function hms(s) {
    s = Math.round(s); var h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60;
    return ('0' + h).slice(-2) + ':' + ('0' + m).slice(-2) + ':' + ('0' + x).slice(-2);
  }
  function pc(x) { return Math.round(x * 100) + '%'; }
  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }

  // ---------- geometry (canvas coords, 640x320) ----------
  var ROUTE = [[16, 296], [84, 268], [146, 240], [202, 216]];
  var WALK = [[202, 216], [304, 216], [304, 172], [452, 172], [452, 136]];
  var BAY = ROUTE[ROUTE.length - 1];
  var TRAIN_Y = 100, PLAT_X = 452;
  function polyLen(p) { var L = 0; for (var i = 1; i < p.length; i++) L += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return L; }
  function pointAt(p, f) {
    var L = polyLen(p), d = clamp(f, 0, 1) * L;
    for (var i = 1; i < p.length; i++) {
      var seg = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
      if (d <= seg || i === p.length - 1) { var g = seg ? d / seg : 0; return [lerp(p[i - 1][0], p[i][0], g), lerp(p[i - 1][1], p[i][1], g)]; }
      d -= seg;
    }
    return p[p.length - 1];
  }

  // ---------- panels ----------
  function Panel(canvasId, mode, msgId, metaId, appId) {
    this.cv = $(canvasId); this.ctx = this.cv.getContext('2d');
    this.mode = mode; this.msg = $(msgId); this.meta = $(metaId); this.app = $(appId);
  }
  var panels = [];

  function drawStatic(ctx, snow, snowSeed) {
    ctx.clearRect(0, 0, 640, 320);
    ctx.fillStyle = '#faf6f2'; ctx.fillRect(0, 0, 640, 320);
    // faint street grid
    ctx.strokeStyle = '#efe6df'; ctx.lineWidth = 1;
    for (var x = 0; x < 640; x += 64) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 320); ctx.stroke(); }
    for (var y = 0; y < 320; y += 64) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(640, y); ctx.stroke(); }
    // O-Train line
    ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 6; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(150, TRAIN_Y); ctx.lineTo(640, TRAIN_Y); ctx.stroke();
    ctx.strokeStyle = '#e2e8f0'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(150, TRAIN_Y); ctx.lineTo(640, TRAIN_Y); ctx.stroke();
    // platform
    ctx.fillStyle = '#e2e8f0'; ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 1.5;
    ctx.fillRect(PLAT_X - 44, TRAIN_Y + 14, 88, 22); ctx.strokeRect(PLAT_X - 44, TRAIN_Y + 14, 88, 22);
    ctx.fillStyle = '#475569'; ctx.font = '11px system-ui'; ctx.textAlign = 'center';
    ctx.fillText('O-Train platform', PLAT_X, TRAIN_Y + 29);
    // bus route
    ctx.strokeStyle = '#d9a5a5'; ctx.lineWidth = 7; ctx.lineJoin = 'round';
    ctx.beginPath(); ROUTE.forEach(function (p, i) { i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); }); ctx.stroke();
    ctx.fillStyle = '#7a1c1c'; ctx.font = '600 11px system-ui'; ctx.textAlign = 'left';
    ctx.fillText(cfg.hubs[state.hub].bus, 22, 282);
    // bus bay
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#7a1c1c'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(BAY[0], BAY[1], 8, 0, 7); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#7a1c1c'; ctx.font = '600 11px system-ui'; ctx.textAlign = 'center';
    ctx.fillText(cfg.hubs[state.hub].name + ' bus bay', BAY[0] + 8, BAY[1] + 26);
    // walking path
    ctx.setLineDash([6, 6]); ctx.strokeStyle = '#6b7280'; ctx.lineWidth = 2.5;
    ctx.beginPath(); WALK.forEach(function (p, i) { i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); }); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#6b7280'; ctx.font = '11px system-ui'; ctx.textAlign = 'left';
    ctx.fillText(cfg.hubs[state.hub].dist + ' m walk', 318, 208);
    // snow piles on the path
    var rnd = M.mulberry32(snowSeed || 5);
    var n = snow * 5;
    for (var i = 0; i < n; i++) {
      var f = rnd(), p = pointAt(WALK, f), r = 5 + rnd() * 6;
      ctx.fillStyle = '#e8eef5'; ctx.strokeStyle = '#b6c2d1'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.ellipse(p[0] + (rnd() - 0.5) * 16, p[1] + (rnd() - 0.5) * 16, r * 1.4, r, 0, 0, 7); ctx.fill(); ctx.stroke();
    }
  }

  function flakes(ctx, snow, t) {
    var n = snow * 28;
    ctx.fillStyle = 'rgba(148,163,184,.55)';
    for (var i = 0; i < n; i++) {
      var x = (i * 97.3 + Math.sin(t * 0.7 + i) * 14) % 640;
      var y = (i * 53.7 + t * (18 + (i % 5) * 4)) % 320;
      ctx.beginPath(); ctx.arc(x < 0 ? x + 640 : x, y, 1.6, 0, 7); ctx.fill();
    }
  }

  function drawTrain(ctx, x, carrying, planned) {
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x - 38, TRAIN_Y - 9, 76, 18, 5); else ctx.rect(x - 38, TRAIN_Y - 9, 76, 18);
    ctx.fill();
    if (planned) { ctx.strokeStyle = '#7a1c1c'; ctx.lineWidth = 3; ctx.stroke(); }
    ctx.fillStyle = '#cbd5e1';
    for (var i = -2; i <= 2; i++) ctx.fillRect(x + i * 14 - 4, TRAIN_Y - 4, 8, 6);
    if (carrying) { ctx.fillStyle = '#fff'; ctx.strokeStyle = carrying; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, TRAIN_Y, 6, 0, 7); ctx.fill(); ctx.stroke(); }
  }

  function drawBus(ctx, pos, tint) {
    ctx.fillStyle = tint || '#7a1c1c';
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(pos[0] - 18, pos[1] - 9, 36, 18, 4); else ctx.rect(pos[0] - 18, pos[1] - 9, 36, 18);
    ctx.fill();
    ctx.fillStyle = '#f3d9d9'; ctx.fillRect(pos[0] - 13, pos[1] - 5, 8, 6); ctx.fillRect(pos[0] - 2, pos[1] - 5, 8, 6); ctx.fillRect(pos[0] + 9, pos[1] - 5, 6, 6);
  }

  function lateText(r) { return r.cancelled ? 'cancelled, next bus in ' + mmss(M.CONFIG.nextBusGap) : (r.delay >= 0 ? '+' : '-') + mmss(r.delay) + (r.delay >= 0 ? ' late' : ' early'); }

  Panel.prototype.update = function (t) {
    var r = runs[this.mode], ctx = this.ctx, pc0 = cfg.personas[state.persona];
    drawStatic(ctx, state.snow, state.seed);
    var H = r.headway;
    // trains
    for (var k = -3; k <= 9; k++) {
      var d = r.D + k * H, x = null;
      if (t < d - 80 || t > d + 50) continue;
      if (t < d - 45) x = lerp(110, PLAT_X, (t - (d - 80)) / 35);
      else if (t <= d) x = PLAT_X;
      else x = lerp(PLAT_X, 780, (t - d) / 50);
      var onboard = (d === r.dep && t > d) ? pc0.color : null;
      drawTrain(ctx, x, onboard, k === 0);
      if (k === 0 && t <= d) {
        ctx.fillStyle = '#7a1c1c'; ctx.font = '600 11px system-ui'; ctx.textAlign = 'center';
        ctx.fillText('planned train ' + hms(CLOCK0 + d).slice(0, 5), PLAT_X, TRAIN_Y - 20);
      }
    }
    // bus
    var busStart = r.A - 110, busPos = null;
    if (t >= busStart && t < r.A + cfg.dwell) busPos = pointAt(ROUTE, clamp((t - busStart) / 110, 0, 1));
    if (r.cancelled && t >= 0 && t < busStart) {
      ctx.fillStyle = '#b42318'; ctx.font = '700 12px system-ui'; ctx.textAlign = 'center';
      ctx.fillText('scheduled bus cancelled', BAY[0] + 8, BAY[1] - 22);
      ctx.strokeStyle = '#b42318'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(BAY[0] - 12, BAY[1] - 12); ctx.lineTo(BAY[0] + 12, BAY[1] + 12); ctx.moveTo(BAY[0] + 12, BAY[1] - 12); ctx.lineTo(BAY[0] - 12, BAY[1] + 12); ctx.stroke();
    }
    if (busPos) drawBus(ctx, busPos);
    // rider
    var pos = null, riding = t > r.dep;
    if (!riding) {
      if (t < r.A + cfg.dwell) pos = [BAY[0] - 12, BAY[1] + 10];
      else if (t < r.reach) pos = pointAt(WALK, (t - r.A - cfg.dwell) / r.walk);
      else pos = WALK[WALK.length - 1];
    }
    if (pos) {
      ctx.fillStyle = '#fff'; ctx.strokeStyle = pc0.color; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(pos[0], pos[1], 7, 0, 7); ctx.fill(); ctx.stroke();
      ctx.fillStyle = pc0.color; ctx.font = '700 11px system-ui'; ctx.textAlign = 'left';
      ctx.fillText(pc0.name, pos[0] + 11, pos[1] + 4);
    }
    flakes(ctx, state.snow, t);
    // status
    var line, cls = '';
    if (t < r.A) line = r.cancelled && t >= 0 ? 'Bus cancelled, waiting for the next one' : 'Bus on its way (' + lateText(r) + ')';
    else if (t < r.reach) line = 'Walking to the platform';
    else if (r.connected) { line = 'Made the train, ' + mmss(r.D - cfg.tolerance - r.reach < 0 ? 0 : r.D - r.reach) + ' to spare'; cls = 'ok'; }
    else { line = t < r.D ? 'Still walking... the planned train is about to leave' : 'MISSED the planned train, next one in ' + mmss(r.dep - r.D); if (t >= r.reach) { line = 'Missed the planned train, waits ' + mmss(r.wait) + ' for the next'; } cls = 'no'; }
    if (t >= r.reach && !r.connected) cls = 'no';
    this.msg.className = 'msg ' + cls; this.msg.textContent = line;
    this.meta.innerHTML = 'Bus ' + lateText(r) + ' &middot; walk ' + mmss(r.walk) + '<br>Trip ' + Math.round(r.total / 60) + ' min' + (t >= r.reach ? '' : ' (projected)');
  };

  // ---------- run a day ----------
  function makeDay(seed) {
    var d = M.draw(M.mulberry32(seed * 7717 + 3));
    return { base: M.simulate(cfg, 'base', state.hub, state.persona, state.snow, d), opt: M.simulate(cfg, 'opt', state.hub, state.persona, state.snow, d) };
  }
  function pickDay(startSeed, story) {
    var s = startSeed;
    for (var i = 0; i < 400; i++, s++) {
      var d = makeDay(s);
      if (!story || (!d.base.connected && d.opt.connected)) { state.seed = s; return d; }
    }
    state.seed = startSeed; return makeDay(startSeed);
  }
  function reset(keepSeed) {
    runs = pickDay(keepSeed ? state.seed : state.seed, state.mode === 'story');
    tMax = Math.max(runs.base.dep, runs.opt.dep, runs.base.reach, runs.opt.reach) + 80;
    state.t = T_MIN;
    $('baseApp').textContent = 'App says: 6 min to transfer';
    $('optApp').textContent = 'Twin sets: ' + mmss(runs.opt.D - 0) + ' bus-to-train for ' + cfg.personas[state.persona].name;
    state.playing = true; $('playBtn').textContent = 'Pause';
    render();
  }
  function render() {
    panels.forEach(function (p) { p.update(state.t); });
    $('clock').textContent = hms(CLOCK0 + state.t) + '  (T' + (state.t >= 0 ? '+' : '-') + mmss(state.t) + ')';
    $('scrub').value = Math.round((state.t - T_MIN) / (tMax - T_MIN) * 1000);
  }

  // ---------- aggregate results ----------
  function computeSummary() {
    sum = M.summary(cfg, state.hub, state.snow, N, 1);
    var gap = M.winterGap(cfg, state.hub, N, 1);
    renderKpis(gap); renderTable(); renderChart(); renderBiz();
    clearTimeout(tornadoTimer); tornadoTimer = setTimeout(renderTornado, 120);
    listeners.forEach(function (fn) { fn(snapshot()); });
  }
  var listeners = [];
  function snapshot() { return { hub: state.hub, persona: state.persona, snow: state.snow, sum: sum, cfg: cfg, M: M }; }
  function kpi(k, v, t, extra) { var d = el('div', 'kpi'); d.innerHTML = '<div class="k">' + k + '</div><div class="v">' + v + '</div><div class="t">' + t + '</div>' + (extra || ''); return d; }
  function renderKpis(gap) {
    var box = $('kpis'); box.innerHTML = '';
    var up = sum.upliftPts, n = sum.personas.nadia, avgWaitB = 0, avgWaitO = 0, ks = Object.keys(sum.personas);
    ks.forEach(function (k) { avgWaitB += sum.personas[k].base.wait / 3; avgWaitO += sum.personas[k].opt.wait / 3; });
    box.appendChild(kpi('Transfer success (all 3 riders)', pc(sum.avgBase) + ' &rarr; ' + pc(sum.avgOpt),
      '<span class="' + (up >= 15 ? 'pass' : 'fail') + '">' + (up >= 0 ? '+' : '') + up.toFixed(1) + ' pts</span> &middot; target +15 pts'));
    box.appendChild(kpi('Winter gap (clear vs heavy snow)', gap.base.toFixed(0) + ' &rarr; ' + gap.opt.toFixed(0) + ' pts',
      '<span class="' + (gap.cutPct >= 50 ? 'pass' : 'fail') + '">' + gap.cutPct.toFixed(0) + '% smaller</span> &middot; target: halved'));
    box.appendChild(kpi('Equity: Nadia (walker)', pc(n.base.success) + ' &rarr; ' + pc(n.opt.success),
      '<span class="' + (sum.noOneWorse ? 'pass' : 'fail') + '">' + (sum.noOneWorse ? 'No rider worse off' : 'A rider is worse off') + '</span> &middot; gains most'));
    box.appendChild(kpi('Average wait at transfer', mmss(avgWaitB) + ' &rarr; ' + mmss(avgWaitO),
      'minutes standing at the platform, averaged over riders'));
  }
  function renderTable() {
    var t = $('tbl');
    var h = '<tr><th>Rider</th><th>Success today</th><th>With twin</th><th>Gain</th><th>Wait today</th><th>With twin</th><th>Trip today</th><th>With twin</th></tr>';
    Object.keys(sum.personas).forEach(function (k) {
      var p = sum.personas[k], c = cfg.personas[k];
      var up = p.upliftPts;
      h += '<tr' + (k === state.persona ? ' style="background:#fbf3f3"' : '') + '><td><b style="color:' + c.color + '">' + c.name + '</b><br><span style="color:var(--mute);font-size:11px">' + c.role + '</span></td>' +
        '<td>' + pc(p.base.success) + '<br><i class="bar" style="width:' + p.base.success * 60 + 'px;background:#e0a3a3"></i></td>' +
        '<td>' + pc(p.opt.success) + '<br><i class="bar" style="width:' + p.opt.success * 60 + 'px;background:var(--good)"></i></td>' +
        '<td class="' + (up >= 0 ? 'pass' : 'fail') + '">' + (up >= 0 ? '+' : '') + up.toFixed(0) + ' pts</td>' +
        '<td>' + mmss(p.base.wait) + '</td><td>' + mmss(p.opt.wait) + '</td>' +
        '<td>' + Math.round(p.base.total / 60) + ' min</td><td>' + Math.round(p.opt.total / 60) + ' min</td></tr>';
    });
    t.innerHTML = h;
  }
  function renderChart() {
    var svg = $('chart'), W = 420, Hh = 250, L = 40, R = 14, T = 14, B = 44;
    var pts = { base: [], opt: [] };
    cfg.weather.forEach(function (w) {
      pts.base.push(M.monteCarlo(cfg, 'base', state.hub, state.persona, w.id, N, 1).success);
      pts.opt.push(M.monteCarlo(cfg, 'opt', state.hub, state.persona, w.id, N, 1).success);
    });
    function X(i) { return L + i * (W - L - R) / 3; } function Y(v) { return T + (1 - v) * (Hh - T - B); }
    var s = '';
    [0, .25, .5, .75, 1].forEach(function (v) { s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(v) + '" y2="' + Y(v) + '" stroke="#e4d9d4"/><text x="' + (L - 6) + '" y="' + (Y(v) + 4) + '" font-size="10" text-anchor="end" fill="#7a6a6a">' + Math.round(v * 100) + '%</text>'; });
    cfg.weather.forEach(function (w, i) { s += '<text x="' + X(i) + '" y="' + (Hh - 24) + '" font-size="10" text-anchor="middle" fill="' + (i === state.snow ? '#7a1c1c' : '#7a6a6a') + '" font-weight="' + (i === state.snow ? 700 : 400) + '">' + w.name + '</text>'; });
    s += '<line x1="' + X(state.snow) + '" x2="' + X(state.snow) + '" y1="' + T + '" y2="' + (Hh - B) + '" stroke="#7a1c1c" stroke-dasharray="3 3" opacity=".5"/>';
    function line(arr, col) {
      var d = arr.map(function (v, i) { return (i ? 'L' : 'M') + X(i) + ' ' + Y(v); }).join(' ');
      var out = '<path d="' + d + '" fill="none" stroke="' + col + '" stroke-width="2.5"/>';
      arr.forEach(function (v, i) { out += '<circle cx="' + X(i) + '" cy="' + Y(v) + '" r="4" fill="' + col + '"/><text x="' + X(i) + '" y="' + (Y(v) - 8) + '" font-size="10" text-anchor="middle" fill="' + col + '">' + Math.round(v * 100) + '</text>'; });
      return out;
    }
    s += line(pts.base, '#b42318') + line(pts.opt, '#2f7d5b');
    s += '<circle cx="' + (L + 6) + '" cy="' + (Hh - 8) + '" r="4" fill="#b42318"/><text x="' + (L + 14) + '" y="' + (Hh - 4) + '" font-size="10" fill="#2a1a1a">Today</text>' +
      '<circle cx="' + (L + 70) + '" cy="' + (Hh - 8) + '" r="4" fill="#2f7d5b"/><text x="' + (L + 78) + '" y="' + (Hh - 4) + '" font-size="10" fill="#2a1a1a">With the digital twin</text>';
    svg.innerHTML = s;
    $('chartNote').textContent = cfg.personas[state.persona].name + ' at ' + cfg.hubs[state.hub].name + '. Success rate of the planned connection, by weather.';
  }
  function renderBiz() {
    var D = M.DECK, box = $('biz'); box.innerHTML = '';
    box.appendChild(kpi('Investment to prove it', '$' + D.invest + 'M', 'build + pilot, 18 months (deck)'));
    box.appendChild(kpi('Run cost after handover', '$' + D.opexPerYear + 'M / yr', 'pilot routes $' + D.pilotOpexPerYear + 'M / yr (deck)'));
    box.appendChild(kpi('5-year cash', '$' + D.fiveYearCashSaved + 'M saved', 'vs $' + D.fiveYearSpend + 'M spent (deck)'));
    box.appendChild(kpi('Cash ROI', '+' + D.cashRoiPct + '%', 'break-even in year ' + D.breakEvenYear + ' (deck)'));
    box.appendChild(kpi('Rider time value', '$' + D.riderTimeValuePerYear + 'M / yr', 'at $' + D.timeValuePerHour + '/hr, not City cash (deck)'));
  }

  // ---------- controls ----------
  function seg(id, items, current, onPick) {
    var box = $(id); box.innerHTML = '';
    items.forEach(function (it) {
      var b = el('button', it.v === current ? 'on' : '', it.label); b.type = 'button'; b.setAttribute('aria-pressed', it.v === current);
      b.onclick = function () { onPick(it.v); Array.prototype.forEach.call(box.children, function (c) { c.classList.remove('on'); c.setAttribute('aria-pressed', 'false'); }); b.classList.add('on'); b.setAttribute('aria-pressed', 'true'); };
      box.appendChild(b);
    });
  }
  function scenarioChanged() { reset(true); computeSummary(); }

  var SL = [
    { k: 'buffer', label: 'Spare time added to each transfer (s)', min: 30, max: 300, step: 10, get: function () { return cfg.opt.buffer; }, set: function (v) { cfg.opt.buffer = v; } },
    { k: 'bps', label: 'Extra spare time per snow level (s)', min: 0, max: 120, step: 5, get: function () { return cfg.opt.bufferPerSnow; }, set: function (v) { cfg.opt.bufferPerSnow = v; } },
    { k: 'dm', label: 'Bus lateness removed by signal priority + AI arrival prediction', min: 0, max: 90, step: 5, unit: '%', get: function () { return Math.round(cfg.opt.delayMeanCut * 100); }, set: function (v) { cfg.opt.delayMeanCut = v / 100; } },
    { k: 'ds', label: 'Unpredictability of lateness removed', min: 0, max: 90, step: 5, unit: '%', get: function () { return Math.round(cfg.opt.delaySdCut * 100); }, set: function (v) { cfg.opt.delaySdCut = v / 100; } },
    { k: 'cc', label: 'Cancellations avoided (timetable matched to real bus supply)', min: 0, max: 90, step: 5, unit: '%', get: function () { return Math.round(cfg.opt.cancelCut * 100); }, set: function (v) { cfg.opt.cancelCut = v / 100; } },
    { k: 'ns', label: "Nadia's walking speed with her walker (m/s)", min: 0.3, max: 1.0, step: 0.05, get: function () { return cfg.personas.nadia.speed; }, set: function (v) { cfg.personas.nadia.speed = v; } }
  ];
  function buildSliders() {
    var box = $('sliders'); box.innerHTML = '';
    SL.forEach(function (s) {
      var wrap = el('div', 'sl'), lab = el('label'), span = el('span', '', s.label), val = el('b');
      var inp = el('input'); inp.type = 'range'; inp.min = s.min; inp.max = s.max; inp.step = s.step; inp.value = s.get(); inp.id = 'sl_' + s.k;
      lab.htmlFor = inp.id; lab.appendChild(span); lab.appendChild(val);
      function show() { val.textContent = (s.k === 'ns' ? Number(inp.value).toFixed(2) : inp.value) + (s.unit || ''); }
      show();
      inp.oninput = function () { s.set(Number(inp.value)); show(); computeSummary(); reset(true); };
      wrap.appendChild(lab); wrap.appendChild(inp); box.appendChild(wrap);
    });
  }
  function preset(name) {
    var P = {
      pess: { buffer: 90, bps: 30, dm: 25, ds: 15, cc: 20, ns: 0.55 },
      base: { buffer: BASE_CFG.opt.buffer, bps: BASE_CFG.opt.bufferPerSnow, dm: Math.round(BASE_CFG.opt.delayMeanCut * 100), ds: Math.round(BASE_CFG.opt.delaySdCut * 100), cc: Math.round(BASE_CFG.opt.cancelCut * 100), ns: BASE_CFG.personas.nadia.speed },
      opt: { buffer: 150, bps: 60, dm: 70, ds: 45, cc: 55, ns: 0.55 }
    }[name];
    SL.forEach(function (s) { s.set(P[s.k]); });   // set() takes the slider's own unit (percent for dm/ds/cc)
    buildSliders(); computeSummary(); reset(true);
  }

  // ---------- sensitivity (tornado) ----------
  var TORNADO = [
    { k: 'dm', label: 'Bus lateness removed', lo: 0, hi: 90 },
    { k: 'cc', label: 'Cancellations avoided', lo: 0, hi: 90 },
    { k: 'ds', label: 'Lateness spread removed', lo: 0, hi: 90 },
    { k: 'buffer', label: 'Spare time per transfer', lo: 60, hi: 240 },
    { k: 'bps', label: 'Extra spare time per snow level', lo: 0, hi: 90 },
    { k: 'ns', label: "Nadia's walking speed", lo: 0.35, hi: 0.8 }
  ];
  function renderTornado() {
    var rows = TORNADO.map(function (t) {
      var s = SL.filter(function (x) { return x.k === t.k; })[0], keep = s.get(), res = [];
      [t.lo, t.hi].forEach(function (v) { s.set(v); res.push(M.summary(cfg, state.hub, state.snow, 600, 2).avgOpt); });
      s.set(keep);
      return { label: t.label, lo: res[0], hi: res[1], span: Math.abs(res[1] - res[0]), k: t.k };
    }).sort(function (a, b) { return b.span - a.span; });
    var cur = M.summary(cfg, state.hub, state.snow, 600, 2).avgOpt, base = M.summary(cfg, state.hub, state.snow, 600, 2).avgBase;
    var L = 210, W = 640, R = 120, x0 = L, x1 = W - R, svg = '';
    function X(v) { return x0 + v * (x1 - x0); }
    svg += '<line x1="' + X(cur) + '" x2="' + X(cur) + '" y1="8" y2="205" stroke="#7a1c1c" stroke-width="2"/>' +
      '<text x="' + X(cur) + '" y="222" font-size="11" text-anchor="middle" fill="#7a1c1c">current plan ' + pc(cur) + '</text>' +
      '<line x1="' + X(base) + '" x2="' + X(base) + '" y1="8" y2="205" stroke="#b42318" stroke-dasharray="4 3"/>' +
      '<text x="' + X(base) + '" y="222" font-size="11" text-anchor="middle" fill="#b42318">today ' + pc(base) + '</text>';
    rows.forEach(function (r, i) {
      var y = 14 + i * 31, a = Math.min(r.lo, r.hi), b = Math.max(r.lo, r.hi);
      svg += '<text x="' + (L - 8) + '" y="' + (y + 14) + '" font-size="12" text-anchor="end" fill="#2a1a1a">' + r.label + '</text>' +
        '<rect x="' + X(a) + '" y="' + y + '" width="' + Math.max(2, X(b) - X(a)) + '" height="20" rx="4" fill="#d9a5a5"/>' +
        '<text x="' + (X(b) + 6) + '" y="' + (y + 14) + '" font-size="11" fill="#7a6a6a">' + Math.round(a * 100) + '% to ' + Math.round(b * 100) + '%</text>';
    });
    $('tornado').innerHTML = svg;
    $('tornadoNote').textContent = 'Each bar sweeps one assumption across its plausible range, others held at the current sliders (' + cfg.hubs[state.hub].name + ', ' + cfg.weather[state.snow].name + '). Biggest bar = what we must validate first with real OC Transpo data in months 0-9.';
  }

  // ---------- judge Q&A ----------
  function renderQA() {
    var D = M.DECK, box = $('qa'); box.innerHTML = '';
    function q(title, body, btn, fn) {
      var d = el('div', 'q'); d.appendChild(el('h4', '', title)); var p = el('p', '', body); d.appendChild(p);
      if (btn) { var b = el('button', 'btn ghost', btn); b.type = 'button'; b.onclick = fn; d.appendChild(b); }
      box.appendChild(d);
    }
    var worse = sum && !sum.noOneWorse;
    q('What if the twin only delivers half the gain?',
      'The pessimistic preset cuts lateness, cancellation and buffer gains roughly in half. In our model success still beats today in every weather level and no rider is worse off. A minimum transfer time of today\'s 6 minutes protects fast walkers. We found this by testing, and it is now a regression check.',
      'Show the pessimistic case', function () { preset('pess'); go('kpis'); });
    q('Does helping Nadia hurt other riders?',
      'Not in the simulation: the table shows every rider. Nadia gains most, because the transfer time is sized to her real speed (about 0.55 m/s with a walker), while Amir and Sarah keep at least today\'s 6-minute gap. Real life also has crowding and shared platforms that the MVP does not model.',
      'Show every rider', function () { go('tbl'); });
    q('Why not just buy more buses or build more rail?',
      'Our deck scores each option on impact, cost, feasibility, equity and time: simulation 4.25 out of 5 vs current work 3.45 and 500 more buses 2.20. Only ' + D.buses.available + ' of ' + D.buses.scheduled + ' scheduled buses are available, so part of the problem is a timetable built on supply we do not have. More capacity does not fix a timetable that does not match the trains.',
      null);
    q('Your data is dummy. Why trust it?',
      'You should not trust the numbers yet, and the page says so. The MVP proves the method and shows how sensitive the result is (see the sensitivity chart). Months 0-3 secure data (GTFS Realtime, tap-on/tap-off, GeoOttawa winter layers) and baselines; the month-9 gate requires the model to be within 10% of real run times before any live change.',
      'Show what matters most', function () { go('tornado'); });
    q('What are the limits of this prototype?',
      'One transfer at a time. No crowding, no road traffic effects, no riders who ignore the plan, no fare or revenue effects. Tap-off data raises privacy questions, so it is anonymized and incentive-based and only a minority of riders need to opt in. Quantum optimization is a later option, not part of the MVP.',
      null);
    q('Is time saved a City cash saving?',
      'No. Our cash ROI (+' + D.cashRoiPct + '%, break-even year ' + D.breakEvenYear + ') counts only City cash: lower overtime, cut low-value service, saved bus hours and reliable fare readers. The $' + D.riderTimeValuePerYear + 'M per year of rider time (at $' + D.timeValuePerHour + '/hr) is shown separately as a rider benefit.',
      'Show business case', function () { go('biz'); });
    q('What do we decide at month 18?',
      'Expand, modify or stop, using the baseline we set in months 0-3 on Routes 98 and 99 and two comparison routes. Thresholds from the deck: transfer success up 15 points, winter gap cut in half, run times within 10%, and no persona worse off.',
      'Back to the top', function () { window.scrollTo({ top: 0, behavior: 'smooth' }); });
  }

  // ---------- guided demo (about 75 s) ----------
  var demo = { on: false, i: 0, timer: null, tick: null };
  function go(id) { var e = $(id); if (e) e.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
  function setScenario(hub, persona, snow) {
    state.hub = hub; state.persona = persona; state.snow = snow;
    ['hubSeg', 'personaSeg', 'weatherSeg'].forEach(function (id, n) {
      var want = [hub, persona, snow][n], keys = n === 0 ? Object.keys(cfg.hubs) : n === 1 ? Object.keys(cfg.personas) : cfg.weather.map(function (w) { return w.id; });
      Array.prototype.forEach.call($(id).children, function (b, j) { b.classList.toggle('on', keys[j] === want); });
    });
    state.mode = 'story'; reset(true); computeSummary();
  }
  function mapApi() { return window.OttawaMapApi || { setLayer: function () {}, setPlan: function () {}, pick: function () {}, focus: function () {}, resetView: function () {} }; }
  var STEPS = [
    { d: 10, cap: function () { return 'The real Ottawa network: Routes 98 and 99 feed the O-Train. Today, in heavy snow, the red halos show how many transfers miss the train.'; },
      run: function () { preset('base'); setScenario('hurdman', 'nadia', 2); mapApi().setSeason('winter', 'pm'); mapApi().setPlan('base'); mapApi().setLayer('snowclr', true); mapApi().resetView(); go('planner'); } },
    { d: 10, cap: function () { var o = mapApi().optimize ? mapApi().optimize() : null; return 'Now the twin syncs buses to trains and reshapes the route to winter demand: ' + (o ? o.best.label.toLowerCase() + ', ' + Math.round(o.best.perBusHour * 10) / 10 + ' riders per bus-hour vs ' + Math.round(o.current.perBusHour * 10) / 10 + ' today.' : 'tested before it reaches the street.'); },
      run: function () { mapApi().setLayer('snowclr', false); mapApi().setPlan('rr'); go('planner'); } },
    { d: 8, cap: function () { return 'Same route in fall at the morning peak: classes are running, so the best shape changes. Every season gets the route that fits its demand.'; },
      run: function () { mapApi().setSeason('fall', 'am'); go('rrOpt'); } },
    { d: 11, cap: function () { return "Meet Nadia. Her app says 6 minutes to change from the bus to the train. With a walker and snow on the path, she needs more."; },
      run: function () { preset('base'); mapApi().setSeason('winter', 'am'); setScenario('hurdman', 'nadia', 1); state.speed = 45; go('cBase'); } },
    { d: 8, cap: function () { return "Today's plan: the bus runs, the train runs, and the trip still fails. The train leaves " + mmss(runs.base.wait) + " before she could have boarded it."; },
      run: function () { state.t = tMax; state.playing = false; render(); } },
    { d: 10, cap: function () { return "Same day with the digital twin: the bus is timed to the train and the transfer is sized to Nadia's walking speed. She makes it."; },
      run: function () { state.t = T_MIN; state.playing = true; $('playBtn').textContent = 'Pause'; state.speed = 45; go('cOpt'); } },
    { d: 9, cap: function () { return 'Not one lucky day. Over ' + N.toLocaleString() + ' simulated days, transfer success goes from ' + pc(sum.avgBase) + ' to ' + pc(sum.avgOpt) + ' in this weather. Nadia gains the most: ' + pc(sum.personas.nadia.base.success) + ' to ' + pc(sum.personas.nadia.opt.success) + '.'; },
      run: function () { go('kpis'); } },
    { d: 10, cap: function () { return 'Stress test: as the weather gets worse, today\'s plan collapses while the twin\'s plan degrades gracefully. That is why we simulate before we launch.'; },
      run: function () { setScenario('hurdman', 'nadia', 2); go('chart'); } },
    { d: 11, cap: function () { return 'We test our own assumptions. If the twin delivers only about half the gain we expect, success is still ' + pc(sum.avgOpt) + ' vs ' + pc(sum.avgBase) + ' today, and no rider is worse off: ' + (sum.noOneWorse ? 'true' : 'not true here') + '.'; },
      run: function () { preset('pess'); go('sliders'); } },
    { d: 10, cap: function () { return '$4.1M to prove it, $1.8M a year to run. 5-year cash saved $13.2M vs $10.8M spent: +21% ROI, break-even in year 4. Time saved for riders is extra, and not City cash.'; },
      run: function () { preset('base'); go('biz'); } },
    { d: 6, cap: function () { return 'Simulate first, launch second. Pilot Routes 98 and 99, decide at month 18.'; },
      run: function () { mapApi().setPlan('rr'); window.scrollTo({ top: 0, behavior: 'smooth' }); } }
  ];
  function demoShow() {
    var s = STEPS[demo.i];
    s.run();
    $('demoStep').textContent = (demo.i + 1) + ' / ' + STEPS.length;
    $('demoCap').textContent = s.cap();
    var p = $('demoProg'); p.style.transition = 'none'; p.style.width = '0'; void p.offsetWidth;
    p.style.transition = 'width ' + s.d + 's linear'; p.style.width = '100%';
    clearTimeout(demo.timer);
    demo.timer = setTimeout(demoNext, s.d * 1000);
  }
  function demoNext() { if (!demo.on) return; if (demo.i >= STEPS.length - 1) return demoStop(); demo.i++; demoShow(); }
  function demoStart() { demo.on = true; demo.i = 0; $('demoBar').classList.add('on'); document.body.style.paddingBottom = '110px'; demoShow(); }
  function demoStop() { demo.on = false; clearTimeout(demo.timer); $('demoBar').classList.remove('on'); document.body.style.paddingBottom = ''; }

  function init() {
    panels = [new Panel('cBase', 'base', 'baseMsg', 'baseMeta', 'baseApp'), new Panel('cOpt', 'opt', 'optMsg', 'optMeta', 'optApp')];
    seg('hubSeg', Object.keys(cfg.hubs).map(function (k) { return { v: k, label: cfg.hubs[k].name + ' (' + cfg.hubs[k].bus.replace('Route ', 'R') + ' to ' + cfg.hubs[k].train + ')' }; }), state.hub, function (v) { state.hub = v; scenarioChanged(); });
    seg('personaSeg', Object.keys(cfg.personas).map(function (k) { return { v: k, label: cfg.personas[k].name }; }), state.persona, function (v) { state.persona = v; scenarioChanged(); });
    seg('weatherSeg', cfg.weather.map(function (w) { return { v: w.id, label: w.name }; }), state.snow, function (v) { state.snow = v; scenarioChanged(); });
    seg('speedSeg', [{ v: 10, label: '10x' }, { v: 30, label: '30x' }, { v: 90, label: '90x' }], state.speed, function (v) { state.speed = v; });
    $('playBtn').onclick = function () {
      if (state.t >= tMax) { state.t = T_MIN; }
      state.playing = !state.playing; this.textContent = state.playing ? 'Pause' : 'Play';
    };
    $('restartBtn').onclick = function () { state.t = T_MIN; state.playing = true; $('playBtn').textContent = 'Pause'; render(); };
    $('badDayBtn').onclick = function () { state.mode = 'story'; state.seed += 1; reset(true); };
    $('randomDayBtn').onclick = function () { state.mode = 'random'; state.seed += 1; reset(true); state.mode = 'story'; };
    $('scrub').oninput = function () { state.playing = false; $('playBtn').textContent = 'Play'; state.t = T_MIN + (this.value / 1000) * (tMax - T_MIN); render(); };
    document.querySelectorAll('[data-preset]').forEach(function (b) { b.onclick = function () { preset(b.getAttribute('data-preset')); }; });
    $('demoBtn').onclick = demoStart; $('demoNext').onclick = demoNext; $('demoExit').onclick = demoStop;
    document.addEventListener('keydown', function (e) {
      if (!demo.on) return;
      if (e.key === 'Escape') demoStop();
      else if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); demoNext(); }
      else if (e.key === 'ArrowLeft' && demo.i > 0) { demo.i--; demoShow(); }
    });
    buildSliders();
    reset(true);
    computeSummary();
    var last = performance.now();
    function loop(now) {
      var dt = Math.min(0.1, (now - last) / 1000); last = now;
      if (state.playing) {
        state.t += dt * state.speed;
        if (state.t >= tMax) { state.t = tMax; state.playing = false; $('playBtn').textContent = 'Replay'; }
        render();
      }
      requestAnimationFrame(loop);
    }
    requestAnimationFrame(loop);
    window.__mvp = { state: state, get runs() { return runs; }, get sum() { return sum; }, cfg: cfg };
    // public hooks for the map planner (map.js)
    window.OttawaApp = {
      onUpdate: function (fn) { listeners.push(fn); if (sum) fn(snapshot()); },
      setScenario: function (hub, persona, snow) { setScenario(hub, persona, snow); },
      state: state, snapshot: snapshot, preset: preset, go: go,
      get demoOn() { return demo.on; }
    };
    if (window.OttawaMap) window.OttawaMap.boot();
  }
  init();
})();
