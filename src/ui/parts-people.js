// 選手を選ぶ画面に共通の部品：人 × 1〜8区の表と、選手の行（どの画面でも、全員が同じ項目・同じ場所・同じ高さ）。見た目は src/styles/parts-people.css。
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

  // 選手の行の、1つの項目。同じ一覧の全員が、同じ項目を、同じ場所に持つ（自己テスト「選手の一覧は、全員が同じ形」が見る）
  function field(name, cls, children, attrs) {
    return el('span', Object.assign({ class: cls, 'data-field': name, 'data-nowrap': true }, attrs), children);
  }
  ui.field = field;

  // 天候に強い印：「雨」「雪」「暑」「寒」の1文字（like は view のまま。なければ、場所だけ空ける）。称号の札と違って、丸い。
  // lit：その天候がありそう（view.entry.lit）なら、光る（塗りつぶして、輪が付く）。文字の説明は aria-label
  parts.like = function (like, lit) {
    return el('span', { class: 'like', 'data-like': like && like.key, 'data-lit': !!like && !!lit, 'aria-label': like && like.label + (lit ? '（予報に合う）' : ''), text: like ? like.mark : '' });
  };

  // 人 × 1〜8区の表（勧誘と練習）。上に「区の見出し ＋ 段（いま・来年など）」、下に人の行。列は、段でも人でもそろう。
  // 見出しと段は、送っても上に残る（表の中だけ）。
  // o：{ label: 表の名前（読み上げ）, columns: [{ no, name }]（view の sections のまま）,
  //      gaps: [区間の番号]（人がいない「抜け」の列。tall の行まで、列ごと色が付いて、上から下へ目で追える）,
  //      bands: [{ key, label: 左の字, whole: 8列をまたぐ1文（cells の代わり）, cells: { 区間の番号: Cell }（ない所は空き） }],
  //      groups: [{ name: 一覧の名前（data-roster）, rows: [Row] }] }
  // Cell ＝ { rank, value } か { text }（「抜け」など）に、look を足したもの。look：
  //   'run'（走る。濃い青）| 'suit'（向く。うすい青）| 'leave'（4年が走る。オレンジ）| 'gap'（抜け。赤い枠）| 'down'（下がる。オレンジの字）| 'up'（上がる。緑）| 'aim'（育てる区間。青）| 'own'（自分で替えた、育てる区間。紫）| なし
  //   練習だけが使うもの：low（数の下に、もう1つの数 { rank, value }）、frame（枠。正月に走る区間）、fresh（いま替わった数。1回だけ光る）
  // Row ＝ { id: data-person, head: [左の中身（要素）。同じ組は、同じ項目を ui.field で], cells: [Cell × 8], tone: 'leave' | 'taken' | null,
  //          flag: 行の右上に重ねる札 { text, tone: 'best' | 'taken' }（なければ null）,
  //          onclick, key, pressed, label（押す行だけ。高さは 44px になる。label は、読み上げで何が起きるか） }
  parts.matrix = function (o) {
    var gaps = o.gaps || [];
    function cell(x, no, attrs) {
      var long = !!x && x.value > 99;
      return el('span', Object.assign({ class: 'matrix-cell', 'data-look': x && x.look, 'data-gap': gaps.indexOf(no) >= 0, 'data-long': long, 'data-frame': !!x && !!x.frame, 'data-fresh': !!x && !!x.fresh }, attrs), [
        x ? (x.rank ? parts.rank(x.rank, x.value) : text(null, x.text)) : null,
        x && x.low ? el('span', { class: 'matrix-low', 'data-long': x.low.value > 99 }, [parts.rank(x.low.rank, x.low.value)]) : null,
      ]);
    }
    function band(b) {
      return el('div', { class: 'matrix-band eight', 'data-band': b.key }, [text('matrix-label', b.label)].concat(b.whole
        ? text('matrix-whole', b.whole)
        : o.columns.map(function (c) { return cell(b.cells[c.no], c.no, { 'data-section': c.no }); })));
    }
    function row(r) {
      return el(r.onclick ? 'button' : 'div', {
        type: r.onclick ? 'button' : null, class: 'matrix-row eight', 'data-person': r.id, 'data-key': r.key || null, 'data-tone': r.tone || null,
        'aria-pressed': r.pressed === undefined ? null : String(r.pressed), 'aria-description': r.label || null, onclick: r.onclick || null,
      }, [el('span', { class: 'matrix-head' }, r.head)].concat(
        r.cells.map(function (x, i) { return cell(x, o.columns[i].no, { 'data-field': 'section-' + o.columns[i].no }); }),
        r.flag ? el('span', { class: 'matrix-flag', 'data-tone': r.flag.tone, 'data-nowrap': true, text: r.flag.text }) : null
      ));
    }
    return el('section', { class: 'matrix', 'aria-label': o.label }, [
      el('div', { class: 'matrix-top' }, [
        el('div', { class: 'matrix-cols eight' }, [text('matrix-label', '')].concat(o.columns.map(function (c) { return text('matrix-no', c.name, { 'data-gap': gaps.indexOf(c.no) >= 0 }); }))),
      ].concat(o.bands.map(band))),
    ].concat(o.groups.map(function (g) { return el('div', { class: 'matrix-group', 'data-roster': g.name }, g.rows.map(row)); })));
  };

  // 去年の正月（last は view のまま）：「去年3区2位」（順位がなければ「去年3区」）・「去年 控え」。まだない（1年生・走らなかった年）なら「—」
  parts.lastYear = function (last) {
    return !last ? '—' : last.ran ? '去年' + last.section.name + (last.rank ? last.rank + '位' : '') : '去年 控え';
  };

  // 選手の一覧（docs/backlog.md「共通の選手の行」）。1人は3段：
  //   左の札（顔と、走る区間） ｜ 名前・学年・素質（開く前は見立て）・天候に強い印・総合 ／ 去年・称号（先頭の1つと「+残りの数」）・右の2段目 ／ 5つの能力
  // 左の札の列（幅44px × 行の高さ）は、いつも押せて、詳細の板（screen-profile.js）が開く。
  // o：{ name: 一覧の名前（data-roster。組が分かれていても、同じ一覧なら同じ名前）,
  //      sash: 襷の色の key（顔が襷をかける。省いたら、なし）,
  //      cols: 能力の名前の段を付けるか（組の上に1回だけ。省いたら付ける）,
  //      rows: [{ member: view の部員のまま,
  //               tag: { text: 2文字か「4区」, tone: 'section'（走る）| 'rest'（控え・補欠）| 'good'（覚醒など）| 'bad'（故障） },
  //               side: 右の2段目（文字か要素の配列。省いたら「—」）,
  //               lit: 天候に強い印を光らせるか（view.entry.lit）,
  //               gains: { 能力の key: 伸びた数 }（練習のあとだけ。0 や、ない能力は、何も書かない）,
  //               marks: [能力の key]（色の板を敷く能力。区間エントリーの、区間に効く能力）,
  //               mood: 'hit' | 'even' | 'miss'（いま開いた素質の、当たり外れ。練習のあとだけ）,
  //               above: 行のすぐ上に、行の外で出す小さな要素（区間エントリーの「雪なら転倒 34%」）,
  //               onclick, key, pressed: 左の札のほかの所を、押せるようにするとき（pressed は、選んでいるか。太い枠になる） }] }
  // 画面ごとに替えてよいのは tag と side だけ（gains・marks・mood・lit は、同じ場所に色を足すもの）
  var FACE = 26;
  parts.roster = function (o) {
    var first = o.rows[0].member;
    return el('div', { class: 'roster', 'data-roster': o.name }, [
      o.cols === false ? null : el('div', { class: 'roster-cols', 'aria-hidden': 'true' }, first.abilities.map(function (a) { return text(null, a.label); })),
    ].concat(o.rows.reduce(function (list, row) { return list.concat(row.above || null, person(row, o.sash)); }, [])));
  };

  function person(row, sash) {
    var m = row.member;
    var more = m.titles.length - 1;
    var side = row.side || '—';
    return el('div', { class: 'person', 'data-person': m.id, 'data-picked': !!row.pressed }, [
      // 押す所は、行に重ねた2つのボタン（左の札と、残り）。中身はその下にあり、読み上げは中身のまま
      row.onclick ? el('button', { type: 'button', class: 'person-press', 'data-key': row.key, 'aria-pressed': String(!!row.pressed), 'aria-label': m.name + 'を選ぶ', onclick: row.onclick }) : null,
      el('button', { type: 'button', class: 'person-open', 'data-key': 'profile-' + m.id, 'aria-label': m.name + 'の詳細', onclick: function () { ui.profile.open(m.id); } }),
      field('tag', 'person-tag', [m.face ? ui.face(m.face, FACE, sash) : null, el('span', { class: 'person-place', 'data-nowrap': true, text: row.tag.text })], { 'data-tone': row.tag.tone, 'data-nowrap': null }),
      el('span', { class: 'person-top' }, [
        field('name', 'person-name', [el('span', { 'data-name': true, text: m.name })]),
        field('grade', 'person-grade', [m.grade + '年'], { 'data-last': m.grade === Dopa.config.member.grades }), // data-last：最後の学年。目立たせるかは、画面の CSS が決める
        field('talent', 'person-talent', [parts.talent(m)], { 'data-mood': row.mood }),
        field('like', 'person-like', [parts.like(m.like, row.lit)]),
        field('total', 'person-total', [el('small', { text: '総合' }), parts.rank(m.rank, m.total)]),
      ]),
      el('span', { class: 'person-low' }, [
        field('last', 'person-last', [parts.lastYear(m.last)]),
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
