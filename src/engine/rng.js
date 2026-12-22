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

  Dopa.rng = { create, toSeed };
})(typeof globalThis !== 'undefined' ? globalThis : this);
