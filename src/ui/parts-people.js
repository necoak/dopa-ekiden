// 選手を選ぶ画面に共通の部品：戦力の表（1〜8区）と、選手の行（どの画面でも、全員が同じ項目・同じ場所・同じ高さ）。見た目は src/styles/parts-people.css。
// parts.js と同じく、要素を返すだけで状態を持たない。渡すのは ui.view() の中の形のまま（docs/api.md 7節・11.5節）。
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var el = ui.el;
  var parts = ui.parts;

  // 名前は「姓 名」。狭い所には姓だけを出す（候補と部員の姓は重ならない）
  ui.surname = function (name) {
    return name.split(' ')[0];
  };

  function text(cls, t, attrs) {
    return el('span', Object.assign({ class: cls || null, 'data-nowrap': true, text: t }, attrs));
  }

  // 戦力の表：1〜8区の列と、その下の段。補強したい区間（view の weak）の列は、色と枠で目立たせる（段の全部を囲む）。「弱い」とは書かない（D-053 の4）。
  // o：{ label: 表の名前（読み上げ）, sections: [{ no, name, weak }]（view の sections のまま）,
  //      rows: [{ key, label: 左の字, cells: { 区間の番号: 適性 { rank, value } か、文字か、要素 }（ない所は空き）, whole: 8列をまたいで出す1文（cells の代わり） }] }
  // 列の幅は CSS の --strength-label と、残りの8等分。下に並べる札の8マスも、同じ grid（.eight）を使えば縦にそろう
  parts.strength = function (o) {
    function at(row, column) { return 'grid-area: ' + row + ' / ' + column; }
    var framed = o.rows.filter(function (r) { return !r.whole; }).length + 1; // 枠は、1文の段までは延ばさない（whole は、いちばん下の段だけ）
    return el('div', { class: 'strength eight', role: 'group', 'aria-label': o.label }, [].concat(
      o.sections.map(function (s, i) {
        return s.weak ? el('span', { class: 'strength-weak', 'data-weak': s.no, 'aria-hidden': 'true', style: 'grid-area: 1 / ' + (i + 2) + ' / span ' + framed }) : null;
      }),
      o.sections.map(function (s, i) {
        return text('strength-no', s.name, { 'data-weak': s.weak, 'aria-label': s.weak ? s.name + '（補強がいちばん効く）' : null, style: at(1, i + 2) });
      }),
      o.rows.map(function (row, r) {
        return [text('strength-label', row.label, { style: at(r + 2, 1) })].concat(row.whole
          ? el('span', { class: 'strength-whole', 'data-row': row.key, 'data-nowrap': true, style: at(r + 2, 2) + ' / auto / span 8', text: row.whole })
          : o.sections.map(function (s, i) {
            var cell = row.cells[s.no];
            return cell ? el('span', { class: 'strength-cell', 'data-row': row.key, 'data-section': s.no, style: at(r + 2, i + 2), 'data-long': cell.value > 99 }, [cell.rank ? parts.rank(cell.rank, cell.value) : cell]) : null;
          }));
      }).reduce(function (a, b) { return a.concat(b); }, [])
    ));
  };

  // 選手の行の、1つの項目。同じ一覧の全員が、同じ項目を、同じ場所に持つ（自己テスト「選手の一覧は、全員が同じ形」が見る）
  function field(name, cls, children, attrs) {
    return el('span', Object.assign({ class: cls, 'data-field': name, 'data-nowrap': true }, attrs), children);
  }
  ui.field = field;

  // 選手の一覧（docs/backlog.md「共通の選手の行」）。1人は3段：
  //   左の札 ｜ 名前・学年・素質（開く前は見立て）・総合 ／ 向く区間・称号（先頭の1つと「+残りの数」）・右の2段目 ／ 5つの能力
  // o：{ name: 一覧の名前（data-roster。組が分かれていても、同じ一覧なら同じ名前）,
  //      cols: 能力の名前の段を付けるか（組の上に1回だけ。省いたら付ける）,
  //      rows: [{ member: view の部員のまま,
  //               tag: { text: 2文字か「4区」, tone: 'section'（走る）| 'rest'（控え・補欠）| 'good'（覚醒など）| 'bad'（故障） },
  //               side: 右の2段目（文字か要素の配列。省いたら「—」）,
  //               gains: { 能力の key: 伸びた数 }（練習のあとだけ。0 や、ない能力は、何も書かない）,
  //               marks: [能力の key]（色の板を敷く能力。区間エントリーの、区間に効く能力）,
  //               mood: 'hit' | 'even' | 'miss'（いま開いた素質の、当たり外れ。練習のあとだけ）,
  //               above: 行のすぐ上に、行の外で出す小さな要素（区間エントリーの「雪なら転倒 34%」）,
  //               onclick, key, pressed: 押せる行にするとき（pressed は、選んでいるか。太い枠になる） }] }
  // 画面ごとに替えてよいのは tag と side だけ（gains・marks・mood は、同じ場所に色を足すもの）
  parts.roster = function (o) {
    var first = o.rows[0].member;
    return el('div', { class: 'roster', 'data-roster': o.name }, [
      o.cols === false ? null : el('div', { class: 'roster-cols', 'aria-hidden': 'true' }, first.abilities.map(function (a) { return text(null, a.label); })),
    ].concat(o.rows.reduce(function (list, row) { return list.concat(row.above || null, person(row)); }, [])));
  };

  function person(row) {
    var m = row.member;
    var more = m.titles.length - 1;
    var side = row.side || '—';
    return el(row.onclick ? 'button' : 'div', {
      type: row.onclick ? 'button' : null, class: 'person', 'data-person': m.id, 'data-key': row.key || null,
      'aria-pressed': row.pressed === undefined ? null : String(row.pressed), onclick: row.onclick || null,
    }, [
      field('tag', 'person-tag', [row.tag.text], { 'data-tone': row.tag.tone }),
      el('span', { class: 'person-top' }, [
        field('name', 'person-name', [el('span', { 'data-name': true, text: m.name })]),
        field('grade', 'person-grade', [m.grade + '年'], { 'data-last': m.grade === Dopa.config.member.grades }), // data-last：最後の学年。目立たせるかは、画面の CSS が決める
        field('talent', 'person-talent', [parts.talent(m)], { 'data-mood': row.mood }),
        field('total', 'person-total', [el('small', { text: '総合' }), parts.rank(m.rank, m.total)]),
      ]),
      el('span', { class: 'person-low' }, [
        field('suits', 'person-suits', [parts.suits(m.sections)]),
        field('honor', 'person-honor', m.titles.length ? [parts.title(m.titles[0]), more > 0 ? el('small', { text: '+' + more }) : null] : ['—']),
        field('side', 'person-side', [].concat(side)),
      ]),
      el('span', { class: 'person-abilities' }, m.abilities.map(function (a) {
        var gain = (row.gains || {})[a.key];
        return field(a.key, 'person-ability', [parts.rank(a.rank, a.value), gain ? el('span', { class: 'person-gain', text: '+' + gain }) : null], {
          'data-long': a.value > 99 && gain > 9,
          'data-mark': !!row.marks && row.marks.indexOf(a.key) >= 0,
          'aria-label': a.label + ' ' + a.rank + ' ' + a.value + (gain ? ' +' + gain : ''),
        });
      })),
    ]);
  }
})();
