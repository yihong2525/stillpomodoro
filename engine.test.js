// Run: node engine.test.js ../still/index.html
const fs = require('fs'), assert = require('assert');
const html = fs.readFileSync(process.argv[2], 'utf8');
const src = html.split('<!-- ENGINE:START -->')[1].split('<!-- ENGINE:END -->')[0].replace(/<\/?script>/g, '');
const StillEngine = new Function(src + '; return StillEngine;')();

const MIN = 60000;
function rig(seed) {
  let t = new Date(2026, 10, 25, 9, 0, 0).getTime();
  const data = seed ? JSON.parse(JSON.stringify(seed)) : {};
  const store = { get: k => (k in data ? JSON.parse(JSON.stringify(data[k])) : null), set: (k, v) => { data[k] = JSON.parse(JSON.stringify(v)); } };
  const clock = { now: () => t, adv: ms => { t += ms; } };
  const E = StillEngine.create({ now: clock.now, store });
  return { E, clock, data, store, reopen: () => StillEngine.create({ now: clock.now, store }) };
}
const tests = [];
const test = (n, f) => tests.push([n, f]);
const runFull = (E, clock) => { E.start(); clock.adv(E.timer.duration); return E.sync(); };

test('1a start counts down from 25:00 using timestamps', () => {
  const { E, clock } = rig();
  assert.equal(E.timer.status, 'idle'); assert.equal(E.remaining(), 25 * MIN);
  E.start(); assert.equal(E.timer.status, 'running');
  clock.adv(61_500); assert.equal(E.remaining(), 25 * MIN - 61_500);
});
test('1b pause freezes remaining, resume continues from it', () => {
  const { E, clock } = rig();
  E.start(); clock.adv(5 * MIN); E.pause();
  assert.equal(E.timer.status, 'paused'); assert.equal(E.remaining(), 20 * MIN);
  clock.adv(60 * MIN); assert.equal(E.remaining(), 20 * MIN); assert.equal(E.sync(), null);
  E.start(); assert.equal(E.timer.status, 'running'); clock.adv(19 * MIN); assert.equal(E.remaining(), 1 * MIN);
  clock.adv(MIN); const d = E.sync(); assert.equal(d.phase, 'focus'); assert.equal(E.history.length, 1);
});
test('1c reset restores full duration and does not count', () => {
  const { E, clock } = rig();
  E.start(); clock.adv(24 * MIN); E.reset();
  assert.equal(E.timer.status, 'idle'); assert.equal(E.timer.phase, 'focus'); assert.equal(E.remaining(), 25 * MIN);
  clock.adv(10 * MIN); assert.equal(E.sync(), null); assert.equal(E.history.length, 0);
});
test('1d reset while paused does not count', () => {
  const { E, clock } = rig();
  E.start(); clock.adv(10 * MIN); E.pause(); E.reset(); assert.equal(E.history.length, 0); assert.equal(E.remaining(), 25 * MIN);
});
test('1e skip moves to next session and does not count unfinished focus', () => {
  const { E, clock } = rig();
  E.start(); clock.adv(24 * MIN + 59_000); E.skip();
  assert.equal(E.history.length, 0); assert.equal(E.timer.phase, 'short'); assert.equal(E.timer.status, 'idle');
  E.skip(); assert.equal(E.timer.phase, 'focus'); assert.equal(E.timer.round, 2);
});
test('1f skip pressed after time already ran out records the completed session once', () => {
  const { E, clock } = rig();
  E.start(); clock.adv(26 * MIN); E.skip();
  assert.equal(E.history.length, 1); assert.equal(E.timer.phase, 'short'); assert.equal(E.timer.status, 'idle');
});
test('2 custom durations apply to subsequent sessions (and an idle one), not the running one', () => {
  const { E, clock } = rig();
  E.start(); clock.adv(MIN);
  E.setSettings({ focus: 50, short: 10 });
  assert.equal(E.timer.duration, 25 * MIN, 'running session unchanged');
  clock.adv(24 * MIN); E.sync();
  assert.equal(E.timer.phase, 'short'); assert.equal(E.timer.duration, 10 * MIN);
  assert.equal(E.history[0].duration, 25 * MIN);
  E.setSettings({ short: 7 }); assert.equal(E.remaining(), 7 * MIN, 'idle session picks up change');
  runFull(E, clock); assert.equal(E.timer.duration, 50 * MIN);
  E.setSettings({ focus: 0 }); assert.equal(E.settings.focus, 1, 'clamped to min');
  E.setSettings({ focus: 'abc' }); assert.equal(E.settings.focus, 25, 'garbage falls back to default');
  E.setSettings({ focus: 999 }); assert.equal(E.settings.focus, 120, 'clamped to max');
});
test('3+4 default sequence F S F S F S F L, then repeats', () => {
  const { E, clock } = rig();
  const seen = [];
  for (let i = 0; i < 16; i++) { seen.push(E.timer.phase[0].toUpperCase() + E.timer.duration / MIN + '#' + E.timer.round); runFull(E, clock); }
  assert.deepEqual(seen, ['F25#1', 'S5#1', 'F25#2', 'S5#2', 'F25#3', 'S5#3', 'F25#4', 'L15#4', 'F25#1', 'S5#1', 'F25#2', 'S5#2', 'F25#3', 'S5#3', 'F25#4', 'L15#4']);
  assert.equal(E.history.length, 8);
});
test('4 long break after configured count (3 and 1)', () => {
  let { E, clock } = rig();
  E.setSettings({ rounds: 3 });
  const seen = []; for (let i = 0; i < 7; i++) { seen.push(E.timer.phase); runFull(E, clock); }
  assert.deepEqual(seen, ['focus', 'short', 'focus', 'short', 'focus', 'long', 'focus']);
  ({ E, clock } = rig()); E.setSettings({ rounds: 1 });
  const s2 = []; for (let i = 0; i < 4; i++) { s2.push(E.timer.phase); runFull(E, clock); }
  assert.deepEqual(s2, ['focus', 'long', 'focus', 'long']);
});
test('4 lowering the cycle mid-way clamps the session number', () => {
  const { E, clock } = rig();
  for (let i = 0; i < 4; i++) runFull(E, clock); // now focus #3
  assert.equal(E.timer.round, 3);
  E.setSettings({ rounds: 2 }); assert.equal(E.timer.round, 2);
  runFull(E, clock); assert.equal(E.timer.phase, 'long');
});
test('5 sessions never start automatically, even after long gaps or reopening', () => {
  const { E, clock, reopen } = rig();
  E.start(); clock.adv(25 * MIN); E.sync();
  assert.equal(E.timer.phase, 'short'); assert.equal(E.timer.status, 'idle');
  clock.adv(3 * 60 * MIN); assert.equal(E.sync(), null); assert.equal(E.remaining(), 5 * MIN);
  const E2 = reopen(); assert.equal(E2.timer.status, 'idle'); assert.equal(E2.remaining(), 5 * MIN);
  // phone locked for hours during focus: completes once, the break waits
  E2.skip(); E2.start(); clock.adv(5 * 60 * MIN);
  const E3 = reopen(); const d = E3.sync();
  assert.equal(d.phase, 'focus'); assert.equal(E3.timer.status, 'idle'); assert.equal(E3.timer.phase, 'short');
  assert.equal(E3.remaining(), 5 * MIN);
});
test('5 pressing Start on an already-expired session completes it but does not start the next', () => {
  const { E, clock } = rig();
  E.start(); clock.adv(30 * MIN); E.start();
  assert.equal(E.timer.phase, 'short'); assert.equal(E.timer.status, 'idle'); assert.equal(E.history.length, 1);
});
test('6 completed focus recorded exactly once across refreshes, tabs and crashes', () => {
  const { E, clock, store, data, reopen } = rig();
  E.start(); clock.adv(25 * MIN);
  // two tabs open on the same storage both notice completion
  const tabB = reopen();
  E.sync(); tabB.sync();
  assert.equal(JSON.parse(JSON.stringify(data.history)).length, 1);
  // crash after history write but before timer write
  const r = rig(); r.E.start(); r.clock.adv(25 * MIN);
  const realSet = r.store.set; const timerBefore = JSON.parse(JSON.stringify(r.data.timer));
  r.E.sync(); r.data.timer = timerBefore; // simulate timer write lost
  const again = r.reopen(); again.sync();
  assert.equal(again.history.length, 1); assert.equal(again.timer.phase, 'short');
  // refreshes after completion
  for (let i = 0; i < 5; i++) { const x = reopen(); x.sync(); }
  assert.equal(reopen().history.length, 1);
  // breaks are not recorded as focus
  const b = reopen(); b.start(); clock.adv(5 * MIN); b.sync(); assert.equal(b.history.length, 1);
});
test('6 completion is stamped at the real end time, not when the app was reopened', () => {
  const { E, clock, reopen } = rig();
  E.setTask('Write report'); E.start(); const endAt = E.timer.endAt; clock.adv(8 * 60 * MIN);
  const x = reopen(); x.sync();
  assert.equal(x.history[0].end, endAt); assert.equal(x.history[0].task, 'Write report');
});
test('persist: refresh mid-session keeps the countdown, paused stays paused', () => {
  const { E, clock, reopen } = rig();
  E.start(); clock.adv(7 * MIN);
  let x = reopen(); assert.equal(x.timer.status, 'running'); assert.equal(x.remaining(), 18 * MIN);
  x.pause(); clock.adv(30 * MIN); x = reopen(); assert.equal(x.timer.status, 'paused'); assert.equal(x.remaining(), 18 * MIN);
  x.setTask('  Draft   chapter 3 '); assert.equal(reopen().task, 'Draft chapter 3');
  x.setSettings({ goal: 90 }); assert.equal(reopen().settings.goal, 90);
});
test('persist: corrupt storage falls back safely', () => {
  const { E } = rig({ timer: { phase: 'nope' }, settings: { focus: -5, rounds: 'x' }, history: [{ bad: 1 }, null], task: 4 });
  assert.equal(E.timer.phase, 'focus'); assert.equal(E.settings.focus, 1); assert.equal(E.settings.rounds, 4);
  assert.equal(E.history.length, 0); assert.equal(E.task, '');
});
test('animation setting defaults on, persists, survives bad values', () => {
  const { E, reopen } = rig();
  assert.equal(E.settings.gif, true);
  E.setSettings({ gif: false }); assert.equal(reopen().settings.gif, false);
  E.setSettings({ gif: 'yes' }); assert.equal(E.settings.gif, true);
});
test('stats: daily and weekly use local dates, from history only', () => {
  const S = StillEngine.stats;
  const at = (d, h) => new Date(2026, 10, d, h, 0).getTime(); // Nov 2026: 23 Mon .. 29 Sun
  const H = [
    { id: 'a', end: at(25, 23) + 59 * MIN, duration: 25 * MIN },
    { id: 'b', end: at(25, 0) + MIN, duration: 25 * MIN },
    { id: 'c', end: at(24, 23) + 59 * MIN, duration: 50 * MIN },
    { id: 'd', end: at(23, 9), duration: 25 * MIN },
    { id: 'e', end: at(22, 9), duration: 25 * MIN } // previous week (Sunday)
  ];
  const s = S(H, at(25, 12), 120);
  assert.equal(s.today.count, 2); assert.equal(s.today.ms, 50 * MIN);
  assert.equal(s.todayIdx, 2);
  assert.deepEqual(s.days.map(d => d.ms / MIN), [25, 50, 50, 0, 0, 0, 0]);
  assert.equal(s.weekMs, 125 * MIN); assert.equal(Math.round(s.avgMs / MIN * 100) / 100, 41.67);
  const sun = S(H, at(29, 20), 120); assert.equal(sun.todayIdx, 6); assert.equal(sun.today.count, 0);
});

