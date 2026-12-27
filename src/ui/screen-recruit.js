// 勧誘の画面（局面 recruit。D-057）。1つの表を見て、1人ずつ、3回選ぶ。
// 表（parts.matrix）は上から：区の見出し → いま（今年走る人の強さ。4年の所は色）→ 来年（4年が抜けて、ここまでに取った子を入れた並び。いない区間は「抜け」）
// → ＋○○（選んでいる子を取ると、変わる区間だけ）→ 候補6人（押すと選ぶ）→ いまの部員9人。おすすめの1人が、はじめから選ばれている。
// 主ボタンの上の2行：選んでいる子を取る理由と、4年の正月の見込み（賭けなら、当たりとはずれ）。「くわしく」で詳細の板。
// 候補を部員より上に置くのは、「抜け」のすぐ下で、その列の数をくらべるため（高さ560 では、部員の行だけが、送らないと見えない）。
// 毎年の春に保存した直後の画面なので、ここにだけ「タイトルへ」を置く（docs/backlog.md M3-2）。保存できなかったら、表のすぐ下で知らせる。
// local：{ picks: [取った候補の番号。取った順], chosen: 選んでいる候補の番号（押していなければ、おすすめ） }
// 並び・「抜け」・おすすめ・理由の種・見込みは、view.recruit.grid と Dopa.engine.recruitBoard のまま。画面がするのは、2つの並びの見えている数をくらべることだけ。
// 候補の5つの能力と本当の素質は view になく、どこにも出ない
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var el = ui.el;
  var parts = ui.parts;

  function text(cls, t) {
    return el('span', { class: cls || null, 'data-nowrap': true, text: t });
  }
  function boardOf(picks) {
    return Dopa.engine.recruitBoard(ui.app.state, picks);
  }

  // before → after で、見えている数が変わる区間：[{ no, name, cell: 後の数, filled: 「抜け」が埋まる, up }]
  function changes(view, before, after) {
    return after.next.map(function (cell, i) {
      var old = before.next[i];
      if (cell.value === old.value) return null;
      return { no: cell.no, name: view.recruit.sections[i].name, cell: cell, filled: old.id === null, up: old.id === null || cell.value > old.value };
    }).filter(Boolean);
  }

  // ---- 選んでいる子を取る理由（主ボタンの上の1行目） ----

  function benchText(view) {
    return (view.recruit.grid.isLastYear ? 'この正月' : '来年') + 'は控えの見込み';
  }
  // おすすめの理由（recruitBoard の suggest.reason の key ごとに1つ）。区間は、本人が走る所とは限らない（前の走者が動いて埋まることがある）ので、「○○が走る」とは言わない
  var REASONS = {
    empty: '{区}の抜けが埋まる',
    leave: '4年が抜ける{区}に効く',
    faster: '{区}が強くなる',
    grow: '先の伸びがいちばん',
    bench: '見込みがいちばん高い', // grow も bench も、まれに並びに入る人なので、控えとは言わない
  };
  function reasonOf(reason) {
    return REASONS[reason.key].replace('{区}', reason.section && reason.section.name);
  }
  // おすすめでない子は、表の変わる所を、そのまま言葉に
  function effectOf(view, list) {
    var filled = list.filter(function (c) { return c.filled; });
    var up = list.filter(function (c) { return c.up; });
    if (!list.length) return benchText(view);
    if (filled.length) return filled.map(function (c) { return c.name; }).join('・') + 'の抜けが埋まる';
    return up.length ? up.slice(0, 3).map(function (c) { return c.name; }).join('・') + 'が強くなる' : '走る区間が入れ替わる';
  }

  // ---- 表 ----

  // 候補の行の左：顔、名前と天候に強い印、見立て
  var FACE = 28;
  function comer(c) {
    return [
      ui.field('face', 'comer-face', [ui.face(c.face, FACE)]),
      el('span', { class: 'comer-who' }, [
        el('span', { class: 'comer-top' }, [
          ui.field('name', 'comer-name', [el('span', { 'data-name': true, text: ui.surname(c.name) })]),
          ui.field('like', 'comer-like', [parts.like(c.like)]),
        ]),
        ui.field('read', 'comer-read', [c.read.label], { 'data-stake': c.read.stake.key }),
      ]),
    ];
  }
  // 部員の行の左：名前、学年、天候に強い印
  function mate(m) {
    return [
      ui.field('name', 'mate-name', [el('span', { 'data-name': true, text: ui.surname(m.name) })]),
      ui.field('grade', 'mate-grade', [m.grade + '年']),
      ui.field('like', 'mate-like', [parts.like(m.like)]),
    ];
  }

  // o：{ picks, chosen, now: いまの picks の board, then: chosen も取ったときの board, list: changes }
  function table(view, o, onpress) {
    var recruit = view.recruit;
    var grid = recruit.grid;
    var last = grid.isLastYear; // 最後の年は、来年がない：抜けも、4年の色もない
    var mates = {};
    view.members.forEach(function (m) { mates[m.id] = m; });
    function cellsOf(list, look) {
      var cells = {};
      list.forEach(function (n) { cells[n.no] = n.id === null ? { text: '抜け', look: 'gap' } : { rank: n.rank, value: n.value, look: look(n) }; });
      return cells;
    }
    var nowAt = {};
    grid.now.forEach(function (n) { nowAt[n.no] = n.value; });
    var plus = {};
    o.list.forEach(function (c) { plus[c.no] = { rank: c.cell.rank, value: c.cell.value, look: c.up ? 'up' : 'down' }; });

    return parts.matrix({
      label: '部員と候補の、区間ごとの強さ',
      columns: recruit.sections,
      gaps: o.now.next.filter(function (n) { return n.id === null; }).map(function (n) { return n.no; }),
      bands: [
        { key: 'now', label: 'いま', cells: cellsOf(grid.now, function (n) { return n.leaves && !last ? 'leave' : null; }) },
        { key: 'next', label: (last ? '正月' : '来年') + ' 約', cells: cellsOf(o.now.next, function (n) { return !last && n.value < nowAt[n.no] ? 'down' : null; }) }, // 上の「いま」の数より低い所（view の down は、4年が抜けた所だけ）
        { key: 'plus', label: '＋' + ui.surname(recruit.candidates[o.chosen].name), cells: plus, whole: o.list.length ? null : benchText(view) },
      ],
      groups: [
        {
          name: 'candidates',
          rows: grid.candidates.map(function (g) {
            var c = recruit.candidates[g.index];
            var turn = o.picks.indexOf(c.index);
            var taken = turn >= 0;
            var chosen = c.index === o.chosen;
            var runs = (taken ? o.now : chosen ? o.then : { next: [] }).next.filter(function (n) { return n.id === c.id; }).map(function (n) { return n.no; })[0];
            var suits = c.sections.map(function (s) { return s.no; });
            return {
              id: c.index, key: 'candidate-' + c.index, head: comer(c), pressed: chosen, tone: taken ? 'taken' : null,
              cells: g.next.map(function (x, i) {
                var no = recruit.sections[i].no;
                return { rank: x.rank, value: x.value, look: no === runs ? 'run' : suits.indexOf(no) >= 0 ? 'suit' : null };
              }),
              flag: taken ? { text: (turn + 1) + '人目（押すと取り消し）', tone: 'taken' } : o.now.suggest.index === c.index ? { text: 'おすすめ', tone: 'best' } : null,
              label: taken ? '取り消す' : null,
              onclick: function () { onpress(c.index); },
            };
          }),
        },
        {
          name: 'mates',
          rows: grid.members.map(function (g) {
            var leaves = g.leaves && !last;
            return {
              id: g.memberId, head: mate(mates[g.memberId]), tone: leaves ? 'leave' : null,
              cells: g.now.map(function (x, i) { return { rank: x.rank, value: x.value, look: recruit.sections[i].no !== g.at ? null : leaves ? 'leave' : 'run' }; }),
            };
          }),
        },
      ],
    });
  }

  function question(view, left) {
    return el('div', { class: 'question' }, [
      el('h2', { 'data-nowrap': true }, ['だれを取る？', el('small', { text: 'あと' + left + '人' })]),
      view.recruit.grid.isLastYear
        ? el('p', { class: 'legend', 'data-nowrap': true, text: '最後の年。来年はない' })
        : el('p', { class: 'legend', 'data-nowrap': true }, [el('i', { 'aria-hidden': 'true' }), '＝4年。来年はいない']),
    ]);
  }

  // ---- 主ボタンの上の2行：理由と、4年の正月の見込み ----

  // 見込みの数の学年：4年の正月。契約の終わりが先なら、最後の正月
  function grownText(view, c, g) {
    var grade = Math.min(Dopa.config.member.grades, view.years - view.year + 1);
    var s = g.spread;
    return [grade > 1 ? grade + '年生で ' : '総合 '].concat(s
      ? [parts.rank(s.hit.rank, s.hit.value), ' か ', parts.rank(s.miss.rank, s.miss.value), s.percent === 50 ? '（半々）' : '（当たり' + s.percent + '%）']
      : ['約', parts.rank(g.grown.rank, g.grown.value)]);
  }
  function say(view, o) {
    var c = view.recruit.candidates[o.chosen];
    var tip = o.now.suggest;
    var best = tip.index === o.chosen;
    return el('div', { class: 'say' }, [
      el('div', {}, [
        el('p', { class: 'say-why', role: 'status' }, [best ? text('pick-best', 'おすすめ') : null, text('', best ? reasonOf(tip.reason) : effectOf(view, o.list))]),
        el('p', { class: 'say-grown' }, [el('span', { 'data-nowrap': true }, grownText(view, c, view.recruit.grid.candidates[o.chosen])), c.like ? text('say-like', c.like.label) : null]),
      ]),
      el('button', { type: 'button', class: 'say-more', 'data-key': 'more', 'aria-label': c.name + 'の詳細', text: 'くわしく', onclick: function () { ui.profile.open(c.id); } }),
    ]);
  }

  // ---- 表の下：いまの部員の、全部の能力（共通の選手の行） ----

  function squad(view) {
    var runs = {};
    view.recruit.sections.forEach(function (s) { runs[s.runner.memberId] = s; });
    return el('section', { class: 'mates' }, [
      el('h2', { text: 'いまの部員（' + view.members.length + '人）' }),
      parts.roster({
        name: 'members',
        sash: view.school.color,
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

  // ---- 見本 ----

  function spring(v) {
    return v.phase === 'recruit';
  }
  // おすすめのまま、count 人取ったところ
  function advised(count) {
    var picks = [];
    while (picks.length < count) picks.push(boardOf(picks).suggest.index);
    return picks;
  }
  // 称号がいちばん多い部員（同じなら一覧の先）
  function mostTitled(members) {
    return members.reduce(function (a, b) { return b.titles.length > a.titles.length ? b : a; });
  }
  var FIRST_SPRING = {
    what: '1年目の春で、4年が3人とも正月を走り、賭けの当たりが半々の候補がいる', seed: 2, until: function (v) { return spring(v) && v.year === 1; },
    want: function (v) {
      return v.recruit.grid.now.filter(function (n) { return n.leaves; }).length === 3 && v.recruit.grid.candidates.some(function (c) { return !!c.spread && c.spread.percent === 50; });
    },
  };

  ui.registerScreen('recruit', {
    render: function (local) {
      var view = ui.view();
      var recruit = view.recruit;
      var picks = local.picks || [];
      var now = boardOf(picks);
      var chosen = local.chosen === undefined ? now.suggest.index : local.chosen;
      var then = boardOf(picks.concat(chosen));
      var o = { picks: picks, chosen: chosen, now: now, then: then, list: changes(view, now, then) };

      function press(index) { // 取った子を押すと、取り消して、選んだ所に戻る（主ボタンで、また取れる）
        local.picks = picks.filter(function (i) { return i !== index; });
        local.chosen = index;
        ui.redraw();
      }
      function take() {
        var next = picks.concat(chosen);
        if (next.length === recruit.pick) {
          ui.act({ type: 'recruit', picks: next });
          return;
        }
        local.picks = next;
        local.chosen = undefined; // 次のおすすめへ
        ui.redraw();
        ui.tapGuard.start(); // 2度押しで、次の子まで取らない
      }
      return parts.screen({
        name: 'recruit',
        scroll: true,
        head: parts.hud(view),
        body: [
          question(view, recruit.pick - picks.length),
          table(view, o, press),
          ui.app.unsaved ? parts.notice(UNSAVED_TEXT) : null,
          squad(view),
          parts.button({ label: 'タイトルへ', key: 'title', note: ui.app.unsaved ? null : parts.phrases(SAVED_TEXT), onclick: function () { ui.toTitle(); } }),
        ],
        foot: [
          say(view, o),
          parts.button({ label: ui.surname(recruit.candidates[chosen].name) + 'を取る（' + (picks.length + 1) + '人目）', key: 'go', primary: true, onclick: take }),
        ],
      });
    },
    sample: FIRST_SPRING,
    presets: [
      {
        // おすすめでない候補を押した所
        preset: 'other',
        sample: FIRST_SPRING,
        open: function () {
          var tip = boardOf([]).suggest.index;
          return { chosen: ui.view().recruit.grid.candidates.filter(function (c) { return c.index !== tip && c.spread; })[0].index };
        },
      },
      { preset: 'second', sample: FIRST_SPRING, open: function () { return { picks: advised(1) }; } },
      { preset: 'third', sample: FIRST_SPRING, open: function () { return { picks: advised(2) }; } },
      {
        // 契約の最後の年。「抜け」がなく、おすすめも正月は控えの見込み
        preset: 'last',
        sample: { what: '契約の最後の年', seed: 8, until: function (v) { return spring(v) && v.year === v.years; } },
      },
      {
        // いまの部員の一覧まで送った所
        preset: 'members',
        sample: {
          what: '称号のある部員が2人以上いて、一覧のはじめのほうに称号が3つ以上の部員がいる', seed: 95, until: spring,
          want: function (v) {
            return v.members.filter(function (m) { return m.titles.length; }).length >= 2 && v.members.indexOf(mostTitled(v.members)) < 3 && mostTitled(v.members).titles.length >= 3;
          },
        },
        after: function (root) { root.querySelector('.mates').scrollIntoView(); },
      },
      {
        // 前の年に予選会で落ちた春。上の帯に、解任の知らせ
        preset: 'warned',
        sample: { what: '前の年に予選会で落ちた2年目', seed: 15, until: function (v) { return spring(v) && v.year === 2; }, want: function (v) { return !v.history[0].qualifier.passed; } },
      },
      {
        // 保存に失敗した
        preset: 'unsaved',
        sample: FIRST_SPRING,
        open: function () { ui.app.unsaved = true; },
      },
      {
        // おすすめの候補の「くわしく」を押した所。素質は見立てのまま、能力は出ない
        preset: 'profile',
        sample: FIRST_SPRING,
        open: function () { return { profile: ui.view().recruit.candidates[advised(1)[0]].id }; },
      },
    ],
  });
})();
