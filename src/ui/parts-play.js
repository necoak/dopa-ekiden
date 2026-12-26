// プレイ中の共通の部品（上の帯、天候の印、ランクと値、秒の見せ方、リールの窓、5つの能力、向く区間、素質の印、称号の札、部員の一覧、卒業生の行）。見た目は src/styles/parts-play.css。
// parts.js と同じく、要素を返すだけで状態を持たない。渡すのは ui.view() の中の形のまま（docs/api.md 7節）。
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var el = ui.el;
  var parts = ui.parts;

  // 時期の見せ方（大会の日付は出さない。D-013）
  var SEASONS = { spring: '春', summer: '夏', autumn: '秋', winter: '12月', newyear: '正月' };

  // 上の帯：parts.screen の head に渡す。襷の色・大学名・時期／何年目か・シード権か解任の知らせ。高さはいつも同じ
  parts.hud = function (view) {
    var state = null;
    if (view.result) state = null; // 大会の結果が出たあとは、今年の知らせを出さない（「シード権を逃した」とぶつかるため）
    else if (view.exempt) state = el('span', { class: 'hud-state', 'data-nowrap': true, text: 'シード権あり' });
    else if (view.failStreak === 1 && view.year !== view.years) {
      state = el('span', { class: 'hud-state danger', 'data-nowrap': true, text: '次に予選会で落ちたら解任' });
    }
    return el('div', { class: 'hud' }, [
      el('div', { class: 'hud-row' }, [
        parts.sash(view.school.color),
        el('span', { class: 'hud-school', 'data-name': true, text: view.school.name }),
        el('span', { class: 'hud-season', 'data-nowrap': true, text: SEASONS[view.season] }),
      ]),
      el('div', { class: 'hud-row' }, [
        el('span', { class: 'hud-year', 'data-nowrap': true, text: view.year + '年目（全' + view.years + '年）' }),
        state,
      ]),
    ]);
  };

  // ランクと値：「C 58」。能力（value）にも総合（total）にも使う
  parts.rank = function (rank, value) {
    return el('span', { class: 'rank', 'data-nowrap': true }, [el('strong', { text: rank }), ' ' + value]);
  };

  // 秒の見せ方：「12秒」「1分20秒」「2分」（長さだけ。向きは言葉か ui.diff で）
  ui.span = function (sec) {
    var s = Math.abs(sec);
    var minutes = Math.floor(s / 60);
    return (minutes ? minutes + '分' : '') + (s % 60 || !minutes ? (s % 60) + '秒' : '');
  };
  // 差：速いほうが「−12秒」、遅いほうが「+1分20秒」、同じなら「±0秒」
  ui.diff = function (sec) {
    return (sec < 0 ? '−' : sec > 0 ? '+' : '±') + ui.span(sec);
  };

  // 区間のタイムと合計：「1時間3分12秒」。1時間を切ると「58分38秒」
  ui.time = function (sec) {
    var hours = Math.floor(sec / 3600);
    return (hours ? hours + '時間' : '') + Math.floor((sec % 3600) / 60) + '分' + (sec % 60) + '秒';
  };

  // 天候の印：「❄雪」のような、絵と名前の小さな札。w は view の Weather（key と label）。絵と色は CSS（[data-weather]）が持つ
  parts.weather = function (w) {
    return el('span', { class: 'sky-chip', 'data-weather': w.key, 'data-nowrap': true, text: w.label });
  };

  // アクシデントの起きる天候（{ key, label }）と、アクシデントの呼び名（いちばん軽いもの）。文字は config のもの
  parts.hazard = function () {
    var cfg = Dopa.config.race;
    return {
      weather: cfg.weathers.filter(function (w) { return w.key === cfg.accident.weather; })[0],
      label: cfg.accident.kinds[0].label,
    };
  };

  // リールの窓：{ tier: 役の key, label: 役の名前, gain: 役の下に出す文字, split }。回す前（null）は「？」
  // split：細い窓。4文字の役（伸びなし）を2文字ずつの2行に分ける
  parts.reelWindow = function (o) {
    var label = o ? o.label : '？';
    var lines = o && o.split && label.length === 4 ? [label.slice(0, 2), label.slice(2)] : null;
    return el('div', { class: 'window', 'data-tier': o ? o.tier : 'idle' }, [
      lines
        ? el('span', { class: 'tier split' }, lines.map(function (t) { return el('span', { 'data-nowrap': true, text: t }); }))
        : el('span', { class: 'tier', 'data-nowrap': true, 'data-length': label.length, text: label }),
      o ? el('span', { class: 'gain', 'data-nowrap': true, text: o.gain }) : null,
    ]);
  };

  // 回っているリールの窓（演出の途中だけ）。役の文字は、どこにも入れない。
  // 区切りごとに描き直しても流れが途切れないように、動かしているときは、段の始まりからの時間だけ先に進めておく
  parts.spinWindow = function (cue) {
    return el('div', { class: 'window', 'data-tier': 'spin', 'aria-hidden': 'true' }, [
      el('span', { class: 'spin', style: cue.live ? '--elapsed: ' + -cue.elapsed() + 'ms' : null }),
    ]);
  };

  // 5つの能力を横に並べる。list は view の abilities
  parts.abilities = function (list) {
    return el('div', { class: 'abilities' }, list.map(function (a) {
      return el('div', { class: 'ability' }, [el('span', { 'data-nowrap': true, text: a.label }), parts.rank(a.rank, a.value)]);
    }));
  };

  // 一覧の行に添える、向く区間：「2・3・6区」。sections は view の sections（部員・卒業生）
  parts.suits = function (sections) {
    return sections.map(function (s, i) { return i < sections.length - 1 ? s.no : s.name; }).join('・');
  };

  // 3択の札（docs/backlog.md「3択の札」）。どの選びも、この形。おすすめの1枚をはじめから選んでおくのは、呼ぶ側（value）。
  // o：{ group: まとまりの key, label: 何を選ぶか（読み上げ）, value: 選んでいる札の key, look: 'across'（横に並べる）か 'down'（縦に積む）,
  //      options: [{ key, label: 見出し, best: おすすめか, figures: [{ label, value, good: くらべて、いちばん良いか }]（大きな数。3つまで）, notes: [文字か要素]（小さい行） }],
  //      reason: おすすめの理由（短い1行。なければ null）, onchange(key), resting: 演出のあいだの、選べない見た目 }
  // 選んでいる札は、太い枠・塗った見出し・チェックの印で分かる（色だけに頼らない）。押す所は data-key="<group>-<key>" のラジオボタン
  parts.picks = function (o) {
    function text(cls, t) { return el('span', { class: cls, 'data-nowrap': true, text: t }); }
    return el('div', { class: 'picks ' + (o.look || 'across'), 'data-resting': !!o.resting }, [
      el('div', { class: 'pick-list', role: 'radiogroup', 'aria-label': o.label }, o.options.map(function (opt) {
        return el('label', { class: 'pick', 'data-best': !!opt.best }, [
          el('input', {
            type: 'radio', name: o.group, value: opt.key, checked: opt.key === o.value, 'data-key': o.group + '-' + opt.key,
            'aria-disabled': o.resting ? 'true' : null, onchange: function () { o.onchange(opt.key); },
          }),
          el('span', { class: 'pick-face' }, [
            el('span', { class: 'pick-head' }, [opt.best ? text('pick-best', 'おすすめ') : null, el('span', { class: 'pick-name' }, [text(null, opt.label)])]),
          ].concat((opt.figures || []).map(function (f) {
            return el('span', { class: 'pick-figure', 'data-good': !!f.good }, [text('', f.label), el('strong', { 'data-nowrap': true, 'data-long': f.value.length > 3, text: f.value })]);
          }), (opt.notes || []).map(function (n) { return el('span', { class: 'pick-note' }, [n]); }))),
        ]);
      })),
      o.reason ? el('p', { class: 'pick-reason' }, [text('pick-best', 'おすすめ'), text('', o.reason)]) : null,
    ]);
  };

  // 素質の印。まだ開いていない部員は、代わりに見立てを、賭けの大きさの見た目で出す。m は view の部員
  parts.talent = function (m) {
    return el('span', { class: 'talent', 'data-stake': m.pace ? null : m.read.stake.key, 'data-nowrap': true, text: (m.pace || m.read).label });
  };

  // 称号の札（金のリボン）。t は view の Title（名前も順も view のまま）
  parts.title = function (t) {
    return el('span', { class: 'honor', 'data-nowrap': true, text: t.label });
  };
  // 称号を順に並べる（多いときは折り返す）。1つもなければ null（空きも出ない）
  parts.titles = function (list) {
    return list.length ? el('p', { class: 'honors' }, list.map(parts.title)) : null;
  };

  // 部員の一覧：学年・名前と向く区間（と、いちばん先の称号）・素質・総合。押すと、残りの称号と5つの能力が開き、もう一度押すと閉じる（開くのは何人でも）
  // { members, open: { 部員の id: true }, ontoggle(id) }
  parts.members = function (o) {
    return el('div', { class: 'members' }, [
      el('div', { class: 'member-cols', 'aria-hidden': 'true' }, ['学年', '名前と向く区間', '素質', '総合'].map(function (t) { return el('span', { text: t }); })),
    ].concat(o.members.map(function (m) {
      var open = !!o.open[m.id];
      return el('div', { class: 'member' }, [
        el('button', { type: 'button', class: 'member-row', 'data-key': 'member-' + m.id, 'aria-expanded': String(open), onclick: function () { o.ontoggle(m.id); } }, [
          el('span', { 'data-nowrap': true, text: m.grade + '年' }),
          el('span', { class: m.titles.length ? 'member-who titled' : 'member-who' }, [
            el('span', { class: 'member-name', 'data-name': true, text: m.name }),
            el('span', { class: 'member-suits', 'data-nowrap': true, text: parts.suits(m.sections) }),
            m.titles.length ? parts.title(m.titles[0]) : null,
          ]),
          parts.talent(m),
          parts.rank(m.rank, m.total),
        ]),
        open ? parts.titles(m.titles.slice(1)) : null,
        open ? parts.abilities(m.abilities) : null,
      ]);
    })));
  };

  // 名鑑の卒業生の1行（ul.grads の中に並べる）。m は Alumnus（docs/api.md 7節）。
  // from：どの大学の卒業生かの行（要素）。契約の終わりの画面は1校だけなので、渡さない
  parts.alumnus = function (m, from) {
    return el('li', {}, [
      el('p', { class: 'grad-line alumnus-line' }, [
        el('span', { class: 'grad-name', 'data-name': true, text: m.name }),
        el('span', { class: 'alumnus-suits', 'data-nowrap': true, text: parts.suits(m.sections) + '向き' }),
        el('span', { 'data-nowrap': true }, ['総合 ', parts.rank(m.rank, m.total)]),
      ]),
      parts.titles(m.titles),
      from || null,
      el('p', { class: 'alumnus-prizes' }, [el('span', { class: 'medal', 'data-nowrap': true, text: '区間賞' })].concat(m.prizes.map(function (p) {
        return el('span', { class: 'alumnus-prize', 'data-nowrap': true }, [p.year + '年目の' + p.section + '区', p.isRecord ? el('span', { class: 'medal record', text: '区間新' }) : null]);
      }))),
    ]);
  };

  // 卒業生が1人もいないとき：入る条件を添える
  parts.noAlumni = function () {
    return el('p', { class: 'no-alumni' }, [
      el('span', { 'data-nowrap': true, text: 'なし' }),
      el('span', { class: 'sub', 'data-nowrap': true, text: '区間賞を取った部員が、卒業すると入る' }),
    ]);
  };
})();
