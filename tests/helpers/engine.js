'use strict';
// エンジンのファイルを、ビルドと同じ順（src/engine/order.json）で読み込む道具。
// エンジンはモジュールではなく globalThis.Dopa に登録する普通のスクリプトなので、
// vm で1つのコンテキストに同じ順に読み込む（docs/dev-plan.md 8節）。

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.resolve(__dirname, '..', '..');
const ENGINE_DIR = path.join(ROOT, 'src', 'engine');

function engineFiles() {
  const order = JSON.parse(fs.readFileSync(path.join(ENGINE_DIR, 'order.json'), 'utf8'));
  return order.map((name) => path.join(ENGINE_DIR, name));
}

// エンジンを読み込んで globalThis.Dopa を返す。呼ぶたびに新しいコンテキストを作る
function loadEngine() {
  const sandbox = { console };
  sandbox.globalThis = sandbox;
  const context = vm.createContext(sandbox);
  for (const file of engineFiles()) {
    const code = fs.readFileSync(file, 'utf8');
    vm.runInContext(code, context, { filename: path.relative(ROOT, file) });
  }
  if (!sandbox.Dopa) throw new Error('エンジンを読み込んでも globalThis.Dopa がありません');
  return sandbox.Dopa;
}

// config だけを、このテストの世界（realm）の素のオブジェクトとして返す。
// vm の中で作られた配列は別の realm の Array なので、そのまま assert.deepStrictEqual に
// かけるとプロトタイプ違いで落ちる。structuredClone でこちら側に写して使う。
function loadConfig() {
  return structuredClone(loadEngine().config);
}

module.exports = { loadEngine, loadConfig, engineFiles, ROOT, ENGINE_DIR };
