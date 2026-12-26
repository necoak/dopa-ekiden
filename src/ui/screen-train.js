// 練習の画面（局面 train）。上から：リール5本と、見込み → 実際の秒／戦力の表（1〜8区。区・適性・走る人・秒の段）／問いと、方針の札3枚（おすすめが、はじめから選ばれている）と理由／主ボタン。
// ここまでが、送らずに見える（docs/backlog.md T-639 の条件17）。送ると、部員12人の一覧（共通の選手の行）。
// local：{ policy: 選んだ札（まだ触っていなければ、おすすめ。1回でも触ったら、表の秒の段は、その札の見込みになる） }
// 方針の札・順・おすすめ・理由の種・見込みの秒・結果の秒は、どれも view.train のまま（docs/api.md 11.5節）。画面は、理由の文と並べ方だけを持つ。
// 演出（motion.js）の段：reel（5本が左から順に、同じ間で止まる）→ huge か dopa（大当たり）→ open（新入生の素質が1人ずつ開く。その年の1回目だけ）→ awake（覚醒）。
// 止まった窓の役と伸びのほかは、まだ来ていない段の値を描かない。演出のあいだ、表・札・一覧は押す前のもの（cue.before）のままで、結果の秒と「+3」は最後の見た目で出る。
// 大当たり・素質・覚醒の見せ場（.show）は、札と一覧の上に重ねる。下のものは消さずに見えなくするだけなので、どこも動かない。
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

  // 「夏合宿」「2回目の練習」
  function roundName(camp, index) {
    return camp ? '夏合宿' : index + '回目の練習';
  }
  // リールの下の1行：回す前は何回目か、回したあとは「見込み 41秒 → 実際 58秒速くなった」。
  // 秒は、区間の秒と足し引きしてくらべるので、分にしない
  function outcome(train, cue) {
    var last = train.last;
    if (cue) return [text('', roundName(last.camp, last.index) + '中')];
    if (!last) return [text('', roundName(train.camp, train.index) + '（全' + train.count + '回）')];
    if (last.sec === null) return [text('', roundName(last.camp, last.index) + 'の結果')]; // 前の版の保存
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

  // ---- 戦力の表：区・適性・走る人・秒 ----

  // 結果の区間ごとの数（1区から順）。まだ回していないか、前の版の保存なら null
  function results(train) {
    return train.last && train.last.sections;
  }
  function pickedPolicy(train, key) {
    return train.policies.filter(function (p) { return p.key === key; })[0];
  }
  // 画面に出す方針の札（おすすめから順）。3回終わったら、ない
  function cards(train) {
    return train.policies.filter(function (p) { return p.order; }).sort(function (a, b) { return a.order - b.order; });
  }

  // 秋の故障で、今年は走れない人（走れるかは、秋の練習が終わってから分かる）
  function out(view) {
    return view.members.filter(function (m) { return !m.canRun; });
  }

  // key：秒の段に出す方針（null なら、直前の回の結果）。
  // 見込みは、いまの戦力でいちばん速い並びの秒。結果は、回す前の並びのままの秒。だから、2つで走る人が違うことがある
  function strength(view, key) {
    var train = view.train;
    var names = {};
    var lost = out(view).map(function (m) { return m.id; });
    view.members.forEach(function (m) { names[m.id] = ui.surname(m.name); });
    var fits = {};
    var runners = {};
    var secs = {};
    var plan = key === null ? null : pickedPolicy(train, key);
    function put(no, memberId, fit) {
      fits[no] = fit;
      runners[no] = el('span', { 'data-name': true, 'data-out': lost.indexOf(memberId) >= 0, text: names[memberId] });
    }
    if (plan) {
      var list = cards(train);
      train.sections.forEach(function (s, i) {
        put(s.no, s.runner.memberId, s.runner);
        // ほかの2枚より速くなる区間は、濃く
        var top = plan.sections[i] > 0 && list.every(function (p) { return p === plan || p.sections[i] < plan.sections[i]; });
        secs[s.no] = el('span', { class: 'sec', 'data-top': top, 'data-long': plan.sections[i] > 99, text: plan.sections[i] + '秒' });
      });
    } else {
      results(train).forEach(function (r) {
        put(r.no, r.memberId, r);
        secs[r.no] = el('span', { class: 'sec', 'data-up': r.sec > 0, 'data-long': r.sec > 99, text: r.sec + '秒' });
      });
    }
    return parts.strength({
      label: plan ? 'いまの戦力と、速くなる見込み' : '練習のあとの戦力と、速くなった秒',
      sections: train.sections,
      rows: [
        { key: 'fit', label: '適性', cells: fits },
        { key: 'runner', label: '走者', cells: runners },
        { key: plan ? 'plan' : 'gain', label: plan ? '見込' : '結果', cells: secs },
      ],
    });
  }

  // ---- 問いと、方針の札 ----

  // 理由の文（種は view の reason）
  function reasonText(reason) {
    return reason.key === 'weak' ? '補強したい' + reason.section.name + 'が速くなる' : 'いちばん速くなる';
  }

  function question(view) {
    var train = view.train;
    return el('div', { class: 'train-ask' }, [
      el('h2', { 'data-nowrap': true }, train.done ? ['今年の練習は終わり'] : [
        train.camp ? text('camp-tag', '夏合宿') : null,
        (train.last ? '次は' : '') + 'どこを伸ばす？',
      ]),
      // 免除の年は null
      view.qualifyChance === null ? null : el('p', { class: 'chance', 'data-nowrap': true }, ['突破 ', el('strong', { text: view.qualifyChance + '%' })]),
    ]);
  }

  // running：演出のあいだ。view は押す前のもので、いま回している方針を、選べない見た目で出す
  function planning(view, key, onchange, running) {
    var list = cards(view.train);
    var best = list[0];
    var weak = best.reason.key === 'weak' ? best.reason.section : null;
    return parts.picks({
      group: 'policy', label: '練習の方針', value: key, look: 'across', onchange: onchange, resting: running, again: true,
      reason: reasonText(best.reason),
      options: list.map(function (p) {
        return {
          key: p.key, label: p.label, best: p.best,
          notes: [
            el('span', { class: 'plan-sec', 'data-nowrap': true }, ['約', el('strong', { text: p.sec + '秒' }), '速い']),
            // おすすめの理由が1つの区間のことなら、その区間の秒を3枚に並べる（合計がいちばん大きい札とは限らないので）
            weak ? el('span', { class: 'plan-weak', 'data-nowrap': true, text: weak.name + ' ' + p.sections[weak.no - 1] + '秒' }) : null,
          ].filter(Boolean),
        };
      }),
    });
  }

  // 3回終わったあと、札の場所に（高さは札と同じ）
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

  // ---- 部員の一覧（共通の選手の行） ----

  // その回の出来事の札。2つ重なったら、先のもの
  var EVENTS = [['injured', '故障', 'bad'], ['reformed', '改心', 'good'], ['awakened', '覚醒', 'good'], ['recovered', '回復', 'heal']];
  function eventTag(last, id) {
    var hit = EVENTS.filter(function (e) { return last[e[0]].some(function (m) { return m.memberId === id; }); })[0];
    return hit ? { text: hit[1], tone: hit[2] } : null;
  }

  // 回す前（と演出のあいだ）は、いまの適性。回したあとは、伸びた数と、走る区間が何秒速くなったか
  function squad(view, running) {
    var train = view.train;
    var last = running ? null : train.last;
    var done = last && last.sections;
    var at = {};
    (done || train.sections.map(function (s) { return { no: s.no, memberId: s.runner.memberId, rank: s.runner.rank, value: s.runner.value }; })).forEach(function (r) { at[r.memberId] = r; });
    var moods = {};
    var gains = {};
    if (last) {
      last.opened.forEach(function (m) { moods[m.memberId] = m.mood; });
      last.members.forEach(function (m) {
        gains[m.memberId] = {};
        m.abilities.forEach(function (a) { gains[m.memberId][a.key] = a.gain; });
      });
    }
    return parts.roster({
      name: 'train',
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
    });
  }

  // ---- 大当たり・素質・覚醒の見せ場（演出の途中だけ。札と一覧の場所に重ねる） ----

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
  var FIRST = {
    what: '1年目の1回目を回す前で、おすすめが、いちばん速い札でなく、補強したい区間の速くなる札', seed: 2, until: ready,
    want: function (v) {
      var list = cards(v.train);
      return v.year === 1 && !v.train.last && list[0].reason.key === 'weak' && list[0].sec < list[1].sec;
    },
  };
  var ADVISED = { policy: 'advised' };

  ui.registerScreen('train', {
    render: function (local, cue) {
      var view = ui.view();
      var shown = cue ? cue.before : view; // まだ変わっていない所（帯・表・札・一覧・見込み）
      var train = view.train;
      var list = cards(shown.train);
      var policy = cue ? train.last.policy : local.policy || (train.done ? null : list[0].key);
      // 表の秒の段：回したあとは結果。札に触ったら、その札の見込み
      var plan = cue || local.policy || !results(train) ? policy : null;
      return parts.screen({
        name: 'train',
        scroll: true,
        head: parts.hud(shown),
        body: [
          machine(train, cue),
          plan === null && !results(train) ? null : strength(shown, plan),
          question(shown),
          el('div', { class: 'lower', 'data-covered': !!cue && cue.name !== 'reel' }, [
            shown.train.done ? finished(shown) : planning(shown, policy, function (key) {
              local.policy = key;
              ui.redraw();
            }, !!cue),
            squad(shown, !!cue),
            showing(train, cue),
          ]),
        ],
        foot: [
          parts.button({
            label: cue ? ui.motion.skipLabel : !train.done ? pickedPolicy(train, policy).label + 'を伸ばす' : view.exempt ? '区間エントリーへ' : '予選会へ',
            key: 'go',
            primary: true,
            onclick: function (event) { ui.act(train.done ? { type: 'next' } : { type: 'train', policy: policy }, event); },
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
        // おすすめでない札を押した所。秒の段が、その札のものになる
        preset: 'pick',
        sample: FIRST,
        open: function () { return { policy: cards(ui.view().train)[1].key }; },
      },
      {
        preset: 'result',
        sample: {
          what: '2回目（夏合宿）の結果で、見込みより速く、0秒の区間もある。次は秋', seed: 1, ai: ADVISED,
          until: function (v) { return ready(v) && v.train.last !== null && v.train.last.camp; },
          want: function (v) { return v.train.last.sec > v.train.last.expected && v.train.last.sections.some(function (s) { return s.sec === 0; }); },
        },
      },
      {
        // 部員の一覧まで送った所
        preset: 'list',
        sample: {
          what: '一覧のはじめの6人に、覚醒・故障・称号が2つ以上の部員がいる', seed: 42, ai: ADVISED, until: function (v) { return ready(v) && v.train.last !== null; },
          want: function (v) {
            return among(v, 6, has(v.train.last.awakened)) && among(v, 6, has(v.train.last.injured)) && among(v, 6, function (m) { return m.titles.length > 1; });
          },
        },
        after: function (root) { root.querySelector('.roster').scrollIntoView(); },
      },
      {
        preset: 'done',
        sample: {
          what: '3回終わり、秋の故障で走れない部員が2人以上いて、次が予選会', seed: 59, ai: ADVISED, until: function (v) { return v.phase === 'train' && v.train.done; },
          want: function (v) { return !v.exempt && out(v).length > 1; },
        },
      },
      {
        // 1回目の結果の、改心した部員のところまで送った所。下に、素質が開いた新入生
        preset: 'reform',
        sample: {
          what: '1回目の結果。改心した部員がいて、素質の当たりとはずれが両方いる', seed: 18, ai: { recruit: 'gamble', policy: 'advised' },
          until: function (v) { return ready(v) && v.train.last !== null && v.train.last.opened.length > 0; },
          want: function (v) { return v.train.last.reformed.length === 1 && mixed(v.train.last.opened); },
        },
        after: function (root) {
          var id = ui.view().train.last.reformed[0].memberId;
          root.querySelector('[data-person="' + id + '"]').scrollIntoView();
        },
      },
      // ここから、演出の途中で止めたもの
      {
        // 左の2本が止まり、右の3本は回っている
        preset: 'reel',
        sample: {
          what: '左の2本は大当たりでなく、右の3本のどれかにドパ級が出る', seed: 15, press: true, ai: ADVISED, until: ready,
          want: function (v) { return !jackpots(v, 0, 2) && hits(v.train.last, 'dopa').length > 0; },
        },
        hold: { beat: 'reel', step: 3 },
      },
      {
        preset: 'huge',
        sample: {
          what: '特大が2本と、伸びなしがあり、ドパ級はない', seed: 8, press: true, ai: ADVISED, until: ready,
          want: function (v) { return hits(v.train.last, 'huge').length === 2 && hits(v.train.last, 'none').length > 0 && !hits(v.train.last, 'dopa').length; },
        },
        hold: { beat: 'huge' },
      },
      {
        preset: 'dopa',
        sample: { what: 'ドパ級が1本', seed: 15, press: true, ai: ADVISED, until: ready, want: function (v) { return hits(v.train.last, 'dopa').length === 1; } },
        hold: { beat: 'dopa' },
      },
      {
        // 3人目まで開いたところ
        preset: 'talent',
        sample: {
          what: '3人の素質が開き、はずれがいて、最後の1人が大当たり', seed: 1, press: true, ai: { recruit: 'gamble', policy: 'advised' }, until: ready,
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
})();
