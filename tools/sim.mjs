#!/usr/bin/env node
// ドパ襷 バランス検証。
//
//   node tools/sim.mjs                 既定の人数で回し、不変条件 I1〜I20（企画書11節「バランス設計」）の合否を出す
//     --n N                            I1〜I4・I6・I7・I11〜I20 の人数（ほかの組は4分の1）
//     --quick                          少ない人数で素早く見る（形の確認用。率は当てにならない）
//     --only I1,I3                     見たい不変条件だけ表に出す（測るのも、最後の行で数えるのも全部）
//     --seed-from N                    シードをこの番号から順に使う（別の人たちで測りなおす）
//     --set 道=値                      数値を一時的に替えて測る。何回でも書ける。config.js は書き換えない
//                                      例：--set qualifier.line=51.5  --set reel.tiers.mid.growth=[3,5]
//                                          --set call.kinds.push.weightTimes.brake=9  --set race.sections.0.secPerPoint=1.2
//                                      配列の中は key の名前か、0から数えた番号で指す。見立ての割合・素質の確率・天候の確率は、合計が1のままになるように2つ同時に替える：
//                                          --set member.tiers.low.reads.gamble.paces.late.prob=0.55 --set member.tiers.low.reads.gamble.paces.lazy.prob=0.45
//     --skill-place use                腕を比べる条件（SKILLS）の AI の行き先を、抽選から「使い切り」に替えて測る（docs/decisions.md D-040）。
//                                      参考だけ：替えた条件は合格に数えず、終了コードは必ず 1 になる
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
const DEFAULT_N = 20000; // 既定の人数。I7・I11〜I14・I18・I19 の差の標準誤差が MAX_SE 以下になる数
const QUICK_N = 1200;
const MAX_SE = 0.003; // 優勝率の差の標準誤差の上限（docs/backlog.md T-104 の5、「自動プレイの決め方（改造）」）
const MAX_SE_TIMES = 0.03; // I15（倍）と、I16・I17（位）の標準誤差の上限（docs/backlog.md「段2の不変条件と、自動プレイ」）
const MAX_SE_PLACE = 0.06;

const SKILLS = ['I5', 'I7', 'I11', 'I12', 'I13', 'I14', 'I16']; // 腕を比べる条件（--skill-place で行き先を替えるもの。D-040）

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
  const out = { n: DEFAULT_N, only: null, help: false, seedFrom: 1, set: [], skillPlace: 'random', workers: availableParallelism() };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--quick') out.n = QUICK_N;
    else if (a === '--seed-from') out.seedFrom = Number(argv[(i += 1)]);
    else if (a === '--set') out.set.push(String(argv[(i += 1)]));
    else if (a === '--skill-place') out.skillPlace = String(argv[(i += 1)]);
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
  if (!['random', 'use'].includes(out.skillPlace)) fail('--skill-place は random か use にしてください');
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

// 不変条件の表と、最後の「結果:」の行 → 終了コード。results：{ id, label, ok, actual, target, reference }。
// reference：測り方を替えた参考。値が足りていても、合格に数えない
function printChecks(results, only) {
  const shown = only ? results.filter((r) => only.includes(r.id)) : results;
  print(table(shown.map((r) => [r.id, r.label, r.target, r.actual, r.reference ? '参考（' + (r.ok ? '足りている' : '足りない') + '）' : r.ok ? '合格' : '不合格']), ['番号', '不変条件', '目標', '実測', '判定']));
}
function finish(results) {
  const passed = results.filter((r) => r.ok && !r.reference).length;
  process.stdout.write('結果: ' + passed + '/' + results.length + ' 合格\n');
  return passed === results.length ? 0 : 1;
}

// ---------------------------------------------------------------------------
// 測る
// ---------------------------------------------------------------------------

