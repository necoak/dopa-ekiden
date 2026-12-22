'use strict';
// 画面内の自己テスト（src/ui/selftest.js。全画面に共通の項目）の検出力の対照（ドパ拳 T-159 で足した。持ち主：qa）。
//
// 自己テストは画面のゲート（e2e と tools/shot.mjs）の物差しだが、物差しそのものは画面の担当の持ち場にある。
// 中身が空になっても（例：タップ領域の判定を if (false) にする）、`node --test tests/` は合格のままだった（ドパ拳 T-159 で確かめた）。
// そこで、検査用の1枚（dist/index.test.html）の一時コピーに、わざと違反を1つずつ入れ、自己テストが
// その項目を不合格にすることを、実際にブラウザで確かめる。違反を入れないコピーが合格することも見る（対照）。
//
// - ブラウザは tools/shot.mjs を通して起動する（--dist で一時コピーを開く。CLAUDE.md「外部通信の禁止」）
// - 違反は、自己テストが走る直前（ui.runSelfTest の入口）に #app へ足す。画面の描き方が変わっても効く
// - 違反の要素は、見た目に出ないもの（透明、1px）にしてある。どれも「数字が合わない」ことだけを作る
// - Chrome がない環境では、確かめられないので skip にする（合格ではない。tools/gate.mjs の表に skip の件数が出る）
//
// 数字の正は企画書（docs/game-design.md「画面構成・UI」）：横スクロールなし、プレイ中は1画面、文字は最小12px（U6）、
// いちばん下に2回押しのボタンを置かない（V1）。タップする場所の最小 44px は CLAUDE.md・docs/api.md 9節。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile, spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const PAGE = path.join(ROOT, 'dist', 'index.test.html');
const SHOT = path.join(ROOT, 'tools', 'shot.mjs');
const SIZE = '360x640';
const NO_CHROME = 2; // tools/shot.mjs の「Chrome がない・道具の失敗」

// 違反の入れ方：add(タグ, CSS, 属性, 文字) を呼ぶ式。期待：不合格になるはずの自己テストの項目名
const CASES = [
  { key: 'wide', item: 'はみ出しなし', what: '幅500pxの要素（画面の幅は360px）', js: "add('div', 'position:absolute;left:0;top:0;width:500px;height:1px')" },
  { key: 'tall', item: '縦に1画面に収まる', what: '高さ3000pxの要素', js: "add('div', 'position:absolute;left:0;top:0;width:1px;height:3000px')" },
  { key: 'tap', item: 'タップ領域が最小値以上', what: '30×30px のボタン（最小は44px）', js: "add('button', 'position:absolute;left:0;top:0;width:30px;height:30px;opacity:0;border:0;padding:0')" },
  { key: 'tap43', item: 'タップ領域が最小値以上', what: '42×42px のボタン（最小44pxの、誤差1pxの外）', js: "add('button', 'position:absolute;left:0;top:0;width:42px;height:42px;opacity:0;border:0;padding:0')" },
  { key: 'font', item: '文字が最小の大きさ以上（U6）', what: '11px の文字（最小は12px）', js: "add('span', 'position:absolute;left:0;top:0;font-size:11px;color:transparent', null, 'あ')" },
  { key: 'confirm', item: 'いちばん下のボタンが主ボタン（V1）', what: 'いちばん下に2回押しのボタン', js: "add('button', 'position:fixed;left:0;bottom:0;width:100px;height:48px;opacity:0;border:0;padding:0', { 'data-confirm': '' })" },
  { key: 'nowrap', item: '1行の文字が折れていない', what: '折れた data-nowrap', js: "add('div', 'position:absolute;left:0;top:0;width:2em;font-size:16px;color:transparent', { 'data-nowrap': '' }, 'ああああああああ')" },
  { key: 'name', item: '名前が1行で枠に収まる', what: '2行になった data-name', js: "add('div', 'position:absolute;left:0;top:0;width:2em;font-size:16px;color:transparent', { 'data-name': '' }, 'ああああああああ')" },
];

