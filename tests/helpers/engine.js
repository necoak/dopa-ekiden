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

// loadEngine と同じものを、別のコンテキストを作らずに読み込む（globalThis の名前だけを空の入れ物に差し替える）。
// Math などを引くたびに vm の境を越えないので、2倍以上速い。何千回も回すテスト用。
// 値はこちら側の realm のものになるので、structuredClone なしで assert.deepStrictEqual にかけられる
function loadEngineFast() {
  const box = {};
  for (const file of engineFiles()) {
    const code = fs.readFileSync(file, 'utf8');
    vm.compileFunction(code, ['globalThis'], { filename: path.relative(ROOT, file) }).call(box, box);
  }
  return box.Dopa;
}

// 強さ合わせの手（config.race.rivals.paceSec。値は強さを合わせるたびに動く）を外したエンジン。大会の決まり（タイムの式・見込み・悔い）を確かめるテスト用。
// 手そのものは race-call.test.js で見る
function loadEngineEven() {
  const Dopa = loadEngineFast();
  Dopa.config.race.rivals.paceSec = 0;
  return Dopa;
}

// config だけを、このテストの世界（realm）の素のオブジェクトとして返す。
// vm の中で作られた配列は別の realm の Array なので、そのまま assert.deepStrictEqual に
// かけるとプロトタイプ違いで落ちる。structuredClone でこちら側に写して使う。
function loadConfig() {
  return structuredClone(loadEngine().config);
}

module.exports = { loadEngine, loadEngineFast, loadEngineEven, loadConfig, engineFiles, ROOT, ENGINE_DIR };
