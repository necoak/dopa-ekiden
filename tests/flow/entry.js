'use strict';
// 通しのテスト（tests/flow/）の、エンジンの入口（持ち主：qa）。
// 進めるのは、画面と同じ入口（docs/api.md 3節の Dopa.engine）。

const { loadEngineFast } = require('../helpers/engine.js');

function load(loader = loadEngineFast) {
  const D = loader();
  return { D, game: D.engine };
}

module.exports = { load };
