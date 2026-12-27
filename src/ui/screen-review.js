// 契約更新の画面（局面 review。D-061）。毎年、結果（か、落ちた予選会）のあとに1枚。10年目だけは通らない。
// 上から：続投か解任か・評判の前とあと（棒）・来年の予算と内訳・来年（抜ける4年生と、来年の見通しの1行）。解任なら、評判まで。
// どの数も view.review と view.stake の値をそのまま出す。評判も部費も部員も、この画面を送ったときに動く。
// local は使わない
// 演出（motion.js）の段：rise だけ。評判の棒が、前の値からあとの値まで動く（字は、はじめから出ている）
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var el = ui.el;
  var parts = ui.parts;

  function text(cls, t) {
    return el('span', { class: cls || null, 'data-nowrap': true, text: t });
  }
  function sum(n) {
    return n + '万円';
  }

  // ---- 続投か、解任か ----

  // 今年の成績の言葉（view.review.result の key ごと）。来年、予選会があるかは、ここでは決めない（view.review.next.exempt を読む）
  var RESULTS = { ran: 'シード権に届かず', seeded: 'シード権', top3: 'シード権', won: '優勝' };
  function resultLine(r) {
    return r.result === 'failed' ? '予選会で落選' : '総合' + r.rank + '位　' + RESULTS[r.result];
  }

  function verdict(view) {
    var r = view.review;
    var cost = Dopa.config.contract.spare.cost;
    return el('section', { class: 'renewal', 'data-verdict': r.verdict }, [
      text('renewal-name', r.verdict === 'dismissed' ? '解任' : '続投'),
      text('renewal-result', r.verdict === 'dismissed' ? view.failStreak + '年続けて、予選会で落選' : resultLine(r)),
      r.verdict === 'spared' ? text('renewal-note', '評判を' + cost + '使って、首がつながった') : null,
      r.verdict === 'dismissed' ? text('renewal-note', view.year + '年間、おつかれさまでした') : null,
    ]);
  }

  // ---- 評判 ----

  function reputation(view) {
    var r = view.review;
    var p = r.reputation;
    var max = Dopa.config.prestige.range[1];
    var note = r.verdict === 'spared' ? 'うち 続投に−' + Dopa.config.contract.spare.cost : r.verdict === 'dismissed' ? '次の監督へ残る' : null;
    var low = Math.min(p.before, p.after);
    return el('section', { class: 'card rep' }, [
      el('p', { class: 'rep-line' }, [
        text('rep-label', '評判'),
        el('span', { class: 'rep-value', 'data-nowrap': true }, [p.before + ' → ', el('strong', { text: String(p.after) })]),
        el('span', { class: 'rep-delta', 'data-way': p.delta < 0 ? 'down' : p.delta > 0 ? 'up' : null, 'data-nowrap': true, text: (p.delta > 0 ? '+' : p.delta < 0 ? '−' : '±') + Math.abs(p.delta) }),
        note ? text('rep-note', note) : null,
      ]),
      el('div', { class: 'rep-bar', 'aria-hidden': 'true' }, [
        el('i', { class: 'rep-kept', style: 'width:' + (low / max) * 100 + '%' }),
        el('i', { class: 'rep-moved', 'data-way': p.delta < 0 ? 'down' : 'up', style: 'width:' + (Math.abs(p.delta) / max) * 100 + '%' }),
      ]),
    ]);
  }

  // ---- 来年の予算 ----

  function budget(view) {
    var b = view.review.budget;
    var s = b.sponsors;
    return el('section', { class: 'card fund' }, [
      el('p', { class: 'fund-line' }, [
        text('fund-label', '来年の予算'),
        el('strong', { class: 'fund-total', 'data-nowrap': true, text: sum(b.income) }),
        view.money.amount ? text('fund-left', '＋残り ' + sum(view.money.amount)) : null,
      ]),
      el('ul', { class: 'fund-items' }, b.items.map(function (item) {
        return el('li', {}, [
          text('fund-item', item.label),
          text('fund-amount', String(item.amount)),
          item.key === 'sponsor' ? text('fund-note', s.before === s.after ? s.after + '社' : s.before + ' → ' + s.after + '社') : null,
        ]);
      })),
    ]);
  }

  // ---- 来年 ----

  // 来年の契約の見通し。来年がシード権の年（予選会がない）か、最後の年（落ちても勇退）なら、そのことを言う
  function ahead(view) {
    if (view.review.next.left === 1) return { text: '来年が、監督の最後の年' };
    if (view.review.next.exempt) return { text: '来年はシード権で、予選会なし' };
    return {
      free: { text: '来年、予選会に落ちても続投' },
      spare: { text: '来年落ちたら、評判を' + Dopa.config.contract.spare.cost + '使って続投', tone: 'spare' },
      must: { text: '来年、予選会に落ちたら解任', tone: 'danger' },
    }[view.stake.key];
  }

  function nextYear(view) {
    var r = view.review;
    var line = ahead(view);
    var section = function (l) { return l.section === null ? '控え' : l.section + '区'; };
    return el('section', { class: 'card next-year' }, [
      el('h2', {}, [text('', '監督 ' + r.next.year + '年目へ'), el('small', { 'data-nowrap': true, text: '最長' + view.years + '年' })]),
      el('p', { class: 'leaves-label', 'data-nowrap': true, text: '来年抜ける4年生' }),
      el('ul', { class: 'leaves' }, r.next.leaves.map(function (l) {
        return el('li', {}, [
          el('span', { class: 'leave-name', 'data-name': true, text: ui.surname(l.name) }),
          r.result === 'failed' ? null : text(l.section === null ? 'leave-at rest' : 'leave-at', section(l)), // 正月を走っていない年は、区間がない
        ]);
      })),
      el('p', { class: 'ahead' + (line.tone ? ' ' + line.tone : ''), 'data-nowrap': true, text: line.text }),
    ]);
  }

  // 見本の条件
  function here(v) { return v.phase === 'review'; }
  function is(verdict) { return function (v) { return v.review.verdict === verdict; }; }

  ui.registerScreen('review', {
    render: function (local, cue) {
      var view = ui.view();
      var out = view.review.verdict === 'dismissed';
      return parts.screen({
        name: 'review',
        head: parts.head({ title: '契約更新', side: text('head-year', view.year + '年目の終わり') }),
        body: [verdict(view), reputation(view), out ? null : budget(view), out ? null : nextYear(view)],
        foot: [parts.button({
          label: cue ? ui.motion.skipLabel : out ? '監督のまとめへ' : '来年の春へ',
          key: 'go',
          primary: true,
          onclick: function (event) { ui.act({ type: 'next' }, event); },
        })],
      });
    },
    beats: function (cue) { return cue.before.phase !== 'review' && ui.view().review.reputation.delta ? ['rise'] : []; },
    sample: {
      what: '続投。シード権に届かず、抜ける4年生に、正月を走った人と控えがいる', seed: 3, until: here,
      want: function (v) {
        var rest = v.review.result === 'ran' && v.year > 1 && v.review.next.leaves.filter(function (l) { return l.section === null; }).length;
        return !!rest && rest < v.review.next.leaves.length;
      },
    },
    presets: [
      { preset: 'spared', sample: { what: '2年続けて落ちたが、評判で続投', seeds: [45, 46], past: ui.sample.STRONG, ai: ui.sample.WEAK, until: here, want: is('spared') } },
      { preset: 'dismissed', sample: { what: '2年続けて落ちて、解任', seed: 59, until: here, want: is('dismissed') } },
      {
        // 評判が上がり、スポンサーが増える
        preset: 'won',
        sample: {
          what: '優勝して、スポンサーが増える', seed: 333, ai: ui.sample.STRONG, until: here,
          want: function (v) {
            return v.review.result === 'won' && v.review.budget.sponsors.after > v.review.budget.sponsors.before;
          },
        },
      },
    ],
  });
})();
