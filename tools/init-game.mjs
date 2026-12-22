#!/usr/bin/env node
// テンプレートから新しいゲームを始める（持ち主：PO。使い方は docs/template.md）。
//
//   node tools/init-game.mjs --name ドパ駅伝 --slug dopa-ekiden [--key dopaekiden] [--tagline "ドーパミン駅伝"] [--owner necoak] [--dry]
//
// することは3つだけ。どれも Node.js の標準機能で、外へは通信しない。
//   1. リポジトリの文字のファイルの中の、テンプレートの名前を新しいゲームの名前に替える
//        ドパ雛形 → --name、dopa-template → --slug、dopatemplate → --key、いちばん小さな育成スロット（タイトルの副題）→ --tagline、
//        necoak/<slug> → --owner/<slug>（--owner を付けたとき）
//      ただし、テンプレートそのものを指す書き方（テンプレート（`necoak/dopa-template`））と、docs/template.md は替えない
//   2. 名前が写っている基準画像（タイトルの画面）を消し、docs/backlog.md の宿題に「作り直す」行を足す
//   3. template.json に、どの版のテンプレートから作ったかを書く
//
// 2回目は動かない（template.json の game.slug が dopa-template でなければ止まる）。
// テンプレート本体のリポジトリ（git の origin が …/dopa-template）でも動かない（テンプレートを壊さないため）。
// 終わったら node tools/gate.mjs --quick を回す（docs/template.md）。git の状態は変えない。

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const FROM = { name: 'ドパ雛形', slug: 'dopa-template', key: 'dopatemplate', tagline: 'いちばん小さな育成スロット' };
const TEMPLATE_REPO = 'necoak/dopa-template';
// テンプレートそのものを指す書き方。名前を替えるときに守る
const KEEP = [`テンプレート（\`${TEMPLATE_REPO}\`）`, `"template": "${TEMPLATE_REPO}"`];
const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', '.e2e', '.gate']);
const SKIP_FILES = new Set(['docs/template.md', 'tools/init-game.mjs', 'template.json']);
const TEXT_EXT = new Set(['.md', '.js', '.mjs', '.cjs', '.json', '.html', '.css', '.sh', '.txt', '']);
// 名前が写る画面（基準画像を消して作り直す）
const NAMED_SCREENS = ['title'];

function usage(code) {
  console.log('使い方: node tools/init-game.mjs --name ドパ駅伝 --slug dopa-ekiden [--key dopaekiden] [--tagline "ドーパミン駅伝"] [--owner necoak] [--dry]');
  process.exit(code);
}

