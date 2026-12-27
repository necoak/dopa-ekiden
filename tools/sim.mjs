#!/usr/bin/env node
// ドパ襷 バランス検証。
//
//   node tools/sim.mjs                 既定の人数で全部の組を回し、不変条件 I1〜I15（企画書11節「バランス設計」）の合否を出す
//     --part 1|2|3                     組を3つに分けて、その分だけ回す（1：おすすめの人と、選び方の意味　2：1つの正解がないか　3：評判・接待と、参考の組）。
//                                      表と最後の行には、その組で測れる条件だけが出る
//     --n N                            組ごとの契約の数（おすすめのままの人と、雪の番狂わせを測る人は 2.5倍、参考だけの組は4分の1）
//     --quick                          少ない人数で素早く見る（形の確認用。率は当てにならない）
//     --only I1,I3                     見たい不変条件だけ表に出す（測るのも、最後の行で数えるのも、回した組の全部）
//     --seed-from N                    シードをこの番号から順に使う（別の人たちで測りなおす）
//     --set 道=値                      数値を一時的に替えて測る。何回でも書ける。config.js は書き換えない
//                                      例：--set qualifier.line=51.5  --set reel.tiers.mid.growth=[3,5]
//                                          --set call.kinds.push.weightTimes.brake=9  --set race.sections.0.secPerPoint=1.2
//                                      配列の中は key の名前か、0から数えた番号で指す。見立ての割合・素質の確率・天候の確率は、合計が1のままになるように2つ同時に替える：
//                                          --set member.tiers.low.reads.gamble.paces.late.prob=0.55 --set member.tiers.low.reads.gamble.paces.lazy.prob=0.45
//     --workers N                      同時に動かす数（結果は変わらない。省くと CPU の数）
//
// 終了コード: 0 全部合格 / 1 1つでも不合格 / 2 道具の失敗
// 最後の行は「結果: 合格数/全体 合格」（tools/gate.mjs が読む）。
//
// エンジンは src/engine/order.json の順に読み込む（tests/helpers/engine.js の loadEngineFast と同じ作り）。
// 自動プレイと集計は src/engine/sim.js（Dopa.sim）のものを使う（docs/api.md 9.5節）。
//
// 不変条件の正は docs/game-design.md の「バランス設計」の節。ここに目標を独自に足さない。

import { readFileSync, realpathSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ENGINE_DIR = join(ROOT, 'src', 'engine');
const DEFAULT_N = 1600; // 既定の契約の数（1つの組に。1契約は最長10年）。1年あたりの優勝の差の標準誤差が MAX_SE 以下になる数
const MAIN_TIMES = 2.5; // ほかの組とくらべず、1つの数で線を見る組（おすすめのままの人と、雪の番狂わせを測る人）は、この倍の契約を回す
const QUICK_N = 100;
const MAX_SE = 0.003; // 1年あたりの優勝の差の標準誤差の上限（docs/backlog.md T-104 の5）
const MAX_SE_TIMES = 0.03; // 雪の番狂わせ（倍）の標準誤差の上限（docs/backlog.md「段2の不変条件と、自動プレイ」）
const TINY = 1e-9; // 目標ちょうどが、小数の誤差で動かないように

function loadEngine() {
  const box = {}; // エンジンに globalThis として渡す、空の入れ物
  const order = JSON.parse(readFileSync(join(ENGINE_DIR, 'order.json'), 'utf8'));
  for (const name of order) {
    const file = join(ENGINE_DIR, name);
    vm.compileFunction(readFileSync(file, 'utf8'), ['globalThis'], { filename: relative(ROOT, file) }).call(box, box);
  }
  if (!box.Dopa) throw new Error('エンジンを読み込んでも globalThis.Dopa がありません');
  return box.Dopa;
}

// config の値を1つ替える（読み込んだエンジンの中だけ）。text は「道=値」。→ 「道：前 → 後」
function override(config, text) {
  const at = text.indexOf('=');
  if (at < 1) throw new Error('--set は 道=値 の形で書く: ' + text);
  const path = text.slice(0, at).trim();
  const value = JSON.parse(text.slice(at + 1));
  const parts = path.split('.');
  const keyFor = (parent, part) => {
    const found = Array.isArray(parent) ? parent.findIndex((item) => item && item.key === part) : -1;
    return found >= 0 ? found : part;
  };
  let parent = config;
  let key = keyFor(parent, parts[0]);
  for (const part of parts.slice(1)) {
    parent = parent && Object.hasOwn(parent, key) ? parent[key] : null;
    key = keyFor(parent, part);
  }
  if (parent === null || typeof parent !== 'object' || !Object.hasOwn(parent, key)) throw new Error('config にない道: ' + path);
  const before = parent[key];
  if (typeof before !== typeof value || Array.isArray(before) !== Array.isArray(value)) throw new Error('値の種類が違う: ' + text);
  parent[key] = value;
  return path + '：' + JSON.stringify(before) + ' → ' + JSON.stringify(value);
}

function parseArgs(argv) {
  const out = { n: DEFAULT_N, only: null, help: false, seedFrom: 1, set: [], part: null, workers: availableParallelism() };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--quick') out.n = QUICK_N;
    else if (a === '--seed-from') out.seedFrom = Number(argv[(i += 1)]);
    else if (a === '--set') out.set.push(String(argv[(i += 1)]));
    else if (a === '--part') out.part = Number(argv[(i += 1)]);
    else if (a === '--workers') out.workers = Number(argv[(i += 1)]);
    else if (a === '--n') out.n = Number(argv[(i += 1)]);
    else if (a.startsWith('--n=')) out.n = Number(a.slice(4));
    else if (a === '--only') out.only = String(argv[(i += 1)]).split(',').map((s) => s.trim().toUpperCase());
    else if (a.startsWith('--only=')) out.only = a.slice(7).split(',').map((s) => s.trim().toUpperCase());
    else if (a === '--help' || a === '-h') out.help = true;
    else {
      process.stderr.write('知らない引数: ' + a + '\n');
      process.exit(2);
    }
  }
  const fail = (message) => {
    process.stderr.write(message + '\n');
    process.exit(2);
  };
  if (!Number.isSafeInteger(out.seedFrom) || out.seedFrom < 0) fail('--seed-from は0以上の整数にしてください');
  if (!Number.isSafeInteger(out.workers) || out.workers < 1) fail('--workers は1以上の整数にしてください');
  if (out.part !== null && ![1, 2, 3].includes(out.part)) fail('--part は 1・2・3 のどれかにしてください');
  if (!Number.isSafeInteger(out.n) || out.n < 10) fail('--n は10以上の整数にしてください');
  return out;
}

