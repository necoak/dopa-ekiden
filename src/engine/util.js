'use strict';
// 共通の小道具。ランク、丸め、正規分布、深いコピーなど。
// ここに「ゲームの数値」は置かない。数値はすべて src/engine/config.js（CLAUDE.md）。
//
// モジュールではなく普通のスクリプト。globalThis.Dopa に登録する（docs/dev-plan.md 8節）。

(function (global) {
  const Dopa = (global.Dopa = global.Dopa || {});

  const util = {};

  util.clamp = function (value, min, max) {
    if (value < min) return min;
    if (value > max) return max;
    return value;
  };

  // 画面に出す数値（内部は小数でもよい。表示は切り捨て）
  util.show = function (value) {
    return Math.floor(value);
  };

  // 数値 → ランク（G〜S）。config.ranks の min を上から見る
  util.rankOf = function (value) {
    const ranks = Dopa.config.ranks;
    const v = util.show(value);
    for (const r of ranks) if (v >= r.min) return r.rank;
    return ranks[ranks.length - 1].rank;
  };

  // ランクの強さ（G=0 … S=7）。ランクどうしの比較に使う
  util.rankScore = function (rank) {
    const ranks = Dopa.config.ranks;
    const i = ranks.findIndex((r) => r.rank === rank);
    return i < 0 ? 0 : ranks.length - 1 - i;
  };

  util.average = function (values) {
    if (!values.length) return 0;
    let sum = 0;
    for (const v of values) sum += v;
    return sum / values.length;
  };

  // 標準正規分布で z より小さい割合（Abramowitz・Stegun 26.2.17 の近似式。誤差は 0.0000001 未満）。
  // 係数は近似式のもので、ゲームの数値ではない
  util.normalCdf = function (z) {
    const t = 1 / (1 + 0.2316419 * Math.abs(z));
    const poly = t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
    const tail = (Math.exp((-z * z) / 2) / Math.sqrt(2 * Math.PI)) * poly;
    return z >= 0 ? 1 - tail : tail;
  };

  util.find = function (list, key) {
    for (const item of list) if (item.key === key) return item;
    return null;
  };

  // JSON にできる素の値だけの深いコピー（docs/api.md 1節）。
  // apply は渡された state を書き換えないので、入口でこれを通す
  util.clone = function (value) {
    if (value === null || typeof value !== 'object') return value;
    if (Array.isArray(value)) {
      const out = new Array(value.length);
      for (let i = 0; i < value.length; i += 1) out[i] = util.clone(value[i]);
      return out;
    }
    const out = {};
    for (const key of Object.keys(value)) {
      const v = value[key];
      if (v === undefined) continue; // undefined は state に入れない（docs/api.md 1節）
      out[key] = util.clone(v);
    }
    return out;
  };

  // オブジェクトの値を fn(値, key) に替えたもの（key の順はそのまま）
  util.mapValues = function (object, fn) {
    return Object.fromEntries(Object.entries(object).map(([key, value]) => [key, fn(value, key)]));
  };

  // 小数の見た目をそろえる（イベントに入れる数字など）
  util.round = function (value, digits) {
    const p = Math.pow(10, digits || 0);
    return Math.round(value * p) / p;
  };

  // --- 部員を区間に1人ずつ置く割り当て（自動プレイの並べ方と、いまの弱点が使う） ---

  // 部員を1人足す。best[組] ＝ 埋まった区間の組（ビットで表す）ごとの、いちばん小さい合計。costs：区間ごとの、この部員を置いたときの数。
  // → { best, put }。put[組] ＝ その組の最後に、この部員を置いた区間（置かないなら -1）
  util.addPerson = function (best, costs) {
    const next = best.slice();
    const put = new Array(best.length).fill(-1);
    for (let filled = 0; filled < best.length; filled += 1) {
      if (best[filled] === Infinity) continue;
      for (let s = 0; s < costs.length; s += 1) {
        if (filled & (1 << s)) continue;
        const to = filled | (1 << s);
        const sum = best[filled] + costs[s];
        if (sum < next[to]) {
          next[to] = sum;
          put[to] = s;
        }
      }
    }
    return { best: next, put };
  };

  // addPerson の best だけがほしいとき（だれをどこに置いたかは要らないとき）の、速いもの。値は addPerson と同じ
  util.addCosts = function (best, costs) {
    const next = best.slice();
    // 大きい組から見るので、まだ直していない（この部員を足す前の）小さい組だけを読む
    for (let filled = best.length - 1; filled > 0; filled -= 1) {
      for (let s = 0; s < costs.length; s += 1) {
        if (filled & (1 << s)) {
          const sum = next[filled ^ (1 << s)] + costs[s];
          if (sum < next[filled]) next[filled] = sum;
        }
      }
    }
    return next;
  };

  // まだだれも置いていない表。size は区間の数
  util.emptyBest = (size) => [0, ...new Array((1 << size) - 1).fill(Infinity)];

  Dopa.util = util;
})(typeof globalThis !== 'undefined' ? globalThis : this);
