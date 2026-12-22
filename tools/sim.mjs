#!/usr/bin/env node
// ドパ襷 バランス検証。
//
//   node tools/sim.mjs                 既定の人数で回し、不変条件（企画書「バランス設計」）の合否を出す
//   node tools/sim.mjs --n 4000        モードごとの人数
//   node tools/sim.mjs --quick         少ない人数で素早く見る（形の確認用）
//   node tools/sim.mjs --only I1,I3    見たい不変条件だけ出す（測るのは全部）
//
// 終了コード: 0 全部合格 / 1 1つでも不合格 / 2 道具の失敗
// 最後の行は「結果: 合格数/全体 合格」（tools/gate.mjs が読む）。
//
// エンジンは src/engine/order.json の順に vm で読み込む（tests/helpers/engine.js と同じ作り）。
// ブラウザの `?sim` と同じ src/engine/sim.js を使う（docs/dev-plan.md 8節）。
//
// 新しいゲームでは、下の「不変条件」の節を企画書の表（I1〜In）に合わせて書き直す。
// 不変条件の正は docs/game-design.md の「バランス設計」の節。ここに目標を独自に足さない。

import { readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ENGINE_DIR = join(ROOT, 'src', 'engine');
const RECOMMENDED_N = 4000;

function loadEngine() {
  const sandbox = { console };
  sandbox.globalThis = sandbox;
  const context = vm.createContext(sandbox);
  const order = JSON.parse(readFileSync(join(ENGINE_DIR, 'order.json'), 'utf8'));
  for (const name of order) {
    const file = join(ENGINE_DIR, name);
    vm.runInContext(readFileSync(file, 'utf8'), context, { filename: relative(ROOT, file) });
  }
  if (!sandbox.Dopa) throw new Error('エンジンを読み込んでも globalThis.Dopa がありません');
  return sandbox.Dopa;
}

function parseArgs(argv) {
  const out = { n: RECOMMENDED_N, only: null, quick: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--quick') out.quick = true;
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
  if (out.quick) out.n = 300;
  if (!Number.isFinite(out.n) || out.n < 10) {
    process.stderr.write('--n は10以上の数にしてください\n');
    process.exit(2);
  }
  return out;
}

const opts = parseArgs(process.argv.slice(2));
if (opts.help) {
  process.stdout.write('使い方: node tools/sim.mjs [--n N] [--quick] [--only I1,I2]\n');
  process.exit(0);
}

let Dopa;
try {
  Dopa = loadEngine();
} catch (e) {
  process.stderr.write('エンジンを読み込めません: ' + (e && e.message ? e.message : e) + '\n');
  process.exit(2);
}

const started = Date.now();
const N = opts.n;
const stats = {};
for (const mode of Dopa.config.modes) stats[mode.key] = Dopa.sim.stats(Dopa.sim.many({ n: N, mode: mode.key }));
const elapsed = ((Date.now() - started) / 1000).toFixed(1);

// ---------------------------------------------------------------------------
// 不変条件（企画書「バランス設計」の表と同じ番号・同じ目標）
// ---------------------------------------------------------------------------
const results = [];
const pct = (v) => (v * 100).toFixed(1) + '%';
function check(id, label, ok, actual, target) {
  results.push({ id, label, ok: !!ok, actual, target });
}

check('I1', '通常のクリア率', stats.normal.clearRate >= 0.2 && stats.normal.clearRate <= 0.4, pct(stats.normal.clearRate), '20〜40%');
const gap = stats.easy.clearRate - stats.normal.clearRate;
check('I2', '接待のクリア率は通常より20pt以上高い', gap >= 0.2, '接待 ' + pct(stats.easy.clearRate) + ' / 差 ' + (gap * 100).toFixed(1) + 'pt', '20pt以上');
const turns = Dopa.config.game.turns;
const spinsOk = Object.values(stats).every((s) => s.spinsMin === turns && s.spinsMax === turns && s.unfinished === 0);
check('I3', '1プレイのスピン数が決めた回数', spinsOk, Object.entries(stats).map(([k, s]) => k + ' ' + s.spinsMin + '〜' + s.spinsMax).join(' / '), turns + '回ちょうど');

// ---------------------------------------------------------------------------
// 出力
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

process.stdout.write('ドパ襷 バランス検証（モードごと ' + N + '人／' + elapsed + '秒）\n\n');
if (N < RECOMMENDED_N) process.stdout.write('注意: 人数が ' + N + '人 なので、率は当てになりません（既定の ' + RECOMMENDED_N + '人 以上で測ってください）。\n\n');

const shown = opts.only ? results.filter((r) => opts.only.includes(r.id)) : results;
process.stdout.write(table(shown.map((r) => [r.id, r.label, r.target, r.actual, r.ok ? '合格' : '不合格']), ['番号', '不変条件', '目標', '実測', '判定']) + '\n\n');
process.stdout.write('## モードごと\n\n');
process.stdout.write(
  table(
    Dopa.config.modes.map((m) => [m.label, stats[m.key].n, pct(stats[m.key].clearRate), stats[m.key].totalMean.toFixed(1)]),
    ['モード', 'n', 'クリア率', '総合の平均'],
  ) + '\n\n',
);

const passed = results.filter((r) => r.ok).length;
process.stdout.write('結果: ' + passed + '/' + results.length + ' 合格\n');
process.exit(passed === results.length ? 0 : 1);
