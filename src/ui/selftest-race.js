// 本番の画面の自己テスト。検査用の1枚 dist/index.test.html にだけ入る。
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var kit = ui.selfTestKit;

  function test(name, fn) {
    ui.registerSelfTest('本番：' + name, fn, { screen: 'race' });
  }
  function one(ctx, selector) {
    return kit.texts(ctx, selector).join('｜');
  }
  function callButton(ctx, key) {
    return ctx.root.querySelector('[data-key="call-' + key + '"]');
  }
  function pressed(ctx) {
    return kit.all(ctx, '.calls [aria-pressed="true"]').map(function (b) { return b.getAttribute('data-key').slice(5); }).join();
  }
  function runnerOf(v) {
    var id = v.race.lineup[v.race.next - 1].memberId;
    return v.members.filter(function (m) { return m.id === id; })[0];
  }
  function memberOf(v, id) {
    return v.members.filter(function (m) { return m.id === id; })[0];
  }
  // 次の走者（走っている部員）の行：称号は、あれば先頭の1つだけ
  function runnerText(m) {
    var nerve = m.abilities.filter(function (a) { return a.key === 'nerve'; })[0];
    return m.name + m.grade + '年' + kit.titlesText(m.titles.slice(0, 1)) + '本番力 ' + nerve.rank + ' ' + nerve.value;
  }
  // section の日にした、朝の入れ替えの印（していなければ ''）
  function noteText(r, section) {
    var done = r.swaps.filter(function (s) { return s.leg === section.leg; })[0];
    return done ? '入れ替えた：' + done.out.name.split(' ')[0] + '→' + done.in.name.split(' ')[0] : '';
  }
  // どの見本からでも同じ大会の、1区の前から始める
  var START = { what: '1区の前', seed: 1, until: function (v) { return v.phase === 'race'; } };
  function fromStart(fn) {
    return kit.restoring(function (ctx) {
      ui.sample.find(START);
      ui.show('race');
      return fn(ctx);
    });
  }

  // ---- 天候とアクシデント（見せ方は企画書6節・10節、docs/api.md 11.2節） ----

  // いちばん新しく走った区間で起きた、ほかの校のアクシデント
  function rivalSlips(r) {
    var last = r.runs[r.runs.length - 1];
    return last ? r.accidents.filter(function (a) { return a.section === last.section && !a.isMine; }) : [];
  }
  // 台の左上：ふつうは大会の名前。直前の区間でほかの校に起きていれば、呼び名ごとの数
  function stripText(v, told) {
    var list = told ? rivalSlips(v.race) : [];
    if (!list.length) return v.raceName;
    var labels = list.map(function (a) { return a.label; }).filter(function (l, i, all) { return all.indexOf(l) === i; });
    return '他校 ' + labels.map(function (l) { return l + list.filter(function (a) { return a.label === l; }).length; }).join('・');
  }
  function oddsText(slip) {
    return slip ? '転倒 ' + slip.percent + '%（落ち着けなら ' + slip.calm + '%）' : '';
  }
  function fallText(x) {
    return x.accident ? x.accident.label + ' ' + ui.diff(x.accident.sec) : '';
  }
  // 画面の地と台の色の印が、見せてよい天候のものか
  function tintProblem(ctx, screen, machine) {
    var got = [ctx.root.querySelector('.screen'), ctx.root.querySelector('.machine')].map(function (n) { return n && n.getAttribute('data-weather'); }).join();
    var want = [screen, machine].join();
    return got === want ? '' : '天候の印が ' + got + '（' + want + ' のはず）';
  }

  // 天候の発表の段。台も順位も声かけもなく、天候だけ
  function skyProblem(ctx) {
    var v = ui.view();
    var r = v.race;
    var leg = r.sections[r.next - 1].leg;
    var w = r.weather[leg];
    var want = (leg === 'out' ? '1日目（往路）' : '2日目（復路）') + 'の天候' + w.label + w.note;
    if (one(ctx, '.body') !== want) return '発表が「' + one(ctx, '.body') + '」（「' + want + '」のはず）';
    if (kit.all(ctx, '.sky')[0].getAttribute('data-weather') !== w.key) return '発表の色が違う';
    return tintProblem(ctx, w.key, '') || kit.hudProblem(ctx) || kit.primaryProblem(ctx, ui.motion.skipLabel) || layoutProblem(ctx);
  }

  // 演出の途中の画面が、その段までの値だけで描かれているか。前の値は cue.before（走る前の view）、あとの値は今回の run
  function beatProblem(ctx, cue) {
    if (ctx.root.getAttribute('data-beat') !== cue.name) return 'data-beat が ' + ctx.root.getAttribute('data-beat');
    if (cue.name === 'sky') return skyProblem(ctx);
    var v = ui.view();
    var r = v.race;
    var run = r.runs[r.runs.length - 1];
    var beat = cue.name;
    var spin = beat === 'reel' && cue.step < 2;
    var odds = cue.before.race.nextSlip;
    var hidden = spin || (beat === 'reel' && !!odds); // 転倒が起きうる区間では、役が止まっても、タイムはまだ
    var told = beat !== 'reel'; // アクシデントを言ってよい
    var mine = r.accidents.filter(function (a) { return a.section === run.section && a.isMine; });
    var rivals = rivalSlips(r);
    var day = r.weather[r.sections[run.section - 1].leg];
    var placed = beat === 'rank' || beat === 'sash' ? r : cue.before.race;
    var none = placed.rank === null ? '—' : 'なし';
    var up = run.rankAfter < (cue.before.race.rank || 0);
    var moved = Math.abs(run.rankAfter - cue.before.race.rank);
    var before = cue.before.race.leaderGap;
    var neighbors = ['ahead', 'behind'].map(function (k, i) {
      return ['前', '後ろ'][i] + (placed[k] ? placed[k].name + ui.span(placed[k].gapSec) : none);
    });
    var who = r.sections[run.section - 1].name + run.name;
    var m = memberOf(cue.before, run.memberId); // 称号は、走る前のもの（新しい称号で、区間賞が先に分からないように）
    var second = r.sections[run.section - 1].leg === 'back';
    var newDay = !r.done && r.sections[r.next - 1].leg !== r.sections[run.section - 1].leg;
    var want = {
      '.strip': stripText(v, told) + (second ? '2日目（復路）' : '1日目（往路）') + day.label,
      '.window': spin ? '' : run.tierLabel + ui.diff(run.tierSec),
      '.run': who + (hidden
        ? (run.call ? '「' + r.calls.filter(function (c) { return c.key === run.call; })[0].label + '」' : '') + '走っている'
        : fallText(run) + ui.time(run.time) + '区間' + run.sectionRank + '位' + (run.isPrize ? '区間賞' : '') + (run.isRecord ? '区間新' : '')),
      '.slips-mine': beat === 'slip' && mine.length ? mine[0].label + ui.diff(mine[0].sec) : '',
      '.slips-others li': beat === 'slip'
        ? rivals.slice(0, 2).map(function (a) { return a.name + a.label + ui.diff(a.sec); }).concat(rivals.length > 2 ? 'ほか' + (rivals.length - 2) + '校' : []).join('｜') : '',
      '.odds-band': beat === 'sash' ? '' : oddsText(odds),
      '.note-band': '',
      '.place': beat === 'slip' ? '' : '総合' + (placed.rank === null ? '—' : placed.rank + '位') +
        (beat === 'rank' && cue.before.race.rank !== null ? (up ? '▲' : '▼') + moved + cue.before.race.rank + '位から' : 'シード権は' + Dopa.config.race.seedRank + '位以内'),
      '.gap': beat === 'slip' ? '' : (beat === 'gap'
        ? ['先頭との差' + ui.span(run.gapAfter)].concat(before === null ? neighbors : [])
        : ['先頭との差' + (placed.rank === null ? '—' : placed.rank === 1 ? 'なし（首位）' : ui.span(placed.leaderGap))].concat(neighbors)).join('｜'),
      '.gap-move': beat === 'gap' && before !== null
        ? ui.span(before) + 'から' + (run.gapAfter > before ? '広がった' : run.gapAfter < before ? '縮んだ' : '変わらない') : '',
      '.half-title': beat === 'slip' ? '' : [['out', '往路'], ['back', '復路']].map(function (x) {
        var leg = placed.legs[x[0]];
        return x[1] + ' ' + (leg ? leg.rank + '位' + (leg.won ? x[1] + '優勝' : '') : '—');
      }).join('｜'),
      '.cell': beat === 'slip' ? '' : r.sections.map(function (s, i) { return s.name + (i < placed.rankHistory.length ? placed.rankHistory[i] + '位' : '—'); }).join('｜'),
      '.relay-title': beat !== 'sash' ? (hidden || beat === 'slip' ? 'いま走っている' : '走り終えた') : r.nextHandoffLost ? '襷がつながらない（繰り上げスタート）' : '襷をつなぐ' + (newDay ? '（ここから2日目の復路）' : ''),
      '.relay-section': beat === 'sash' ? '' : r.sections[run.section - 1].name + r.sections[run.section - 1].trait,
      '.relay-runner': beat === 'sash' ? '' : runnerText(m),
      '.swap-open, .swap': '',
      '.swap-note': beat === 'sash' ? '' : noteText(r, r.sections[run.section - 1]),
      '.baton-side': beat === 'sash' ? who + '｜' + r.sections[r.next - 1].name + r.lineup[r.next - 1].name : '',
      '.calls button': r.calls.map(function (c) { return c.label; }).join('｜'),
      '.calls-left': '残り' + r.callsLeft + '回',
      '.finish': '',
    };
    for (var selector in want) {
      if (one(ctx, selector) !== want[selector]) return beat + '：' + selector + ' が「' + one(ctx, selector) + '」（「' + want[selector] + '」のはず）';
    }
    if (tintProblem(ctx, day.key, day.key)) return beat + '：' + tintProblem(ctx, day.key, day.key);
    if (kit.all(ctx, '.baton-band').length !== (beat !== 'sash' ? 0 : r.nextHandoffLost ? 2 : 1)) return '襷の帯の数が違う';
    if (beat === 'sash' && kit.all(ctx, '.baton')[0].getAttribute('data-sash') !== v.school.color) return '渡る襷の色が違う';
    // disabled のボタンは、押しても演出を飛ばせない
    if (kit.all(ctx, '.calls button').some(function (b) { return b.disabled || b.getAttribute('aria-disabled') !== 'true'; }) || pressed(ctx)) return '声のボタンが選べるように見える';
    return kit.hudProblem(ctx) || kit.primaryProblem(ctx, ui.motion.skipLabel) || layoutProblem(ctx);
  }

  // いま出ている画面が view のとおりか。call は選んでいるはずの声（なければ null）。違えば理由、合っていれば ''
  function problem(ctx, call) {
    if (ui.app.cue) return beatProblem(ctx, ui.app.cue);
    if (ctx.root.hasAttribute('data-beat') || ctx.root.hasAttribute('data-live') || ctx.root.hasAttribute('aria-busy')) return '演出の印が残っている';
    if (one(ctx, '.baton, .gap-move, .place-move, .spin, .slips, .sky, [data-hit], [aria-disabled]')) return '演出の要素が残っている';
    if (ui.app.local.swap) return swapProblem(ctx, ui.app.local.swap);
    var v = ui.view();
    var r = v.race;
    var last = r.runs[r.runs.length - 1];
    var section = r.sections[(r.next || last.section) - 1];
    var shown = last ? r.sections[last.section - 1] : section; // 台に出ている結果の区間（往路の最後の区間のあとも1日目）
    var none = last ? 'なし' : '—';
    var today = r.weather[section.leg]; // 次に走る日の天候
    var newDay = !r.done && !!last && shown.leg !== section.leg;
    var want = {
      '.strip': stripText(v, true) + (shown.leg === 'out' ? '1日目（往路）' : '2日目（復路）') + r.weather[shown.leg].label,
      '.window': last ? last.tierLabel + ui.diff(last.tierSec) : '？',
      '.run': last
        ? r.sections[last.section - 1].name + last.name + fallText(last) + ui.time(last.time) + '区間' + last.sectionRank + '位' + (last.isPrize ? '区間賞' : '') + (last.isRecord ? '区間新' : '')
        : today.label + today.note,
      '.odds-band': oddsText(r.nextSlip),
      '.note-band': newDay && !r.nextSlip ? today.note : '',
      '.place': '総合' + (last ? r.rank + '位' : '—') + 'シード権は' + Dopa.config.race.seedRank + '位以内',
      '.gap': [
        '先頭との差' + (!last ? '—' : r.rank === 1 ? 'なし（首位）' : ui.span(r.leaderGap)),
        '前' + (r.ahead ? r.ahead.name + ui.span(r.ahead.gapSec) : none),
        '後ろ' + (r.behind ? r.behind.name + ui.span(r.behind.gapSec) : none),
      ].join('｜'),
      '.half-title': [['out', '往路'], ['back', '復路']].map(function (x) {
        var leg = r.legs[x[0]];
        return x[1] + ' ' + (leg ? leg.rank + '位' + (leg.won ? x[1] + '優勝' : '') : '—');
      }).join('｜'),
      '.cell': r.sections.map(function (s, i) { return s.name + (i < r.rankHistory.length ? r.rankHistory[i] + '位' : '—'); }).join('｜'),
      '.finish': r.done ? r.sections.length + '区間を走り終えた総合' + r.rank + '位合計 ' + ui.time(r.standings[r.rank - 1].total) : '',
    };
    var next = '結果へ';
    if (r.done) {
      if (kit.all(ctx, '.calls, .relay-runner, .relay-section').length) return '走り終えたのに、声かけか次の区間が出ている';
    } else {
      want['.relay-title'] = r.nextHandoffLost ? '襷がつながらない（繰り上げスタート）' : newDay ? '次の走者（2日目）' + today.label : '次の走者';
      want['.relay-section'] = section.name + (r.nextHandoffLost && noteText(r, section) || section.trait);
      want['.relay-runner'] = runnerText(runnerOf(v));
      want['.swap-open'] = r.swap ? '補欠と入れ替える' : '';
      want['.swap-note'] = r.swap ? '' : noteText(r, section);
      want['.calls .note'] = r.calls.map(function (c) { return c.note; }).join('｜');
      want['.calls button'] = r.calls.map(function (c) { return c.label; }).join('｜');
      want['.calls-left'] = '残り' + r.callsLeft + '回';
      if (pressed(ctx) !== (call || '')) return '選んでいる声が「' + pressed(ctx) + '」';
      var off = kit.all(ctx, '.calls button').filter(function (b) { return b.disabled; }).length;
      if (off !== (r.callsLeft ? 0 : r.calls.length)) return '押せない声のボタンが ' + off + ' 個';
      next = call ? '「' + r.calls.filter(function (c) { return c.key === call; })[0].label + '」でスピン' : 'スピン';
    }
    for (var selector in want) {
      if (one(ctx, selector) !== want[selector]) return selector + ' が「' + one(ctx, selector) + '」（「' + want[selector] + '」のはず）';
    }
    var band = kit.all(ctx, '.odds-band')[0];
    if (band && band.hasAttribute('data-calm') !== (call === 'calm')) return '「落ち着け」のときの見込みが、選んだとおりに強調されていない';
    return tintProblem(ctx, today.key, r.weather[shown.leg].key) || kit.hudProblem(ctx) || kit.primaryProblem(ctx, next) || layoutProblem(ctx);
  }

  // 朝の入れ替えを開いた画面が、view.race.swap のとおりか。picks：選んでいる { out: 区間の番号, in: 補欠の id }（まだなら null）
  function swapProblem(ctx, picks) {
    var v = ui.view();
    var r = v.race;
    var s = r.swap;
    function fitOf(id, no) { return s.fits[id].filter(function (f) { return f.section === no; })[0]; }
    function runnerAt(no) { return r.lineup[no - 1].memberId; }
    function cell(head, id, fit) {
      var m = memberOf(v, id);
      return head + (fit ? ui.diff(fit.sec) : '') + m.name + m.grade + '年' + (fit && fit.slip !== null ? '転倒 ' + fit.slip + '%' : '');
    }
    var diff = picks.out && picks.in && fitOf(picks.in, picks.out).sec - fitOf(runnerAt(picks.out), picks.out).sec;
    var want = {
      '.swap-day': (s.leg === 'out' ? '1日目（往路）' : '2日目（復路）') + r.weather[s.leg].label,
      '.swap-guide': !picks.out ? '走者を選ぶ' : !picks.in ? '補欠を選ぶ' : diff ? 'いまより ' + ui.span(diff) + (diff < 0 ? '速い' : '遅い') : 'いまと同じ速さ',
      '.swap-col h2': '走者｜補欠',
      '.swap-col:first-child button': s.sections.map(function (no) { return cell(r.sections[no - 1].name, runnerAt(no), fitOf(runnerAt(no), no)); }).join('｜'),
      '.swap-col:last-child button': s.bench.map(function (id) {
        return picks.out ? cell(r.sections[picks.out - 1].name + 'なら', id, fitOf(id, picks.out)) : cell(kit.suitsText(memberOf(v, id).sections) + '向き', id, null);
      }).join('｜'),
      '.machine, .score, .relay': '',
      '[data-key="swap-close"]': 'やめる',
    };
    for (var selector in want) {
      if (one(ctx, selector) !== want[selector]) return selector + ' が「' + one(ctx, selector) + '」（「' + want[selector] + '」のはず）';
    }
    var on = kit.all(ctx, '.swap [aria-pressed="true"]').map(function (b) { return b.getAttribute('data-key'); }).join();
    var keys = [picks.out && 'swap-out-' + picks.out, picks.in && 'swap-in-' + picks.in].filter(Boolean).join();
    if (on !== keys) return '選んでいる札が ' + on + '（' + keys + ' のはず）';
    // 秒は、走者も補欠も同じ色（速い・遅いは、見出しの言葉だけが言う）
    var colors = kit.all(ctx, '.swap-sec').map(function (n) { return getComputedStyle(n).color; });
    if (colors.length !== s.sections.length + (picks.out ? s.bench.length : 0)) return '秒が ' + colors.length + ' 個';
    if (colors.some(function (c) { return c !== colors[0]; })) return '補欠と走者で、秒の色が違う: ' + colors.join('｜');
    if (kit.primary(ctx).disabled !== !(picks.out && picks.in)) return '「入れ替える」が押せるかどうかが違う';
    return tintProblem(ctx, r.weather[s.leg].key, '') || kit.hudProblem(ctx) || kit.primaryProblem(ctx, '入れ替える') || layoutProblem(ctx);
  }

  // 次の走者の札の右上（入れ替えのボタンの見える所か、入れ替えた印）が、札のほかの字に重ならず、押せる所が、ほかの押せるものに重ならないか
  function cornerProblem(ctx) {
    var corner = ctx.root.querySelector('.swap-face, .relay > .swap-note');
    if (!corner) return '';
    function hits(a, b) { return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom; }
    var texts = kit.all(ctx, '.relay-title > *, .relay-section > *, .relay-runner > *, .odds-band, .note-band');
    var hit = texts.filter(function (n) { return hits(kit.inkRect(n), corner.getBoundingClientRect()); })[0];
    if (hit) return '札の右上が「' + hit.textContent + '」に重なる';
    var button = ctx.root.querySelector('.swap-open');
    if (button && kit.all(ctx, '.calls button').some(function (b) { return hits(b.getBoundingClientRect(), button.getBoundingClientRect()); })) return '入れ替えのボタンが、声のボタンに重なる';
    return '';
  }

  function layoutProblem(ctx) {
    var bad = ui.fitProblems(ctx.root).concat(ui.nowrapProblems(ctx.root), ui.nameFitProblems(ctx.root));
    kit.all(ctx, '*').forEach(function (n) {
      if (n.clientWidth && n.scrollWidth > n.clientWidth + 1) bad.push(n.className + ' の中身が横にはみ出す: ' + n.textContent);
    });
    kit.all(ctx, '.machine, .lane, .run, .score, .standing, .gaps, .relay, .baton, .calls .note, .slips, .sky, .swap, .swap-cell').forEach(function (n) {
      if (n.scrollHeight > n.clientHeight + 1) bad.push(n.className + ' の中身が縦にはみ出す');
    });
    if (cornerProblem(ctx)) bad.push(cornerProblem(ctx));
    // 次の走者の札の中は、上から順に、重ならずに並ぶ（右上に重ねて置くものは、上の cornerProblem）
    kit.all(ctx, '.relay:not(.finish) > :not(.swap-open):not(.swap-note)').forEach(function (n) {
      var next = n.nextElementSibling;
      if (next && !next.matches('.swap-open, .swap-note') && next.getBoundingClientRect().top < n.getBoundingClientRect().bottom - 0.5) bad.push(n.className + ' と ' + next.className + ' が重なる');
    });
    // 一言は、自分のボタンの真下にあること
    kit.all(ctx, '.calls .action').forEach(function (n) {
      var button = n.querySelector('button').getBoundingClientRect();
      var note = n.querySelector('.note').getBoundingClientRect();
      if (note.top < button.bottom || note.top - button.bottom > 12 || note.left > button.left + 1 || note.right < button.right - 1) bad.push('一言がボタンの下にない');
      // Chromium は印がなくても「。」のあとで折れるので、はみ出しだけでは WebKit の崩れに気づけない
      var marks = n.querySelectorAll('.note wbr').length;
      if (marks !== n.querySelector('.note').textContent.split(/。(?=.)/).length - 1) bad.push('一言の「。」のあとに折ってよい印がない');
    });
    return bad[0] || '';
  }

  // 主ボタンと声のボタンの場所
  function places(ctx) {
    return [kit.primary(ctx)].concat(kit.all(ctx, '.calls button')).map(function (n) {
      var r = n.getBoundingClientRect();
      return Math.round(r.top) + '-' + Math.round(r.bottom);
    }).join();
  }

  test('見本の条件', function (ctx) {
    var r = ui.view().race;
    var cue = ui.app.cue;
    if (kit.sampleProblem(ctx)) return kit.sampleProblem(ctx);
    switch (ctx.params.preset) {
      case 'reel':
        return (cue.name === 'reel' && cue.step === 0) || '回り始めた所でない';
      case 'gap':
        return cue.name === 'gap' || '先頭との差を見せている所でない';
      case 'rank':
        return cue.name === 'rank' || '順位を見せている所でない';
      case 'sash':
      case 'lost':
        return cue.name === 'sash' || '襷を渡している所でない';
      case 'slip':
        return cue.name === 'slip' || 'アクシデントを見せている所でない';
      case 'sky':
        return cue.name === 'sky' || '天候を発表している所でない';
      case 'snow':
        return pressed(ctx) === '' || '声を選んでいる';
      case 'swap':
        return !kit.primary(ctx).disabled || '走者と補欠を選んでいない';
      case 'mid':
        return pressed(ctx) === 'push' || '「行け！」を選んでいない';
      case 'top':
        return !r.ahead || '前に校がいる';
      case 'handoff':
      case 'done':
        return true;
      default:
        return (r.runs.length === 0 && r.callsLeft === r.callsMax && pressed(ctx) === '') || '1区の前で、声なしの所でない';
    }
  });

  test('画面の文字が view のとおり', function (ctx) {
    return problem(ctx, ctx.params.preset === 'mid' ? 'push' : null) || true;
  });

  test('タイムの見せ方', function () {
    var got = [3792, 3600, 7199, 31430, 3518, 3599].map(ui.time).join('／');
    return got === '1時間3分12秒／1時間0分0秒／1時間59分59秒／8時間43分50秒／58分38秒／59分59秒' || got;
  });

  test('声のボタンは選ぶだけ。もう一度押すと外れ、もう片方を押すと替わる', fromStart(function (ctx) {
    var at = places(ctx);
    var steps = [['push', 'push'], ['push', null], ['calm', 'calm'], ['push', 'push'], ['calm', 'calm']];
    for (var i = 0; i < steps.length; i++) {
      callButton(ctx, steps[i][0]).click();
      if (ui.view().race.runs.length) return '声を選んだだけで走った';
      if (problem(ctx, steps[i][1])) return (i + 1) + '回目に押したあと：' + problem(ctx, steps[i][1]);
      if (places(ctx) !== at) return (i + 1) + '回目でボタンが動いた: ' + at + ' → ' + places(ctx);
    }
    return true;
  }));

  test('選んだ声がその区間に渡り、走ると外れる。残りが0になると押せない', fromStart(function (ctx) {
    var plan = ['push', null, 'calm', 'push', null];
    for (var i = 0; i < plan.length; i++) {
      if (plan[i]) callButton(ctx, plan[i]).click();
      kit.primary(ctx).click();
      var r = ui.view().race;
      var used = plan.slice(0, i + 1);
      if (r.runs.map(function (x) { return x.call; }).join() !== used.join()) return '渡った声が違う: ' + r.runs.map(function (x) { return x.call; }).join();
      if (r.callsLeft !== r.callsMax - used.filter(Boolean).length) return (i + 1) + '区のあとの残りが ' + r.callsLeft;
      if (problem(ctx, null)) return (i + 1) + '区のあと：' + problem(ctx, null);
    }
    var button = callButton(ctx, 'push');
    button.click();
    return (button.disabled && pressed(ctx) === '') || '残りが0なのに選べる';
  }));

  // 首位、最下位、往路優勝、繰り上げ、区間新が出る大会を、1区から結果まで。何が出るかで選ぶ（書き方は samples.js）
  function done(v) {
    return v.phase === 'race' && v.race.done;
  }
  // 順位が、上がった所（up が真）か下がった所があるか
  function moves(r, up) {
    return r.rankHistory.some(function (x, i) { return i > 0 && (up ? x < r.rankHistory[i - 1] : x > r.rankHistory[i - 1]); });
  }
  var RACES = [
    { what: '順位が上がりも下がりもする大会', seed: 1, until: done, want: function (v) { return moves(v.race, true) && moves(v.race, false); } },
    { what: '往路優勝と区間新のある大会', seed: 4, until: done, want: function (v) { return v.race.legs.out.won && v.race.runs.some(function (x) { return x.isRecord; }); } },
    {
      what: '最下位になり、最後の区間が繰り上げになる大会', seed: 1, ai: { call: 'push' }, until: done,
      want: function (v) { return v.race.rankHistory.indexOf(v.race.standings.length) >= 0 && v.race.handoffsLost.indexOf(v.race.sections.length) >= 0; },
    },
    { what: '声を使い、最後の区間が区間賞の大会', seed: 4, ai: { call: 'smart' }, until: done, want: function (v) { return v.race.callsLeft < v.race.callsMax && v.race.runs[v.race.runs.length - 1].isPrize; } },
  ];
  // 2日とも雪で、4区では自分の大学とほかの校が、5区ではだれも転ばないか、だれかが転ぶ大会。と、雪の4区でだれも転ばなかった大会
  function snowy(w) { return w.key === 'snow'; }
  var SNOWY = {
    what: '2日とも雪で、4区で自分の大学もほかの校も転倒した大会', seed: 28, ai: { call: 'none' }, until: done,
    want: function (v) { return snowy(v.race.weather.out) && snowy(v.race.weather.back) && !!v.race.runs[3].accident && v.race.accidents.some(function (a) { return a.section === 4 && !a.isMine; }); },
  };
  var CALM_SNOW = {
    what: '雪の4区で、自分の大学だけが無事だった大会', seed: 1, until: done,
    want: function (v) { return snowy(v.race.weather.out) && !v.race.runs[3].accident && v.race.accidents.some(function (a) { return a.section === 4; }); },
  };
  RACES.push(SNOWY, CALM_SNOW);
  // race の at 区を走る前まで進める
  function reach(race, at) {
    if (!race.found) race.found = { seed: ui.sample.find(race)[0], year: ui.view().year };
    ui.sample.reach({ seed: race.found.seed, ai: race.ai, until: function (v) { return v.phase === 'race' && v.year === race.found.year && v.race.next === at; } });
  }
  test('区間の数だけ押すと走り終えて「結果へ」になり、どの区間のあとも view のとおりで、ボタンが動かない', kit.restoring(function (ctx) {
    for (var i = 0; i < RACES.length; i++) {
      var where = RACES[i].what + 'の';
      reach(RACES[i], 1);
      ui.show('race');
      var at = places(ctx);
      var size = ui.view().race.sections.length;
      for (var n = 1; n <= size; n++) {
        if (problem(ctx, null)) return where + n + '区の前：' + problem(ctx, null);
        if (places(ctx) !== at) return where + n + '区の前にボタンが動いた: ' + at + ' → ' + places(ctx);
        kit.primary(ctx).click();
        if (ui.view().race.runs.length !== n) return where + n + '回押して ' + ui.view().race.runs.length + ' 区間';
      }
      if (problem(ctx, null)) return where + '最後の区間のあと：' + problem(ctx, null);
      if (places(ctx) !== at.split(',')[0]) return where + '最後の区間のあとに主ボタンが動いた';
      kit.primary(ctx).click();
      if (ui.app.screen !== 'result') return where + '次の画面が ' + ui.app.screen;
    }
    return true;
  }));

  // ---- 演出（motion.js）。人の押しは作れないので、始める所からあとを確かめる。押したときの効き方は e2e が見る ----

  function callOf(race) {
    return race.ai ? race.ai.call : 'none';
  }
  // 1区間走った、いまの view で、通るはずの段（順位が変わらなければ rank はなく、最後の区間のあとは sash がない。
  // slip はその区間でだれかに起きたときだけ、sky は往路の最後の区間のあとだけ）
  function beatsNow() {
    var h = ui.view().race.rankHistory;
    var r = ui.view().race;
    var last = r.runs[r.runs.length - 1];
    var slip = r.accidents.some(function (a) { return a.section === last.section; });
    var newDay = !r.done && r.sections[r.next - 1].leg !== r.sections[last.section - 1].leg;
    return 'reel' + (slip ? ',slip' : '') + ',gap' + (h[h.length - 1] === h[h.length - 2] ? '' : ',rank') + (r.done ? '' : ',sash') + (newDay ? ',sky' : '');
  }
  // race の at 区を走る前まで進め、1区間走らせて、そのときの（走る前の view とイベント）を返す
  function spinAt(race, at) {
    reach(race, at);
    var before = ui.view();
    return { before: before, events: ui.step(Dopa.sim.choose(ui.app.state, { call: callOf(race) })) };
  }
  // 1区走らせたあとの、通る段と、その途中の見た目を全部描いて、fn(cue) を呼ぶ。理由が返ったらそこで止める
  function eachBeat(race, at, fn) {
    reach(race, at);
    var action = Dopa.sim.choose(ui.app.state, { call: callOf(race) });
    var state = ui.app.state;
    var beats = ui.motion.hold(action, 'reel').beats;
    for (var i = 0; i < beats.length; i++) {
      for (var step = 0; step < (beats[i] === 'reel' ? 3 : 1); step++) {
        ui.app.state = state;
        var cue = ui.motion.hold(action, beats[i], step);
        ui.show('race', null, cue);
        var bad = fn(cue);
        if (bad) return bad;
      }
    }
    return '';
  }

  test('演出：段の順と、段ごとの長さの合計', function () {
    var ms = ui.motion.ms.race;
    var sum = ms.reel + ms.gap + ms.rank + ms.sash;
    if (Object.keys(ms).join() !== 'reel,slip,gap,rank,sash,sky') return '段の順が ' + Object.keys(ms).join();
    if (ms.slip > 700 || ms.sky > 700) return 'アクシデントか天候の発表が長い: ' + ms.slip + '・' + ms.sky;
    return sum <= 1800 && sum - ms.rank <= 1400 && sum + ms.slip + ms.sky <= 3200 || '合計が ' + sum;
  });

  test('演出：どの区間のどの段も、その段までの値だけで描かれ、主ボタンと声のボタンが動かない', kit.restoring(function (ctx) {
    for (var i = 0; i < RACES.length; i++) {
      reach(RACES[i], 1);
      var size = ui.view().race.sections.length;
      for (var n = 1; n <= size; n++) {
        var where = RACES[i].what + 'の' + n + '区・';
        var at = null;
        var beats = null;
        var bad = eachBeat(RACES[i], n, function (cue) {
          beats = cue.beats.join();
          at = at || places(ctx);
          return beatProblem(ctx, cue) || (places(ctx) === (cue.name === 'sky' ? at.split(',')[0] : at) ? '' : cue.name + 'でボタンが動いた: ' + at + ' → ' + places(ctx));
        });
        if (bad) return where + bad;
        if (beats !== beatsNow()) return where + '段が ' + beats + '（' + beatsNow() + ' のはず）';
        ui.show('race');
        if (problem(ctx, null)) return where + '最後の見た目：' + problem(ctx, null);
        if (n < size ? places(ctx) !== at : places(ctx) !== at.split(',')[0]) return where + '最後の見た目でボタンが動いた';
      }
    }
    return true;
  }));

  // あとの段の値を別のものにしても、いまの段の画面は、文字も属性も1つも変わらない
  test('演出：あとの段の結果が、画面のどこにも（属性にも）出ていない', kit.restoring(function (ctx) {
    var original = ui.view;
    reach(RACES[0], 1);
    var sections = original().race.sections;
    var size = sections.length;
    var outward = sections.filter(function (s) { return s.leg === 'out'; }).length; // 往路の最後の区間
    var plans = [[RACES[0], 1], [RACES[0], 3], [RACES[1], outward], [RACES[2], size - 1], [RACES[3], size], [SNOWY, outward], [SNOWY, outward + 1], [CALM_SNOW, outward]];
    function fake(v, beat, spin, veiled) {
      var r = v.race;
      var run = r.runs[r.runs.length - 1];
      v.members.forEach(function (m) { m.titles = [{ key: 'x', label: '別の称号' }]; });
      if (spin) Object.assign(run, { tier: 'x', tierLabel: '別の役', tierSec: 7 });
      // 転倒が起きうる区間：起きた・起きないも、秒も、タイムも、まだ分からない
      if (veiled) {
        run.accident = run.accident ? null : { key: 'fall', label: '転倒', sec: 200 };
        r.accidents = r.accidents.length ? [] : [{ section: run.section, name: '別の大学', isMine: false, key: 'fall', label: '転倒', sec: 200 }];
      }
      if (beat !== 'sky' && run.section === outward) {
        r.weather.back = { key: 'x', label: '別の天候', note: '別の一言' };
        r.nextSlip = r.nextSlip ? null : { percent: 99, calm: 49 };
      }
      if (spin || veiled) Object.assign(run, { time: 1, sectionRank: 9, isPrize: !run.isPrize, isRecord: !run.isRecord });
      if (beat === 'reel' || beat === 'slip') Object.assign(run, { gapAfter: 7 });
      if (beat === 'reel' || beat === 'slip' || beat === 'gap') {
        Object.assign(run, { rankAfter: 99 });
        Object.assign(r, { rank: 99, leaderGap: 7, ahead: null, behind: null, standings: [], rankHistory: [99], legs: { out: null, back: null } });
      }
      if (beat !== 'sash' && beat !== 'sky') Object.assign(r, { nextHandoffLost: !r.nextHandoffLost, handoffsLost: [] });
      return v;
    }
    try {
      for (var i = 0; i < plans.length; i++) {
        var bad = eachBeat(plans[i][0], plans[i][1], function (cue) {
          var shown = ctx.root.cloneNode(true);
          var other = fake(JSON.parse(JSON.stringify(original())), cue.name, cue.name === 'reel' && cue.step < 2, cue.name === 'reel' && !!cue.before.race.nextSlip);
          var run = other.race.runs[other.race.runs.length - 1];
          var events = cue.events;
          // イベントの側も同じだけ書き換える（段の順は、もう決まっている）
          cue.events.splice(0, events.length, { type: 'sectionRun', run: run, rankBefore: cue.find('sectionRun').rankBefore, gapBefore: cue.find('sectionRun').gapBefore, rankAfter: run.rankAfter, gapAfter: run.gapAfter });
          ui.view = function () { return other; };
          ui.redraw();
          var same = ctx.root.isEqualNode(shown);
          ui.view = original;
          return same ? '' : cue.name + ' の ' + cue.step + ' で、あとの段の値が見えている';
        });
        if (bad) return plans[i][1] + '区・' + bad;
      }
      return true;
    } finally {
      ui.view = original;
    }
  }));

  function sleep(ms) {
    return new Promise(function (done) { setTimeout(done, ms); });
  }
  // 段の長さを ms にして fn を呼び、終わったら戻す
  function withMs(ms, fn) {
    return kit.restoring(function (ctx) {
      var original = ui.motion.ms.race;
      ui.motion.ms.race = {};
      Object.keys(original).forEach(function (k) { ui.motion.ms.race[k] = ms; });
      function back() { ui.motion.ms.race = original; }
      return kit.lastly(function () { return fn(ctx); }, back);
    });
  }

  test('演出：最後まで待っても、途中で止めても、最後の見た目は演出がないときと同じ', withMs(30, function (ctx) {
    var plain;
    reach(RACES[2], 1);
    var size = ui.view().race.sections.length;
    var seen = [];
    var watch = new MutationObserver(function () {
      var beat = ctx.root.getAttribute('data-beat');
      if (beat && beat !== seen[seen.length - 1]) seen.push(beat);
    });
    watch.observe(ctx.root, { attributes: true });
    function run(n, wait, race) {
      var spun = spinAt(race || RACES[2], n);
      ui.show('race');
      plain = ctx.root.cloneNode(true);
      seen = [];
      if (!ui.motion.start(spun.before, spun.events)) return Promise.resolve(n + '区で演出が始まらない');
      if (ctx.root.isEqualNode(plain)) return Promise.resolve(n + '区で最初から最後の見た目');
      return sleep(wait).then(function () {
        if (ui.app.cue && wait < 100) ui.motion.finish();
        if (ui.app.cue) return n + '区の演出が終わらない';
        if (!ctx.root.isEqualNode(plain)) return n + '区の最後の見た目が違う';
        return wait < 100 || seen.join() === beatsNow() ? '' : n + '区で通った段が ' + seen.join();
      });
    }
    return run(1, 400).then(function (bad) { return bad || run(size - 1, 400); }).then(function (bad) { return bad || run(size, 400); })
      .then(function (bad) { return bad || run(4, 400, SNOWY); }).then(function (bad) { return bad || run(5, 400, SNOWY); })
      .then(function (bad) { return bad || run(1, 40); }).then(function (bad) { watch.disconnect(); return bad || true; });
  }));

  test('演出：途中の click() は、終わらせてからボタンに効く。画面が替わったら、段は片付く', withMs(60, function (ctx) {
    var spun = spinAt(RACES[0], 2);
    ui.motion.start(spun.before, spun.events);
    kit.primary(ctx).click();
    if (ui.app.cue || ui.view().race.runs.length !== 3 || problem(ctx, null)) return Promise.resolve('主ボタンの click() が次の区間に効かない ' + problem(ctx, null));
    spun = spinAt(RACES[0], 2);
    ui.motion.start(spun.before, spun.events);
    callButton(ctx, 'push').click();
    if (ui.app.cue || ui.view().race.runs.length !== 2 || problem(ctx, 'push')) return Promise.resolve('声のボタンの click() が効かない ' + problem(ctx, 'push'));
    spun = spinAt(RACES[0], 2);
    ui.motion.start(spun.before, spun.events);
    ui.show('title');
    var shown = ctx.root.cloneNode(true);
    return sleep(200).then(function () {
      return (ctx.root.isEqualNode(shown) && !ctx.root.hasAttribute('data-beat')) || '画面を替えたあとに、前の演出が動いた';
    });
  }));

  // 【動き】区間エントリーを出ると、1日目の天候の発表だけを通って、1区の前になる
  test('天候の発表：区間エントリーから入ると、発表 → 1区の前。発表の前の画面に、その日の天候はない', withMs(40, function (ctx) {
    ui.sample.find({ what: '区間エントリー', seed: 1, until: function (v) { return v.phase === 'entry'; } });
    var before = ui.view();
    if (before.race) return Promise.resolve('走る前から、大会の値がある');
    var events = ui.step(Dopa.sim.choose(ui.app.state, { lineup: 'fit' }));
    ui.show('race');
    var plain = ctx.root.cloneNode(true);
    ui.motion.start(before, events);
    var cue = ui.app.cue;
    if (!cue || cue.beats.join() !== 'sky' || problem(ctx, null)) return Promise.resolve('発表の段：' + (cue ? cue.beats.join() + ' ' + problem(ctx, null) : '始まらない'));
    return sleep(200).then(function () {
      return !ui.app.cue && ctx.root.isEqualNode(plain) && problem(ctx, null) === '' || '発表のあとが、1区の前でない ' + problem(ctx, null);
    });
  }));

  test('天候とアクシデントの動きは、どれも1回で、段のうちに終わる', kit.restoring(function (ctx) {
    var spun = spinAt(SNOWY, 4);
    ui.motion.start(spun.before, spun.events);
    var beats = ['slip', 'sky'];
    for (var i = 0; i < beats.length; i++) {
      ui.app.cue.name = beats[i];
      ui.app.cue.step = 0;
      ui.redraw();
      if (!document.getAnimations().length && !matchMedia('(prefers-reduced-motion: reduce)').matches) return beats[i] + '：動いていない';
      if (kit.liveProblem(ctx, ui.motion.ms.race[beats[i]])) return beats[i] + '：' + kit.liveProblem(ctx, ui.motion.ms.race[beats[i]]);
    }
    ui.motion.finish();
    return true;
  }));

  test('雪の4区・5区の前：「落ち着け」を選ぶと、そちらの見込みが強く出て、ボタンは動かない', kit.restoring(function (ctx) {
    var near = [];
    for (var n = 4; n <= 5; n++) {
      reach(SNOWY, n);
      ui.show('race');
      if (one(ctx, '.odds-band') !== oddsText(ui.view().race.nextSlip) || !ui.view().race.nextSlip) return n + '区の前の帯が「' + one(ctx, '.odds-band') + '」';
      var at = places(ctx);
      var size = function (c) { return parseFloat(getComputedStyle(ctx.root.querySelector(c)).fontSize); };
      if (size('.odds-now') <= size('.odds-calm')) return '選ぶ前に、いまの見込みが強くない';
      callButton(ctx, 'calm').click();
      if (problem(ctx, 'calm')) return problem(ctx, 'calm');
      if (size('.odds-now') >= size('.odds-calm')) return '選んだあとに、「落ち着け」の見込みが強くない';
      callButton(ctx, 'push').click();
      if (problem(ctx, 'push') || places(ctx) !== at) return problem(ctx, 'push') || 'ボタンが動いた';
      near.push(ctx.root.querySelector('.calls').getBoundingClientRect().top - ctx.root.querySelector('.odds-band').getBoundingClientRect().bottom);
    }
    reach(SNOWY, 6);
    ui.show('race');
    if (one(ctx, '.odds-band, .note-band')) return '6区の前に帯がある';
    return near.every(function (d) { return d >= 0 && d < 16; }) || '帯が声かけのそばにない: ' + near.join();
  }));

  // ---- 朝の入れ替え ----

  function click(ctx, key) {
    ctx.root.querySelector('[data-key="' + key + '"]').click();
  }
  function lineupIds() {
    return ui.view().race.lineup.map(function (x) { return x.memberId; }).join();
  }
  // 【動き】1日目と2日目に1回ずつ、開く → 走者 → 補欠 → 決める（4タップ）
  test('朝の入れ替え：開いて選んで決めると、その区間の走者だけが替わる。やめると何も変わらない。1日に1回で、次の日にもう一度出る', kit.restoring(function (ctx) {
    reach(SNOWY, 1);
    ui.show('race');
    for (var day = 0; day < 2; day++) {
      var where = (day + 1) + '日目：';
      var r = ui.view().race;
      var no = r.swap.sections[day ? 0 : 3];
      var at = places(ctx);
      var state = ui.app.state;
      var plain = ctx.root.cloneNode(true);
      var out = r.lineup[no - 1].memberId;
      var steps = [['swap-open', null, null], ['swap-out-' + no, no, null], ['swap-in-' + r.swap.bench[0], no, r.swap.bench[0]]];
      for (var round = 0; round < 2; round++) { // 1回目は、選んでから「やめる」
        for (var i = 0; i < steps.length; i++) {
          click(ctx, steps[i][0]);
          if (swapProblem(ctx, { out: steps[i][1], in: steps[i][2] })) return where + (i + 1) + '回目に押したあと：' + swapProblem(ctx, { out: steps[i][1], in: steps[i][2] });
        }
        if (ui.app.state !== state) return where + '決める前に、もう替わった';
        if (round) break;
        click(ctx, 'swap-close');
        if (ui.app.state !== state || !ctx.root.isEqualNode(plain)) return where + '「やめる」で、開く前と同じにならない';
      }
      var before = lineupIds().split(',');
      kit.primary(ctx).click();
      before[no - 1] = r.swap.bench[0];
      if (lineupIds() !== before.join() || ui.view().race.runs.length !== r.runs.length) return where + '走者の並びが ' + lineupIds();
      if (ui.view().race.swaps[day].out.id !== out || kit.all(ctx, '.swap-open').length || !noteText(ui.view().race, r.sections[no - 1])) return where + '入れ替えたあとに、印がないか、ボタンが残っている';
      if (problem(ctx, null) || places(ctx) !== at) return where + '入れ替えたあと：' + (problem(ctx, null) || 'ボタンが動いた');
      for (var n = 0; n < 4; n++) {
        kit.primary(ctx).click();
        if (problem(ctx, null)) return where + (n + 1) + '回走ったあと：' + problem(ctx, null);
      }
    }
    return true;
  }));

  test('朝の入れ替え：もう一度押すと外れ、別の札を押すと選び直す。補欠から先に選んでもよい。使わなければ1区を走ったあとは出ない', kit.restoring(function (ctx) {
    reach(SNOWY, 1);
    ui.show('race');
    var s = ui.view().race.swap;
    click(ctx, 'swap-open');
    var steps = [['in-' + s.bench[0], null, 0], ['out-2', 2, 0], ['out-2', null, 0], ['out-3', 3, 0], ['out-4', 4, 0], ['in-' + s.bench[1], 4, 1], ['in-' + s.bench[1], 4, null]];
    for (var i = 0; i < steps.length; i++) {
      click(ctx, 'swap-' + steps[i][0]);
      var bad = swapProblem(ctx, { out: steps[i][1], in: steps[i][2] === null ? null : s.bench[steps[i][2]] });
      if (bad) return (i + 1) + '回目に押したあと：' + bad;
    }
    click(ctx, 'swap-close');
    kit.primary(ctx).click();
    return ui.view().race.runs.length === 1 && !kit.all(ctx, '.swap-open, .swap-note').length || '1区のあとに、入れ替えのボタンか印がある';
  }));

  test('朝の入れ替え：補欠が4人で、文字がいちばん長くても、1画面に収まる', kit.restoring(function (ctx) {
    var original = ui.view;
    reach(SNOWY, 1);
    var v = original();
    if (!ui.longName.on()) v = ui.longName.apply(v);
    var r = v.race;
    var runners = r.lineup.map(function (x) { return x.memberId; });
    r.swap.bench = v.members.map(function (m) { return m.id; }).filter(function (id) { return runners.indexOf(id) < 0; });
    if (r.swap.bench.length !== 4) return '補欠が ' + r.swap.bench.length + ' 人';
    v.members.forEach(function (m, i) {
      m.sections = kit.longSuits;
      r.swap.fits[m.id] = r.swap.sections.map(function (no) { return { section: no, value: 100, rank: 'S', sec: i % 2 ? -239 : 239, slip: 60 }; });
    });
    ui.view = function () { return v; };
    try {
      for (var i = 0; i < Dopa.config.race.weathers.length; i++) {
        r.weather.out = Dopa.config.race.weathers[i];
        var list = [{ out: null, in: null }, { out: 4, in: null }, { out: null, in: r.swap.bench[1] }].concat(r.swap.bench.map(function (id) { return { out: 1 + i % 4, in: id }; }));
        for (var n = 0; n < list.length; n++) {
          ui.show('race', { swap: list[n] });
          if (problem(ctx, null)) return r.weather.out.label + 'の' + (n + 1) + '：' + problem(ctx, null);
        }
      }
      return true;
    } finally {
      ui.view = original;
    }
  }));

  // まず出ない、いちばん長い文字を、view の写しで描く（state には触らない）
  test('文字がいちばん長くても崩れない', kit.restoring(function (ctx) {
    var original = ui.view;
    ui.sample.find({ what: '最後の区間だけを残した所', seed: 1, until: function (v) { return v.phase === 'race' && v.race.next === v.race.sections.length; } });
    var base = original();
    var size = base.race.sections.length;
    var at = size - 2; // 走り終えたばかりの区間（最後の1つ前）の、runs と lineup の中の場所
    // どの区間のあとも、2桁の順位
    var ranks = base.race.sections.map(function (s, n) { return 16 - n % 7; });
    // 名前は、いちばん長い見本（?name=long と同じ）
    if (!ui.longName.on()) base = ui.longName.apply(base);
    var tiers = [['brake', 'ブレーキ', 90], ['hold', '粘り', 20], ['good', '好走', 0], ['fast', '快走', -30], ['blaze', '激走', -60]];
    try {
      for (var i = 0; i < tiers.length * 3; i++) {
        var v = JSON.parse(JSON.stringify(base));
        var r = v.race;
        var t = tiers[i % tiers.length];
        var done = i >= tiers.length * 2;
        // 5つの天候を順に。2日目の朝の札には、どの天候の一言も出る
        var w = Dopa.config.race.weathers[(i >> 1) % Dopa.config.race.weathers.length];
        r.weather = { out: { key: w.key, label: w.label, note: w.note }, back: { key: w.key, label: w.label, note: w.note } };
        r.nextSlip = !done && (i % 4 === 0 || snowy(w)) ? { percent: 60, calm: 30 } : null;
        // 自分の大学と、ほかの4校に、いちばん長いアクシデント
        var falls = ['夜明け前星雲大学', '海鳴国際大学', '朧月文化大学', '遠雷工科大学', '帆影大学'].map(function (name, k) {
          return { section: at + 1, name: name, isMine: k === 0, key: 'stuck', label: k === 4 ? '転倒' : '立ち往生', sec: 359 };
        });
        r.accidents = i % 3 === 2 ? falls.slice(1) : falls;
        r.runs[at].accident = i % 3 === 2 ? null : { key: 'stuck', label: '立ち往生', sec: 359 };
        v.members.forEach(function (m) {
          m.abilities.forEach(function (a) { Object.assign(a, { value: 100, rank: 'S' }); });
          m.titles = kit.longTitles.slice(-1 - i % 3); // どれも、いちばん長い6文字
        });
        Object.assign(r.runs[at], { tier: t[0], tierLabel: t[1], tierSec: t[2], time: 4559, sectionRank: 1, isPrize: true, isRecord: true });
        r.next = 1 + (i * 2) % size; // 奇数の区間を順に
        // 1区と5区の前は、入れ替えのボタンか、入れ替えた印。ほかの区間の前は、いつも印（襷がつながらない知らせが、あるときとないとき）
        var morning = r.next % 4 === 1;
        r.swap = morning && i % 8 < 4 ? {} : null;
        r.swaps = r.swap ? [] : [{ leg: 'out', section: 1, in: r.lineup[1], out: r.lineup[2] }, { leg: 'back', section: 5, in: r.lineup[3], out: r.lineup[4] }];
        r.nextHandoffLost = r.next === size - 1 && i % 8 < 4;
        r.callsLeft = i % 4;
        r.rank = 16;
        r.leaderGap = 1259;
        r.ahead = { name: '海鳴国際大学', gapSec: 599 };
        r.behind = { name: '朧月文化大学', gapSec: 599 };
        r.rankHistory = ranks.slice(0, size - 1);
        r.legs = { out: { rank: 1, time: 1, won: true }, back: { rank: 1, time: 1, won: true } };
        if (done) Object.assign(r, { done: true, next: null, swap: null, nextHandoffLost: false, rankHistory: r.rankHistory.concat(16) });
        r.standings.forEach(function (s, k) { Object.assign(s, { isMine: k === 15, total: 35999 }); });
        ui.view = function () { return v; };
        ui.show('race');
        if (problem(ctx, null)) return (i + 1) + '：' + problem(ctx, null);
        // 演出のどの段でも。前の値も、いちばん長いもの
        Object.assign(r.runs[at], { call: ['push', 'calm'][i % 2], rankAfter: 16, gapAfter: 1259 });
        r.done = false;
        r.next = r.next || size;
        r.lineup[r.next - 1].name = r.lineup[at].name;
        var before = JSON.parse(JSON.stringify(v));
        // 広がった・変わらない・縮んだ。どれも、いちばん長い秒差で
        var gapBefore = [1139, 1259, 1319][i % 3];
        Object.assign(before.race, { rank: 10, leaderGap: gapBefore });
        var event = { type: 'sectionRun', run: r.runs[at], rankBefore: 10, rankAfter: 16, gapBefore: gapBefore, gapAfter: 1259 };
        // 走る前に出ていた見込み（転倒の帯）は、あるときとないときの両方で
        before.race.nextSlip = i % 2 ? { percent: 60, calm: 30 } : null;
        var order = ['reel', 'slip', 'gap', 'rank', 'sash', 'sky'];
        for (var b = 0; b < 8; b++) {
          var name = ['reel', 'reel', 'reel', 'slip', 'gap', 'rank', 'sash', 'sky'][b];
          ui.show('race', null, {
            name: name, step: b < 3 ? b : 0, before: before, live: false,
            reached: function (x) { return order.indexOf(x) <= order.indexOf(name); },
            find: function () { return event; },
          });
          if (problem(ctx, null)) return (i + 1) + 'の' + problem(ctx, null);
        }
      }
      return true;
    } finally {
      ui.view = original;
    }
  }));
})();
