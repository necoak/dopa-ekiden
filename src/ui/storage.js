// 保存の読み書き（docs/api.md 8節）。localStorage に触るのは、このファイルだけ。
// 必ず try/catch で包む（触るだけで例外になる端末もある）。使えなくても、手元の profile と run（flow.js の ui.app）で遊べる。
// ?seed・?screen・?preset・?selftest・?name で開いたときは、本物の保存を読み書きしない（docs/api.md 9節「URL の引数」）。
(function () {
  'use strict';
  var Dopa = (globalThis.Dopa = globalThis.Dopa || {});
  var ui = (Dopa.ui = Dopa.ui || {});

  var store = {};
  var disabled = false; // 確認用の URL で開いたとき

  store.disable = function () {
    disabled = true;
  };

  function read() {
    if (disabled) return null;
    try {
      return globalThis.localStorage.getItem(Dopa.config.storage.key);
    } catch (e) {
      return null;
    }
  }

  // → { profile, run, broken }。読めなければ、まだ何もないのと同じ
  store.load = function () {
    return Dopa.save.unpack(read());
  };

  // { profile, run } を書く → 書けたか。確認用の URL では書かないが、失敗には数えない
  store.save = function (data) {
    if (disabled) return true;
    try {
      globalThis.localStorage.setItem(Dopa.config.storage.key, Dopa.save.pack(data));
      return true;
    } catch (e) {
      return false;
    }
  };

  ui.store = store;
})();