// 測る組。決め方の中身は docs/backlog.md「自動プレイの決め方」と「自動プレイの決め方（改造）」・「段2の不変条件と、自動プレイ」・「段3の不変条件と、自動プレイ」。
// どの組も同じシードを順に使うので、同じ番目どうしは、同じ部員・候補・ライバルの契約になる
const FIT = { recruit: 'total', place: 'random', menu: 'advised', lineup: 'fit', call: 'none' };
const GROUPS = {
  fit: { label: '合う区間', full: true, mode: 'normal', prestige: 0, ai: FIT },
  advised: { label: '合う区間・札はおすすめ', full: true, mode: 'normal', prestige: 0, ai: { ...FIT, call: 'advised' } },
  anyCard: { label: '合う区間・札はでたらめ', full: true, mode: 'normal', prestige: 0, ai: { ...FIT, call: 'random' } },
  rarest: { label: '合う区間・札はレア度の高い順', full: true, mode: 'normal', prestige: 0, ai: { ...FIT, call: 'rarest' } },
  pace: { label: '合う区間・勧誘は見積もり', full: true, mode: 'normal', prestige: 0, ai: { ...FIT, recruit: 'pace' } },
  type: { label: '合う区間・勧誘は向く区間も', full: true, mode: 'normal', prestige: 0, ai: { ...FIT, recruit: 'type' } },
  gamble: { label: '合う区間・勧誘は賭けの大きい順', full: true, mode: 'normal', prestige: 0, ai: { ...FIT, recruit: 'gamble' } },
  safe: { label: '合う区間・勧誘は賭けの小さい順', full: true, mode: 'normal', prestige: 0, ai: { ...FIT, recruit: 'safe' } },
  mark: { label: '合う区間・勧誘は補強の印', full: true, mode: 'normal', prestige: 0, ai: { ...FIT, recruit: 'mark' } },
  ready: { label: '合う区間・雪に備える', full: true, mode: 'normal', prestige: 0, ai: { ...FIT, lineup: 'forecast', call: 'snow', swap: 'morning' } },
  rough: { label: '合う区間・勧誘は悪路型から', mode: 'normal', prestige: 0, ai: { ...FIT, recruit: 'rough' } },
  auto: { label: 'おまかせ', mode: 'normal', prestige: 0, ai: { ...FIT, lineup: 'auto' } },
  total: { label: '総合順', mode: 'normal', prestige: 0, ai: { ...FIT, lineup: 'total' } },
  random: { label: 'でたらめ', mode: 'normal', prestige: 0, ai: { ...FIT, lineup: 'random' } },
  prestige: { label: '合う区間・評判100', mode: 'normal', prestige: 100, ai: FIT },
  easy: { label: '合う区間・接待', mode: 'easy', prestige: 0, ai: FIT },
  home: { label: 'いつも自校', full: true, mode: 'normal', prestige: 0, ai: { ...FIT, place: 'home' } },
  cross: { label: 'いつもクロカン', full: true, mode: 'normal', prestige: 0, ai: { ...FIT, place: 'cross' } },
  altitude: { label: 'いつも高所', full: true, mode: 'normal', prestige: 0, ai: { ...FIT, place: 'altitude' } },
  abroad: { label: 'いつも海外', full: true, mode: 'normal', prestige: 0, ai: { ...FIT, place: 'abroad' } },
  use: { label: '部費を使い切る', full: true, mode: 'normal', prestige: 0, ai: { ...FIT, place: 'use' } },
  sell: { label: '使い切る・1年目の夏だけ営業', full: true, mode: 'normal', prestige: 0, ai: { ...FIT, place: 'sell' } },
  sellAlways: { label: '使い切る・毎年の夏に営業', full: true, mode: 'normal', prestige: 0, ai: { ...FIT, place: 'sellAlways' } },
};
// --skill-place で行き先を替える組（くらべる相手の「合う区間」は、いつもある use の組を使う）
const SKILL_GROUPS = ['advised', 'anyCard', 'rarest', 'pace', 'type', 'gamble', 'safe', 'mark', 'ready', 'rough', 'random'];
const baseOf = (skillPlace) => (skillPlace === 'use' ? 'use' : 'fit');
const aiOf = (key, skillPlace) => (SKILL_GROUPS.includes(key) ? { ...GROUPS[key].ai, place: skillPlace } : GROUPS[key].ai);
const CHUNK = 20; // 1回に渡す人数（契約は最長10年なので、少なめに区切る）