function inject(html, js) {
  const script = `<script>
(function () {
  var ui = globalThis.Dopa.ui;
  var run = ui.runSelfTest;
  ui.runSelfTest = function () {
    var app = document.getElementById('app');
    var add = function (tag, css, attrs, text) {
      var el = document.createElement(tag);
      el.style.cssText = css;
      for (var k in attrs || {}) el.setAttribute(k, attrs[k]);
      if (text) el.textContent = text;
      app.appendChild(el);
    };
    ${js};
    return run.apply(this, arguments);
  };
})();
</script>
`;
  const at = html.lastIndexOf('</body>');
  assert.ok(at > 0, 'dist/index.test.html に </body> がない');
  return html.slice(0, at) + script + html.slice(at);
}

function shot(file, out, screen) {
  return new Promise((resolve) => {
    execFile(process.execPath, [SHOT, screen, '--dist', file, '--out', out, '--sizes', SIZE, '--no-presets', '--no-extra'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ status: err ? (typeof err.code === 'number' ? err.code : -1) : 0, out: `${stdout}${stderr}` });
    });
  });
}

let dir = null;
let control = null;
const got = {};

// 最初に呼ばれたときに1回だけ、ビルドして、対照と違反入りのコピーを全部撮る。
// 必ずここでビルドし直す：tests/index.js は全部のテストファイルを1つのプロセスで読むので、ファイルの先頭の
// test.before は「全テストの前」に走り、前に作った古い dist を見てしまう（ドパ拳 T-159 で、直前に試した変更が残った dist を読んで気づいた）
let prepared = null;
function prepare() {
  if (!prepared) prepared = (async () => {
    const b = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'build.mjs')], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(b.status, 0, `ビルドできない：${b.stdout}${b.stderr}`);
    const html = fs.readFileSync(PAGE, 'utf8');
    // 開く画面は、撮る対象の一覧の最初のもの（画面が入れ替わっても追従する）
    const screen = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'e2e', 'targets.json'), 'utf8'))[0].screen;
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dopa-selftest-power-'));
    fs.writeFileSync(path.join(dir, 'control.html'), html);
    control = await shot(path.join(dir, 'control.html'), path.join(dir, 'shots-control'), screen);
    if (control.status !== 0) return; // Chrome がない（skip）か、対照が落ちた（下のテストが不合格にする）
    await Promise.all(CASES.map(async (c) => {
      fs.writeFileSync(path.join(dir, `${c.key}.html`), inject(html, c.js));
      got[c.key] = await shot(path.join(dir, `${c.key}.html`), path.join(dir, `shots-${c.key}`), screen);
    }));
  })();
  return prepared;
}

process.on('exit', () => {
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
});

const noChrome = () => control && control.status === NO_CHROME && /Chrome が見つかりません/.test(control.out);

test('自己テストの対照：違反を入れない検査用の1枚は、全項目に合格する', async (t) => {
  await prepare();
  if (noChrome()) return t.skip('Chrome がないので確かめていない（合格ではない）');
  assert.equal(control.status, 0, `違反を入れていないのに不合格になった（自己テストか画面が壊れている）\n${control.out}`);
  assert.match(control.out, /結果: すべて合格/);
});

for (const c of CASES) {
  test(`自己テストの検出力：${c.what} → 「${c.item}」が不合格になる`, async (t) => {
    await prepare();
    if (noChrome()) return t.skip('Chrome がないので確かめていない（合格ではない）');
    assert.equal(control.status, 0, '対照が合格していないので、検出力を確かめられない');
    const r = got[c.key];
    assert.ok(r, '撮れていない');
    assert.equal(r.status, 1, `違反を入れたのに tools/shot.mjs が ${r.status} で終わった（1 のはず）\n${r.out}`);
    assert.ok(r.out.includes(`自己テスト「${c.item}」`), `「${c.item}」が不合格になっていない\n${r.out}`);
  });
}
