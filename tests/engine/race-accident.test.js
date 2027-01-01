'use strict';
// アクシデント（企画書6節「アクシデント」、docs/api.md 11.2節）。数字は企画書から写した。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngineFast } = require('../helpers/engine.js');
const { play, at, force, step } = require('../helpers/season.js');

const Dopa = loadEngineFast();
const { race } = Dopa;
const KEYS = ['speed', 'stamina', 'mountain', 'rough', 'nerve'];
const SKIES = ['sunny', 'cold', 'hot', 'rain', 'snow'];
const SNOW = { out: 'snow', back: 'snow' };
const sections = Dopa.config.race.sections;
const near = (got, want, tol, label) => assert.ok(Math.abs(got - want) <= tol, `${label}：${got}（目標 ${want} ± ${tol}）`);
const person = (no, over = {}) => ({
  id: `m${String(no).padStart(3, '0')}`, name: `部員 ${no}`, grade: 1 + (no % 4), type: 'sprint', pace: 'normal',
  abilities: { ...Object.fromEntries(KEYS.map((k) => [k, 50])), ...over }, delta: {}, rest: 0, prizes: [],
});
const makeTeam = (rng) => Array.from({ length: 12 }, (_, i) => person(i + 1, Object.fromEntries(KEYS.map((k) => [k, 10 + rng.next() * 80]))));
function runAll(day, members, calls = []) {
  const events = [];
  for (let i = 0; i < 8; i += 1) {
    const out = race.run(day, members, calls[i] || null, '自分大学');
    day = out.day;
    events.push(...out.events);
  }
  return { day, events };
}

test('起きる見込み：悪路 10・20・50・75・100 で 60・60・30・5・2%。「落ち着け」で半分、「行け！」では変わらない', () => {
  for (const [rough, want] of [[10, 0.6], [20, 0.6], [35, 0.45], [50, 0.3], [75, 0.05], [78, 0.02], [100, 0.02]]) {
    near(race.slipChance(rough, null), want, 1e-12, `悪路${rough}`);
    near(race.slipChance(rough, 'calm'), want / 2, 1e-12, `悪路${rough} 落ち着け`);
    near(race.slipChance(rough, 'push'), want, 1e-12, `悪路${rough} 行け！`);
  }
});

test('起きるのは雪の4区と5区だけ。長さは 150〜360秒の整数がむらなく出て、270秒から「立ち往生」', () => {
  const p = person(1);
  for (const weather of SKIES) {
    sections.forEach((section) => {
      const { accident } = race.perform(section, p, 0.5, null, weather, [0, 0.5]);
      assert.equal(accident !== null, weather === 'snow' && [4, 5].includes(section.no), `${weather} ${section.no}区`);
    });
  }
  const at4 = (slip, form = 0.5) => race.perform(sections[3], p, form, null, 'snow', slip);
  assert.deepEqual(at4([0, 0]).accident, { key: 'fall', label: '転倒', sec: 150 });
  assert.deepEqual(at4([0, 119.5 / 211]).accident, { key: 'fall', label: '転倒', sec: 269 });
  assert.deepEqual(at4([0, 120.5 / 211]).accident, { key: 'stuck', label: '立ち往生', sec: 270 });
  assert.deepEqual(at4([0, 1 - 2 ** -32]).accident, { key: 'stuck', label: '立ち往生', sec: 360 });
  // 起きるかの数が見込み（悪路50 で 30%）より小さければ起きる。ちょうどは起きない
  assert.ok(at4([0.3 - 1e-9, 0]).accident && !at4([0.3, 0]).accident);
  // タイムには足し、役には入れない
  const [fell, ran] = [at4([0, 0.5]), at4([0.9, 0.5])];
  assert.deepEqual([fell.tier, fell.time], [ran.tier, ran.time + 255]);
  const secs = new Set(Array.from({ length: 5000 }, (_, i) => at4([0, i / 5000]).accident.sec));
  assert.equal(secs.size, 211);
});

