// かんたん版の画面。いまの版の画面のあとに読み込み、勧誘・練習・予選会・本番・結果を、引くだけの形に置きかえる。
// エンジンと、いまの版の画面のファイルは変えない（使える部品は、いまの版の描いたものをそのまま使う）。何を引き、何をおまかせにするかは policy.js。
//   春：「新入生ガチャを引く」→ 入部する3人だけがめくれて、素質が分かる
//   練習：季節の1枚 → 引く画面 → 引く。春と同じ一覧のまま、1人ずつめくれて、伸びた能力に「+6」が付く
//   区間の並び：次に変わるときまで保つ。変わるときは、ポップアップで「だれが、どこから、どこへ」を見せてから変える
//   予選会：1タップ ／ 本番：1日目の前に、天気予報を見て、おすすめの並び（3つ）を押しくらべて決める。走っている間は、押さなくても進む。止まるのは、2日目の前の決め直しだけ
//   どの画面にも「区間の強さと、選手の5つの能力」の同じ一覧（team）が、開かなくても見えている
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var el = ui.el;
  var parts = ui.parts;
  var policy = Dopa.simple.policy;
  var sound = Dopa.simple.sound;

  // いまの版の続きと混ざらないように、保存の名前を分ける（保存の形は同じ）
  Dopa.config.storage.key = 'dopaekiden.simple.v1';

  policy.tune(Dopa.config); // かんたん版だけの数値（policy.js）

  // ---- 演出の段（motion.js の表に足す。並びが段の順） ----
  var ms = ui.motion.ms;
  // 引く演出：spin（札が回る）→ open か grow（当たりでない人を、続けてめくる）→ hit（当たりの人を、1人ずつ画面いっぱいに）。
  // spin・open・grow・hit の長さと段の数は、引いた結果で決まる（pace）。当たりのない1回は、約2秒
  ms.train = { season: 1300, spin: 700, reel: ms.train.reel, open: 1140, grow: 1320, hit: 1000 };
  var DRAW = { spin: { none: 700, super: 950, dopa: 1400 }, open: 380, grow: 110, hit: { super: 1000, dopa: 1600 } };
  // 走っている間は自動で進むので、結果（gap）と天候の発表（sky）は、読める長さにする
  ms.race = Object.assign({}, ms.race, { reel: 1300, gap: 900, sky: 1200 });

  function isHand(event) { return !!event && event.isTrusted; }
  function playOrShow(event, before, events) {
    if (!isHand(event) || !ui.motion.play(before, events)) ui.showState();
  }

  function text(cls, t) { return el('span', { class: cls || null, 'data-nowrap': true, text: t }); }
  function find(list, key, value) { return list.filter(function (x) { return x[key] === value; })[0]; }
  function during(cue, beat) { return !!cue && cue.name === beat; }
  function screenOf(name) { return ui.findScreen(name); }
  // いまの版の画面の、主ボタンを差しかえる
  function setButton(root, o) {
    var old = root.querySelector('[data-primary]');
    old.parentNode.insertBefore(parts.button(Object.assign({ key: 'go', primary: true }, o)), old);
    old.parentNode.removeChild(old);
    return root;
  }

  // ---- だれが、どの区間を走るか。右はしの「総合力」は、その区間に効く能力（色つき）だけで計算した数。区間の下の「予想」は、その力での区間順位の目安 ----

  var FACE = 32;
  // 称号の効き目の言葉
  function effectWords(e) {
    if (e.weather) return find(Dopa.config.race.weathers, 'key', e.weather).label + 'の日に ' + e.sec + '秒速い';
    return (e.no === null ? 'どの区間でも' : e.no + '区で') + ' 総合力+' + e.plus;
  }
  function effectList(m, year) {
    var list = policy.effectsOf(m.won, year, m.like ? m.like.key : null);
    return list.length ? el('ul', { class: 'g-effects' }, list.map(function (e) { return el('li', {}, [el('b', { text: e.label }), ' ' + effectWords(e)]); })) : null;
  }
  // 選手の詳細の板：称号の下に、いま効いている効果
  var attachProfile = ui.profile.attach;
  ui.profile.attach = function (parent, id) {
    var ok = attachProfile(parent, id);
    var view = ok && ui.view();
    var m = view && find(view.members, 'id', id);
    var list = m && effectList(m, view.year);
    var honors = list && parent.querySelector('.honors');
    if (honors) honors.parentNode.appendChild(list);
    return ok;
  };
  // その区間に効く能力の key。混ぜる天候があれば、それは見ない（いつもの力の一覧なので）
  function marksOf(no) {
    return find(Dopa.config.race.sections, 'no', no).weights.map(function (w) { return w.ability; });
  }
  // 練習で伸びた、いちばん大きい能力の数 → 札の言葉
  var GROWN = [[22, 'dopa', '特大'], [14, 'super', '大化け'], [9, 'rare', '急成長'], [5, 'soft', '成長']];
  var NEWS = [['awakened', '覚醒', 'good'], ['reformed', '改心', 'good'], ['injured', '故障', 'bad'], ['recovered', '回復', 'heal']];
  // どの画面でも同じ一覧。1人が1行：区間・顔・名前・学年・天候・素質と、下に5つの能力、右はしにその区間の総合力（控えは、いちばん向く区間でのもの）。色の付いた能力が、その区間に効く
  // o：{ rows: [{ no（控えは null）, memberId（空いた区間は null）, rank, value }], title, talents: { id: 素質 }, isNew: 「新」を付けるか,
  //      leaves: { id: true }（引退する人。行を灰色にする）, tags: { id: 札 }, ticket: 引いた券（一覧のふちを光らせる）, mark: 区間の能力のほかに色を付ける能力の key,
  //      grown: 練習のあとだけ { before: 前の view, last, turned: めくれた人（turnedBy。null なら全員）, reveal: めくる順, live } }
  function team(view, o) {
    var last = view.year === view.years;
    var grown = o.grown;
    function row(x, i) {
      if (!x.memberId) return el('p', { class: 'g-row g-empty' }, [el('span', { class: 'g-no' }, [el('strong', { text: x.no + '区' })]), text(null, '空き（卒業）')]);
      var now = find(view.members, 'id', x.memberId);
      var open = !grown || !grown.turned || !!grown.turned.ids[x.memberId];
      var old = grown && find(grown.before.members, 'id', x.memberId);
      var m = open ? now : old;
      var was = grown && powerIn(grown.before, x);
      var power = open ? x : was;
      var up = grown && open ? x.value - was.value : x.change || 0; // 練習のあとは伸び、並びを替えたときは、その区間がどれだけ強くなるか
      var gains = grown && open ? now.abilities.map(function (a, n) { return a.value - old.abilities[n].value; }) : null;
      var most = gains ? Math.max.apply(null, gains) : 0;
      var tag = null;
      if (gains) {
        var event = NEWS.filter(function (n) { return grown.last[n[0]].some(function (y) { return y.memberId === m.id; }); })[0];
        var tier = GROWN.filter(function (g) { return most >= g[0]; })[0];
        tag = event ? { tone: event[2], text: event[1] } : tier ? { tone: tier[1], text: tier[2] } : null;
      } else if (!m.canRun) tag = { tone: 'bad', text: '故障' };
      else if (o.isNew && m.isNew) tag = { tone: 'good', text: '新' };
      var talent = (o.talents && o.talents[m.id]) || m.pace || m.read;
      var plus = x.no ? policy.plusOf(m.won, view.year, x.no) : 0;
      if (o.tags && o.tags[m.id]) tag = o.tags[m.id];
      var marks = (x.no ? marksOf(x.no) : []).concat(o.mark || []);
      return el('button', {
        type: 'button', class: 'g-row', 'data-person': m.id, 'data-key': 'team-' + m.id, 'data-new': (!!grown && grown.live && !!grown.turned && grown.turned.newest === x.memberId) || !!x.landed, 'data-spin': !!x.spin,
        'data-wait': !open, 'data-hint': open ? null : hintOf(grown.reveal, x.memberId), 'data-moved': !!(o.moved && o.moved[m.id]), 'data-leave': !!(o.leaves && o.leaves[m.id]), 'aria-description': '選手の詳細を見る', onclick: function () { ui.profile.open(m.id); },
      }, [
        el('span', { class: 'g-no' }, [el('strong', { text: x.no ? x.no + '区' : '控え' }), x.no ? el('small', { text: '予想' + policy.placeOf(x.no, power.value) + '位' }) : null]),
        ui.face(m.face, FACE, view.school.color),
        el('span', { class: 'g-main' }, [
          el('span', { class: 'g-who' }, [
            el('b', { 'data-name': true, text: ui.surname(m.name) }),
            el('small', { class: m.grade === Dopa.config.member.grades && !last ? 'g-last' : null, text: m.grade + '年' }),
            m.like ? parts.like(m.like, x.lit) : null,
            m.titles.length ? parts.title(m.titles[0]) : null, // 称号は、企画書7節の順で1つだけ（ほかは詳細の板）
            m.titles.length && m.titles[0].label.length > 4 ? null : el('small', { class: 'g-pace', text: talent.label }), // 長い称号の行では、素質は詳細の板だけに
            tag ? el('em', { 'data-tone': tag.tone, text: tag.text }) : null,
          ]),
          el('span', { class: 'g-abilities' }, m.abilities.map(function (a, n) {
            var gain = gains ? gains[n] : 0;
            return el('span', { 'data-mark': marks.indexOf(a.key) >= 0, 'data-top': gain > 0 && gain === most, 'aria-label': a.label + a.value }, [String(a.value), gain ? el('i', { text: '+' + gain }) : null]);
          })),
        ]),
        // 総合力：ぱっと見て分かるように、右はしに大きく。上の小さい字は、控えなら「8区なら」、練習のあとは伸び
        el('span', { class: 'g-value' }, [
          el('small', {}, [x.no ? (!up && plus ? '称号+' + plus : null) : x.out ? '走れない' : (x.best || power.best) + '区なら', up ? el('i', { text: (up > 0 ? '+' : '−') + Math.abs(up) }) : null]),
          x.out ? null : parts.rank(power.rank, power.value),
        ]),
      ]);
    }
    return el('section', { class: 'g-team', 'data-ticket': o.ticket, 'aria-label': 'だれがどの区間を走るか' }, [
      o.title ? el('h2', {}, [o.title, el('small', { text: '予想＝区間順位の目安' })]) : null,
      el('div', { class: 'g-head', 'aria-hidden': 'true' }, view.members[0].abilities.map(function (a) { return text(null, a.label); }).concat(text('g-head-value', '総合力'))),
    ].concat(o.rows.map(row), el('p', { class: 'g-foot', text: (o.title ? '' : '予想＝区間順位の目安。') + '総合力＝色つきの能力だけで計算した、その区間での強さ' })));
  }
  // 区間ごとの力 [{ rank, value } × 8] → いちばん向く区間のもの（best は区間の番号）
  function bestOf(fits) {
    return fits.map(function (f, i) { return { best: i + 1, rank: f.rank, value: f.value }; }).reduce(function (a, b) { return b.value > a.value ? b : a; });
  }
  // その局面での、その人の、その区間の力（控えは、いちばん向く区間。もう決まっていれば x.best の区間）
  function powerIn(view, x) {
    var grid = view.phase === 'recruit' ? view.recruit.grid.members : view.phase === 'review' ? Dopa.advice.memberGrid(ui.app.state.members, []) : view.train.grid;
    var fits = find(grid, 'memberId', x.memberId).now;
    var no = x.no || x.best;
    return no ? { rank: fits[no - 1].rank, value: fits[no - 1].value } : bestOf(fits);
  }
  // 並び（id × 8）→ 一覧の行（1〜8区と控え）。卒業した人の区間は、空き
  function rowsOf(view, lineup) {
    var rows = lineup.map(function (id, i) { return { no: i + 1, memberId: find(view.members, 'id', id) ? id : null }; });
    return rows.concat(view.members.filter(function (m) { return lineup.indexOf(m.id) < 0; }).map(function (m) { return { no: null, memberId: m.id }; }))
      .map(function (x) { return x.memberId ? Object.assign(x, powerIn(view, x)) : x; });
  }

  // ---- いつもの並び：次に変わるときまで保つ。変わるときは、ポップアップで見せてから変える ----

  var usual = null; // id × 8。まだ決めていなければ null
  var KEPT = 'dopaekiden.simple.lineup'; // 春の並び（契約の保存は春だけなので、そのときの並びを一緒に残す）
  function keepSpring(year) {
    if (ui.params.guarded) return;
    try { globalThis.localStorage.setItem(KEPT, JSON.stringify({ year: year, lineup: usual, tickets: { rare: wallet.rare, super: wallet.super } })); } catch (e) { /* 書けない端末では、続きからのときに組み直す */ }
  }
  // その年の春に残したもの。なければ null（形がおかしい所は、読む側で捨てる）
  function keptSpring(year) {
    try {
      var kept = JSON.parse(globalThis.localStorage.getItem(KEPT));
      return kept && kept.year === year ? kept : null;
    } catch (e) { return null; }
  }
  // いまの並び。契約の始まりと、続きからのときだけ、ここで決まる
  function lineupOf(view) {
    if (!usual) {
      var kept = keptSpring(view.year);
      usual = kept && Array.isArray(kept.lineup) && kept.lineup.length === 8 ? kept.lineup : policy.settle(view, null, false);
    }
    return usual;
  }

  // ---- ガチャ券：新入生ガチャと練習ガチャで共用。もらうのは、毎年の春（policy.award） ----

  var KINDS = ['normal', 'rare', 'super'];
  var wallet = null; // { year: どの春の分までもらったか, rare, super }
  function labelOf(kind) { return kind === 'normal' ? '通常' : policy.tickets[kind].label; }
  function awardOf(view) { return policy.award(view.history[view.history.length - 1] || null, view.money.sponsors); }
  // 春に着いたら、その年の分を足す。続きからのときは、その春に残した枚数（もらったあとの数）から
  function receive(view) {
    if (!wallet) {
      var kept = keptSpring(view.year);
      var t = kept && kept.tickets;
      if (t && Number.isInteger(t.rare) && Number.isInteger(t.super) && t.rare >= 0 && t.super >= 0) { wallet = { year: view.year, rare: t.rare, super: t.super }; return; }
      wallet = { year: 0, rare: 0, super: 0 }; // はじめての春と、券のなかった版の続き
    }
    if (wallet.year === view.year) return;
    var got = awardOf(view);
    var had = { rare: wallet.rare, super: wallet.super };
    got.forEach(function (a) { wallet[a.kind] += a.n; });
    wallet.year = view.year;
    if (got.length) pop = getPop(got, had);
  }
  function ticketName(kind) { return labelOf(kind) + '券'; }
  // 「○○で △△券ゲット！」：何で、どの券をもらったか。下に、手持ちがいくつ増えたか
  function getPop(got, had) {
    var best = got.some(function (a) { return a.kind === 'super'; }) ? 'super' : 'rare';
    return {
      kind: best, title: 'ガチャ券ゲット！', lead: '新入生ガチャと練習ガチャで使える', button: 'OK',
      rows: got.map(function (a) {
        return el('li', {}, [el('span', { class: 'g-get-from' }, [el('b', { text: a.from }), 'で']), el('strong', { class: 'g-ticket', 'data-kind': a.kind, text: ticketName(a.kind) + (a.n > 1 ? ' ×' + a.n : '') })]);
      }),
      foot: el('p', { class: 'g-get-have' }, [text(null, '手持ち')].concat(['rare', 'super'].map(function (k) {
        var up = wallet[k] > had[k];
        return el('span', { 'data-up': up, 'data-nowrap': true }, [labelOf(k) + ' ', up ? had[k] + '→' : null, el('b', { text: wallet[k] + '枚' })]);
      }))),
      done: function () { pop = null; ui.redraw(); },
    };
  }
  // ガチャの画面に出す、もらい方（policy.award の順位の分。スポンサーの分は、もらったときに出る）
  var HOW = 'シード権でレア券、' + Dopa.config.money.topRank + '位以内でスーパー券';
  function pay(kind) { if (kind !== 'normal') wallet[kind] -= 1; }
  // 引くボタン3つ。押したら、そのまま引く。下の大きいのが通常（同じ所を続けて押しても、券は減らない）、上の2つが券で引く。
  // when：'recruit' か 'train'。title：何を引くか。onpull(event, kind)
  function puller(when, title, hint, onpull) {
    var have = wallet || { rare: 0, super: 0 };
    function button(kind) {
      var n = have[kind];
      var words = kind === 'normal' ? policy.plainSay[when] : policy.tickets[kind][when].say;
      var b = parts.button({
        key: kind === 'normal' ? 'go' : 'ticket-' + kind, primary: kind === 'normal', disabled: kind !== 'normal' && !n,
        onclick: function (event) {
          if (ui.tapGuard.blocks(event)) return;
          sound.play('pull', kind);
          onpull(event, kind);
        },
        label: [el('b', { text: labelOf(kind) + 'で引く' }), kind === 'normal' ? null : el('i', { text: n ? '券 ' + n + '枚' : '券がない' }), el('small', { text: words.join('・') })],
      });
      b.className += ' g-pull';
      b.setAttribute('data-kind', kind);
      return b;
    }
    return el('div', { class: 'g-pulls' }, [el('p', { class: 'g-pulls-title' }, [el('b', { text: title }), hint ? el('small', { text: hint }) : null]), el('p', { class: 'g-pulls-how', text: HOW }), button('rare'), button('super'), button('normal')]);
  }
  function gachaName(kind, base) { return kind === 'normal' ? base : labelOf(kind) + base; }

  var pop = null; // 出ているポップアップ：{ title, lead, rows, button, done(event)、券をもらったときだけ kind と foot }
  var moved = {}; // 直前のポップアップで動いた人（一覧で光らせる）
  // from から to へ、動く人 → [{ m, from, to }]（行き先の区間の順、控えに回る人は後ろ。null は控え）
  function movesOf(view, from, to) {
    function at(lineup, id) { var i = lineup.indexOf(id); return i < 0 ? null : i + 1; }
    return view.members.map(function (m) { return { m: m, from: at(from, m.id), to: at(to, m.id) }; })
      .filter(function (x) { return x.from !== x.to; })
      .sort(function (a, b) { return (a.to || 9) - (b.to || 9) || a.from - b.from; });
  }
  function spot(no) { return no ? no + '区' : '控え'; }
  // fresh：いま入ったばかりの人（1年生）は、「控え→」を付けない
  function moveRow(view, x, fresh) {
    return el('li', { 'data-to': x.to ? 'run' : 'rest' }, [
      ui.face(x.m.face, FACE, view.school.color),
      el('span', { class: 'g-move-who' }, [text(null, x.m.grade + '年の'), el('b', { 'data-name': true, text: ui.surname(x.m.name) }), text(null, 'が')]),
      el('span', { class: 'g-move-to' }, [x.from || !fresh || !x.m.isNew ? text(null, spot(x.from)) : null, x.from || !fresh || !x.m.isNew ? el('i', { text: '→' }) : null, el('strong', { text: spot(x.to) })]),
    ]);
  }
  function ask(view, o) {
    var moves = movesOf(view, o.from, o.to);
    if (!moves.length) return false;
    pop = { title: o.title, lead: o.lead, rows: moves.map(function (x) { return moveRow(view, x, o.fresh); }), button: o.button, done: function (event) {
      pop = null;
      moved = {};
      moves.forEach(function (x) { moved[x.m.id] = true; });
      o.done(event);
    } };
    return true;
  }
  // ガチャのあと：並びが変わるなら、ポップアップを用意する（演出が終わってから出る）
  function settle(view, ready, fresh) {
    var from = lineupOf(view);
    var to = policy.settle(view, from, ready);
    moved = {};
    var hurt = from.map(function (id) { return find(view.members, 'id', id); }).filter(function (m) { return ready && m && !m.canRun; })[0];
    var left = from.filter(function (id) { return !find(view.members, 'id', id); }).length;
    ask(view, {
      from: from, to: to, fresh: fresh, title: '区間が変わりました',
      lead: hurt ? ui.surname(hurt.name) + 'が故障で走れない' : left ? '卒業で空いた' + left + 'つの区間が埋まった' : '伸びに合わせて、いちばん速い並びになった',
      button: 'OK', done: function () { usual = to; ui.redraw(); },
    });
  }
  function popSheet() {
    return pop && { pop: pop, title: pop.title };
  }
  // 板の代わりに、まん中に出す（後ろを押せなくするところまで、板と同じ）
  var attach = ui.sheet.attach;
  ui.sheet.attach = function (root, o) {
    if (!o.pop) return attach(root, o);
    var done = parts.button({ label: o.pop.button, key: 'sheet-close', primary: true, onclick: function (event) { o.pop.done(event); ui.tapGuard.start(); } });
    Array.prototype.forEach.call(root.children, function (n) { n.setAttribute('inert', ''); });
    root.insertBefore(el('div', { class: 'screen sheet-back g-pop-back' }, [
      el('div', { class: 'g-pop', 'data-get': o.pop.kind, role: 'dialog', 'aria-modal': 'true', 'aria-label': o.title }, [
        el('h2', { text: o.title }),
        el('p', { class: 'g-pop-lead', text: o.pop.lead }),
        el('ul', { class: o.pop.kind ? 'g-gets' : 'g-moves scroll' }, o.pop.rows),
        o.pop.foot,
        done,
      ]),
    ]), root.firstChild);
  };

  // ---- 春：新入生ガチャ ----

  var UNSAVED = 'この端末では保存できません。遊べますが、閉じると消えます';
  function back() { return parts.cardBack(); }
  // 春に引いた結果（素質を見せて、春の練習を引くまで）：{ year, before: 練習の前の view, opened: 3人の素質 }
  var spring = null;

  function drawRookies(event, kind) {
    pay(kind);
    ui.app.state = policy.scout(ui.app.state, kind);
    ui.step({ type: 'recruit', picks: policy.recruits(ui.view(), function (p) { return Dopa.engine.recruitBoard(ui.app.state, p); }) });
    var before = ui.view();
    settle(before, false, true);
    // 素質は、最初の練習で開く。だから、練習を試しに回して、開いた素質だけを先に見せる（結果は捨てる。練習は、次のタップで券を選んで引く。素質は券で変わらない）
    var tried = Dopa.engine.apply(ui.app.state, policy.train(before)).events;
    var opened = tried.filter(function (e) { return e.type === 'opened'; });
    spring = { year: before.year, kind: kind, before: before, opened: opened, reveal: revealOf(opened.map(function (x) { return { id: x.memberId, tier: RARE[x.pace.key], weight: ORDER.indexOf(RARE[x.pace.key]) }; }), 3, true) };
    playOrShow(event, before, [{ type: 'meet' }]);
    cheerQuietly(spring.reveal);
  }

  ui.registerScreen('recruit', Object.assign({}, screenOf('recruit'), {
    render: function () {
      var view = ui.view();
      moved = {};
      lineupOf(view);
      receive(view);
      keepSpring(view.year);
      var backs = [];
      while (backs.length < view.recruit.pick) backs.push(el('div', { class: 'g-card', 'aria-hidden': 'true' }, [back()]));
      return parts.screen({
        name: 'recruit', scroll: true, head: parts.hud(view),
        body: [
          parts.ask('新入生ガチャ', view.recruit.pick + '人が入部'),
          el('div', { class: 'g-cards', 'data-kind': 'wait' }, backs),
          team(view, { rows: rowsOf(view, usual), title: 'だれがどの区間を走るか' }),
          ui.app.unsaved ? parts.notice(UNSAVED) : null,
          el('div', { class: 'leave' }, [parts.link('タイトルへ', 'title', function () { ui.toTitle(); })]),
        ],
        foot: [puller('recruit', '新入生ガチャ', null, drawRookies)],
      });
    },
    sheet: popSheet,
  }));

  // ---- 練習（と、素質が開くところ） ----

  // 素質の、ガチャとしてのレア度（見せ方だけ。強さはエンジンのまま）
  var RARE = { genius: 'dopa', late: 'super', early: 'rare', normal: null, lazy: 'miss' };
  var RARE_LABEL = { dopa: 'ドパ級', super: '激レア', rare: 'レア', miss: 'はずれ' };
  var ORDER = ['miss', null, 'rare', 'super', 'dopa']; // 弱いほうから
  // めくる順：当たりでない人が先、当たりの人は最後（いちばんよい人が、いちばん後）。people：[{ id, tier, weight }]
  // 画面いっぱいに出すのは、dopa なら most 人まで、dopa がいなければ super の1人だけ（いつも派手だと、当たりが目立たない）。ほかは、続けてめくる中で
  // → { first: [id], hits: [{ id, tier }], best: いちばんよい当たり（なければ null） }。見せ方だけ：結果は、もう決まっている
  function revealOf(people, most, sorted) {
    function up(a, b) { return a.weight - b.weight; }
    function of(tier) { return people.filter(function (p) { return p.tier === tier; }).sort(up); }
    var hits = of('dopa').slice(-most);
    if (!hits.length) hits = of('super').slice(-1);
    var first = people.filter(function (p) { return hits.indexOf(p) < 0; });
    if (sorted) first.sort(up);
    return { first: first.map(function (p) { return p.id; }), hits: hits, best: hits.length ? hits[hits.length - 1].tier : null };
  }
  // 演出のその段で、もうめくれている人 → { ids: { id: true }, newest: いまめくれた人 }。演出でなければ null（全員）
  function turnedBy(reveal, cue) {
    if (!cue) return null;
    var order = cue.name === 'spin' ? [] : cue.name === 'hit' ? reveal.first.concat(reveal.hits.slice(0, cue.step + 1).map(function (h) { return h.id; })) : reveal.first.slice(0, cue.step + 1);
    var ids = {};
    order.forEach(function (id) { ids[id] = true; });
    return { ids: ids, newest: order[order.length - 1] };
  }
  // まだめくれていない人が、当たりか（ふちの色で、先に分かる）
  function hintOf(reveal, id) {
    var hit = find(reveal.hits, 'id', id);
    return hit ? hit.tier : null;
  }
  // 段の長さを、引いた結果に合わせる → 通る段
  function pace(reveal, beat) {
    steps[beat] = reveal.first.length;
    steps.hit = reveal.hits.length;
    ms.train.spin = DRAW.spin[reveal.best || 'none'];
    ms.train[beat] = DRAW[beat] * reveal.first.length;
    ms.train.hit = (DRAW.hit[reveal.best] || 0) * reveal.hits.length;
    return ['spin'].concat(reveal.first.length ? beat : [], reveal.hits.length ? 'hit' : []);
  }
  // 動きを減らす設定では、画面いっぱいの演出の代わりに、当たりの音だけ
  function cheerQuietly(reveal) { if (calm() && reveal.best) sound.play('hit', { tier: reveal.best, i: 0 }); }

  function many(n, make) { var list = []; while (list.length < n) list.push(make(list.length)); return list; }
  function stage(o, children) {
    return el('div', { class: 'g-stage', 'data-part': o.part, 'data-kind': o.kind, 'data-best': o.best, 'aria-hidden': 'true', style: '--spin: ' + ms.train.spin + 'ms' }, [
      el('div', { class: 'g-stage-box' }, children), el('p', { class: 'g-stage-skip', text: ui.motion.skipLabel }),
    ]);
  }
  // 札の輪が回る。終わりぎわに、当たりなら後ろが金か虹に光る（当たりがないときは光らない）
  function spinStage(kind, reveal) {
    return stage({ part: 'spin', kind: kind, best: reveal.best }, [
      el('div', { class: 'g-aura' }),
      el('div', { class: 'g-ring' }, many(8, function (n) { return el('i', { style: '--n: ' + n }); })),
      el('p', { class: 'g-stage-word' }, [el('span', { text: gachaName(kind, 'ガチャ') }), reveal.best ? el('b', { text: reveal.best === 'dopa' ? 'これは…！？' : 'きた…！' }) : null]),
    ]);
  }
  // 当たりの1人。o：{ tier, rank（上の小さい字）, word（大きい字）, m, school, lines }
  function hitStage(kind, o) {
    return stage({ part: 'hit', kind: kind, best: o.tier }, [
      el('div', { class: 'g-rays' }),
      el('div', { class: 'g-confetti' }, many(o.tier === 'dopa' ? 36 : 16, function (n) { return el('i', { style: '--n: ' + n + '; --x: ' + (n * 61 + 7) % 100 + '; --c: ' + n % 5 }); })),
      el('p', { class: 'g-hit-rank', text: o.rank }),
      el('p', { class: 'g-hit-word', 'data-text': o.word, text: o.word }),
      el('div', { class: 'g-hit-face' }, [ui.face(o.m.face, 104, o.school.color)]),
      el('p', { class: 'g-hit-name' }, [text(null, o.m.grade + '年 '), el('b', { 'data-name': true, text: ui.surname(o.m.name) })]),
      el('p', { class: 'g-hit-lines' }, o.lines),
    ]);
  }
  function stageOf(view, cue) {
    var meet = meeting(view);
    var from = meet ? spring : shown;
    if (cue.name === 'spin') return spinStage(from.kind, from.reveal);
    if (cue.name !== 'hit') return null;
    var hit = from.reveal.hits[cue.step];
    if (meet) {
      var rookie = find(spring.before.members, 'id', hit.id);
      var best = bestOf(find(spring.before.train.grid, 'memberId', hit.id).now);
      var pace_ = find(spring.opened, 'memberId', hit.id).pace;
      return hitStage(from.kind, { tier: hit.tier, rank: RARE_LABEL[hit.tier], word: pace_.label, m: rookie, school: view.school, lines: [text(null, best.best + '区なら '), parts.rank(best.rank, best.value)] });
    }
    var now = find(view.members, 'id', hit.id);
    var row = find(rowsOf(view, usual), 'memberId', hit.id);
    var was = powerIn(shown.view, row);
    var up = topGain(view, hit.id);
    return hitStage(from.kind, {
      tier: hit.tier, rank: hit.tier === 'dopa' ? 'ドパ級の伸び' : '大当たり', word: hit.tier === 'dopa' ? '特大！' : '大化け！', m: now, school: view.school,
      lines: [text('g-hit-gain', up.label + ' +' + up.gain), text(null, '総合力 ' + was.value + '→' + row.value)],
    });
  }
  // 練習で、いちばん伸びた能力
  function topGain(view, id) {
    var old = find(shown.view.members, 'id', id);
    return find(view.members, 'id', id).abilities.map(function (a, n) { return { label: a.label, gain: a.value - old.abilities[n].value }; }).reduce(function (a, b) { return b.gain > a.gain ? b : a; });
  }
  function tierOf(gain) {
    var tier = GROWN.filter(function (g) { return gain >= g[0]; })[0];
    return tier ? tier[1] : null;
  }

  function opened(view, list, reveal, cue) {
    var turned = turnedBy(reveal, cue);
    return el('div', { class: 'g-cards', 'data-kind': 'open' }, list.map(function (x) {
      if (turned && !turned.ids[x.memberId]) return el('div', { class: 'g-card', 'aria-hidden': 'true', 'data-hint': cue.name === 'spin' ? null : hintOf(reveal, x.memberId) }, [back()]);
      var m = find(view.members, 'id', x.memberId);
      var rare = RARE[x.pace.key];
      var best = bestOf(find(view.train.grid, 'memberId', m.id).now);
      return el('div', { class: 'g-card', 'data-rare': rare, 'data-new': !!turned && turned.newest === x.memberId }, [
        el('span', { class: 'g-rare', text: RARE_LABEL[rare] || 'ふつう' }),
        ui.face(m.face, 38, view.school.color),
        el('p', { class: 'g-name' }, [el('span', { 'data-name': true, text: ui.surname(m.name) })]),
        el('p', { class: 'g-talent', 'data-long': x.pace.label.length > 2, text: x.pace.label }),
        el('p', { class: 'g-power' }, [el('small', { text: best.best + '区なら ' }), parts.rank(best.rank, best.value)]),
      ]);
    }));
  }
  var shown = null; // 直前の練習の前：{ year, index, view }
  var SEASON = ['春', '夏', '秋'];
  var SEASON_KEY = ['spring', 'summer', 'autumn'];
  // いま何回目の練習か：春 → 夏 → 秋。now：いまの季節（0から）
  function seasonSteps(now) {
    return el('p', { class: 'g-seasons', 'aria-label': '練習は、春・夏・秋の3回' }, SEASON.map(function (t, i) { return el('span', { 'data-season': SEASON_KEY[i], 'data-now': i === now, 'data-past': i < now, text: t }); }));
  }
  // 練習ガチャを引く画面の前に、季節を1枚見せる。押すと、すぐ引く画面へ
  function seasonCard(view, i, camp) {
    var note = [ '新しいチームで、走り込む', camp ? '合宿。いちばん伸びる季節' : '暑さの中で、走り込む', (view.exempt ? '本番' : '予選会') + 'まで、最後の練習'][i];
    var bits = [];
    while (bits.length < 14) bits.push(el('i', { style: '--n: ' + bits.length + '; --x: ' + (bits.length * 37 + 9) % 100 }));
    return el('section', { class: 'g-season', 'data-season': SEASON_KEY[i] }, [
      el('div', { class: 'g-season-art', 'aria-hidden': 'true' }, bits),
      seasonSteps(i),
      el('p', { class: 'g-season-name' }, [el('strong', { text: SEASON[i] }), text(null, 'の練習')]),
      el('p', { class: 'g-season-note', text: note }),
    ]);
  }

  function spin(event, kind) {
    var view = ui.view();
    pay(kind);
    spring = null;
    ready = null;
    shown = { year: view.year, index: view.train.index, view: view, kind: kind };
    var action = policy.train(view);
    var events = policy.boost(kind, function () { return ui.step(action); });
    var after = ui.view();
    shown.reveal = revealOf(rowsOf(after, usual).filter(function (x) { return x.memberId; }).map(function (x) {
      var gain = topGain(after, x.memberId).gain;
      var hurt = after.train.last.injured.some(function (y) { return y.memberId === x.memberId; }); // 故障した人は、伸びても、祝わない
      return { id: x.memberId, tier: hurt ? null : tierOf(gain), weight: gain };
    }), 2);
    settle(after, after.train.done, false);
    playOrShow(event, view, events);
    cheerQuietly(shown.reveal);
  }

  // 次の練習へ：季節の1枚 → 練習ガチャを引く画面。季節の1枚を押したときも、演出の土台が連打よけを始めるので、その押しでガチャは引かれない
  var ready = null; // 引く画面まで来ている練習：{ year, index }（まだなら null）
  function goTraining(event) {
    var view = ui.view();
    ready = { year: view.year, index: view.train.index };
    playOrShow(event, view, [{ type: 'season' }]);
  }
  function isReady(view) { return !!ready && !view.train.done && ready.year === view.year && ready.index === view.train.index; }

  function goRace(event) {
    ui.step({ type: 'next' });
    var view = ui.view();
    if (view.phase !== 'entry') return playOrShow(event, view, ui.step({ type: 'qualify' }));
    today = { year: view.year, forecast: view.entry.forecast, fits: view.entry.fits, plans: {}, looks: {} };
    ui.showState();
  }

  var train = screenOf('train');
  var steps = {}; // 段の数（pace が、引くたびに決める）
  function isCamp(view) { return view.train.index === 2 && ['cross', 'altitude', 'abroad'].indexOf(policy.train(view).place) >= 0; }
  function talentsOf(o) { return o.opened.reduce(function (map, x) { map[x.memberId] = x.pace; return map; }, {}); }
  function meeting(view) { return !!spring && spring.year === view.year; }
  ui.registerScreen('train', Object.assign({}, train, {
    render: function (local, cue) {
      var view = ui.view();
      var last = view.train.last;
      if (!meeting(view) && !(last && shown && shown.year === view.year && shown.index === last.index)) return train.render(local, cue); // 画面だけを直に開いたとき（遊びの中では通らない）
      if (during(cue, 'season')) {
        var card = parts.screen({
          name: 'train', head: parts.hud(view), body: [seasonCard(view, view.train.index - 1, isCamp(view))],
          foot: [parts.button({ label: ui.motion.skipLabel, key: 'go', primary: true, onclick: goTraining })],
        });
        card.className += ' g-season-screen';
        return card;
      }
      if (!cue && isReady(view)) { // 引く画面：いまの力の一覧と、引くボタン3つ
        var at = view.train.index - 1;
        var pull = parts.screen({
          name: 'train', scroll: true, head: parts.hud(view),
          body: [
            seasonSteps(at),
            parts.ask(SEASON[at] + 'の練習ガチャ', view.qualifyChance === null ? null : '予選会の突破 ' + view.qualifyChance + '%'),
            team(view, { rows: rowsOf(view, usual), talents: meeting(view) ? talentsOf(spring) : null, title: 'だれがどの区間を走るか' }),
          ],
          foot: [puller('train', '引くと、全員が伸びる', isCamp(view) ? '合宿。いちばん伸びる季節' : null, spin)],
        });
        pull.querySelector('.body').className += ' g-body';
        pull.setAttribute('data-season', SEASON_KEY[at]);
        return pull;
      }
      var body;
      var label;
      var onclick = goTraining;
      var now = 0; // 画面の色になる季節
      if (meeting(view)) {
        var before = spring.before;
        body = [
          parts.ask(cue ? '素質は…？' : '3人が入部！', spring.kind === 'normal' ? (cue ? null : '素質が開いた') : gachaName(spring.kind, 'ガチャ')),
          cue ? null : seasonSteps(0),
          opened(before, spring.opened, spring.reveal, cue),
          team(before, { rows: rowsOf(before, usual), talents: cue ? null : talentsOf(spring), isNew: true, moved: cue ? null : moved, title: 'だれがどの区間を走るか' }),
        ];
        view = before;
        label = '春の練習へ';
      } else {
        var before_ = shown.view;
        now = last.index - 1;
        body = [
          seasonSteps(now),
          parts.ask(SEASON[last.index - 1] + 'の' + gachaName(shown.kind, '練習ガチャ'), cue || view.qualifyChance === null ? null : '予選会の突破 ' + view.qualifyChance + '%'),
          team(view, { rows: rowsOf(view, usual), moved: moved, ticket: shown.kind === 'normal' ? null : shown.kind, title: 'だれがどの区間を走るか', grown: { before: before_, last: last, turned: turnedBy(shown.reveal, cue), reveal: shown.reveal, live: !!cue } }),
        ];
        if (cue) view = Object.assign({}, view, { season: before_.season });
        if (!cue && last.index === Dopa.config.train.count) {
          label = view.exempt ? '本番へ' : '予選会に挑む';
          onclick = goRace;
        } else if (!cue) label = SEASON[last.index] + 'の練習へ';
      }
      var root = parts.screen({ name: 'train', scroll: true, head: parts.hud(view), body: body, foot: [parts.button({ label: cue ? ui.motion.skipLabel : label, key: 'go', primary: true, onclick: onclick })] });
      root.querySelector('.body').className += ' g-body';
      root.setAttribute('data-season', SEASON_KEY[now]);
      var show = cue && stageOf(ui.view(), cue);
      if (show) root.appendChild(show);
      return root;
    },
    sheet: popSheet,
    beats: function (cue) {
      return cue.find('meet') ? pace(spring.reveal, 'open') : cue.find('season') ? ['season'] : cue.find('reelStopped') ? pace(shown.reveal, 'grow') : [];
    },
    steps: steps,
  }));

  // ---- 予選会：回すのは、練習のあとの1タップ。突破したら、そのまま本番へ ----

  var qualifier = screenOf('qualifier');
  ui.registerScreen('qualifier', Object.assign({}, qualifier, {
    render: function (local, cue) {
      var root = qualifier.render(local, cue);
      var q = ui.view().qualifier;
      return !cue && q.done && q.result.passed ? setButton(root, { label: '本番へ', onclick: goRace }) : root;
    },
  }));

  // ---- 本番の並び：1日目の前に、天気予報を見て、おすすめの並びから決める（8区間まとめて）。2日目の前に、まだ走っていない人と控えだけで決め直す。どちらも、天候が決まる前 ----

  // 今年の大会：{ year, forecast: 2日ぶんの予報, fits: 部員の id → 区間ごとの力, plans: { all, back: 選んだ案 } }
  var today = null;
  var DAY = { out: '1日目', back: '2日目' };
  var PLAN = { usual: 'いつもの並び', sky: '予報に合わせる', burst: '本番力に賭ける' };

  function daySections(leg) { return Dopa.config.race.sections.filter(function (s) { return leg === 'all' || s.leg === leg; }); }
  // 2日目の並びを、まだ選んでいないか
  function deciding(view) {
    var r = view.race;
    return !!today && today.year === view.year && !r.done && !today.plans.back && find(r.sections, 'no', r.next).leg === 'back';
  }
  function signed(sec) { return ui.diff(Math.round(sec) || 0); }
  // 天気予報：行が日、列が天候。いちばん確率の高いものを濃く。targets：並びを合わせている天候 { 日: 天候 }（なければ null）
  function forecastTable(legs, targets) {
    var kinds = Dopa.config.race.weathers.filter(function (w) { return legs.some(function (l) { return find(today.forecast[l].odds, 'key', w.key); }); });
    var cols = 'grid-template-columns: 64px repeat(' + kinds.length + ', minmax(0, 1fr))';
    return el('section', { class: 'g-sky', 'aria-label': '天気予報' }, [
      el('p', { class: 'g-sky-row', style: cols }, [el('b', { text: '天気予報' })].concat(kinds.map(function (w) { return text(null, w.label); }))),
    ].concat(legs.map(function (l) {
      var odds = today.forecast[l].odds;
      var top = Math.max.apply(null, odds.map(function (o) { return o.percent; }));
      return el('p', { class: 'g-sky-row', style: cols }, [text(null, DAY[l])].concat(kinds.map(function (w) {
        var o = find(odds, 'key', w.key);
        return el('strong', { 'data-top': !!o && o.percent === top, 'data-target': !!targets && targets[l].key === w.key, 'data-nowrap': true, text: o ? o.percent + '%' : '—' });
      })));
    })));
  }
  function plansOf(view, leg, lineup) {
    return policy.plans(view, lineup, { leg: leg, forecast: today.forecast, rng: policy.rngOf(ui.app.state.seed, view.year, leg), chosen: today.plans.all ? today.plans.all.key : null });
  }
  function fitRow(plan, no) {
    var f = today.fits[plan.lineup[no - 1]][no - 1];
    return { no: no, memberId: plan.lineup[no - 1], rank: f.rank, value: f.value };
  }

  // 見込み（policy.prospect）。その日の前に、1回だけ数える
  function lookAhead(view, leg, plans) {
    if (!today.looks[leg]) {
      var seed = ui.app.state.seed;
      today.looks[leg] = policy.prospect(view, plans, {
        leg: leg, forecast: today.forecast, rng: Dopa.rng.stream(seed, 'simple-odds', view.year, leg), rivals: policy.rivalsOf(seed, view.year), standings: leg === 'back' ? view.race.standings : null,
      });
    }
    return today.looks[leg];
  }
  // 下馬評（1日目の前）か、いまの順位（2日目の前）：上位の2校と、自分の前後と、シード権の境目。5校。秒は、自分との差
  function rivalsStrip(view, leg, teams) {
    var me = teams.filter(function (t) { return t.isMine; })[0].rank;
    var goal = Dopa.config.race.seedRank;
    var picks = [];
    [me, 1, 2, me <= goal ? goal + 1 : goal, me - 1, me + 1, 3, 4, 5].forEach(function (rank) { if (rank >= 1 && rank <= teams.length && picks.length < 5 && picks.indexOf(rank) < 0) picks.push(rank); });
    picks.sort(function (a, b) { return a - b; });
    return el('section', { class: 'g-field', 'aria-label': leg === 'all' ? '下馬評' : '1日目を終えた順位' }, [
      el('p', { class: 'g-field-title' }, [el('b', { text: leg === 'all' ? '下馬評（予想順位）' : '1日目を終えて' }), text(null, '差は自分から。' + goal + '位までシード権')]),
      el('div', { class: 'g-field-row' }, picks.map(function (rank) {
        var t = teams[rank - 1];
        return el('p', { 'data-mine': t.isMine, 'data-out': rank > goal }, [
          el('strong', { text: rank + '位' }), el('span', { 'data-name': true, text: ui.raceShortName(t.isMine ? view.school.name : t.name) }),
          text('g-field-gap', t.isMine ? '自分' : signed(t.gapSec)),
        ]);
      })),
    ]);
  }
  function percent(p) { return p > 0 && p < 0.01 ? '1%未満' : Math.round(p * 100) + '%'; }

  // おすすめを押したとき、変わる区間が、上から順にかしゃかしゃと入れ替わる。{ step: いま何コマ目, at: { 区間: 何コマ目で止まるか }, end }
  var TICK = 75;
  var SPIN = 4; // いちばん上の区間が止まるまでのコマ数
  var mixer = null;
  function mix(local, from, to) {
    clearTimeout(mixer);
    var at = {};
    var n = 0;
    to.forEach(function (id, i) { if (id !== from[i]) { at[i + 1] = SPIN + n; n += 1; } });
    local.mix = n && !calm() ? { step: 0, at: at, end: SPIN + n } : null;
    function tick() {
      mixer = setTimeout(function () {
        if (ui.app.local !== local || !local.mix) return;
        local.mix.step += 1;
        if (local.mix.step >= local.mix.end) local.mix = null;
        ui.redraw();
        if (local.mix) tick();
      }, TICK);
    }
    if (local.mix) tick();
  }

  // leg：'all'（1日目の前）か 'back'（2日目の前）。lineup：いまの並び。onchoose(plan, event)
  function planScreen(view, local, leg, lineup, onchoose) {
    var plans = plansOf(view, leg, lineup);
    var plan = find(plans, 'key', local.plan || (leg === 'back' ? today.plans.all.key : 'usual'));
    var legs = leg === 'all' ? ['out', 'back'] : ['back'];
    var turning = local.mix;
    var ahead = lookAhead(view, leg, plans);
    function chanceOf(p) { return ahead.plans[plans.indexOf(p)]; }
    function nameOf(p) { return p.key === 'usual' && leg === 'back' ? 'いまの並び' : PLAN[p.key]; }
    function option(p) {
      var c = chanceOf(p);
      return el('button', {
        type: 'button', class: 'g-plan', 'data-key': 'plan-' + p.key, 'data-plan': p.key, 'aria-pressed': String(p === plan),
        onclick: function (event) {
          if (p === plan || ui.tapGuard.blocks(event)) return;
          local.plan = p.key;
          mix(local, plan.lineup, p.lineup);
          ui.redraw();
        },
      }, [el('b', { text: nameOf(p) }), el('small', {}, ['ふつう ', el('strong', { text: c.usual + '位' })]), el('small', {}, ['大当たり ', el('strong', { text: c.great + '位' })])]);
    }
    function say(p) {
      return '優勝 ' + percent(chanceOf(p).win) + '・シード権 ' + percent(chanceOf(p).seed) + (p.key !== 'usual' && !movesOf(view, lineup, p.lineup).length ? '（並びは同じ）' : '');
    }
    var moves = movesOf(view, lineup, plan.lineup);
    var tags = {};
    var framed = {};
    moves.forEach(function (x) {
      tags[x.m.id] = { tone: x.to ? 'good' : 'bad', text: spot(x.from) + '→' + spot(x.to) };
      framed[x.m.id] = true;
    });
    var people = view.members.filter(function (m) { return m.canRun; });
    var rows = daySections(leg).map(function (s, i) {
      if (turning && turning.at[s.no] > turning.step) { // まだ回っている区間：候補の人が、次々に出る
        var m = people[(turning.step * 5 + i * 3) % people.length];
        var f = today.fits[m.id][s.no - 1];
        return { no: s.no, memberId: m.id, rank: f.rank, value: f.value, spin: true };
      }
      var x = fitRow(plan, s.no);
      var id = plan.lineup[s.no - 1];
      var like = find(view.members, 'id', id).like;
      return Object.assign(x, {
        change: x.value - fitRow({ lineup: lineup }, s.no).value,
        lit: plan.key === 'sky' && !!like && like.key === plan.targets[s.leg].key,
        landed: !!turning && turning.at[s.no] === turning.step,
      });
    });
    if (!turning) rows = rows.concat(moves.filter(function (x) { return !x.to; }).map(function (x) { return Object.assign({ no: null, memberId: x.m.id }, bestOf(today.fits[x.m.id])); }));
    return parts.screen({
      name: 'entry', scroll: true, head: parts.hud(view),
      body: [
        leg === 'back' ? parts.ask('2日目の並びを決める', '往路 ' + view.race.rank + '位') : null,
        forecastTable(legs, plan.key === 'sky' ? plan.targets : null),
        rivalsStrip(view, leg, ahead.teams),
        el('section', { class: 'g-plans', 'aria-label': 'おすすめの並び' }, [
          el('div', { class: 'g-plan-row' }, plans.map(option)),
          el('p', { class: 'g-say', 'data-plan': plan.key, text: say(plan) }),
        ]),
        team(view, { rows: rows, title: null, tags: turning ? null : tags, moved: turning ? null : framed, mark: plan.burst ? 'nerve' : null }),
      ],
      foot: [parts.button({ label: 'この並びに決定', key: 'go', primary: true, onclick: function (event) {
        if (local.mix) { // 回っている途中の押しは、止めて見せるだけ
          local.mix = null;
          return ui.redraw();
        }
        sound.play('decide');
        onchoose(plan, event);
      } })],
    });
  }

  ui.registerScreen('entry', {
    render: function (local) {
      var view = ui.view();
      if (!today || today.year !== view.year) today = { year: view.year, forecast: view.entry.forecast, fits: view.entry.fits, plans: {}, looks: {} };
      var root = planScreen(view, local, 'all', lineupOf(view), function (plan, event) {
        today.plans.all = plan;
        playOrShow(event, view, ui.step({ type: 'enter', lineup: plan.lineup }));
      });
      root.querySelector('.body').className += ' g-body g-deciding';
      return root;
    },
    beats: function () { return []; },
    sample: screenOf('entry').sample,
  });

  // ---- 本番：走っている間は、押さなくても進む。区間ごとに、役のガチャ → 結果 → 次に走る人 ----

  var race = screenOf('race');
  // いまの版の画面を、段 beat で止めたもの。'deal'：窓だけを使う（その日の、はじめの区間の前）、'sash'：直前の結果を残したまま、次の人を待つ
  function held(view, beat) {
    return { screen: 'race', name: beat, step: 0, beats: [beat], before: view, events: [], live: false, reached: function (b) { return beat === 'deal' || (b !== 'sky' && b !== 'charge' && b !== 'deal'); }, find: function () {}, elapsed: function () { return 0; } };
  }
  // 次の区間を、爆発ねらいで走るか
  function bursting(view) {
    if (!today || today.year !== view.year) return false;
    var plan = find(view.race.sections, 'no', view.race.next).leg === 'back' ? today.plans.back : today.plans.all;
    return !!plan && plan.burst;
  }
  // 自動で進む：次に走る人に替わって REST ミリ秒で、走り出す（能力は、走っている間もずっと出ている）。その日のはじめは MORNING。動きを減らす設定では、結果を読む時間を足す
  var REST = 500;
  var MORNING = 1200;
  var REST_CALM = 2600;
  var timer = null;
  function calm() { return globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches; }
  function waiting() {
    var view = ui.app.screen === 'race' && !ui.app.cue && ui.view();
    return !!view && view.phase === 'race' && !view.race.done && !deciding(view);
  }
  function arm(ms_) {
    clearTimeout(timer);
    timer = setTimeout(function () {
      if (!waiting()) return;
      if (document.hidden || pop || ui.app.local.log || ui.app.local.profile) return arm(400); // 見ていない間と、板を開いている間は、待つ
      run();
    }, ms_);
  }
  function run() {
    var view = ui.view();
    var events = ui.step(policy.run(view, bursting(view)));
    if (!ui.motion.play(view, events)) ui.showState();
  }
  // その日の最後まで、結果だけにする
  function skipDay(leg) {
    if (ui.app.cue) ui.motion.finish();
    while (waiting() && find(ui.view().race.sections, 'no', ui.view().race.next).leg === leg) ui.step(policy.run(ui.view(), bursting(ui.view())));
    ui.showState();
  }
  var SKIP = 'skip-day';
  // 走っている間の、下のボタン。演出のあいだは、画面のどこを押しても、その区間の演出が終わる（motion.js）ので、これだけ先に受け取る
  function skipButton(leg) {
    var button = parts.button({ label: 'スキップして' + DAY[leg] + 'の結果だけ見る', key: SKIP, onclick: function () { skipDay(leg); } });
    button.className += ' g-skip';
    return button;
  }
  if (globalThis.addEventListener) {
    globalThis.addEventListener('click', function (event) {
      if (!event.isTrusted || !ui.app.cue || ui.app.screen !== 'race' || !event.target.closest || !event.target.closest('[data-key="' + SKIP + '"]')) return;
      event.preventDefault();
      event.stopPropagation();
      if (!ui.tapGuard.blocks(event)) skipDay(legOf(ui.app.cue));
    }, true);
  }
  // 演出している区間の日
  function legOf(cue) {
    var ran = cue.find('sectionRun');
    var r = ui.view().race;
    return find(r.sections, 'no', ran ? ran.run.section : r.next).leg;
  }
  function setSkip(root, leg) { replace(root.querySelector('[data-primary]'), skipButton(leg)); return root; }
  function replace(old, node) {
    old.parentNode.insertBefore(node, old);
    old.parentNode.removeChild(old);
  }
  // いちばん下：走っている人（待っている間は、次に走る人）。名前と、5つの能力（その区間に効く能力に色）と、総合力。
  // view：その人が走る前のもの（view.race.next が、その区間）
  function runnerCard(view) {
    var r = view.race;
    var section = find(Dopa.config.race.sections, 'no', r.next);
    var m = find(view.members, 'id', r.lineup[r.next - 1].memberId);
    var power = r.field.rows.filter(function (x) { return x.isMine; })[0];
    var marks = marksOf(section.no);
    var plus = policy.plusOf(m.won, view.year, section.no);
    var quick = policy.effectsOf(m.won, view.year, m.like ? m.like.key : null).filter(function (e) { return e.weather === r.weather[section.leg].key; })[0];
    return el('section', { class: 'relay g-runner' }, [
      ui.face(m.face, 44, view.school.color),
      el('div', { class: 'g-runner-main' }, [
        el('p', { class: 'g-runner-who' }, [
          text('g-runner-no', section.name), el('b', { 'data-name': true, text: ui.surname(m.name) }),
          plus ? text('g-titled', '称号+' + plus) : null,
          quick ? text('g-titled', quick.label + ' −' + quick.sec + '秒') : null,
          bursting(view) ? text('g-burst', '爆発ねらい') : null,
        ]),
        el('div', { class: 'g-runner-abilities' }, m.abilities.map(function (a) {
          return el('p', { 'data-mark': marks.indexOf(a.key) >= 0 }, [text(null, a.label), el('strong', { text: String(a.value) })]);
        })),
      ]),
      el('div', { class: 'g-value' }, [el('small', { text: '総合力' }), parts.rank(power.rank, power.value)]),
    ]);
  }
  // その日の、はじめの区間の前：窓の下に、台と順位表（1区の前は、16校の強さ）。走り出したときと同じ形
  function morning(view) {
    var r = view.race;
    var section = find(r.sections, 'no', r.next);
    var root = race.render({}, held(view, 'deal'));
    replace(root.querySelector('.calling'), el('div', { class: 'middle' }, [
      el('section', { class: 'machine', 'data-weather': r.weather[section.leg].key }, [
        el('p', { class: 'strip' }, [text(null, section.name + 'の走り')]),
        el('div', { class: 'reels' }, [el('div', { class: 'reel' }, [parts.reelWindow(null)])]),
      ]),
      r.standings ? ui.raceBoard({ race: r, slips: [], showSec: false, move: null, from: null, handoff: r.handoff.counts ? r.handoff : null, mass: r.massStart ? r.massStart.names.length : 0 })
        : ui.raceField(r.field, section.name + 'を走る人の強さ'),
    ]));
    root.querySelector('.live').appendChild(runnerCard(view));
    var green = root.querySelector('.change');
    green.parentNode.removeChild(green);
    root.removeAttribute('data-choosing');
    return root;
  }

  // 帯の「声がなくても同じだった」は、声がけのない、かんたん版の言葉に
  function plainWords(root) {
    var same = root.querySelector('.report .same');
    if (same) same.textContent = '爆発ねらいでも、同じだった';
    return root;
  }
  function logSheet(local) {
    var o = race.sheet(local);
    if (o) o.body = o.body.slice(0, 2);
    return o;
  }
  ui.registerScreen('race', Object.assign({}, race, {
    render: function (local, cue) {
      var view = ui.view();
      var r = view.race;
      if (cue) {
        var shot = race.render(local, cue);
        // 走っている間は、ずっと、その人の能力を出しておく（襷を渡す段と、天候の発表のほか）
        if (cue.find('sectionRun') && ['reel', 'slip', 'gap', 'rank'].indexOf(cue.name) >= 0) replace(shot.querySelector('.relay'), runnerCard(cue.before));
        return setSkip(plainWords(shot), legOf(cue));
      }
      if (r.done) return plainWords(race.render(local, cue));
      if (deciding(view)) return second(view, local);
      var section = find(r.sections, 'no', r.next);
      var last = r.runs[r.runs.length - 1];
      var starts = !last || find(r.sections, 'no', last.section).leg !== section.leg;
      var root = starts ? morning(view) : race.render({}, held(view, 'sash'));
      if (!starts) replace(root.querySelector('.relay'), runnerCard(view));
      if (!ui.params.guarded) arm(calm() ? REST_CALM : starts ? MORNING : REST);
      return setSkip(plainWords(root), section.leg);
    },
    sheet: function (local) { return popSheet() || (deciding(ui.view()) ? null : logSheet(local)); },
    // 4区のあとの、2日目の天候は、並びを選んでから発表する
    beats: function (cue) { return race.beats(cue).filter(function (b) { return b !== 'charge' && b !== 'deal' && !(b === 'sky' && cue.find('sectionRun')); }); },
  }));

  // 2日目の並びを選んで、天候の発表へ
  function second(view, local) {
    var now = view.race.lineup.map(function (x) { return x.memberId; });
    return planScreen(view, local, 'back', now, function (plan, event) {
      today.plans.back = plan;
      policy.swaps(view, now, plan.lineup).forEach(function (a) { ui.step(a); });
      playOrShow(event, view, [{ type: 'weatherSet', leg: 'back' }]);
    });
  }

  // ---- 結果：「悔いの1区間」（並べ方の答え合わせ）の代わりに、8区間の順位 ----

  var result = screenOf('result');
  function runs(view) {
    var all = Dopa.config.race.rivals.count + 1;
    return parts.card('区間ごとの順位', [el('ul', { class: 'g-runs' }, view.race.runs.map(function (run) {
      var level = run.sectionRank <= Dopa.config.money.topRank ? 'strong' : run.sectionRank > all - 5 ? 'weak' : null;
      return el('li', { 'data-level': level }, [el('b', { text: find(view.race.sections, 'no', run.section).name }), el('span', { 'data-name': true, text: ui.surname(run.name) }), el('strong', { text: run.sectionRank + '位' })]);
    }))]);
  }
  ui.registerScreen('result', Object.assign({}, result, {
    sheet: function (local) {
      var o = result.sheet(local);
      if (o) o.body.forEach(function (n) { if (n) Array.prototype.slice.call(n.querySelectorAll('.log-call')).forEach(function (x) { x.textContent = '爆発ねらい'; }); });
      return o;
    },
    render: function (local) {
      var view = ui.view();
      var root = result.render(local, null);
      var regret = root.querySelector('.regret');
      regret.parentNode.insertBefore(runs(view), regret);
      regret.parentNode.removeChild(regret);
      var chosen = root.querySelector('.chosen-card');
      if (chosen) {
        chosen.querySelector('h2').textContent = '今年のふりかえり';
        var one = chosen.querySelector('.chosen-one'); // 個人メニューの答え合わせは、おまかせなので出さない
        if (one) one.parentNode.removeChild(one);
        Array.prototype.slice.call(chosen.querySelectorAll('dt')).forEach(function (dt) {
          if (dt.textContent === '個人メニュー') dt.parentNode.parentNode.removeChild(dt.parentNode);
          else if (dt.textContent === '声の札') dt.textContent = '爆発ねらい';
          else if (dt.textContent === '春に取った') dt.textContent = '春に引いた';
          else if (dt.textContent === '今年の称号') { // 来年から、どう強くなるか（卒業する4年は出さない）
            view.result.honors.forEach(function (h) {
              var m = view.members.filter(function (x) { return x.name === h.name; })[0];
              var list = m && m.grade < Dopa.config.member.grades && !view.result.isLastYear && effectList(m, view.year + 1);
              if (list) dt.parentNode.querySelector('dd').appendChild(el('div', { class: 'g-next' }, [text(null, '来年の' + ui.surname(m.name)), list]));
            });
          }
        });
        if (!chosen.querySelector('dt')) chosen.parentNode.removeChild(chosen);
      }
      return root;
    },
    beats: function () { return []; },
  }));

  // ---- 契約更新：評判と予算は、かんたん版では選ぶことに使わないので出さない。代わりに、来年もらえるガチャ券 ----

  var review = screenOf('review');
  function prizes(view) {
    var r = view.review;
    var sponsors = r.budget.sponsors;
    var list = policy.award({ ran: r.result !== 'failed', won: r.result === 'won', rank: r.rank, seeded: ['seeded', 'top3', 'won'].indexOf(r.result) >= 0 }, sponsors.after);
    var have = wallet || { rare: 0, super: 0 };
    function sum(kind) { return list.filter(function (a) { return a.kind === kind; }).reduce(function (n, a) { return n + a.n; }, have[kind]); }
    return el('section', { class: 'card g-prizes' }, [
      el('h2', {}, ['もらえるガチャ券', el('small', { text: '来年の春に届く' })]),
      el('ul', {}, list.map(function (a) { return el('li', {}, [text(null, a.from), el('strong', { 'data-kind': a.kind, text: labelOf(a.kind) + '券 ' + a.n + '枚' })]); })
        .concat(list.length ? [] : el('li', {}, [text(null, '今年は、もらえる券がない')]))),
      el('p', { class: 'g-have' }, ['来年の手持ち　レア ', el('b', { text: sum('rare') + '枚' }), '　スーパー ', el('b', { text: sum('super') + '枚' })]),
      el('p', { class: 'g-spons', text: 'スポンサー ' + (sponsors.before === sponsors.after ? '' : sponsors.before + '→') + sponsors.after + '社（シード権で増え、予選落ちで減る。' + sponsors.max + '社でレア券2枚）' }),
    ]);
  }
  function calmWords(root, cls) { // 「評判を○使って」の言い方だけ、替える
    Array.prototype.slice.call(root.querySelectorAll(cls)).forEach(function (n) {
      if (n.textContent.indexOf('評判を') < 0) return;
      n.textContent = n.textContent.replace('評判を' + Dopa.config.contract.spare.cost + '使って', 'これまでの実績で');
    });
    return root;
  }
  // 引退：春や練習と同じ一覧で、抜ける4年生と、来年に空く区間を見せる
  function retire(root, view) {
    var card = root.querySelector('.next-year');
    if (!card) return; // 解任の年は、来年がない
    ['.leaves-label', '.leaves'].forEach(function (cls) { card.removeChild(card.querySelector(cls)); });
    var leaves = {};
    var tags = {};
    var out = view.members.filter(function (m) { return m.grade === Dopa.config.member.grades; });
    out.forEach(function (m) { leaves[m.id] = true; tags[m.id] = { tone: 'bad', text: '引退' }; });
    var lineup = lineupOf(view);
    var open = lineup.map(function (id, i) { return leaves[id] ? i + 1 + '区' : null; }).filter(Boolean);
    card.parentNode.insertBefore(el('section', { class: 'g-retire' }, [
      el('p', {}, [el('b', { text: '4年生' + out.length + '人が引退' }), text(null, open.length ? open.join('・') + 'が空く' : '空く区間はない')]),
      team(view, { rows: rowsOf(view, lineup), title: 'だれがどの区間を走るか', leaves: leaves, tags: tags }),
    ]), root.querySelector('.g-prizes'));
    root.setAttribute('data-allow-scroll', '');
    root.querySelector('.body').className += ' g-body';
  }
  ui.registerScreen('review', Object.assign({}, review, {
    render: function (local) {
      var view = ui.view();
      var root = review.render(local, null);
      ['.rep', '.fund'].forEach(function (cls) {
        var card = root.querySelector(cls);
        if (!card) return;
        if (cls === '.fund') card.parentNode.insertBefore(prizes(view), card);
        card.parentNode.removeChild(card);
      });
      retire(root, view);
      return calmWords(calmWords(root, '.ahead'), '.renewal-note');
    },
    beats: function () { return []; },
  }));
  var hud = parts.hud;
  parts.hud = function (view) {
    var root = calmWords(hud(view), '.hud-state');
    root.querySelector('.hud-row').appendChild(soundButton());
    return root;
  };

  // ---- 音の切りかえ：上の帯と、タイトルの右上 ----

  var SOUND = { all: '音あり', se: '効果音', off: '音なし' };
  function nameSound(button) {
    var mode = sound.mode();
    button.textContent = SOUND[mode];
    button.setAttribute('data-sound', mode);
    button.setAttribute('aria-label', { all: '音：曲と効果音', se: '音：効果音だけ', off: '音：なし' }[mode] + '。押すと切りかわる');
  }
  function turnSound(button) {
    sound.next();
    nameSound(button); // 描き直さない（演出の途中でも押せる）
  }
  function soundButton() {
    var button = el('button', { type: 'button', class: 'g-sound', 'data-key': 'sound', onclick: function () { turnSound(button); } });
    nameSound(button);
    return button;
  }
  // 演出のあいだの押しは、どこを押しても演出を終わらせる（motion.js）ので、音の切りかえだけ、先に受け取る
  if (globalThis.addEventListener) {
    globalThis.addEventListener('click', function (event) {
      var button = event.isTrusted && ui.app.cue && event.target.closest && event.target.closest('[data-key="sound"]');
      if (!button) return;
      event.preventDefault();
      event.stopPropagation();
      turnSound(button);
    }, true);
  }

  // ---- タイトル：どちらの版か ----

  var title = screenOf('title');
  ui.registerScreen('title', Object.assign({}, title, {
    render: function (local) {
      var root = title.render(local);
      root.querySelector('.title-head').appendChild(el('p', { class: 'g-edition', text: 'かんたん版・引いて走るだけ' }));
      root.querySelector('.title-head').appendChild(soundButton());
      return root;
    },
  }));

  // ---- 音：画面が替わったとき、その場面の音を1回だけ鳴らす。何を、いつ鳴らすかは、ここだけ（引く・決定・ボタンの音は、押した所で） ----

  // 曲：並びを決める間・走っている間・そのほか
  function songOf(view) {
    if (!view) return 'day';
    if (ui.app.screen === 'entry' || (ui.app.screen === 'race' && deciding(view))) return 'think';
    return ui.app.screen === 'race' && !view.race.done ? 'race' : 'day';
  }
  // 練習で、i 番目にめくれた人の伸び（一覧の札と同じ決め方）
  function growthOf(view, i) {
    var id = shown.reveal.first[i];
    var news = NEWS.filter(function (n) { return view.train.last[n[0]].some(function (y) { return y.memberId === id; }); })[0];
    return { i: i, tier: tierOf(topGain(view, id).gain), news: news ? news[2] : null };
  }
  function finale(rank) { return rank === 1 ? 'win' : rank <= Dopa.config.race.seedRank ? 'good' : 'bad'; }
  // → [場面の名前, 音, 値]。音がない場面は null
  function momentOf(view) {
    var cue = ui.app.cue;
    var screen = ui.app.screen;
    var local = ui.app.local || {};
    if (!view) return null;
    if (!cue && pop) return [pop.title, pop.kind ? 'ticket' : 'change', pop.kind];
    if (local.mix) {
      var landed = Object.keys(local.mix.at).some(function (no) { return local.mix.at[no] === local.mix.step; });
      return ['mix' + local.plan + local.mix.step, landed ? 'land' : 'mix', local.mix.step];
    }
    if (cue && screen === 'train') {
      if (cue.name === 'season') return ['season', 'season', view.train.index - 1];
      var from = meeting(view) ? spring : shown;
      if (cue.name === 'spin') return ['spin', 'spin', { kind: from.kind, best: from.reveal.best, sec: ms.train.spin / 1000 }];
      if (cue.name === 'hit') return ['hit' + cue.step, 'hit', { tier: from.reveal.hits[cue.step].tier, i: cue.step }];
      if (cue.name === 'open') return ['open' + cue.step, 'card', RARE[find(spring.opened, 'memberId', from.reveal.first[cue.step]).pace.key]];
      return ['grow' + cue.step, 'grow', growthOf(view, cue.step)];
    }
    if (screen === 'qualifier') return cue ? ['wait', 'roll'] : view.qualifier.done ? ['qualified', view.qualifier.result.passed ? 'good' : 'bad'] : null;
    if (screen === 'race') {
      var runs = view.race.runs;
      var run = runs[runs.length - 1];
      if (cue) {
        var ran = cue.find('sectionRun');
        if (cue.name === 'sky') return ['sky', 'sky', cue.find('weatherSet') ? view.race.weather[cue.find('weatherSet').leg].key : null];
        if (cue.name === 'reel') return cue.step ? null : ['run' + run.section, 'run'];
        if (cue.name === 'slip') return ['slip' + run.section, 'slip'];
        if (cue.name === 'gap') return ['gap' + run.section, 'place', run.sectionRank];
        if (cue.name === 'rank' && ran.rankBefore !== null) return ['rank' + run.section, ran.rankAfter < ran.rankBefore ? 'up' : 'down'];
        return null;
      }
      if (view.race.done) return ['goal', finale(view.race.rank)];
      return calm() && run ? ['gap' + run.section, 'place', run.sectionRank] : null; // 動きを減らす設定では、段がないので、結果だけ
    }
    if (screen === 'contract') return ['end', view.contract.ending === 'dismissed' ? 'bad' : 'good'];
    return null;
  }
  var heard = null; // いまの場面（同じ場面の描き直しでは、鳴らさない）
  function hear() {
    var view = ui.app.state ? ui.view() : null;
    sound.scene(songOf(view));
    if (!ui.app.cue) sound.hush(); // 飛ばしたら、回る音も止める
    var moment = momentOf(view);
    var key = moment && view.year + ui.app.screen + moment[0];
    if (moment && key !== heard) sound.play(moment[1], moment[2]);
    if (moment || !ui.app.cue) heard = key;
  }
  ['show', 'redraw'].forEach(function (name) {
    var draw = ui[name];
    ui[name] = function () {
      draw.apply(ui, arguments);
      if (!ui.params.guarded) hear();
    };
  });
  // ボタンの音。引くボタンは、引く音があるので鳴らさない
  if (globalThis.addEventListener) {
    globalThis.addEventListener('click', function (event) {
      var button = event.isTrusted && event.target.closest && event.target.closest('button');
      if (button && !button.disabled && !/g-pull/.test(button.className) && !ui.tapGuard.blocks(event)) sound.play('tap');
    }, true);
  }

  // 契約を作るか続きから始めたら、前の春のことは忘れる
  ['create', 'resume'].forEach(function (name) {
    var original = ui[name];
    ui[name] = function (o) {
      spring = null;
      ready = null;
      usual = null;
      wallet = null;
      pop = null;
      moved = {};
      today = null;
      shown = null;
      if (name === 'create') { try { globalThis.localStorage.removeItem(KEPT); } catch (e) { /* 使えない端末 */ } }
      return original(o);
    };
  });
})();
