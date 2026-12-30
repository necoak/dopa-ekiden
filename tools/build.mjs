#!/usr/bin/env node
// ドパ襷のビルド。src/ を読み、CSS と JavaScript をすべて埋め込んだ HTML を作る。
// Node.js の標準機能だけを使う。出力にタイムスタンプなどの揺れる値を入れず、毎回同じ結果にする。
//
// 出す1枚は2つ
// - 本番 dist/index.html      ：公開する1枚。src/ui/ のうちファイル名が selftest で始まる .js を外し、うしろに
//   かんたん版（src/simple/。docs/simple.md、D-080）を重ねたもの
// - 検査用 dist/index.test.html：かんたん版を重ねる前の土台と、自己テストの全部（?selftest が動く。tools/shot.mjs と e2e が開く）
//   分け方は src/ui/order.json の1つの並びのまま、名前（/^selftest/）で行う（2つ目の一覧は作らない）。
//   違いは、自己テストの <script> の塊と、かんたん版の塊だけ（tests/build/two-files.test.js で保つ）
//
// 使い方: node tools/build.mjs [--no-minify]（--no-minify は両方にかかる）
//
// 小さくする変換（既定で行う。--no-minify で行わない）。中身は tools/minify.mjs（回帰テストは tests/build/minify.test.js）
// - CSS: コメントを消し、空白をまとめ、{ } ; , の前後と : のあとの空白を消す。文字列の中は変えない
// - JS: 行コメントとブロックコメントを消し、行頭の字下げと行末の空白を消す。改行は消さない
//   （自動セミコロン挿入の意味を変えないため。行番号も src と同じに保ち、エラーの「ファイル名:行」がそのまま使える）。
//   文字列・テンプレート文字列・正規表現の中は変えない。変換後に構文として読めるかを確かめ、読めなければビルドを止める
//
// 埋め込みの約束
// - テンプレート: src/index.html。目印 <!-- @@DOPA_STYLES@@ --> と <!-- @@DOPA_SCRIPTS@@ --> を各1つ置く
// - CSS: src/styles/order.json の順。order.json がなければ src/styles/ 直下の *.css を名前順
// - スクリプト: src/engine/order.json → src/ui/order.json の順（各ディレクトリからの相対ファイル名の配列）
//   order.json がないときは空の配列として扱う。モジュールではなく普通のスクリプトとして埋め込む
// - かんたん版: src/simple/order.json の順のスクリプトと、src/simple/ の *.css を、土台のうしろに足す（本番だけ）
// - 版: src/engine/config.js を node:vm で実行して Dopa.config.version を読み、2枚の <head> の
//   <meta charset> のすぐあとに <meta name="dopa-version" content="（版）"> を1つ書き入れる
//   （docs/decisions.md S-08、docs/api.md 9節「ビルドが書き入れる版」）。版の数字はこのファイルに書かない。
//   版が読めない・形が S-08 に合わない・差し込む場所がちょうど1つでないときは、ビルドを止める

import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import vm from 'node:vm';
import { minifyCss, minifyJs, checkJs, MinifyError } from './minify.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'src');
const TEMPLATE = join(SRC, 'index.html');
const OUT_DIR = join(ROOT, 'dist');
const OUT = join(OUT_DIR, 'index.html');
const OUT_TEST = join(OUT_DIR, 'index.test.html');

// 本番の1枚から外す src/ui/ のファイル（order.json の並びの中の名前で見る）
const SELFTEST_NAME = /^selftest/;

