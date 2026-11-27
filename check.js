// Quick sanity check of the model: node check.js
const M = require('./model.js');
const cfg = M.CONFIG;
const N = 3000;
let bad = 0;
function expect(cond, msg) { if (!cond) { bad++; console.log('FAIL:', msg); } }

for (const hub of Object.keys(cfg.hubs)) {
  console.log('\n=== ' + cfg.hubs[hub].name + ' ===');
  for (const w of cfg.weather) {
    const s = M.summary(cfg, hub, w.id, N, 1);
    const line = Object.keys(s.personas).map(k => {
      const p = s.personas[k];
      return k + ' ' + (p.base.success * 100).toFixed(0) + '->' + (p.opt.success * 100).toFixed(0) + '%';
    }).join(' | ');
    console.log(w.name.padEnd(11), line, ' avg uplift', s.upliftPts.toFixed(1), 'pts', s.noOneWorse ? '' : '(someone worse off!)');
    expect(s.noOneWorse, hub + ' ' + w.name + ': a persona is worse off');
    expect(s.upliftPts >= 0, hub + ' ' + w.name + ': optimised not better');
  }
  const g = M.winterGap(cfg, hub, N, 1);
  console.log('winter gap base', g.base.toFixed(1), 'opt', g.opt.toFixed(1), 'cut', g.cutPct.toFixed(0) + '%');
  expect(g.cutPct >= 50, hub + ': winter gap cut should be >= 50% (deck target)');
}
// pessimistic preset: twin delivers about half the gain, still nobody worse off
const pc = M.clone(cfg); Object.assign(pc.opt, { buffer: 90, bufferPerSnow: 30, delayMeanCut: 0.25, delaySdCut: 0.15, cancelCut: 0.2 });
for (const hub of Object.keys(cfg.hubs)) for (const w of cfg.weather) {
  const s = M.summary(pc, hub, w.id, N, 1);
  console.log('pess', hub, w.name, s.avgBase.toFixed(2), '->', s.avgOpt.toFixed(2), s.noOneWorse ? '' : 'WORSE OFF');
  expect(s.noOneWorse, 'pessimistic ' + hub + ' ' + w.name + ': a persona is worse off');
}
// determinism
const a = M.monteCarlo(cfg, 'opt', 'hurdman', 'nadia', 2, 500, 3).success;
const b = M.monteCarlo(cfg, 'opt', 'hurdman', 'nadia', 2, 500, 3).success;
expect(a === b, 'monte carlo is not deterministic');
// reroute optimizer: best never scores worse than today's route; season changes the pick; deterministic
const RR = require('./reroute.js');
const picks = new Set();
for (const rk of ['r98', 'r99']) for (const se of RR.SEASONS) for (const pe of RR.PERIODS) {
  const o = RR.optimize(rk, se.id, pe.id, { pTransfer: 0.8 });
  expect(o.best.J <= o.current.J + 1e-6, rk + ' ' + se.id + ' ' + pe.id + ': best scores worse than today');
  if (rk === 'r98' && pe.id === 'am') picks.add(o.best.label);
}
console.log('\nRoute 98 AM best variant by season:', [...picks].join(' | '));
expect(picks.size > 1, 'season should change the best route variant');
expect(RR.optimize('r98', 'fall', 'am').best.J === RR.optimize('r98', 'fall', 'am').best.J, 'optimizer not deterministic');
console.log(bad ? '\n' + bad + ' check(s) failed' : '\nAll checks passed');
process.exit(bad ? 1 : 0);
