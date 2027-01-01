'use strict';
// 画面から使うエンジンの入口（docs/api.md 3節）。Dopa.engine。
// 中身は season.js（年の流れと view）。ここは名前を並べて指すだけで、規則を持たない。

(function (global) {
  const Dopa = (global.Dopa = global.Dopa || {});

  const { create, apply, view, actions, suggestSchool, recruitBoard, trainBoard, profile } = Dopa.season;

  Dopa.engine = { create, apply, view, actions, suggestSchool, recruitBoard, trainBoard, profile };
})(typeof globalThis !== 'undefined' ? globalThis : this);