// 版の置き場所（正）と形（docs/decisions.md S-08：0.2 か 0.2.1）
const CONFIG = join(SRC, 'engine', 'config.js');
const VERSION_FORM = /^(0|[1-9]\d*)\.(0|[1-9]\d*)(\.[1-9]\d*)?$/;
// 版の meta を差し込む目印。<meta charset> は <head> の最初のまま、そのすぐあとに置く
const CHARSET_META = /<meta\s+charset=["']?utf-8["']?\s*\/?>/gi;

const MARK_STYLES = '<!-- @@DOPA_STYLES@@ -->';
const MARK_SCRIPTS = '<!-- @@DOPA_SCRIPTS@@ -->';

const warnings = [];

function fail(message) {
  console.error(`ビルド失敗: ${message}`);
  process.exit(1);
}

function rel(p) {
  return relative(ROOT, p).split(sep).join('/');
}

// 改行を LF にそろえ、BOM を外し、末尾の改行を1つにする
function readText(path) {
  let text = readFileSync(path, 'utf8');
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  text = text.replace(/\r\n?/g, '\n');
  return text.replace(/\s+$/, '') + '\n';
}

// order.json を読む。ないときは null を返す
function readOrder(dir) {
  const path = join(dir, 'order.json');
  if (!existsSync(path)) return null;
  let list;
  try {
    list = JSON.parse(readFileSync(path, 'utf8'));
  } catch (e) {
    fail(`${rel(path)} が JSON として読めません（${e.message}）`);
  }
  if (!Array.isArray(list) || !list.every((x) => typeof x === 'string' && x.length > 0)) {
    fail(`${rel(path)} は文字列の配列にしてください`);
  }
  const seen = new Set();
  for (const name of list) {
    const norm = posix.normalize(name.replace(/\\/g, '/'));
    if (norm.startsWith('../') || norm === '..' || posix.isAbsolute(norm)) {
      fail(`${rel(path)} の "${name}" はディレクトリの外を指しています`);
    }
    if (seen.has(norm)) fail(`${rel(path)} に "${name}" が2回あります`);
    seen.add(norm);
  }
  return list;
}

// ディレクトリ以下の指定拡張子のファイルを相対パスで返す（名前順）
function listFiles(dir, ext) {
  if (!existsSync(dir)) return [];
  const out = [];
  const walk = (d) => {
    for (const name of readdirSync(d).sort()) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name.endsWith(ext)) out.push(relative(dir, p).split(sep).join('/'));
    }
  };
  walk(dir);
  return out.sort();
}

// order.json に従ってファイルを集める。載っていないファイルは警告する
function collect(dir, ext, { fallbackToAll, orderFile }) {
  const order = orderFile === null ? null : readOrder(dir); // orderFile: null は、並びを見ずに全部（名前順）
  const present = listFiles(dir, ext);
  let names;
  if (order === null) {
    names = fallbackToAll ? present : [];
    if (!fallbackToAll && existsSync(dir)) {
      warnings.push(`${rel(join(dir, 'order.json'))} がないため、${rel(dir)}/ のスクリプトは埋め込みません`);
    }
  } else {
    names = order;
    const listed = new Set(order.map((n) => posix.normalize(n.replace(/\\/g, '/'))));
    for (const p of present) {
      if (!listed.has(p)) warnings.push(`${rel(join(dir, p))} は order.json に載っていないため埋め込みません`);
    }
  }
  return names.map((name) => {
    const path = join(dir, name);
    if (!existsSync(path)) fail(`${rel(join(dir, 'order.json'))} にある ${name} が見つかりません`);
    // entry は order.json の並びの中の名前（selftest*.js を名前で見分けるのに使う）
    return { path, entry: posix.normalize(name.replace(/\\/g, '/')), name: rel(path), text: readText(path) };
  });
}

// ---- 小さくする変換（tools/minify.mjs）----

// 変換の失敗（MinifyError）はビルド失敗として止める
function minifyOrFail(fn, ...args) {
  try {
    return fn(...args);
  } catch (e) {
    if (e instanceof MinifyError) fail(e.message);
    throw e;
  }
}

// 埋め込み先のタグを途中で閉じてしまう並び（</script や </style）を無害にする。
// JS の文字列・正規表現・コメントの中では <\/ は </ と同じ意味になる
function escapeForTag(text, tag, name) {
  if (text.includes('<!--')) {
    warnings.push(`${name} に <!-- があります。HTML の解析を乱すことがあるので避けてください`);
  }
  const re = new RegExp(`</(${tag})`, 'gi');
  return text.replace(re, '<\\/$1');
}

