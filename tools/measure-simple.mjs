// かんたん版の強さを測る（かんたん版だけの数値は policy.js の tune）。
//   node tools/measure-simple.mjs [契約の数] [はじめのシード] [--json]
// 券の使い方と、並びの選び方ごとの優勝のしやすさと、同じ日を3つの案で走りくらべた秒を出す。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
const ROOT = join(import.meta.dirname, '..');
const box = {};
const run = (dir, name) => vm.compileFunction(readFileSync(join(ROOT, 'src', dir, name), 'utf8'), ['globalThis']).call(box, box);
JSON.parse(readFileSync(join(ROOT, 'src/engine/order.json'), 'utf8')).forEach((name) => run('engine', name));
run('simple', 'policy.js');
if (process.env.NOTITLES) Object.keys(box.Dopa.simple.policy.titles).forEach((k) => { box.Dopa.simple.policy.titles[k] = 0; });
const { season, config, race, simple: { policy } } = box.Dopa;
const args = process.argv.slice(2);
const json = args.includes('--json'); // 分けて測って、あとで足すとき
const [n = 300, from = 1] = args.filter((a) => a !== '--json').map(Number);
if (process.env.TICKETS) Object.assign(policy, JSON.parse(process.env.TICKETS));
if (process.env.PACE) policy.paceSec = Number(process.env.PACE); // ライバルの速さを替えて測る
if (process.env.STARS) policy.stars.all = Number(process.env.STARS);
if (process.env.BURST) JSON.parse(process.env.BURST).forEach(([brake, blaze], i) => Object.assign(policy.bursts[i].times, { brake, blaze })); // 爆発ねらいの出やすさを替えて測る
policy.tune(config);

// 使い分ける人：2日目に大きく負けていれば爆発、画面に出ている数で得なら予報、ほかは、いつもの並び
const chance = (p) => Object.values(p.targets).reduce((t, x) => t + x.percent / 100, 0) / Object.keys(p.targets).length;
const mean = (p) => { const c = chance(p); return c * p.hit + (1 - c) * p.miss; };
const mix = (leg, plans, view) => (leg === 'back' && view.race.runs.at(-1).gapAfter > 120 ? 2 : mean(plans[1]) < 0 ? 1 : 0);
const plansOf = { usual: () => 0, sky: () => 1, burst: () => 2, mix };
// 券の使い方。best：手持ちのいちばんよい券
const best = (have) => (have.super ? 'super' : have.rare ? 'rare' : 'normal');
const spends = {
  none: () => 'normal',
  asap: (when, view, have) => best(have), // もらったら、すぐ（春の新入生ガチャから）
  scout: (when, view, have) => (when === 'recruit' && view.year < 9 ? best(have) : view.year >= 8 ? best(have) : 'normal'), // 新入生に使い、最後の3年は練習に
  train: (when, view, have) => (when === 'train' ? best(have) : 'normal'), // 練習だけに使う
  save: (when, view, have) => (view.year >= 6 ? best(have) : 'normal'), // 5年目まで貯めて、6年目から使う
  late: (when, view, have) => (view.year >= 8 ? best(have) : 'normal'), // 7年目まで貯める
  summer: (when, view, have) => (when === 'train' && view.train.index === 2 ? best(have) : 'normal'), // 夏の練習だけに使う
  smart: (when, view, have) => (when === 'recruit' ? (have.super && view.year <= 8 ? 'super' : 'normal') : view.train.index === 2 || view.year >= 9 || have.rare > 2 ? best(have) : 'normal'), // スーパーは新入生、レアは夏の練習
  random: (when, view, have) => { const k = ['normal', 'rare', 'super'][Math.abs(view.year * 5 + (view.train ? view.train.index * 2 : 0) + view.members[0].total) % 3]; return k === 'normal' || have[k] ? k : 'normal'; }, // 気まぐれ
};
const ways = {};
for (const s of Object.keys(spends)) ways['券' + s] = [mix, spends[s]];
for (const p of Object.keys(plansOf)) ways['並び' + p] = [plansOf[p], spends.asap];
const rows = []; // 走りくらべ：{ leg, hits: ねらった天候になった日の数, days, secs: [3つの案の秒], moved, crossed: 日をまたいで動いた人 }
function compare(state, leg, plans) {
  const days = config.race.sections.map((s, i) => [s, i]).filter(([s]) => leg === 'all' || s.leg === leg);
  const day = race.start({ seed: state.seed, year: state.year, members: state.members, lineup: plans[0].lineup, records: null, weather: { out: state.sky.out.weather, back: state.sky.back.weather } });
  const view = season.view(state, { lazy: true });
  const secs = plans.map((p) => days.reduce((t, [s, i]) => {
    const m = state.members.find((x) => x.id === p.lineup[i]);
    return t + race.perform(s, m, day.forms[m.id], p.burst ? policy.burstOf(view.members.find((x) => x.id === m.id)) : null, state.sky[s.leg].weather, day.slips[m.id], day.likes[m.id]).time;
  }, 0));
  const legs = Object.entries(plans[1].targets);
  const legAt = (lineup, id) => config.race.sections[lineup.indexOf(id)]?.leg;
  rows.push({ leg, hits: legs.filter(([l, t]) => state.sky[l].weather === t.key).length, days: legs.length, secs,
    moved: plans.map((p) => p.lineup.filter((id, i) => id !== plans[0].lineup[i]).length),
    crossed: plans.map((p) => p.lineup.filter((id) => plans[0].lineup.includes(id) && legAt(p.lineup, id) !== legAt(plans[0].lineup, id)).length) });
}
const pct = (a, b) => ((100 * a) / b).toFixed(1) + '%';
const table = {};
for (const [name, [choose, spend]] of Object.entries(ways)) {
  if (process.env.WAYS && !process.env.WAYS.split(',').some((w) => name.startsWith(w))) continue;
  const t = (table[name] = { n, won: 0, wins: 0, years: 0, fired: 0, fail1: 0, races: 0, rank: 0, seeded: 0, late: 0, streak3: 0, streak5: 0, many: 0 });
  for (let seed = from; seed < from + n; seed += 1) {
    let now = null;
    const api = {
      view: (s) => season.view((now = s), { lazy: true }),
      apply(s, a) { const out = season.apply(s, a, { brief: true }); if (out.state === s) throw new Error(`断られた: seed ${seed} ${JSON.stringify(a)}`); return out.state; },
      recruitBoard: season.recruitBoard,
    };
    const end = policy.play(api, season.create({ seed, mode: 'normal', carry: { prestige: 0 } }), (leg, plans, view) => {
      if (name === '並びusual') compare(now, leg, plans);
      return choose(leg, plans, view);
    }, spend);
    const v = season.view(end);
    const wins = v.history.filter((y) => y.won).length;
    t.won += wins > 0; t.wins += wins; { let run = 0; let top = 0; v.history.forEach((y) => { run = y.won ? run + 1 : 0; top = Math.max(top, run); }); t.streak3 += top >= 3; t.streak5 += top >= 5; t.many += wins >= 5; } t.late += v.history.filter((y) => y.won && y.year >= 8).length; t.years += v.history.length;
    t.fired += v.contract.ending === 'dismissed';
    t.fail1 += !v.history[0].ran;
    v.history.forEach((y) => { if (y.ran) { t.races += 1; t.rank += y.rank; t.seeded += y.seeded; } });
  }
}
if (json) console.log(JSON.stringify({ table, rows }));
else (await import('./measure-simple-print.mjs')).print(table, rows, pct);
