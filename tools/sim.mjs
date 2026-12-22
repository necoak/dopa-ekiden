#!/usr/bin/env node
// ドパ襷 バランス検証。
//
//   node tools/sim.mjs                 既定の人数で回し、不変条件（企画書「バランス設計」）の合否を出す
//   node tools/sim.mjs --n 4000        モードごとの人数
//   node tools/sim.mjs --quick         少ない人数で素早く見る（形の確認用）
//   node tools/sim.mjs --only I1,I3    見たい不変条件だけ出す（測るのは全部）
//
//   node tools/sim.mjs --next          新しいエンジンで B1〜B10（企画書「ドパ襷の不変条件」）を測る。T-106 で既定にする
//     --n N                            B1〜B4・B6・B7 の人数（ほかは4分の1）
//     --seed-from N                    シードをこの番号から順に使う（別の人たちで測りなおす）
//     --set 道=値                      数値を一時的に替えて測る。何回でも書ける。config.js は書き換えない
//                                      例：--set qualifier.line=51.5  --set reel.tiers.mid.growth=[3,5]
//                                          --set call.kinds.push.weightTimes.brake=4  --set race.sections.0.secPerPoint=1.2
//                                      配列の中は key の名前か、0から数えた番号で指す
//     --workers N                      同時に動かす数（結果は変わらない。省くと CPU の数）
//
// 終了コード: 0 全部合格 / 1 1つでも不合格 / 2 道具の失敗
// 最後の行は「結果: 合格数/全体 合格」（tools/gate.mjs が読む）。
//
// エンジンは src/engine/order.json の順に読み込む（tests/helpers/engine.js の loadEngineFast と同じ作り）。
// 自動プレイと集計は src/engine/sim.js（Dopa.sim）のものを使う（docs/api.md 9.5節）。
//
// 新しいゲームでは、下の「不変条件」の節を企画書の表（I1〜In）に合わせて書き直す。
// 不変条件の正は docs/game-design.md の「バランス設計」の節。ここに目標を独自に足さない。

import { readFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ENGINE_DIR = join(ROOT, 'src', 'engine');
const RECOMMENDED_N = 4000;
const NEXT_N = 16000; // --next の人数。B7 の差の標準誤差が 0.3pt 以下になる数
const QUICK_NEXT_N = 1200;
const MAX_SE = 0.003; // B7 の差の標準誤差の上限（docs/backlog.md T-104 の5）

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
  const out = { n: null, only: null, quick: false, help: false, next: false, seedFrom: 1, set: [], workers: availableParallelism() };
  const forNext = [];
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (['--seed-from', '--set', '--workers'].includes(a)) forNext.push(a);
    if (a === '--quick') out.quick = true;
    else if (a === '--next') out.next = true;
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
  if (forNext.length && !out.next) fail(forNext[0] + ' は --next と一緒に使う');
  if (!Number.isSafeInteger(out.seedFrom) || out.seedFrom < 0) fail('--seed-from は0以上の整数にしてください');
  if (!Number.isSafeInteger(out.workers) || out.workers < 1) fail('--workers は1以上の整数にしてください');
  if (out.quick) out.n = out.next ? QUICK_NEXT_N : 300;
  if (out.n === null) out.n = out.next ? NEXT_N : RECOMMENDED_N;
  if (!Number.isFinite(out.n) || out.n < 10) {
    process.stderr.write('--n は10以上の数にしてください\n');
    process.exit(2);
  }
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
// 見本のゲームの不変条件（企画書「バランス設計」の I の表と同じ番号・同じ目標）。T-106 で消す
// ---------------------------------------------------------------------------
function measureSample(opts, Dopa) {
  const started = Date.now();
  const N = opts.n;
  const stats = {};
  for (const mode of Dopa.config.modes) stats[mode.key] = Dopa.sim.stats(Dopa.sim.many({ n: N, mode: mode.key }));
  const elapsed = ((Date.now() - started) / 1000).toFixed(1);

  const results = [];
  const check = (id, label, ok, actual, target) => results.push({ id, label, ok: !!ok, actual, target });
  check('I1', '通常のクリア率', stats.normal.clearRate >= 0.2 && stats.normal.clearRate <= 0.4, pct(stats.normal.clearRate), '20〜40%');
  const gap = stats.easy.clearRate - stats.normal.clearRate;
  check('I2', '接待のクリア率は通常より20pt以上高い', gap >= 0.2, '接待 ' + pct(stats.easy.clearRate) + ' / 差 ' + (gap * 100).toFixed(1) + 'pt', '20pt以上');
  const turns = Dopa.config.game.turns;
  const spinsOk = Object.values(stats).every((s) => s.spinsMin === turns && s.spinsMax === turns && s.unfinished === 0);
  check('I3', '1プレイのスピン数が決めた回数', spinsOk, Object.entries(stats).map(([k, s]) => k + ' ' + s.spinsMin + '〜' + s.spinsMax).join(' / '), turns + '回ちょうど');

  print('ドパ襷 バランス検証（モードごと ' + N + '人／' + elapsed + '秒）');
  if (N < RECOMMENDED_N) print('注意: 人数が ' + N + '人 なので、率は当てになりません（既定の ' + RECOMMENDED_N + '人 以上で測ってください）。');
  printChecks(results, opts.only);
  print('## モードごと');
  print(
    table(
      Dopa.config.modes.map((m) => [m.label, stats[m.key].n, pct(stats[m.key].clearRate), stats[m.key].totalMean.toFixed(1)]),
      ['モード', 'n', 'クリア率', '総合の平均'],
    ),
  );
  return finish(results);
}

// ---------------------------------------------------------------------------
// 新しいエンジンの不変条件（企画書「ドパ襷の不変条件」の B の表と同じ番号・同じ目標）
// ---------------------------------------------------------------------------

// 測る組。決め方の中身は docs/backlog.md「自動プレイの決め方」。
// どの組も同じシードを順に使うので、同じ番目どうしは、同じ部員・候補・ライバルの契約になる
const FIT = { recruit: 'rumor', policy: 'random', lineup: 'fit', call: 'none' };
const GROUPS = {
  fit: { label: '合う区間', full: true, mode: 'normal', prestige: 0, ai: FIT },
  smart: { label: '合う区間＋使い分け', full: true, mode: 'normal', prestige: 0, ai: { ...FIT, call: 'smart' } },
  push: { label: '合う区間＋いつも行け！', full: true, mode: 'normal', prestige: 0, ai: { ...FIT, call: 'push' } },
  auto: { label: 'おまかせ', mode: 'normal', prestige: 0, ai: { ...FIT, lineup: 'auto' } },
  total: { label: '総合順', mode: 'normal', prestige: 0, ai: { ...FIT, lineup: 'total' } },
  random: { label: 'でたらめ', mode: 'normal', prestige: 0, ai: { ...FIT, lineup: 'random' } },
  prestige: { label: '合う区間・名門度100', mode: 'normal', prestige: 100, ai: FIT },
  easy: { label: '合う区間・接待', mode: 'easy', prestige: 0, ai: FIT },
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

async function measureNext(opts, Dopa) {
  const changed = opts.set.map((text) => override(Dopa.config, text));
  const started = Date.now();
  const rows = await runGroups(opts);
  const elapsed = ((Date.now() - started) / 1000).toFixed(1);
  const stats = Object.fromEntries(Object.entries(rows).map(([key, list]) => [key, Dopa.sim.summary(list)]));
  const { fit, random, prestige, easy } = stats;
  const vsNone = winDiff(rows.smart, rows.fit);
  const vsPush = winDiff(rows.smart, rows.push);
  const pushVsNone = winDiff(rows.push, rows.fit);

  const results = [];
  const check = (id, label, ok, actual, target) => results.push({ id, label, ok: !!ok, actual, target });
  const within = (id, label, value, min, max) => check(id, label, value >= min && value <= max, pct(value), Math.round(min * 100) + '〜' + Math.round(max * 100) + '%');
  const place = (v) => (v === null ? '—' : v.toFixed(2));
  const diffText = ({ mean, se }) => pt(mean) + '（±' + (se * 100).toFixed(2) + '）';

  within('B1', '合う区間に置く AI が優勝する', fit.winRate, 0.1, 0.2);
  within('B2', '同じ AI が一度もシード権を取れない（解任を含む）', fit.noSeedRate, 0.05, 0.2);
  within('B3', '同じ AI が解任される', fit.dismissedRate, 0.03, 0.1);
  within('B4', '1年目の予選会に落ちる', fit.firstQualifierFailRate, 0.15, 0.35);
  const skill = fit.meanRank === null || random.meanRank === null ? null : random.meanRank - fit.meanRank;
  check('B5', '配置の腕：平均順位の差（でたらめ − 合う区間）', skill >= 3, place(skill) + '位（' + place(fit.meanRank) + ' と ' + place(random.meanRank) + '）', '3位以上');
  const byYear = fit.meanRankByYear;
  check('B6', '平均順位が年を追ってよくなる', byYear.every((r, i) => r !== null && (i === 0 || (byYear[i - 1] !== null && r < byYear[i - 1]))), byYear.map(place).join(' → '), '毎年よくなる');
  // 標準誤差が大きいうちは、差が足りていても合格にしない（docs/backlog.md T-104 の5）
  const sure = Math.max(vsNone.se, vsPush.se) <= MAX_SE;
  check('B7', '声かけの腕：使い分けの優勝率の差（±は標準誤差）', sure && vsNone.mean >= 0.01 && vsPush.mean >= 0.01, '声なしに ' + diffText(vsNone) + ' / いつも行け！に ' + diffText(vsPush), 'どちらも 1pt以上');
  within('B8', '名門度100 の優勝率（名門度0 より高い）', prestige.winRate, 0.35, 0.55);
  if (prestige.winRate <= fit.winRate) results[results.length - 1].ok = false;
  check('B9', '接待の優勝率は通常より高い', easy.winRate - fit.winRate >= 0.2, '接待 ' + pct(easy.winRate) + ' / 差 ' + pt(easy.winRate - fit.winRate), '20pt以上');
  // 1年のスピン：予選会ありで走った年・免除の年・予選落ちの年
  const kinds = { 予選会あり: [12, (y) => y.passed === true], 免除: [11, (y) => y.exempt], 予選落ち: [4, (y) => y.passed === false] };
  const years = Object.values(rows).flat().flatMap((r) => r.years);
  const spins = Object.entries(kinds).map(([name, [want, test]]) => {
    const seen = [...new Set(years.filter(test).map((y) => y.spins))].sort((a, b) => a - b);
    return { ok: seen.every((n) => n === want), text: name + ' ' + (seen.join('・') || '—') };
  });
  const unfinished = Object.values(stats).reduce((n, s) => n + s.unfinished, 0);
  const spinsOk = Object.values(stats).every((s) => s.spinsOk) && spins.every((s) => s.ok);
  check('B10', '全員が終わりに着く。1年のスピンの数', unfinished === 0 && spinsOk, '未完 ' + unfinished + '人 / ' + spins.map((s) => s.text).join('、'), '12・11・4 ちょうど');

  print('ドパ襷 バランス検証：新しいエンジン（' + opts.n + '人、くらべる組は ' + Math.ceil(opts.n / 4) + '人／シード ' + opts.seedFrom + ' から／' + elapsed + '秒）');
  if (changed.length) print('一時的に替えた値（config.js は元のまま）:\n' + changed.map((line) => '  ' + line).join('\n'));
  if (opts.n < NEXT_N) print('注意: 人数が ' + opts.n + '人 なので、率は当てになりません（既定の ' + NEXT_N + '人 以上で測ってください）。');
  if (!sure) print('注意: B7 の標準誤差が ' + MAX_SE * 100 + 'pt を超えているので、B7 は合格にしません（人数を増やしてください）。');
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
  print('## 参考：声かけ（同じシードどうしの優勝率の差と、差の標準誤差）');
  print(
    table(
      [
        ['使い分け − 声なし', stats.smart, fit, vsNone],
        ['使い分け − いつも行け！', stats.smart, stats.push, vsPush],
        ['いつも行け！ − 声なし', stats.push, fit, pushVsNone],
      ].map(([label, a, b, d]) => [label, pct(a.winRate), pct(b.winRate), (d.mean * 100).toFixed(2) + 'pt', (d.se * 100).toFixed(2) + 'pt']),
      ['くらべるもの', '左', '右', '差', '標準誤差'],
    ),
  );
  return finish(results);
}

// ---------------------------------------------------------------------------
// 入口
// ---------------------------------------------------------------------------
if (isMainThread) {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    process.stdout.write('使い方: node tools/sim.mjs [--n N] [--quick] [--only I1,I2]\n');
    process.stdout.write('        node tools/sim.mjs --next [--n N] [--quick] [--only B1,B7] [--seed-from N] [--set 道=値]... [--workers N]\n');
  } else {
    try {
      const Dopa = loadEngine();
      process.exitCode = opts.next ? await measureNext(opts, Dopa) : measureSample(opts, Dopa);
    } catch (e) {
      process.stderr.write('測れません: ' + (e && e.message ? e.message : e) + '\n');
      process.exitCode = 2;
    }
  }
} else {
  // 分担して回す側：Dopa.sim.careers の options を受け取り、結果を返す
  const engine = loadEngine();
  for (const text of workerData.set) override(engine.config, text);
  parentPort.on('message', (options) => parentPort.postMessage(engine.sim.careers(options)));
}