function cssBlock(files, minify) {
  if (files.length === 0) return '';
  const body = files
    .map((f) => {
      const text = minify ? minifyOrFail(minifyCss, f.text, f.name) : f.text;
      return `/* ---- ${f.name} ---- */\n${escapeForTag(text, 'style', f.name)}`;
    })
    .join('\n');
  return `<style>\n${body}</style>`;
}

// ファイルごとの <script> の塊（1ファイル1つ）。2枚に同じ塊を使い回すので、変換は1回だけ行う。
// ファイルごとに分けるのは、1つのファイルの例外がほかのファイルの読み込みを止めないようにし、
// sourceURL でエラーの出どころをファイル名で分かるようにするため。
// 見出しのコメントは1行目に置き、ファイルの1行目が <script> の2行目になるよう行を合わせる
function scriptTags(files, minify) {
  return files.map((f) => {
    let text = f.text;
    if (minify) {
      text = minifyOrFail(minifyJs, f.text, f.name);
      minifyOrFail(checkJs, f.text, text, f.name);
    }
    return `<script>\n/* ---- ${f.name} ---- */\n${escapeForTag(text, 'script', f.name)}//# sourceURL=${f.name}\n</script>`;
  });
}

// String.prototype.replace の置換パターン（$& など）を解釈させないため、split/join で差し込む
function inject(template, mark, content) {
  const parts = template.split(mark);
  if (parts.length !== 2) fail(`src/index.html に目印 ${mark} がちょうど1つ必要です（${parts.length - 1}個あります）`);
  return parts[0] + content + parts[1];
}

// ---- 版（S-08）----

// src/engine/config.js を新しい vm のコンテキストで実行し、Dopa.config.version を返す。
// config の文字を正規表現で拾わない（コメントの中の数字などを読み違えないため）
function readVersion() {
  if (!existsSync(CONFIG)) fail(`${rel(CONFIG)} がないため、版が読めません`);
  const sandbox = {};
  sandbox.globalThis = sandbox;
  const context = vm.createContext(sandbox);
  try {
    vm.runInContext(readFileSync(CONFIG, 'utf8'), context, { filename: rel(CONFIG) });
  } catch (e) {
    fail(`${rel(CONFIG)} を実行できないため、版が読めません（${e.message}）`);
  }
  const config = sandbox.Dopa && sandbox.Dopa.config;
  if (!config || typeof config !== 'object') fail(`${rel(CONFIG)} を実行しても Dopa.config がないため、版が読めません`);
  const version = config.version;
  if (typeof version !== 'string') {
    fail(`${rel(CONFIG)} の Dopa.config.version が文字列ではありません（${String(version)}）`);
  }
  if (!VERSION_FORM.test(version)) {
    fail(
      `${rel(CONFIG)} の版 "${version}" の形が docs/decisions.md S-08 に合いません（0.2 か 0.2.1 の形。0.2.0・01.2・0.2.1.1・v0.2 は不可）`,
    );
  }
  return version;
}

