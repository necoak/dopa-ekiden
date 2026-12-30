// かんたん版の「おまかせ」の決め方と、並びの3つの案。画面（src/simple/）と、強さの測定（tools/measure-simple.mjs）が同じものを使う。
// 決めるときに読むのは、画面に出ているもの（view）と予報だけ。エンジンの計算と保存の形には触らない（渡す操作は、いまの版の画面と同じ種類）。
//   おまかせ：入部する3人・個人メニュー・夏の行き先
//   いつもの並び：ガチャのあとに、はっきり速くなるときだけ変える（policy.settle）
//   本番：1日目の前に、8区間まとめた3つの案（policy.plans）から1つ。2日目の前に、まだ走っていない人と控えだけで、もう1回
(function () {
  'use strict';
  var Dopa = (globalThis.Dopa = globalThis.Dopa || {});

  var policy = {};

  // ---- かんたん版だけの数値（いまの版の config.js は書きかえない。読み込んだあとに、ここで替える） ----

  // 爆発ねらいの、役の出やすさ。from：本番力がこの数以上の人に使う。激走とブレーキにかたよる（本番力が高いほど、激走が多くブレーキが少ない）。
  // エンジンの「声の札」の仕組みを、そのまま使う（粘りの重みをブレーキに移してから、倍率を掛ける）
  policy.bursts = [
    { key: 'burst3', from: 75, times: { brake: 0.47, good: 0.4, fast: 1, blaze: 8.15 } },
    { key: 'burst2', from: 60, times: { brake: 0.84, good: 0.5, fast: 1, blaze: 5.83 } },
    { key: 'burst1', from: 0, times: { brake: 1.06, good: 0.6, fast: 1, blaze: 4.55 } },
  ];
  // ライバルの速さ（いまの版は 30秒。声がけで速くなるぶんが入った数。声がけをなくし、ガチャ券で強くなるぶんを合わせた数にしてある）
  policy.paceSec = 26;
  // いつもの並びを変えるのは、8区間の合計で、この秒数以上速くなるときだけ（少しの差で、毎回は変わらないように）
  policy.minGainSec = 20;

  // 本番力に賭ける案で、かならず走る人の数（控えも入れて、本番力の高い順）。all：8区間まとめて、back：2日目だけ
  policy.stars = { all: 6, back: 3 };
  // 予報に合わせる案で、ねらった天候のときをどれだけ重く見るか（1 なら、外れたときのことを全く考えない）
  policy.skyBet = 0.75;
  // おすすめの並びの、年ごとのぶれ（1人1区間あたりの秒の標準偏差）。だから、同じ部員でも、年によって少し違う案になる
  policy.noiseSec = 12;

  // ---- ガチャ券：新入生ガチャと練習ガチャで共用。通常ガチャは券なしで、いつでも引ける ----
  //   recruit：候補6人の段（tiers）と、初期能力に足す数（bonus）、高い段の見立てごとの天才の確率（genius。残りは早熟）
  //   train：伸びの倍率（growth）と、特大以上の出やすさの倍率（huge）
  //   recruit.say・train.say：画面に出す効き目（新入生は、1年目の春600回分で測った、入部する3人の割合と、総合の平均の差）
  policy.tickets = {
    rare: { label: 'レア', recruit: { tiers: ['high', 'high', 'high', 'high', 'mid', 'mid'], bonus: 2, genius: [0.25, 0.4], say: ['天才 約26%', '強さ+6'] }, train: { growth: 1.2, huge: 2, say: ['伸び1.2倍', '大当たり2倍'] } },
    super: { label: 'スーパー', recruit: { tiers: ['high', 'high', 'high', 'high', 'high', 'high'], bonus: 5, genius: [0.6, 0.7], say: ['天才 約65%', '強さ+11'] }, train: { growth: 1.5, huge: 4, say: ['伸び1.5倍', '大当たり4倍'] } },
  };
  policy.plainSay = { recruit: ['天才 約9%', 'ふつう'], train: ['ふつうの伸び'] };
  // もらえる券：前の年の成績と、スポンサーの社数で決まる → [{ from: わけ, kind, n }]。last：前の年の記録（1年目の春は null）
  policy.award = function (last, sponsors) {
    var out = [];
    if (last && last.won) out.push({ from: '総合優勝', kind: 'super', n: 1 }, { from: '総合優勝', kind: 'rare', n: 1 });
    else if (last && last.ran && last.rank <= Dopa.config.money.topRank) out.push({ from: '総合' + last.rank + '位', kind: 'super', n: 1 });
    else if (last && last.seeded) out.push({ from: 'シード権', kind: 'rare', n: 1 });
    var most = Dopa.config.money.sponsor.range[1];
    if (sponsors > 0) out.push({ from: 'スポンサー' + sponsors + '社', kind: 'rare', n: sponsors >= most ? 2 : 1 });
    return out;
  };
  // config のこの場所だけを替えて fn を呼び、必ず元に戻す（エンジンのファイルは変えない。計算はエンジンのまま）
  function having(holder, key, value, fn) {
    var old = holder[key];
    holder[key] = value;
    try { return fn(); } finally { holder[key] = old; }
  }
  // 券で新入生ガチャを引くときの state：候補6人を、よい出やすさで作り直したもの（名前は同じ）。kind が normal なら、そのまま
  policy.scout = function (state, kind) {
    var ticket = policy.tickets[kind];
    if (!ticket) return state;
    var config = Dopa.config;
    var mode = config.modes.filter(function (m) { return m.key === state.mode; })[0];
    var tiers = config.member.tiers.map(function (t) {
      return t.key !== 'high' ? t : Object.assign({}, t, { reads: t.reads.map(function (read, i) {
        return Object.assign({}, read, { paces: [{ key: 'early', prob: Math.round((1 - ticket.recruit.genius[i]) * 100) / 100 }, { key: 'genius', prob: ticket.recruit.genius[i] }] });
      }) });
    });
    return having(config.member, 'tiers', tiers, function () {
      return having(config.recruit, 'tiers', ticket.recruit.tiers, function () {
        return Object.assign({}, state, { candidates: Dopa.member.createCandidates({
          seed: state.seed, year: state.year, prestige: state.prestige, members: state.members,
          mode: Object.assign({}, mode, { recruitBonus: mode.recruitBonus + ticket.recruit.bonus }),
        }) });
      });
    });
  };
  // 券で練習ガチャを引く：fn（練習の操作を渡すところ）のあいだだけ、伸びと特大以上の出やすさを上げる
  policy.boost = function (kind, fn) {
    var ticket = policy.tickets[kind];
    if (!ticket) return fn();
    return having(Dopa.config.train, 'places', Dopa.config.train.places.map(function (p) {
      var effects = Dopa.config.member.abilities.map(function (a) {
        var own = p.effects.filter(function (e) { return e.ability === a.key; })[0];
        return { ability: a.key, times: (own ? own.times : 1) * ticket.train.growth };
      });
      return Object.assign({}, p, { effects: effects, hugeTimes: p.hugeTimes * ticket.train.huge });
    }), fn);
  };

  // ---- 称号の効果（企画書7節の称号は飾り。かんたん版だけ、強くなる）。効くのは、取った年の次の年から ----
  //   section・face・record：その区間賞を取った区間を走るときに、総合力に足す数（重なる）。all：どの区間でも足す数。
  //   weather：雪将軍・雨将軍が、その天候の日に速くなる秒。liked：もともとその天候が得意な人（60秒速い）に重ねる秒
  policy.titles = { section: 6, record: 4, face: 4, all: 3, weather: 40, liked: 20 };
  // 区間賞（prizes）→ year 年に効いている称号 [{ label, no: 区間（null はどこでも）, plus }] か [{ label, weather, sec }]。likeKey：得意な天候
  policy.effectsOf = function (prizes, year, likeKey) {
    var got = (Array.isArray(prizes) ? prizes : []).filter(function (p) { return p.year < year; });
    if (!got.length) return [];
    var t = policy.titles;
    var out = [];
    Dopa.member.titles(got).forEach(function (x) {
      var kind = Dopa.config.title.kinds.filter(function (k) { return x.key.indexOf(k.key) === 0; })[0];
      if (kind.weather) out.push({ label: x.label, weather: kind.weather, sec: likeKey === kind.weather ? t.liked : t.weather });
      else if (kind.key === 'all') out.push({ label: x.label, no: null, plus: t.all });
      else if (kind.key === 'record') {
        got.filter(function (p) { return p.isRecord; }).map(function (p) { return p.section; }).filter(function (no, i, list) { return list.indexOf(no) === i; })
          .forEach(function (no) { out.push({ label: x.label, no: no, plus: t.record }); });
      } else out.push({ label: x.label, no: Number(x.key.slice(kind.key.length)), plus: t[kind.key] });
    });
    return out;
  };
  // その区間での総合力に、称号で足す数
  policy.plusOf = function (prizes, year, no) {
    return policy.effectsOf(prizes, year, null).reduce(function (n, e) { return n + (e.plus && (e.no === null || e.no === no) ? e.plus : 0); }, 0);
  };
  function quickSec(prizes, year, likeKey, weather) {
    return policy.effectsOf(prizes, year, likeKey).reduce(function (n, e) { return n + (e.weather === weather ? e.sec : 0); }, 0);
  }
  var now = 1; // いま計算している契約の年（下の入口が、呼ばれるたびに合わせる）。取った年のうちは効かないので、走り終えた区間のタイムは変わらない
  // エンジンの2か所（区間の適性と、1区間の走り）に、称号の分を足す。並びの決め方・本番のタイム・画面の数は、どれもここを通るので、食い違わない。
  // エンジンのファイルは変えない：いまの版には、この重ね書きが入らない
  function addTitles() {
    var member = Dopa.member;
    if (member.fit.titled) return;
    ['view', 'apply', 'recruitBoard', 'trainBoard'].forEach(function (name) {
      var original = Dopa.season[name];
      var entry = function (state) {
        now = state.year;
        var out = original.apply(this, arguments);
        // 画面の部員には区間賞の数しか入っていないので、効果を出すための一覧（won）を足す
        if (name === 'view') out.members.forEach(function (m) { m.won = state.members.filter(function (x) { return x.id === m.id; })[0].prizes; });
        return out;
      };
      Dopa.season[name] = entry;
      if (Dopa.engine) Dopa.engine[name] = entry;
    });
    var fit = member.fit;
    member.fit = function (person, section) {
      // 能力の上限（100）では止めない：区間賞を取る人はもともと100に近く、止めると称号がほとんど効かない
      return fit(person, section) + (person.prizes && person.prizes.length ? policy.plusOf(person.prizes, now, section.no) : 0);
    };
    member.fit.titled = true;
    var perform = Dopa.race.perform;
    Dopa.race.perform = function (section, person, form, callKey, weather, slip, like) {
      var ran = perform.apply(this, arguments);
      var sec = person.prizes && person.prizes.length ? quickSec(person.prizes, now, like, weather) : 0;
      return sec ? Object.assign({}, ran, { time: ran.time - sec }) : ran;
    };
  }

  policy.tune = function (config) {
    addTitles();
    config.race.rivals.paceSec = policy.paceSec;
    config.race.swapsPerDay = 99; // 2日目の4人を、朝に並べかえられるように
    config.call.kinds = config.call.kinds.filter(function (k) { return !/^burst/.test(k.key); }).map(function (k) { return Object.assign({}, k, { share: 0 }); })
      .concat(policy.bursts.map(function (b) {
        return { key: b.key, label: '爆発ねらい', note: '激走かブレーキが出やすい', rare: 'normal', share: 1, weightTimes: b.times, moves: { from: ['hold'], to: 'brake' }, accidentTimes: 1, inWeather: null };
      }));
    config.call.hand = policy.bursts.length; // 爆発ねらいだけが、いつも全部手にある
  };

  // ---- 並びの計算 ----

  function sections() { return Dopa.config.race.sections; }
  function byId(view, id) { return view.members.filter(function (m) { return m.id === id; })[0]; }
  function abilitiesOf(m) {
    var out = {};
    m.abilities.forEach(function (a) { out[a.key] = a.value; });
    return out;
  }
  function sum(list) { return list.reduce(function (a, b) { return a + b; }, 0); }

  // 区間ごとに1人ずつ、costs[人][区間] の合計がいちばん小さい組 → [人の番号]
  function assign(costs, count) {
    var best = [{ sec: 0, picks: [] }];
    costs.forEach(function (row, who) {
      var next = best.slice();
      best.forEach(function (b, used) {
        if (!b) return;
        for (var s = 0; s < count; s += 1) {
          var to = used | (1 << s);
          if (to === used) continue;
          var sec = b.sec + row[s];
          if (!next[to] || sec < next[to].sec - 1e-9) {
            var picks = b.picks.slice();
            picks[s] = who;
            next[to] = { sec: sec, picks: picks };
          }
        }
      });
      best = next;
    });
    return best[(1 << count) - 1].picks;
  }

  // その区間を走ったときの、区間順位の目安（1〜16）。value：その区間の力。
  // ライバル15校の、力の決まり方（config.race.rivals）と、役のぶれだけから出す。その年の本当の相手は見ない
  policy.placeOf = function (no, value) {
    var section = sections()[no - 1];
    var r = Dopa.config.race.rivals;
    var tiers = Dopa.slot.raceProbabilities(r.nerve, null);
    var mean = sum(tiers.map(function (t) { return t.prob * t.tier.sec; }));
    var spread = sum(tiers.map(function (t) { return t.prob * Math.pow(t.tier.sec - mean, 2); })) * 2 / Math.pow(section.secPerPoint, 2);
    var wide = Math.sqrt(r.yearSpread * r.yearSpread + r.sectionSpread * r.sectionSpread + spread);
    var ahead = 0;
    for (var i = 0; i < r.count; i += 1) ahead += Dopa.util.normalCdf((r.weakest + r.step * i + r.paceSec / section.secPerPoint - value) / wide);
    return Math.round(1 + ahead);
  };

  // 天候を見ない、その区間の力の秒（小さいほど速い）
  function plainSec(m, section) { return -section.secPerPoint * Dopa.member.fit({ abilities: abilitiesOf(m), prizes: m.won }, section); }

  policy.burstOf = function (m) {
    var nerve = abilitiesOf(m).nerve;
    return policy.bursts.filter(function (b) { return nerve >= b.from; })[0].key;
  };
  // 1人が1区間を、その天候で走る秒の平均（力・天候・役・転倒・得意な天候）。burst：爆発ねらいか
  policy.expect = function (m, section, weather, burst) {
    var race = Dopa.race;
    var abilities = abilitiesOf(m);
    var call = burst ? policy.burstOf(m) : null;
    var fit = race.fitUnder(section, Dopa.member.fit({ abilities: abilities, prizes: m.won }, section), abilities, weather);
    var tiers = Dopa.slot.raceProbabilities(abilities.nerve, call, race.effectOn(section, weather).tierTimes, weather);
    var slip = race.canSlip(section, weather) ? race.slipChance(abilities.rough, call) * Dopa.util.average(Dopa.config.race.accident.sec) : 0;
    var like = m.like && m.like.key === weather ? Dopa.config.race.likes.sec : 0;
    return -section.secPerPoint * fit + sum(tiers.map(function (t) { return t.prob * t.tier.sec; })) + slip - like - quickSec(m.won, now, m.like ? m.like.key : null, weather);
  };

  // いつもの並び（id × 8）。lineup：いまの並び（いなくなった人の所は、空きとして扱う。null なら、はじめて）。ready：走れる人だけで組むか（本番の前）
  policy.settle = function (view, lineup, ready) {
    var people = view.members.filter(function (m) { return !ready || m.canRun; });
    var costs = people.map(function (m) { return sections().map(function (s) { return plainSec(m, s); }); });
    var picks = assign(costs, sections().length);
    var best = picks.map(function (i) { return people[i].id; });
    if (!lineup) return best;
    var at = lineup.map(function (id) { return people.map(function (m) { return m.id; }).indexOf(id); });
    if (at.indexOf(-1) >= 0) return best;
    function total(list) { return sum(list.map(function (who, s) { return costs[who][s]; })); }
    return total(at) - total(picks) >= policy.minGainSec ? best : lineup;
  };

  // ---- 本番の3つの案 ----

  // 予報のうち、並びを合わせる天候：晴れのほかで、いちばん確率の高いもの
  policy.targetOf = function (forecast) {
    return forecast.odds.filter(function (o) { return o.key !== Dopa.config.race.weathers[0].key; }).reduce(function (a, b) { return b.percent > a.percent ? b : a; });
  };
  // おすすめの並び：3つの案 → [{ key, lineup（id × 8）, burst, targets: { 日: ねらう天候 }, hit, miss }]
  // o：{ leg: 'all'（1日目の前。8区間まとめて、日をまたいで動かす）か 'back'（2日目の前。まだ走っていない人と控えだけ）, forecast: { out, back }, rng: 引く乱数,
  //      chosen: 1日目の前に選んだ案の key（'back' のときだけ。同じ案なら、並びはそのまま） }
  // lineup：動かす前の並び（id × 8）。hit・miss：それとくらべた秒の平均（負が速い）。hit は、どの日もねらった天候のとき、miss は、どの日も外れたとき
  policy.plans = function (view, lineup, o) {
    var days = sections().filter(function (s) { return o.leg === 'all' || s.leg === o.leg; });
    var from = sections().indexOf(days[0]);
    var pool = view.members.filter(function (m) { var at = lineup.indexOf(m.id); return m.canRun && (at < 0 || days.indexOf(sections()[at]) >= 0); });
    var targets = {};
    days.forEach(function (s) { targets[s.leg] = policy.targetOf(o.forecast[s.leg]); });
    var on = {
      hit: function (leg) { return [targets[leg]]; },
      miss: function (leg) { return o.forecast[leg].odds.filter(function (x) { return x.key !== targets[leg].key; }); },
      any: function (leg) { return o.forecast[leg].odds; },
    };
    function mean(m, s, burst, odds) {
      return sum(odds.map(function (x) { return x.percent * policy.expect(m, s, x.key, burst); })) / sum(odds.map(function (x) { return x.percent; }));
    }
    function gap(next, burst, when) {
      return sum(days.map(function (s, i) { return mean(byId(view, next[from + i]), s, burst, when(s.leg)) - mean(byId(view, lineup[from + i]), s, false, when(s.leg)); }));
    }
    // when：どの天候のときを、どれだけ見て並べるか [[on の1つ, 重み]]。must：かならず走る人（合計がいちばん小さくなるように、大きな数を引いておく）。noise：1人1区間ごとの引き
    function pick(burst, when, must, noise) {
      var picks = assign(pool.map(function (m, a) {
        return days.map(function (s, b) { return when.reduce(function (t, w) { return t + w[1] * mean(m, s, burst, w[0](s.leg)); }, 0) + (noise ? noise[a][b] : 0) - (must.indexOf(m) >= 0 ? 1e5 : 0); });
      }), days.length);
      var next = lineup.slice();
      picks.forEach(function (who, i) { next[from + i] = pool[who].id; });
      return next;
    }
    function draw() { return pool.map(function () { return days.map(function () { return o.rng.normal(0, policy.noiseSec); }); }); }
    // 本番力の高い人（控えも入れて。同じなら、いま走る人が先）
    var stars = pool.slice().sort(function (a, b) { return abilitiesOf(b).nerve - abilitiesOf(a).nerve || (lineup.indexOf(b.id) >= 0) - (lineup.indexOf(a.id) >= 0); }).slice(0, policy.stars[o.leg]);
    var noise = { sky: draw(), burst: draw() };
    function plan(key, next, burst) { return { key: key, lineup: next, burst: burst, targets: targets, hit: gap(next, burst, on.hit), miss: gap(next, burst, on.miss) }; }
    var bet = [[on.hit, policy.skyBet], [on.miss, 1 - policy.skyBet]];
    var sky = o.chosen === 'sky' ? lineup : pick(false, bet, [], noise.sky);
    if (gap(sky, false, on.hit) >= 0) sky = o.chosen === 'sky' ? lineup : pick(false, bet, [], null); // 当たっても速くならない引きは、出さない
    return [plan('usual', lineup, false), plan('sky', sky, false), plan('burst', o.chosen === 'burst' ? lineup : pick(true, [[on.any, 1]], stars, noise.burst), true)];
  };
  // ---- 見込み：下馬評と、3つの案で、どこまで届くか ----
  // エンジンの計算（区間のタイム・役の確率・天候・転倒・得意な天候）で、残りの区間を odds.runs 回走らせて数える。
  // 読むのは、画面に出してよいものだけ：予報の確率（決まっている天候は見ない）、相手の区間ごとの力（本番の「16校の強さ」と同じ）、いまのタイム。
  // 本番とは別の乱数なので、見込みを出しても、結果は変わらない
  policy.odds = { runs: 400, great: 0.1 }; // great：「大当たり」は、よいほうから数えて何割目か
  // その区間を、その天候で走るときの、引き方の表。u・v（0以上1未満）→ 秒
  function dice(section, weather, fit, abilities, call, like) {
    var race = Dopa.race;
    var base = race.sectionTime(section, race.fitUnder(section, fit, abilities, weather), 0);
    var tiers = Dopa.slot.raceProbabilities(abilities.nerve, call, race.effectOn(section, weather).tierTimes, weather);
    var slip = race.canSlip(section, weather) ? race.slipChance(abilities.rough, call) : 0;
    var hurt = Dopa.util.average(Dopa.config.race.accident.sec);
    return function (u, v, w) {
      var i = 0;
      while (i < tiers.length - 1 && u >= tiers[i].prob) { u -= tiers[i].prob; i += 1; }
      return base + tiers[i].tier.sec + (v < slip ? hurt : 0) - (typeof like === 'number' ? like : w < like.prob ? like.sec : 0);
    };
  }
  // o：{ leg: 'all' か 'back', forecast, rng, rivals: [{ name, fits: 区間ごとの力 }], standings: いまの順位（1日目の前は null） }
  // → { teams: 予想か、いまの順位 [{ rank, name, isMine, gapSec: 自分との差（前が負） }], plans: 案ごと [{ usual: ふつうの日の順位, great: 大当たりの日の順位, win, seed: 0〜1 }] }
  policy.prospect = function (view, plans, o) {
    var cfg = Dopa.config.race;
    var days = sections().filter(function (s) { return o.leg === 'all' || s.leg === o.leg; });
    var legs = days.map(function (s) { return s.leg; }).filter(function (l, i, list) { return list.indexOf(l) === i; });
    var made = {};
    function die(id, no, weather, make) { var k = id + '|' + no + '|' + weather; return made[k] || (made[k] = make()); }
    function likes(weather) { var kind = cfg.likes.kinds.filter(function (k) { return k.key === weather; })[0]; return { prob: kind ? kind.share : 0, sec: cfg.likes.sec }; }
    var rivals = o.rivals.map(function (r) {
      var power = Dopa.util.average(r.fits);
      return { name: r.name, fits: r.fits, abilities: { nerve: cfg.rivals.nerve, rough: cfg.rivals.rough.base + cfg.rivals.rough.pull * (power - cfg.rivals.rough.base), stamina: power } };
    });
    function start(name, isMine) { return o.standings ? o.standings.filter(function (t) { return isMine ? t.isMine : t.name === name; })[0].total : 0; }
    var from = rivals.map(function (r) { return start(r.name, false); });
    var mine = start(null, true);
    var totals = rivals.map(function () { return 0; });
    var own = 0;
    var ranks = plans.map(function () { return []; });
    for (var n = 0; n < policy.odds.runs; n += 1) {
      var sky = {};
      legs.forEach(function (l) {
        var u = o.rng.next() * 100;
        var odds = o.forecast[l].odds;
        var i = 0;
        while (i < odds.length - 1 && u >= odds[i].percent) { u -= odds[i].percent; i += 1; }
        sky[l] = odds[i].key;
      });
      var times = rivals.map(function (r, at) {
        return from[at] + sum(days.map(function (s) {
          var w = sky[s.leg];
          return die('r' + at, s.no, w, function () { return dice(s, w, r.fits[sections().indexOf(s)], r.abilities, null, likes(w)); })(o.rng.next(), o.rng.next(), o.rng.next()) - cfg.rivals.paceSec;
        }));
      });
      times.forEach(function (t, at) { totals[at] += t; });
      var luck = days.map(function () { return [o.rng.next(), o.rng.next()]; });
      plans.forEach(function (p, at) {
        var time = mine + sum(days.map(function (s, i) {
          var w = sky[s.leg];
          var id = p.lineup[sections().indexOf(s)];
          return die((p.burst ? 'b' : 'm') + id, s.no, w, function () {
            var m = byId(view, id);
            var abilities = abilitiesOf(m);
            var likeKey = m.like ? m.like.key : null;
            return dice(s, w, Dopa.member.fit({ abilities: abilities, prizes: m.won }, s), abilities, p.burst ? policy.burstOf(m) : null, (likeKey === w ? cfg.likes.sec : 0) + quickSec(m.won, now, likeKey, w));
          })(luck[i][0], luck[i][1], 0);
        }));
        if (!at) own += time;
        ranks[at].push(1 + times.filter(function (t) { return t < time; }).length);
      });
    }
    var teams = o.standings ? o.standings.map(function (t) { return { name: t.name, isMine: t.isMine, total: t.total }; })
      : [{ name: null, isMine: true, total: own / policy.odds.runs }].concat(rivals.map(function (r, at) { return { name: r.name, isMine: false, total: totals[at] / policy.odds.runs }; }));
    teams.sort(function (a, b) { return a.total - b.total; });
    var me = teams.filter(function (t) { return t.isMine; })[0].total;
    return {
      teams: teams.map(function (t, i) { return { rank: i + 1, name: t.name, isMine: t.isMine, gapSec: Math.round(t.total - me) }; }),
      plans: ranks.map(function (list) {
        list.sort(function (a, b) { return a - b; });
        function share(max) { return list.filter(function (r) { return r <= max; }).length / list.length; }
        return { usual: list[Math.floor(list.length / 2)], great: list[Math.floor(list.length * policy.odds.great)], win: share(1), seed: share(cfg.seedRank) };
      }),
    };
  };
  // 相手の15校（本番の「16校の強さ」と同じ、区間ごとの力）
  policy.rivalsOf = function (seed, year) {
    return Dopa.race.rivalFits(seed, year).map(function (fits, i) { return { name: Dopa.names.rivals[i], fits: fits }; });
  };

  // 引く乱数の流れ（年と、どちらの前か）。ほかの抽選とは混ざらない
  policy.rngOf = function (seed, year, leg) { return Dopa.rng.stream(seed, 'simple-lineup', year, leg); };

  // 2日目の並びにする、朝の入れ替えの列。1回の操作は「区間の人と補欠」なので、2人の場所の入れかえは、補欠をはさんで3回にする
  policy.swaps = function (view, now, next) {
    var lineup = now.slice();
    var out = [];
    function put(at, id) {
      out.push({ type: 'swap', section: sections()[at].no, memberId: id });
      lineup[at] = id;
    }
    for (;;) {
      var wrong = lineup.map(function (id, i) { return id === next[i] ? -1 : i; }).filter(function (i) { return i >= 0; });
      if (!wrong.length) return out;
      var ready = wrong.filter(function (i) { return lineup.indexOf(next[i]) < 0; })[0];
      if (ready !== undefined) { put(ready, next[ready]); continue; }
      var spare = view.members.filter(function (m) { return m.canRun && lineup.indexOf(m.id) < 0; })[0];
      if (!spare) return out;
      put(wrong[0], spare.id);
    }
  };

  // 区間を走る操作。burst：その日が爆発ねらいか
  policy.run = function (view, burst) {
    return { type: 'run', call: burst ? policy.burstOf(byId(view, view.race.lineup[view.race.next - 1].memberId)) : null };
  };

  // ---- おまかせ ----

  // board(picks)：勧誘の表（画面は Dopa.engine.recruitBoard）
  policy.recruits = function (view, board) {
    var picks = [];
    while (picks.length < view.recruit.pick) picks.push(board(picks).suggest.index);
    return picks;
  };
  policy.train = function (view) {
    var train = view.train;
    var menus = {};
    train.menus.forEach(function (m) { menus[m.memberId] = m.suggested.no; });
    return { type: 'train', place: train.board.places.filter(function (p) { return p.best; }).concat(train.places)[0].key, menus: menus, keep: [] };
  };

  // 画面を通らずに、契約を1つ進める（測定とテスト用）。api：{ view, apply, recruitBoard }（state を渡す形）、
  // choose('all' か 'back', plans, view, 2日ぶんの予報) → 案の番号。
  // spend(when, view, 手持ち) → 'normal'・'rare'・'super'。when は 'recruit' か 'train'（省いたら、券は使わない）。画面と同じ順に、同じ操作を渡す
  policy.play = function (api, state, choose, spend) {
    var lineup = null;
    var have = { rare: 0, super: 0 };
    for (;;) {
      var view = api.view(state);
      var step = function (a) { state = api.apply(state, a); view = api.view(state); };
      var pay = function (when) {
        var kind = spend ? spend(when, view, have) : 'normal';
        if (kind !== 'normal') have[kind] -= 1;
        return kind;
      };
      if (view.phase === 'contract') return state;
      if (view.phase === 'recruit') {
        policy.award(view.history[view.history.length - 1] || null, view.money.sponsors).forEach(function (a) { have[a.kind] += a.n; });
        if (!lineup) lineup = policy.settle(view, null, false);
        state = policy.scout(state, pay('recruit'));
        view = api.view(state);
        step({ type: 'recruit', picks: policy.recruits(view, function (p) { return api.recruitBoard(state, p); }) });
        lineup = policy.settle(view, lineup, false);
      } else if (view.phase === 'train' && !view.train.done) {
        var action = policy.train(view);
        policy.boost(pay('train'), function () { step(action); });
        lineup = policy.settle(view, lineup, view.train.done);
      } else if (view.phase === 'qualifier' && !view.qualifier.done) step({ type: 'qualify' });
      else if (view.phase === 'entry') {
        var forecast = view.entry.forecast;
        var draw = function (leg, now, chosen) {
          return policy.plans(view, now, { leg: leg, forecast: forecast, rng: policy.rngOf(state.seed, view.year, leg), chosen: chosen });
        };
        var plans = draw('all', lineup, null);
        var plan = plans[choose('all', plans, view, forecast)];
        step({ type: 'enter', lineup: plan.lineup });
        while (!view.race.done) {
          var section = sections()[view.race.next - 1];
          if (section.leg === 'back' && sections()[view.race.next - 2].leg === 'out') {
            var now = view.race.lineup.map(function (r) { return r.memberId; });
            plans = draw('back', now, plan.key);
            plan = plans[choose('back', plans, view, forecast)];
            policy.swaps(view, now, plan.lineup).forEach(step);
          }
          step(policy.run(view, plan.burst));
        }
      } else step({ type: 'next' });
    }
  };
  Dopa.simple = { policy: policy };
})();
