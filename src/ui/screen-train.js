// 練習の画面（局面 train。D-058）。何も触らずに主ボタンを押せば、全員がおすすめの個人メニューで回る。触りたい選手だけ、押して「何区で育てるか」を替える。
// 上から：リール5本と1行（この回の見込みの秒か、見込み → 実際の秒）／夏だけ「予算をどう使う？」の札／「結果」と「個人メニュー」の切り替え／その表／部員の一覧（共通の選手の行）。
//   個人メニュー：人 × 1〜8区の表（parts.matrix）。上に「いま」と「正月 約」の2段。青い板＝育てる区間（下の数は正月の見込み）、枠＝正月に走る区間、紫の板＝自分で替えた。
//                 人の行を押すと、主ボタンのすぐ上に、8区間の札（いま → 正月）の板が出る。札を押すと、すぐ入る。
//   結果：全員 × 5つの能力。伸びた数は「+3」、大きく伸びた所は緑の板。回したあとは、こちらが先に出る（触れば、個人メニューに替わる）。
// 数・順・おすすめ・理由の種は、どれも view.train と Dopa.engine.trainBoard のまま（docs/api.md 11.6節）。メニューか行き先を替えるたびに問い合わせる。画面は、文と並べ方だけを持つ。
// local：{ tab: 'result' か 'menu'（押していなければ、回したあとは結果）, own: { 部員の id: 区間の番号 }（自分で替えた人の全員。まだ触っていなければ、view のもの）,
//          place: 押した行き先の札（まだなら、おすすめに付いて替わる）, open: 板を開いている部員の id, fresh: [いま「正月」の数が替わった区間の番号] }
// 演出（motion.js）の段：reel（5本が左から順に、同じ間で止まる）→ huge か dopa（大当たり）→ open（新入生の素質が1人ずつ開く。その年の1回目だけ）→ awake（覚醒）。
// 演出のあいだ、表は「結果」の表の、伸びる前の数（cue.before）。伸びた数・秒・出来事は、最後の見た目で、同じ場所に出る。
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
  // 演出のあいだの見込みは、押したときに見えていたもの（自分で替えたメニューと、選んだ行き先の）。before：押す前の view。last：この回の結果。
  // 押していないもの（見本）は、はじめの選びのもの
  var pressed = null; // { grid: 押したときの表（同じ場面かを確かめる）, board }
  function spunBoard(before, last) {
    var mine = pressed && pressed.board.place === last.place && pressed.grid === JSON.stringify(before.train.grid) &&
      last.members.every(function (m) { return m.menu && m.menu.section.no === pressed.board.menus[m.memberId]; });
    return mine ? pressed.board : Object.assign({}, before.train.board, { place: last.place });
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

  // リールの下の1行。plan：この回の見込み（個人メニューを見ているとき）。なければ、前の回の「見込み 81秒 → 実際 88秒速くなった」。
  // 秒は、区間の秒と足し引きしてくらべるので、分にしない
  function outcome(train, plan, cue) {
    var last = train.last;
    if (cue) return [text('', last.index + '回目の練習中')];
    if (plan) {
      return [
        text('', train.index + '回目の練習（全' + train.count + '回）'),
        el('span', { class: 'outcome-sec', 'data-nowrap': true }, ['約', el('strong', { text: secOf(plan.board) + '秒' }), '速くなる']),
      ];
    }
    return [
      text('outcome-plan', '見込み ' + last.expected + '秒'),
      text('outcome-arrow', '→'),
      el('span', { class: 'outcome-sec', 'data-nowrap': true, 'data-good': last.sec > last.expected }, ['実際 ', el('strong', { text: last.sec + '秒' }), '速くなった']),
    ];
  }

  function machine(train, plan, cue) {
    return el('section', { class: 'machine' }, [
      el('div', { class: 'reels' }, train.reels.map(function (r, i) { return reel(r, i, train.last, cue); })),
      el('div', { class: 'train-outcome', role: cue ? null : 'status' }, outcome(train, plan, cue)),
    ]);
  }

  // ---- 夏：予算をどう使う？ ----

  // 画面に出す行き先の札（おすすめから順）。春と秋、3回終わったあとは、ない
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
  // 札のいちばん下の1行：その行き先だけのこと。
  // 合宿は、自校より速くなる秒が大きい区間（いちばん大きい所の半分以上。3つまで）
  function special(view, board, place) {
    if (place.key === 'sales') return place.sponsors ? 'スポンサー＋' + place.sponsors + '社' : 'スポンサー上限';
    var home = board.places[0];
    if (place.key === home.key) return '';
    if (place.jackpot > view.train.places[0].jackpot) return '大当たり ' + place.jackpot + '%';
    var own = find(board.places, 'key', place.key);
    var more = own.sections.map(function (sec, i) { return { name: view.train.sections[i].no, sec: sec - home.sections[i] }; });
    var top = Math.max.apply(null, more.map(function (m) { return m.sec; }));
    return more.filter(function (m) { return m.sec > 0 && m.sec * 2 >= top; }).sort(function (a, b) { return b.sec - a.sec; }).slice(0, 3)
      .map(function (m) { return m.name; }).sort().join('・') + '区に効く';
  }

  function chance(view, board) {
    var value = board ? find(board.places, 'key', board.place).chance : view.qualifyChance;
    return value === null ? null : el('p', { class: 'chance', 'data-nowrap': true }, ['突破 ', el('strong', { text: value + '%' })]);
  }

  function budget(view, board, onchange, resting) {
    var list = cards(board);
    if (!list.length) return [];
    return [
      el('div', { class: 'train-ask' }, [
        el('h2', { 'data-nowrap': true, text: '予算をどう使う？' }),
        el('p', { class: 'fund', 'data-nowrap': true }, ['部費 ', el('strong', { text: view.money.amount + '万円' })]),
        chance(view, board),
      ]),
      parts.picks({
        group: 'place', label: '予算の使い方', value: board.place, look: 'across', onchange: onchange, resting: resting,
        reason: reasonText(list[0].reason),
        options: list.map(function (p) {
          var place = find(view.train.places, 'key', p.key);
          return {
            key: p.key, label: place.label, best: p.best,
            notes: [
              text('plan-yen', yen(place)),
              el('span', { class: 'plan-sec', 'data-nowrap': true }, ['約', el('strong', { text: p.sec + '秒' }), '速い']),
              text('plan-special', special(view, board, place)),
            ],
          };
        }),
      }),
    ];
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

  // ---- 「結果」と「個人メニュー」の切り替えの行 ----

  function tab(key, label, on, ontab) {
    return el('button', { type: 'button', class: 'tab', 'data-key': 'tab-' + key, 'aria-pressed': String(on), 'aria-disabled': ontab ? null : 'true', onclick: ontab ? function () { ontab(key); } : null }, [text('tab-face', label)]);
  }

  // おすすめのままとの差（この正月の、8区間の合計）。替えた人がいて、差がなければ、替えた人数だけ。
  // おすすめは来年の正月も見て決めているので、この正月だけなら、替えたほうが速いことがある
  function menuNote(plan) {
    var count = Object.keys(plan.own).length;
    var diff = plan.board.diffSec;
    if (!count) return el('p', { class: 'menu-note' }, [text('pick-best', 'おすすめ'), text('note-stay', 'のまま'), text('note-ok', 'でOK')]);
    if (!diff) return el('p', { class: 'menu-note' }, [text('', '自分で替えた ' + count + '人')]);
    return el('p', { class: 'menu-note', role: 'status', 'data-diff': diff > 0 ? 'fast' : 'slow' }, diff > 0 ? [text('note-more', 'この'), text('', '正月'), text('note-more', 'だけなら'), text('', ' ' + diff + '秒速い')] : [text('note-more', 'おすすめより'), text('', '正月 ' + -diff + '秒おそい')]);
  }

  // o：{ tab: いま出している表, plan, ontab（演出のあいだは null）, cue }
  function bar(view, o) {
    var train = view.train;
    var last = o.cue ? null : train.last;
    return el('div', { class: 'train-ask train-bar' }, [
      train.done ? el('h2', { 'data-nowrap': true, text: '今年の練習は終わり' })
        : last || o.cue ? el('div', { class: 'tabs', role: 'group', 'aria-label': '出す表' }, [tab('result', '結果', o.tab === 'result', o.ontab), tab('menu', '個人メニュー', o.tab === 'menu', o.ontab)])
          : el('h2', { 'data-nowrap': true, text: '個人メニュー' }),
      o.tab === 'menu' ? menuNote(o.plan) : last && !train.done && last.extraSec > 0 ? el('p', { class: 'menu-note menu-extra' }, [text('', 'うち'), text('note-wide', '個人'), text('', 'メニュー ' + last.extraSec + '秒')]) : null,
      cards(o.plan && o.plan.board).length ? null : chance(view, o.plan && o.plan.board),
    ]);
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

  // o：{ plan, open: 板を開いている人の id, fresh, onopen(id) }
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
      then[t.no] = { rank: t.then.rank, value: t.then.value, look: t.then.value > from ? 'up' : t.then.value < from ? 'down' : null, fresh: (o.fresh || []).indexOf(t.no) >= 0 };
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
              id: g.memberId, key: 'member-' + g.memberId, pressed: o.open === g.memberId, tone: g.leaves && !isLastYear ? 'leave' : null, label: '育てる区間を選ぶ',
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

  // ---- 板：1人の、育てる区間を選ぶ（主ボタンのすぐ上） ----

  var FACE = 40;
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

  // o：{ id, plan, onpick(id, 区間の番号), onclose }
  function sheet(view, o) {
    var train = view.train;
    var m = find(view.members, 'id', o.id);
    var now = find(train.grid, 'memberId', o.id).now;
    var plan = find(o.plan.board.members, 'memberId', o.id);
    var tip = find(train.menus, 'memberId', o.id).suggested;
    var own = !!o.plan.own[o.id];
    var runs = plan.runs && find(train.sections, 'no', plan.runs).name;
    return el('section', { class: 'menu-sheet', 'aria-label': m.name + 'の個人メニュー' }, [
      el('div', { class: 'menu-who' }, [
        ui.face(m.face, FACE, view.school.color),
        el('div', {}, [
          el('p', { class: 'menu-name' }, [el('span', { 'data-name': true, text: m.name }), text('menu-grade', m.grade + '年'), parts.talent(m)]),
          el('p', { class: 'menu-q', 'data-nowrap': true }, ['何区で育てる？', el('small', { text: 'いま→正月' })]),
        ]),
        el('button', { type: 'button', class: 'menu-close', 'data-key': 'menu-close', text: 'とじる', onclick: o.onclose }),
      ]),
      el('div', { class: 'aims', role: 'group', 'aria-label': '育てる区間' }, plan.options.map(function (x, i) {
        var on = x.no === plan.section;
        return el('button', {
          type: 'button', class: 'aim', 'data-key': 'aim-' + x.no, 'aria-pressed': String(on), 'data-own': on && own, onclick: function () { o.onpick(o.id, x.no); },
        }, [
          text('aim-no', train.sections[i].name),
          el('span', { class: 'aim-grow', 'data-nowrap': true, 'data-long': x.then.value > 99 }, [now[i].rank + now[i].value, el('i', { text: '→' }), el('strong', { text: x.then.rank + x.then.value })]),
          x.no === tip.no ? text('aim-best', 'おすすめ') : null,
        ]);
      })),
      el('div', { class: 'menu-say' }, [
        el('div', { role: 'status' }, [
          el('p', { class: 'menu-why' }, own ? [text('', 'おすすめは' + tip.reason.section.name)] : [text('pick-best', 'おすすめ'), text('', whyText(view, tip.reason))]),
          el('p', { class: 'menu-then' }, [
            text('', runs ? '正月は' + runs + 'を走る見込み' : '正月は控え'),
            plan.next ? el('span', { 'data-nowrap': true }, ['来年の正月 ', parts.rank(plan.next.rank, plan.next.value)]) : null,
          ]),
        ]),
        own ? el('button', { type: 'button', class: 'menu-back', 'data-key': 'menu-back', text: 'おすすめに戻す', onclick: function () { o.onpick(o.id, tip.no); } }) : null,
      ]),
    ]);
  }

  // 板を開いたとき、表の見出しと「正月」の段が板に隠れるなら、見える所まで送る（夏と、背の低い画面）
  function reveal(root) {
    var top = root.querySelector('.matrix-top');
    if (!top || !root.querySelector('.menu-sheet')) return;
    var box = top.getBoundingClientRect();
    if (box.bottom > root.querySelector('.foot').getBoundingClientRect().top) globalThis.scrollBy(0, box.top - parseFloat(getComputedStyle(top).top));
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
      el('h2', { text: '部員（' + view.members.length + '人）' }),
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

  ui.registerScreen('train', {
    render: function (local, cue) {
      var view = ui.view();
      var shown = cue ? cue.before : view; // 演出のあいだ、まだ変わっていない所（帯・札・表・一覧・見込み）
      var train = view.train;
      var last = cue ? null : train.last;
      var tabKey = cue ? 'result' : train.done ? 'result' : local.tab || (last ? 'result' : 'menu');
      var plan = cue ? { own: {}, board: spunBoard(shown, train.last) } : planOf(train, local);

      function settle(change) {
        var before = plan.board.team;
        var y = local.open;
        Object.assign(local, { fresh: [] }, change);
        var after = planOf(train, local).board.team;
        local.fresh = after.filter(function (t, i) { return t.then.value !== before[i].then.value; }).map(function (t) { return t.no; });
        ui.redraw();
        if (local.open && local.open !== y) reveal(document.getElementById('app'));
      }
      function pick(id, no) {
        var own = Object.assign({}, plan.own);
        delete own[id];
        if (no !== find(train.menus, 'memberId', id).suggested.no) own[id] = no; // おすすめと同じ区間なら、おすすめに戻ったこと
        settle({ own: own });
      }

      var board = plan && plan.board;
      return parts.screen({
        name: 'train',
        scroll: true,
        head: parts.hud(shown),
        body: [
          machine(train, tabKey === 'menu' ? plan : null, cue),
          el('div', { class: 'lower', 'data-covered': !!cue && cue.name !== 'reel', 'data-budget': cards(board).length > 0 }, [].concat(
            budget(shown, board, function (key) { settle({ place: key }); }, !!cue),
            dealNote(last),
            bar(shown, { tab: tabKey, plan: plan, cue: cue, ontab: cue ? null : function (key) { settle({ tab: key, open: undefined }); } }),
            train.done && !cue ? finished(view) : null,
            tabKey === 'menu'
              ? [
                menuTable(view, { plan: plan, open: local.open, fresh: local.fresh, onopen: function (id) { settle({ open: local.open === id ? undefined : id }); } }),
                Object.keys(plan.own).length ? parts.button({ label: '全員をおすすめに戻す', key: 'reset', onclick: function () { settle({ own: {} }); } }) : null,
              ]
              : growthTable(shown, train.last, !!cue),
            squad(shown, tabKey === 'result' ? last : null),
            showing(train, cue)
          )),
        ],
        foot: [
          !cue && local.open && tabKey === 'menu' ? sheet(view, { id: local.open, plan: plan, onpick: pick, onclose: function () { settle({ open: undefined }); } }) : null,
          parts.button({
            label: cue ? ui.motion.skipLabel : train.done ? (view.exempt ? '区間エントリーへ' : '予選会へ') : goLabel(train, board),
            key: 'go',
            primary: true,
            onclick: function (event) {
              if (cue) { // 演出のあいだの click()（自己テスト、早送り）：演出はもう終わって、描き直してある。いまのボタンを押し直す
                document.querySelector('#app [data-primary]').click();
                return;
              }
              if (!train.done) pressed = { grid: JSON.stringify(train.grid), board: board };
              ui.act(train.done ? { type: 'next' } : { type: 'train', place: board.place, menus: plan.menus, keep: Object.keys(plan.own) }, event);
            },
          }),
        ],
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
        // 控えの2年を押して、板が開いた所
        preset: 'menu',
        sample: FIRST,
        open: function () { return { open: heir(ui.view()).memberId }; },
        after: reveal,
      },
      {
        // 自分で2人替えたあと。1人の板が開いている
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
          return { own: own, open: Object.keys(own)[0] };
        },
        after: reveal,
      },
      {
        // 春の結果で、次は夏。全員の能力の伸びと、予算の3枚
        preset: 'result',
        sample: {
          what: '1回目の結果で、見込みより速く、故障か覚醒がいる。次は夏', seed: 2, ai: ADVISED,
          until: function (v) { return summer(v) && v.train.last !== null; },
          want: function (v) { return v.train.last.sec > v.train.last.expected && v.train.last.awakened.length + v.train.last.injured.length > 0; },
        },
      },
      {
        // 夏の前に、個人メニューを見ている所。海外にも行ける
        preset: 'summer',
        sample: {
          what: '夏の前で、海外にも行けて、おすすめが海外', seed: 4, ai: ADVISED, until: function (v) { return summer(v) && v.year > 1; },
          want: function (v) { return v.train.board.place === 'abroad'; },
        },
        open: function () { return { tab: 'menu' }; },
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
        // 部員の一覧まで送った所
        preset: 'list',
        sample: {
          what: '一覧のはじめの6人に、覚醒・故障・称号が2つ以上の部員がいる', seed: 72, ai: ADVISED, until: function (v) { return ready(v) && v.train.last !== null; },
          want: function (v) {
            return among(v, 6, has(v.train.last.awakened)) && among(v, 6, has(v.train.last.injured)) && among(v, 6, function (m) { return m.titles.length > 1; });
          },
        },
        after: function (root) { root.querySelector('.mates').scrollIntoView(); },
      },
      {
        preset: 'done',
        sample: {
          what: '3回終わり、秋の故障で走れない部員が2人以上いて、次が予選会', seed: 68, ai: ADVISED, until: function (v) { return v.phase === 'train' && v.train.done; },
          want: function (v) { return !v.exempt && out(v).length > 1; },
        },
      },
      {
        // 1回目の結果。改心した部員がいて、新入生の素質が開いている（一覧の、その人まで送った所）
        preset: 'reform',
        sample: {
          what: '1回目の結果。改心した部員がいて、素質の当たりとはずれが両方いる', seed: 6, ai: { recruit: 'gamble', place: 'advised', menu: 'advised' },
          until: function (v) { return ready(v) && v.train.last !== null && v.train.last.opened.length > 0; },
          want: function (v) { return v.train.last.reformed.length === 1 && mixed(v.train.last.opened); },
        },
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
