// 画面の道具：要素を作る ui.el と、絵を作る ui.svg、URL の引数 ui.readParams。
// 文字は必ず textContent か文字の節として入れる（大学名は人が打つので、HTML として読ませない）。innerHTML は使わない。
(function () {
  'use strict';
  var Dopa = (globalThis.Dopa = globalThis.Dopa || {});
  var ui = (Dopa.ui = Dopa.ui || {});

  // ui.el('p', { class: 'note', text: '…', onclick: fn, 'data-x': true }, [子, '文字', null])
  // 値が null・undefined・false の属性と、null・false の子は入れない。関数は「on＋イベント名」で渡す
  ui.el = function (tag, attrs, children) {
    var node = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'text') node.textContent = v;
      else if (k === 'class') node.className = v;
      else if (k === 'value' || k === 'checked') node[k] = v;
      else if (typeof v === 'function') node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? '' : v);
    });
    (children || []).forEach(function (c) {
      if (c === null || c === undefined || c === false) return;
      node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return node;
  };

  // 絵（SVG）を、入れ子のデータ [名前, { 属性 }, [子, 子]] から作る（子はなくてもよい）。
  // SVG の名前空間の URL は成果物に書けないので、index.html の空の <svg id="svg"> から読む
  ui.svg = function make(data) {
    var node = document.createElementNS(document.getElementById('svg').namespaceURI, data[0]);
    Object.keys(data[1]).forEach(function (k) { node.setAttribute(k, data[1][k]); });
    (data[2] || []).forEach(function (c) { node.appendChild(make(c)); });
    return node;
  };

  // URL の引数（docs/api.md 9節）。ない引数は null。
  // guarded：確認用の引数が付いている（本物の保存を読み書きしない）。name=long も入れる（見本の大学名を保存しないため）
  ui.readParams = function () {
    var q = new URLSearchParams(globalThis.location ? globalThis.location.search : '');
    return {
      screen: q.get('screen'),
      preset: q.get('preset'),
      seed: q.get('seed'),
      name: q.get('name'),
      selftest: q.has('selftest'),
      guarded: ['screen', 'preset', 'seed', 'name', 'selftest'].some(function (k) { return q.has(k); }),
    };
  };
})();
