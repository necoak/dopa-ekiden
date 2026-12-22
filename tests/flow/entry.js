'use strict';
// 通しのテスト（spec.test.js・play.test.js）の、エンジンの入口（持ち主：qa）。
// T-106 で Dopa.engine に替えるときは、ここの1行だけを直す。

const { loadEngineFast } = require('../helpers/engine.js');

function load(loader = loadEngineFast) {
  const D = loader();
  return { D, game: D.season }; // T-106：D.engine にする
}

module.exports = { load };