// ---------------------------------------------------------------------------
// 表
// ---------------------------------------------------------------------------
function width(text) {
  let w = 0;
  for (const ch of String(text)) w += /[　-鿿＀-｠゠-ヿ]/.test(ch) ? 2 : 1;
  return w;
}
function pad(text, to) {
  return text + ' '.repeat(Math.max(0, to - width(text)));
}
function table(rows, headers) {
  const widths = headers.map((h, i) => Math.max(width(h), ...rows.map((r) => width(String(r[i])))));
  const line = (cells) => '| ' + cells.map((c, i) => pad(String(c), widths[i])).join(' | ') + ' |';
  const sep = '|' + widths.map((w) => '-'.repeat(w + 2)).join('|') + '|';
  return [line(headers), sep].concat(rows.map((r) => line(r))).join('\n');
}

const pct = (v) => (v * 100).toFixed(1) + '%';
const pt = (v) => (v >= 0 ? '+' : '') + (v * 100).toFixed(1) + 'pt';
const print = (text) => process.stdout.write(text + '\n\n');

// 不変条件の表と、最後の「結果:」の行 → 終了コード。results：{ id, label, ok, actual, target }
function printChecks(results, only) {
  const shown = only ? results.filter((r) => only.includes(r.id)) : results;
  print(table(shown.map((r) => [r.id, r.label, r.target, r.actual, r.ok ? '合格' : '不合格']), ['番号', '不変条件', '目標', '実測', '判定']));
}
function finish(results) {
  const passed = results.filter((r) => r.ok).length;
  process.stdout.write('結果: ' + passed + '/' + results.length + ' 合格\n');
  return passed === results.length ? 0 : 1;
}

// ---------------------------------------------------------------------------
// 測る
// ---------------------------------------------------------------------------

