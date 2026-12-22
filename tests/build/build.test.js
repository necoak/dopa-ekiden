'use strict';
// ビルドの約束を守る（M0）。成果物は dist/index.html の1枚で、サーバーも外部参照もなしで動く。

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { loadConfig } = require('../helpers/engine.js');

const ROOT = path.resolve(__dirname, '..', '..');
const DIST = path.join(ROOT, 'dist', 'index.html');
const DIST_TEST = path.join(ROOT, 'dist', 'index.test.html');

function build(args = []) {
  return execFileSync(process.execPath, [path.join(ROOT, 'tools', 'build.mjs'), ...args], {
    cwd: ROOT,
    encoding: 'utf8',
  });
}

test('ビルドすると dist/index.html と dist/index.test.html ができる', () => {
  build();
  assert.ok(fs.existsSync(DIST), 'dist/index.html がない');
  assert.ok(fs.existsSync(DIST_TEST), 'dist/index.test.html がない');
});

test('同じソースからは毎回同じ1枚ができる（揺れる値を入れない）', () => {
  build();
  const first = fs.readFileSync(DIST, 'utf8');
  build();
  const second = fs.readFileSync(DIST, 'utf8');
  assert.strictEqual(first, second, 'ビルドの結果が2回で違う');
});

test('dist は1枚で完結する（目印が残らず、別ファイルを参照しない）', () => {
  build();
  const html = fs.readFileSync(DIST, 'utf8');
  assert.ok(!html.includes('@@DOPA_STYLES@@'), 'CSS の目印が残っている');
  assert.ok(!html.includes('@@DOPA_SCRIPTS@@'), 'スクリプトの目印が残っている');
  assert.ok(html.includes('<style>'), 'CSS が埋め込まれていない');
  assert.ok(html.includes('<script>'), 'スクリプトが埋め込まれていない');
  assert.ok(!/<script[^>]+\bsrc=/i.test(html), '別のスクリプトファイルを参照している');
  assert.ok(!/<link[^>]+\bhref=/i.test(html), '別のスタイルシートを参照している');
});

test('dist に外部URLがない（CLAUDE.md「外部通信の禁止」）', () => {
  build();
  for (const file of [DIST, DIST_TEST]) {
    const html = fs.readFileSync(file, 'utf8');
    assert.ok(!/https?:\/\//i.test(html), `${path.basename(file)} に http:// か https:// がある`);
  }
});

test('dist に viewport の指定がある（スマホの縦画面）', () => {
  build();
  const html = fs.readFileSync(DIST, 'utf8');
  assert.match(html, /<meta[^>]+name=["']viewport["'][^>]*width=device-width/i);
});

test('engine と ui は order.json の順に埋め込まれる', () => {
  build();
  const order = [
    ...JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'engine', 'order.json'), 'utf8')).map((n) => `src/engine/${n}`),
    ...JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'ui', 'order.json'), 'utf8')).map((n) => `src/ui/${n}`),
  ];
  // 検査用の1枚には全部が入る。本番の1枚には自己テスト（src/ui/selftest*.js）だけが入らない（tests/build/two-files.test.js）
  const isSelfTest = (name) => /^src\/ui\/selftest/.test(name);
  for (const [file, names] of [[DIST_TEST, order], [DIST, order.filter((n) => !isSelfTest(n))]]) {
    const html = fs.readFileSync(file, 'utf8');
    let at = -1;
    for (const name of names) {
      const found = html.indexOf(`/* ---- ${name} ---- */`);
      assert.ok(found >= 0, `${path.basename(file)} に ${name} が埋め込まれていない`);
      assert.ok(found > at, `${path.basename(file)} の ${name} の順が order.json と違う`);
      at = found;
    }
  }
});

test('--no-minify でもビルドでき、小さくした版のほうが短い', () => {
  build(['--no-minify']);
  const plain = fs.readFileSync(DIST, 'utf8');
  build();
  const minified = fs.readFileSync(DIST, 'utf8');
  assert.ok(minified.length < plain.length, '小さくした版が短くなっていない');
});

test('埋め込んだスクリプトが構文として読める', () => {
  build();
  const html = fs.readFileSync(DIST, 'utf8');
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.ok(scripts.length > 0, 'スクリプトの塊がない');
  for (const code of scripts) {
    // <\/ に逃がした分を戻してから構文を確かめる
    const src = code.replace(/<\\\//g, '</');
    assert.doesNotThrow(() => new Function(src), '埋め込んだスクリプトが構文として読めない');
  }
});

// 版の meta（docs/decisions.md S-08、docs/api.md 9節「ビルドが書き入れる版」）。
// ハブの公開の仕組みが dist/index.html の <head> のこの meta を読む
const VERSION_META = /<meta\s+name="dopa-version"\s+content="([^"]*)"\s*\/?>/g;

test('2枚とも <head> の中に版の meta がちょうど1つあり、<meta charset> が <head> の最初のまま', () => {
  build();
  for (const file of [DIST, DIST_TEST]) {
    const name = path.basename(file);
    const html = fs.readFileSync(file, 'utf8');
    const all = [...html.matchAll(/<meta[^>]+dopa-version[^>]*>/gi)];
    assert.strictEqual(all.length, 1, `${name} の dopa-version の meta が ${all.length} 個ある`);
    const found = [...html.matchAll(VERSION_META)];
    assert.strictEqual(found.length, 1, `${name} の版の meta が <meta name="dopa-version" content="…"> の形でない`);
    const headOpen = html.search(/<head>/i);
    const headClose = html.search(/<\/head>/i);
    assert.ok(headOpen >= 0 && headClose > headOpen, `${name} に <head> と </head> がない`);
    const at = found[0].index;
    assert.ok(at > headOpen && at < headClose, `${name} の版の meta が <head> と </head> のあいだにない`);
    assert.match(html.slice(headOpen), /^<head>\s*<meta charset="utf-8">/i, `${name} の <head> の最初が <meta charset> でない`);
  }
});

test('版の meta の content は src/engine/config.js の Dopa.config.version と同じ', () => {
  build();
  const version = loadConfig().version;
  assert.strictEqual(typeof version, 'string', 'config の版が文字列でない');
  for (const file of [DIST, DIST_TEST]) {
    const html = fs.readFileSync(file, 'utf8');
    const found = [...html.matchAll(VERSION_META)];
    assert.strictEqual(found.length, 1, `${path.basename(file)} に版の meta がちょうど1つない`);
    assert.strictEqual(found[0][1], version, `${path.basename(file)} の版の meta が config の版と違う`);
  }
});