function parseArgs(argv) {
  const out = { dry: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const take = () => {
      const v = argv[++i];
      if (v === undefined || v.startsWith('--')) {
        console.error(`${a} には値が要ります`);
        usage(2);
      }
      return v;
    };
    if (a === '--name') out.name = take();
    else if (a === '--slug') out.slug = take();
    else if (a === '--key') out.key = take();
    else if (a === '--tagline') out.tagline = take();
    else if (a === '--owner') out.owner = take();
    else if (a === '--dry') out.dry = true;
    else if (a === '--help' || a === '-h') usage(0);
    else {
      console.error(`知らない引数: ${a}`);
      usage(2);
    }
  }
  if (!out.name || !out.slug) {
    console.error('--name と --slug は要ります');
    usage(2);
  }
  if (!/^dopa-[a-z0-9]+(-[a-z0-9]+)*$/.test(out.slug)) {
    console.error(`--slug は dopa- で始まる英小文字・数字・ハイフンにしてください: ${out.slug}`);
    process.exit(2);
  }
  if (out.slug === FROM.slug) {
    console.error('--slug がテンプレートと同じです');
    process.exit(2);
  }
  out.key = out.key || out.slug.replace(/-/g, '');
  if (!/^[a-z][a-z0-9]*$/.test(out.key)) {
    console.error(`--key は英小文字と数字にしてください（保存のキーに使う）: ${out.key}`);
    process.exit(2);
  }
  // 名前と副題は、JavaScript・JSON・Markdown の表の文字列にそのまま入るので、壊す文字を入れさせない
  const BAD = /[\n\r|`'"\\<>]/;
  if (BAD.test(out.name) || Array.from(out.name).length > 12) {
    console.error('--name は12文字までで、改行・縦棒・引用符・バッククォート・バックスラッシュ・< > を入れないでください');
    process.exit(2);
  }
  out.tagline = out.tagline || `${out.name}の育成スロットゲーム`;
  if (BAD.test(out.tagline) || Array.from(out.tagline).length > 24) {
    console.error('--tagline は24文字までで、改行・縦棒・引用符・バッククォート・バックスラッシュ・< > を入れないでください');
    process.exit(2);
  }
  out.owner = out.owner || 'necoak';
  if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(out.owner)) {
    console.error(`--owner は GitHub のユーザー名か組織名にしてください: ${out.owner}`);
    process.exit(2);
  }
  return out;
}

const opts = parseArgs(process.argv.slice(2));

// テンプレート本体では動かさない
const origin = spawnSync('git', ['remote', 'get-url', 'origin'], { cwd: ROOT, encoding: 'utf8' });
if (origin.status === 0 && /[/:]dopa-template(\.git)?\s*$/.test(origin.stdout)) {
  console.error(`ここはテンプレート本体のリポジトリです（origin：${origin.stdout.trim()}）。新しいゲームのリポジトリで動かしてください`);
  process.exit(1);
}

const tplPath = join(ROOT, 'template.json');
const tpl = JSON.parse(readFileSync(tplPath, 'utf8'));
if (tpl.game.slug !== FROM.slug) {
  console.error(`もう初期化されています（template.json の game.slug が ${tpl.game.slug}）。2回目は動かしません`);
  process.exit(1);
}

// ---- 1. 名前を替える ----
function walk(dir, out) {
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name);
    const rel = relative(ROOT, full).split(sep).join('/');
    if (statSync(full).isDirectory()) {
      if (!SKIP_DIRS.has(name) && rel !== 'docs/qa/shots') walk(full, out);
    } else if (!SKIP_FILES.has(rel) && TEXT_EXT.has(extname(name))) {
      out.push({ full, rel });
    }
  }
  return out;
}

function replaceAll(text) {
  // 守る書き方を目印に置き換えてから、名前を替え、目印を戻す
  let t = text;
  KEEP.forEach((k, i) => {
    t = t.split(k).join(`\u0000KEEP${i}\u0000`);
  });
  t = t.split(FROM.tagline).join(opts.tagline);
  t = t.split(FROM.name).join(opts.name);
  t = t.split(FROM.slug).join(opts.slug);
  t = t.split(FROM.key).join(opts.key);
  if (opts.owner !== 'necoak') t = t.split(`necoak/${opts.slug}`).join(`${opts.owner}/${opts.slug}`);
  KEEP.forEach((k, i) => {
    t = t.split(`\u0000KEEP${i}\u0000`).join(k);
  });
  return t;
}

const changed = [];
for (const f of walk(ROOT, [])) {
  const before = readFileSync(f.full, 'utf8');
  const after = replaceAll(before);
  if (after !== before) {
    changed.push(f.rel);
    if (!opts.dry) writeFileSync(f.full, after);
  }
}

// ---- 2. 名前が写っている基準画像を消す ----
const snapDir = join(ROOT, 'tests', 'e2e', 'screens.e2e.mjs-snapshots');
const removed = existsSync(snapDir)
  ? readdirSync(snapDir).filter((n) => NAMED_SCREENS.some((s) => n.startsWith(`${s}-`)))
  : [];
if (!opts.dry) {
  for (const n of removed) rmSync(join(snapDir, n));
  if (removed.length) {
    const backlog = join(ROOT, 'docs', 'backlog.md');
    const today = new Date().toISOString().slice(0, 10);
    const row = `| H-001 | 名前が写る画面（${NAMED_SCREENS.join('・')}）の e2e の基準画像（tools/init-game.mjs が ${removed.length}枚消した）。次の node tools/gate.mjs で e2e が書き足すので、テストエージェントと qa が見て判定してからコミットする | ${today} | 未着手 |`;
    const text = readFileSync(backlog, 'utf8').replace('| （まだない） | | | |', row);
    writeFileSync(backlog, text);
  }
}

// ---- 3. template.json ----
if (!opts.dry) {
  const next = {
    template: TEMPLATE_REPO,
    version: tpl.version,
    game: { name: opts.name, slug: opts.slug, key: opts.key, tagline: opts.tagline },
    createdFrom: { template: TEMPLATE_REPO, version: tpl.version, date: new Date().toISOString().slice(0, 10) },
  };
  writeFileSync(tplPath, `${JSON.stringify(next, null, 2)}\n`);
}

console.log(`${opts.dry ? '（--dry：書き換えていない）' : ''}${FROM.name} → ${opts.name}（${opts.owner}/${opts.slug}、保存のキー ${opts.key}、副題「${opts.tagline}」）`);
console.log(`名前を替えたファイル：${changed.length}個`);
for (const r of changed) console.log(`  ${r}`);
console.log(`${opts.dry ? '消すはずの' : '消した'}基準画像：${removed.length}枚${removed.length ? `（docs/backlog.md の宿題 H-001 に${opts.dry ? '足すはず' : '足した'}）` : ''}`);
console.log(`template.json：${opts.dry ? '書き換えるはず' : '書き換えた'}（game と createdFrom）`);
console.log('次：node tools/gate.mjs --quick（e2e の基準画像のない画面は、テストエージェントが作り直す）。そのあと docs/template.md の続き');
