// 練習の画面（局面 train）。上から：リール5本とチームの平均、直前の結果の知らせ、次の回の行き先、主ボタン。
// 高さ560に収める。知らせと行き先の場所は行の数が決まっていて、何が起きても主ボタンもリールも動かない。
// local：{ place: 選んでいる行き先の key, index: それを選んだのが何回目か }。次の回になるか、選べなくなったら、自校（先頭）に戻る
// 演出（motion.js）の段：reel（5本が左から順に、同じ間で止まる）→ huge か dopa（大当たり）→ open（新入生の素質が1人ずつ開く。その年の1回目だけ）→ awake（覚醒）。
// 止まった窓の役と伸びのほかは、まだ来ていない段の値を描かない。平均・見込み・故障と回復の知らせは、最後の見た目で変わる。
// 大当たり・素質・覚醒は、知らせの場所に大きく出す（.stage。高さは同じなので、下は動かない）。
// まだ開いていない人の素質は、文字にも属性にも入れない。当たり外れの見せ方は mood（hit・even・miss）だけで分ける
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var el = ui.el;
  var parts = ui.parts;

  // 知らせの場所の行の数（CSS の .news の高さと合わせる）
  var NEWS_LINES = 5;
  // 覚醒の見せ場に並べる人数（CSS の .stage の高さと合わせる）
  var AWAKE_LINES = 4;
  // reel の段は7つの区切り：2つは5本とも回っていて、そのあと1本ずつ止まる
  var REEL_STEPS = 7;
  // open の段は、1人に1区切り
  var OPEN_STEPS = 3;
  // 素質が開いたときの掛け声
  var SHOUTS = { hit: '大当たり！', even: 'まずまず', miss: 'がっくり…' };

  function text(cls, t) {
    return el('span', { class: cls, 'data-nowrap': true, text: t });
  }
  function abilityLabel(train, key) {
    return train.reels.filter(function (r) { return r.key === key; })[0].label;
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

  // ---- リールと平均 ----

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

  // shown：平均と見込みを読む view（演出のあいだは、押す前のもの）
  function machine(view, shown, cue) {
    var train = view.train;
    var last = train.last;
    var caption = last ? last.index + '回目の練習' + (during(cue, 'reel') ? '' : 'の結果') : view.year + '年目の練習';
    return el('section', { class: 'machine' }, [
      el('div', { class: 'strip' }, [text('', caption), last ? text('', '平均の伸び（覚醒は別）') : null]), // gain に覚醒の分は入っていない
      el('div', { class: 'reels' }, train.reels.map(function (r, i) { return reel(r, i, last, cue); })),
      el('div', { class: 'strip' }, [
        el('span', { 'data-nowrap': true }, ['チームの平均　総合 ', parts.rank(shown.team.rank, shown.team.total)]),
        // 免除の年は null
        shown.qualifyChance === null ? null : el('span', { 'data-nowrap': true }, ['突破の見込み ', el('strong', { text: shown.qualifyChance + '%' })]),
      ]),
      el('div', { class: 'averages' }, shown.team.abilities.map(function (a) {
        return el('div', { class: 'average', role: 'group', 'aria-label': a.label }, [
          parts.rank(a.rank, a.value),
          // 演出のあいだは「−」。前の回の伸びを残すと、いまの回の役の伸びと食い違って見える
          cue || !shown.train.last ? text('delta', '−') : text(a.delta ? 'delta up' : 'delta', '+' + a.delta),
        ]);
      })),
    ]);
  }

  // ---- 知らせ：1人1行。入りきらない分は「ほか○件」。「今年は走れない」は先頭に、必ず全員 ----

  function line(kind, tag, name, detail) {
    return el('li', { class: 'news-line', 'data-news': kind }, [
      text('news-tag', tag),
      el('span', { class: 'news-name', 'data-name': true, text: name }),
      el('span', { class: 'news-detail', 'data-nowrap': true }, [].concat(detail)),
    ]);
  }

  // 開いた素質：「大ばくち → 晩成」。印は当たり外れの見た目
  function openedDetail(m) {
    return [m.read.label + ' → ', el('span', { class: 'talent', 'data-mood': m.mood, text: m.pace.label })];
  }

  // 並びは、走れない → 素質 → 改心 → 覚醒 → 故障 → 回復（改心した人は必ず覚醒もしているので、めずらしいほうを先に）
  function resultLines(train) {
    var last = train.last;
    function lines(list, kind, tag, detail) {
      return list.map(function (m) { return line(kind, tag, m.name, detail(m)); });
    }
    function always(t) { return function () { return t; }; }
    // 「今年は走れない」と、開いた素質は、必ず全員
    var top = lines(last.injured.filter(function (m) { return m.outForRace; }), 'out', '故障', always('今年は走れない')).concat(lines(last.opened, 'opened', '素質', openedDetail));
    var rest = lines(last.reformed, 'reformed', '改心', function (m) { return m.pace.label + 'になった'; }).concat(
      lines(last.awakened, 'awakened', '覚醒', function (m) { return m.abilities.map(function (k) { return abilityLabel(train, k); }).join('・') + ' +' + m.gain; }),
      lines(last.injured.filter(function (m) { return !m.outForRace; }), 'injured', '故障', always('次の練習は伸びない')),
      lines(last.recovered, 'recovered', '回復', always('けがが治った')));
    var more = [];
    if (!rest.length && top.length === last.opened.length) more = [el('li', { class: 'news-line quiet', text: '覚醒も故障もなかった' })];
    var room = NEWS_LINES - top.length;
    if (rest.length > room) {
      // 1人に2つの知らせ（素質と覚醒、改心と覚醒）があることもあるので、人でなく知らせの件数を出す
      var hidden = rest.splice(Math.max(0, room - 1));
      more = [el('li', { class: 'news-line quiet', 'data-news': 'more', text: 'ほか' + hidden.length + '件' })];
    }
    return top.concat(rest, more);
  }

  function rookieLines(view) {
    var rookies = view.members.filter(function (m) { return m.isNew; });
    return [el('li', { class: 'news-line title' }, [text('', '新しく入った' + rookies.length + '人'), text('news-total', '総合')])].concat(rookies.map(function (m) {
      return el('li', { class: 'news-line', 'data-news': 'rookie' }, [
        el('span', { class: 'news-name', 'data-name': true, text: m.name }),
        text('news-suits', parts.suits(m.sections)),
        parts.talent(m),
        el('span', { class: 'news-total' }, [parts.rank(m.rank, m.total)]),
      ]);
    }), rookies.some(function (m) { return m.read; }) ? el('li', { class: 'news-line quiet', text: '1回目の練習で、' + rookies.length + '人の素質が分かる' }) : []);
  }

  // old：演出で、まだ変わっていない前の知らせ
  function news(view, old) {
    return el('ul', { class: old ? 'news old' : 'news' }, view.train.last ? resultLines(view.train) : rookieLines(view));
  }

  // ---- 大当たり・素質・覚醒の見せ場（演出の途中だけ。知らせと同じ場所と高さ） ----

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

  // だれが、どの能力か。入りきらない分は「ほか○人」（最後の知らせにも同じ形で出る）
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

  // ---- 行き先（仮の見た目。作り込みは T-634） ----

  // 「スタミナ 2.2倍・スピード 1.6倍、故障 2倍」。倍率は places の effects・injuryTimes をそのまま言葉にするだけ
  function placeNote(train, place) {
    var groups = []; // 同じ倍率の能力をまとめる
    place.effects.forEach(function (e) {
      var g = groups.filter(function (x) { return x.times === e.times; })[0];
      if (!g) groups.push((g = { times: e.times, labels: [] }));
      g.labels.push(abilityLabel(train, e.ability));
    });
    var growth = groups.map(function (g) { return (g.labels.length === train.reels.length ? '全部' : g.labels.join('・')) + ' ' + g.times + '倍'; });
    var notes = [growth.join('、')].concat(place.injuryTimes === 1 ? [] : '故障 ' + place.injuryTimes + '倍', place.sponsors ? 'スポンサー ＋' + place.sponsors + '社' : []);
    return notes.filter(Boolean).join('、') || 'いつもの練習';
  }

  // いま選んでいる行き先
  function chosenPlace(train, local) {
    var place = train.places.filter(function (p) { return p.key === local.place && local.index === train.index && !p.blocked; })[0];
    return place || train.places[0];
  }

  // running：演出のあいだ。view は押す前のもので、いま回している回の行き先を、選べない見た目で出す
  function planning(view, place, onchange, running) {
    var train = view.train;
    var tabs = parts.choices({
      group: 'place',
      look: 'tabs',
      label: '練習の行き先',
      value: place.key,
      options: train.places.map(function (p) { return { key: p.key, label: p.label }; }),
      onchange: onchange,
      resting: running,
    });
    // 部費が足りない所と、今年もう行った営業は、選べない札にする
    if (!running) tabs.childNodes.forEach(function (label, i) { label.childNodes[0].disabled = train.places[i].blocked !== null; });
    return el('section', { class: 'plan' }, [
      running ? el('p', { class: 'plan-next' }, [text('', train.index + '回目（全' + train.count + '回）の練習中')])
        : el('p', { class: 'plan-next', 'data-nowrap': true, text: '部費 ' + view.money.amount + (place.cost || place.income ? ' → ' + (view.money.amount - place.cost + place.income) : '') + '万円。' + train.index + '回目（全' + train.count + '回）の行き先' }),
      tabs,
      el('p', { class: 'plan-note', 'data-nowrap': true, text: placeNote(train, place) }),
    ]);
  }

  function finished(view) {
    var able = view.members.filter(function (m) { return m.canRun; }).length;
    return el('section', { class: 'plan finished' }, [
      el('p', { class: 'finished-title', text: '今年の練習は終わり' }),
      el('p', { text: '走れる部員は' + able + '人' }),
      view.exempt ? el('p', { text: 'シード権があるので、予選会はない' }) : null,
    ]);
  }

  // 見本の条件
  function ready(v) { return v.phase === 'train' && !v.train.done; }
  // from 本目から to 本目の前までに、大当たり（特大かドパ級）があるか
  function jackpots(v, from, to) {
    return v.train.last.reels.slice(from, to).some(function (r) { return r.tier === 'huge' || r.tier === 'dopa'; });
  }

  // 開いた素質に、大当たりとはずれが両方いる
  function mixed(opened) {
    return ['hit', 'miss'].every(function (mood) { return opened.some(function (m) { return m.mood === mood; }); });
  }

  ui.registerScreen('train', {
    render: function (local, cue) {
      var view = ui.view();
      var shown = cue ? cue.before : view; // まだ変わっていない所（帯・平均・見込み・知らせ・部費と行き先）
      var train = view.train;
      var place = cue ? shown.train.places.filter(function (p) { return p.key === train.last.place; })[0] : train.done ? null : chosenPlace(train, local);
      return parts.screen({
        name: 'train',
        head: parts.hud(shown),
        body: [
          machine(view, shown, cue),
          during(cue, 'awake') ? awakening(train)
            : during(cue, 'open') ? opening(train, cue.step)
              : during(cue, 'huge') || during(cue, 'dopa') ? jackpot(train, cue.name)
                : news(shown, !!cue),
          train.done && !cue ? finished(view) : planning(shown, place, function (key) {
            local.place = key;
            local.index = train.index;
            ui.redraw();
          }, !!cue),
        ],
        foot: [
          parts.button({
            label: cue ? ui.motion.skipLabel : !train.done ? 'スピン' : view.exempt ? '区間エントリーへ' : '予選会へ',
            key: 'go',
            primary: true,
            onclick: function (event) { ui.act(train.done ? { type: 'next' } : { type: 'train', place: place.key }, event); },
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
    sample: { what: '1年目の1回目を回す前', seed: 1, until: ready },
    presets: [
      {
        preset: 'result',
        sample: {
          // 1回目の結果は、素質の3行が入って、故障と回復まで出ない（1回目の結果は reform で見る）
          what: '2回目の結果で、覚醒・故障・治った部員の行が全部出ている', seed: 1, until: function (v) { return ready(v) && v.train.last !== null && !v.train.last.opened.length; },
          want: function (v) {
            var last = v.train.last;
            var kinds = [last.awakened.length, last.injured.length, last.recovered.length];
            return !last.reformed.length && Math.min.apply(null, kinds) > 0 && kinds[0] + kinds[1] + kinds[2] <= NEWS_LINES;
          },
        },
      },
      {
        preset: 'done',
        sample: {
          what: '3回終わり、秋の故障で走れない部員がいて、次が予選会', seed: 21, until: function (v) { return v.phase === 'train' && v.train.done; },
          want: function (v) { return !v.exempt && v.train.last.injured.some(function (m) { return m.outForRace; }); },
        },
      },
      {
        preset: 'reform',
        sample: {
          what: '1回目の結果。3人の素質（大当たりとはずれが両方）と、改心と覚醒の知らせで、5行がちょうど埋まる', seed: 18, ai: { recruit: 'gamble' },
          until: function (v) { return ready(v) && v.train.last !== null && v.train.last.opened.length > 0; },
          want: function (v) {
            var last = v.train.last;
            return last.reformed.length === 1 && last.awakened.length === 1 && !last.injured.length && mixed(last.opened);
          },
        },
      },
      // ここから、演出の途中で止めたもの
      {
        // 左の2本が止まり、右の3本は回っている
        preset: 'reel',
        sample: {
          what: '左の2本は大当たりでなく、右の3本のどれかにドパ級が出る', seed: 15, press: true, until: ready,
          want: function (v) { return !jackpots(v, 0, 2) && hits(v.train.last, 'dopa').length > 0; },
        },
        hold: { beat: 'reel', step: 3 },
      },
      {
        preset: 'huge',
        sample: {
          what: '特大が2本と、伸びなしがあり、ドパ級はない', seed: 8, press: true, until: ready,
          want: function (v) { return hits(v.train.last, 'huge').length === 2 && hits(v.train.last, 'none').length > 0 && !hits(v.train.last, 'dopa').length; },
        },
        hold: { beat: 'huge' },
      },
      {
        preset: 'dopa',
        sample: { what: 'ドパ級が1本', seed: 15, press: true, until: ready, want: function (v) { return hits(v.train.last, 'dopa').length === 1; } },
        hold: { beat: 'dopa' },
      },
      {
        // 3人目まで開いたところ
        preset: 'talent',
        sample: {
          what: '3人の素質が開き、はずれがいて、最後の1人が大当たり', seed: 1, press: true, ai: { recruit: 'gamble' }, until: ready,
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
          what: '2人が覚醒し、リールは伸びなしが3本以上で、大当たりがない', seed: 31, press: true, until: ready,
          want: function (v) { return v.train.last.awakened.length === 2 && hits(v.train.last, 'none').length >= 3 && !jackpots(v, 0); },
        },
        hold: { beat: 'awake' },
      },
    ],
  });
})();
