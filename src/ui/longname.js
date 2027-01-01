// ?name=long（docs/api.md 9節）：名前の折れを確かめるために、いちばん長い名前の見本に差し替える。
// 差し替えるのは view の写しの文字だけで、state とエンジンには触らない。画面は ui.view()（flow.js）から差し替えたあとの形を受け取る。
(function () {
  'use strict';
  var Dopa = (globalThis.Dopa = globalThis.Dopa || {});
  var ui = (Dopa.ui = Dopa.ui || {});

  // 大学名：8文字（config.school.nameMaxLength。自己テストが長さを確かめる）
  var SCHOOL = '夜明け前星雲大学';
  // 部員の名前：姓3文字・空白・名3文字。組み合わせて100人分まで重ならない
  var SURNAMES = ['野々村', '伊集院', '水無瀬', '早乙女', '御子柴', '西園寺', '二階堂', '加賀美', '日下部', '御手洗'];
  var GIVEN = ['凛太郎', '虎太郎', '京太郎', '慶一郎', '真一郎', '総一郎', '新之助', '龍之介', '虎之介', '凛之助'];

  function memberName(i) {
    return SURNAMES[i % 10] + ' ' + GIVEN[(i + Math.floor(i / 10)) % 10];
  }

  var longName = { school: SCHOOL };

  longName.on = function () {
    return !!ui.params && ui.params.name === 'long';
  };

  // view の写しを作り、部員（people の name）と大学（schools）の名前と同じ文字を、どこにあっても差し替える
  function rename(view, people, schools) {
    var map = {};
    var n = 0;
    people.forEach(function (p) {
      if (!(p.name in map)) map[p.name] = memberName(n++);
    });
    schools.forEach(function (name) { map[name] = SCHOOL; });
    return JSON.parse(JSON.stringify(view), function (key, value) {
      return typeof value === 'string' && Object.prototype.hasOwnProperty.call(map, value) ? map[value] : value;
    });
  }

  // Dopa.engine.view の写し（区間の結果・悔い・名鑑・練習の知らせ（素質が開いた・改心した人も）などの中も差し替わる）
  longName.apply = function (view) {
    var people = view.members
      .concat(view.recruit ? view.recruit.candidates : [])
      .concat(view.contract ? view.contract.alumni : []);
    return rename(view, people, [view.school.name]);
  };

  // Dopa.save.profileView の写し（区間の記録を出した部員と、名鑑の卒業生。大学は契約ごとに違う）
  longName.applyProfile = function (kept) {
    var holders = kept.sections.map(function (s) { return s.holder; }).filter(Boolean);
    return rename(kept, holders.concat(kept.alumni), holders.map(function (h) { return h.school; }).concat(kept.alumni.map(function (m) { return m.school.name; })));
  };

  // Dopa.save.runView の写しの大学名を差し替える
  longName.applyRun = function (run) {
    return Object.assign({}, run, { school: { name: SCHOOL, color: run.school.color } });
  };

  ui.longName = longName;
})();