// 測る組。ADVISED は「おすすめのままの人」（勧誘・個人メニュー・夏の予算・並び・朝の2択・声の札の全部で、おすすめを選ぶ）。ほかの組は、そこから1つだけ替える。
// どの組も同じシードを順に使うので、同じ番目どうしは、同じ部員・候補・ライバルの契約になる。
//   part：--part で分けるときの番号（省いたら、どれにも入る）。main：人数を MAIN_TIMES 倍に。only：参考だけ（人数は4分の1）
const ADVISED = { recruit: 'advised', place: 'advised', menu: 'advised', lineup: 'advised', call: 'advised', swap: 'advised' };
const cardGroup = (label, call) => ({ label: 'いつも「' + label + '」（手にあれば）', part: 2, ai: { ...ADVISED, call } });
const GROUPS = {
  advised: { label: 'おすすめのまま', main: true, ai: ADVISED },
  chance: { label: 'でたらめ（並びはいちばん速いもの）', part: 1, ai: { recruit: 'random', place: 'random', menu: 'random', lineup: 'advised', call: 'random', swap: 'random' } },
  left: { label: '声の札は、いつも左', part: 1, ai: { ...ADVISED, call: 'left' } },
  plain: { label: 'メニューなし', part: 1, ai: { ...ADVISED, menu: 'none' } },
  silent: { label: '声の札と朝の2択を使わない', part: 1, main: true, ai: { ...ADVISED, call: 'none', swap: 'none' } }, // 雪の番狂わせを測る人（docs/decisions.md D-075）
  sales: { label: 'いつも営業', part: 2, ai: { ...ADVISED, place: 'sellAlways' } },
  gamble: { label: 'いつも賭けの大きい候補', part: 2, ai: { ...ADVISED, recruit: 'gamble' } },
  push: cardGroup('行け！', 'push'),
  calm: cardGroup('落ち着け', 'calm'),
  water: cardGroup('給水', 'water'),
  cheer: cardGroup('大声援', 'cheer'),
  front: cardGroup('前に付け', 'front'),
  secret: cardGroup('秘策', 'secret'),
  zone: cardGroup('ゾーン', 'zone'),
  famed: { label: 'おすすめのまま・評判100から', part: 3, prestige: 100, ai: ADVISED },
  easy: { label: 'おすすめのまま・接待', part: 3, mode: 'easy', ai: ADVISED },
  // 参考だけ
  rough: { label: 'いつも悪路型の候補', part: 3, only: true, ai: { ...ADVISED, recruit: 'rough' } },
  suit: { label: 'メニューは、いま得意な区間', part: 3, only: true, ai: { ...ADVISED, menu: 'suit' } },
  use: { label: '夏は、いちばん高い所', part: 3, only: true, ai: { ...ADVISED, place: 'use' } },
  sell: { label: '1年目の夏だけ営業・ほかはいちばん高い所', part: 3, only: true, ai: { ...ADVISED, place: 'sell' } },
  home: { label: 'いつも自校', part: 3, only: true, ai: { ...ADVISED, place: 'home' } },
  abroad: { label: 'いつも海外（足りなければ自校）', part: 3, only: true, ai: { ...ADVISED, place: 'abroad' } },
  dealer: { label: '4区から引き直す', part: 3, only: true, ai: { ...ADVISED, call: 'dealer' } },
};
const FIXED = ['sales', 'gamble', 'push', 'calm', 'water', 'cheer', 'front', 'secret', 'zone']; // 1つのことだけをくり返す組
const groupsIn = (part) => Object.fromEntries(Object.entries(GROUPS).filter(([, g]) => part === null || !g.part || g.part === part));
const CHUNK = 20; // 1回に渡す人数（契約は最長10年なので、少なめに区切る）

// 組ごとの Dopa.sim.careers の結果。分担して回すが、並びはシードの順にそろえるので、結果は分担の数で変わらない
async function runGroups(opts) {
  const parts = {};
  const jobs = [];
  for (const [key, { main = false, only = false, mode = 'normal', prestige = 0, ai }] of Object.entries(groupsIn(opts.part))) {
    const total = Math.ceil(main ? opts.n * MAIN_TIMES : only ? opts.n / 4 : opts.n);
    parts[key] = [];
    for (let from = 0; from < total; from += CHUNK) {
      jobs.push({ key, at: from / CHUNK, options: { n: Math.min(CHUNK, total - from), mode, prestige, ai, seedFrom: opts.seedFrom + from } });
    }
  }
  const work = () =>
    new Promise((done, failed) => {
      const worker = new Worker(fileURLToPath(import.meta.url), { workerData: { set: opts.set } });
      let job = null;
      const next = () => {
        job = jobs.shift();
        if (job) worker.postMessage(job.options);
        else worker.terminate().then(done);
      };
      worker.on('message', (rows) => {
        parts[job.key][job.at] = rows;
        next();
      });
      worker.on('error', failed);
      next();
    });
  await Promise.all(Array.from({ length: opts.workers }, work));
  return Object.fromEntries(Object.entries(parts).map(([key, list]) => [key, list.flat()]));
}

