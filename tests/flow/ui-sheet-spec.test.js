'use strict';
// 下から出す板（parts-choose.js の ui.sheet。D-076）の連打よけ（持ち主：qa）。
// 正は docs/game-design.md 10節「連打で画面を飛ばさない：押して進んだ直後の0.4秒は、主ボタンと2回押しのボタンを受け付けない」（D-022）。
// 板の「とじる」は、後ろの主ボタン（回す・走る・取る）と同じ場所にある。とじた直後の0.4秒は、後ろの主ボタンが効かないこと。
// どの画面の板（勧誘の表、練習の板、区間エントリー、本番の順位表、結果のくわしい板）も、この1つの部品で出る。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { withSvg } = require('./fake-svg.js');
const { loadEngineFast, ROOT } = require('../helpers/engine.js');

function element(tag) {
  const node = {
    tag,
    attrs: {},
    on: {},
    childNodes: [],
    setAttribute(k, v) { this.attrs[k] = String(v); },
    appendChild(c) { this.childNodes.push(c); return c; },
    addEventListener(type, fn) { this.on[type] = fn; },
  };
  Object.defineProperty(node, 'textContent', {
    set(v) { node.childNodes = [{ text: String(v) }]; },
    get() { return node.childNodes.map((c) => ('text' in c ? c.text : c.textContent)).join(''); },
  });
  return node;
}

test('D-022・D-076：下から出す板は、「とじる」でも、板の外を押しても、閉じた直後の0.4秒は主ボタンを受け付けない', () => {
  const D = loadEngineFast();
  const clock = { now: 1000 };
  const doc = withSvg({ activeElement: null, createElement: element, createTextNode: (s) => ({ text: String(s) }) });
  const box = { Dopa: D, scrollTo() {} };
  for (const name of ['dom.js', 'longname.js', 'parts.js', 'parts-choose.js', 'flow.js']) {
    const code = fs.readFileSync(path.join(ROOT, 'src', 'ui', name), 'utf8');
    vm.compileFunction(code, ['globalThis', 'document', 'performance'], { filename: `src/ui/${name}` })(box, doc, { now: () => clock.now });
  }
  const ui = D.ui;
  let advanced = 0;
  const main = ui.parts.button({ label: '走る', key: 'go', primary: true, onclick: () => { advanced += 1; } });
  const push = () => main.on.click({ isTrusted: true, target: main });
  push();
  assert.equal(advanced, 1, '押しても進まない');

  for (const how of ['とじる', '板の外']) {
    clock.now += 5000;
    let closed = 0;
    const root = doc.createElement('div');
    root.appendChild(doc.createElement('div'));
    ui.sheet.attach(root, { title: '板', body: [], onclose: () => { closed += 1; } });
    const back = root.firstChild;
    if (how === 'とじる') {
      const button = back.querySelector('[data-key="sheet-close"]');
      assert.ok(button, '「とじる」がない');
      button.on.click({ isTrusted: true, target: button });
    } else back.on.click({ isTrusted: true, target: back });
    assert.equal(closed, 1, `${how}：閉じない`);
    const before = advanced;
    clock.now += 100;
    push();
    assert.equal(advanced, before, `${how}：閉じた直後の2度目の押しで進んだ`);
    clock.now += 400;
    push();
    assert.equal(advanced, before + 1, `${how}：0.4秒すぎても進まない`);
  }
});
