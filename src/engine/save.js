'use strict';
// 保存の形（docs/api.md 8節）。Dopa.save。
// localStorage には触らない（読み書きは UI 側で try/catch に包む。CLAUDE.md）。
// テンプレートの見本：クリアした選手だけを名鑑に残す。

(function (global) {
  const Dopa = (global.Dopa = global.Dopa || {});

  const save = {};

  const FORMAT = 1; // 保存データの形の版。読めない版は broken にする

  // 終わった state → 名鑑に入れる1件。保存しないなら null
  save.toRecord = function (state) {
    if (!state || state.phase !== 'result' || !state.cleared) return null;
    const view = Dopa.engine.view(state);
    return {
      id: 's' + state.seed.toString(36) + '-' + state.turn,
      name: state.name,
      mode: state.mode,
      total: view.total,
      totalRank: view.totalRank,
      abilities: Object.assign({}, state.abilities),
    };
  };

  save.serialize = function (records) {
    const max = Dopa.config.storage.maxRecords;
    const list = (records || []).slice(-max);
    return JSON.stringify({ format: FORMAT, records: list });
  };

  // 壊れていても例外を投げない。読めた分だけを返し、broken で知らせる
  save.parse = function (text) {
    if (text === null || text === undefined || text === '') return { records: [], broken: false };
    let data;
    try {
      data = JSON.parse(text);
    } catch (e) {
      return { records: [], broken: true };
    }
    if (!data || data.format !== FORMAT || !Array.isArray(data.records)) return { records: [], broken: true };
    const records = data.records.filter((r) => r && typeof r.id === 'string' && typeof r.name === 'string' && typeof r.total === 'number');
    return { records, broken: records.length !== data.records.length };
  };

  Dopa.save = save;
})(typeof globalThis !== 'undefined' ? globalThis : this);