// 1年あたりの優勝（優勝の数 ÷ 務めた年の数。走れなかった年も数える）→ { mean, pull }。
// pull は、契約（1行）ごとの「割合をどれだけ動かすか」。同じ契約の年どうしは似るので、標準誤差は年ではなく契約を単位に出す
function yearlyWins(rows) {
  const years = rows.reduce((sum, r) => sum + r.years.length, 0);
  const mean = rows.reduce((sum, r) => sum + r.wins, 0) / years;
  return { mean, pull: rows.map((r) => ((r.wins - mean * r.years.length) * rows.length) / years) };
}
// 契約ごとの値（平均はほぼ0）の、平均の標準誤差
const seOf = (pull) => Math.sqrt(pull.reduce((x, v) => x + v * v, 0) / (pull.length - 1) / pull.length);
// 1年あたりの優勝の差（a − b）と、比（a ÷ b）。a と b は同じシードの順（人数が違えば、少ないほうにそろえる）
function winGap(a, b) {
  const n = Math.min(a.length, b.length);
  const [x, y] = [a, b].map((rows) => yearlyWins(rows.slice(0, n)));
  return { mean: x.mean - y.mean, se: seOf(x.pull.map((v, i) => v - y.pull[i])), a: x.mean, b: y.mean };
}
function winTimes(a, b) {
  const n = Math.min(a.length, b.length);
  const [x, y] = [a, b].map((rows) => yearlyWins(rows.slice(0, n)));
  const mean = x.mean / y.mean;
  return { mean, se: seOf(x.pull.map((v, i) => (v - mean * y.pull[i]) / y.mean)), a: x.mean, b: y.mean };
}

const place = (v) => (v === null ? '—' : v.toFixed(2));

// ---------------------------------------------------------------------------
// 天候ごとの正月（docs/backlog.md「段2の不変条件と、自動プレイ」）。数えるのは、正月を走った年だけ
// ---------------------------------------------------------------------------
const isSnowy = (y) => y.weather.out === 'snow' || y.weather.back === 'snow'; // 1日でも雪
const isSunny = (y) => y.weather.out === 'sunny' && y.weather.back === 'sunny'; // 2日とも晴れ
const shiftOf = (y) => Math.abs(y.rank - y.power); // 順位のずれ：本番の順位と、実力順位の差

// test に合う年の、valueOf の平均。sum・n は全体の合計と数。
// pull は、契約（1行）ごとの「平均をどれだけ動かすか」。同じ契約の年どうしは似るので、標準誤差は年ではなく契約を単位に出す
function racesMean(rows, test, valueOf) {
  const parts = rows.map((r) => r.years.filter((y) => y.ran && y.weather && test(y)).map(valueOf));
  const n = parts.reduce((x, list) => x + list.length, 0);
  const sum = parts.reduce((x, list) => x + list.reduce((a, b) => a + b, 0), 0);
  const mean = n ? sum / n : null;
  return { sum, n, mean, pull: parts.map((list) => (n ? (list.reduce((a, b) => a + (b - mean), 0) * rows.length) / n : 0)) };
}
// 平均の比（a ÷ b）。どちらかが0件なら null
const meanTimes = (a, b) => (a.n && b.sum ? { value: a.mean / b.mean, se: seOf(a.pull.map((v, i) => (v - (a.mean / b.mean) * b.pull[i]) / b.mean)) } : null);

// 雪の番狂わせ：順位のずれの平均の、雪の大会 ÷ 2日とも晴れの大会 → { times（どちらかが0件なら null）, snowy, sunny }
function upsetOf(rows) {
  const [snowy, sunny] = [isSnowy, isSunny].map((test) => racesMean(rows, test, shiftOf));
  return { times: meanTimes(snowy, sunny), snowy, sunny };
}
const upsetText = ({ times, snowy, sunny }) => (times ? times.value.toFixed(2) + '倍（±' + times.se.toFixed(3) + '）（' + place(snowy.mean) + ' と ' + place(sunny.mean) + '）' : '0件');