// 組ごとの Dopa.sim.careers の結果。分担して回すが、並びはシードの順にそろえるので、結果は分担の数で変わらない
async function runGroups(opts) {
  const parts = {};
  const jobs = [];
  for (const [key, { full, mode, prestige }] of Object.entries(GROUPS)) {
    const ai = aiOf(key, opts.skillPlace);
    const total = full ? opts.n : Math.ceil(opts.n / 4);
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

// 同じシードどうしの、優勝率の差（a − b）と、差の標準誤差
function winDiff(a, b) {
  const diffs = a.map((row, i) => (row.wins > 0 ? 1 : 0) - (b[i].wins > 0 ? 1 : 0));
  const mean = diffs.reduce((x, y) => x + y, 0) / diffs.length;
  const variance = diffs.reduce((x, d) => x + (d - mean) ** 2, 0) / (diffs.length - 1);
  return { mean, se: Math.sqrt(variance / diffs.length) };
}

// a と b の平均の差（a − b）が min 以上か。a・b は { sum, n } で、sum・n・min は整数。
// 平均や率を小数で引いてから比べると、差がちょうど min のときに誤差で外れうるので、分母を払って整数のまま比べる
const gapAtLeast = (a, b, min) => a.n > 0 && b.n > 0 && a.sum * b.n - b.sum * a.n >= min * a.n * b.n;
// 優勝率をパーセントの平均として（1人につき 100 か 0）、平均順位を、走った年の順位の平均として
const wonPct = (rows) => ({ sum: 100 * rows.filter((r) => r.wins > 0).length, n: rows.length });
const places = (rows) => {
  const ran = rows.flatMap((r) => r.years).filter((y) => y.ran);
  return { sum: ran.reduce((x, y) => x + y.rank, 0), n: ran.length };
};

const place = (v) => (v === null ? '—' : v.toFixed(2));

// ---------------------------------------------------------------------------
// 天候ごとの正月（docs/backlog.md「段2の不変条件と、自動プレイ」）。数えるのは、正月を走った年だけ
// ---------------------------------------------------------------------------
const isSnowy = (y) => y.weather.out === 'snow' || y.weather.back === 'snow'; // 1日でも雪
const isSunny = (y) => y.weather.out === 'sunny' && y.weather.back === 'sunny'; // 2日とも晴れ
const shiftOf = (y) => Math.abs(y.rank - y.power); // 順位のずれ：本番の順位と、実力順位の差
const rankOf = (y) => y.rank;

// test に合う年の、valueOf の平均。sum・n は全体の合計と数。
// pull は、契約（1行）ごとの「平均をどれだけ動かすか」。同じ契約の年どうしは似るので、標準誤差は年ではなく契約を単位に出す
function racesMean(rows, test, valueOf) {
  const parts = rows.map((r) => r.years.filter((y) => y.ran && y.weather && test(y)).map(valueOf));
  const n = parts.reduce((x, list) => x + list.length, 0);
  const sum = parts.reduce((x, list) => x + list.reduce((a, b) => a + b, 0), 0);
  const mean = n ? sum / n : null;
  return { sum, n, mean, pull: parts.map((list) => (n ? (list.reduce((a, b) => a + (b - mean), 0) * rows.length) / n : 0)) };
}
// 契約ごとの値（平均はほぼ0）の、平均の標準誤差
const seOf = (pull) => Math.sqrt(pull.reduce((x, v) => x + v * v, 0) / (pull.length - 1) / pull.length);
// 平均の差（a − b）と、平均の比（a ÷ b）。a と b は、同じ人数の契約から（同じ番目どうしは同じシード）。どちらかが0件なら null
const meanGap = (a, b) => (a.n && b.n ? { value: a.mean - b.mean, se: seOf(a.pull.map((v, i) => v - b.pull[i])) } : null);
const meanTimes = (a, b) => (a.n && b.sum ? { value: a.mean / b.mean, se: seOf(a.pull.map((v, i) => (v - (a.mean / b.mean) * b.pull[i]) / b.mean)) } : null);

// ---------------------------------------------------------------------------
// 不変条件（企画書「バランス設計」の表と同じ番号・同じ目標）
// rows：組ごとの Dopa.sim.careers の結果。stats：組ごとの Dopa.sim.summary。
// skillPlace：腕を比べる条件（SKILLS）の AI の行き先。'use' なら、くらべる相手を fit でなく use の組にし、その条件を参考にする
// → { results: [{ id, label, ok, actual, target, reference }], sure：I7・I11〜I19 の標準誤差が足りているか }
// ---------------------------------------------------------------------------
export function judge(rows, stats, skillPlace = 'random') {
  const { fit, random, prestige, easy } = stats;
  const base = baseOf(skillPlace);
  const vsAny = winDiff(rows.advised, rows.anyCard);
  const vsRarest = winDiff(rows.advised, rows.rarest);
  const paceVsTotal = winDiff(rows.pace, rows[base]);
  const typeVsPace = winDiff(rows.type, rows.pace);
  const gambleVsPace = winDiff(rows.gamble, rows.pace);
  const safeVsPace = winDiff(rows.safe, rows.pace);
  const gambleVsTotal = winDiff(rows.gamble, rows[base]);
  const markVsPace = winDiff(rows.mark, rows.pace);

  const results = [];
  const check = (id, label, ok, actual, target) => results.push({ id, label, ok: !!ok, actual, target, reference: skillPlace !== 'random' && SKILLS.includes(id) });
  const within = (value, min, max) => value >= min && value <= max;
  const diffText = ({ mean, se }) => pt(mean) + '（±' + (se * 100).toFixed(2) + '）';

  check('I1', '合う区間に置く AI が優勝する', within(fit.winRate, 0.1, 0.2), pct(fit.winRate), '10〜20%');
  check('I2', '同じ AI が一度もシード権を取れない（解任を含む）', within(fit.noSeedRate, 0.05, 0.2), pct(fit.noSeedRate), '5〜20%');
  check('I3', '同じ AI が解任される', within(fit.dismissedRate, 0.03, 0.1), pct(fit.dismissedRate), '3〜10%');
  check('I4', '1年目の予選会に落ちる', within(fit.firstQualifierFailRate, 0.15, 0.35), pct(fit.firstQualifierFailRate), '15〜35%');
  const placed = stats[base].meanRank;
  const skill = placed === null || random.meanRank === null ? null : random.meanRank - placed;
  check('I5', '配置の腕：平均順位の差（でたらめ − 合う区間）', gapAtLeast(places(rows.random), places(rows[base]), 3), place(skill) + '位（' + place(placed) + ' と ' + place(random.meanRank) + '）', '3位以上');
  const byYear = fit.meanRankByYear;
  check('I6', '平均順位が年を追ってよくなる', byYear.every((r, i) => r !== null && (i === 0 || (byYear[i - 1] !== null && r < byYear[i - 1]))), byYear.map(place).join(' → '), '毎年よくなる');
  // 標準誤差が大きいうちは、差が足りていても合格にしない（docs/backlog.md T-104 の5）
  const enough = (...diffs) => diffs.every((d) => d.se <= MAX_SE);
  check('I7', '札を選ぶ腕：おすすめの札の優勝率の差（±は標準誤差）', enough(vsAny, vsRarest) && vsAny.mean >= 0.01 && vsRarest.mean >= 0, 'でたらめに ' + diffText(vsAny) + ' / レア度の高い順に ' + diffText(vsRarest), 'でたらめに 1pt以上、レア度の高い順に 0pt以上');
  check('I8', '評判100 で始めたときの優勝率（評判0 より高い）', within(prestige.winRate, 0.35, 0.55) && prestige.winRate > fit.winRate, pct(prestige.winRate), '35〜55%');
  check('I9', '接待の優勝率は通常より高い', gapAtLeast(wonPct(rows.easy), wonPct(rows.fit), 20), '接待 ' + pct(easy.winRate) + ' / 差 ' + pt(easy.winRate - fit.winRate), '20pt以上');
  // 1年のスピン：予選会ありで走った年・免除の年・予選落ちの年。1件もない種類は、確かめていないので合格にしない
  const kinds = { 予選会あり: [12, (y) => y.passed === true], 免除: [11, (y) => y.exempt], 予選落ち: [4, (y) => y.passed === false] };
  const years = Object.values(rows).flat().flatMap((r) => r.years);
  const spins = Object.entries(kinds).map(([name, [want, test]]) => {
    const seen = [...new Set(years.filter(test).map((y) => y.spins))].sort((a, b) => a - b);
    return { ok: seen.length === 1 && seen[0] === want, text: name + ' ' + (seen.join('・') || '0件') };
  });
  const unfinished = Object.values(stats).reduce((n, s) => n + s.unfinished, 0);
  const spinsOk = Object.values(stats).every((s) => s.spinsOk) && spins.every((s) => s.ok);
  check('I10', '全員が終わりに着く。1年のスピンの数', unfinished === 0 && spinsOk, '未完 ' + unfinished + '人 / ' + spins.map((s) => s.text).join('、'), '12・11・4 ちょうど');
  const rates = (a, b) => '（' + pct(stats[a].winRate) + ' と ' + pct(stats[b].winRate) + '）';
  check('I11', '勧誘の腕：見立てと年を見る − 総合の高い順（優勝率の差）', enough(paceVsTotal) && paceVsTotal.mean >= 0.02, diffText(paceVsTotal) + rates('pace', base), '2pt以上');
  check('I12', '勧誘の腕：向く区間も見る − 見立てと年だけ（優勝率の差）', enough(typeVsPace) && typeVsPace.mean >= 0.01, diffText(typeVsPace) + rates('type', 'pace'), '1pt以上');
  check(
    'I13',
    '賭けに1つの正解がない：賭けの大きい順・小さい順（優勝率の差）',
    enough(gambleVsPace, safeVsPace, gambleVsTotal) && gambleVsPace.mean < 0.01 && safeVsPace.mean < 0.01 && gambleVsTotal.mean >= 0,
    '見立てに 大きい順 ' + diffText(gambleVsPace) + '・小さい順 ' + diffText(safeVsPace) + ' / 総合に 大きい順 ' + diffText(gambleVsTotal),
    '見立てに +1pt未満、総合に 0pt以上',
  );
  check('I14', '補強の印に従う − 見立てと年だけ（優勝率の差）', enough(markVsPace) && markVsPace.mean >= 0, diffText(markVsPace) + rates('mark', 'pace'), '0pt以上');

  // --- 雪（正月を走った年だけ） ---
  const shift = { snowy: racesMean(rows.fit, isSnowy, shiftOf), sunny: racesMean(rows.fit, isSunny, shiftOf) };
  const rank = { snowy: racesMean(rows.fit, isSnowy, rankOf), sunny: racesMean(rows.fit, isSunny, rankOf), advised: racesMean(rows.advised, isSnowy, rankOf), ready: racesMean(rows.ready, isSnowy, rankOf) };
  const upset = meanTimes(shift.snowy, shift.sunny);
  const readiness = meanGap(rank.advised, rank.ready); // どちらも声の札を使う人どうし
  const lean = meanGap(rank.snowy, rank.sunny);
  const steady = (measured, max) => measured !== null && measured.se <= max;
  const measuredText = (measured, unit, a, b, sign = '') =>
    measured === null ? '0件' : (sign && measured.value >= 0 ? sign : '') + measured.value.toFixed(2) + unit + '（±' + measured.se.toFixed(3) + '）（' + place(a.mean) + ' と ' + place(b.mean) + '）';
  // 目標ちょうどが小数の誤差で動かないように、分母を払ってから比べる（1.4 ＝ 7 ÷ 5）
  const upsetOk = shift.snowy.sum * shift.sunny.n * 5 >= shift.sunny.sum * shift.snowy.n * 7;
  check('I15', '雪は番狂わせ：順位のずれの平均（雪の大会 ÷ 2日とも晴れの大会）', steady(upset, MAX_SE_TIMES) && upsetOk, measuredText(upset, '倍', shift.snowy, shift.sunny), '1.4倍以上');
  check('I16', '備えの腕：雪の大会の平均順位の差（合う区間・札はおすすめ − 雪に備える）', steady(readiness, MAX_SE_PLACE) && gapAtLeast(rank.advised, rank.ready, 0.5), measuredText(readiness, '位', rank.advised, rank.ready), '0.5位以上');
  const leansNot = gapAtLeast(rank.snowy, rank.sunny, -1) && gapAtLeast(rank.sunny, rank.snowy, -1);
  check('I17', '雪が一方に寄らない：平均順位の差（雪の大会 − 2日とも晴れの大会）', steady(lean, MAX_SE_PLACE) && leansNot, measuredText(lean, '位', rank.snowy, rank.sunny, '+'), '1.0位以内');

  // --- 部費と行き先（docs/backlog.md「段3の不変条件と、自動プレイ」） ---
  const always = { home: '自校', cross: 'クロカン', altitude: '高所', abroad: '海外' };
  const vsAlways = Object.keys(always).map((key) => winDiff(rows.use, rows[key]));
  check('I18', '行き先に1つの正解がない：部費を使い切る − いつも同じ行き先（優勝率の差）', enough(...vsAlways) && vsAlways.every((d) => d.mean >= 0.01), Object.values(always).map((label, i) => label + 'に ' + diffText(vsAlways[i])).join('・'), 'どれも 1pt以上');
  const once = winDiff(rows.sell, rows.use);
  const every = winDiff(rows.sellAlways, rows.use);
  check('I19', '営業は使いどき：1年目の夏だけ営業・毎年営業 − 営業しない（優勝率の差）', enough(once, every) && once.mean >= 0 && every.mean < 0, '1年目だけ ' + diffText(once) + ' / 毎年 ' + diffText(every), '0pt以上 / 0pt未満');
  const left = rows.use.reduce((sum, r) => sum + r.moneyLeft, 0);
  const lastIncome = rows.use.reduce((sum, r) => sum + r.years[r.years.length - 1].income, 0);
  check('I20', 'お金が余らない：使い切る AI の契約の終わりの残り ÷ 最後の年の収入', left * 2 <= lastIncome, (left / lastIncome).toFixed(2) + '（' + (left / rows.use.length).toFixed(1) + '万円 ÷ ' + (lastIncome / rows.use.length).toFixed(1) + '万円）', '半分以下');
  const snowSure = steady(upset, MAX_SE_TIMES) && steady(readiness, MAX_SE_PLACE) && steady(lean, MAX_SE_PLACE);
  return { results, sure: snowSure && enough(vsAny, vsRarest, paceVsTotal, typeVsPace, gambleVsPace, safeVsPace, gambleVsTotal, markVsPace, ...vsAlways, once, every) };
}

// 勧誘で選んだ人のうちの割合。kinds：key を持つものの一覧。field：picked の 'type'・'read'・'pace'
const shares = (picked, kinds, field) => kinds.map((kind) => pct(picked.filter((p) => p[field] === kind.key).length / picked.length));

async function measure(opts, Dopa) {
  const changed = opts.set.map((text) => override(Dopa.config, text));
  const started = Date.now();
  const rows = await runGroups(opts);
  const elapsed = ((Date.now() - started) / 1000).toFixed(1);
  const stats = Object.fromEntries(Object.entries(rows).map(([key, list]) => [key, Dopa.sim.summary(list)]));
  const { results, sure } = judge(rows, stats, opts.skillPlace);

  print('ドパ襷 バランス検証（' + opts.n + '人、くらべる組は ' + Math.ceil(opts.n / 4) + '人／シード ' + opts.seedFrom + ' から／' + elapsed + '秒）');
  if (changed.length) print('一時的に替えた値（config.js は元のまま）:\n' + changed.map((line) => '  ' + line).join('\n'));
  if (opts.n < DEFAULT_N) print('注意: 人数が ' + opts.n + '人 なので、率は当てになりません（既定の ' + DEFAULT_N + '人 以上で測ってください）。');
  print('注意: 契約は最長10年になったが、目標の線は4年契約のころのまま（docs/backlog.md「T-650 が動かすもの」）。T-645 で決め直すまで、合否は強さの目安にならない。');
  if (!sure) print('注意: I7・I11〜I19 のどれかの標準誤差が、決まりの上限（優勝率は ' + MAX_SE * 100 + 'pt、倍は ' + MAX_SE_TIMES + '、順位は ' + MAX_SE_PLACE + '）を超えています。超えたものは合格にしません（人数を増やしてください）。');
  if (opts.skillPlace !== 'random') print('参考。合否に数えない：' + SKILLS.join('・') + ' の AI の行き先を、抽選から「使い切り」（' + opts.skillPlace + '）に替えて測った（docs/decisions.md D-040）。');
  printChecks(results, opts.only);

  print('## 参考：組ごと（条件の合否には、上の表の値だけを使う）');
  const { endings } = Dopa.config.contract;
  print(
    table(
      Object.entries(GROUPS).map(([key, group]) => {
        const s = stats[key];
        const rate = (ending) => pct(rows[key].filter((r) => r.ending === ending.key).length / s.n);
        const swapped = aiOf(key, opts.skillPlace).place !== group.ai.place;
        return [group.label + (swapped ? '（使い切り）' : ''), s.n, pct(s.winRate), ...endings.map(rate), pct(s.firstQualifierFailRate), place(s.meanRank), s.meanRankByYear.map(place).join(' → ')];
      }),
      ['組', 'n', '優勝率', ...endings.map((e) => e.label), '1年目の予選落ち', '平均順位', '年ごとの平均順位'],
    ),
  );
  const percents = (values) => values.map((v) => (v === null ? '—' : pct(v))).join(' → ');
  print('## 参考：1年あたりの優勝の割合と、年ごと（1年目から。その年を務めた契約の中での割合）');
  print(table(Object.entries(GROUPS).map(([key, group]) => [group.label, pct(stats[key].yearWinRate), percents(stats[key].winsByYear.map((y) => (y.n ? y.winRate : null)))]), ['組', '1年あたり', '年ごと']));
  const { member, contract, recruit, race, train } = Dopa.config;
  const yearsOf = (key, no) => rows[key].flatMap((r) => r.years).filter((y) => no === undefined || y.year === no);
  const base = baseOf(opts.skillPlace); // 腕をくらべる相手の「合う区間」
  const recruits = { [base]: '総合の高い順', pace: '見立てと年', type: '向く区間も', mark: '補強の印', gamble: '賭けの大きい順', safe: '賭けの小さい順', rough: '悪路型から' };
  const pickedBy = (key, no) => yearsOf(key, no).flatMap((y) => y.picked);
  const reads = member.tiers.flatMap((t) => t.reads);
  const everyYear = Array.from({ length: contract.years }, (_, i) => i + 1);
  const rateOf = (list, test) => (list.length ? pct(list.filter(test).length / list.length) : '—');

  // --- 部費と行き先の参考（docs/backlog.md「段3の不変条件と、自動プレイ」） ---
  const funded = ['fit', 'use', 'sell', 'sellAlways', 'home', 'cross', 'altitude', 'abroad'];
  const labelOf = (key) => (key === 'fit' ? '抽選（既定）' : GROUPS[key].label);
  const cheapest = Math.min(...train.places.map((p) => p.cost).filter((cost) => cost > 0));
  // その年の夏に、部費のかかる行き先が1つも選べない（前の年の残り ＋ その春の収入が、いちばん安い費用に足りない。春の練習は自校なので、夏まで減らない）
  const poorSummers = (row) => row.years.map((y, i) => (i ? row.years[i - 1].money : 0) + y.income < cheapest);
  const abroadHuge = (key) => yearsOf(key).flatMap((y) => y.huge.filter((_, i) => y.places[i] === 'abroad'));
  print('## 参考：行き先ごとの回数の割合、海外に行った回のうち特大以上が1本でも出た割合、夏に自校と営業しか選べない割合');
  print(
    table(
      funded.map((key) => {
        const went = yearsOf(key).flatMap((y) => y.places);
        return [labelOf(key), ...train.places.map((p) => rateOf(went, (x) => x === p.key)), rateOf(abroadHuge(key), (x) => x), rateOf(rows[key].flatMap(poorSummers), (x) => x)];
      }),
      ['行き先', ...train.places.map((p) => p.label), '海外で特大以上', '足りない夏'],
    ),
  );
  const averageOf = (key, no, field) => {
    const list = yearsOf(key, no);
    return list.length ? (list.reduce((sum, y) => sum + y[field], 0) / list.length).toFixed(field === 'sponsors' ? 2 : 0) : '—';
  };
  print('## 参考：年ごとの、春の収入・年の終わりの残り（万円）・スポンサーの社数（成績で動く前）の平均');
  print(
    table(
      funded.map((key) => [labelOf(key), ...['income', 'money', 'sponsors'].map((field) => everyYear.map((no) => averageOf(key, no, field)).join(' → ')), (rows[key].reduce((sum, r) => sum + r.moneyLeft, 0) / rows[key].length).toFixed(1)]),
      ['行き先', '収入', '残り', '社数', '契約の終わりの残り'],
    ),
  );
  print('## 参考：行き先を替えたときの I1〜I4');
  print(table(funded.map((key) => [labelOf(key), ...['winRate', 'noSeedRate', 'dismissedRate', 'firstQualifierFailRate'].map((field) => pct(stats[key][field]))]), ['行き先', 'I1 優勝', 'I2 シード権なし', 'I3 解任', 'I4 1年目の予選落ち']));

  // --- 勧誘の参考（docs/backlog.md T-611 の7） ---
  print('## 参考：勧誘で選んだ人の見立て（年ごと）');
  print(
    table(
      Object.entries(recruits).flatMap(([key, label]) => everyYear.map((no) => [label, no + '年目', ...shares(pickedBy(key, no), reads, 'read')])),
      ['勧誘', '春', ...reads.map((r) => r.label)],
    ),
  );
  print('## 参考：勧誘で選んだ人の素質と型（全部の年）と、最後の年の並びの秒（適性50との差の合計。小さいほど速い）');
  print(
    table(
      Object.entries(recruits).map(([key, label]) => {
        const last = yearsOf(key, contract.years).filter((y) => y.ran);
        const mean = last.reduce((sum, y) => sum + y.fitSec, 0) / last.length;
        return [label, ...shares(pickedBy(key), member.paces, 'pace'), ...shares(pickedBy(key), member.types, 'type'), mean.toFixed(1)];
      }),
      ['勧誘', ...member.paces.map((p) => p.label), ...member.types.map((t) => t.label), '最後の年の秒'],
    ),
  );
  // 弱点と印は、見立てと年を見る AI の春で数える
  const upTo = (n) => Array.from({ length: n + 1 }, (_, i) => i);
  print('## 参考：いまの弱点に入った割合（区間ごと）と、弱点の数（「' + recruits.pace + '」の春）');
  print(
    table(
      [...everyYear, undefined].map((no) => {
        const list = yearsOf('pace', no);
        return [no ? no + '年目' : '全部', ...race.sections.map((s) => rateOf(list, (y) => y.weak.includes(s.no))), ...upTo(recruit.weak.max).map((n) => rateOf(list, (y) => y.weak.length === n))];
      }),
      ['春', ...race.sections.map((s) => s.name), ...upTo(recruit.weak.max).map((n) => n + 'つ')],
    ),
  );
  print('## 参考：補強の印の付いた候補の数（「' + recruits.pace + '」の春）と、選んだ3人のうち印の付いた人の割合');
  print(
    table(
      [...everyYear, undefined].map((no) => {
        const list = yearsOf('pace', no);
        const mean = list.reduce((sum, y) => sum + y.marked, 0) / list.length;
        return [no ? no + '年目' : '全部', mean.toFixed(2), ...upTo(recruit.candidates).map((n) => rateOf(list, (y) => y.marked === n)), rateOf(pickedBy('pace', no), (p) => p.marked), rateOf(pickedBy('mark', no), (p) => p.marked)];
      }),
      ['春', '平均', ...upTo(recruit.candidates).map((n) => n + '人'), recruits.pace, recruits.mark],
    ),
  );
  const EARLY = 2; // この年までに取った人を数える
  const luck = (key) => {
    const took = rows.pace.map((r) => ({ won: r.wins > 0, count: r.years.filter((y) => y.year <= EARLY).flatMap((y) => y.picked).filter((p) => p.pace === key).length }));
    return [0, 1, 2, 3].map((n) => took.filter((t) => (n === 3 ? t.count >= n : t.count === n))).map((list) => (list.length ? rateOf(list, (t) => t.won) : '—') + '（' + list.length + '人）');
  };
  print('## 参考：1〜' + EARLY + '年目に取った人数ごとの優勝率（「' + recruits.pace + '」。かっこの中は契約の数）');
  print(
    table(
      ['genius', 'late', 'lazy'].map((key) => [member.paces.find((p) => p.key === key).label, ...luck(key)]),
      ['素質', '0人', '1人', '2人', '3人以上'],
    ),
  );
  print('## 参考：声の札（同じシードどうしの優勝率の差と、差の標準誤差）');
  print(
    table(
      [
        ['おすすめの札 − 声なし', 'advised', base],
        ['おすすめの札 − でたらめ（I7）', 'advised', 'anyCard'],
        ['おすすめの札 − レア度の高い順（I7）', 'advised', 'rarest'],
      ].map(([label, a, b]) => {
        const { mean, se } = winDiff(rows[a], rows[b]);
        return [label, pct(stats[a].winRate), pct(stats[b].winRate), (mean * 100).toFixed(2) + 'pt', (se * 100).toFixed(2) + 'pt'];
      }),
      ['くらべるもの', '左', '右', '差', '標準誤差'],
    ),
  );
  // --- 天候の参考（docs/backlog.md「段2の不変条件と、自動プレイ」） ---
  const racesOf = (key) => rows[key].flatMap((r) => r.years).filter((y) => y.ran);
  const meanBy = (list, valueOf) => (list.length ? place(list.reduce((sum, y) => sum + valueOf(y), 0) / list.length) : '—');
  const share = (list, test) => (list.length ? rateOf(list, test) : '—');
  const fitRaces = racesOf(base);
  const readyRaces = racesOf('ready');
  const kindsOfRace = [
    ['2日とも晴れ', isSunny],
    ...race.weathers.filter((w) => w.key !== 'sunny').map((w) => ['1日でも' + w.label, (y) => y.weather.out === w.key || y.weather.back === w.key]),
    ['1日目が雪', (y) => y.weather.out === 'snow'],
    ['2日目が雪', (y) => y.weather.back === 'snow'],
    ['全部', () => true],
  ];
  print('## 参考：天候ごとの正月（「' + GROUPS[base].label + '」。右の2つは「' + GROUPS.ready.label + '」。1つの正月が2つの行に入ることがある）');
  print(
    table(
      kindsOfRace.map(([label, test]) => {
        const list = fitRaces.filter(test);
        const ready = readyRaces.filter(test);
        return [
          label, list.length, meanBy(list, rankOf), meanBy(list, (y) => y.power), meanBy(list, shiftOf), share(list, (y) => y.rank === 1),
          meanBy(list, (y) => y.slips), meanBy(list, (y) => y.rivalSlips), share(list, (y) => y.topSlip), share(list, (y) => y.handoffsLost > 0), meanBy(ready, rankOf), share(ready, (y) => y.rank === 1),
        ];
      }),
      ['天候', '正月の数', '平均順位', '実力順位', 'ずれ', '優勝', '自校の事故', 'ライバルの事故', '上位3校のどれかに', '繰り上げ', '備え：平均順位', '備え：優勝'],
    ),
  );
  const days = fitRaces.flatMap((y) => [y.weather.out, y.weather.back]);
  print('日の数：' + race.weathers.map((w) => w.label + ' ' + days.filter((key) => key === w.key).length + '（' + share(days, (key) => key === w.key) + '）').join('、'));
  const swapped = readyRaces.reduce((sum, y) => sum + y.swaps, 0);
  print(
    '雪に会った契約：' + rateOf(rows[base], (r) => r.years.some((y) => y.ran && isSnowy(y))) +
      ' ／ 雪の正月で自校が転んだ割合：' + share(fitRaces.filter(isSnowy), (y) => y.slips > 0) + '（備えると ' + share(readyRaces.filter(isSnowy), (y) => y.slips > 0) + '）' +
      ' ／ 備えの朝の入れ替え：1つの正月に ' + (swapped / readyRaces.length).toFixed(2) + '回',
  );
  print('## 参考：勧誘と備え（同じシードどうしの優勝率の差と、差の標準誤差）');
  print(
    table(
      [
        ['見立てと年 − 総合の高い順（I11）', 'pace', base],
        ['向く区間も − 見立てと年（I12）', 'type', 'pace'],
        ['賭けの大きい順 − 見立てと年（I13）', 'gamble', 'pace'],
        ['賭けの小さい順 − 見立てと年（I13）', 'safe', 'pace'],
        ['賭けの大きい順 − 総合の高い順（I13）', 'gamble', base],
        ['補強の印 − 見立てと年（I14）', 'mark', 'pace'],
        ['いつも悪路型 − 見立てと年（+1pt 以上なら、正解が1つになっている）', 'rough', 'pace'],
        ['雪に備える − 合う区間・札はおすすめ', 'ready', 'advised'],
      ].map(([label, a, b]) => {
        const { mean, se } = winDiff(rows[a], rows[b]);
        return [label, pct(stats[a].winRate), pct(stats[b].winRate), (mean * 100).toFixed(2) + 'pt', (se * 100).toFixed(2) + 'pt'];
      }),
      ['くらべるもの', '左', '右', '差', '標準誤差'],
    ),
  );
  return finish(results);
}

// ---------------------------------------------------------------------------
// 入口
// ---------------------------------------------------------------------------
async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    process.stdout.write('使い方: node tools/sim.mjs [--n N] [--quick] [--only I1,I2] [--seed-from N] [--set 道=値]... [--skill-place use] [--workers N]\n');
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
