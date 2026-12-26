// 本番の画面（局面 race）＝中継の画面。上から：窓（いまの区間・走っている4校・直前の走者。race-view.js）、左にリールの台・右に順位表（race-board.js）、
// 次の走者と声かけ、主ボタン。高さ560に収める。まとまりごとに高さが決まっていて、何が起きても主ボタンも声のボタンも動かない（CSS）。
// 順位・秒差・区間賞・繰り上げは、どれも view.race の値をそのまま出す。
// 演出（motion.js）の段：reel（リールが止まる）→ slip（アクシデント。だれかに起きたときだけ）→ gap（走者が新しい場所へ。先頭との差）
// → rank（番号と順位表）→ sash（襷が渡る）→ sky（2日目の天候の発表。往路の最後の区間のあとだけ）。区間エントリーから入ったときは sky（1日目の天候）だけ。
// どのまとまりも、まだ来ていない段の値は cue.before.race（走る前の値）で描く：走者の場所は gap から、番号・順位表・往路の順位は rank から新しくなる。
// 襷がつながらない線（先頭から何秒か）と、そこまでの「あと」は、view.race.handoff のまま。線は順位表の中（いま走る区間の襷渡しで数えるときだけ）、
// 「あと」は、その下の次の走者の見出し（超えたら、同じ場所が「襷がつながらない」になる）。演出のあいだは「あと」を出さない
// タイムには転倒の秒が入っているので、転倒が起きうる区間では、起きても起きなくても、reel が終わるまでタイムと区間順位を出さない（veiled）。
// 過去の区間の順位と全16校は、順位表を押したときだけ、窓から次の走者までの場所に出る（ふだんは出さない。D-041）
// 朝の入れ替え：1区の前と5区の前（view.race.swap があるとき）だけ、次の走者の札の右上に小さなボタン。押すと、窓から次の走者までの場所に、
// その日の走者（左）と補欠（右）が出る。秒と転倒の見込みは swap.fits のまま（決まった天候での値）。画面でするのは、2人の sec の差だけ
// local：{ call: 選んだ声の key（なければ声なし）, log: これまでを開いているか,
//          swap: 入れ替えを開いているあいだだけ { out: 選んだ区間の番号, in: 選んだ補欠の id }（まだなら null）}。
// 走るか入れ替えると画面が出し直され、選びは外れる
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

  // 声かけのすぐ上の帯：「転倒 34%（落ち着けなら 17%）」。声を選ぶと、効くほうの数が強く出る
  function slipBand(race, slip, call) {
    return el('p', { class: 'odds-band', 'data-nowrap': true, 'data-calm': call === 'calm' }, [
      parts.hazard().label + ' ',
      el('strong', { class: 'odds-now', text: slip.percent + '%' }),
      '（' + find(race.calls, 'key', 'calm').label + 'なら ',
      el('strong', { class: 'odds-calm', text: slip.calm + '%' }),
      '）',
    ]);
  }

  // ---- リール1本 ----

  // reel の段の3つの区切りのうち、2つは回っていて、最後の1つで止まる
  var SPIN_STEPS = 2;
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

  function callOf(race, run) {
    return run.call ? text('report-call', '「' + find(race.calls, 'key', run.call).label + '」') : null;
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
    return lines(cue ? null : 'status', outward(race, placed, last), [
        line(name.concat(time)),
        line([
          // 転倒しても区間賞なら、1行に入るように「区間1位」を省く（まず起きない）
          last.accident && last.isPrize ? null : text('', '区間' + last.sectionRank + '位'),
          last.isPrize ? text('medal', '区間賞') : null,
          last.isRecord ? text('medal record', '区間新') : null,
          last.accident ? el('span', { class: 'report-slip', 'data-nowrap': true }, [el('span', { class: 'report-label', text: last.accident.label + ' ' }), ui.diff(last.accident.sec)]) : null,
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
      school: view.school,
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

  // 台の右：順位表。1区を走り終えるまでは、今日の天候と、何が効くか（押せるものはない）
  function side(race, placed, cue, onopen) {
    if (!placed.standings) {
      var w = race.weather[sectionOf(race, lastOf(race) ? lastOf(race).section : race.next).leg];
      return el('section', { class: 'morning' }, [text('morning-name', w.label), el('p', { class: 'morning-note' }, noteOf(w))]);
    }
    var up = climbed(cue);
    return ui.raceBoard({
      race: placed,
      slips: reached(cue, 'slip') ? accidents(race) : [],
      showSec: during(cue, 'slip'),
      move: up ? (up > 0 ? '▲' : '▼') + Math.abs(up) : null,
      from: during(cue, 'rank') && cue.live ? cue.before.race.standings : null,
      line: (cue ? cue.before.race : race).handoff.counts, // 演出のあいだは、走った区間の襷渡しのもの
      onopen: onopen,
    });
  }

  // ---- 次の走者と声かけ ----

  // no 区を走る部員（lineup の1行に、いまの本番力と、称号を1つ足して描く）
  function runner(view, no) {
    var member = find(view.members, 'id', view.race.lineup[no - 1].memberId);
    var nerve = find(member.abilities, 'key', 'nerve');
    var title = member.titles[0];
    // data-tight：名前と称号がどちらも長く、幅320 では字を詰める
    return el('div', { class: 'relay-runner', 'data-tight': !!title && member.name.length + title.label.length > 9 }, [
      el('span', { class: 'relay-name', 'data-name': true, text: member.name }),
      text('', member.grade + '年'),
      title ? parts.title(title) : null,
      el('span', { class: 'relay-nerve', 'data-nowrap': true }, [nerve.label + ' ', parts.rank(nerve.rank, nerve.value)]),
    ]);
  }

  // onchoose がなければ、押しても何も選ばれない。resting：演出のあいだの、選べない見た目
  function calls(race, chosen, onchoose, resting) {
    return el('div', { class: 'calls', role: 'group', 'aria-label': '声かけ' }, race.calls.map(function (c) {
      return parts.button({
        label: c.label,
        key: 'call-' + c.key,
        note: c.note,
        pressed: c.key === chosen,
        disabled: !resting && race.callsLeft === 0,
        resting: resting,
        onclick: race.callsLeft === 0 || race.done ? null : function () { onchoose(c.key === chosen ? null : c.key); },
      });
    }).concat(el('p', { class: 'calls-left' }, [text('', '残り'), el('strong', { 'data-nowrap': true, text: race.callsLeft + '回' })])));
  }

  function title(race, prefix) {
    var last = lastOf(race);
    var newDay = last && find(race.sections, 'no', last.section).leg !== find(race.sections, 'no', race.next).leg;
    return race.nextHandoffLost
      ? { lost: true, newDay: false, text: '襷がつながらない（繰り上げスタート）' }
      : { lost: false, newDay: newDay, text: prefix };
  }

  // ---- 朝の入れ替え ----

  // その日にした入れ替え：「入れ替えた：」「雨森→渡会」（姓だけ）。していなければ null
  function swapNote(race, leg) {
    var done = find(race.swaps, 'leg', leg);
    return done ? el('span', { class: 'swap-note' }, [text('', '入れ替えた：'), text('', surname(done.out.name) + '→' + surname(done.in.name))]) : null;
  }
  function surname(name) {
    return name.split(' ')[0];
  }

  // 走者の札。band：声のすぐ上に帯がある（上の行を詰める）。corner：右上に重ねて置くもの（ボタンか、したことの印。なければ null）。札のほかの行は動かない
  function relayCard(band, corner, children) {
    return el('section', { class: 'relay' + (band ? ' banded' : '') + (corner ? ' cornered' : '') }, children.concat(corner));
  }

  // 見た目は小さく、押せる場所は44px（まわりは透明）
  function swapButton(onopen) {
    return el('button', { type: 'button', class: 'swap-open', 'data-key': 'swap-open', onclick: onopen }, [
      el('span', { class: 'swap-face' }, [text('', '補欠と'), text('', '入れ替える')]),
    ]);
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

  // picks：local.swap。onchange(picks) で選び直し、onclose() で閉じる
  function swapPanel(view, picks, onchange, onclose) {
    var race = view.race;
    var swap = race.swap;
    function fitOf(id, no) { return find(swap.fits[id], 'section', no); }
    function memberOf(id) { return find(view.members, 'id', id); }
    var now = picks.out && fitOf(race.lineup[picks.out - 1].memberId, picks.out);
    var guide = !picks.out ? '走者を選ぶ' : !picks.in ? '補欠を選ぶ' : versus(fitOf(picks.in, picks.out).sec - now.sec);
    return el('section', { class: 'swap' }, [
      el('div', { class: 'swap-top' }, [
        el('div', {}, [
          el('p', { class: 'swap-day' }, [text('', dayName(swap.leg)), parts.weather(race.weather[swap.leg])]),
          el('p', { class: 'swap-guide', role: 'status', 'data-nowrap': true, text: guide }),
        ]),
        parts.button({ label: 'やめる', key: 'swap-close', onclick: onclose }),
      ]),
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

  // 襷がつながらない線（順位表の線）まで、自分の大学が、あと何秒か。HURRY 秒を切ったら強く見せる。
  // 線に届いていても、日をまたいだ次の区間は繰り上げにならない（nextHandoffLost でない）ので、そのときは、どれだけ後ろか
  var HURRY = 60;
  function margin(race) {
    var h = race.handoff;
    if (!h.counts || h.leftSec === null || race.nextHandoffLost) return null;
    return el('span', { class: 'margin', 'data-nowrap': true, 'data-hurry': h.leftSec < HURRY }, [h.leftSec > 0 ? el('span', { class: 'margin-what', text: '線まで' }) : null, h.leftSec > 0 ? 'あと ' : '線の後ろ ', el('strong', { text: ui.span(h.leftSec) })]);
  }

  // onswap：入れ替えを開く
  function relay(view, chosen, onchoose, onswap) {
    var race = view.race;
    var t = title(race, '次の走者');
    var note = swapNote(race, sectionOf(race, race.next).leg);
    // 声のすぐ上の帯：転倒の見込みか、2日目の朝の天候の一言。襷がつながらない知らせは札の幅いっぱいに出るので、したことの印はここに出す
    var band = race.nextSlip ? slipBand(race, race.nextSlip, chosen)
      : t.newDay ? el('p', { class: 'note-band' }, noteOf(race.weather[sectionOf(race, race.next).leg]))
        : t.lost && note ? el('p', { class: 'note-band' }, [note]) : null;
    // 帯が見込みでふさがっていれば、知らせの後ろ半分（繰り上げスタート）の場所に、印を出す
    var squeezed = t.lost && note && race.nextSlip;
    return relayCard(band, race.swap ? swapButton(onswap) : t.lost ? null : note, [
      el('p', { class: 'relay-title' + (t.lost ? ' lost' : '') + (squeezed ? ' squeezed' : ''), role: t.lost ? 'status' : null }, [
        text('relay-what', squeezed ? t.text.split('（')[0] : t.text),
        squeezed ? note : margin(race),
      ]),
      runner(view, race.next), band, calls(race, chosen, onchoose, false),
    ]);
  }

  // sash の段より前：いま走っている部員（走り終えた部員）。声は選べない見た目。
  // 部員の行は、走る前の view で描く（区間賞の称号は、走った瞬間に view に入るので、あとの view で描くと、リールが止まる前に分かってしまう）
  function running(view, cue, onchoose) {
    var race = view.race;
    var last = lastOf(race);
    var slip = cue.before.race.nextSlip; // 走る前に見せていた見込みを、走っているあいだも残す
    return relayCard(slip, swapNote(race, sectionOf(race, last.section).leg), [
      el('p', { class: 'relay-title', 'data-nowrap': true, text: spinning(cue) || veiled(cue) || during(cue, 'slip') ? 'いま走っている' : '走り終えた' }),
      runner(cue.before, last.section), slip ? slipBand(race, slip, last.call) : null, calls(race, null, onchoose, true),
    ]);
  }

  // sash の段：襷の色の帯が、走り終えた部員（左）から次の部員（右）へ渡る。繰り上げなら、途中で2つに切れる
  function handoff(view, onchoose) {
    var race = view.race;
    var t = title(race, '襷をつなぐ');
    function side(no) {
      return el('div', { class: 'baton-side' }, [
        text('relay-no', find(race.sections, 'no', no).name),
        el('span', { class: 'relay-name', 'data-name': true, text: race.lineup[no - 1].name }),
      ]);
    }
    return el('section', { class: 'relay' }, [
      el('p', { class: t.lost ? 'relay-title lost' : 'relay-title', 'data-nowrap': true, text: t.text + (t.newDay ? '（ここから2日目の復路）' : '') }),
      el('div', { class: t.lost ? 'baton lost' : 'baton', 'data-sash': view.school.color }, [
        side(lastOf(race).section),
        side(race.next),
        el('div', { class: 'baton-track', 'aria-hidden': 'true' }, [
          el('span', { class: 'baton-band' }),
          t.lost ? el('span', { class: 'baton-band torn' }) : null,
        ]),
      ]),
      calls(race, null, onchoose, true),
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
  function lastRun(v) { return lastOf(v.race); }
  function nextRunner(v) { return find(v.members, 'id', v.race.lineup[v.race.next - 1].memberId); }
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

  // no 区を走ったときに、いちばん速い補欠と、いまの走者との秒の差
  function secAt(swap, id, no) { return find(swap.fits[id], 'section', no).sec; }
  function fastest(swap, no) {
    return swap.bench.reduce(function (a, b) { return secAt(swap, b, no) < secAt(swap, a, no) ? b : a; });
  }
  function gainAt(v, no) {
    var swap = v.race.swap;
    return secAt(swap, fastest(swap, no), no) - secAt(swap, v.race.lineup[no - 1].memberId, no);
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
      var call = local.call ? find(race.calls, 'key', local.call) : null;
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
      return tinted(race, cue, {
        name: 'race',
        head: parts.hud(view),
        body: during(cue, 'sky') ? [sky(race)] : [
          el('div', { class: 'live' }, [
            relayView(view, placed, cue),
            el('div', { class: 'middle' }, [machine(view, cue), side(race, placed, cue, function () { onlog(true); })]),
            during(cue, 'sash') ? handoff(view, onchoose)
              : cue ? running(view, cue, onchoose)
                : race.done ? finish(race) : relay(view, local.call, onchoose, function () { onswap({ out: null, in: null }); }),
          ]),
        ],
        foot: [
          parts.button({
            label: cue ? ui.motion.skipLabel : race.done ? '結果へ' : call ? '「' + call.label + '」でスピン' : 'スピン',
            key: 'go',
            primary: true,
            onclick: function (event) { ui.act(race.done ? { type: 'next' } : { type: 'run', call: call ? call.key : null }, event); },
          }),
        ],
      });
    },
    // 順位が変わらなければ rank はない（1区のあとは必ずある）。最後の区間のあとは、渡す相手がいない。
    // 天候が発表されるのは、区間エントリーのあとと、往路の最後の区間のあと
    beats: function (cue) {
      var run = cue.find('sectionRun');
      var announced = cue.find('weatherSet') ? 'sky' : [];
      if (!run) return [].concat(announced);
      return ['reel'].concat(cue.find('accident') ? 'slip' : [], 'gap', run.rankBefore === run.rankAfter ? [] : 'rank', cue.find('raceFinished') ? [] : 'sash', announced);
    },
    steps: { reel: SPIN_STEPS + 1 },
    running: true, // 走者の足は、待っているあいだも動く
    sample: {
      what: '4年目の1区の前で、晴れ。走者に称号があり、補欠と入れ替えられる', seed: 15, until: function (v) { return v.phase === 'race' && v.year === 4 && !v.race.runs.length; },
      want: function (v) { return v.race.weather.out.key === 'sunny' && nextRunner(v).titles.length > 0 && !!v.race.swap; },
    },
    presets: [
      {
        // 「行け！」を選んだ
        preset: 'mid',
        sample: {
          what: '4区の前。朝に入れ替えていて、直前がブレーキで、前と後ろに校がいて、次の部員の本番力がA以上でない', seed: 40, ai: { swap: 'morning' }, until: ran(3),
          want: function (v) {
            var nerve = find(nextRunner(v).abilities, 'key', 'nerve').rank;
            return v.race.swaps.length > 0 && lastRun(v).tier === 'brake' && !!v.race.ahead && !!v.race.behind && nerve !== 'S' && nerve !== 'A';
          },
        },
        open: function () { return { call: 'push' }; },
      },
      {
        preset: 'top',
        sample: {
          what: '往路が終わって、首位で往路優勝。直前が区間新。補欠と入れ替えられる', seed: 4, until: overnight,
          want: function (v) { return v.race.rank === 1 && v.race.legs.out.won && lastRun(v).isRecord && !!v.race.swap; },
        },
      },
      {
        preset: 'handoff',
        sample: {
          what: '最後の区間が繰り上げスタートで、声の残りが0', seed: 1, ai: { call: 'push' }, until: function (v) { return v.phase === 'race' && v.race.next === v.race.sections.length; },
          want: function (v) { return v.race.nextHandoffLost && v.race.callsLeft === 0; },
        },
      },
      {
        // 自分の大学が、襷がつながらない線のすぐ手前（「あと」が強く出る）
        preset: 'near',
        sample: {
          what: '襷がつながらない線まで1分を切っていて、線を超えた校もいる', seed: 8,
          until: function (v) { return v.phase === 'race' && v.race.handoff.counts && v.race.handoff.leftSec !== null && v.race.handoff.leftSec > 0 && v.race.handoff.leftSec < HURRY; },
          want: function (v) { return v.race.standings.some(function (t) { return t.gapSec >= v.race.handoff.limitSec; }); },
        },
      },
      {
        // 自分の大学も線を超えて、次の区間が繰り上げスタート
        preset: 'late',
        sample: {
          what: '最後の区間より前で、自分の大学が線を超えた', seed: 1, until: function (v) { return v.phase === 'race' && v.race.nextHandoffLost && v.race.handoff.counts; },
          want: function (v) { return v.race.handoff.leftSec <= 0; },
        },
      },
      {
        preset: 'done',
        sample: {
          what: '全部の区間が終わり、最後の区間が区間賞。2日目が暑い', seed: 17, until: function (v) { return v.phase === 'race' && v.race.done; },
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
        // 転倒の見込みと、「落ち着け」のときの見込みが出ている（文字がいちばん詰まった形）
        preset: 'snow',
        sample: {
          what: '2日目も雪で、直前に自分の大学が転倒。声の残りがあり、補欠と入れ替えられる', seed: 28, until: overnight,
          want: function (v) { return isSnow(v.race.weather.back) && !!lastRun(v).accident && v.race.callsLeft > 0 && !!v.race.swap; },
        },
      },
      {
        // 1区の前に入れ替えを開き、4区の走者と、いちばん速くなる補欠を選んだ所（決める前。転倒の見込みも出て、いちばん文字が多い）
        preset: 'swap',
        sample: {
          what: '1日目が雪で、補欠が4人いて、4区を替えると速くなる', seed: 30, until: ran(0),
          want: function (v) { return isSnow(v.race.weather.out) && !!v.race.swap && v.race.swap.bench.length === 4 && gainAt(v, 4) < 0; },
        },
        open: function () { return { swap: { out: 4, in: fastest(ui.view().race.swap, 4) } }; },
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
          what: RISE.what + '。4区へ襷がつながる', seed: 2, press: true, until: ran(2),
          want: function (v, before) { return RISE.want(v, before) && !v.race.nextHandoffLost; },
        },
        hold: { beat: 'sash' },
      },
      {
        preset: 'lost',
        sample: {
          what: '襷が途切れ、最後の区間が繰り上げスタート', seed: 1, ai: { call: 'push' }, press: true,
          until: function (v) { return v.phase === 'race' && v.race.next === v.race.sections.length - 1; }, want: function (v) { return v.race.nextHandoffLost; },
        },
        hold: { beat: 'sash' },
      },
    ],
  });
})();