// ---------------------------------------------------------------------------
// 不変条件（企画書「バランス設計」の表と同じ番号・同じ目標）
// rows：組ごとの Dopa.sim.careers の結果（回した組だけ）。stats：組ごとの Dopa.sim.summary
// → { results: [{ id, label, ok, actual, target }]（回した組で測れる条件だけ）, sure：差の標準誤差が足りているか }
// ---------------------------------------------------------------------------
export function judge(rows, stats) {
  const results = [];
  let sure = true;
  // needs の組を全部回したときだけ測る。measure() → { ok, actual }
  const check = (id, label, target, needs, measure) => {
    if (needs.every((key) => rows[key])) results.push({ id, label, target, ...measure() });
  };
  const within = (value, min, max) => value !== null && value >= min - TINY && value <= max + TINY;
  // 標準誤差が大きいうちは、差が足りていても合格にしない
  const enough = (measured, max = MAX_SE) => {
    if (!(measured.se <= max)) sure = false;
    return measured.se <= max;
  };
  const gapText = ({ mean, se }) => (mean >= 0 ? '+' : '') + (mean * 100).toFixed(2) + 'pt（±' + (se * 100).toFixed(2) + '）';
  const rateText = (value, n) => pct(value) + '（±' + (100 * Math.sqrt((value * (1 - value)) / n)).toFixed(1) + '）';
  const main = stats.advised;

  check('I1', 'おすすめのままの人が、契約のうちに1回でも優勝する', '45〜60%', ['advised'], () => ({ ok: within(main.winRate, 0.45, 0.6), actual: rateText(main.winRate, main.n) }));
  check('I2', 'その人の、1年あたりの優勝（走れなかった年も数える）', '8〜14%', ['advised'], () => {
    const { mean, pull } = yearlyWins(rows.advised);
    return { ok: within(mean, 0.08, 0.14), actual: (mean * 100).toFixed(2) + '%（±' + (seOf(pull) * 100).toFixed(2) + '）' };
  });
  check('I3', '1年目の予選会に落ちる', '15〜30%', ['advised'], () => ({ ok: within(main.firstQualifierFailRate, 0.15, 0.3), actual: rateText(main.firstQualifierFailRate, main.n) }));
  check('I4', '解任で終わる', '5〜15%', ['advised'], () => ({ ok: within(main.dismissedRate, 0.05, 0.15), actual: rateText(main.dismissedRate, main.n) }));
  check('I5', '平均順位が、1年目から4年目まで毎年よくなる', '毎年', ['advised'], () => {
    const ranks = main.meanRankByYear.slice(0, 4);
    return { ok: ranks.every((r, i) => r !== null && (i === 0 || (ranks[i - 1] !== null && r < ranks[i - 1]))), actual: ranks.map(place).join(' → ') };
  });
  check('I6', '雪だるまにならない：7〜10年目の1年あたりの優勝が、4年目の何倍か', '1.8倍以下、10年目でも 30% 以下', ['advised'], () => {
    const wins = main.winsByYear;
    const late = wins.slice(6, 10);
    const count = late.reduce((sum, y) => sum + y.n, 0);
    const mean = count ? late.reduce((sum, y) => sum + y.winRate * y.n, 0) / count : 0;
    const times = wins[3].winRate > 0 ? mean / wins[3].winRate : null;
    return { ok: within(times, 0, 1.8) && within(wins[9].winRate, 0, 0.3), actual: (times === null ? '—' : times.toFixed(2) + '倍') + '（' + pct(mean) + ' と ' + pct(wins[3].winRate) + '）／10年目 ' + pct(wins[9].winRate) };
  });
  const better = (id, label, target, key, min) =>
    check(id, label, target, ['advised', key], () => {
      const gap = winGap(rows.advised, rows[key]);
      const isSure = enough(gap);
      return { ok: isSure && gap.mean >= min - TINY, actual: gapText(gap) + '（' + pct(gap.a) + ' と ' + pct(gap.b) + '）' };
    });
  better('I7', 'おすすめに意味がある：でたらめに選ぶ人（並びはいちばん速いもの）より、1年あたりの優勝が高い', '+4pt 以上', 'chance', 0.04);
  better('I8', '声の札：おすすめを選ぶ人が、いつも左の札を選ぶ人より、1年あたりの優勝が高い', '+1pt 以上', 'left', 0.01);
  better('I9', '個人メニュー：おすすめの人が、メニューなしの人より、1年あたりの優勝が高い', '+2pt 以上', 'plain', 0.02);
  check('I10', '1つの正解がない：いつも営業・賭けの大きい候補・同じ札（手にあれば必ず）が、おすすめを上回らない', 'どれも +0.5pt まで', ['advised', ...FIXED], () => {
    const gaps = FIXED.map((key) => winGap(rows[key], rows.advised));
    const isSure = gaps.map((gap) => enough(gap)).every(Boolean);
    return { ok: isSure && gaps.every((gap) => gap.mean <= 0.005 + TINY), actual: FIXED.map((key, i) => GROUPS[key].label.replace(/^いつも|（手にあれば）$/g, '') + ' ' + gapText(gaps[i])).join('・') };
  });
  const timesText = ({ mean, se, a, b }) => mean.toFixed(2) + '倍（±' + se.toFixed(2) + '）（' + pct(a) + ' と ' + pct(b) + '）';
  check('I11', '評判100から始めると、評判0より優勝しやすいが、必ずではない（1年あたり）', '1.3〜2.5倍', ['advised', 'famed'], () => {
    const times = winTimes(rows.famed, rows.advised);
    return { ok: within(times.mean, 1.3, 2.5), actual: timesText(times) };
  });
  check('I12', '接待の1年あたりの優勝は、通常より高い', '3倍以上', ['advised', 'easy'], () => {
    const times = winTimes(rows.easy, rows.advised);
    return { ok: times.mean >= 3 - TINY, actual: timesText(times) };
  });
  check('I13', '雪は番狂わせ：声の札と朝の2択を使わない人の、順位のずれの平均（雪の大会 ÷ 2日とも晴れの大会）', '1.4倍以上', ['advised', 'silent'], () => {
    const { times, snowy, sunny } = upsetOf(rows.silent);
    if (!times) return { ok: false, actual: '0件' };
    const isSure = enough(times, MAX_SE_TIMES);
    return { ok: isSure && times.value >= 1.4 - TINY, actual: upsetText({ times, snowy, sunny }) };
  });
  check('I14', 'お金が余らない：契約の終わりの残り ÷ 最後の年の収入', '半分以下', ['advised'], () => {
    const left = rows.advised.reduce((sum, r) => sum + r.moneyLeft, 0);
    const income = rows.advised.reduce((sum, r) => sum + r.years[r.years.length - 1].income, 0);
    const n = rows.advised.length;
    return { ok: left * 2 <= income, actual: (left / income).toFixed(2) + '（' + (left / n).toFixed(1) + '万円 ÷ ' + (income / n).toFixed(1) + '万円）' };
  });
  check('I15', '全員が終わりに着く（10年か解任）。1年のスピンの数', '12・11・4 ちょうど', ['advised'], () => {
    // 1年のスピン：予選会ありで走った年・免除の年・予選落ちの年。1件もない種類は、確かめていないので合格にしない
    const kinds = { 予選会あり: [12, (y) => y.passed === true], 免除: [11, (y) => y.exempt], 予選落ち: [4, (y) => y.passed === false] };
    const all = Object.values(rows).flat();
    const years = all.flatMap((r) => r.years);
    const spins = Object.entries(kinds).map(([name, [want, test]]) => {
      const seen = [...new Set(years.filter(test).map((y) => y.spins))].sort((a, b) => a - b);
      return { ok: seen.length === 1 && seen[0] === want, text: name + ' ' + (seen.join('・') || '0件') };
    });
    const unfinished = all.filter((r) => !r.ended || (r.ending !== 'dismissed' && r.years.length !== main.winsByYear.length)).length;
    return { ok: unfinished === 0 && Object.values(stats).every((s) => s.spinsOk) && spins.every((s) => s.ok), actual: '未完 ' + unfinished + '人 / ' + spins.map((s) => s.text).join('、') };
  });
  return { results, sure };
}

