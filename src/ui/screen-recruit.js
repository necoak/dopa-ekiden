// 勧誘の画面（局面 recruit。D-057・D-076）。3人を、1人ずつ選ぶ。問いは2つ：「どの区間を補強する？」→「6区に、だれを取る？」。
// おすすめの区間とおすすめの1人が、はじめから選ばれているので、主ボタンを3回押すだけでもよい。
//   区間のカード：おすすめの1人が走る区間 → 「抜け」（来年いない区間）→ 補強したい区間、の順に2つと「ほか」（押すと、全部の区間）。
//                 おすすめの区間には、いつも「おすすめ」の札（ほかを選んでも残る。D-077）。
//                 おすすめの理由に区間がないとき（先の伸びがいちばん）は、区間の代わりに「先の楽しみ」。
//   人のカード：おすすめの区間なら、おすすめの1人がいつもいちばん上。続けて、その区間の力が強い順に、合わせて3人（「ほかの○人」で残りも）。数は、その区間の力1つだけ。顔を押すと詳細の板。
//   緑の帯：選んでいる子を取ると、その区間がどう変わるか（前 → 後）と、残る穴。問いとほかの区間を見せるときは、その子がどこを走るかを先に言う。
//   「全員の表で見る」：部員と候補 × 1〜8区の表（parts.matrix）を、下から出す板で。表からも選べて、取った子を押すと取り消せる。
// 毎年の春に保存した直後の画面なので、ここにだけ「タイトルへ」を置く（docs/backlog.md M3-2）。
// local：{ picks: [取った候補の番号。取った順], section: 選んでいる区間の番号か 'future'（押していなければ、おすすめ）, chosen: 選んでいる候補の番号（押していなければ、カードのいちばん上の人）,
//          wide: 全部の区間を出しているか, more: 全部の候補を出しているか, table: 表の板を開いているか }
// 並び・「抜け」・おすすめ・理由の種・見込みは、view.recruit.grid と Dopa.engine.recruitBoard のまま。画面がするのは、並べ替えと、2つの並びの見えている数をくらべることだけ。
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

  // ---- いまの選び ----

  var FUTURE = 'future'; // 区間の代わりの、「先の楽しみ」
  function runsAt(board, id) { // その人が走る区間（なければ null）
    var cell = board.next.filter(function (n) { return n.id === id; })[0];
    return cell ? cell.no : null;
  }
  // 見込みの正月に走らない人か。走るのに数が変わらないだけの人には、控えと言わない（H-033）
  function season(view) { return view.recruit.grid.isLastYear ? 'この正月' : '来年'; }

  // 選んでいるものを、画面が使う形に：{ picks, now: いまの並び, best: おすすめの { index, section, moves: その人は、おすすめの区間でなく、ほかを走るか（前の走者が動いて、そこが埋まる） },
  //   section, chosen, then: chosen も取ったときの並び, list: 変わる区間 }
  function stateOf(view, local) {
    var picks = local.picks || [];
    var now = boardOf(picks);
    var tip = now.suggest.index;
    var at = now.suggest.reason.section;
    var o = { picks: picks, now: now, best: { index: tip, section: at ? at.no : FUTURE, moves: !!at && runsAt(boardOf(picks.concat(tip)), view.recruit.candidates[tip].id) !== at.no } };
    o.section = local.section === undefined ? o.best.section : local.section;
    o.chosen = local.chosen === undefined ? ranked(view, o)[0].index : local.chosen;
    o.then = boardOf(picks.concat(o.chosen));
    o.list = changes(view, now, o.then);
    return o;
  }
  // いまの問いに効く、1人の数：
  //   その区間の、本人の力。「先の楽しみ」なら、4年の正月の見込み。
  //   おすすめの人が、ほかを走ってその区間を埋めるときは、取ったあとのその区間の力（team。本人の力でくらべると、おすすめが強く見えない）
  function powerOf(view, o, index) {
    var g = view.recruit.grid.candidates[index];
    if (o.section === FUTURE) return g.grown;
    return isTeam(o) ? boardOf(o.picks.concat(index)).next[o.section - 1] : g.next[o.section - 1];
  }
  function isTeam(o) { return o.section === o.best.section && o.best.moves; }
  // まだ取っていない候補を、その数の大きい順に → [{ index, power }]（同じなら、おすすめ → 一覧の順）。
  // おすすめの区間（「先の楽しみ」も）では、力の順にかかわらず、おすすめが先頭（おすすめは、ほかの区間や先の伸びも見て決まる）
  function ranked(view, o) {
    var tip = o.best.index;
    return view.recruit.candidates.filter(function (c) { return o.picks.indexOf(c.index) < 0; }).map(function (c) { return { index: c.index, power: powerOf(view, o, c.index) }; })
      .sort(function (a, b) {
        var first = (b.index === tip) - (a.index === tip);
        return (o.section === o.best.section || o.section === FUTURE ? first : 0) || b.power.value - a.power.value || first || a.index - b.index;
      });
  }
  // 区間のカードの順：おすすめ → 抜け → 補強したい区間（伸びしろの大きい順）→ 残り。最後に「先の楽しみ」
  function sectionOrder(view, o) {
    var gaps = o.now.next.filter(function (n) { return n.id === null; }).map(function (n) { return n.no; });
    var weak = view.recruit.sections.filter(function (s) { return s.weak; }).sort(function (a, b) { return b.gain - a.gain; }).map(function (s) { return s.no; });
    return [o.best.section].concat(gaps, weak, view.recruit.sections.map(function (s) { return s.no; }), FUTURE).filter(function (x, i, all) { return all.indexOf(x) === i; });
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
        { key: 'plus', label: '＋' + ui.surname(recruit.candidates[o.chosen].name), cells: plus, whole: o.list.length ? null : runsAt(o.then, recruit.candidates[o.chosen].id) === null ? season(view) + 'は控えの見込み' : '数は変わらない' },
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
              id: c.index, key: 'row-' + c.index, head: comer(c), pressed: chosen, tone: taken ? 'taken' : null,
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

  // ---- 問い1：どの区間を補強する？ ----

  function sectionName(view, no) {
    return no !== FUTURE ? view.recruit.sections[no - 1].name : view.recruit.grid.isLastYear ? '総合の力' : '先の楽しみ';
  }
  function sectionCards(view, o, wide, onpick, onwide) {
    var order = sectionOrder(view, o);
    var shown = wide ? order : order.slice(0, 2);
    if (shown.indexOf(o.section) < 0) shown = shown.concat(o.section); // 「ほか」や表から選んだ区間
    function card(no) {
      var cell = no === FUTURE ? null : o.now.next[no - 1];
      return { key: String(no), title: sectionName(view, no), best: no === o.best.section, sub: !cell ? (view.recruit.grid.isLastYear ? 'この正月' : endGrade(view) + '年で強い') : cell.id === null ? '来年いない' : (view.recruit.grid.isLastYear ? '正月 ' : '来年 ') + cell.rank + ' ' + cell.value, bad: !!cell && cell.id === null };
    }
    return parts.choose({
      group: 'section', label: '補強する区間', size: 'mini', value: String(o.section),
      onchange: function (key) { if (key === 'other') onwide(); else onpick(key === FUTURE ? FUTURE : Number(key)); },
      options: shown.map(card).concat(shown.length < 3 ? { key: 'other', title: 'ほか', sub: '全部の区間' } : []),
    });
  }

  // ---- 問い2：6区に、だれを取る？ ----

  var SHOWN = 3;
  function peopleCards(view, o, more, onpick) {
    var list = ranked(view, o);
    var shown = more ? list : list.slice(0, SHOWN);
    if (!shown.some(function (x) { return x.index === o.chosen; })) shown = shown.slice(0, SHOWN - 1).concat(list.filter(function (x) { return x.index === o.chosen; })); // 表から選んだ人
    var label = o.section === FUTURE ? (endGrade(view) > 1 ? endGrade(view) + '年の力' : '正月の力') : isTeam(o) ? '取ると' + sectionName(view, o.section) + 'は' : sectionName(view, o.section) + 'の力';
    return parts.choose({
      group: 'candidate', label: '取る候補', size: 'big', value: String(o.chosen), onchange: function (key) { onpick(Number(key)); },
      options: shown.map(function (x) {
        var c = view.recruit.candidates[x.index];
        return {
          key: String(c.index), title: ui.surname(c.name), sub: c.read.label + (c.like ? '・' + c.like.label : ''), best: c.index === o.best.index, face: c.face,
          onface: function () { ui.profile.open(c.id); },
          figure: { label: label, value: cellText(x.power) },
        };
      }),
    });
  }

  // ---- 緑の帯：選んでいる子を取ると ----

  function cellText(cell) { return cell.value === null ? 'いない' : parts.rank(cell.rank, cell.value); }
  // 見せる区間：問いの区間がよくなるなら、そこ。ならなければ、いちばんよくなる区間（埋まる「抜け」→ 数の上がりが大きい所）。どこもよくならなければ、問いの区間のまま
  function changeOf(view, o) {
    var c = view.recruit.candidates[o.chosen];
    var name = ui.surname(c.name);
    var runs = runsAt(o.then, c.id);
    var gaps = o.then.next.filter(function (n) { return n.id === null; }).map(function (n) { return n.no; });
    var had = o.now.next.some(function (n) { return n.id === null; });
    var up = o.list.filter(function (x) { return x.up; });
    function rise(x) { return x.filled ? 1000 + x.cell.value : x.cell.value - o.now.next[x.no - 1].value; }
    var shown = up.filter(function (x) { return x.no === o.section; })[0] || (o.section === FUTURE ? null : up.sort(function (a, b) { return rise(b) - rise(a); })[0]);
    var no = shown ? shown.no : o.section;
    var notes = [
      no !== o.section ? null : runs === null ? season(view) + 'は控え' : runs === no ? null : name + 'は ' + runs + '区',
      gaps.length ? '残る穴は ' + gaps.join('・') + '区' : had ? '穴は、全部埋まる' : null,
    ].filter(Boolean);
    if (no === FUTURE) {
      return { lead: name + 'を取ると、' + endName(view) + 'の力は', to: [el('small', { text: '約 ' }), cellText(powerOf(view, o, o.chosen))], note: notes };
    }
    var before = o.now.next[no - 1];
    var after = o.then.next[no - 1];
    var same = before.value === after.value;
    // 問いとほかの区間を見せるときは、その子の走る区間から言う：本人がそこを走るか、本人がほかに入って、前からいる人がそこへ動くか
    var why = no === o.section ? name + 'を取ると、'
      : runs === no ? name + 'は、' + sectionName(view, no) + 'を走る見込み。'
        : runs === null ? name + 'は控え。' : name + 'が' + sectionName(view, runs) + 'を走ると、';
    return {
      lead: why + season(view) + 'の' + sectionName(view, no) + 'は',
      from: same ? null : cellText(before), to: same ? [cellText(after), el('small', { text: ' のまま' })] : cellText(after), note: notes,
    };
  }

  // ---- 表の板の、選んでいる子の見込み（賭けなら、当たりとはずれ） ----

  // 見込みの数の学年：4年の正月。契約の終わりが先なら、最後の正月
  function endGrade(view) {
    return Math.min(Dopa.config.member.grades, view.years - view.year + 1);
  }
  function endName(view) {
    return endGrade(view) > 1 ? endGrade(view) + '年の正月' : 'この正月';
  }
  function grownText(view, c, g) {
    var grade = endGrade(view);
    var s = g.spread;
    return [grade > 1 ? grade + '年生で ' : '総合 '].concat(s
      ? [parts.rank(s.hit.rank, s.hit.value), ' か ', parts.rank(s.miss.rank, s.miss.value), s.percent === 50 ? '（半々）' : '（当たり' + s.percent + '%）']
      : ['約', parts.rank(g.grown.rank, g.grown.value)]);
  }
  function say(view, o) {
    var c = view.recruit.candidates[o.chosen];
    return el('p', { class: 'say' }, [el('strong', { 'data-name': true, text: ui.surname(c.name) }), el('span', { 'data-nowrap': true }, grownText(view, c, view.recruit.grid.candidates[o.chosen]))]);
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

  // 人を取るか、取り消したあと：選びを、おすすめに戻す
  function reset(local, picks) {
    Object.assign(local, { picks: picks, section: undefined, chosen: undefined, wide: false, more: false });
  }

  var UNSAVED_TEXT = 'この端末では保存できません。遊べますが、閉じると消えます';
  var SAVED_TEXT = 'この年の春まで、保存してある';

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
      var o = stateOf(view, local);
      function take() {
        var next = o.picks.concat(o.chosen);
        if (next.length === recruit.pick) {
          ui.act({ type: 'recruit', picks: next });
          return;
        }
        reset(local, next); // 次のおすすめへ
        ui.redraw();
        globalThis.scrollTo(0, 0);
        ui.tapGuard.start(); // 2度押しで、次の子まで取らない
      }
      var left = recruit.candidates.length - o.picks.length - SHOWN;
      return parts.screen({
        name: 'recruit',
        scroll: true,
        head: parts.hud(view),
        body: [
          parts.ask('どの区間を補強する？', (o.picks.length + 1) + '人目／' + recruit.pick + '人'),
          sectionCards(view, o, !!local.wide, function (no) {
            Object.assign(local, { section: no, chosen: undefined, more: false });
            ui.redraw();
          }, function () {
            local.wide = true;
            ui.redraw();
          }),
          parts.ask(o.section === FUTURE ? (recruit.grid.isLastYear ? 'だれを取る？' : '先の楽しみに、だれを取る？') : sectionName(view, o.section) + 'に、だれを取る？'),
          peopleCards(view, o, !!local.more, function (i) {
            Object.assign(local, { section: o.section, chosen: i });
            ui.redraw();
          }),
          parts.links([
            local.more || left < 1 ? null : parts.link('ほかの' + left + '人', 'more', function () { local.more = true; ui.redraw(); }),
            parts.link('全員の表で見る', 'table', function () { local.table = true; ui.redraw(); }),
          ]),
          ui.app.unsaved ? parts.notice(UNSAVED_TEXT) : null,
          el('div', { class: 'leave' }, [ui.app.unsaved ? null : parts.look(SAVED_TEXT), parts.link('タイトルへ', 'title', function () { ui.toTitle(); })]),
        ],
        foot: [
          parts.change(changeOf(view, o)),
          parts.button({ label: ui.surname(recruit.candidates[o.chosen].name) + 'を取る', key: 'go', primary: true, onclick: take }),
        ],
      });
    },
    // 全員の表
    sheet: function (local) {
      if (!local.table) return null;
      var view = ui.view();
      var o = stateOf(view, local);
      return {
        title: '全員の表',
        body: [
          el('p', { class: 'legend' }, view.recruit.grid.isLastYear ? ['最後の年。来年はない'] : ['候補を押すと選べる', el('span', { 'data-nowrap': true }, [el('i', { 'aria-hidden': 'true' }), '＝4年。来年はいない'])]),
          table(view, o, function (index) { // 取った子を押すと、取り消して、選んだ所に戻る
            var taken = o.picks.indexOf(index) >= 0;
            if (taken) reset(local, o.picks.filter(function (i) { return i !== index; }));
            var picks = local.picks || [];
            // 問いの区間も、その人が走る所に合わせる（走らないなら、「先の楽しみ」）
            Object.assign(local, { chosen: index, section: runsAt(boardOf(picks.concat(index)), view.recruit.candidates[index].id) || FUTURE });
            ui.redraw();
          }),
          squad(view),
        ],
        foot: [say(view, o)],
        onclose: function () { local.table = false; ui.redraw(); },
      };
    },
    sample: FIRST_SPRING,
    presets: [
      {
        // おすすめでない候補を押した所
        preset: 'other',
        sample: FIRST_SPRING,
        open: function () {
          return { chosen: ranked(ui.view(), stateOf(ui.view(), {}))[1].index };
        },
      },
      {
        // 「ほか」と「ほかの3人」を押した所。区間も人も、全部出ている
        preset: 'wide',
        sample: FIRST_SPRING,
        open: function () { return { wide: true, more: true }; },
      },
      {
        // 「全員の表で見る」を押した所
        preset: 'table',
        sample: FIRST_SPRING,
        open: function () { return { picks: advised(1), table: true }; },
      },
      {
        // おすすめの理由に、区間がない（先の伸びがいちばん）
        preset: 'future',
        sample: {
          what: '3人目のおすすめが、先の伸びがいちばんの候補', seed: 2, until: spring,
          want: function (v) { return !v.recruit.grid.isLastYear && v.recruit.grid.now.filter(function (n) { return n.leaves; }).length > 1; },
        },
        open: function () { return { picks: advised(2) }; },
      },
      { preset: 'second', sample: FIRST_SPRING, open: function () { return { picks: advised(1) }; } },
      { preset: 'third', sample: FIRST_SPRING, open: function () { return { picks: advised(2) }; } },
      {
        // 契約の最後の年。「抜け」がなく、おすすめも正月は控えの見込み
        preset: 'last',
        sample: { what: '契約の最後の年', seed: 8, until: function (v) { return spring(v) && v.year === v.years; } },
      },
      {
        // 「全員の表」の板を、いまの部員の一覧まで送った所
        preset: 'members',
        sample: {
          what: '称号のある部員が2人以上いて、一覧のはじめのほうに称号が3つ以上の部員がいる', seed: 95, until: spring,
          want: function (v) {
            return v.members.filter(function (m) { return m.titles.length; }).length >= 2 && v.members.indexOf(mostTitled(v.members)) < 3 && mostTitled(v.members).titles.length >= 3;
          },
        },
        open: function () { return { table: true }; },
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
        // おすすめの候補の顔を押した所。素質は見立てのまま、能力は出ない
        preset: 'profile',
        sample: FIRST_SPRING,
        open: function () { return { profile: ui.view().recruit.candidates[advised(1)[0]].id }; },
      },
    ],
  });
})();
