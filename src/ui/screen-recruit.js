// 勧誘の画面（局面 recruit）。上から、いまの戦力の表（1〜8区）→ 3人組の案の札（2〜3枚。おすすめが、はじめから選ばれている）→ 主ボタン。
// ここまでが、送らずに見える（docs/backlog.md T-639 の条件17）。送ると、「1人ずつ選ぶ」、区間ごとの速い3人、いまの部員9人（共通の選手の行）、「タイトルへ」。
// 毎年の春に保存した直後の画面なので、ここにだけ「タイトルへ」を置く（docs/backlog.md M3-2）。保存できなかったら、札のすぐ下で知らせる。
// local：{ plan: 選んでいる案の key（なければ、おすすめ）, picks: [選んだ候補の番号]（「1人ずつ選ぶ」を開いているあいだだけ） }
// 案・おすすめ・理由の種・見込み・弱い区間・補強の印は、どれも view.recruit のまま。画面は、理由の文と並べ方だけを持つ。
// 候補は、名前・総合・向く区間・見立て（と賭け・素質の％）だけ。5つの能力と本当の素質は view になく、どこにも出ない
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var el = ui.el;
  var parts = ui.parts;

  function text(cls, t) {
    return el('span', { class: cls || null, 'data-nowrap': true, text: t });
  }
  // 名前は「姓 名」。札には姓だけを出す（候補と部員の姓は重ならない）
  function surname(name) {
    return name.split(' ')[0];
  }
  function isLast(view) {
    return view.year === view.years;
  }

  // ---- いまの戦力の表 ----

  function strength(view, row) {
    var now = {};
    view.recruit.sections.forEach(function (s) { now[s.no] = s.runner; });
    return parts.strength({ label: 'いまの戦力', sections: view.recruit.sections, rows: [{ key: 'now', label: 'いま', cells: now }, row] });
  }
  // 選んでいる案の3人が、来年の正月（契約の最後の年は、この正月）に走る見込みの所
  function nextRow(view, plan) {
    var cells = {};
    plan.next.forEach(function (n) { cells[n.no] = n; });
    return { key: 'next', label: (isLast(view) ? '正月' : '来年') + ' 約', cells: cells, whole: plan.next.length ? null : NO_RUNNER };
  }
  // 「1人ずつ選ぶ」：選んだ候補が向く区間の列に、1人につき1つの印
  function suitRow(view, picks) {
    var cells = {};
    view.recruit.sections.forEach(function (s) {
      var n = view.recruit.candidates.filter(function (c) { return picks.indexOf(c.index) >= 0 && c.sections.some(function (x) { return x.no === s.no; }); }).length;
      if (n) cells[s.no] = el('span', { class: 'suit-marks', 'aria-label': n + '人' }, Array.apply(null, Array(n)).map(function () { return el('i'); }));
    });
    return { key: 'suit', label: '取る子', cells: cells };
  }

  // ---- 3人組の案の札 ----

  var NO_RUNNER = '3人とも控え';

  // 札の見出し＝選ぶ理由。1行か2行
  function headline(view, plan) {
    var section = plan.reason.section;
    switch (plan.reason.key) {
      case 'fill': return '弱い' + section.name + 'に向く子を入れる';
      case 'fillNext': return [view.recruit.weak[0].name + 'に向く子がいない。', '次に弱い' + section.name + 'に向く子を入れる'];
      case 'now': return isLast(view) && !plan.next.length ? ['総合の高い3人。', 'この正月は控え'] : 'この正月から走れる';
      default: return '大化けに賭ける';
    }
  }

  // 1人ぶん：姓と、向く区間
  function trio(view, plan) {
    return el('span', { class: 'trio' }, plan.picks.map(function (index) {
      var c = view.recruit.candidates[index];
      return el('span', { class: 'trio-one' }, [el('strong', { 'data-name': true, text: surname(c.name) }), text('trio-suits', parts.suits(c.sections))]);
    }));
  }
  function line(key, label, children) {
    return el('span', { class: 'plan-line', 'data-line': key }, [text('plan-when', label)].concat(children));
  }
  function nextLine(view, plan) {
    return line('next', isLast(view) ? '正月' : '来年', plan.next.length
      ? [text('plan-about', '約')].concat(plan.next.map(function (n) { return el('span', { class: 'plan-run', 'data-nowrap': true }, [n.no + '区', parts.rank(n.rank, n.value)]); }))
      : [text(null, NO_RUNNER + 'の見込み')]);
  }
  // 契約が終わるときの、3人の総合の平均の見込み。賭けの案は、いちばん大きく賭ける1人の、当たりとはずれ。
  // 契約が終わるときの学年：いま入る1年生は、4年目には4年生、3年目の春に入れば2年生
  function grownLine(view, plan) {
    var grade = view.years - view.year + 1;
    var label = grade > 1 ? grade + '年生で' : '総合';
    var s = plan.spread;
    if (!s) return line('grown', label, [text('plan-about', '約'), parts.rank(plan.grown.rank, plan.grown.value)]);
    return line('grown', label, [
      el('span', { class: 'plan-value', 'data-nowrap': true }, [parts.rank(s.hit.rank, s.hit.value), ' か ', parts.rank(s.miss.rank, s.miss.value), el('span', { class: 'plan-odds', text: s.percent === 50 ? '（半々）' : '（当たり' + s.percent + '%）' })]),
      text('plan-sub', surname(view.recruit.candidates[s.index].name)),
    ]);
  }

  function plans(view, plan, onchange) {
    return parts.picks({
      group: 'plan', label: 'どの3人を取るか', value: plan.key, look: 'down', onchange: onchange,
      options: view.recruit.plans.map(function (p) {
        return { key: p.key, label: headline(view, p), best: p.best, notes: [trio(view, p), nextLine(view, p), grownLine(view, p)] };
      }),
    });
  }

  // ---- 1人ずつ選ぶ：候補6人の札。並びは candidates の順のまま ----

  // 押すと選び、もう一度押すと外れる。人数がそろっていたら、ほかを押しても変わらない
  function toggle(local, index, max) {
    var on = local.picks.indexOf(index) >= 0;
    if (!on && local.picks.length >= max) return;
    local.picks = on ? local.picks.filter(function (i) { return i !== index; }) : local.picks.concat(index);
    ui.redraw();
  }

  function candidate(c, sections, picked, onclick) {
    var suits = c.sections.map(function (s) { return s.no; });
    var marks = c.marks.map(function (s) { return s.no; });
    return el('button', { type: 'button', class: 'candidate', 'data-person': c.index, 'data-key': 'candidate-' + c.index, 'aria-pressed': String(picked), onclick: onclick }, [
      el('span', { class: 'candidate-top' }, [
        el('span', { class: 'mark', 'aria-hidden': 'true' }),
        ui.field('name', 'candidate-name', [el('span', { 'data-name': true, text: c.name })]),
        ui.field('total', 'candidate-total', [el('small', { text: '総合' }), parts.rank(c.rank, c.total)]),
      ]),
      // 上の表の8列と、縦にそろう8マス
      el('span', { class: 'suit-line eight' }, [text('strength-label', '向く')].concat(sections.map(function (s) {
        var kind = marks.indexOf(s.no) >= 0 ? 'weak' : suits.indexOf(s.no) >= 0 ? 'suit' : null;
        return ui.field('section-' + s.no, 'suit-cell', [kind === 'weak' ? '補強' : kind ? s.name : ''], { 'data-kind': kind });
      }))),
      el('span', { class: 'candidate-read' }, [
        ui.field('read', 'person-talent', [parts.talent(c)]),
        ui.field('stake', 'candidate-stake', ['賭け' + c.read.stake.label]),
        ui.field('odds', 'odds', c.read.odds.map(function (o) { return el('span', { class: 'odd' }, [o.label, el('strong', { text: o.percent + '%' })]); })),
      ]),
    ]);
  }

  // 素質の説明：候補にありうる素質を1行ずつ。文は view の note のまま。並びは素質の表の順
  function talents(candidates) {
    var by = {};
    candidates.forEach(function (c) { c.read.odds.forEach(function (o) { by[o.key] = o; }); });
    return parts.card('素質は、1回目の練習で分かる', [
      el('ul', { class: 'talent-notes' }, Dopa.config.member.paces.filter(function (p) { return by[p.key]; }).map(function (p) {
        return el('li', {}, [el('strong', { 'data-nowrap': true, text: by[p.key].label }), el('span', { 'data-nowrap': true, text: by[p.key].note })]);
      })),
    ]);
  }

  // ---- 送ると見えるもの ----

  // 区間ごとに、適性の高い3人と、補強すると速くなる秒
  var TOP = 3;
  function ranking(view) {
    var names = {};
    view.members.forEach(function (m) { names[m.id] = surname(m.name); });
    return el('section', { class: 'card fits' }, [
      el('h2', { text: '区間ごとの速い3人' }),
      el('div', { class: 'fits-row fits-cols', 'aria-hidden': 'true' }, [text('', ''), text('', '1番手'), text('', '2番手'), text('', '3番手'), text('fits-gain', '補強で速く')]),
    ].concat(view.recruit.sections.map(function (s) {
      return el('div', { class: 'fits-row', 'data-section': s.no, 'data-weak': s.weak }, [text('fits-no', s.name)].concat(
        s.ranking.slice(0, TOP).map(function (r) {
          return el('span', { class: 'fits-one' }, [el('span', { 'data-name': true, text: names[r.memberId] }), parts.rank(r.rank, r.value)]);
        }),
        text('fits-gain', s.gain ? s.gain + '秒' : '—')
      ));
    })));
  }

  // いまの部員。左の札は、上の表で走る区間
  function squad(view) {
    var runs = {};
    view.recruit.sections.forEach(function (s) { runs[s.runner.memberId] = s; });
    return el('section', { class: 'mates' }, [
      el('h2', { text: 'いまの部員（' + view.members.length + '人）' }),
      parts.roster({
        name: 'members',
        rows: view.members.map(function (m) {
          var s = runs[m.id];
          return {
            member: m,
            tag: s ? { text: s.name, tone: 'section' } : { text: '控え', tone: 'rest' },
            side: s ? [el('small', { text: '適性' }), parts.rank(s.runner.rank, s.runner.value)] : null,
          };
        }),
      }),
    ]);
  }

  var UNSAVED_TEXT = 'この端末では保存できません。遊べますが、閉じると消えます';
  var SAVED_TEXT = ['この年の春まで保存しました。', '途中で閉じても、ここから続けられます'];

  function question(label) {
    return el('div', { class: 'question' }, [
      el('h2', { 'data-nowrap': true, text: label }),
      el('p', { class: 'legend', 'data-nowrap': true }, [el('strong', { text: '弱い' }), '＝補強で速くなる区間']),
    ]);
  }

  // ---- 見本 ----

  function bestPlan(v) {
    return v.recruit.plans.filter(function (p) { return p.best; })[0];
  }
  function spring(v) {
    return v.phase === 'recruit';
  }
  // 称号がいちばん多い部員（同じなら一覧の先）
  function mostTitled(members) {
    return members.reduce(function (a, b) { return b.titles.length > a.titles.length ? b : a; });
  }
  var FIRST_SPRING = {
    what: '1年目の春で、案が3つ、おすすめがいちばん弱い区間に向く子、賭けの案が半々', seed: 2, until: function (v) { return spring(v) && v.year === 1; },
    want: function (v) { return v.recruit.plans.length === 3 && bestPlan(v).reason.key === 'fill' && v.recruit.plans[2].spread !== null && v.recruit.plans[2].spread.percent === 50; },
  };

  ui.registerScreen('recruit', {
    render: function (local) {
      var view = ui.view();
      var recruit = view.recruit;
      var plan = recruit.plans.filter(function (p) { return p.key === local.plan; })[0] || bestPlan(view);
      var single = !!local.picks;
      var picks = single ? local.picks : plan.picks;
      var left = recruit.pick - picks.length;
      function turn(list) { // 「1人ずつ選ぶ」を開くか、閉じる。上から見せる
        local.picks = list;
        ui.redraw();
        globalThis.scrollTo(0, 0);
      }
      var below = [
        ui.app.unsaved ? parts.notice(UNSAVED_TEXT) : null,
        parts.button({ label: single ? '3人組の案にもどる' : '1人ずつ選ぶ', key: 'mode', onclick: function () { turn(single ? null : plan.picks.slice()); } }),
        single ? talents(recruit.candidates) : null,
        ranking(view),
        squad(view),
        parts.button({ label: 'タイトルへ', key: 'title', note: ui.app.unsaved ? null : parts.phrases(SAVED_TEXT), onclick: function () { ui.toTitle(); } }),
      ];
      return parts.screen({
        name: single ? 'recruit single' : 'recruit',
        scroll: true,
        head: parts.hud(view),
        body: [
          question(single ? 'だれを取る？' : 'どの' + recruit.pick + '人を取る？'),
          strength(view, single ? suitRow(view, picks) : nextRow(view, plan)),
          single
            ? el('div', { class: left ? 'candidates' : 'candidates full', 'data-roster': 'candidates' }, recruit.candidates.map(function (c) {
              return candidate(c, recruit.sections, picks.indexOf(c.index) >= 0, function () { toggle(local, c.index, recruit.pick); });
            }))
            : plans(view, plan, function (key) { local.plan = key; ui.redraw(); }),
        ].concat(below),
        foot: [
          parts.button({
            label: left ? 'あと' + left + '人選ぶ' : 'この' + recruit.pick + '人を取る',
            key: 'go',
            primary: true,
            disabled: left > 0,
            onclick: function () { ui.act({ type: 'recruit', picks: picks }); },
          }),
        ],
      });
    },
    sample: FIRST_SPRING,
    presets: [
      {
        // 賭けの案を選んだ所
        preset: 'gamble',
        sample: FIRST_SPRING,
        open: function () { return { plan: 'gamble' }; },
      },
      {
        // 「1人ずつ選ぶ」を開いた所。おすすめの3人が、はじめから入っている
        preset: 'pick',
        sample: {
          what: '弱い区間が2つ、補強の印が2つの候補と、賭けの大と、素質が3つの候補がいる', seed: 2, until: spring,
          want: function (v) {
            var list = v.recruit.candidates;
            return v.recruit.weak.length === 2 && list.some(function (c) { return c.marks.length === 2; }) &&
              list.some(function (c) { return c.read.stake.level === 3; }) && list.some(function (c) { return c.read.odds.length === 3; });
          },
        },
        open: function () { return { picks: bestPlan(ui.view()).picks.slice() }; },
      },
      {
        // いまの部員の一覧まで送った所
        preset: 'members',
        sample: {
          what: '称号のある部員が2人以上いて、一覧のはじめのほうに称号が3つ以上の部員がいる', seed: 121, until: spring,
          want: function (v) {
            return v.members.filter(function (m) { return m.titles.length; }).length >= 2 && v.members.indexOf(mostTitled(v.members)) < 3 && mostTitled(v.members).titles.length >= 3;
          },
        },
        after: function (root) { root.querySelector('.mates').scrollIntoView(); },
      },
      {
        // 案が2つの春
        preset: 'pair',
        sample: {
          what: '案が2つ', seed: 3, until: spring, want: function (v) { return v.recruit.plans.length === 2 && v.year < v.years; },
        },
      },
      {
        // 契約の最後の年。おすすめは総合の高い3人で、この正月には走らない見込み
        preset: 'last',
        sample: {
          what: '契約の最後の年で、案が3つあり、おすすめの3人が正月に走らない見込み', seed: 1, until: function (v) { return spring(v) && v.year === v.years; },
          want: function (v) { return v.recruit.plans.length === 3 && bestPlan(v).next.length === 0; },
        },
      },
      {
        // 前の年に予選会で落ちた春。いちばん弱い区間に向く子がいない（おすすめの理由が2行で、いちばん長い）
        preset: 'warned',
        sample: {
          what: '前の年に予選会で落ちた2年目で、いちばん弱い区間に向く候補がいない', seed: 2, until: function (v) { return spring(v) && v.year === 2; },
          want: function (v) { return !v.history[0].qualifier.passed && bestPlan(v).reason.key === 'fillNext'; },
        },
      },
      {
        // 保存に失敗した
        preset: 'unsaved',
        sample: FIRST_SPRING,
        open: function () { ui.app.unsaved = true; },
      },
    ],
  });
})();