test('overtime: off by default, persists, survives bad values', () => {
  const { E, reopen } = rig();
  assert.equal(E.settings.overtime, false);
  E.setSettings({ overtime: true }); assert.equal(reopen().settings.overtime, true);
  E.setSettings({ overtime: 'yes' }); assert.equal(E.settings.overtime, false);
});
test('overtime: focus keeps counting up past zero instead of ending', () => {
  const { E, clock, reopen } = rig();
  E.setSettings({ overtime: true });
  E.start(); clock.adv(25 * MIN);
  assert.equal(E.sync(), null); assert.equal(E.timer.status, 'running'); assert.equal(E.timer.phase, 'focus');
  assert.equal(E.inOvertime(), true); assert.equal(E.remaining(), 0);
  clock.adv(3 * MIN + 12_000); assert.equal(E.over(), 3 * MIN + 12_000);
  assert.equal(E.history.length, 0, 'not recorded until finished');
  const x = reopen(); assert.equal(x.sync(), null); assert.equal(x.inOvertime(), true); assert.equal(x.over(), 3 * MIN + 12_000);
});
test('overtime: the time-up alert fires exactly once, even across reloads', () => {
  const { E, clock, reopen } = rig();
  E.setSettings({ overtime: true });
  E.start(); clock.adv(24 * MIN); assert.equal(E.takeOvertimeAlert(), null, 'not before the end');
  const endAt = E.timer.endAt; clock.adv(MIN);
  assert.deepEqual(E.takeOvertimeAlert(), { at: endAt });
  assert.equal(E.takeOvertimeAlert(), null);
  assert.equal(reopen().takeOvertimeAlert(), null);
});
test('overtime: finish records planned plus extra time, ends now, and the break waits', () => {
  const { E, clock } = rig();
  E.setSettings({ overtime: true }); E.setTask('Essay');
  E.start(); clock.adv(5 * MIN); E.pause(); clock.adv(10 * MIN); E.start(); // pauses don't count
  clock.adv(20 * MIN + 7 * MIN);
  const d = E.finish();
  assert.equal(d.phase, 'focus'); assert.equal(d.recorded, true);
  assert.equal(E.history.length, 1);
  const h = E.history[0];
  assert.equal(h.duration, 32 * MIN); assert.equal(h.overtime, 7 * MIN); assert.equal(h.end, E.timer.ended.at); assert.equal(h.task, 'Essay');
  assert.equal(E.timer.phase, 'short'); assert.equal(E.timer.status, 'idle'); assert.equal(E.timer.ended.overtime, 7 * MIN);
  assert.equal(E.finish(), null, 'nothing to finish on an idle break');
  const s = StillEngine.stats(E.history, h.end, 120); assert.equal(s.today.ms, 32 * MIN, 'overtime counts in stats');
});
test('overtime: skip and reset during overtime keep the work, pause does nothing', () => {
  for (const act of ['skip', 'reset']) {
    const { E, clock } = rig(); E.setSettings({ overtime: true });
    E.start(); clock.adv(29 * MIN);
    E.pause(); assert.equal(E.timer.status, 'running'); assert.equal(E.inOvertime(), true);
    E[act]();
    assert.equal(E.history.length, 1, act); assert.equal(E.history[0].duration, 29 * MIN, act);
    assert.equal(E.timer.phase, 'short', act); assert.equal(E.timer.status, 'idle', act);
  }
});
test('overtime: a forgotten timer stops after an hour over', () => {
  const { E, clock, reopen } = rig();
  E.setSettings({ overtime: true });
  E.start(); const endAt = E.timer.endAt; clock.adv(8 * 60 * MIN);
  const x = reopen(); const d = x.sync();
  assert.equal(d.phase, 'focus'); assert.equal(x.history[0].duration, 85 * MIN); assert.equal(x.history[0].end, endAt + 60 * MIN);
  assert.equal(x.timer.phase, 'short'); assert.equal(x.timer.status, 'idle');
});
test('overtime: turning it off mid-overtime ends the session, keeping the extra so far', () => {
  const { E, clock } = rig();
  E.setSettings({ overtime: true }); E.start(); clock.adv(25 * MIN); E.takeOvertimeAlert(); clock.adv(4 * MIN);
  E.setSettings({ overtime: false });
  const d = E.sync(); assert.equal(d.phase, 'focus'); assert.equal(E.history[0].duration, 29 * MIN);
});
test('overtime: breaks still end on time, and with it off focus ends exactly at zero', () => {
  let { E, clock } = rig(); E.setSettings({ overtime: true });
  E.skip(); E.start(); const endAt = E.timer.endAt; clock.adv(9 * MIN);
  const d = E.sync(); assert.equal(d.phase, 'short'); assert.equal(d.at, endAt); assert.equal(E.timer.phase, 'focus');
  ({ E, clock } = rig());
  E.start(); clock.adv(40 * MIN); E.sync();
  assert.equal(E.history[0].duration, 25 * MIN); assert.equal(E.history[0].overtime, undefined);
});
test('heatmap: whole weeks ending this week, levels follow the daily goal', () => {
  const H = StillEngine.heatmap;
  const at = (m, d, h) => new Date(2026, m, d, h, 0).getTime();
  const now = at(10, 25, 12); // Wed 25 Nov 2026
  const g = H([], now, 120);
  assert.equal(g.weeks, 53); assert.equal(g.days.length, 53 * 7);
  assert.equal(g.days[0].date.getDay(), 1, 'starts on a Monday');
  assert.equal(g.days[g.todayIdx].key, StillEngine.dayKey(now)); assert.equal(g.todayIdx, 52 * 7 + 2);
  assert.equal(g.days.filter(d => d.future).length, 4, 'Thu..Sun ahead');
  const hist = [
    { id: 'a', end: at(10, 25, 9), duration: 20 * MIN },  // today 20m -> under 25% of 2h
    { id: 'b', end: at(10, 24, 9), duration: 45 * MIN },  // 45m -> under 50%
    { id: 'c', end: at(10, 23, 9), duration: 90 * MIN },  // 90m -> under 100%
    { id: 'd', end: at(10, 22, 9), duration: 60 * MIN }, { id: 'e', end: at(10, 22, 20), duration: 70 * MIN }, // 130m -> goal met
    { id: 'f', end: at(10, 19, 9), duration: 25 * MIN },  // gap on the 20th and 21st
    { id: 'g', end: new Date(2025, 0, 5, 9).getTime(), duration: 25 * MIN } // before the grid: ignored
  ];
  const s = H(hist, now, 120), byKey = k => s.days.find(d => d.key === k);
  assert.deepEqual([25, 24, 23, 22, 21].map(d => byKey('2026-11-' + d).level), [1, 2, 3, 4, 0]);
  assert.equal(byKey('2026-11-22').ms, 130 * MIN);
  assert.equal(s.totalMs, 310 * MIN); assert.equal(s.activeDays, 5);
  assert.equal(s.streak, 4); assert.equal(s.longest, 4);
  assert.deepEqual([0, 1, 29, 30, 59, 60, 119, 120, 500].map(m => StillEngine.level(m * MIN, 120 * MIN)), [0, 1, 1, 2, 2, 3, 3, 4, 4]);
});
test('heatmap: streak survives a today with nothing yet, breaks after a missed day', () => {
  const H = StillEngine.heatmap;
  const at = (d, h) => new Date(2026, 10, d, h, 0).getTime();
  const hist = [{ id: 'a', end: at(23, 9), duration: MIN }, { id: 'b', end: at(24, 9), duration: MIN }];
  assert.equal(H(hist, at(25, 8), 120).streak, 2, 'today empty so far');
  assert.equal(H(hist, at(26, 8), 120).streak, 0, 'missed yesterday');
  assert.equal(H(hist, at(26, 8), 120).longest, 2);
});

