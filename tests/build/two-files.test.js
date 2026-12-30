'use strict';
// ビルドが出す2枚の関係の回帰テスト（土台はドパ球の同じテスト。S-04）。
// 本番の1枚（dist/index.html）と検査用の1枚（dist/index.test.html）の違いは、
// 自己テストのファイル（src/ui/selftest*.js）の <script> の塊と、かんたん版（src/simple/。D-080）の塊だけであることを保つ。
// 検査用から自己テストの塊を、本番からかんたん版の塊を取り除くと、2枚は一字一句一致する。
//
// dist の2枚は `node tools/build.mjs` が同時に作る。どちらかが無ければ、このテストが一度だけビルドする。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..', '..');
const MAIN = path.join(ROOT, 'dist', 'index.html');
const TEST_PAGE = path.join(ROOT, 'dist', 'index.test.html');
const ORDER = path.join(ROOT, 'src', 'ui', 'order.json');

function ensureBuilt() {
  if (fs.existsSync(MAIN) && fs.existsSync(TEST_PAGE)) return true;
  const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'build.mjs')], { cwd: ROOT, encoding: 'utf8' });
  return r.status === 0 && fs.existsSync(MAIN) && fs.existsSync(TEST_PAGE);
}

const built = ensureBuilt();
const read = (p) => fs.readFileSync(p, 'utf8');

// 自己テストのファイルの <script> の塊（見出しのコメントが src/ui/selftest… で始まるもの）を、
// 区切りの改行ごと取り除く。塊はビルドで「<script>\n/* ---- 名前 ---- */\n…\n</script>」の形に作られ、
// 塊と塊は改行でつながる。中身の </script は <\/script に書き換えられているので、最初の </script> が終わり
function stripSelfTestScripts(html) {
  let count = 0;
  const bump = () => {
    count++;
    return '';
  };
  let out = html.replace(/<script>\n\/\* ---- src\/ui\/selftest[\s\S]*?<\/script>\n/g, bump);
  // 最後の塊だったとき（あとに改行がない）は、前の改行ごと取り除く
  out = out.replace(/\n<script>\n\/\* ---- src\/ui\/selftest[\s\S]*?<\/script>/g, bump);
  return { html: out, count };
}

// かんたん版の塊（<style> 1つと、order.json の数の <script>）を、前の改行ごと取り除く
function stripSimple(html) {
  let styles = 0;
  let scripts = 0;
  const out = html
    .replace(/\n<style>\n\/\* ---- src\/simple\/[\s\S]*?<\/style>/g, () => { styles++; return ''; })
    .replace(/\n<script>\n\/\* ---- src\/simple\/[\s\S]*?<\/script>/g, () => { scripts++; return ''; });
  return { html: out, styles, scripts };
}
const simpleEntries = () => JSON.parse(read(path.join(ROOT, 'src', 'simple', 'order.json')));

// src/ui/order.json に載っている自己テストのファイルの数（本番から外れるもの）
function selfTestEntries() {
  return JSON.parse(read(ORDER)).filter((name) => /^selftest/.test(name));
}

test('ビルドが2枚を出している（dist/index.html と dist/index.test.html）', () => {
  assert.ok(built, 'node tools/build.mjs が2枚を作れませんでした');
});

test('検査用から自己テストを、本番からかんたん版を取り除くと、2枚は一字一句一致する', { skip: !built }, () => {
  const main = read(MAIN);
  const stripped = stripSelfTestScripts(read(TEST_PAGE));
  assert.equal(stripped.count, selfTestEntries().length, '取り除いた自己テストの塊の数が order.json と合いません');
  assert.ok(stripped.count > 0, '検査用の1枚に自己テストの塊がありません');
  const base = stripSimple(main);
  assert.equal(base.styles, 1, '本番の1枚の、かんたん版の <style> が1つではありません');
  assert.equal(base.scripts, simpleEntries().length, '本番の1枚の、かんたん版の <script> の数が order.json と合いません');
  assert.equal(stripped.html, base.html, '自己テストとかんたん版を除いた中身が、2枚で違います');
});

test('かんたん版は、本番の1枚だけに、起動（boot.js）よりうしろに、order.json の順で入る', { skip: !built }, () => {
  const main = read(MAIN);
  const at = ['src/ui/boot.js', ...simpleEntries().map((n) => 'src/simple/' + n)].map((n) => main.indexOf(`/* ---- ${n} ---- */`));
  assert.ok(at.every((x) => x > 0), 'かんたん版のファイルが、本番の1枚にありません');
  assert.deepEqual(at, [...at].sort((a, b) => a - b));
  assert.ok(!read(TEST_PAGE).includes('src/simple/'), '検査用の1枚に、かんたん版が入っています');
});

test('本番の1枚に自己テストのファイルが入っていない', { skip: !built }, () => {
  const main = read(MAIN);
  assert.equal(stripSelfTestScripts(main).count, 0);
  for (const name of selfTestEntries()) {
    assert.ok(!main.includes(`/* ---- src/ui/${name} ---- */`), `本番の1枚に ${name} が入っています`);
  }
  // 走らせる仕組み（selftest.js）は入らないが、登録口（testapi.js）は入る
  assert.ok(main.includes('/* ---- src/ui/testapi.js ---- */'), '本番の1枚に登録口（testapi.js）がありません');
  assert.ok(main.includes('registerSelfTest'), '本番の1枚に ui.registerSelfTest がありません');
  assert.ok(!main.includes('ui.runSelfTest = function'), '本番の1枚に自己テストを走らせる仕組みが入っています');
});

test('検査用の1枚は自己テストのファイルを全部入れている', { skip: !built }, () => {
  const page = read(TEST_PAGE);
  for (const name of selfTestEntries()) {
    assert.ok(page.includes(`/* ---- src/ui/${name} ---- */`), `検査用の1枚に ${name} がありません`);
  }
  assert.ok(page.includes('ui.runSelfTest = function'), '検査用の1枚に自己テストを走らせる仕組みがありません');
});

test('src/ui/order.json は登録口（testapi.js）を自己テストと画面より前に置いている', () => {
  const order = JSON.parse(read(ORDER));
  const at = (name) => order.indexOf(name);
  assert.ok(at('testapi.js') >= 0, 'order.json に testapi.js がありません');
  // 画面のファイルは読み込みのときに ui.registerSelfTest を呼んでよいので、登録口はいちばん前に置く
  assert.equal(at('testapi.js'), 0, 'testapi.js は order.json のいちばん前に置いてください');
  assert.ok(at('selftest.js') > 0, 'order.json に selftest.js がありません');
});
