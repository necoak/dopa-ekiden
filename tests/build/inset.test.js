'use strict';
// 端末の使えない場所（時計や操作の帯）のある大きさで、画面がつぶれないための、書き方の決まり（T-640。持ち主：dev-ui）。
// 見た目そのものは、画面の自己テストが tools/shot.mjs の 402x874+116+34 で見る
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const DIR = path.join(ROOT, 'src', 'styles');
const css = Object.fromEntries(fs.readdirSync(DIR).filter((f) => f.endsWith('.css'))
  .map((f) => [f, fs.readFileSync(path.join(DIR, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')]));

test('使えない場所は、base.css の --inset-* の4つだけが env() を読む（ほかで直に書くと、検査で値を入れられない）', () => {
  for (const [name, text] of Object.entries(css)) {
    const found = [...text.matchAll(/([\w-]+)\s*:[^;{}]*env\(safe-area-inset-(\w+)/g)].map((m) => `${m[1]}=${m[2]}`);
    assert.deepEqual(found, name === 'base.css' ? ['top', 'right', 'bottom', 'left'].map((s) => `--inset-${s}=${s}`) : [], name);
    assert.equal((text.match(/env\(/g) || []).length, found.length, `${name} の env()`);
  }
});

test('本番の画面の高さは、画面の高さ（@media の height）ではなく、残りの高さ（@container）で割り振る', () => {
  for (const name of ['screen-race.css', 'race-view.css', 'race-board.css']) {
    assert.doesNotMatch(css[name], /@media[^{]*height/, name);
    assert.match(css[name], /@container (?:stage|road) \(min-height/, name);
  }
});

test('tools/shot.mjs は、既定の大きさに、使えない場所のある iPhone を入れている', () => {
  const m = /const DEFAULT_SIZES = '([^']+)'/.exec(fs.readFileSync(path.join(ROOT, 'tools', 'shot.mjs'), 'utf8'));
  assert.ok(m && m[1].split(',').includes('402x874+116+34'), m && m[1]);
});
