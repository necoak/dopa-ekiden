// 練習の画面（局面 train。D-058・D-076）。1つずつ選ぶ。何も触らずに主ボタンを押していけば、全員がおすすめの個人メニューと、おすすめの行き先で回る。
// 春：だれを、何区で育てる？ → 回す → 結果。夏：予算をどう使う？ → だれを、何区で育てる？ → 回す → 結果。秋：春と同じ。
//   menu（個人メニュー）：部員12人の小さいカード（いまめざす区間だけ）。押すと、下から板が出て、8つの区間から選ぶ（押すと、すぐ入る）。緑の帯に、この練習で何秒速くなるか。
//   budget（夏だけ）：行き先の3枚。値段と秒。緑の帯に、選んだ行き先で変わること。
//   result：リールと、全員 × 5つの能力。伸びた数は「+3」、大きく伸びた所は緑の板。選ぶものは出さない。主ボタンで、次の選びへ。
//   「全員の表で見る」：人 × 1〜8区の表（parts.matrix）と、部員の一覧（共通の選手の行）を、下から出す板で。青い板＝育てる区間（下の数は正月の見込み）、枠＝正月に走る区間、紫の板＝自分で替えた。
// 数・順・おすすめ・理由の種は、どれも view.train と Dopa.engine.trainBoard のまま（docs/api.md 11.6節）。メニューか行き先を替えるたびに問い合わせる。画面は、文と並べ方だけを持つ。
// local：{ step: 'budget' か 'menu'（押して進んだとき。まだなら、回したあとは結果、回す前ははじめの選び）, own: { 部員の id: 区間の番号 }（自分で替えた人の全員。まだ触っていなければ、view のもの）,
//          place: 押した行き先のカード（まだなら、おすすめに付いて替わる）, open: 板を開いている部員の id, table: 全員の表か一覧の板を開いているか }
// 演出（motion.js）の段：reel（5本が左から順に、同じ間で止まる）→ huge か dopa（大当たり）→ open（新入生の素質が1人ずつ開く。その年の1回目だけ）→ awake（覚醒）。
// 演出のあいだ、表は、伸びる前の数（cue.before）。伸びた数・秒・出来事は、最後の見た目で、同じ場所に出る。
// 大当たり・素質・覚醒の見せ場（.show）は、リールの下に重ねる。下のものは消さずに見えなくするだけなので、どこも動かない。
// まだ開いていない人の素質は、文字にも属性にも入れない。当たり外れの見せ方は mood（hit・even・miss）だけで分ける
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var el = ui.el;
  var parts = ui.parts;

  // 覚醒の見せ場に並べる人数（CSS の .stage の高さと合わせる）
  var AWAKE_LINES = 4;
  // reel の段は7つの区切り：2つは5本とも回っていて、そのあと1本ずつ止まる
  var REEL_STEPS = 7;
  // open の段は、1人に1区切り
  var OPEN_STEPS = 3;
  // 素質が開いたときの掛け声
  var SHOUTS = { hit: '大当たり！', even: 'まずまず', miss: 'がっくり…' };

  function text(cls, t) {
    return el('span', { class: cls || null, 'data-nowrap': true, text: t });
  }
  function find(list, key, value) {
    return list.filter(function (x) { return x[key] === value; })[0];
  }
  function abilityLabel(train, key) {
    return find(train.reels, 'key', key).label;
  }
  function during(cue, beat) {
    return !!cue && cue.name === beat;
  }
  function gainText(result) {
    return '+' + result.gain.toFixed(1);
  }
  // 役の key が tier のリールの結果
  function hits(last, tier) {
    return last.reels.filter(function (r) { return r.tier === tier; });
  }

  // ---- いまの選び（個人メニューと行き先）と、その見込み ----

  // 自分で替えた人：{ id: 区間の番号 }
  function ownOf(train, local) {
    if (local.own) return local.own;
    return train.menus.reduce(function (own, m) {
      if (m.own !== null) own[m.memberId] = m.own;
      return own;
    }, {});
  }
  // 12人ぶんのメニュー：自分で替えた人はそれ、ほかはおすすめ
  function menusOf(train, own) {
    return train.menus.reduce(function (menus, m) {
      menus[m.memberId] = own[m.memberId] || m.suggested.no;
      return menus;
    }, {});
  }
  // → { own, menus, board: 見込み, base: 全員おすすめのときの見込み }。もう回がなければ null
  function planOf(train, local) {
    if (train.done) return null;
    var own = ownOf(train, local);
    var menus = menusOf(train, own);
    var board = local.own || local.place ? Dopa.engine.trainBoard(ui.app.state, { menus: menus, place: local.place }) : train.board;
    var base = Object.keys(own).length ? Dopa.engine.trainBoard(ui.app.state, { menus: menusOf(train, {}), place: board.place }) : board;
    return { own: own, menus: menus, board: board, base: base };
  }
  function secOf(board) {
    return find(board.places, 'key', board.place).sec;
  }

  // ---- リールの台 ----

  // もう止まった本数
  function stopped(cue) {
    return during(cue, 'reel') ? Math.max(0, cue.step - 1) : Infinity;
  }

  // 回す前（last がない）は「？」。data-hit：止まったばかりの1本と、大当たりの段の、当たった窓
  function reel(r, i, last, cue) {
    var result = last && last.reels[i];
    var spin = i >= stopped(cue);
    var hit = during(cue, 'reel') ? i === stopped(cue) - 1
      : (during(cue, 'huge') || during(cue, 'dopa')) && (result.tier === 'huge' || result.tier === 'dopa');
    return el('div', { class: 'reel', 'data-hit': hit && result.tier }, [
      text('reel-name', r.label),
      spin ? parts.spinWindow(cue) : parts.reelWindow(result && { tier: result.tier, label: result.tierLabel, gain: gainText(result), split: true }),
    ]);
  }

  // リールの下の1行：回しているあいだは何回目か。止まったら「見込み 81秒 → 実際 88秒速くなった」。
  // 秒は、区間の秒と足し引きしてくらべるので、分にしない
  function outcome(train, cue) {
    var last = train.last;
    if (cue) return [text('', last.index + '回目の練習中')];
    return [
      text('outcome-plan', '見込み ' + last.expected + '秒'),
      text('outcome-arrow', '→'),
      el('span', { class: 'outcome-sec', 'data-nowrap': true, 'data-good': last.sec > last.expected }, ['実際 ', el('strong', { text: last.sec + '秒' }), '速くなった']),
    ];
  }

  function machine(train, cue) {
    return el('section', { class: 'machine' }, [
      el('div', { class: 'reels' }, train.reels.map(function (r, i) { return reel(r, i, train.last, cue); })),
      el('div', { class: 'train-outcome', role: cue ? null : 'status' }, outcome(train, cue)),
    ]);
  }

  // ---- 夏：予算をどう使う？ ----

  // 画面に出す行き先のカード（おすすめから順）。春と秋、3回終わったあとは、ない
  function cards(board) {
    return board ? board.places.filter(function (p) { return p.order; }).sort(function (a, b) { return a.order - b.order; }) : [];
  }

  function reasonText(reason) {
    switch (reason.key) {
      case 'weak': return '補強したい' + reason.section.name + 'が速くなる';
      case 'home': return '部費が足りない。今年は自校で';
      case 'save': return '来年の夏、' + find(Dopa.config.train.places, 'key', reason.place).label + 'に行ける';
      case 'fast': return 'いちばん速くなる';
      default: return 'いまは、これがいちばん'; // 知らない種（エンジンが先に増えたとき）でも、落ちない
    }
  }
  function yen(place) {
    return place.income ? '＋' + place.income + '万円' : place.cost ? place.cost + '万円' : '0円';
  }
  // 緑の帯の右の1行：その行き先だけのこと。
  // 合宿は、自校より速くなる秒が大きい区間（いちばん大きい所の半分以上。3つまで）
  function special(view, board, place) {
    if (place.key === 'sales') return place.sponsors ? 'スポンサー＋' + place.sponsors + '社' : 'スポンサー上限';
    var home = board.places[0];
    if (place.key === home.key) return null;
    if (place.jackpot > view.train.places[0].jackpot) return '大当たり ' + place.jackpot + '%';
    var own = find(board.places, 'key', place.key);
    var more = own.sections.map(function (sec, i) { return { name: view.train.sections[i].no, sec: sec - home.sections[i] }; });
    var top = Math.max.apply(null, more.map(function (m) { return m.sec; }));
    return more.filter(function (m) { return m.sec > 0 && m.sec * 2 >= top; }).sort(function (a, b) { return b.sec - a.sec; }).slice(0, 3)
      .map(function (m) { return m.name; }).sort().join('・') + '区に効く';
  }

  function chanceText(board) {
    var value = find(board.places, 'key', board.place).chance;
    return value === null ? null : '予選会の突破 ' + value + '%';
  }
  // 緑の帯の「約 81秒 速くなる」
  function faster(board) {
    return [el('small', { text: '約 ' }), secOf(board) + '秒', el('small', { text: ' 速くなる' })];
  }

  function budget(view, board, onchange) {
    var list = cards(board);
    return [
      parts.ask('予算をどう使う？', '部費 ' + view.money.amount + '万円'),
      parts.look('おすすめ：' + reasonText(list[0].reason)),
      parts.choose({
        group: 'place', label: '予算の使い方', size: 'card', value: board.place, onchange: onchange,
        options: list.map(function (p) {
          var place = find(view.train.places, 'key', p.key);
          return { key: p.key, title: place.label, sub: yen(place), best: p.best, figure: { label: '速くなる', value: p.sec + '秒' } };
        }),
      }),
    ];
  }
  function budgetChange(view, board) {
    var place = find(view.train.places, 'key', board.place);
    return parts.change({
      lead: place.label + (place.key === view.train.places[0].key ? 'で練習すると' : place.income ? 'に行くと' : 'へ行くと') + '、' + view.train.sections.length + '人が',
      to: faster(board), note: [special(view, board, place), chanceText(board)].filter(Boolean),
    });
  }

  // 営業のあと（その回の結果だけ）
  function dealNote(last) {
    var s = last && last.sponsor;
    if (!s) return null;
    var place = find(Dopa.config.train.places, 'key', last.place);
    return el('p', { class: 'deal-note' }, [
      text('', place.label), text('', '部費 ＋' + place.income + '万円'),
      text('', 'スポンサー ' + (s.after > s.before ? s.before + ' → ' + s.after + '社' : s.after + '社（上限）')),
    ]);
  }

  // ---- 個人メニュー：12人の小さいカード ----

  // 見るだけの1行：おすすめのままか、替えた人数か
  function menuNote(plan) {
    var count = Object.keys(plan.own).length;
    return parts.look(count ? '自分で替えた人が ' + count + '人。ほかはおすすめのまま' : 'おすすめを入れてある。このままでOK');
  }
  function people(view, plan, onopen) {
    return parts.openers(view.train.grid.map(function (g) {
      var m = find(view.members, 'id', g.memberId);
      var own = plan.own[g.memberId];
      return parts.opener({
        key: 'member-' + m.id, face: m.face, sash: view.school.color, title: ui.surname(m.name), sub: m.grade + '年' + (m.injured ? '・故障' : ''),
        value: plan.menus[m.id] + '区', own: !!own, label: '育てる区間を選ぶ', onclick: function () { onopen(m.id); },
      });
    }));
  }
  // おすすめのままとの差（この正月の、8区間の合計）。おすすめは来年の正月も見て決めているので、この正月だけなら、替えたほうが速いことがある
  function diffText(board) {
    var diff = board.diffSec;
    return !diff ? null : diff > 0 ? 'この正月だけなら ' + diff + '秒速い' : 'おすすめより正月 ' + -diff + '秒おそい';
  }
  function menuChange(view, plan) {
    return parts.change({ lead: 'この練習で、' + view.train.sections.length + '人が', to: faster(plan.board), note: [diffText(plan.board), chanceText(plan.board)].filter(Boolean) });
  }

  // 秋の故障で、今年は走れない人（走れるかは、秋の練習が終わってから分かる）
  function out(view) {
    return view.members.filter(function (m) { return !m.canRun; });
  }
  // 3回終わったあと
  function finished(view) {
    var lost = out(view);
    return el('section', { class: 'finished' }, [
      el('p', { class: 'finished-title', text: '走れる部員は' + (view.members.length - lost.length) + '人' }),
      lost.length ? el('p', { class: 'finished-out' }, [
        text('', '今年は走れない '),
        el('strong', { 'data-nowrap': true }, lost.map(function (m, i) { return el('span', { 'data-name': true, text: (i ? '・' : '') + ui.surname(m.name) }); })),
      ]) : null,
      view.exempt ? el('p', { text: 'シード権があるので、予選会はない' }) : null,
    ]);
  }

  // ---- 表：個人メニュー（人 × 1〜8区） ----

  // 押すと、その人の板。o：{ plan, onopen(id) }
  function menuTable(view, o) {
    var train = view.train;
    var board = o.plan.board;
    var isLastYear = view.year === view.years;
    var now = {};
    var then = {};
    train.sections.forEach(function (s, i) {
      var t = board.team[i];
      var from = o.plan.base.team[i].then.value;
      now[s.no] = s.runner;
      then[t.no] = { rank: t.then.rank, value: t.then.value, look: t.then.value > from ? 'up' : t.then.value < from ? 'down' : null };
    });
    return el('div', { class: 'menu-table' }, [
      parts.matrix({
        label: '部員の、区間ごとの強さと、育てる区間',
        columns: train.sections,
        bands: [{ key: 'now', label: 'いま', cells: now }, { key: 'then', label: '正月 約', cells: then }],
        groups: [{
          name: 'menus',
          rows: train.grid.map(function (g) {
            var m = find(view.members, 'id', g.memberId);
            var plan = find(board.members, 'memberId', g.memberId);
            var own = !!o.plan.own[g.memberId];
            return {
              id: g.memberId, key: 'row-' + g.memberId, tone: g.leaves && !isLastYear ? 'leave' : null, label: '育てる区間を選ぶ',
              head: [
                ui.field('name', 'mate-name', [el('span', { 'data-name': true, text: ui.surname(m.name) })]),
                ui.field('grade', 'mate-grade', [m.grade + '年']),
                ui.field('like', 'mate-like', [parts.like(m.like)]),
                ui.field('aim', 'mate-aim', [text('aim-chip', plan.section + '区')], { 'data-own': own }),
                ui.field('role', 'mate-role', [m.injured ? '故障' : plan.runs ? '' : '控え'], { 'data-bad': m.injured }),
              ],
              cells: g.now.map(function (x, i) {
                var no = train.sections[i].no;
                var aim = no === plan.section;
                return { rank: x.rank, value: x.value, look: aim ? (own ? 'own' : 'aim') : null, low: aim ? plan.then : null, frame: no === plan.runs };
              }),
              onclick: function () { o.onopen(g.memberId); },
            };
          }),
        }],
      }),
      el('p', { class: 'marks' }, [
        mark('aim', '育てる区間（下は正月）'), Object.keys(o.plan.own).length ? mark('own', '自分で替えた') : null, mark('frame', '正月に走る'), isLastYear ? null : mark('leave', '今年まで'),
      ]),
    ]);
  }
  function mark(look, t) {
    return el('span', { 'data-nowrap': true }, [el('i', { 'data-mark': look, 'aria-hidden': 'true' }), t]);
  }

  // ---- 板：1人の、育てる区間を選ぶ ----

  var FACE = 54;
  // no 区を、いま走る人が、今年まで（来年はいない）なら、その部員。ちがえば null
  function leaverOf(view, no) {
    var id = find(view.train.sections, 'no', no).runner.memberId;
    return find(view.train.grid, 'memberId', id).leaves ? find(view.members, 'id', id) : null;
  }
  // おすすめの理由。next は「来年の正月に走る区間へ」。いまその区間を走る人が今年までなら、その人の名前で言う
  function whyText(view, reason) {
    var name = reason.section.name;
    if (reason.key === 'run') return '今年走る' + name + 'を伸ばす';
    if (reason.key === 'near') return 'いちばん出番に近い' + name + 'へ';
    if (reason.key !== 'next') return name + 'へ'; // 知らない種でも、落ちない
    var leaver = leaverOf(view, reason.section.no);
    return leaver ? '来年、' + ui.surname(leaver.name) + 'が抜ける' + name + 'へ' : '来年の正月に走る' + name + 'へ';
  }

  // o：{ id, plan, onpick(id, 区間の番号), onclose } → 下から出す板の中身
  function personSheet(view, o) {
    var train = view.train;
    var m = find(view.members, 'id', o.id);
    var now = find(train.grid, 'memberId', o.id).now;
    var plan = find(o.plan.board.members, 'memberId', o.id);
    var tip = find(train.menus, 'memberId', o.id).suggested;
    var own = !!o.plan.own[o.id];
    var name = ui.surname(m.name);
    var from = now[plan.section - 1];
    var section = train.sections[plan.section - 1].name;
    return {
      title: name + 'を、何区で育てる？',
      body: [
        el('div', { class: 'menu-who' }, [
          ui.face(m.face, FACE, view.school.color),
          el('div', {}, [
            el('p', { class: 'menu-line' }, [text('', m.grade + '年'), parts.talent(m), m.like ? text('', m.like.label) : null, m.injured ? text('menu-hurt', '故障') : null]),
            parts.look((own ? 'おすすめは' + tip.reason.section.name + '：' : 'おすすめ：') + whyText(view, tip.reason)),
          ]),
        ]),
        el('p', { class: 'aims-label', 'data-nowrap': true, text: 'その区間で育てた、正月の力' }),
        el('div', { class: 'aims' }, [parts.choose({
          group: 'aim', label: '育てる区間', size: 'mini', value: String(plan.section), onchange: function (key) { o.onpick(o.id, Number(key)); },
          options: plan.options.map(function (x, i) { return { key: String(x.no), title: train.sections[i].name, sub: x.then.rank + ' ' + x.then.value, best: x.no === tip.no }; }),
        })]),
        own ? parts.links([null, parts.link('おすすめに戻す', 'menu-back', function () { o.onpick(o.id, tip.no); })]) : null,
      ],
      foot: [parts.change({
        lead: name + 'を' + section + 'で育てると、正月の' + section + 'は', from: parts.rank(from.rank, from.value), to: parts.rank(plan.then.rank, plan.then.value),
        note: [
          plan.runs === plan.section ? null : plan.runs ? '走るのは ' + plan.runs + '区' : '正月は控え',
          plan.next ? '来年の正月 ' + plan.next.rank + ' ' + plan.next.value : null,
          own ? diffText(o.plan.board) : null,
        ].filter(Boolean),
      })],
      onclose: o.onclose,
    };
  }

  // ---- 表：結果（人 × 5つの能力） ----

  // その回の出来事の札。2つ重なったら、先のもの
  var EVENTS = [['injured', '故障', 'bad'], ['reformed', '改心', 'good'], ['awakened', '覚醒', 'good'], ['recovered', '回復', 'heal']];
  function eventTag(last, id) {
    var hit = EVENTS.filter(function (e) { return last[e[0]].some(function (m) { return m.memberId === id; }); })[0];
    return hit ? { text: hit[1], tone: hit[2] } : null;
  }

  // 字が多いマスは、詰める：「100」「97+14」「100+6」は1、「100+14」は2。ふつうは false
  function longOf(value, gain) {
    var length = String(value).length + (gain ? 1 + String(gain).length : 0);
    return length > 5 ? '2' : length > 4 || value > 99 ? '1' : false;
  }
  // view：出す能力の側（演出のあいだは、伸びる前）。last：この回の結果。running：まだ伸びを見せない
  function growthTable(view, last, running) {
    var most = 0;
    if (!running) last.members.forEach(function (m) { m.abilities.forEach(function (a) { most = Math.max(most, a.gain); }); });
    return el('section', { class: 'growth', 'aria-label': '全員の能力と、伸びた数' }, [
      el('div', { class: 'growth-line growth-top' }, [text('', '')].concat(view.train.reels.map(function (r) { return text('', r.label); }), el('span', { class: 'growth-aim', 'data-nowrap': true }, ['育てた', text('note-wide', '区間')]))),
      el('div', { 'data-roster': 'growth' }, view.members.map(function (m) {
        var grew = find(last.members, 'memberId', m.id);
        var event = running ? null : eventTag(last, m.id);
        var aim = grew.menu;
        return el('div', { class: 'growth-line', 'data-person': m.id }, [
          el('span', { class: 'growth-who' }, [
            ui.field('name', 'growth-name', [el('span', { 'data-name': true, text: ui.surname(m.name) })]),
            ui.field('tag', 'growth-tag', [event ? event.text : m.grade + '年'], { 'data-tone': event && event.tone }),
          ]),
        ].concat(m.abilities.map(function (a) {
          var gain = running ? 0 : find(grew.abilities, 'key', a.key).gain;
          return ui.field(a.key, 'growth-cell', [el('span', { class: 'rank', 'data-nowrap': true }, [el('strong', { text: a.rank }), String(a.value)]), gain ? el('b', { text: '+' + gain }) : null], {
            'data-top': gain > 0 && gain * 2 >= most, 'data-long': longOf(a.value, gain), 'aria-label': a.label + ' ' + a.rank + ' ' + a.value + (gain ? ' +' + gain : ''),
          });
        }), ui.field('aim', 'growth-aim', aim ? [
          el('span', { class: 'aim-section', text: aim.section.name }),
          el('span', { class: 'rank' }, running ? [el('strong', { text: aim.before.rank }), String(aim.before.value)] : [el('strong', { text: aim.rank }), String(aim.value)]),
          !running && aim.value > aim.before.value ? el('b', { text: '+' + (aim.value - aim.before.value) }) : null,
        ] : ['—'], { 'data-long': !!aim && (running ? longOf(aim.before.value, 0) : longOf(aim.value, aim.value - aim.before.value)) })));
      })),
    ]);
  }

  // ---- 部員の一覧（共通の選手の行） ----

  // 回す前（と演出のあいだ）は、いまの適性。回したあとは、伸びた数と、走る区間が何秒速くなったか
  function squad(view, last) {
    var at = {};
    (last ? last.sections : view.train.sections.map(function (s) { return { no: s.no, memberId: s.runner.memberId, rank: s.runner.rank, value: s.runner.value }; })).forEach(function (r) { at[r.memberId] = r; });
    var moods = {};
    var gains = {};
    if (last) {
      last.opened.forEach(function (m) { moods[m.memberId] = m.mood; });
      last.members.forEach(function (m) {
        gains[m.memberId] = {};
        m.abilities.forEach(function (a) { gains[m.memberId][a.key] = a.gain; });
      });
    }
    return el('section', { class: 'mates' }, [
      last ? null : el('h2', { text: '部員（' + view.members.length + '人）' }), // 結果のあとの板は、見出しが板の名前と同じになる
      parts.roster({
        name: 'train',
        sash: view.school.color,
        rows: view.members.map(function (m) {
          var r = at[m.id];
          return {
            member: m,
            gains: gains[m.id],
            mood: moods[m.id],
            tag: (last && eventTag(last, m.id)) || (!last && m.injured ? { text: '故障', tone: 'bad' } : null) || (r ? { text: r.no + '区', tone: 'section' } : { text: '控え', tone: 'rest' }),
            side: last && !m.canRun ? [el('strong', { class: 'side-out', text: '今年は走れない' })]
              : !r ? null
                : !r.before ? [el('small', { text: '適性' }), parts.rank(r.rank, r.value)]
                  : [
                    el('span', { class: 'side-from' }, [parts.rank(r.before.rank, r.before.value), ' → ']),
                    parts.rank(r.rank, r.value),
                    el('strong', { class: 'side-sec', 'data-up': r.sec > 0 }, [r.sec + '秒', r.sec ? el('span', { text: '速い' }) : null]),
                  ],
          };
        }),
      }),
    ]);
  }

  // ---- 大当たり・素質・覚醒の見せ場（演出の途中だけ。リールの下に重ねる） ----

  // 当たった能力と、全員の平均の伸び。data-count で字の大きさが変わる
  function jackpot(train, tier) {
    var list = hits(train.last, tier);
    return el('section', { class: 'stage', 'data-stage': tier, 'data-count': list.length }, [
      el('p', { class: 'stage-title', 'data-nowrap': true, text: list[0].tierLabel + '！' }),
      el('p', { class: 'stage-sub', 'data-nowrap': true, text: '全員の伸び' }),
      el('ul', { class: 'stage-list' }, list.map(function (r) {
        return el('li', { 'data-nowrap': true }, [abilityLabel(train, r.ability) + ' ', el('strong', { text: gainText(r) })]);
      })),
    ]);
  }

  // 3枚の札。step 番目の人の札が、いま裏返ったところ。まだの人の札は「？」と見立てだけ（mood も付けない）
  // data-new：いま開いた札。data-next：次に開く札。data-lucky：もう大当たりが出た（new はちょうどいま、初めて出た）
  function opening(train, step) {
    var all = train.last.opened;
    var hit = all.slice(0, step + 1).map(function (m) { return m.mood === 'hit'; }).indexOf(true);
    return el('section', { class: 'stage', 'data-stage': 'open', 'data-lucky': hit < 0 ? null : hit === step ? 'new' : 'on' }, [
      el('p', { class: 'stage-sub', 'data-nowrap': true, text: '素質は…' }),
      el('p', { class: 'stage-title', 'data-nowrap': true, 'data-mood': all[step].mood, text: SHOUTS[all[step].mood] }),
      el('ul', { class: 'stage-list' }, all.map(function (m, i) {
        var opened = i <= step;
        return el('li', { 'data-stake': m.stake.key, 'data-mood': opened ? m.mood : null, 'data-new': i === step, 'data-next': i === step + 1 }, [
          el('span', { class: 'stage-name', 'data-name': true, text: m.name }),
          opened ? el('strong', { 'data-nowrap': true, 'data-length': m.pace.label.length, text: m.pace.label }) : el('strong', { 'data-nowrap': true, text: '？' }),
          text('stage-read', m.read.label),
        ]);
      })),
    ]);
  }

  // だれが、どの能力か。入りきらない分は「ほか○人」（一覧の左の札には全員出る）
  function awakening(train) {
    var all = train.last.awakened;
    var shown = all.length > AWAKE_LINES ? all.slice(0, AWAKE_LINES - 1) : all;
    return el('section', { class: 'stage', 'data-stage': 'awake', 'data-count': all.length > AWAKE_LINES ? AWAKE_LINES : all.length }, [
      el('p', { class: 'stage-title', 'data-nowrap': true, text: (all.length > 1 ? all.length + '人が' : '') + '覚醒！' }),
      el('ul', { class: 'stage-list' }, shown.map(function (m) {
        return el('li', {}, [
          el('span', { class: 'stage-name', 'data-name': true, text: m.name }),
          text('stage-abilities', m.abilities.map(function (k) { return abilityLabel(train, k); }).join('・')),
          el('strong', { 'data-nowrap': true, text: '+' + m.gain }),
        ]);
      }).concat(shown.length < all.length ? el('li', { class: 'stage-more', 'data-nowrap': true, text: 'ほか' + (all.length - shown.length) + '人' }) : [])),
    ]);
  }

  function showing(train, cue) {
    if (!cue || cue.name === 'reel') return null;
    return el('div', { class: 'show' }, [cue.name === 'awake' ? awakening(train) : cue.name === 'open' ? opening(train, cue.step) : jackpot(train, cue.name)]);
  }

  // 見本の条件
  function ready(v) { return v.phase === 'train' && !v.train.done; }
  function summer(v) { return ready(v) && cards(v.train.board).length > 0; }
  // from 本目から to 本目の前までに、大当たり（特大かドパ級）があるか
  function jackpots(v, from, to) {
    return v.train.last.reels.slice(from, to).some(function (r) { return r.tier === 'huge' || r.tier === 'dopa'; });
  }
  // 開いた素質に、大当たりとはずれが両方いる
  function mixed(opened) {
    return ['hit', 'miss'].every(function (mood) { return opened.some(function (m) { return m.mood === mood; }); });
  }
  // 部員（一覧の先頭から n 人）に、条件に合う人がいるか
  function among(v, n, test) {
    return v.members.slice(0, n).some(test);
  }
  function has(list) {
    return function (m) { return list.some(function (x) { return x.memberId === m.id; }); };
  }
  // 今年は控えの2年で、おすすめが、4年の抜ける区間の人
  function heir(v) {
    return v.train.menus.filter(function (m) {
      return m.suggested.reason.key === 'next' && find(v.members, 'id', m.memberId).grade === 2 && leaverOf(v, m.suggested.no) && !find(v.train.board.members, 'memberId', m.memberId).runs;
    })[0];
  }
  // 自分で2人替えたところ：走る区間のある人から先に2人、いちばん向く区間に（見本。おすすめとは違う区間になる人だけ）
  function ownTwo(v) {
    return v.train.menus.reduce(function (own, m) {
      var now = find(v.train.grid, 'memberId', m.memberId).now;
      var top = now.reduce(function (a, x, i) { return x.value > now[a].value ? i : a; }, 0) + 1;
      if (Object.keys(own).length < 2 && m.suggested.reason.key === 'run' && top !== m.suggested.no) own[m.memberId] = top;
      return own;
    }, {});
  }

  var ADVISED = { place: 'advised' };
  var FIRST = {
    what: '1年目の1回目を回す前で、控えの2年のおすすめが、来年4年が抜ける区間', seed: 2, until: ready,
    want: function (v) { return v.year === 1 && !v.train.last && !!heir(v); },
  };

  var SEASONS = { summer: '夏', autumn: '秋' };
  // いま、どの選びか：'budget'・'menu'・'result'
  function firstStep(train) { return cards(train.board).length ? 'budget' : 'menu'; }
  function stepOf(train, local) {
    return train.done ? 'result' : local.step || (train.last ? 'result' : firstStep(train));
  }

  ui.registerScreen('train', {
    render: function (local, cue) {
      var view = ui.view();
      var shown = cue ? cue.before : view; // 演出のあいだ、まだ変わっていない所（帯・札・表・一覧・見込み）
      var train = view.train;
      var last = cue ? null : train.last;
      var step = cue ? 'spin' : stepOf(train, local);
      var plan = step === 'menu' || step === 'budget' ? planOf(train, local) : null;
      var board = plan && plan.board;
      function go(change) {
        Object.assign(local, change);
        ui.redraw();
        globalThis.scrollTo(0, 0);
        ui.tapGuard.start(); // 2度押しで、次の選びまで決めない
      }
      var body;
      var change = null;
      var label;
      var onclick;
      // 3つあるときは、2段に
      function menuLinks() {
        var reset = Object.keys(plan.own).length ? parts.link('全員をおすすめに戻す', 'reset', function () { local.own = {}; ui.redraw(); }) : null;
        var back = cards(board).length ? parts.link('予算を選び直す', 'budget', function () { go({ step: 'budget' }); }) : null;
        var table = parts.link('全員の表で見る', 'table', function () { local.table = true; ui.redraw(); });
        return reset && back ? [parts.links([reset, back]), parts.links([null, table])] : [parts.links([reset || back, table])];
      }
      if (step === 'budget') {
        body = budget(view, board, function (key) { local.place = key; ui.redraw(); });
        change = budgetChange(view, board);
        label = find(train.places, 'key', board.place).label + 'に決める';
        onclick = function () { go({ step: 'menu', place: board.place }); };
      } else if (step === 'menu') {
        body = [
          parts.ask('だれを、何区で育てる？', train.index + '回目／' + train.count + '回'),
          menuNote(plan),
          people(view, plan, function (id) { local.open = id; ui.redraw(); }),
        ].concat(menuLinks());
        change = menuChange(view, plan);
        label = goLabel(train, board);
        onclick = function (event) { ui.act({ type: 'train', place: board.place, menus: plan.menus, keep: Object.keys(plan.own) }, event); };
      } else {
        body = [
          machine(train, cue),
          el('div', { class: 'lower', 'data-covered': !!cue && cue.name !== 'reel', 'data-done': !cue && train.done }, [
            dealNote(last),
            !cue && train.done ? finished(view) : null,
            el('p', { class: 'look extra', text: last && last.extraSec > 0 ? 'うち個人メニューの分 ' + last.extraSec + '秒' : '全員の、5つの能力' }),
            growthTable(shown, train.last, !!cue),
            cue ? null : parts.links([null, parts.link('部員の一覧を見る', 'table', function () { local.table = true; ui.redraw(); })]),
            showing(train, cue),
          ]),
        ];
        label = cue ? ui.motion.skipLabel : train.done ? (view.exempt ? '区間エントリーへ' : '予選会へ') : '次は、' + SEASONS[view.season] + 'の練習';
        onclick = function (event) {
          // 演出のあいだの click()（自己テスト、早送り）：演出はもう終わって、描き直してある。いまのボタンを押し直す
          if (cue) document.querySelector('#app [data-primary]').click();
          else if (train.done) ui.act({ type: 'next' }, event);
          else go({ step: firstStep(train) });
        };
      }
      return parts.screen({ name: 'train', scroll: true, head: parts.hud(shown), body: body, foot: [change, parts.button({ label: label, key: 'go', primary: true, onclick: onclick })] });
    },
    // 下から出す板：1人の区間を選ぶ板（表の上にも重なる）か、全員の表か、部員の一覧（結果のとき）
    sheet: function (local) {
      if (!local.open && !local.table) return null;
      var view = ui.view();
      var train = view.train;
      if (stepOf(train, local) === 'result') {
        return { title: '部員の一覧', body: [squad(view, train.last)], onclose: function () { local.table = false; ui.redraw(); } };
      }
      var plan = planOf(train, local);
      if (!local.open) {
        return {
          title: '全員の表',
          body: [menuTable(view, { plan: plan, onopen: function (id) { local.open = id; ui.redraw(); } }), squad(view, null)],
          onclose: function () { local.table = false; ui.redraw(); },
        };
      }
      return personSheet(view, {
        id: local.open, plan: plan,
        onpick: function (id, no) {
          var own = Object.assign({}, plan.own);
          delete own[id];
          if (no !== find(train.menus, 'memberId', id).suggested.no) own[id] = no; // おすすめと同じ区間なら、おすすめに戻ったこと
          local.own = own;
          ui.redraw();
        },
        onclose: function () { local.open = undefined; ui.redraw(); },
      });
    },
    // 特大とドパ級が両方あれば、ドパ級だけ。素質が開くのは、その年の1回目だけ。覚醒は、いつも最後
    beats: function (cue) {
      if (!cue.find('reelStopped')) return [];
      var last = ui.view().train.last;
      return ['reel'].concat(hits(last, 'dopa').length ? 'dopa' : hits(last, 'huge').length ? 'huge' : [], last.opened.length ? 'open' : [], last.awakened.length ? 'awake' : []);
    },
    steps: { reel: REEL_STEPS, open: OPEN_STEPS },
    sample: FIRST,
    presets: [
      {
        // 控えの2年を押して、区間を選ぶ板が開いた所
        preset: 'menu',
        sample: FIRST,
        open: function () { return { open: heir(ui.view()).memberId }; },
      },
      {
        // 自分で2人替えたあと
        preset: 'own',
        sample: {
          what: '走る2人を、いまいちばん向く区間に替えると、おすすめよりおそい', seed: 2, until: ready,
          want: function (v) {
            var own = ownTwo(v);
            return v.year === 1 && !v.train.last && Object.keys(own).length === 2;
          },
        },
        open: function () {
          var own = ownTwo(ui.view());
          return { own: own };
        },
      },
      {
        // 春の結果。リールと、全員の能力の伸びだけ
        preset: 'result',
        sample: {
          what: '1回目の結果で、見込みより速く、故障か覚醒がいる。次は夏', seed: 2, ai: ADVISED,
          until: function (v) { return summer(v) && v.train.last !== null; },
          want: function (v) { return v.train.last.sec > v.train.last.expected && v.train.last.awakened.length + v.train.last.injured.length > 0; },
        },
      },
      {
        // 夏の、予算の3枚。海外にも行ける
        preset: 'summer',
        sample: {
          what: '夏の前で、海外にも行けて、おすすめが海外', seed: 4, ai: ADVISED, until: function (v) { return summer(v) && v.year > 1; },
          want: function (v) { return v.train.board.place === 'abroad'; },
        },
        open: function () { return { step: 'budget' }; },
      },
      {
        // 「全員の表で見る」を押した所
        preset: 'table',
        sample: FIRST,
        open: function () { return { table: true }; },
      },
      {
        // 替えた人の板。おすすめに戻せる
        preset: 'aim',
        sample: FIRST,
        open: function () {
          var own = ownTwo(ui.view());
          return { own: own, open: Object.keys(own)[0] };
        },
      },
      {
        // 営業に行ったあと（次は秋）
        preset: 'sales',
        sample: {
          what: '夏に営業に行って、スポンサーが1社増えた', seed: 1, ai: { place: 'sales' }, until: function (v) { return ready(v) && v.train.last !== null && !!v.train.last.sponsor; },
          want: function (v) { return v.train.last.sponsor.after > v.train.last.sponsor.before; },
        },
      },
      {
        // 結果から、部員の一覧を開いた所
        preset: 'list',
        sample: {
          what: '一覧のはじめの6人に、覚醒・故障・称号が2つ以上の部員がいる', seed: 72, ai: ADVISED, until: function (v) { return ready(v) && v.train.last !== null; },
          want: function (v) {
            return among(v, 6, has(v.train.last.awakened)) && among(v, 6, has(v.train.last.injured)) && among(v, 6, function (m) { return m.titles.length > 1; });
          },
        },
        open: function () { return { table: true }; },
      },
      {
        preset: 'done',
        sample: {
          what: '3回終わり、秋の故障で走れない部員が2人以上いて、次が予選会', seed: 68, ai: ADVISED, until: function (v) { return v.phase === 'train' && v.train.done; },
          want: function (v) { return !v.exempt && out(v).length > 1; },
        },
      },
      {
        // 1回目の結果。改心した部員がいて、新入生の素質が開いている（一覧の板を、その人まで送った所）
        preset: 'reform',
        sample: {
          what: '1回目の結果。改心した部員がいて、素質の当たりとはずれが両方いる', seed: 6, ai: { recruit: 'gamble', place: 'advised', menu: 'advised' },
          until: function (v) { return ready(v) && v.train.last !== null && v.train.last.opened.length > 0; },
          want: function (v) { return v.train.last.reformed.length === 1 && mixed(v.train.last.opened); },
        },
        open: function () { return { table: true }; },
        after: function (root) {
          var id = ui.view().train.last.reformed[0].memberId;
          root.querySelector('.roster [data-person="' + id + '"]').scrollIntoView();
        },
      },
      // ここから、演出の途中で止めたもの
      {
        // 左の2本が止まり、右の3本は回っている
        preset: 'reel',
        sample: {
          what: '左の2本は大当たりでなく、右の3本のどれかにドパ級が出る', seed: 172, press: true, ai: ADVISED, until: ready,
          want: function (v) { return !jackpots(v, 0, 2) && hits(v.train.last, 'dopa').length > 0; },
        },
        hold: { beat: 'reel', step: 3 },
      },
      {
        preset: 'huge',
        sample: {
          what: '特大が2本と、伸びなしがあり、ドパ級はない', seed: 33, press: true, ai: ADVISED, until: ready,
          want: function (v) { return hits(v.train.last, 'huge').length === 2 && hits(v.train.last, 'none').length > 0 && !hits(v.train.last, 'dopa').length; },
        },
        hold: { beat: 'huge' },
      },
      {
        preset: 'dopa',
        sample: { what: 'ドパ級が1本', seed: 18, press: true, ai: ADVISED, until: ready, want: function (v) { return hits(v.train.last, 'dopa').length === 1; } },
        hold: { beat: 'dopa' },
      },
      {
        // 3人目まで開いたところ
        preset: 'talent',
        sample: {
          what: '3人の素質が開き、はずれがいて、最後の1人が大当たり', seed: 8, press: true, ai: { recruit: 'gamble', place: 'advised', menu: 'advised' }, until: ready,
          want: function (v) {
            var opened = v.train.last.opened;
            return mixed(opened) && opened[opened.length - 1].mood === 'hit';
          },
        },
        hold: { beat: 'open', step: 2 },
      },
      {
        preset: 'awake',
        sample: {
          what: '2人が覚醒し、リールは伸びなしが3本以上で、大当たりがない', seed: 31, press: true, ai: ADVISED, until: ready,
          want: function (v) { return v.train.last.awakened.length === 2 && hits(v.train.last, 'none').length >= 3 && !jackpots(v, 0); },
        },
        hold: { beat: 'awake' },
      },
    ],
  });

  // 主ボタン：春と秋は「練習する」。夏は、行き先の名前で
  function goLabel(train, board) {
    if (!cards(board).length) return '練習する';
    var place = find(train.places, 'key', board.place);
    return place.label + (place.key === train.places[0].key ? 'で練習する' : place.income ? 'に行く' : 'へ行く');
  }
})();