test('見込みのとおりに起きる（部員もライバルも）。長さの平均は 255秒', () => {
  const n = 4000;
  const members = [20, 50, 75].map((rough, i) => person(i + 1, { rough }));
  const hits = [0, 0, 0];
  const lengths = [];
  const rivals = { n: 0, want: 0, got: 0 };
  for (let seed = 0; seed < n; seed += 1) {
    const slips = race.drawSlips(seed, 2, members);
    members.forEach((m, i) => {
      const { accident } = race.perform(sections[3], m, 0.5, null, 'snow', slips[m.id]);
      if (accident) hits[i] += 1;
      if (accident) lengths.push(accident.sec);
    });
    if (seed >= 1000) continue;
    for (const r of race.drawRivals(seed, 2, SNOW)) {
      rivals.n += 2;
      rivals.want += 2 * Math.min(0.6, Math.max(0.02, 0.3 - (r.rough - 50) / 100));
      rivals.got += r.accidents.length;
      for (const a of r.accidents) assert.ok([4, 5].includes(a.section) && Number.isInteger(a.sec) && a.sec >= 150 && a.sec <= 360);
    }
  }
  [0.6, 0.3, 0.05].forEach((want, i) => near(hits[i] / n, want, 0.025, `悪路${[20, 50, 75][i]}`));
  near(lengths.reduce((a, b) => a + b, 0) / lengths.length, 255, 3, '長さの平均');
  near(rivals.got / rivals.n, rivals.want / rivals.n, 0.01, 'ライバル');
});

test('雪でない日は、ライバルにも1回も起きない。雪の1日目だけなら4区だけ、2日目だけなら5区だけ', () => {
  const nos = (weather) => new Set(Array.from({ length: 100 }, (_, seed) => race.drawRivals(seed, 1, weather)).flat().flatMap((r) => r.accidents.map((a) => a.section)));
  assert.deepEqual([...nos({ out: 'rain', back: 'cold' })], []);
  assert.deepEqual([...nos({ out: 'snow', back: 'hot' })], [4]);
  assert.deepEqual([...nos({ out: 'sunny', back: 'snow' })], [5]);
});

test('乱数の約束 守ること5・7：並べ方と声を変えても、天候・ライバル・部員の数は変わらない。声はその区間の自校だけに効き、「落ち着け」は減らすだけ', () => {
  const rng = Dopa.rng.stream('race-accident.test', 'orders');
  const seen = { erased: 0, kept: 0 };
  for (let seed = 0; seed < 150; seed += 1) {
    const members = makeTeam(rng);
    const ids = members.map((m) => m.id);
    const start = (lineup) => race.start({ seed, year: 1, members, lineup, weather: SNOW });
    const first = start(ids.slice(0, 8));
    const { day } = runAll(first, members);
    const other = runAll(start(rng.shuffle(ids).slice(0, 8)), members, [null, 'push', null, 'calm', 'calm']).day;
    assert.deepEqual([other.weather, other.rivals, other.forms, other.slips], [day.weather, day.rivals, day.forms, day.slips]);
    assert.deepEqual([first.rivals, first.slips], [day.rivals, day.slips]);

    const accidentsOf = (calls) => {
      const end = runAll(first, members, calls).day;
      const runs = race.viewRuns(end, members);
      return { mine: runs.map((r) => r.accident), rivals: race.viewAccidents(end, runs, 'x').filter((a) => !a.isMine) };
    };
    const plain = accidentsOf([]);
    for (const i of [3, 4]) {
      for (const call of ['push', 'calm']) {
        const called = accidentsOf(Array.from({ length: 8 }, (_, k) => (k === i ? call : null)));
        assert.deepEqual(called.rivals, plain.rivals);
        called.mine.forEach((a, k) => {
          if (k !== i || call === 'push') return assert.deepEqual(a, plain.mine[k]);
          if (a === null) return (seen.erased += plain.mine[k] ? 1 : 0);
          seen.kept += 1;
          return assert.deepEqual(a, plain.mine[k], '「落ち着け」で新しく起きたり、長さが変わったりしない');
        });
      }
    }
    // 同じ部員を4区と5区のどちらに置いても、使う数は同じ
    const swapped = start([...ids.slice(0, 3), ids[4], ids[3], ...ids.slice(5, 8)]);
    assert.deepEqual(race.viewRuns(runAll(swapped, members).day, members)[4].accident, plain.mine[3]);
  }
  assert.ok(seen.erased > 20 && seen.kept > 20, JSON.stringify(seen));
});