// テンプレートの <head> の <meta charset> のすぐあとに版の meta を差し込む。
// 埋め込み（CSS・スクリプト）の前のテンプレートに対して行うので、埋め込んだ中身の文字に惑わされない
function injectVersion(template, version) {
  const headOpen = template.search(/<head(\s[^>]*)?>/i);
  const headClose = template.search(/<\/head>/i);
  if (headOpen < 0 || headClose < 0 || headClose < headOpen) {
    fail('src/index.html に <head> と </head> がひとそろい見つからないため、版の meta を書き入れられません');
  }
  const found = [...template.matchAll(CHARSET_META)];
  if (found.length !== 1) {
    fail(`src/index.html に版の meta を差し込む <meta charset="utf-8"> がちょうど1つ必要です（${found.length}個あります）`);
  }
  const at = found[0].index;
  if (at < headOpen || at > headClose) {
    fail('src/index.html の <meta charset="utf-8"> が <head> の中にないため、版の meta を書き入れられません');
  }
  if (/<meta[^>]+name=["']?dopa-version/i.test(template)) {
    fail('src/index.html に dopa-version の meta がすでにあります（版の meta はビルドが書き入れます。手で書かないでください）');
  }
  const end = at + found[0][0].length;
  return `${template.slice(0, end)}\n<meta name="dopa-version" content="${version}">${template.slice(end)}`;
}

function main() {
  const args = process.argv.slice(2);
  for (const a of args) if (a !== '--no-minify') fail(`知らないオプションです: ${a}（使えるのは --no-minify）`);
  const minify = !args.includes('--no-minify');
  if (!existsSync(TEMPLATE)) fail('src/index.html がありません');
  const version = readVersion();
  const template = injectVersion(readText(TEMPLATE), version);

  const styles = collect(join(SRC, 'styles'), '.css', { fallbackToAll: true });
  const engine = collect(join(SRC, 'engine'), '.js', { fallbackToAll: false });
  const ui = collect(join(SRC, 'ui'), '.js', { fallbackToAll: false });

  const simpleStyles = collect(join(SRC, 'simple'), '.css', { fallbackToAll: true, orderFile: null });
  const simple = collect(join(SRC, 'simple'), '.js', { fallbackToAll: false });

  const files = [...engine, ...ui];
  const tags = scriptTags(files, minify);
  // 自己テストのファイル（src/ui/ の selftest*.js）だけを外した並び
  const isSelfTest = (f) => f.path.startsWith(join(SRC, 'ui') + sep) && SELFTEST_NAME.test(f.entry);
  const mainTags = tags.filter((_, i) => !isSelfTest(files[i]));
  const selftestFiles = files.filter(isSelfTest);

  const page = (css, scriptTagList) => {
    let html = template;
    html = inject(html, MARK_STYLES, css);
    return inject(html, MARK_SCRIPTS, scriptTagList.join('\n'));
  };
  const html = page(`${cssBlock(styles, minify)}\n${cssBlock(simpleStyles, minify)}`, [...mainTags, ...scriptTags(simple, minify)]);
  const htmlTest = page(cssBlock(styles, minify), tags);

  for (const [name, text] of [[rel(OUT), html], [rel(OUT_TEST), htmlTest]]) {
    if (/https?:\/\//i.test(text)) {
      warnings.push(`${name} に http:// または https:// の文字列があります（node tools/check.mjs で確認してください）`);
    }
  }

  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(OUT, html, 'utf8');
  writeFileSync(OUT_TEST, htmlTest, 'utf8');

  const show = (label, files) =>
    console.log(`  ${label}: ${files.length === 0 ? '(なし)' : files.map((f) => f.name).join(', ')}`);
  const sizeOf = (label, text) => {
    const bytes = Buffer.byteLength(text, 'utf8');
    console.log(`  ${label}: ${bytes} バイト（${(bytes / 1024).toFixed(1)} KB${minify ? '' : '、--no-minify'}）`);
    console.log(`    sha256: ${createHash('sha256').update(text).digest('hex')}`);
  };

  console.log(`ビルド完了: ${rel(OUT)}（本番）と ${rel(OUT_TEST)}（検査用）`);
  console.log(`  版: ${version}（${rel(CONFIG)} の Dopa.config.version）`);
  show('CSS', styles);
  show('エンジン', engine);
  show('UI（両方に入る）', ui.filter((f) => !isSelfTest(f)));
  show('UI（検査用だけ）', selftestFiles);
  show('かんたん版（本番だけ）', [...simpleStyles, ...simple]);
  sizeOf(rel(OUT), html);
  sizeOf(rel(OUT_TEST), htmlTest);
  for (const w of warnings) console.warn(`警告: ${w}`);
}

main();