test('stay awake: off by default, persists, survives bad values', () => {
  const { E, reopen } = rig();
  assert.equal(E.settings.awake, false);
  E.setSettings({ awake: true }); assert.equal(reopen().settings.awake, true);
  E.setSettings({ awake: 'yes' }); assert.equal(E.settings.awake, false);
});
test('stay awake: wanted only while a focus session is running, overtime included', () => {
  const { E, clock } = rig();
  E.start(); assert.equal(E.wantsAwake(), false, 'setting off');
  E.setSettings({ awake: true, overtime: true }); assert.equal(E.wantsAwake(), true);
  E.pause(); assert.equal(E.wantsAwake(), false, 'paused');
  E.start(); clock.adv(26 * MIN); assert.equal(E.wantsAwake(), true, 'overtime');
  E.finish(); E.start(); assert.equal(E.timer.phase, 'short'); assert.equal(E.wantsAwake(), false, 'break');
});
test('backup: a fresh device gets the history and settings back', () => {
  const a = rig(); a.E.setTask('Essay'); a.E.setSettings({ focus: 50, goal: 90, awake: true });
  runFull(a.E, a.clock);
  const text = JSON.stringify(a.E.exportData());
  const b = rig(); b.clock.adv(60 * MIN);
  const p = b.E.readBackup(text);
  assert.equal(p.total, 1); assert.equal(p.added, 1); assert.equal(p.savedAt, a.clock.now());
  assert.equal(b.E.history.length, 0, 'reading alone changes nothing');
  assert.equal(b.E.restore(p), 1);
  const x = b.reopen();
  assert.deepEqual(x.history, a.E.history);
  assert.equal(x.settings.focus, 50); assert.equal(x.settings.goal, 90); assert.equal(x.settings.awake, true);
});
test('backup: restoring adds missing sessions in order, keeps existing ones, never doubles', () => {
  const a = rig(); runFull(a.E, a.clock);
  const text = JSON.stringify(a.E.exportData());
  const b = rig(); b.clock.adv(2 * 60 * MIN); runFull(b.E, b.clock);
  const own = b.E.history[0].id;
  assert.equal(b.E.restore(b.E.readBackup(text)), 1);
  assert.deepEqual(b.E.history.map(h => h.id), [a.E.history[0].id, own]);
  const again = b.E.readBackup(text); assert.equal(again.added, 0);
  assert.equal(b.E.restore(again), 0); assert.equal(b.E.history.length, 2);
});
test('backup: a running session and the notification choice stay as they are on this device', () => {
  const a = rig(); a.E.setSettings({ focus: 50, notify: true });
  const b = rig(); b.E.start(); b.clock.adv(MIN); const id = b.E.timer.id;
  b.E.restore(b.E.readBackup(JSON.stringify(a.E.exportData())));
  assert.equal(b.E.timer.id, id); assert.equal(b.E.remaining(), 24 * MIN); assert.equal(b.E.settings.notify, false);
});
test('backup: files that are not a Still backup are refused', () => {
  const { E } = rig();
  for (const bad of ['', 'hello', 'null', '[]', '{}', '{"app":"other","history":[]}', '{"app":"still","format":1}', '{"app":"still","format":99,"history":[]}'])
    assert.equal(E.readBackup(bad), null, bad);
});
test('backup: damaged entries are dropped and odd fields cleaned', () => {
  const { E, clock } = rig(); const end = clock.now() - MIN, ok = { id: 'ok', end, duration: 25 * MIN };
  const history = [ok, { ...ok }, null, { ...ok, id: 'text', end: String(end) }, { ...ok, id: 'neg', duration: -1 }, { ...ok, id: 'huge', duration: 1e12 },
    { ...ok, id: 'future', end: end + 30 * 864e5 }, { ...ok, id: 'x', task: { a: 1 }, overtime: '<b>' }, { ...ok, id: 'long', task: 'y'.repeat(200) }];
  const p = E.readBackup(JSON.stringify({ app: 'still', format: 1, history })); E.restore(p);
  assert.deepEqual(E.history.map(h => h.id), ['ok', 'x', 'long']);
  assert.equal(E.history[1].task, ''); assert.equal(E.history[1].overtime, undefined); assert.equal(E.history[2].task.length, 80);
  assert.equal(E.settings.focus, 25, 'no settings in the file: keep this device\'s');
});
test('tasks: this week per task, biggest first, unnamed last, spelling variants together', () => {
  const at = (d, h) => new Date(2026, 10, d, h).getTime(); // Mon 23 .. Sun 29 Nov 2026
  const e = (d, h, m, task) => ({ id: d + '-' + h, end: at(d, h), duration: m * MIN, task });
  const H = [e(22, 9, 100, 'Essay'), e(23, 9, 25, 'essay'), e(24, 9, 200, ''), e(24, 11, 50, 'Maths'), e(25, 9, 30, 'Essay'), e(25, 10, 5, 'constructor'), e(30, 9, 90, 'Essay')];
  assert.deepEqual(StillEngine.weekTasks(H, at(25, 12)).map(t => [t.task, t.ms / MIN, t.count]),
    [['Essay', 55, 2], ['Maths', 50, 1], ['constructor', 5, 1], ['', 200, 1]]);
  assert.deepEqual(StillEngine.weekTasks([], at(25, 12)), []);
});
test('tasks: recent ones newest first, no repeats, without the current one', () => {
  const e = (n, task) => ({ id: 'r' + n, end: n, duration: MIN, task });
  const H = [e(5, 'Maths'), e(1, 'Reading'), e(2, 'Essay'), e(3, ''), e(4, 'essay'), e(6, 'Piano'), e(0, 'Old')];
  assert.deepEqual(StillEngine.recentTasks(H, 'piano', 3), ['Maths', 'essay', 'Reading']);
  assert.deepEqual(StillEngine.recentTasks(H, '', 2), ['Piano', 'Maths']);
});

let fail = 0;
for (const [n, f] of tests) { try { f(); console.log('✓', n); } catch (e) { fail++; console.log('✗', n, '\n   ', e.message); } }
console.log(`\n${tests.length - fail}/${tests.length} passed`);
process.exit(fail ? 1 : 0);
