// 本番の画面（局面 race）＝中継の画面。上から：窓（いまの区間・走っている4校・直前の走者。race-view.js）、左にリールの台・右に順位表（race-board.js）、
// 次の走者と声の札、主ボタン。高さ560に収める。まとまりごとに高さが決まっていて、何が起きても主ボタンも声の札も動かない（CSS）。
// 順位・秒差・区間賞・繰り上げは、どれも view.race の値をそのまま出す。
// 演出（motion.js）の段：reel（リールが止まる）→ slip（アクシデント。だれかに起きたときだけ）→ gap（走者が新しい場所へ。先頭との差）
// → rank（番号と順位表）→ sash（襷が渡る）→ sky（2日目の天候の発表。往路の最後の区間のあとだけ）→ charge（ドパ級があるときだけ。めくれる前の一拍）
// → deal（次の区間の札が1枚ずつめくれる）。区間エントリーから入ったときは sky（1日目の天候）から。引き直したときは charge か deal から。
// めくれる前の札の中身と、レア度の予告は、文字にも属性にも出さない（charge の段が始まるまで、ドパ級があることも出さない）。
// どのまとまりも、まだ来ていない段の値は cue.before.race（走る前の値）で描く：走者の場所は gap から、番号・順位表・往路の順位は rank から新しくなる。
// 襷がつながらない線（先頭から何秒か）は、view.race.handoff のまま、順位表の中（いま走る区間の襷渡しで数えるときだけ）。1分を切ったら、線の字が「あと○秒で」になる
// 声：8区間の全部で、次の走者の札の場所に、配られた3枚（parts.picks）。％・レア度・おすすめ・理由の種は view.race.choices のまま、配った順に。
// 「引き直す」は札の右上（残り view.race.dealsLeft。0 なら出さない）。声が効いた秒（run.callSec）は、窓の下の帯に、gap の段を過ぎてから
// タイムには転倒の秒が入っているので、転倒が起きうる区間では、起きても起きなくても、reel が終わるまでタイムと区間順位を出さない（veiled）。
// 過去の区間の順位と全16校は、順位表を押したときだけ、窓から次の走者までの場所に出る（ふだんは出さない。D-041）
// 朝の入れ替え：すすめのある朝（1区か5区の前で、view.race.advice があるとき。まれ）だけ、次の走者の札の右上に小さなボタン。ない朝は、ボタンも字もない（D-056）。
// 押すと、窓から次の走者までの場所に、その日の走者（左）と補欠（右）が、すすめの組を選んだ形で出る。すぐ決められる。
// 秒と転倒の見込みは swap.fits のまま（決まった天候での値）。画面でするのは、2人の sec の差だけ
// local：{ call: 選んだ声の札の key（押していなければ、おすすめ）, log: これまでを開いているか,
//          swap: 入れ替えを開いているあいだだけ { out: 選んだ区間の番号, in: 選んだ補欠の id }（まだなら null）}。
// 走るか、引き直すか、入れ替えると画面が出し直され、選びは外れる
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var el = ui.el;
  var parts = ui.parts;

  function text(cls, t) {
    return el('span', { class: cls || null, 'data-nowrap': true, text: t });
  }
  function find(list, key, value) {
    return list.filter(function (x) { return x[key] === value; })[0];
  }

  // 段 beat の値を見せてよいか（演出していなければ、いつもよい）
  function reached(cue, beat) {
    return !cue || cue.reached(beat);
  }
  function during(cue, beat) {
    return !!cue && cue.name === beat;
  }

  // ---- 天候：発表の段と、その日のあいだの見せ方 ----

  function lastOf(race) {
    return race.runs[race.runs.length - 1];
  }
  function sectionOf(race, no) {
    return find(race.sections, 'no', no);
  }
  function dayName(leg) {
    return leg === 'out' ? '1日目（往路）' : '2日目（復路）';
  }

  // 画面の色を決める天候の日：次に走る区間の日。発表の段が来るまでは、走り終えた区間の日
  function today(race, cue) {
    var last = lastOf(race);
    return sectionOf(race, race.done || (last && !reached(cue, 'sky')) ? last.section : race.next).leg;
  }

  // 天候の一言（view のまま）。「。」の切れ目で折れやすくする
  function noteOf(weather) {
    return parts.phrases(weather.note.match(/[^。]+。?/g));
  }

  // sky の段：窓から次の走者まで、全部の場所を使って発表する
  function sky(race) {
    var leg = sectionOf(race, race.next).leg;
    var w = race.weather[leg];
    return el('section', { class: 'sky', 'data-weather': w.key }, [
      el('div', { class: 'sky-art', 'aria-hidden': 'true' }),
      text('sky-day', dayName(leg) + 'の天候'),
      text('sky-name', w.label),
      el('p', { class: 'sky-note' }, noteOf(w)),
    ]);
  }

  // ---- アクシデント ----

  // いま走った区間で起きたもの（view の順：自分の大学 → ほかの校）
  function accidents(race) {
    var last = lastOf(race);
    return last ? race.accidents.filter(function (a) { return a.section === last.section; }) : [];
  }
  function others(race) {
    return accidents(race).filter(function (a) { return !a.isMine; });
  }

  // 転倒が起きうる区間の、reel の段。タイムを出すと、起きたかどうかが先に分かる
  function veiled(cue) {
    return during(cue, 'reel') && !!cue.before.race.nextSlip;
  }

  // ほかの校のまとめ：「他校 転倒2・立ち往生1」（順位表に出ていない校も数える）
  function othersText(race) {
    var labels = [];
    var counts = {};
    others(race).forEach(function (a) {
      if (!counts[a.label]) labels.push(a.label);
      counts[a.label] = (counts[a.label] || 0) + 1;
    });
    return '他校 ' + labels.map(function (l) { return l + counts[l]; }).join('・');
  }

  // ---- リール1本 ----

  // reel の段の3つの区切りのうち、2つは回っていて、最後の1つで止まる
  var SPIN_STEPS = 2;
  // deal の段の5つの区切り：裏の3枚 → 1枚目 → 2枚目 → 3枚目がめくれる → そのまま見せる
  var DEAL_STEPS = 5;
  function spinning(cue) {
    return during(cue, 'reel') && cue.step < SPIN_STEPS;
  }

  function machine(view, cue) {
    var race = view.race;
    var last = lastOf(race);
    var section = sectionOf(race, last ? last.section : race.next); // 窓に出ている役の区間。往路の最後の区間のあとも1日目
    // 止まったばかりの役は、跳ねるか沈む（data-hit。reel の終わりで動き、gap のあいだは形だけ残る）
    var hit = !spinning(cue) && (during(cue, 'reel') || during(cue, 'slip') || during(cue, 'gap'));
    return el('section', { class: 'machine', 'data-weather': race.weather[section.leg].key }, [
      el('p', { class: 'strip' }, [text('', section.name + 'の走り')]),
      el('div', { class: 'reels' }, [
        el('div', { class: 'reel', 'data-hit': hit && last.tier }, [
          spinning(cue) ? parts.spinWindow(cue) : parts.reelWindow(last && { tier: last.tier, label: last.tierLabel, gain: ui.diff(last.tierSec) }),
        ]),
      ]),
    ]);
  }

  // ---- 窓の下の帯：直前の走者 ----

  function quoted(race, run) {
    return '「' + find(race.calls, 'key', run.call).label + '」';
  }
  function callOf(race, run) {
    return run.call ? text('report-call', quoted(race, run)) : null;
  }
  // 声が効いた秒（run.callSec のまま。負が速い）。声をかけていなければ null。gap の段（先頭との差が動く）を通り過ぎてから出す
  function effect(race, run) {
    if (run.callSec === null) return null;
    if (!run.callSec) return text('effect same', '声がなくても同じだった');
    var good = run.callSec < 0;
    var node = text(good ? 'effect good' : 'effect bad', quoted(race, run) + (good ? 'で ' + ui.span(run.callSec) + '速くなった' : 'が裏目。' + ui.span(run.callSec) + 'おそくなった'));
    node.setAttribute('data-rare', find(race.calls, 'key', run.call).rare); // レア度の、小さな印
    return node;
  }
  function line(children) {
    return el('p', { class: 'report-line' }, children);
  }

  // gap の段：先頭との差がどう動いたか。首位になっても「首位」とは言わない（順位は次の段）
  function moved(run) {
    if (run.gapBefore === null) return line([text('', '先頭との差'), text('report-big', ui.span(run.gapAfter))]);
    var way = run.gapAfter > run.gapBefore ? ['wide', '広がった'] : run.gapAfter < run.gapBefore ? ['close', '縮んだ'] : ['same', '変わらない'];
    return line([
      text('', '先頭との差'),
      text('gap-from', ui.span(run.gapBefore)),
      text('gap-to', ui.span(run.gapAfter)),
      text('gap-way ' + way[0], way[1]),
    ]);
  }

  // slip の段：自分の大学は秒を大きく。ほかの校は数だけ（校名と秒は、窓と順位表の行）
  function slipped(race, last) {
    return line([
      last.accident ? text('report-slip report-big', last.accident.label + ' ' + ui.diff(last.accident.sec)) : null,
      others(race).length ? text(last.accident ? 'report-others' : 'report-others report-big', othersText(race)) : null,
    ]);
  }

  // 往路の順位は、2日目の朝（5区の前）だけ
  function outward(race, placed, last) {
    var leg = placed.legs.out;
    if (!leg || race.done || sectionOf(race, last.section).leg === sectionOf(race, race.next).leg) return null;
    return el('p', { class: 'report-leg' + (leg.won ? ' won' : '') }, [text('', '往路'), text('', leg.won ? '優勝' : leg.rank + '位')]);
  }

  function lines(role, leg, list) {
    return el('div', { class: leg ? 'report outward' : 'report', role: role }, [leg, el('div', { class: 'report-lines' }, list)]);
  }

  // race：いまの値。placed：順位の側の値（rank の段までは、走る前のもの）
  function report(view, placed, cue) {
    var race = view.race;
    var last = lastOf(race);
    // まだだれも走っていない：大会の名前
    if (!last) return el('div', { class: 'report opening' }, [text('report-race', view.raceName)]);
    var name = [text('report-no', sectionOf(race, last.section).name), el('span', { class: 'report-name', 'data-name': true, text: last.name }), callOf(race, last)];
    if (spinning(cue) || veiled(cue)) return lines(null, null, [line(name), line([text('', '走っている')])]);
    if (during(cue, 'slip')) return lines(null, null, [line(name), slipped(race, last)]);
    var time = text('report-time', ui.time(last.time));
    if (during(cue, 'gap')) return lines(null, null, [line(name.concat(time)), moved(cue.find('sectionRun'))]);
    // 2行目は、声が効いた秒。区間の順位は1行目へ（区間賞か区間新なら、その印だけ。足を止めたなら、順位の代わりに、止まった秒）。ほかの校の数は出さない（足を止めた段で出ている。印は窓と順位表にもある）。
    // 効いた秒は、先頭との差が動く段（gap）を過ぎてから
    var slip = last.accident ? el('span', { class: 'report-slip', 'data-nowrap': true }, [el('span', { class: 'report-label', text: last.accident.label + ' ' }), ui.diff(last.accident.sec)]) : null;
    if (last.call && reached(cue, 'rank')) {
      return lines(cue ? null : 'status', outward(race, placed, last), [
        line(name.slice(0, 2).concat(slip || (last.isRecord ? text('medal record', '区間新') : last.isPrize ? text('medal', '区間賞') : text('', '区間' + last.sectionRank + '位')), time)),
        line([effect(race, last)]),
      ]);
    }
    return lines(cue ? null : 'status', outward(race, placed, last), [
        line(name.concat(time)),
        line([
          // 転倒しても区間賞なら、1行に入るように「区間1位」を省く（まず起きない）
          last.accident && last.isPrize ? null : text('', '区間' + last.sectionRank + '位'),
          last.isPrize ? text('medal', '区間賞') : null,
          last.isRecord ? text('medal record', '区間新') : null,
          slip,
          others(race).length ? text('report-others', othersText(race)) : null,
        ]),
    ]);
  }

  // ---- 窓 ----

  // rank の段：いくつ上がったか（下がったら負。ほかの段と、1区は 0）
  function climbed(cue) {
    var run = during(cue, 'rank') ? cue.find('sectionRun') : null;
    return run && run.rankBefore !== null ? run.rankBefore - run.rankAfter : 0;
  }
  // gap の段：自分の大学が、前へ出るか（1）、下がるか（−1）。並びの場所で決め、同じなら、先頭との差で決める。1区は 0
  function forward(cue, race) {
    var run = cue.find('sectionRun');
    function place(r) { return r.standings.map(function (t) { return t.isMine; }).indexOf(true); }
    return cue.before.race.standings ? Math.sign(place(cue.before.race) - place(race) || run.gapBefore - run.gapAfter) : 0;
  }

  // no 区を走る人が、予備の白い襷をかけているか：繰り上げでスタートした区間から、最後まで（母校の襷は、もう戻らない）
  function spare(race, no) {
    return race.handoffsLost.some(function (lost) { return lost <= no; });
  }

  // placed：番号と順位表の側の値。run（区間のイベント）があれば、gap の段からは走者の場所だけが新しい
  function relayView(view, placed, cue) {
    var race = view.race;
    var last = lastOf(race);
    var field = reached(cue, 'gap') ? race : cue.before.race;
    // 帯の区間：襷が渡るまでは、走っている区間。全部終わったら大会の名前
    var no = cue && !reached(cue, 'sash') ? last.section : race.next;
    var section = no ? sectionOf(race, no) : null;
    var leg = (section || sectionOf(race, last.section)).leg;
    var ground = sectionOf(race, no || last.section);
    var day = today(race, cue);
    var moving = during(cue, 'gap') && cue.live; // 走者が、前の並びから動いてくるところ
    var up = climbed(cue);
    return ui.raceWindow({
      school: { color: view.school.color, spare: spare(cue && !reached(cue, 'sash') ? cue.before.race : race, no || last.section) },
      section: section,
      heading: view.raceName,
      day: leg === 'out' ? '1日目' : '2日目',
      weather: leg === day ? race.weather[leg] : null, // 2日目の天候は、発表の段まで言わない
      sky: race.weather[day].key,
      ground: ground,
      pack: field.standings ? null : last ? 'run' : 'set',
      count: Dopa.config.race.rivals.count + 1,
      elapsed: cue && cue.live && during(cue, 'reel') ? cue.elapsed() : 0,
      field: {
        race: field,
        slips: during(cue, 'slip') ? accidents(race) : [],
        marks: reached(cue, 'slip') ? accidents(race) : [],
        bare: during(cue, 'gap'),
        unnamed: !placed.standings,
        live: !!cue && cue.live,
        from: moving ? cue.before.race : null,
        surge: moving ? forward(cue, race) : 0,
        way: up ? (up > 0 ? 'up' : 'down') : null,
      },
      report: report(view, placed, cue),
    });
  }

  // 台の右：順位表。1区を走り終えるまでは、その区間を走る16校の強さ（押せるものはない）
  function side(race, placed, cue, onopen) {
    if (!placed.standings) return ui.raceField(placed.field, sectionOf(race, placed.field.section).name + 'を走る人の強さ');
    // 「線まであと」は、近いときだけ、線そのものに書く
    var settled = reached(cue, 'charge'); // 次の区間の札を配るところまで来た
    var ran = settled ? race : cue.before.race; // それまでは、走った区間の襷渡しのもの
    var near = settled && closeTo(race) ? race.handoff.leftSec : null;
    var up = climbed(cue);
    return ui.raceBoard({
      race: placed,
      slips: reached(cue, 'slip') ? accidents(race) : [],
      showSec: during(cue, 'slip'),
      move: up ? (up > 0 ? '▲' : '▼') + Math.abs(up) : null,
      from: during(cue, 'rank') && cue.live ? cue.before.race.standings : null,
      handoff: ran.handoff.counts ? ran.handoff : null,
      mass: ran.massStart ? ran.massStart.names.length : 0,
      hurry: near,
      onopen: onopen,
    });
  }

  // ---- 次の走者と、声の札 ----

  // 次に走る部員の、学年と、称号の1つ目（なければ null）
  function memberOf(view, no) { return find(view.members, 'id', view.race.lineup[no - 1].memberId); }
  function honorOf(member) { return member.titles.length ? parts.title(member.titles[0]) : null; }
  // 選んでいる札の key。まだ押していなければ、おすすめ
  function chosenOf(race, local) {
    return race.done ? null : local.call || find(race.choices, 'best', true).call;
  }
  // おすすめの理由（view.race.choices の reason.key ごとに1つ。「いちばん」は、3枚の％の中で。{note} は札の効き方、{weather} と {slip} はアクシデントの起きる天候と呼び名）
  var REASONS = {
    sure: '{note}',
    slip: '{weather}の峠。{slip}が約半分に減る',
    chase: '前を抜くなら、これがいちばん',
    guard: '順位を守るなら、これがいちばん',
    both: '抜く・守るのつり合いがいちばん',
    even: 'どれも同じくらいの見込み',
  };
  // 1区の前は、前も後ろもいない
  var TOP = Dopa.config.race.seedRank + '位以内';
  var FIRST_REASONS = { chase: TOP + 'に、いちばん近い', both: TOP + 'に近く、平均も速い' };
  function reasonOf(race, best) {
    var key = best.reason.key;
    return (!race.standings && FIRST_REASONS[key] || REASONS[key]).replace('{note}', find(race.calls, 'key', best.call).note)
      .replace('{weather}', parts.hazard().weather.label).replace('{slip}', parts.hazard().label);
  }
  // 札の中の見込み（％は view のまま）。前か後ろがいなければ、その行はない。way：大きいほど良ければ 1、小さいほど良ければ −1
  var ODDS = [
    { key: 'top8', label: TOP + 'で渡す', way: 1 },
    { key: 'pass', label: '前を抜く', way: 1 }, { key: 'passed', label: '抜かれる', way: -1 }, { key: 'slip', way: -1 },
  ];
  // 強く見せる数：その行の3枚の中で、いちばん良いもの。おすすめを決めるときに「差がない」とみなす幅（config.call.adviceMargin）の中は、同じに扱う
  // （44% と 42% を色で分けると、迷わせる）。3枚とも差がなければ、どれも強くしない
  function standsOut(choices, o, value) {
    var margin = Dopa.config.call.adviceMargin;
    var scores = choices.map(function (c) { return c[o.key] * o.way; });
    var best = Math.max.apply(null, scores);
    return best - value * o.way <= margin && scores.some(function (x) { return best - x > margin; });
  }
  // 声の3枚の札（配った順のまま）。dealt：めくれる演出のあいだだけ { turn: いま何枚目をめくる番か（0 は、まだ全部裏。4 は、全部めくれたあと）, step: 1枚の長さ（ミリ秒）,
  // great: めくれる前の一拍（charge の段）を通ったか, fresh: 裏の3枚が、いま配られたところか }。
  // めくれるあいだは、くらべた結果（おすすめ・強い数・理由・選んでいる印）を出さない（まだ裏の札が、よいか悪いかまで分かってしまう）
  function calls(race, chosen, onchoose, resting, dealt) {
    var rows = ODDS.filter(function (o) { return race.choices[0][o.key] !== null; });
    var best = find(race.choices, 'best', true);
    var kind = !dealt && chosen && chosen !== best.call ? find(race.calls, 'key', chosen) : null;
    return parts.picks({
      group: 'call', label: '声の札', look: 'across', value: dealt ? null : chosen, resting: resting,
      onchange: onchoose,
      reason: dealt ? null : reasonOf(race, best),
      hint: kind && { head: '「' + kind.label + '」', text: kind.note },
      blank: !!dealt, fresh: !!dealt && dealt.fresh,
      options: race.choices.map(function (c, i) {
        if (dealt && i >= dealt.turn) return { back: true };
        return {
          key: c.call, label: c.label, rare: c.rare, best: !dealt && c.best,
          since: dealt ? (dealt.turn - 1 - i) * dealt.step : null,
          figures: rows.map(function (o) {
            return { label: o.label || parts.hazard().label, value: c[o.key] + '%', good: !dealt && standsOut(race.choices, o, c[o.key]) };
          }),
        };
      }),
    });
  }

  // 台の光り方：いま見えている札の、いちばん高いレア度（激レアかドパ級だけ。ほかは null）。ドパ級は、めくれる前の一拍から光る
  function glow(race, dealt) {
    var seen = dealt ? race.choices.slice(0, dealt.turn) : race.choices;
    return (dealt && dealt.great) || find(seen, 'rare', 'dopa') ? 'dopa' : find(seen, 'rare', 'super') ? 'super' : null;
  }

  // 次の区間を走る人の強さ（view.race.field の行）。team は ahead か behind、なければ自分の大学
  function strength(race, team) {
    return find(race.field.rows, team ? 'name' : 'isMine', team ? team.name : true);
  }
  // 「16校で9番目」。せまい所では、CSS が「16校で」を省く
  function orderOf(race) {
    return el('span', { class: 'order', 'data-nowrap': true }, [el('span', { class: 'order-of', text: race.field.rows.length + '校で' }), el('strong', { text: race.field.order + '番目' })]);
  }

  // 札の上の1行：後ろの校と前の校の、強さと差（窓と同じ向き）。1区の前は、いちばん強い校（自分がそうなら、2番目の校）
  function neighbors(race) {
    function one(what, t, gap) {
      return el('span', { class: 'near-one', 'data-nowrap': true }, [what + ' ', el('span', { class: 'near-name', text: ui.raceShortName(t.name) }), ' ', parts.rank(t.rank, t.value), gap ? el('span', { class: 'near-gap', text: ' ' + gap }) : null]);
    }
    if (!race.standings) {
      var top = race.field.rows[0];
      return el('p', { class: 'neighbors' }, [top.isMine ? one('2番目', race.field.rows[1], null) : one('いちばん強い', top, null)]);
    }
    var gaps = [race.behind, race.ahead].map(function (t) { return t ? ui.span(t.gapSec) : ''; });
    function near(what, team, gap, none) { return team ? one(what, strength(race, team), gap) : text('near-one', none); }
    // 秒差が長ければ、窓の札にある秒を、ここでは省く
    return el('p', { class: 'neighbors', 'data-long': gaps.join('').length > 8, 'data-longish': gaps.join('').length > 6 }, [near('後ろ', race.behind, gaps[0], 'いま最下位'), near('前', race.ahead, gaps[1], 'いま首位')]);
  }

  var LOST = '襷がつながらない（繰り上げスタート）';

  // ---- 朝の入れ替え ----

  // その日にした入れ替え：「入れ替えた：」「雨森→渡会」（姓だけ）。していなければ null
  function swapNote(race, leg) {
    var done = find(race.swaps, 'leg', leg);
    return done ? el('span', { class: 'swap-note' }, [text('', '入れ替えた：'), text('', ui.surname(done.out.name) + '→' + ui.surname(done.in.name))]) : null;
  }

  // 見た目は小さく、押せる場所は44px（まわりは透明）
  function swapButton(onopen) {
    return el('button', { type: 'button', class: 'swap-open', 'data-key': 'swap-open', 'aria-label': '補欠と入れ替える', onclick: onopen }, [
      el('span', { class: 'swap-face' }, [text('', '入れ替え')]),
    ]);
  }

  // ---- 引き直す ----

  // 札の右上。残りが 0 なら、出さない。続けて2回押しても、2回は引かない（連打よけ）
  function redealButton(race, ondeal, resting) {
    if (!race.dealsLeft) return null;
    return el('button', {
      type: 'button', class: 'redeal', 'data-key': 'deal', 'aria-disabled': resting ? 'true' : null,
      onclick: resting ? null : function (event) { if (!ui.tapGuard.blocks(event)) ondeal(event); },
    }, [el('span', { class: 'redeal-face' }, [text('redeal-what', '引き直す'), text('redeal-left', 'あと' + race.dealsLeft + '回')])]);
  }

  // 走者か補欠の札。o：{ key, member, head（左上の言葉）, badge: 区間の板にするか, fit（その区間の swap.fits。なければ秒を出さない）, picked, onclick }
  function swapCell(o) {
    return el('button', { type: 'button', class: 'swap-cell', 'data-key': o.key, 'aria-pressed': String(o.picked), onclick: o.onclick }, [
      el('span', { class: 'swap-line' }, [text(o.badge ? 'swap-no' : 'swap-head-text', o.head), o.fit ? el('strong', { class: 'swap-sec', 'data-nowrap': true, text: ui.diff(o.fit.sec) }) : null]),
      el('span', { class: 'swap-line' }, [el('span', { class: 'swap-name', 'data-name': true, text: o.member.name }), text('', o.member.grade + '年')]),
      o.fit && o.fit.slip !== null ? text('swap-slip', parts.hazard().label + ' ' + o.fit.slip + '%') : null,
    ]);
  }

  // いまの走者とくらべて（fit どうしの sec の差）。速いか遅いかを言うのは、この見出しだけ（札の秒は色分けしない。「−9秒」が赤いと、読み違える）
  function versus(diff) {
    return diff ? 'いまより ' + ui.span(diff) + (diff < 0 ? '速い' : '遅い') : 'いまと同じ速さ';
  }

  // すすめの理由（view.race.advice の reason.key ごとに1つ）。天候は、名前（寒い・暑い）のままでは文にならないので、ここで言いかえる
  var STRONG_IN = { cold: '寒さ', hot: '暑さ' };
  function adviceText(race) {
    var a = race.advice;
    var into = ui.surname(a.in.name);
    var weather = race.weather[race.swap.leg];
    switch (a.reason.key) {
      case 'slip': return a.reason.section.name + 'の' + ui.surname(a.out.name) + 'は、' + parts.hazard().label + 'しやすい';
      case 'weather': return into + 'は、' + (STRONG_IN[weather.key] || weather.label) + 'に強い';
      default: return into + 'のほうが速い';
    }
  }
  // 選んでいるのが、すすめの組か
  function advised(race, picks) {
    return picks.out === race.advice.section && picks.in === race.advice.in.id;
  }

  // picks：local.swap。onchange(picks) で選び直し、onclose() で閉じる
  function swapPanel(view, picks, onchange, onclose) {
    var race = view.race;
    var swap = race.swap;
    function fitOf(id, no) { return find(swap.fits[id], 'section', no); }
    function memberOf(id) { return find(view.members, 'id', id); }
    var now = picks.out && fitOf(race.lineup[picks.out - 1].memberId, picks.out);
    // すすめの組だけは、転倒の見込みも入れた秒（advice.sec）で言う（ほかの組は、2人の秒の差だけ。転倒の見込みは札に並ぶ）
    var guide = !picks.out ? '走者を選ぶ' : !picks.in ? '補欠を選ぶ' : advised(race, picks) ? '約' + ui.span(race.advice.sec) + '速くなる見込み' : versus(fitOf(picks.in, picks.out).sec - now.sec);
    return el('section', { class: 'swap' }, [
      el('div', { class: 'swap-top' }, [
        el('div', {}, [
          el('p', { class: 'swap-day' }, [text('', dayName(swap.leg)), parts.weather(race.weather[swap.leg])]),
          el('p', { class: 'swap-guide', role: 'status', 'data-nowrap': true, text: guide }),
        ]),
        parts.button({ label: 'やめる', key: 'swap-close', onclick: onclose }),
      ]),
      el('p', { class: 'pick-reason swap-reason' }, [text('pick-best', 'おすすめ'), text('', adviceText(race))]),
      el('div', { class: 'swap-cols' }, [
        el('div', { class: 'swap-col', role: 'group', 'aria-label': '走者' }, [el('h2', { text: '走者' })].concat(swap.sections.map(function (no) {
          var id = race.lineup[no - 1].memberId;
          return swapCell({
            key: 'swap-out-' + no, member: memberOf(id), head: sectionOf(race, no).name, badge: true, fit: fitOf(id, no),
            picked: picks.out === no, onclick: function () { onchange({ out: picks.out === no ? null : no, in: picks.in }); },
          });
        }))),
        el('div', { class: 'swap-col', role: 'group', 'aria-label': '補欠' }, [el('h2', { text: '補欠' })].concat(swap.bench.map(function (id) {
          var fit = picks.out ? fitOf(id, picks.out) : null;
          return swapCell({
            key: 'swap-in-' + id, member: memberOf(id), head: fit ? sectionOf(race, picks.out).name + 'なら' : parts.suits(memberOf(id).sections) + '向き', fit: fit,
            picked: picks.in === id, onclick: function () { onchange({ out: picks.out, in: picks.in === id ? null : id }); },
          });
        }))),
      ]),
    ]);
  }

  // 襷がつながらない線（順位表の線）まで、自分の大学が、あと HURRY 秒を切っているか。線を数えない区間の前（handoff.counts が偽）は、いつも偽
  var HURRY = 60;
  function closeTo(race) {
    var h = race.handoff;
    return h.counts && h.leftSec !== null && !race.nextHandoffLost && h.leftSec > 0 && h.leftSec < HURRY;
  }

  // 次の区間を走る人と、声の3枚の札。8区間のどこでも同じ形で、走っているあいだも、押す前と同じ物を同じ場所に残す。view：その区間を走る前のもの。
  // o：{ chosen: 選んでいる札の key, onchoose, onswap: 入れ替えを開く, ondeal: 引き直す, resting: 演出のあいだ（選べない見た目）, dealt: calls のもの（なければ null） }
  function relay(view, o) {
    var race = view.race;
    var section = sectionOf(race, race.next);
    var lost = !o.resting && race.nextHandoffLost;
    // 自分の大学が、復路の一斉スタートに入っている（5区の前だけ）
    var mass = race.massStart && race.massStart.mine ? '一斉スタート（先頭の' + ui.span(race.massStart.limitSec) + 'あと）' : null;
    var swap = race.advice && !o.resting ? swapButton(o.onswap) : null;
    var redeal = redealButton(race, o.ondeal, o.resting);
    var member = race.lineup[race.next - 1];
    var me = strength(race, null);
    // 入れ替えの知らせは、入れ替えたその朝（その日の最初の区間の前）だけ
    var noted = race.sections.filter(function (s) { return s.leg === section.leg; })[0] === section ? swapNote(race, section.leg) : null;
    return el('section', { class: 'relay hand', 'data-glow': glow(race, o.dealt), 'data-swap': !!swap, 'data-redeal': !!redeal, 'data-tight': member.name.length > 5, 'data-tighter': member.name.length > 6 }, [
      el('div', { class: 'relay-runner' }, [
        text('relay-no', section.name),
        el('span', { class: 'relay-name', 'data-name': true, text: member.name }),
        text('relay-grade', member.grade + '年'),
        parts.rank(me.rank, me.value),
        orderOf(race),
        // 称号は、残りの幅に入るときだけ見える（入らなければ、次の行に折れて、行の外に隠れる）。入れ替えのボタンがある朝は、出さない
        race.advice ? null : honorOf(memberOf(view, race.next)),
      ]),
      // せまいので、前後の校の行は、知らせがあれば、それと入れ替える（差は窓に、一斉スタートの校の数は順位表に出ている）
      lost ? el('p', { class: 'lost-chip', role: 'status', 'data-nowrap': true }, ['襷がつながらない', el('span', { class: 'lost-more', text: '（繰り上げスタート）' })])
        : noted ? el('p', { class: 'neighbors noted', 'data-nowrap': true }, [noted])
          : mass ? el('p', { class: 'mass', role: o.resting ? null : 'status', 'data-nowrap': true, text: mass }) : neighbors(race),
      calls(race, o.chosen, o.onchoose, o.resting, o.dealt),
      swap,
      redeal,
    ]);
  }

  // sash の段より前：いま走っている部員（走り終えた部員）。
  // 走る前の view で描く（区間賞の称号や、次の区間の材料は、走った瞬間に view に入るので、あとの view で描くと、リールが止まる前に分かってしまう）
  function running(view, cue) {
    return relay(cue.before, { chosen: lastOf(view.race).call, onchoose: function () {}, resting: true, dealt: null });
  }

  // sash の段：襷の色の帯が、走り終えた部員（左）から次の部員（右）へ渡る。繰り上げなら、途中で2つに切れる
  function handoff(view) {
    var race = view.race;
    var lost = race.nextHandoffLost;
    var newDay = !lost && sectionOf(race, lastOf(race).section).leg !== sectionOf(race, race.next).leg;
    function side(no) {
      return el('div', { class: 'baton-side' }, [
        text('relay-no', find(race.sections, 'no', no).name),
        el('span', { class: 'relay-name', 'data-name': true, text: race.lineup[no - 1].name }),
      ]);
    }
    return el('section', { class: 'relay' }, [
      el('p', { class: lost ? 'relay-title lost' : 'relay-title', 'data-nowrap': true, text: lost ? LOST : '襷をつなぐ' + (newDay ? '（ここから2日目の復路）' : '') }),
      el('div', { class: lost ? 'baton lost' : 'baton', 'data-sash': view.school.color, 'data-spare': spare(race, lastOf(race).section) }, [
        side(lastOf(race).section),
        side(race.next),
        el('div', { class: 'baton-track', 'aria-hidden': 'true' }, [
          el('span', { class: 'baton-band' }),
          lost ? el('span', { class: 'baton-band torn' }) : null,
        ]),
      ]),
    ]);
  }

  // 全部の区間が終わったあと
  function finish(race) {
    return el('section', { class: 'relay finish', role: 'status' }, [
      el('p', { 'data-nowrap': true, text: race.sections.length + '区間を走り終えた' }),
      el('p', { class: 'finish-rank', 'data-nowrap': true, text: '総合' + race.rank + '位' }),
      el('p', { 'data-nowrap': true, text: '合計 ' + ui.time(find(race.standings, 'isMine', true).total) }),
    ]);
  }

  // 見本の条件
  // 札を配られていて、おすすめが key か
  function advises(v, key) {
    return !v.race.done && find(v.race.choices, 'best', true).call === key;
  }
  // 配られた3枚に、レア度 rare の札があるか
  function holds(v, rare) {
    return v.race.choices.some(function (c) { return c.rare === rare; });
  }
  function between(v) { return !!v.race.ahead && !!v.race.behind && !v.race.nextHandoffLost; }
  // 直前の区間で声をかけていて、効いた秒の向きが way（1 は速くなった、−1 は裏目）か
  function called(v, way) {
    return v.race.runs.length > 0 && !!lastRun(v).call && Math.sign(-lastRun(v).callSec) === way;
  }
  function lastRun(v) { return lastOf(v.race); }
  function nextRunner(v) { return memberOf(v, v.race.next); }
  // n 区間を走り終えて、次を走る前
  function ran(n) {
    return function (v) { return v.phase === 'race' && !v.race.done && v.race.runs.length === n; };
  }
  function isSnow(weather) { return weather.key === Dopa.config.race.accident.weather; }
  // 往路が終わって、復路の前
  function overnight(v) {
    var r = v.race;
    return v.phase === 'race' && r.next > 1 && r.sections[r.next - 1].leg === 'back' && r.sections[r.next - 2].leg === 'out';
  }

  var RISE = {
    what: '3区が快走と区間賞で、順位が上がる', seed: 85, press: true, until: ran(2),
    want: function (v, before) { return lastRun(v).tier === 'fast' && lastRun(v).isPrize && v.race.rank < before.race.rank; },
  };

  // 画面の枠に、その日の天候の印を付ける（地の色が変わる。台の色は、台に出ている結果の日の天候）
  function tinted(race, cue, o) {
    var screen = parts.screen(o);
    screen.setAttribute('data-weather', race.weather[today(race, cue)].key);
    return screen;
  }
  ui.registerScreen('race', {
    render: function (local, cue) {
      var view = ui.view();
      var race = view.race;
      var placed = reached(cue, 'rank') ? race : cue.before.race; // 番号と順位表の側の値
      var chosen = cue ? null : chosenOf(race, local);
      function onchoose(key) {
        local.call = key;
        ui.redraw();
      }
      function onswap(picks) {
        local.swap = picks;
        ui.redraw();
      }
      var picks = race.swap && !cue ? local.swap : null;
      if (picks) {
        return tinted(race, cue, {
          name: 'race',
          head: parts.hud(view),
          body: [swapPanel(view, picks, onswap, function () { onswap(null); })],
          foot: [parts.button({
            label: '入れ替える', key: 'swap', primary: true, disabled: !picks.out || !picks.in,
            onclick: function (event) { ui.act({ type: 'swap', section: picks.out, memberId: picks.in }, event); },
          })],
        });
      }
      // 開くときも、もどるときも、連打よけを始める（「本番にもどる」と「スピン」は同じ場所にある。2度押しで次の区間を走らせない）
      function onlog(open) {
        local.log = open;
        ui.redraw();
        ui.tapGuard.start();
      }
      if (local.log && !cue && race.standings) {
        return tinted(race, cue, {
          name: 'race',
          head: parts.hud(view),
          body: [ui.raceLog(race, accidents(race))],
          foot: [parts.button({ label: '本番にもどる', key: 'log-close', primary: true, onclick: function () { onlog(false); } })],
        });
      }
      var dealing = during(cue, 'charge') || during(cue, 'deal');
      var screen = tinted(race, cue, {
        name: 'race',
        head: parts.hud(view),
        body: during(cue, 'sky') ? [sky(race)] : [
          el('div', { class: 'live' }, [
            relayView(view, placed, cue),
            el('div', { class: 'middle' }, [machine(view, cue), side(race, placed, cue, function () { onlog(true); })]),
            during(cue, 'sash') ? handoff(view)
              : cue && !dealing ? running(view, cue)
                : race.done ? finish(race) : relay(view, {
                  chosen: chosen, onchoose: onchoose, resting: false,
                  onswap: function () { onswap({ out: race.advice.section, in: race.advice.in.id }); },
                  ondeal: function (event) { ui.act({ type: 'deal' }, event); },
                  dealt: dealing ? {
                    turn: during(cue, 'deal') ? cue.step : 0, step: ui.motion.ms.race.deal / DEAL_STEPS,
                    great: cue.beats.indexOf('charge') >= 0, fresh: during(cue, 'charge') || (cue.beats.indexOf('charge') < 0 && !cue.step),
                  } : null,
                }),
          ]),
        ],
        foot: [
          parts.button({
            label: cue ? ui.motion.skipLabel : race.done ? '結果へ' : quoted(race, { call: chosen }) + 'でスピン',
            key: 'go',
            primary: true,
            onclick: function (event) { ui.act(race.done ? { type: 'next' } : { type: 'run', call: chosen }, event); },
          }),
        ],
      });
      if (chosen) screen.setAttribute('data-call', find(race.choices, 'call', chosen).rare); // 主ボタンの色（めくれ終わるまで付けない）
      return screen;
    },
    // 順位が変わらなければ rank はない（1区のあとは必ずある）。最後の区間のあとは、渡す相手がいない。
    // 天候が発表されるのは、区間エントリーのあとと、往路の最後の区間のあと。札は、そのあと（引き直したときは、札だけ）
    beats: function (cue) {
      var run = cue.find('sectionRun');
      var dealt = cue.find('dealt');
      var top = Dopa.config.call.rares.slice(-1)[0];
      var great = dealt && dealt.cards.some(function (key) { return find(Dopa.config.call.kinds, 'key', key).rare === top; });
      var announced = [].concat(cue.find('weatherSet') ? 'sky' : [], great ? 'charge' : [], dealt ? 'deal' : []);
      if (!run) return announced;
      return ['reel'].concat(cue.find('accident') ? 'slip' : [], 'gap', run.rankBefore === run.rankAfter ? [] : 'rank', cue.find('raceFinished') ? [] : 'sash', announced);
    },
    steps: { reel: SPIN_STEPS + 1, deal: DEAL_STEPS },
    skipTo: ['charge', 'deal'], // 札がめくれる所は、飛ばしても見せる
    running: true, // 走者の足は、待っているあいだも動く
    sample: {
      what: '1区の前で、晴れ。走者に称号がある', seed: 174, ai: ui.sample.STRONG, until: function (v) { return v.phase === 'race' && v.year > 1 && !v.race.runs.length; },
      want: function (v) { return v.race.weather.out.key === 'sunny' && nextRunner(v).titles.length > 0; },
    },
    presets: [
      {
        // 「行け！」がおすすめで、はじめから選ばれている
        preset: 'mid',
        sample: {
          what: '4区の前で、前と後ろに校がいて、おすすめが「行け！」', seed: 5, until: ran(3),
          want: function (v) { return advises(v, 'push') && between(v) && !isSnow(v.race.weather.out); },
        },
      },
      {
        // 激レアが出た。金の札が、おすすめで選ばれている
        preset: 'rare',
        sample: { what: '3区の前で、激レアの札がある', seed: 5, until: ran(2), want: function (v) { return holds(v, 'super') && !holds(v, 'dopa') && between(v); } },
      },
      {
        // ドパ級が出た。台ごと光る
        preset: 'dopa',
        sample: { what: '往路の途中で、ドパ級の札がある', seed: 1, until: function (v) { return v.phase === 'race' && v.race.next > 1 && v.race.next < 5 && holds(v, 'dopa'); }, want: between },
      },
      {
        // 引き直しを使い切った所。「引き直す」のボタンがない
        preset: 'again',
        sample: { what: '引き直しを3回使ったばかりで、残りが0', seed: 2, ai: { call: 'dealer' }, until: function (v) { return v.phase === 'race' && !v.race.dealsLeft; }, want: between },
      },
      {
        // 声が効いて、速くなった
        preset: 'called',
        sample: {
          what: '5区で、レア以上の札が効いて速くなった', seed: 1, ai: { call: 'advised' }, until: ran(5),
          want: function (v) { return called(v, 1) && find(v.race.calls, 'key', lastRun(v).call).rare !== 'normal' && !lastRun(v).accident && !v.race.nextHandoffLost; },
        },
      },
      {
        // 声が裏目に出た。2日目の朝なので、往路の順位も並ぶ（下の帯の文字がいちばん多い）
        preset: 'backfire',
        sample: { what: '4区で声をかけて、裏目に出た', seed: 6, ai: { call: 'advised' }, until: ran(4), want: function (v) { return called(v, -1); } },
      },
      {
        // 首位で、最後の区間の前。前の校がいないので、札の中は「抜かれる」だけ
        preset: 'anchor',
        sample: { what: '最後の区間の前で、首位', seed: 175, until: ran(7), want: function (v) { return v.race.rank === 1; } },
      },
      {
        preset: 'top',
        sample: {
          what: '往路が終わって、首位で往路優勝。直前が区間新', seed: 42, until: overnight,
          want: function (v) { return v.race.rank === 1 && v.race.legs.out.won && lastRun(v).isRecord; },
        },
      },
      {
        preset: 'handoff',
        sample: {
          what: '最後の区間が繰り上げスタート', seed: 5310, ai: ui.sample.WEAK, until: ran(7),
          want: function (v) { return v.race.nextHandoffLost; },
        },
      },
      {
        // 往路で大きくおくれて、2日目の朝は一斉スタート
        preset: 'mass',
        sample: {
          what: '5区の前で、自分の大学が一斉スタートに入る', seed: 6, ai: ui.sample.WEAK, until: overnight,
          want: function (v) { return !!v.race.massStart && v.race.massStart.mine; },
        },
      },
      {
        // 自分の大学が、襷がつながらない線のすぐ手前（線の字が「あと○秒で」になる）
        preset: 'near',
        sample: {
          what: '6区か7区の前で、襷がつながらない線まで1分を切っている', seed: 521, ai: ui.sample.WEAK,
          until: function (v) { return v.phase === 'race' && (v.race.next === 6 || v.race.next === 7) && v.race.handoff.counts && v.race.handoff.leftSec !== null && v.race.handoff.leftSec > 0 && v.race.handoff.leftSec < HURRY; },
        },
      },
      {
        // 自分の大学も線を超えて、次の区間が繰り上げスタート
        preset: 'late',
        sample: {
          what: '6区か7区の前で、自分の大学が線を超えた', seed: 17519, ai: ui.sample.WEAK, until: function (v) { return v.phase === 'race' && v.race.next > 5 && v.race.nextHandoffLost && v.race.handoff.counts; },
          want: function (v) { return v.race.handoff.leftSec <= 0; },
        },
      },
      {
        preset: 'done',
        sample: {
          what: '全部の区間が終わり、最後の区間が区間賞。2日目が暑い', seed: 91, until: function (v) { return v.phase === 'race' && v.race.done; },
          want: function (v) { return lastRun(v).isPrize && v.race.weather.back.key === 'hot'; },
        },
      },
      {
        // 順位表を押して開いた所。区間ごとの順位（まだの区間は「—」）、往路と復路、全16校
        preset: 'log',
        sample: {
          what: '6区の前で、直前に3校以上がアクシデント。自分の大学は真ん中あたり', seed: 5, until: ran(5),
          want: function (v) { return accidents(v.race).length >= 3 && !!v.race.legs.out && v.race.rank > 3 && v.race.rank < 13; },
        },
        open: function () { return { log: true }; },
      },
      {
        // 雪の5区の前。札の中に、転倒の見込みもある。「落ち着け」がおすすめ
        preset: 'snow',
        sample: {
          what: '2日目が雪で、前と後ろに校がいて、おすすめが「落ち着け」', seed: 16, until: overnight,
          want: function (v) { return isSnow(v.race.weather.back) && advises(v, 'calm') && !!v.race.ahead && !!v.race.behind; },
        },
      },
      {
        // すすめのある朝（まれ）。次の走者の札の右上に、入れ替えのボタン
        preset: 'advice',
        sample: { what: '5区の前で、補欠との入れ替えにすすめがある', seed: 79, until: overnight, want: function (v) { return !!v.race.advice; } },
      },
      {
        // そのボタンを押したところ。すすめの組が選ばれていて、理由が付く（いちばん文字が多い）
        preset: 'swap',
        sample: {
          what: '1日目が雪で、補欠が4人いて、4区の走者が転びやすいので、入れ替えにすすめがある', seed: 30, until: ran(0),
          want: function (v) { return !!v.race.advice && v.race.advice.reason.key === 'slip' && v.race.swap.bench.length === 4; },
        },
        open: function () {
          var a = ui.view().race.advice;
          return { swap: { out: a.section, in: a.in.id } };
        },
      },
      // ここから、演出の途中で止めたもの
      {
        // 往路のあと、2日目が雪と発表された
        preset: 'sky',
        sample: { what: '往路の最後の区間を走ると、2日目が雪', seed: 3, press: true, until: ran(3), want: function (v) { return isSnow(v.race.weather.back); } },
        hold: { beat: 'sky' },
      },
      {
        // 順位も秒差も、まだ前のまま
        preset: 'slip',
        sample: {
          what: '雪の4区で、自分の大学と、ほかの3校以上にアクシデント', seed: 1, press: true, until: ran(3),
          want: function (v) { return !!lastRun(v).accident && others(v.race).length > 2; },
        },
        hold: { beat: 'slip' },
      },
      {
        // 3区が走っている。順位は前のまま
        preset: 'reel',
        sample: RISE,
        hold: { beat: 'reel' },
      },
      {
        // 順位はまだ前のまま
        preset: 'gap',
        sample: {
          what: '3区がブレーキで、先頭との差が30秒以上広がり、順位も変わる', seed: 6, press: true, until: ran(2),
          want: function (v, before) { return lastRun(v).tier === 'brake' && v.race.leaderGap - before.race.leaderGap >= 30 && v.race.rank !== before.race.rank; },
        },
        hold: { beat: 'gap' },
      },
      {
        preset: 'rank',
        sample: RISE,
        hold: { beat: 'rank' },
      },
      {
        // 襷が、3区から4区へ渡る途中
        preset: 'sash',
        sample: {
          what: RISE.what + '。4区へ襷がつながる', seed: 85, press: true, until: ran(2),
          want: function (v, before) { return RISE.want(v, before) && !v.race.nextHandoffLost; },
        },
        hold: { beat: 'sash' },
      },
      {
        // 次の区間の札が、2枚めくれたところ。3枚目は、まだ裏
        preset: 'deal',
        sample: {
          what: '3区の前の札が、2枚目にレア以上。ドパ級はない', seed: 1, press: true, until: ran(1),
          want: function (v) { return v.race.choices[1].rare !== 'normal' && !holds(v, 'dopa') && !v.race.nextHandoffLost; },
        },
        hold: { beat: 'deal', step: 2 },
      },
      {
        // 3枚にドパ級がある。めくれる前に、台が光って一拍
        preset: 'charge',
        sample: { what: '次の区間の札に、ドパ級がある', seed: 1, press: true, until: function (v) { return v.phase === 'race' && !v.race.done && v.race.next < 4; }, want: function (v) { return holds(v, 'dopa'); } },
        hold: { beat: 'charge' },
      },
      {
        preset: 'lost',
        sample: {
          what: '襷が途切れ、最後の区間が繰り上げスタート', seed: 5310, ai: ui.sample.WEAK, press: true,
          until: function (v) { return v.phase === 'race' && v.race.next === v.race.sections.length - 1; }, want: function (v) { return v.race.nextHandoffLost; },
        },
        hold: { beat: 'sash' },
      },
    ],
  });
})();