// 勧誘で選んだ人のうちの割合。kinds：key を持つものの一覧。field：picked の 'type'・'read'・'pace'
const shares = (picked, kinds, field) => kinds.map((kind) => pct(picked.filter((p) => p[field] === kind.key).length / picked.length));

async function measure(opts, Dopa) {
  const changed = opts.set.map((text) => override(Dopa.config, text));
  const started = Date.now();
  const rows = await runGroups(opts);
  const elapsed = ((Date.now() - started) / 1000).toFixed(1);
  const stats = Object.fromEntries(Object.entries(rows).map(([key, list]) => [key, Dopa.sim.summary(list)]));
  const { results, sure } = judge(rows, stats);
  const keys = Object.keys(rows);

  print('ドパ襷 バランス検証（1つの組に ' + opts.n + '人、おすすめのままの人と、雪を測る人は ' + rows.advised.length + '人、参考の組は ' + Math.ceil(opts.n / 4) + '人／シード ' + opts.seedFrom + ' から／' + elapsed + '秒' + (opts.part ? '／3つに分けた ' + opts.part + ' つ目' : '') + '）');
  if (changed.length) print('一時的に替えた値（config.js は元のまま）:\n' + changed.map((line) => '  ' + line).join('\n'));
  if (opts.n < DEFAULT_N) print('注意: 人数が ' + opts.n + '人 なので、率は当てになりません（既定の ' + DEFAULT_N + '人 以上で測ってください）。');
  if (opts.part) print('注意: ' + results.length + 'つの条件だけを測りました。残りは、ほかの --part で測ります。');
  if (!sure) print('注意: 差の標準誤差が、決まりの上限（1年あたりの優勝は ' + (MAX_SE * 100).toFixed(1) + 'pt、雪の番狂わせは ' + MAX_SE_TIMES + '倍）を超えたものがあります。超えたものは合格にしません（人数を増やしてください）。');
  printChecks(results, opts.only);

  print('## 参考：組ごと（条件の合否には、上の表の値だけを使う）');
  const { endings } = Dopa.config.contract;
  print(
    table(
      keys.map((key) => {
        const s = stats[key];
        const gap = key === 'advised' ? null : winGap(rows[key], rows.advised);
        const rate = (ending) => pct(rows[key].filter((r) => r.ending === ending.key).length / s.n);
        return [GROUPS[key].label, s.n, pct(s.winRate), pct(s.yearWinRate), gap ? pt(gap.mean) + '（±' + (gap.se * 100).toFixed(2) + '）' : '—', ...endings.map(rate), pct(s.firstQualifierFailRate), place(s.meanRank)];
      }),
      ['組', 'n', '契約で優勝', '1年あたり', 'おすすめとの差（1年あたり）', ...endings.map((e) => e.label), '1年目の予選落ち', '平均順位'],
    ),
  );
  const { member, contract, race, call, train } = Dopa.config;
  const everyYear = Array.from({ length: contract.years }, (_, i) => i + 1);
  const yearsOf = (key, no) => rows[key].flatMap((r) => r.years).filter((y) => no === undefined || y.year === no);
  const rateOf = (list, test) => (list.length ? pct(list.filter(test).length / list.length) : '—');
  const meanOf = (list, valueOf, digits = 0) => (list.length ? (list.reduce((sum, y) => sum + valueOf(y), 0) / list.length).toFixed(digits) : '—');
  const yearly = (label, cell) => [label, ...everyYear.map((no) => cell(yearsOf('advised', no))), cell(yearsOf('advised'))];
  const ranIn = (list) => list.filter((y) => y.ran);
  // 朝の2択が出た割合：この人は、聞かれたら必ず従うので、入れ替えの数 ÷ 朝の数（正月1つに2回）
  const morningsOf = (list) => (list.length ? pct(list.reduce((sum, y) => sum + y.swaps, 0) / (2 * list.length)) : '—');
  print('## 参考：おすすめのままの人の、年ごと（率は、その年を務めた契約の中での割合。評判・部費は、その年の終わり。社数は、成績で動く前。朝の2択は、正月の朝1つあたり。その下の行は、2日とも晴れでない正月だけ。メニューの秒は、個人メニューで8人が速くなった秒の平均）');
  print(
    table(
      [
        yearly('務めた契約', (list) => list.length),
        yearly('優勝', (list) => rateOf(list, (y) => y.rank === 1)),
        yearly('シード権', (list) => rateOf(list, (y) => y.ran && y.rank <= race.seedRank)),
        yearly('予選落ち', (list) => rateOf(list, (y) => !y.ran)),
        yearly('平均順位', (list) => meanOf(ranIn(list), (y) => y.rank, 2)),
        yearly('朝の2択が出た', (list) => morningsOf(ranIn(list))),
        yearly('　2日とも晴れでない', (list) => morningsOf(ranIn(list).filter((y) => y.weather.out !== 'sunny' && y.weather.back !== 'sunny'))),
        yearly('メニューの秒', (list) => meanOf(ranIn(list).filter((y) => y.menuSec !== null), (y) => y.menuSec, 1)),
        yearly('評判', (list) => meanOf(list, (y) => y.prestige.after)),
        yearly('評判で続投', (list) => rateOf(list, (y) => y.spared)),
        yearly('春の収入', (list) => meanOf(list, (y) => y.income)),
        yearly('部費の残り', (list) => meanOf(list, (y) => y.money)),
        yearly('スポンサー', (list) => meanOf(list, (y) => y.sponsors, 1)),
        ...train.places.map((p) => yearly('夏は' + p.label, (list) => rateOf(list, (y) => y.places[train.seasons.indexOf(train.placeSeason)] === p.key))),
      ],
      ['年', ...everyYear.map((no) => no + '年目'), '全部'],
    ),
  );
  print('## 参考：1年あたりの優勝、年ごと（1年目から。その年を務めた契約の中での割合）と、正月を走った年の平均順位');
  print(table(keys.map((key) => [GROUPS[key].label, stats[key].winsByYear.map((y) => (y.n ? pct(y.winRate) : '—')).join(' → '), stats[key].meanRankByYear.map(place).join(' → ')]), ['組', '優勝', '平均順位']));
  const reads = member.tiers.flatMap((t) => t.reads);
  const recruits = keys.filter((key) => ['advised', 'chance', 'gamble', 'rough'].includes(key));
  print('## 参考：勧誘で選んだ人の見立て・素質・型（全部の年）');
  print(
    table(
      recruits.map((key) => {
        const picked = yearsOf(key).flatMap((y) => y.picked);
        return [GROUPS[key].label, ...shares(picked, reads, 'read'), ...shares(picked, member.paces, 'pace'), ...shares(picked, member.types, 'type')];
      }),
      ['組', ...reads.map((r) => r.label), ...member.paces.map((p) => p.label), ...member.types.map((t) => t.label)],
    ),
  );
  const callers = keys.filter((key) => !['silent'].includes(key) && !GROUPS[key].only);
  print('## 参考：おすすめのままの人が使った声の札の割合と、ほかの組（走った区間の全部のうち）');
  print(
    table(
      callers.map((key) => {
        const used = yearsOf(key).flatMap((y) => y.calls);
        return [GROUPS[key].label, used.length, ...call.kinds.map((kind) => rateOf(used, (c) => c.key === kind.key))];
      }),
      ['組', '区間', ...call.kinds.map((kind) => kind.label)],
    ),
  );
  print('## 参考：夏の行き先の割合（全部の年）');
  print(table(keys.map((key) => [GROUPS[key].label, ...train.places.map((p) => rateOf(yearsOf(key).map((y) => y.places[train.seasons.indexOf(train.placeSeason)]), (place) => place === p.key))]), ['組', ...train.places.map((p) => p.label)]));

  const races = yearsOf('advised').filter((y) => y.ran);
  const kindsOfRace = [
    ['2日とも晴れ', isSunny],
    ...race.weathers.filter((w) => w.key !== 'sunny').map((w) => ['1日でも' + w.label, (y) => y.weather.out === w.key || y.weather.back === w.key]),
    ['全部', () => true],
  ];
  print('## 参考：おすすめのままの人の、天候ごとの正月（1つの正月が2つの行に入ることがある）');
  print(
    table(
      kindsOfRace.map(([label, test]) => {
        const list = races.filter(test);
        return [label, list.length, meanOf(list, (y) => y.rank, 2), meanOf(list, (y) => y.power, 2), meanOf(list, shiftOf, 2), rateOf(list, (y) => y.rank === 1), meanOf(list, (y) => y.slips, 2), meanOf(list, (y) => y.swaps, 2), rateOf(list, (y) => y.handoffsLost > 0)];
      }),
      ['天候', '正月の数', '平均順位', '実力順位', 'ずれ', '優勝', '自校の事故', '朝の入れ替え', '繰り上げ'],
    ),
  );
  print('## 参考：雪の番狂わせ（順位のずれの平均。雪の大会 ÷ 2日とも晴れの大会）。声の札と朝の2択を使う人は、晴れの日も実力より上に来るので、その分もずれに入り、比が小さく出る');
  print(table(['silent', 'advised'].filter((key) => rows[key]).map((key) => [GROUPS[key].label, upsetText(upsetOf(rows[key]))]), ['組', '倍']));
  return finish(results);
}

// ---------------------------------------------------------------------------
// 入口
// ---------------------------------------------------------------------------
async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    process.stdout.write('使い方: node tools/sim.mjs [--n N] [--quick] [--only I1,I2] [--part 1|2|3] [--seed-from N] [--set 道=値]... [--workers N]\n');
    return;
  }
  try {
    process.exitCode = await measure(opts, loadEngine());
  } catch (e) {
    process.stderr.write('測れません: ' + (e && e.message ? e.message : e) + '\n');
    process.exitCode = 2;
  }
}

if (!isMainThread) {
  // 分担して回す側：Dopa.sim.careers の options を受け取り、結果を返す
  const engine = loadEngine();
  for (const text of workerData.set) override(engine.config, text);
  parentPort.on('message', (options) => parentPort.postMessage(engine.sim.careers(options)));
} else if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main(); // テストが judge だけを読み込むときは、測らない
}
