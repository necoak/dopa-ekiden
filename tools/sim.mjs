#!/usr/bin/env node
// ドパ襷 バランス検証。
//
//   node tools/sim.mjs                 既定の人数で回し、不変条件 I1〜I14（企画書11節「バランス設計」）の合否を出す
//     --n N                            I1〜I4・I6・I7・I11〜I14 の人数（ほかの組は4分の1）
//     --quick                          少ない人数で素早く見る（形の確認用。率は当てにならない）
//     --only I1,I3                     見たい不変条件だけ表に出す（測るのも、最後の行で数えるのも全部）
//     --seed-from N                    シードをこの番号から順に使う（別の人たちで測りなおす）
//     --set 道=値                      数値を一時的に替えて測る。何回でも書ける。config.js は書き換えない
//                                      例：--set qualifier.line=51.5  --set reel.tiers.mid.growth=[3,5]
//                                          --set call.kinds.push.weightTimes.brake=4  --set race.sections.0.secPerPoint=1.2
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
const DEFAULT_N = 20000; // 既定の人数。I7・I11〜I14 の差の標準誤差が MAX_SE 以下になる数
const QUICK_N = 1200;
const MAX_SE = 0.003; // 優勝率の差の標準誤差の上限（docs/backlog.md T-104 の5、「自動プレイの決め方（改造）」）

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
  const out = { n: DEFAULT_N, only: null, help: false, seedFrom: 1, set: [], workers: availableParallelism() };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--quick') out.n = QUICK_N;
    else if (a === '--seed-from') out.seedFrom = Number(argv[(i += 1)]);
    else if (a === '--set') out.set.push(String(argv[(i += 1)]));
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

// 測る組。決め方の中身は docs/backlog.md「自動プレイの決め方」と「自動プレイの決め方（改造）」。
// どの組も同じシードを順に使うので、同じ番目どうしは、同じ部員・候補・ライバルの契約になる
const FIT = { recruit: 'total', policy: 'random', lineup: 'fit', call: 'none' };
const GROUPS = {
  fit: { label: '合う区間', full: true, mode: 'normal', prestige: 0, ai: FIT },
  smart: { label: '合う区間＋使い分け', full: true, mode: 'normal', prestige: 0, ai: { ...FIT, call: 'smart' } },
  push: { label: '合う区間＋いつも行け！', full: true, mode: 'normal', prestige: 0, ai: { ...FIT, call: 'push' } },
  pace: { label: '合う区間・勧誘は見積もり', full: true, mode: 'normal', prestige: 0, ai: { ...FIT, recruit: 'pace' } },
  type: { label: '合う区間・勧誘は向く区間も', full: true, mode: 'normal', prestige: 0, ai: { ...FIT, recruit: 'type' } },
  gamble: { label: '合う区間・勧誘は賭けの大きい順', full: true, mode: 'normal', prestige: 0, ai: { ...FIT, recruit: 'gamble' } },
  safe: { label: '合う区間・勧誘は賭けの小さい順', full: true, mode: 'normal', prestige: 0, ai: { ...FIT, recruit: 'safe' } },
  mark: { label: '合う区間・勧誘は補強の印', full: true, mode: 'normal', prestige: 0, ai: { ...FIT, recruit: 'mark' } },
  auto: { label: 'おまかせ', mode: 'normal', prestige: 0, ai: { ...FIT, lineup: 'auto' } },
  total: { label: '総合順', mode: 'normal', prestige: 0, ai: { ...FIT, lineup: 'total' } },
  random: { label: 'でたらめ', mode: 'normal', prestige: 0, ai: { ...FIT, lineup: 'random' } },
  prestige: { label: '合う区間・名門度100', mode: 'normal', prestige: 100, ai: FIT },
  easy: { label: '合う区間・接待', mode: 'easy', prestige: 0, ai: FIT },
  policySpeed: { label: 'いつも方針「スピード」', mode: 'normal', prestige: 0, ai: { ...FIT, policy: 'speed' } },
  policyDistance: { label: 'いつも方針「距離」', mode: 'normal', prestige: 0, ai: { ...FIT, policy: 'distance' } },
  policyHill: { label: 'いつも方針「山」', mode: 'normal', prestige: 0, ai: { ...FIT, policy: 'hill' } },
};
const CHUNK = 250; // 1回に渡す人数

