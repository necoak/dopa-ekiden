// かんたん版を、でたらめな選び方で、たくさんの契約を最後まで回す（止まる・断られる・おかしな数になる、を見つける）。
//   node tools/long-play-simple.mjs [契約の数] [はじめのシード]
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
const ROOT = join(import.meta.dirname, '..');
const box = {};
const run = (dir, name) => vm.compileFunction(readFileSync(join(ROOT, 'src', dir, name), 'utf8'), ['globalThis']).call(box, box);
JSON.parse(readFileSync(join(ROOT, 'src/engine/order.json'), 'utf8')).forEach((name) => run('engine', name));
run('simple', 'policy.js');
const { season, config, rng, simple: { policy } } = box.Dopa;
policy.tune(config);
const [n = 1000, from = 1] = process.argv.slice(2).map(Number);
let done = 0;
let years = 0;
let top = 0;
const ends = {};
for (let seed = from; seed < from + n; seed += 1) {
  const dice = rng.stream(seed, 'long-play-simple', 0);
  const pick = (k) => Math.floor(dice.next() * k);
  let now = null;
  const api = {
    view: (s) => season.view((now = s)),
    recruitBoard: season.recruitBoard,
    apply(s, a) {
      const text = JSON.stringify(s); // 保存できる値だけか（往復しても同じ結果か）
      const out = season.apply(s, a);
      if (out.state === s) throw new Error(`断られた: seed ${seed} ${JSON.stringify(a)}`);
      if (dice.next() < 0.03 && JSON.stringify(season.apply(JSON.parse(text), a).state) !== JSON.stringify(out.state)) throw new Error(`往復で変わった: seed ${seed}`);
      return out.state;
    },
  };
  const end = policy.play(api, season.create({ seed, mode: 'normal', carry: { prestige: pick(101) } }), (leg, plans, view, forecast) => {
    if (plans.some((p) => new Set(p.lineup).size !== 8 || p.lineup.some((id) => !view.members.find((m) => m.id === id)?.canRun))) throw new Error(`並びがおかしい: seed ${seed}`);
    if (pick(10) === 0) {
      const look = policy.prospect(view, plans, { leg, forecast, rng: rng.stream(seed, 'simple-odds', view.year, leg), rivals: policy.rivalsOf(seed, view.year), standings: leg === 'back' ? view.race.standings : null });
      if (look.plans.some((p) => !(p.great >= 1 && p.great <= p.usual && p.usual <= 16 && p.win >= 0 && p.seed <= 1))) throw new Error(`見込みがおかしい: seed ${seed}`);
    }
    view.members.forEach((m) => config.race.sections.forEach((s) => { top = Math.max(top, policy.plusOf(m.won, view.year, s.no)); }));
    return pick(3);
  }, (when, view, have) => { const k = ['normal', 'rare', 'super'][pick(3)]; return k === 'normal' || have[k] > 0 ? k : 'normal'; });
  const v = season.view(end);
  if (v.phase !== 'contract' || v.history.some((y) => y.ran && !(y.rank >= 1 && y.rank <= 16))) throw new Error(`終わり方がおかしい: seed ${seed}`);
  ends[v.contract.ending] = (ends[v.contract.ending] || 0) + 1;
  years += v.history.length;
  done += 1;
}
console.log(`かんたん版の通し ${done}/${n} 契約（${years}年）。終わり方 ${JSON.stringify(ends)}。称号の足し算の最大 +${top}`);
