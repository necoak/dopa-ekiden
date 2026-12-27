'use strict';
// バランス検証の分け回しと合否の線（持ち主：qa）：--part で分けても同じ値になること、judge の番号・目標・境目が企画書11節の表のとおりであること。
// 道具は sim-kit.js。3本に分けてある（H-036）。

const test = require('node:test');
const {
  assert, path, spawnSync, ROOT, D, FIXED, judgeTool, docRows, person, spread, KEYS, material, judgeWith,
} = require('./sim-kit.js');

test('tools/sim.mjs の --part：3つに分けて回すと、I1〜I15 が全部そろい、どれも一度に回したときと同じ値になる', () => {
  const run = (args) => spawnSync(process.execPath, [path.join(ROOT, 'tools', 'sim.mjs'), '--n', '10', '--seed-from', '300', '--workers', '2', ...args], { encoding: 'utf8' }).stdout;
  const rowsOf = (out) => out.split('\n').filter((l) => /^\| I\d/.test(l)).map((l) => l.split('|').map((c) => c.trim())).map((c) => ({ id: c[1], actual: c[4], ok: c[5] }));
  const whole = rowsOf(run([]));
  const parts = ['1', '2', '3'].map((p) => rowsOf(run(['--part', p])));
  // おすすめのままの人の組は、どの分けにも入るので、同じ条件が2つ以上の分けに出る。I15（全員が終わりに着く・スピンの数）は回した組の全部を見る
  const seen = new Set();
  for (const [p, list] of parts.entries()) {
    assert.ok(list.length > 0, `--part ${p + 1} に条件がない`);
    for (const row of list) {
      seen.add(row.id);
      if (row.id !== 'I15') assert.deepEqual(whole.find((w) => w.id === row.id), row, `--part ${p + 1} の ${row.id}`);
    }
  }
  assert.deepEqual([...seen].sort(), whole.map((r) => r.id).sort());
  assert.equal(whole.length, 15);
});

test('I1〜I15 の番号と目標の文字は、企画書11節の表と同じ', async () => {
  const { judge } = await judgeTool();
  const { rows, stats } = material();
  const got = judge(rows, stats).results;
  const want = docRows();
  assert.deepEqual(want.map((r) => r.id), Array.from({ length: 15 }, (_, i) => `I${i + 1}`));
  assert.deepEqual(got.map((r) => r.id), want.map((r) => r.id));
  for (let i = 0; i < 14; i += 1) assert.equal(got[i].target, want[i].target, got[i].id);
  // I15 は、表の目標が「ちょうど」で、数は条件の文にある
  assert.equal(want[14].target, 'ちょうど');
  const [, a, b, c] = want[14].condition.match(/予選会ありで(\d+)回・なしで(\d+)回・予選落ちの年は(\d+)回/);
  assert.equal(got[14].target, `${a}・${b}・${c} ちょうど`);
});

test('I1・I3・I4・I5：企画書の幅の両端は合格、外は不合格。順位は1年目から4年目まで毎年よくなるときだけ', async () => {
  for (const [id, key, lo, hi] of [['I1', 'winRate', 0.45, 0.6], ['I3', 'firstQualifierFailRate', 0.15, 0.3], ['I4', 'dismissedRate', 0.05, 0.15]]) {
    for (const [value, ok] of [[lo, true], [hi, true], [lo - 0.0001, false], [hi + 0.0001, false]]) {
      assert.equal((await judgeWith({}, (stats) => { stats.advised[key] = value; }))[id], ok, `${id} = ${value}`);
    }
  }
  for (const [byYear, ok] of [[[7, 6, 5, 4, 9, 9], true], [[7, 6, 6, 4], false], [[7, 6, 5, 5.01], false], [[7, 6, 5, null], false]]) {
    assert.equal((await judgeWith({}, (stats) => { stats.advised.meanRankByYear = byYear; })).I5, ok, JSON.stringify(byYear));
  }
});

test('I2：1年あたりの優勝 8〜14%（務めた年で割る）', async () => {
  for (const [total, ok] of [[800, true], [1400, true], [799, false], [1401, false]]) assert.equal((await judgeWith({ advised: spread(total) })).I2, ok, `${total} / 10000`);
  // 走れなかった年（予選落ち）も、分母に入る：走ったのは1年目だけで優勝。走った年で割れば100%、務めた年で割れば10%
  const short = Array.from({ length: 1000 }, () => person({ ranks: [1, null, null, null, null, null, null, null, null, null] }));
  assert.equal((await judgeWith({ advised: short })).I2, true, '走った年で割れば100%、務めた年で割れば10%');
});

