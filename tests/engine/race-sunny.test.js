'use strict';
// 天候が2日とも晴れなら、天候を入れる前（改造の段1。コミット 790f331）と、大会の中身が1秒も変わらない（docs/api.md 11.2節「守ること」6）。
//
// 答えは、そのコミットのエンジンに同じ記録（tests/helpers/races.js の contractsDigest(D, 1, 300)）をかけて取った。
// 練習は、段3で方針と夏合宿が行き先に替わったので、行き先の表を段2までの方針に差し替えて、同じ倍率で回す（races.js の oldTraining）。
// 中身は、毎年の部員と候補、出来、ライバルのタイム、自校の役・タイム・順位、悔い。いまある乱数の流れの、引く数か順が変わっても違う値になる。
// 段1のあとで値が変わってよいもの（バランスの調整で動かす数）は、段1の値に戻してから比べる。

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEngineFast } = require('../helpers/engine.js');
const { force } = require('../helpers/season.js');
const { contractsDigest, oldTraining } = require('../helpers/races.js');

const STAGE1 = { digest: 'e3b966a0fb3887a07dd1346dd716c3fecad5338e9d141a31dfd10f8dc24a22ea', races: 1033, regrets: 980 };

function stage1Values(D) {
  const { race, qualifier, member, recruit, title } = D.config;
  race.rivals.weakest = 55;
  qualifier.line = 55.2;
  member.paces.find((p) => p.key === 'late').growthTimes = 1.8;
  recruit.weak.max = 2;
  title.nerveGain = 0; // 段1には、区間賞で増える本番力がない
}

test('2日とも晴れなら、段1のエンジンと、300契約の全部の区間のタイム・役・順位・悔いと、部員・候補・ライバルが同じ', () => {
  const D = loadEngineFast();
  stage1Values(D);
  force.weather(D, 'sunny');
  assert.deepEqual(contractsDigest(D, 1, 300, oldTraining(D)), STAGE1);
});

test('上のテストは、天候の違いを見つけられる（どの天候でも、晴れと違う記録になる）', () => {
  const digestOf = (key) => {
    const D = loadEngineFast();
    force.weather(D, key);
    return contractsDigest(D, 1, 10).digest;
  };
  assert.equal(new Set(['sunny', 'cold', 'hot', 'rain', 'snow'].map(digestOf)).size, 5);
});