test('view.race.accidents とイベント accident：走り終えた区間のぶんだけ。区間の順、同じ区間では自校 → 一覧の順。Run と順位にも入る', () => {
  const names = Dopa.names.rivals;
  const rng = Dopa.rng.stream('race-accident.test', 'view');
  const seen = { mine: 0, many: 0 };
  for (let seed = 0; seed < 80; seed += 1) {
    const members = makeTeam(rng);
    let day = race.start({ seed, year: 1, members, lineup: members.slice(0, 8).map((m) => m.id), weather: SNOW });
    for (let n = 1; n <= 8; n += 1) {
      const before = race.viewRace(day, members, '自分大学').accidents;
      const out = race.run(day, members, null, '自分大学');
      day = out.day;
      const view = race.viewRace(day, members, '自分大学');
      const added = view.accidents.slice(before.length);
      assert.deepEqual(view.accidents.slice(0, before.length), before);
      assert.ok(added.every((a) => a.section === n && [4, 5].includes(n)));
      const orderOf = (a) => (a.isMine ? -1 : names.indexOf(a.name));
      assert.deepEqual(added.map(orderOf), added.map(orderOf).sort((a, b) => a - b));
      for (const a of added) assert.deepEqual([Object.keys(a), a.label], [['section', 'name', 'isMine', 'key', 'label', 'sec'], a.sec >= 270 ? '立ち往生' : '転倒']);
      // sectionRun のすぐあとに、起きた校の数だけ
      assert.deepEqual(out.events.slice(1, 1 + added.length), added.map((a) => ({ type: 'accident', ...a })));
      assert.ok(out.events.slice(1 + added.length).every((e) => e.type !== 'accident'));
      const mine = added.find((a) => a.isMine);
      const run = view.runs[n - 1];
      assert.deepEqual(run.accident, mine ? { key: mine.key, label: mine.label, sec: mine.sec } : null);
      if (mine) {
        assert.equal(mine.name, '自分大学');
        const p = members.find((m) => m.id === run.memberId);
        assert.equal(run.time, race.perform(sections[n - 1], p, day.forms[p.id], null, 'snow', [1, 0], day.likes[p.id]).time + mine.sec, 'time には入り、tierSec には入らない');
        assert.equal(run.tierSec, { brake: 90, hold: 20, good: 0, fast: -30, blaze: -60 }[run.tier]);
        seen.mine += 1;
      }
      if (added.length >= 3) seen.many += 1;
    }
  }
  assert.ok(seen.mine > 20 && seen.many > 20, JSON.stringify(seen));
});

test('entry の slip：予報に雪がある日の、4区・5区だけに、整数の%。ほかは null', () => {
  const { season } = Dopa;
  const seen = {};
  for (let seed = 0; seed < 120; seed += 1) {
    const s = play(Dopa, season.create({ seed }), { until: (x) => x.phase === 'entry' || x.phase === 'contract' });
    if (s.phase !== 'entry') continue;
    const { forecast, fits } = season.view(s).entry;
    const snowy = (leg) => ['chill', 'wet', 'snowy'].includes(forecast[leg].key);
    for (const [id, list] of Object.entries(fits)) {
      const { rough } = s.members.find((m) => m.id === id).abilities;
      const percent = Math.round(Math.min(60, Math.max(2, 30 - (rough - 50))));
      assert.deepEqual(list.map((f) => f.slip), [null, null, null, snowy('out') ? percent : null, snowy('back') ? percent : null, null, null, null]);
    }
    seen[`${snowy('out')} ${snowy('back')}`] = true;
  }
  assert.equal(Object.keys(seen).length, 4);
});

test('race の nextSlip：雪の4区・5区の前だけ。次に走る部員の見込みと、「落ち着け」のときの見込み', () => {
  const D = loadEngineFast();
  force.weather(D, 'snow');
  const s = play(D, D.season.create({ seed: 4 }), { until: (x) => x.phase === 'race' });
  const lineupRough = (x, no) => x.members.find((m) => m.id === x.day.lineup[no - 1]).abilities.rough;
  let state = s;
  for (let no = 1; no <= 9; no += 1) {
    const { nextSlip } = D.season.view(state).race;
    if (no === 4 || no === 5) {
      const chance = Math.min(60, Math.max(2, 30 - (lineupRough(state, no) - 50)));
      assert.deepEqual(nextSlip, { percent: Math.round(chance), calm: Math.round(chance / 2) });
    } else assert.equal(nextSlip, null, `${no}区の前`);
    if (no < 9) state = step(D, state, { type: 'run', call: null }).state;
  }
  // 雪でない日は、4区・5区の前でも出ない
  force.weather(D, 'rain');
  play(D, D.season.create({ seed: 4 }), { until: at('result'), visit: (a, b, { state: x }) => x.phase === 'race' && assert.equal(D.season.view(x).race.nextSlip, null) });
});