test('I6：7〜10年目を合わせた1年あたりの優勝が4年目の1.8倍以下で、10年目が30%以下', async () => {
  const years = (fourth, late) => (stats) => {
    stats.advised.winsByYear = Array.from({ length: 10 }, (_, i) => (i === 3 ? { n: 1000, winRate: fourth } : i >= 6 ? late[i - 6] : { n: 1000, winRate: 0.05 }));
  };
  const flat = (r, last = r) => [{ n: 1000, winRate: r }, { n: 1000, winRate: r }, { n: 1000, winRate: r }, { n: 1000, winRate: last }];
  for (const [fourth, late, ok] of [
    [0.1, flat(0.18), true],
    [0.1, flat(0.1801), false],
    [0.2, flat(0.2, 0.3), true], // 10年目ちょうど30%
    [0.2, flat(0.2, 0.3001), false],
    // 「1年あたり」は、務めた年を合わせて割る：7年目の人数が多いと、その年の率が効く
    [0.1, [{ n: 1000, winRate: 0.2 }, { n: 1, winRate: 0 }, { n: 1, winRate: 0 }, { n: 1, winRate: 0 }], false],
  ]) assert.equal((await judgeWith({}, years(fourth, late))).I6, ok, `${fourth} ${JSON.stringify(late)}`);
});

test('I7〜I10：差がちょうど +4pt・+1pt・+2pt・+0.5pt は線の内側、わずかに外れると不合格。差が足りても標準誤差が 0.3pt を超えたら不合格', async () => {
  for (const [id, key, min] of [['I7', 'chance', 400], ['I8', 'left', 100], ['I9', 'plain', 200]]) {
    assert.equal((await judgeWith({ [key]: spread(1100 - min) }))[id], true, `${id} ちょうど`);
    assert.equal((await judgeWith({ [key]: spread(1100 - min + 1) }))[id], false, `${id} 足りない`);
    // 平均の差は大きくても、人が少なくてばらつく
    const wild = (mine) => Array.from({ length: 10 }, (_, i) => person({ wins: mine && i < 5 ? 10 : 0 }));
    assert.equal((await judgeWith({ advised: wild(true), [key]: wild(false) }))[id], false, `${id} 標準誤差`);
  }
  for (const [key] of FIXED) {
    assert.equal((await judgeWith({ [key]: spread(1150) })).I10, true, `${key}：+0.5pt ちょうど`);
    assert.equal((await judgeWith({ [key]: spread(1151) })).I10, false, `${key}：+0.51pt`);
    assert.equal((await judgeWith({ [key]: spread(0) })).I10, true, `${key}：いくら弱くてもよい`);
  }
});

test('I11・I12：評判100は 1.3〜2.5倍、接待は 3倍以上', async () => {
  for (const [total, ok] of [[1430, true], [2750, true], [1429, false], [2751, false]]) assert.equal((await judgeWith({ famed: spread(total) })).I11, ok, `famed ${total} / 1100`);
  for (const [total, ok] of [[3300, true], [3299, false], [9000, true]]) assert.equal((await judgeWith({ easy: spread(total) })).I12, ok, `easy ${total} / 1100`);
});

