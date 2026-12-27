'use strict';
// 画面のテストの偽の要素に、画面のコードが使う DOM の道具を足す（持ち主：qa）。
// 画面（flow.js の描き直し、parts-choose.js の下から出す板、screen-race.js の札、race-board.js の順位表）は、
// querySelector(All)・children・parentNode・insertBefore・firstChild・lastChild・contains を使う。
// 使える選び方は、ここに書いた形だけ（タグ、.クラス、[属性]、[属性="値"]、その重ねと、空白でつないだ子孫）。ほかは例外にする（黙って空を返さない）。

const isElement = (n) => n !== null && typeof n === 'object' && !('text' in n);

function parse(selector) {
  return selector.trim().split(/\s+/).map((step) => {
    const tests = [];
    let rest = step;
    while (rest) {
      let m;
      if ((m = /^\.([\w-]+)/.exec(rest))) {
        const cls = m[1];
        tests.push((n) => (n.className || '').split(' ').includes(cls));
      } else if ((m = /^\[([\w-]+)(?:="([^"]*)")?\]/.exec(rest))) {
        const [, name, value] = m;
        tests.push(value === undefined ? (n) => name in n.attrs : (n) => n.attrs[name] === value);
      } else if ((m = /^[a-z][\w-]*/.exec(rest))) {
        const tag = m[0];
        tests.push((n) => n.tag === tag);
      } else {
        throw new Error(`偽の DOM が知らない選び方：${selector}`);
      }
      rest = rest.slice(m[0].length);
    }
    return (n) => tests.every((t) => t(n));
  });
}

function queryAll(root, selector) {
  const steps = parse(selector);
  const out = [];
  const walk = (node, ancestors) => {
    for (const child of node.childNodes) {
      if (!isElement(child)) continue;
      const chain = [...ancestors, child];
      if (steps[steps.length - 1](child)) {
        let at = chain.length - 2;
        let i = steps.length - 2;
        for (; i >= 0 && at >= 0; at -= 1) if (steps[i](chain[at])) i -= 1;
        if (i < 0) out.push(child);
      }
      walk(child, chain);
    }
  };
  walk(root, [root]);
  return out;
}

function detach(child) {
  const parent = child.parentNode;
  if (!parent) return;
  const at = parent.childNodes.indexOf(child);
  if (at >= 0) parent.childNodes.splice(at, 1);
  adopt(child, null);
}
// 親は、数えない属性にする（木を JSON にしたり、くらべたりできるように）
function adopt(child, parent) {
  Object.defineProperty(child, 'parentNode', { value: parent, writable: true, configurable: true, enumerable: false });
}

// node に道具を足して返す（2回足しても同じ）
function upgrade(node) {
  if (!isElement(node) || node.upgraded) return node;
  Object.defineProperty(node, 'upgraded', { value: true });
  if (!node.getAttribute) node.getAttribute = function (k) { return k in this.attrs ? this.attrs[k] : null; };
  if (!node.removeAttribute) node.removeAttribute = function (k) { delete this.attrs[k]; };
  node.appendChild = function (child) {
    detach(child);
    this.childNodes.push(child);
    adopt(child, this);
    return child;
  };
  node.insertBefore = function (child, ref) {
    detach(child);
    const at = ref ? this.childNodes.indexOf(ref) : -1;
    if (at < 0) this.childNodes.push(child);
    else this.childNodes.splice(at, 0, child);
    adopt(child, this);
    return child;
  };
  Object.defineProperties(node, {
    children: { get() { return this.childNodes.filter(isElement); } },
    firstChild: { get() { return this.childNodes[0] || null; } },
    lastChild: { get() { return this.childNodes[this.childNodes.length - 1] || null; } },
  });
  node.querySelectorAll = function (selector) { return queryAll(this, selector); };
  node.querySelector = function (selector) { return queryAll(this, selector)[0] || null; };
  node.contains = function (other) { return this === other || this.childNodes.some((c) => isElement(c) && (c === other || (c.contains ? c.contains(other) : false))); };
  if (!node.focus) node.focus = () => {};
  if (!node.scrollIntoView) node.scrollIntoView = () => {};
  return node;
}

module.exports = { upgrade, queryAll };
