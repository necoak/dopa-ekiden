// 本番の画面（局面 race）＝中継の画面。いつも、いちばん上に窓（いまの区間・走っている4校・直前の走者。race-view.js）。その下は、2つの形を行き来する（D-076）：
//   選ぶ時：次に走る人（見るだけ）→「どう声をかける？」→ 札3枚 → 緑の帯（選んだ札で、どうなるか）→ 主ボタン
//   結果を見る時（回しているあいだから、襷を渡すまで。と、全部走り終えたあと）：左にリールの台・右に順位表（race-board.js）、下に走っている人。札は出さない
// 結果を見終わると、自分で「選ぶ時」に替わる（押さなくてよい）。窓の道の高さと、主ボタンの場所は、どちらの形でも同じ。
// 順位・秒差・区間賞・繰り上げは、どれも view.race の値をそのまま出す。
// 演出（motion.js）の段：reel（リールが止まる）→ slip（アクシデント。だれかに起きたときだけ）→ gap（走者が新しい場所へ。先頭との差）
// → rank（番号と順位表）→ sash（襷が渡る）→ sky（2日目の天候の発表。往路の最後の区間のあとだけ）→ charge（ドパ級があるときだけ。めくれる前の一拍）
// → deal（次の区間の札が1枚ずつめくれる）。区間エントリーから入ったときは sky（1日目の天候）から。引き直したときは charge か deal から。
// めくれる前の札の中身と、レア度の予告は、文字にも属性にも出さない（charge の段が始まるまで、ドパ級があることも出さない）。
// どのまとまりも、まだ来ていない段の値は cue.before.race（走る前の値）で描く：走者の場所は gap から、番号・順位表・往路の順位は rank から新しくなる。
// 襷がつながらない線（先頭から何秒か）は、view.race.handoff のまま、順位表の中（いま走る区間の襷渡しで数えるときだけ）。選ぶ時は、1分を切ったら、次に走る人の上に赤い字で「あと○秒で…」
// 声：8区間の全部で、配られた3枚（parts.choose の card）。レア度・おすすめ・理由の種は view.race.choices のまま、配った順に。
// 札の数は1枚に1つ、3枚とも同じ種類（figureOf）。ほかの見込みは、緑の帯の右に。めくれるあいだは、数も帯の中身も出さない（裏の札の良し悪しが分かる）。
// 「引き直す」は問いの右（残り view.race.dealsLeft。0 なら出さない）。声が効いた秒（run.callSec）は、窓の下の帯に、gap の段を過ぎてから
// タイムには転倒の秒が入っているので、転倒が起きうる区間では、起きても起きなくても、reel が終わるまでタイムと区間順位を出さない（veiled）。
// 全16校の順位・過去の区間の順位・直前の走りのくわしい字・次の区間の16校の強さは、「順位表を見る」で開く板にある
// 朝の2択（D-062）：1区か5区の前で、すすめ（view.race.advice）があるときだけ、声の札の代わりに「雨に強い 鷲尾を、6区に入れる？」と聞く。
// 替える（おすすめ。はじめから選ばれている）か、そのまま。答えると、声の札が配られる（札をめくる演出は、答えたあと）。その朝は、もう聞かない（ui.app.answered）
// 天候に強い人が走ったあとは、窓の下の帯に「雨に強い：60秒速く走った」（run.like のまま。声が効いた秒と並ぶ）
// local：{ call: 選んだ声の札の key（押していなければ、おすすめ）, log: 順位表の板を開いているか,
//          answer: 朝の2択で選んでいる札（'swap' か 'keep'。押していなければ 'swap'）}。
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
  // 「選ぶ時」の形か（札がめくれるあいだも）。結果を見る時（reel から sash まで）と、走り終えたあとは、違う
  function choosing(race, cue) {
    return cue ? during(cue, 'charge') || during(cue, 'deal') : !race.done;
  }

  // ---- 天候：発表の段と、その日のあいだの見せ方 ----

  function lastOf(race) {
    return race.runs[race.runs.length - 1];
  }
  function sectionOf(race, no) {
    return find(race.sections, 'no', no);
  }
  function dayNo(leg) {
    return leg === 'out' ? '1日目' : '2日目';
  }
  function dayName(leg) {
    return dayNo(leg) + (leg === 'out' ? '（往路）' : '（復路）');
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
    var node = el('span', { class: good ? 'effect good' : 'effect bad', 'data-nowrap': true }, [
      quoted(race, run) + (good ? 'で ' + ui.span(run.callSec) + (run.like ? '速い' : '速くなった') // 天候に強い人の1文と並ぶときは、短く
        : run.like ? 'が裏目 ' + ui.diff(run.callSec) : 'が裏目。' + ui.span(run.callSec) + 'おそくなった'),
    ]);
    node.setAttribute('data-rare', find(race.calls, 'key', run.call).rare); // レア度の、小さな印
    return node;
  }
  // 天候に強い人が、その天候の日に走って、何秒速くなったか（run.like のまま）。なければ null。せまい所では、CSS が「走った」を、もっとせまければ「速く」も省く
  function liked(run) {
    return run.like && el('span', { class: 'liked', 'data-nowrap': true }, [run.like.label + '：' + ui.span(run.like.sec), el('span', { class: 'said-fast', text: '速く' }), el('span', { class: 'said-end', text: '走った' })]);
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
        line([liked(last), effect(race, last)]),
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
          reached(cue, 'rank') && last.like && !slip ? liked(last) : others(race).length ? text('report-others', othersText(race)) : null, // 並べて入る幅はない
        ]),
    ]);
  }

  // 選ぶ時の、直前の結果の1行。くわしい字（タイム・声の1文・ほかの校）は、順位表の板にある。右の小さい字は、入らなければ次の行に折れて隠れる
  function brief(race) {
    var last = lastOf(race);
    var ranks = race.rankHistory;
    var up = ranks.length > 1 ? ranks[ranks.length - 2] - ranks[ranks.length - 1] : 0;
    var leg = sectionOf(race, last.section).leg !== sectionOf(race, race.next).leg && race.legs.out; // 往路の順位は、2日目の朝だけ
    var kind = last.call && find(race.calls, 'key', last.call);
    var effect = kind && last.callSec ? text(last.callSec < 0 ? 'effect good' : 'effect bad', '「' + kind.label + '」' + ui.diff(last.callSec)) : null;
    if (effect) effect.setAttribute('data-rare', kind.rare);
    return el('div', { class: 'report brief', role: 'status' }, [line([
      text('report-no', sectionOf(race, last.section).name),
      el('span', { class: 'report-name', 'data-name': true, text: ui.surname(last.name) }),
      last.accident ? text('report-slip', last.accident.label + ' ' + ui.diff(last.accident.sec)) : text('', last.tierLabel + ' ' + ui.diff(last.tierSec)),
      last.isRecord ? text('medal record', '区間新') : last.isPrize ? text('medal', '区間賞') : text('', '区間' + last.sectionRank + '位'),
      up ? text('report-move', (up > 0 ? '▲' : '▼') + Math.abs(up)) : null,
      el('span', { class: 'report-more' }, [
        leg ? text(leg.won ? 'report-leg won' : 'report-leg', '往路' + (leg.won ? '優勝' : leg.rank + '位')) : null,
        effect,
        last.like ? text('liked', last.like.label + ' −' + ui.span(last.like.sec)) : null,
      ]),
    ])]);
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
      report: last && choosing(race, cue) ? brief(race) : report(view, placed, cue),
    });
  }

  // 台の右：順位表。1区を走り終えるまでは、その区間を走る16校の強さ（押せるものはない）
  function side(race, placed, cue) {
    if (!placed.standings) return ui.raceField(placed.field, sectionOf(race, placed.field.section).name + 'を走る人の強さ');
    var ran = cue ? cue.before.race : race; // 線と一斉スタートは、走った区間の襷渡しのもの
    var up = climbed(cue);
    return ui.raceBoard({
      race: placed,
      slips: reached(cue, 'slip') ? accidents(race) : [],
      showSec: during(cue, 'slip'),
      move: up ? (up > 0 ? '▲' : '▼') + Math.abs(up) : null,
      from: during(cue, 'rank') && cue.live ? cue.before.race.standings : null,
      handoff: ran.handoff.counts ? ran.handoff : null,
      mass: ran.massStart ? ran.massStart.names.length : 0,
    });
  }

  // ---- 次の走者と、声の札 ----

  // 次に走る部員
  function memberOfId(view, id) { return find(view.members, 'id', id); }
  function memberOf(view, no) { return memberOfId(view, view.race.lineup[no - 1].memberId); }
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
  // 札の数の種類（％は view のまま）。say：緑の帯の言い方
  var ODDS = {
    top8: { label: TOP, say: function (c) { return TOP + 'で渡す ' + c.top8 + '%'; } },
    pass: { label: '前を抜く', say: function (c) { return '前を抜く ' + c.pass + '%'; } },
    passed: { label: '抜かれる', say: function (c, race) { return race.rank + '位を守る ' + (100 - c.passed) + '%'; } },
    slip: { label: parts.hazard().label, say: function (c) { return parts.hazard().label + ' ' + c.slip + '%'; } },
  };
  // いる見込みの種類（前か後ろがいなければ、その種類はない）
  function oddsOf(race) {
    return Object.keys(ODDS).filter(function (key) { return race.choices[0][key] !== null; });
  }
  // 札に出す数は、その場面で効く1種類：1区は「8位以内」。おすすめの理由が「転倒が減る」「抜く」「守る」なら、その数。
  // 決め手がなければ、3枚の差が大きいほう（選ぶと変わるほう）
  function figureOf(race) {
    var keys = oddsOf(race);
    var why = { slip: 'slip', chase: 'pass', guard: 'passed' }[find(race.choices, 'best', true).reason.key];
    if (keys.indexOf('top8') >= 0) return 'top8';
    if (keys.indexOf(why) >= 0) return why;
    function spread(key) {
      var all = race.choices.map(function (c) { return c[key]; });
      return Math.max.apply(null, all) - Math.min.apply(null, all);
    }
    return keys.filter(function (key) { return key !== 'slip'; }).sort(function (a, b) { return spread(b) - spread(a); })[0];
  }
  // 声の3枚の札（配った順のまま）。dealt：めくれる演出のあいだだけ { turn: いま何枚目をめくる番か（0 は、まだ全部裏。4 は、全部めくれたあと）, step: 1枚の長さ（ミリ秒）,
  // great: めくれる前の一拍（charge の段）を通ったか, fresh: 裏の3枚が、いま配られたところか }。
  // めくれるあいだは、くらべた結果（数・おすすめ・選んでいる印）を出さない（まだ裏の札が、よいか悪いかまで分かってしまう）
  function calls(race, chosen, onchoose, dealt) {
    var key = dealt ? null : figureOf(race);
    var open = dealt ? race.choices.slice(0, dealt.turn) : race.choices;
    var box = parts.choose({
      group: 'call', label: '声の札', size: 'card', value: chosen, onchange: onchoose, guard: true,
      options: open.map(function (c) {
        var rare = parts.RARES[c.rare];
        return {
          key: c.call, title: c.label, best: !dealt && c.best, tag: rare && { text: rare, rare: c.rare },
          say: [].concat(rare || [], key ? oddsOf(race).map(function (k) { return ODDS[k].label + ' ' + c[k] + '%'; }) : []),
          figure: key ? { label: ODDS[key].label, value: c[key] + '%' } : { label: '\u00a0', value: '\u00a0' },
        };
      }),
    });
    open.forEach(function (c, i) {
      var opt = box.children[i];
      opt.setAttribute('data-rare', c.rare);
      if (dealt) {
        opt.setAttribute('data-open', '');
        opt.setAttribute('style', '--since: ' + -(dealt.turn - 1 - i) * dealt.step + 'ms');
      } else if (c.best && parts.RARES[c.rare]) { // レア度の印と「おすすめ」は、並べる
        var tag = opt.querySelector('.opt-tag');
        var tags = el('span', { class: 'opt-tags' });
        tag.parentNode.insertBefore(tags, tag);
        tags.appendChild(tag);
        tags.appendChild(text('opt-tag', 'おすすめ'));
      }
    });
    race.choices.slice(open.length).forEach(function () { box.appendChild(el('div', { class: 'opt turned', 'aria-hidden': 'true' }, [parts.cardBack()])); });
    if (dealt && dealt.fresh) box.setAttribute('data-fresh', '');
    return box;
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

  var LOST = '襷がつながらない（繰り上げスタート）';

  // ---- 朝の入れ替え ----

  // その日にした入れ替え：「入れ替えた：」「雨森→渡会」（姓だけ）。していなければ null
  function swapNote(race, leg) {
    var done = find(race.swaps, 'leg', leg);
    return done ? el('span', { class: 'swap-note' }, [text('', '入れ替えた：'), text('', ui.surname(done.out.name) + '→' + ui.surname(done.in.name))]) : null;
  }

  // まだ答えていない、朝の2択があるか（すすめのある朝の、その日の最初の区間の前）。答えは、引き直して画面が出し直されても残す
  function morningOf(view) {
    return view.year + sectionOf(view.race, view.race.next).leg;
  }
  function asking(view) {
    return !!view.race.advice && ui.app.answered !== morningOf(view);
  }
  // すすめる理由（view.race.advice の reason.key ごとに1つ）。入る人の名前の前に付く。文字は config と view のもの
  function whyIn(race) {
    var a = race.advice;
    switch (a.reason.key) {
      case 'like': return a.like.label;
      case 'slip': return parts.hazard().label + 'しにくい';
      case 'weather': return race.weather[race.swap.leg].label.replace(/い$|$/, function (end) { return end ? 'い日に速い' : 'の日に速い'; });
      default: return 'いま速い';
    }
  }
  // 朝の2択：問いと、2枚のカード（顔）。answer：選んでいるほう。onchoose(key)
  function morning(view, answer, onchoose) {
    var race = view.race;
    var a = race.advice;
    function option(key, who, title, sub, slip) {
      var m = memberOfId(view, who.id);
      return { key: key, title: title, sub: sub + '・' + m.grade + '年', best: key === 'swap', face: m.face, sash: view.school.color, figure: slip === null ? null : { label: parts.hazard().label, value: slip + '%' } };
    }
    return [
      parts.ask(whyIn(race) + ' ' + ui.surname(a.in.name) + 'を、' + a.section + '区に入れる？', dayNo(race.swap.leg) + 'の朝'),
      parts.choose({
        group: 'morning', label: '朝の入れ替え', size: 'big', value: answer, onchange: onchoose, guard: true,
        options: [
          option('swap', a.in, ui.surname(a.in.name) + 'に替える', '補欠', a.slip && a.slip.in),
          option('keep', a.out, ui.surname(a.out.name) + 'のまま', 'いまの' + a.section + '区', a.slip && a.slip.out),
        ],
      }),
    ];
  }
  // 答える。声の札は、ここで配られたように見せる（エンジンは、もう配ってある。札をめくる演出は beats が、答えるまで取っておく）
  function answerMorning(view, answer, event) {
    var a = view.race.advice;
    var events = answer === 'swap' ? ui.step({ type: 'swap', section: a.section, memberId: a.in.id }) : [];
    ui.app.answered = morningOf(view);
    var dealt = { type: 'dealt', cards: ui.view().race.choices.map(function (c) { return c.call; }) };
    if (event && event.isTrusted && ui.motion.play(view, events.concat(dealt))) return;
    ui.showState();
  }

  // ---- 引き直す ----

  // 問いの右。残りが 0 なら、出さない。続けて2回押しても、2回は引かない（連打よけ）
  function redealLink(race, ondeal, resting) {
    if (!race.dealsLeft) return null;
    var link = parts.link('引き直す（あと' + race.dealsLeft + '回）', 'deal', resting ? null : function (event) { if (!ui.tapGuard.blocks(event)) ondeal(event); });
    if (resting) link.setAttribute('aria-disabled', 'true');
    return link;
  }

  // 襷がつながらない線まで、自分の大学が、あと HURRY 秒を切っているか。線を数えない区間の前（handoff.counts が偽）は、いつも偽
  var HURRY = 60;
  function closeTo(race) {
    var h = race.handoff;
    return h.counts && h.leftSec !== null && !race.nextHandoffLost && h.leftSec > 0 && h.leftSec < HURRY;
  }

  var RUNNER_FACE = 44;
  // 次の区間を走る人（見るだけ）：顔・名前・力・16校で何番目。上の小さい字は、知らせがあれば、それと入れ替える（一斉スタートの校の数は、順位表に出ている）
  function nextUp(view, resting) {
    var race = view.race;
    var section = sectionOf(race, race.next);
    var member = race.lineup[race.next - 1];
    var me = strength(race, null);
    // 入れ替えの知らせは、入れ替えたその朝（その日の最初の区間の前）だけ
    var noted = race.sections.filter(function (s) { return s.leg === section.leg; })[0] === section ? swapNote(race, section.leg) : null;
    return el('div', { class: 'next-up' }, [
      ui.face(memberOf(view, race.next).face, RUNNER_FACE, spare(race, race.next) ? 'white' : view.school.color), // 途切れたあとは、予備の白い襷
      el('div', { class: 'next-words' }, [
        race.nextHandoffLost && !resting ? el('p', { class: 'lost-chip', role: 'status', 'data-nowrap': true, text: LOST })
          : closeTo(race) && !resting ? el('p', { class: 'lost-chip near', role: 'status', 'data-nowrap': true, text: 'あと' + ui.span(race.handoff.leftSec) + 'おくれると、襷がつながらない' })
          : noted ? el('p', { class: 'next-label', 'data-nowrap': true }, [noted])
            : race.massStart && race.massStart.mine ? el('p', { class: 'mass', role: resting ? null : 'status', 'data-nowrap': true, text: '一斉スタート（先頭の' + ui.span(race.massStart.limitSec) + 'あと）' })
              : el('p', { class: 'next-label', 'data-nowrap': true, text: section.name + 'を走る' }),
        el('p', { class: 'next-line' }, [
          el('span', { class: 'next-name', 'data-name': true, text: member.name }),
          el('span', { class: 'next-power', 'data-nowrap': true }, ['力 ', parts.rank(me.rank, me.value)]),
          text('next-order', race.field.rows.length + '校で ' + race.field.order + '番目'),
        ]),
      ]),
    ]);
  }

  // 選ぶ時：次に走る人 → 問い → 札3枚 → 選んでいる札の一言と、順位表の板へ。
  // o：{ chosen, onchoose, ondeal: 引き直す, onlog: 板を開く, dealt: calls のもの（なければ null） }
  function hand(view, o) {
    var race = view.race;
    var best = find(race.choices, 'best', true);
    return el('section', { class: 'calling', 'data-glow': glow(race, o.dealt) }, [
      nextUp(view, !!o.dealt),
      el('div', { class: 'ask' }, [el('h2', { 'data-nowrap': true, text: 'どう声をかける？' }), redealLink(race, o.ondeal, !!o.dealt)]),
      calls(race, o.dealt ? null : o.chosen, o.onchoose, o.dealt),
      parts.links([
        o.dealt ? null : parts.look(o.chosen === best.call ? reasonOf(race, best) : find(race.calls, 'key', o.chosen).note),
        parts.link(race.standings ? '順位表を見る' : '16校の強さ', 'log-open', o.dealt ? null : o.onlog),
      ]),
    ]);
  }

  // 緑の帯：選んでいる札で、どうなるか。右に、ほかの見込み。めくれるあいだは、場所だけ空けておく
  function outcome(race, chosen) {
    if (!chosen) return parts.change({ lead: '\u00a0', to: '\u00a0' });
    var c = find(race.choices, 'call', chosen);
    var key = figureOf(race);
    return parts.change({
      lead: '「' + c.label + '」なら', to: ODDS[key].say(c, race),
      note: oddsOf(race).filter(function (k) { return k !== key; }).map(function (k) { return ODDS[k].label + ' ' + c[k] + '%'; }),
    });
  }
  // 朝の2択の、緑の帯
  function swapped(race, answer) {
    var a = race.advice;
    return answer === 'swap' ? parts.change({ lead: ui.surname(a.in.name) + 'に替えると、' + a.section + '区は', to: '約' + ui.span(a.sec) + '速い' })
      : parts.change({ lead: ui.surname(a.out.name) + 'のままなら、' + a.section + '区は', to: 'いまのまま' });
  }

  // 結果を見る時（sash の段より前）の、いちばん下：いま走っている部員（走り終えた部員）と、かけた声。
  // 走る前の view で描く（次の区間の材料は、走った瞬間に view に入る）
  function running(view, cue) {
    var before = cue.before;
    var last = lastOf(view.race);
    return el('section', { class: 'relay' }, [el('div', { class: 'next-up' }, [
      ui.face(memberOf(before, last.section).face, RUNNER_FACE, spare(before.race, last.section) ? 'white' : view.school.color),
      el('div', { class: 'next-words' }, [
        el('p', { class: 'next-label', 'data-nowrap': true, text: sectionOf(before.race, last.section).name + 'を走る' }),
        el('p', { class: 'next-line' }, [el('span', { class: 'next-name', 'data-name': true, text: last.name }), last.call ? text('next-call', quoted(before.race, last)) : null]),
      ]),
    ])]);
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
  function finish(race, onlog) {
    return el('section', { class: 'relay finish', role: 'status' }, [
      el('p', { class: 'finish-rank', 'data-nowrap': true, text: '総合' + race.rank + '位' }),
      el('p', { class: 'finish-total' }, [text('', race.sections.length + '区間を走り終えた'), text('', '合計 ' + ui.time(find(race.standings, 'isMine', true).total))]),
      parts.link('順位表を見る', 'log-open', onlog),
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
  // 往路が終わって、復路の前。朝の2択がない日（overnight）と、ある日もない日も（morningAfter）
  function overnight(v) { return morningAfter(v) && !v.race.advice; }
  function morningAfter(v) {
    var r = v.race;
    return v.phase === 'race' && r.next > 1 && r.sections[r.next - 1].leg === 'back' && r.sections[r.next - 2].leg === 'out';
  }

  var RISE = {
    what: '3区が快走と区間賞で、順位が上がる', seed: 2, press: true, until: ran(2),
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
      function onlog() {
        local.log = true;
        ui.redraw();
      }
      var pick = choosing(race, cue);
      var ask = pick && !cue && asking(view);
      var answer = ask ? local.answer || 'swap' : null;
      if (ask || !pick) chosen = null;
      function below() {
        if (ask) return el('section', { class: 'calling morning' }, morning(view, answer, function (key) { local.answer = key; ui.redraw(); }));
        if (!pick) return during(cue, 'sash') ? handoff(view) : cue ? running(view, cue) : finish(race, onlog);
        return hand(view, {
          chosen: chosen, onchoose: onchoose, onlog: onlog,
          ondeal: function (event) { ui.act({ type: 'deal' }, event); },
          dealt: cue ? {
            turn: during(cue, 'deal') ? cue.step : 0, step: ui.motion.ms.race.deal / DEAL_STEPS,
            great: cue.beats.indexOf('charge') >= 0, fresh: during(cue, 'charge') || (cue.beats.indexOf('charge') < 0 && !cue.step),
          } : null,
        });
      }
      var screen = tinted(race, cue, {
        name: 'race',
        head: parts.hud(view),
        body: during(cue, 'sky') ? [sky(race)] : [
          el('div', { class: 'live' }, [
            relayView(view, placed, cue),
            pick ? null : el('div', { class: 'middle' }, [machine(view, cue), side(race, placed, cue)]),
            below(),
          ]),
        ],
        foot: [
          !pick ? null : ask ? swapped(race, answer) : outcome(race, chosen),
          parts.button({
            label: cue ? ui.motion.skipLabel : race.done ? '結果へ' : ask ? (answer === 'swap' ? ui.surname(race.advice.in.name) + 'に替える' : ui.surname(race.advice.out.name) + 'のまま') : quoted(race, { call: chosen }) + 'で走る',
            key: 'go',
            primary: true,
            onclick: function (event) { if (ask) answerMorning(view, answer, event); else ui.act(race.done ? { type: 'next' } : { type: 'run', call: chosen }, event); },
          }),
        ],
      });
      if (chosen) screen.setAttribute('data-call', find(race.choices, 'call', chosen).rare); // 主ボタンの色（めくれ終わるまで付けない）
      if (pick) screen.setAttribute('data-choosing', ''); // 緑の帯のぶん、中身の高さを減らす（CSS）
      return screen;
    },
    // 順位表の板：直前の走り、区間ごとの順位と全16校、次の区間の16校の強さ
    sheet: function (local) {
      if (!local.log) return null;
      var view = ui.view();
      var race = view.race;
      return {
        title: race.standings ? '順位表と、これまでの走り' : '16校の強さ',
        body: [
          race.standings ? el('div', { class: 'lately' }, [report(view, race, null)]) : null,
          race.standings ? ui.raceLog(race, accidents(race), closeTo(race) ? race.handoff.leftSec : null) : null,
          race.field ? ui.raceField(race.field, sectionOf(race, race.field.section).name + 'を走る人の強さ') : null,
        ],
        onclose: function () { local.log = false; ui.redraw(); },
      };
    },
    // 順位が変わらなければ rank はない（1区のあとは必ずある）。最後の区間のあとは、渡す相手がいない。
    // 天候が発表されるのは、区間エントリーのあとと、往路の最後の区間のあと。札は、そのあと（引き直したときは、札だけ）
    beats: function (cue) {
      var run = cue.find('sectionRun');
      var dealt = cue.find('dealt');
      var top = Dopa.config.call.rares.slice(-1)[0];
      var great = dealt && dealt.cards.some(function (key) { return find(Dopa.config.call.kinds, 'key', key).rare === top; });
      var hold = asking(ui.view()); // 朝の2択があるあいだは、札を見せない（答えたあとに、めくる）
      var announced = [].concat(cue.find('weatherSet') ? 'sky' : [], great && !hold ? 'charge' : [], dealt && !hold ? 'deal' : []);
      if (!run) return announced;
      return ['reel'].concat(cue.find('accident') ? 'slip' : [], 'gap', run.rankBefore === run.rankAfter ? [] : 'rank', cue.find('raceFinished') ? [] : 'sash', announced);
    },
    steps: { reel: SPIN_STEPS + 1, deal: DEAL_STEPS },
    skipTo: ['charge', 'deal'], // 札がめくれる所は、飛ばしても見せる
    running: true, // 走者の足は、待っているあいだも動く
    sample: {
      what: '1区の前で、晴れ。走者に称号がある', seed: 69, ai: ui.sample.STRONG, until: function (v) { return v.phase === 'race' && v.year > 1 && !v.race.runs.length && !v.race.advice; },
      want: function (v) { return v.race.weather.out.key === 'sunny' && nextRunner(v).titles.length > 0; },
    },
    presets: [
      {
        // 「行け！」がおすすめで、はじめから選ばれている
        preset: 'mid',
        sample: {
          what: '4区の前で、前と後ろに校がいて、おすすめが「行け！」', seed: 25, until: ran(3),
          want: function (v) { return advises(v, 'push') && between(v) && !isSnow(v.race.weather.out); },
        },
      },
      {
        // 激レアが出た。金の札が、おすすめで選ばれている
        preset: 'rare',
        sample: { what: '3区の前で、激レアの札がある', seed: 20, until: ran(2), want: function (v) { return holds(v, 'super') && !holds(v, 'dopa') && between(v); } },
      },
      {
        // ドパ級が出た。選ぶ所ごと光る
        preset: 'dopa',
        sample: { what: '往路の途中で、ドパ級の札がある', seed: 20, until: function (v) { return v.phase === 'race' && v.race.next > 1 && v.race.next < 5 && holds(v, 'dopa'); }, want: between },
      },
      {
        // 引き直しを使い切った所。「引き直す」のボタンがない
        preset: 'again',
        sample: { what: '引き直しを3回使ったばかりで、残りが0', seed: 1, ai: { call: 'dealer' }, until: function (v) { return v.phase === 'race' && !v.race.dealsLeft; }, want: between },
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
        sample: { what: '4区で声をかけて、裏目に出た', seed: 186, ai: { call: 'advised' }, until: overnight, want: function (v) { return called(v, -1); } },
      },
      {
        // 首位で、最後の区間の前。前の校がいないので、札の数は「抜かれる」で、帯の右に何もない
        preset: 'anchor',
        sample: { what: '最後の区間の前で、首位', seed: 112, until: ran(7), want: function (v) { return v.race.rank === 1; } },
      },
      {
        preset: 'top',
        sample: {
          what: '往路が終わって、首位で往路優勝。直前が区間新', seed: 80, until: overnight,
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
          what: '5区の前で、自分の大学が一斉スタートに入る', seed: 271, ai: ui.sample.WEAK, until: overnight,
          want: function (v) { return !!v.race.massStart && v.race.massStart.mine; },
        },
      },
      {
        // 自分の大学が、襷がつながらない線のすぐ手前（赤い字で「あと○秒おくれると…」）
        preset: 'near',
        sample: {
          what: '6区か7区の前で、襷がつながらない線まで1分を切っている', seed: 1806, ai: ui.sample.WEAK,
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
          what: '全部の区間が終わり、最後の区間が区間賞。2日目が暑い', seed: 192, until: function (v) { return v.phase === 'race' && v.race.done; },
          want: function (v) { return lastRun(v).isPrize && v.race.weather.back.key === 'hot'; },
        },
      },
      {
        // 「順位表を見る」を押した所。直前の走り、区間ごとの順位（まだの区間は「—」）、往路と復路、全16校
        preset: 'log',
        sample: {
          what: '6区の前で、直前に3校以上がアクシデント。自分の大学は真ん中あたり', seed: 9, until: ran(5),
          want: function (v) { return accidents(v.race).length >= 3 && !!v.race.legs.out && v.race.rank > 3 && v.race.rank < 13; },
        },
        open: function () { return { log: true }; },
      },
      {
        // 雪の5区の前。札の数が、転倒の見込み。「落ち着け」がおすすめ
        preset: 'snow',
        sample: {
          what: '2日目が雪で、前と後ろに校がいて、おすすめが「落ち着け」', seed: 38, until: overnight,
          want: function (v) { return isSnow(v.race.weather.back) && advises(v, 'calm') && !!v.race.ahead && !!v.race.behind; },
        },
      },
      {
        // 悪天候の朝の2択：その天候に強い補欠がいる。替えるほうが、はじめから選ばれている
        preset: 'swap',
        sample: { what: '2日目の朝に、その天候に強い補欠と替えるすすめがある', seed: 21, until: morningAfter, want: function (v) { return !!v.race.advice && v.race.advice.reason.key === 'like'; } },
      },
      {
        // 天候に強い部員が、その天候の日に走ったあと。声が効いた秒と並ぶ
        preset: 'like',
        sample: {
          what: '天候に強い部員が走って速くなり、声も効いた', seed: 50, ai: { call: 'advised' }, until: function (v) { return v.phase === 'race' && !v.race.done && v.race.runs.length > 1; },
          want: function (v) { return !!lastRun(v).like && called(v, 1) && !lastRun(v).accident && !v.race.nextHandoffLost && !v.race.advice; },
        },
      },
      // ここから、演出の途中で止めたもの
      {
        // 往路のあと、2日目が雪と発表された
        preset: 'sky',
        sample: { what: '往路の最後の区間を走ると、2日目が雪', seed: 9, press: true, until: ran(3), want: function (v) { return isSnow(v.race.weather.back); } },
        hold: { beat: 'sky' },
      },
      {
        // 順位も秒差も、まだ前のまま
        preset: 'slip',
        sample: {
          what: '雪の4区で、自分の大学と、ほかの3校以上にアクシデント', seed: 5, press: true, until: ran(3),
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
          what: '3区がブレーキで、先頭との差が30秒以上広がり、順位も変わる', seed: 80, press: true, until: ran(2),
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
          what: RISE.what + '。4区へ襷がつながる', seed: 2, press: true, until: ran(2),
          want: function (v, before) { return RISE.want(v, before) && !v.race.nextHandoffLost; },
        },
        hold: { beat: 'sash' },
      },
      {
        // 次の区間の札が、2枚めくれたところ。3枚目は、まだ裏
        preset: 'deal',
        sample: {
          what: '3区の前の札が、2枚目にレア以上。ドパ級はない', seed: 9, press: true, until: ran(1),
          want: function (v) { return v.race.choices[1].rare !== 'normal' && !holds(v, 'dopa') && !v.race.nextHandoffLost; },
        },
        hold: { beat: 'deal', step: 2 },
      },
      {
        // 3枚にドパ級がある。めくれる前に、台が光って一拍
        preset: 'charge',
        sample: { what: '次の区間の札に、ドパ級がある', seed: 20, press: true, until: function (v) { return v.phase === 'race' && !v.race.done && v.race.next < 4; }, want: function (v) { return holds(v, 'dopa'); } },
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
