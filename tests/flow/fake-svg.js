'use strict';
// 画面のテストの偽の document に、絵（SVG）を作る道具を足す（持ち主：qa）。
// 画面は絵を document.createElementNS で作り（src/ui/dom.js の ui.svg）、名前空間は index.html の空の <svg id="svg"> から読む。
// 名前空間は、そこから読んだものしか受け付けない（ほかの値で作ろうとしたら落ちる）。

const assert = require('node:assert/strict');

const NS = 'fake:svg';

function withSvg(doc) {
  const holder = { namespaceURI: NS };
  const byId = doc.getElementById ? doc.getElementById.bind(doc) : null;
  doc.getElementById = (id) => (id === 'svg' ? holder : byId ? byId(id) : null);
  doc.createElementNS = (ns, tag) => {
    assert.equal(ns, NS, '絵の名前空間が、index.html の <svg id="svg"> のものでない');
    return doc.createElement(tag);
  };
  return doc;
}

module.exports = { withSvg };
