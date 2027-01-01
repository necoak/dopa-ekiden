'use strict';
// 部費とスポンサー（企画書7節「部費とスポンサー」、docs/api.md 11.3節）。Dopa.money。
// 数値は config.money から読む。万円の整数。
// 「来年の予算」の画面・年の始まり・昔の保存の読み替え（save.js）は、どれもここの budget で数える（食い違わないように）

(function (global) {
  const Dopa = (global.Dopa = global.Dopa || {});

  const money = {};

  const ITEMS = { base: '大学から', reputation: '評判', result: '今年の成績', sponsor: 'スポンサー' }; // 内訳の名前（見せる順）

  // 社数に n を足す。上限と下限で止める
  money.addSponsors = function (sponsors, n) {
    const { range } = Dopa.config.money.sponsor;
    return Dopa.util.clamp(sponsors + n, range[0], range[1]);
  };

  // 終わった年の記録（docs/api.md 7節の Year）→ 成績の key（config.money.results と config.prestige.byYear）。いちばんよい1つ
  money.resultOf = function (row) {
    if (!row.ran) return 'failed';
    if (row.won) return 'won';
    if (row.rank <= Dopa.config.money.topRank) return 'top3';
    return row.seeded ? 'seeded' : 'ran';
  };

  // その年の成績での、社数の増減。優勝した年は、シード権の分も足す
  function sponsorChange(row) {
    const { change } = Dopa.config.money.sponsor;
    if (!row.ran) return change.failed;
    return (row.seeded ? change.seeded : 0) + (row.won ? change.won : 0);
  }

  // 次の春に入る部費（docs/api.md 11.3節・11.7節の Budget）。先に社数、次に収入。
  // sponsors：いまの社数。row：終わる年の記録。契約の最初の春は null（成績なし。予選落ちではないので、社数は減らない）。
  // prestige：次の春の評判（その年の成績で動いたあと）
  money.budget = function (sponsors, row, prestige) {
    const { base, results, sponsor, perReputation } = Dopa.config.money;
    const after = row ? money.addSponsors(sponsors, sponsorChange(row)) : sponsors;
    const amounts = { base, reputation: Math.floor(prestige * perReputation), result: row ? results[money.resultOf(row)] : 0, sponsor: sponsor.income * after };
    const items = Object.keys(ITEMS).map((key) => ({ key, label: ITEMS[key], amount: amounts[key] }));
    return {
      income: items.reduce((sum, item) => sum + item.amount, 0),
      items,
      sponsors: { before: sponsors, after, max: sponsor.range[1] },
    };
  };

  Dopa.money = money;
})(typeof globalThis !== 'undefined' ? globalThis : this);
