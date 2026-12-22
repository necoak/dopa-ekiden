// 練習の画面（局面 train）。上から：リール5本とチームの平均、直前の結果の知らせ、次の回の方針、主ボタン。
// 高さ560に収める。知らせと方針の場所は行の数が決まっていて、何が起きても主ボタンもリールも動かない。
// local：{ policy: 選んでいる方針（なければ前回の方針） }
(function () {
  'use strict';
  var Dopa = globalThis.Dopa;
  var ui = Dopa.ui;
  var el = ui.el;
  var parts = ui.parts;

  // 知らせの場所の行の数（CSS の .news の高さと合わせる）
  var NEWS_LINES = 5;

  function text(cls, t) {
    return el('span', { class: cls, 'data-nowrap': true, text: t });
  }
  function abilityLabel(train, key) {
    return train.reels.filter(function (r) { return r.key === key; })[0].label;
  }

  // ---- リールと平均 ----

  // 回す前（last がない）は「？」
  function reel(r, result) {
    return el('div', { class: 'reel' }, [
      text('reel-name', r.label),
      el('div', { class: 'window', 'data-tier': result ? result.tier : 'idle' }, [
        el('span', { class: 'tier', 'data-nowrap': true, 'data-length': result ? result.tierLabel.length : 1, text: result ? result.tierLabel : '？' }),
        result ? text('gain', '+' + result.gain.toFixed(1)) : null,
      ]),
    ]);
  }

  function machine(view) {
    var train = view.train;
    var last = train.last;
    var caption = last ? (last.camp ? '夏合宿' : last.index + '回目の練習') + 'の結果' : view.year + '年目の練習';
    return el('section', { class: 'machine' }, [
      el('div', { class: 'strip' }, [text('', caption), last ? text('', '全員の平均の伸び') : null]),
      el('div', { class: 'reels' }, train.reels.map(function (r, i) { return reel(r, last && last.reels[i]); })),
      el('div', { class: 'strip' }, [
        el('span', { 'data-nowrap': true }, ['チームの平均　総合 ', parts.rank(view.team.rank, view.team.total)]),
        // 免除の年は null
        view.qualifyChance === null ? null : el('span', { 'data-nowrap': true }, ['突破の見込み ', el('strong', { text: view.qualifyChance + '%' })]),
      ]),
      el('div', { class: 'averages' }, view.team.abilities.map(function (a) {
        return el('div', { class: 'average', role: 'group', 'aria-label': a.label }, [
          parts.rank(a.rank, a.value),
          text(a.delta ? 'delta up' : 'delta', last ? '+' + a.delta : '−'),
        ]);
      })),
    ]);
  }

  // ---- 知らせ：1人1行。入りきらない分は「ほか○人」。「今年は走れない」は先頭に、必ず全員 ----

  function line(kind, tag, name, detail) {
    return el('li', { class: 'news-line', 'data-news': kind }, [
      text('news-tag', tag),
      el('span', { class: 'news-name', 'data-name': true, text: name }),
      text('news-detail', detail),
    ]);
  }

  function resultLines(train) {
    var last = train.last;
    var out = last.injured.filter(function (m) { return m.outForRace; }).map(function (m) { return line('out', '故障', m.name, '今年は走れない'); });
    var rest = last.awakened.map(function (m) {
      return line('awakened', '覚醒', m.name, m.abilities.map(function (k) { return abilityLabel(train, k); }).join('・') + ' +' + m.gain);
    }).concat(last.injured.filter(function (m) { return !m.outForRace; }).map(function (m) {
      return line('injured', '故障', m.name, '次の練習は伸びない');
    }), last.recovered.map(function (m) {
      return line('recovered', '回復', m.name, 'けがが治った');
    }));
    if (!out.length && !rest.length) return [el('li', { class: 'news-line quiet', text: '覚醒も故障もなかった' })];
    var room = NEWS_LINES - out.length;
    if (rest.length > room) {
      var shown = Math.max(0, room - 1);
      rest = rest.slice(0, shown).concat(el('li', { class: 'news-line quiet', 'data-news': 'more', text: 'ほか' + (rest.length - shown) + '人' }));
    }
    return out.concat(rest);
  }

  function rookieLines(view) {
    var rookies = view.members.filter(function (m) { return m.isNew; });
    return [el('li', { class: 'news-line title', text: '新しく入った' + rookies.length + '人' })].concat(rookies.map(function (m) {
      return el('li', { class: 'news-line', 'data-news': 'rookie' }, [
        el('span', { class: 'news-name', 'data-name': true, text: m.name }),
        text('news-detail', '得意 ' + m.specialty.label),
        el('span', { class: 'news-total', 'data-nowrap': true }, ['総合 ', parts.rank(m.rank, m.total)]),
      ]);
    }));
  }

  // ---- 方針 ----

  function times(n) {
    return n + '倍';
  }
  // 「スピードの伸び 2倍、故障はふつう」。倍率は policies の effects・injuryTimes をそのまま言葉にするだけ
  function policyNote(train, policy) {
    var groups = []; // 同じ倍率の能力をまとめる
    policy.effects.forEach(function (e) {
      var g = groups.filter(function (x) { return x.times === e.times; })[0];
      if (!g) groups.push((g = { times: e.times, labels: [] }));
      g.labels.push(abilityLabel(train, e.ability));
    });
    var growth = groups.map(function (g) {
      return (g.labels.length === train.reels.length ? '全部' : g.labels.join('・')) + 'の伸び ' + times(g.times);
    }).join('、');
    var part = 1 / policy.injuryTimes;
    var injury = part === 1 ? 'ふつう' : part > 1 && Number.isInteger(part) ? part + '分の1' : times(policy.injuryTimes);
    return growth + '、故障は' + injury;
  }

  function planning(view, key, onchange) {
    var train = view.train;
    var policy = train.policies.filter(function (p) { return p.key === key; })[0];
    return el('section', { class: 'plan' }, [
      train.camp
        ? el('p', { class: 'plan-next camp' }, [text('camp-tag', '次は夏合宿'), text('', 'よく伸びるが、故障も増える')])
        : el('p', { class: 'plan-next', 'data-nowrap': true, text: '次は' + train.index + '回目（全' + train.count + '回）。方針を選ぶ' }),
      parts.choices({
        group: 'policy',
        look: 'tabs',
        label: '練習の方針',
        value: key,
        options: train.policies.map(function (p) { return { key: p.key, label: p.label }; }),
        onchange: onchange,
      }),
      el('p', { class: 'plan-note', 'data-nowrap': true, text: policyNote(train, policy) }),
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

  ui.registerScreen('train', {
    render: function (local) {
      var view = ui.view();
      var train = view.train;
      var policy = local.policy || train.policy;
      return parts.screen({
        name: 'train',
        head: parts.hud(view),
        body: [
          machine(view),
          el('ul', { class: 'news' }, train.last ? resultLines(train) : rookieLines(view)),
          train.done ? finished(view) : planning(view, policy, function (key) {
            local.policy = key;
            ui.redraw();
          }),
        ],
        foot: [
          train.done
            ? parts.button({ label: view.exempt ? '区間エントリーへ' : '予選会へ', key: 'go', primary: true, onclick: function () { ui.act({ type: 'next' }); } })
            : parts.button({ label: 'スピン', key: 'go', primary: true, onclick: function () { ui.act({ type: 'train', policy: policy }); } }),
        ],
      });
    },
    open: function (seed) { ui.sample.phase('train', seed); },
    presets: [
      {
        // 覚醒・故障・治った部員が全部あり、次が夏合宿
        preset: 'result',
        open: function () { ui.sample.reach({ seed: 178, until: function (v) { return v.year === 2 && v.phase === 'train' && v.train.last !== null; } }); },
      },
      {
        // 3回終わり、秋の故障で走れない部員がいる
        preset: 'done',
        open: function () { ui.sample.reach({ seed: 21, until: function (v) { return v.phase === 'train' && v.train.done; } }); },
      },
    ],
  });
})();