test('I13：声の札と朝の2択を使わない人の、雪の大会のずれが、2日とも晴れの大会の 1.4倍以上。どちらかが0件・ばらつきが大きいときは不合格', async () => {
  const year = (weather, rank, power) => ({ year: 1, exempt: false, passed: true, ran: true, rank, spins: 12, income: 200, weather, power });
  const contract = ({ snowRank = 12, snowPower = 5, sunRank = 11, sunPower = 6, snowDay = 'back' } = {}) => ({
    wins: 0, moneyLeft: 0, ended: true, ending: 'retired',
    years: [
      year(snowDay === 'out' ? { out: 'snow', back: 'rain' } : { out: 'sunny', back: 'snow' }, snowRank, snowPower),
      year({ out: 'sunny', back: 'sunny' }, sunRank, sunPower),
      year({ out: 'sunny', back: 'cold' }, 1, 16), // 雪でも晴れの大会でもない正月は、どちらにも数えない
    ],
  });
  const make = (f = () => ({}), size = 1000) => Array.from({ length: size }, (_, i) => contract(f(i)));
  assert.equal((await judgeWith({ silent: make() })).I13, true, 'ちょうど 1.4倍（雪 7、晴れ 5）');
  assert.equal((await judgeWith({ silent: make((i) => ({ snowRank: i === 0 ? 11 : 12, snowDay: 'out' })) })).I13, false, '1.4倍に届かない');
  // 測る人は silent。おすすめのままの人の大会は、合否に使わない（D-075）
  const calm = make(() => ({ snowRank: 10 })); // 1.0倍
  const asAdvised = (list) => list.map((r) => ({ ...person(), years: r.years }));
  assert.equal((await judgeWith({ silent: make(), advised: asAdvised(calm) })).I13, true);
  assert.equal((await judgeWith({ silent: calm, advised: asAdvised(make()) })).I13, false);
  assert.equal((await judgeWith({ silent: make((i) => ({ snowRank: i % 2 ? 16 : 8, snowPower: 1, sunRank: 11, sunPower: 9 }), 10) })).I13, false, '標準誤差が大きい');
  // 上限は 0.03倍。標準誤差が約 0.04倍（2500人）は不合格、約 0.02倍（1万人）は合格（倍率はどちらも 5.5倍で、線の上）
  for (const [size, ok] of [[2500, false], [10000, true]]) {
    assert.equal((await judgeWith({ silent: make((i) => ({ snowRank: i % 2 ? 16 : 8, snowPower: 1, sunRank: 11, sunPower: 9 }), size) })).I13, ok, `標準誤差の上限（${size}人）`);
  }
  assert.equal((await judgeWith({ silent: spread(1100) })).I13, false, '天候のある正月が0件');
});

test('I14：契約の終わりの残りは、最後の年の収入の半分まで', async () => {
  assert.equal((await judgeWith({ advised: spread(1100, 1000, { moneyLeft: 100 }) })).I14, true, '残り 100 ÷ 収入 200');
  const over = spread(1100, 1000, { moneyLeft: 100 });
  over[0].moneyLeft = 101;
  assert.equal((await judgeWith({ advised: over })).I14, false);
  // 収入は最後の年のもの（前の年がいくら多くても、分母は変わらない）
  const rich = spread(1100, 1000, { moneyLeft: 101 });
  rich.forEach((r) => r.years.slice(0, -1).forEach((y) => { y.income = 100000; }));
  assert.equal((await judgeWith({ advised: rich })).I14, false);
});

test('I15：3種類の年がどれも1件以上で 12・11・4 ちょうど、全員が10年か解任に着くときだけ合格', async () => {
  const good = () => person({ ranks: [null, 3, 9, 9, 9, 9, 9, 9, 9, 9] }); // 予選落ち・予選会あり・免除がそろう
  const run = async (odd, patch) => {
    const over = Object.fromEntries(KEYS.map((key) => [key, [good()]]));
    if (odd) over.advised = [good(), odd];
    return (await judgeWith(over, patch)).I15;
  };
  assert.equal(await run(), true);
  for (const [i, spins] of [[0, 5], [1, 13], [2, 12]]) assert.equal(await run(person({ ranks: [null, 3, 9, 9, 9, 9, 9, 9, 9, 9], spins: { [i]: spins } })), false, `${i + 1}年目だけ ${spins} 回`);
  assert.equal(await run({ ...good(), ended: false }), false, '終わりに着かない');
  const stopped = { ...good(), years: good().years.slice(0, 4) };
  assert.equal(await run(stopped), false, '10年より前に、解任でなく終わる');
  assert.equal(await run({ ...stopped, ending: 'dismissed' }), true, '解任なら、10年より前に終わってよい');
  assert.equal(await run(null, (stats) => { stats.easy.spinsOk = false; }), false, '数え上げた側でスピンの数が合わない');
  const noFail = Object.fromEntries(KEYS.map((key) => [key, [person({ ranks: Array(10).fill(3) })]]));
  assert.equal((await judgeWith(noFail)).I15, false, '予選落ちの年が1件もない');
});
