// localStorage の読み書き（CLAUDE.md：必ず try/catch で包み、使えなくても遊べるようにする）。
// ?seed・?screen・?preset・?selftest で開いたときは、本物の保存を読み書きしない（docs/api.md 9節「URL の引数」）。
(function () {
  'use strict';
  var Dopa = (globalThis.Dopa = globalThis.Dopa || {});
  var ui = (Dopa.ui = Dopa.ui || {});

  var store = {};
  var disabled = false; // 確認用の URL で開いたとき

  store.disable = function () {
    disabled = true;
  };
  store.enabled = function () {
    return !disabled;
  };

  store.read = function (key) {
    if (disabled) return null;
    try {
      return globalThis.localStorage ? globalThis.localStorage.getItem(key) : null;
    } catch (e) {
      return null;
    }
  };

  store.write = function (key, value) {
    if (disabled) return false;
    try {
      if (!globalThis.localStorage) return false;
      globalThis.localStorage.setItem(key, value);
      return true;
    } catch (e) {
      return false;
    }
  };

  // 名鑑（Dopa.save の形）。壊れていても遊べる
  store.loadRecords = function () {
    return Dopa.save.parse(store.read(Dopa.config.storage.key));
  };
  store.addRecord = function (record) {
    if (!record) return false;
    var list = store.loadRecords().records.concat([record]);
    return store.write(Dopa.config.storage.key, Dopa.save.serialize(list));
  };

  ui.store = store;
})();
