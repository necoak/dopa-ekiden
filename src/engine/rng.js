'use strict';
// シード付き乱数。Dopa.rng。
//
// 同じシードと同じ操作の並びなら必ず同じ結果になる（docs/api.md 1節）。
// 状態は 32bit の整数1つだけなので、そのまま state に入れて JSON にできる。
// Math.random() には触らない。
//
// 使い方：
//   const rng = Dopa.rng.create(state.rng);   // state の整数から作る
//   rng.chance(0.3);                          // 進める
//   state.rng = rng.save();                   // 整数に戻して state に書く
//
// アルゴリズムは mulberry32（32bitの加算と乗算だけで、どの環境でも同じ値になる）。
//
// 用途ごとの「名前付きの流れ」（docs/api.md 1節「乱数の約束」）：
//   const rng = Dopa.rng.stream(seed, 'form', year, memberId);
// 流れは seed と名前だけで決まり、ほかの流れを何回引いたかに影響されない。state に途中の状態を持たない。

(function (global) {
  const Dopa = (global.Dopa = global.Dopa || {});

  // 任意の値 → 32bit の整数のシード
  function toSeed(value) {
    if (typeof value === 'number' && Number.isFinite(value)) return value >>> 0;
    const text = String(value === undefined || value === null ? '' : value);
    let h = 2166136261 >>> 0;
    for (let i = 0; i < text.length; i += 1) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  // normal の値を丸める単位。Math.log と Math.cos は最後の桁がブラウザによって違いうるので、
  // そこを落として、どの環境でも同じ値にする（ゲームの数値ではない）
  const NORMAL_UNIT = 1e-9;

  function create(seed) {
    let a = toSeed(seed);

    // 0 以上 1 未満
    function next() {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }

    const rng = {
      next,
      // 0 以上 n 未満の整数
      int(n) {
        if (n <= 0) return 0;
        return Math.floor(next() * n);
      },
      // min 以上 max 以下の整数（両端を含む）
      between(min, max) {
        if (max <= min) return min;
        return min + Math.floor(next() * (max - min + 1));
      },
      // min 以上 max 未満の小数
      float(min, max) {
        return min + next() * (max - min);
      },
      // 正規分布（平均 mean、標準偏差 sd）。いつもちょうど2回引く（Box–Muller 法）
      normal(mean, sd) {
        const radius = Math.sqrt(-2 * Math.log(1 - next()));
        const z = radius * Math.cos(2 * Math.PI * next());
        return mean + sd * (Math.round(z / NORMAL_UNIT) * NORMAL_UNIT);
      },
      chance(p) {
        if (p <= 0) return false;
        if (p >= 1) return true;
        return next() < p;
      },
      pick(list) {
        if (!list || !list.length) return null;
        return list[Math.floor(next() * list.length)];
      },
      // 重み付きの抽選。weightOf を省くと item.rate / item.prob を使う
      weighted(list, weightOf) {
        if (!list || !list.length) return null;
        const weight = weightOf || ((item) => (item.rate !== undefined ? item.rate : item.prob));
        let sum = 0;
        for (const item of list) sum += Math.max(0, weight(item));
        if (sum <= 0) return list[0];
        let r = next() * sum;
        for (const item of list) {
          r -= Math.max(0, weight(item));
          if (r < 0) return item;
        }
        return list[list.length - 1];
      },
      // 配列を混ぜる（新しい配列を返す）
      shuffle(list) {
        const out = list.slice();
        for (let i = out.length - 1; i > 0; i -= 1) {
          const j = Math.floor(next() * (i + 1));
          const t = out[i];
          out[i] = out[j];
          out[j] = t;
        }
        return out;
      },
      save() {
        return a >>> 0;
      },
    };

    return rng;
  }

  // 名前付きの流れ。labels は文字列か数（1 と '1' は同じ名前）。
  // JSON にしてから混ぜるので、('ab', 'c') と ('a', 'bc') は違う流れになる
  function stream(seed, ...labels) {
    let h = toSeed(JSON.stringify([toSeed(seed), ...labels].map(String)));
    // 似た名前（年が1つ違うだけ など）の流れが似ないように、ビットをよく混ぜる（MurmurHash3 の仕上げ）
    h ^= h >>> 16;
    h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    return create(h >>> 0);
  }

  Dopa.rng = { create, stream, toSeed };
})(typeof globalThis !== 'undefined' ? globalThis : this);
