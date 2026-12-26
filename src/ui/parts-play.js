// プレイ中の共通の部品（上の帯、天候の印、ランクと値、秒の見せ方、リールの窓、向く区間、素質の印、称号の札、3択の札、卒業生の行）。見た目は src/styles/parts-play.css。
// parts.js と同じく、要素を返すだけで状態を持たない。渡すのは ui.view() の中の形のまま（docs/api.md 7節）。
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var el = ui.el;
  var parts = ui.parts;

  // 時期の見せ方（大会の日付は出さない。D-013）
  var SEASONS = { spring: '春', summer: '夏', autumn: '秋', winter: '12月', newyear: '正月' };

  // 今年の見通し（帯の右下）→ { text, tone } か null。来年の契約がどうなるかは view.stake のまま（docs/api.md 11.7節）。
  // 大会の結果が出たあとは出さない（「シード権を逃した」とぶつかる）。予選会の見通しは、予選会の結果が出るまで。最後の年は、落ちても勇退なので出さない
  function outlook(view) {
    var last = view.year === view.years;
    if (view.result) return null;
    if (view.exempt) return { text: 'シード権あり' + (view.phase === 'recruit' && !last ? '・来年も続投' : ''), tone: null };
    if (last || !view.stake || !(view.recruit || view.train || (view.qualifier && !view.qualifier.done))) return null;
    return {
      free: { text: '予選会に落ちても続投', tone: null },
      spare: { text: '落ちたら評判を' + Dopa.config.contract.spare.cost + '使って続投', tone: 'spare' },
      must: { text: '予選会に落ちたら解任', tone: 'danger' },
    }[view.stake.key];
  }

  // 上の帯：parts.screen の head に渡す。襷の色・大学名・時期／何年目か・今年の見通し。高さはいつも同じ
  parts.hud = function (view) {
    var state = outlook(view);
    return el('div', { class: 'hud' }, [
      el('div', { class: 'hud-row' }, [
        parts.sash(view.school.color),
        el('span', { class: 'hud-school', 'data-name': true, text: view.school.name }),
        el('span', { class: 'hud-season', 'data-nowrap': true, text: SEASONS[view.season] }),
      ]),
      el('div', { class: 'hud-row' }, [
        el('span', { class: 'hud-year', 'data-nowrap': true, text: view.year + '年目（最長' + view.years + '年）' }),
        state && el('span', { class: 'hud-state' + (state.tone ? ' ' + state.tone : ''), 'data-nowrap': true, text: state.text }),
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

  // 一覧の行に添える、向く区間：「2・3・6区」。sections は view の sections（部員・卒業生）
  parts.suits = function (sections) {
    return sections.map(function (s, i) { return i < sections.length - 1 ? s.no : s.name; }).join('・');
  };

  // 3択の札（docs/backlog.md「3択の札」）。どの選びも、この形。おすすめの1枚をはじめから選んでおくのは、呼ぶ側（value）。
  // o：{ group: まとまりの key, label: 何を選ぶか（読み上げ）, value: 選んでいる札の key, look: 'across'（横に並べる）か 'down'（縦に積む）,
  //      options: [{ key, label: 見出し（文字。2行なら文字の配列）, best: おすすめか, figures: [{ label, value, good: くらべて、いちばん良いか }]（大きな数。3つまで）, notes: [文字か要素]（小さい行） }],
  //      reason: おすすめの理由（短い1行。なければ null）, onchange(key), resting: 演出のあいだの、選べない見た目,
  //      again: 選んでいる札をもう一度押しても onchange を呼ぶか（練習：おすすめのまま、その見込みを表に出す） }
  // 引いた札（本番の声の札）だけが使うもの：options の rare（レア度の key。形と色は CSS の [data-rare]、名前は parts.RARES）、
  // back（まだめくれていない札。中身は受け取っても、文字にも属性にも出さない）、since（めくれ始めてからのミリ秒。めくれる演出のあいだだけ。ほかは null）、
  // o.hint（理由の代わりに出す1行 { head, text }。おすすめでない札を選んでいるとき）、o.blank（理由の行を、空けておくだけ）、o.fresh（裏の札が、いま配られたところ）
  // 選んでいる札は、太い枠・塗った見出し・チェックの印で分かる（色だけに頼らない）。押す所は data-key="<group>-<key>" のラジオボタン
  parts.RARES = { rare: 'レア', super: '激レア', dopa: 'ドパ級' }; // ふつうの札には、何も書かない
  // 札の裏：どれも同じ絵（襷とメガホン）
  function back() {
    return el('div', { class: 'pick turned', 'aria-hidden': 'true' }, [el('span', { class: 'pick-back' }, [ui.svg(['svg', { viewBox: '0 0 40 32' }, [
      ['path', { d: 'M4 11h7L29 2v26L11 19H4z' }], ['path', { d: 'M11 20l3 10h6l-3-8z' }], ['path', { class: 'pick-back-voice', d: 'M33 9l5-4M34 15h6M33 21l5 4' }],
    ]])])]);
  }
  parts.picks = function (o) {
    function text(cls, t) { return el('span', { class: cls, 'data-nowrap': true, text: t }); }
    // いちばん上の帯：左にレア度、右におすすめ
    function top(opt) {
      var rare = parts.RARES[opt.rare];
      return rare ? el('span', { class: 'pick-top' }, [text('pick-rare', rare), opt.best ? text('pick-best', 'おすすめ') : null]) : opt.best ? text('pick-best', 'おすすめ') : null;
    }
    var line = o.hint ? [text('pick-hint', o.hint.head), text('', o.hint.text)] : o.reason ? [text('pick-best', 'おすすめ'), text('', o.reason)] : null;
    return el('div', { class: 'picks ' + (o.look || 'across'), 'data-resting': !!o.resting, 'data-fresh': !!o.fresh }, [
      el('div', { class: 'pick-list', role: 'radiogroup', 'aria-label': o.label }, o.options.map(function (opt) {
        if (opt.back) return back();
        var opening = opt.since === undefined || opt.since === null ? null : opt.since;
        return el('label', { class: 'pick', 'data-best': !!opt.best, 'data-rare': opt.rare || null, 'data-open': opening !== null, style: opening === null ? null : '--since: ' + -opening + 'ms' }, [
          el('input', {
            type: 'radio', name: o.group, value: opt.key, checked: opt.key === o.value, 'data-key': o.group + '-' + opt.key,
            'aria-disabled': o.resting ? 'true' : null, onchange: o.again ? null : function () { o.onchange(opt.key); },
            onclick: o.again ? function (event) { if (event.target.isConnected !== false) o.onchange(opt.key); } : null, // 演出を飛ばして、もう画面にない札は、数えない
          }),
          el('span', { class: 'pick-face' }, [
            el('span', { class: 'pick-head', 'data-lines': Array.isArray(opt.label) ? opt.label.length : null }, [top(opt), el('span', { class: 'pick-name' }, [].concat(opt.label).map(function (t) { return text(null, t); }))]),
          ].concat((opt.figures || []).map(function (f) {
            return el('span', { class: 'pick-figure', 'data-good': !!f.good }, [text('', f.label), el('strong', { 'data-nowrap': true, 'data-long': f.value.length > 3, text: f.value })]);
          }), (opt.notes || []).map(function (n) { return el('span', { class: 'pick-note' }, [n]); }))),
        ]);
      })),
      o.blank ? el('p', { class: 'pick-reason', 'aria-hidden': 'true' }) : line && el('p', { class: 'pick-reason' }, line),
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