// 組ごとの Dopa.sim.careers の結果。分担して回すが、並びはシードの順にそろえるので、結果は分担の数で変わらない
async function runGroups(opts) {
  const parts = {};
  const jobs = [];
  for (const [key, { full, mode, prestige, ai }] of Object.entries(GROUPS)) {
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
// 不変条件（企画書「バランス設計」の表と同じ番号・同じ目標）
// rows：組ごとの Dopa.sim.careers の結果。stats：組ごとの Dopa.sim.summary。
// → { results: [{ id, label, ok, actual, target }], sure：I7・I11〜I14 の標準誤差が足りているか }
// ---------------------------------------------------------------------------
export function judge(rows, stats) {
  const { fit, random, prestige, easy } = stats;
  const vsNone = winDiff(rows.smart, rows.fit);
  const vsPush = winDiff(rows.smart, rows.push);
  const paceVsTotal = winDiff(rows.pace, rows.fit);
  const typeVsPace = winDiff(rows.type, rows.pace);
  const gambleVsPace = winDiff(rows.gamble, rows.pace);
  const safeVsPace = winDiff(rows.safe, rows.pace);
  const gambleVsTotal = winDiff(rows.gamble, rows.fit);
  const markVsPace = winDiff(rows.mark, rows.pace);

  const results = [];
  const check = (id, label, ok, actual, target) => results.push({ id, label, ok: !!ok, actual, target });
  const within = (value, min, max) => value >= min && value <= max;
  const diffText = ({ mean, se }) => pt(mean) + '（±' + (se * 100).toFixed(2) + '）';

  check('I1', '合う区間に置く AI が優勝する', within(fit.winRate, 0.1, 0.2), pct(fit.winRate), '10〜20%');
  check('I2', '同じ AI が一度もシード権を取れない（解任を含む）', within(fit.noSeedRate, 0.05, 0.2), pct(fit.noSeedRate), '5〜20%');
  check('I3', '同じ AI が解任される', within(fit.dismissedRate, 0.03, 0.1), pct(fit.dismissedRate), '3〜10%');
  check('I4', '1年目の予選会に落ちる', within(fit.firstQualifierFailRate, 0.15, 0.35), pct(fit.firstQualifierFailRate), '15〜35%');
  const skill = fit.meanRank === null || random.meanRank === null ? null : random.meanRank - fit.meanRank;
  check('I5', '配置の腕：平均順位の差（でたらめ − 合う区間）', gapAtLeast(places(rows.random), places(rows.fit), 3), place(skill) + '位（' + place(fit.meanRank) + ' と ' + place(random.meanRank) + '）', '3位以上');
  const byYear = fit.meanRankByYear;
  check('I6', '平均順位が年を追ってよくなる', byYear.every((r, i) => r !== null && (i === 0 || (byYear[i - 1] !== null && r < byYear[i - 1]))), byYear.map(place).join(' → '), '毎年よくなる');
  // 標準誤差が大きいうちは、差が足りていても合格にしない（docs/backlog.md T-104 の5）
  const enough = (...diffs) => diffs.every((d) => d.se <= MAX_SE);
  check('I7', '声かけの腕：使い分けの優勝率の差（±は標準誤差）', enough(vsNone, vsPush) && vsNone.mean >= 0.01 && vsPush.mean >= 0.01, '声なしに ' + diffText(vsNone) + ' / いつも行け！に ' + diffText(vsPush), 'どちらも 1pt以上');
  check('I8', '名門度100 の優勝率（名門度0 より高い）', within(prestige.winRate, 0.35, 0.55) && prestige.winRate > fit.winRate, pct(prestige.winRate), '35〜55%');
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
  check('I11', '勧誘の腕：見立てと年を見る − 総合の高い順（優勝率の差）', enough(paceVsTotal) && paceVsTotal.mean >= 0.02, diffText(paceVsTotal) + rates('pace', 'fit'), '2pt以上');
  check('I12', '勧誘の腕：向く区間も見る − 見立てと年だけ（優勝率の差）', enough(typeVsPace) && typeVsPace.mean >= 0.01, diffText(typeVsPace) + rates('type', 'pace'), '1pt以上');
  check(
    'I13',
    '賭けに1つの正解がない：賭けの大きい順・小さい順（優勝率の差）',
    enough(gambleVsPace, safeVsPace, gambleVsTotal) && gambleVsPace.mean < 0.01 && safeVsPace.mean < 0.01 && gambleVsTotal.mean >= 0,
    '見立てに 大きい順 ' + diffText(gambleVsPace) + '・小さい順 ' + diffText(safeVsPace) + ' / 総合に 大きい順 ' + diffText(gambleVsTotal),
    '見立てに +1pt未満、総合に 0pt以上',
  );
  check('I14', '補強の印に従う − 見立てと年だけ（優勝率の差）', enough(markVsPace) && markVsPace.mean >= 0, diffText(markVsPace) + rates('mark', 'pace'), '0pt以上');
  return { results, sure: enough(vsNone, vsPush, paceVsTotal, typeVsPace, gambleVsPace, safeVsPace, gambleVsTotal, markVsPace) };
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

  print('ドパ襷 バランス検証（' + opts.n + '人、くらべる組は ' + Math.ceil(opts.n / 4) + '人／シード ' + opts.seedFrom + ' から／' + elapsed + '秒）');
  if (changed.length) print('一時的に替えた値（config.js は元のまま）:\n' + changed.map((line) => '  ' + line).join('\n'));
  if (opts.n < DEFAULT_N) print('注意: 人数が ' + opts.n + '人 なので、率は当てになりません（既定の ' + DEFAULT_N + '人 以上で測ってください）。');
  if (!sure) print('注意: I7・I11〜I14 のどれかの標準誤差が ' + MAX_SE * 100 + 'pt を超えています。超えたものは合格にしません（人数を増やしてください）。');
  printChecks(results, opts.only);

  print('## 参考：組ごと（条件の合否には、上の表の値だけを使う）');
  const { endings } = Dopa.config.contract;
  print(
    table(
      Object.entries(GROUPS).map(([key, group]) => {
        const s = stats[key];
        const rate = (ending) => pct(rows[key].filter((r) => r.ending === ending.key).length / s.n);
        return [group.label, s.n, pct(s.winRate), ...endings.map(rate), pct(s.firstQualifierFailRate), place(s.meanRank), s.meanRankByYear.map(place).join(' → ')];
      }),
      ['組', 'n', '優勝率', ...endings.map((e) => e.label), '1年目の予選落ち', '平均順位', '年ごとの平均順位'],
    ),
  );
  // --- 勧誘の参考（docs/backlog.md T-611 の7） ---
  const { member, contract, recruit, race } = Dopa.config;
  const recruits = { fit: '総合の高い順', pace: '見立てと年', type: '向く区間も', mark: '補強の印', gamble: '賭けの大きい順', safe: '賭けの小さい順' };
  const yearsOf = (key, no) => rows[key].flatMap((r) => r.years).filter((y) => no === undefined || y.year === no);
  const pickedBy = (key, no) => yearsOf(key, no).flatMap((y) => y.picked);
  const reads = member.tiers.flatMap((t) => t.reads);
  const everyYear = Array.from({ length: contract.years }, (_, i) => i + 1);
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
  const rateOf = (list, test) => pct(list.filter(test).length / list.length);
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
  print('## 参考：声かけ（同じシードどうしの優勝率の差と、差の標準誤差）');
  print(
    table(
      [
        ['使い分け − 声なし', 'smart', 'fit'],
        ['使い分け − いつも行け！', 'smart', 'push'],
        ['いつも行け！ − 声なし', 'push', 'fit'],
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
    process.stdout.write('使い方: node tools/sim.mjs [--n N] [--quick] [--only I1,I2] [--seed-from N] [--set 道=値]... [--workers N]\n');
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
