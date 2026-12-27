'use strict';
// 大会の結果と契約の終わりの画面（T-205）のうち、ブラウザなしで確かめられる所（持ち主：qa）。
// 正は docs/game-design.md 2・6・7節、docs/api.md 7節 result・contract、docs/backlog.md の T-205 の完了条件。
// 画面の文字の全部を、こちらで組み立てた1本の文字と比べる（余計な文字があれば落ちる）。
// 契約の値（年ごとの行、4つの数、名門度、名鑑）は view を写さず、区間ごとのイベントと中の値から自分で数え直す。
// 悔いの文は、言っているとおりに入れ替えて同じ年を走り直し、秒と順位が本当にそうなるかを見る。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { withSvg } = require('./fake-svg.js');
const { hudText } = require('./hud-text');
const { loadEngineFast, ROOT } = require('../helpers/engine.js');
const { titlesOf } = require('./titles.js');

const UI_FILES = ['dom.js', 'longname.js', 'parts.js', 'parts-people.js', 'face.js', 'parts-play.js', 'parts-choose.js', 'flow.js', 'storage.js', 'samples.js', 'screen-title.js', 'screen-result.js', 'screen-review.js', 'screen-contract.js'];
const SEEDS = 300; // 10年の契約なので、大会の件数（約3000）は、4年で700契約のときと同じくらい

// 企画書3節の型の表の「向く区間」（key は docs/api.md 7節・9.5節）。卒業生と名鑑は、型の代わりに向く区間だけ（T-613 の5）
const SUITS = { sprint: '2・3・6区', distance: '2・7区', marathon: '7区', mountain: '4区', rough: '1・5・8区' };

// 企画書7節から写した値（D-061・D-071）
const ENDINGS = { legend: '名将', retired: '勇退', dismissed: '解任' };
const REPUTATION = { failed: -8, ran: 1, seeded: 4, top3: 7, won: 12 };
const PRIZE_MONEY = { failed: 0, ran: 20, seeded: 40, top3: 60, won: 80 };
const RESULT_WORDS = { ran: 'シード権に届かず', seeded: 'シード権', top3: 'シード権', won: '優勝' };
const SPARE = { reputation: 40, cost: 20 };
const YEARS = 10;
const SEED_RANK = 8;
const resultKey = (rank) => (rank === null ? 'failed' : rank === 1 ? 'won' : rank <= 3 ? 'top3' : rank <= SEED_RANK ? 'seeded' : 'ran');
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const signed = (d) => `${d > 0 ? '+' : d < 0 ? '−' : '±'}${Math.abs(d)}`;
const surname = (name) => name.split(' ')[0];
const SKY = { sunny: '晴れ', cold: '寒い', hot: '暑い', rain: '雨', snow: '雪' };
const titleText = (prizes) => titlesOf(prizes || []).map((t) => t.label);
const LETTERS = [[80, 'S'], [70, 'A'], [60, 'B'], [50, 'C'], [40, 'D'], [30, 'E'], [20, 'F'], [0, 'G']];

function fakeDocument() {
  return {
    activeElement: null,
    createElement(tag) {
      const node = {
        tag,
        attrs: {},
        on: {},
        childNodes: [],
        setAttribute(k, v) { this.attrs[k] = String(v); },
        appendChild(c) { this.childNodes.push(c); return c; },
        addEventListener(type, fn) { this.on[type] = fn; },
      };
      Object.defineProperty(node, 'textContent', {
        set(v) { node.childNodes = [{ text: String(v) }]; },
        get() { return node.childNodes.map((c) => ('text' in c ? c.text : c.textContent)).join(''); },
      });
      return node;
    },
    createTextNode: (s) => ({ text: String(s) }),
  };
}
const textsOfSheet = (sheet) => sheet.body.filter(Boolean).map((n) => n.textContent).join('');

function loadUi() {
  const D = loadEngineFast();
  const box = { Dopa: D, scrollTo() {} };
  for (const name of UI_FILES) {
    const code = fs.readFileSync(path.join(ROOT, 'src', 'ui', name), 'utf8');
    vm.compileFunction(code, ['globalThis', 'document'], { filename: `src/ui/${name}` })(box, withSvg(fakeDocument()));
  }
  D.ui.params = { screen: null, preset: null, seed: null, name: null, selftest: false, guarded: false };
  D.ui.redraw = () => {};
  D.ui.show = (name) => { D.ui.app.screen = name; };
  return { D, ui: D.ui };
}

function find(node, match, out = []) {
  if (!('text' in node)) {
    if (match(node)) out.push(node);
    node.childNodes.forEach((c) => find(c, match, out));
  }
  return out;
}
const primaryOf = (tree) => {
  const p = find(tree, (x) => 'data-primary' in x.attrs);
  assert.equal(p.length, 1);
  return p[0];
};

const span = (sec) => {
  const s = Math.abs(sec);
  const m = Math.floor(s / 60);
  if (!m) return `${s}秒`;
  return s % 60 ? `${m}分${s % 60}秒` : `${m}分`;
};
const clock = (sec) => `${sec >= 3600 ? `${Math.floor(sec / 3600)}時間` : ''}${Math.floor((sec % 3600) / 60)}分${sec % 60}秒`;
const sum = (a) => a.reduce((x, y) => x + y, 0);
const rankOf = (mine, others) => 1 + others.filter((o) => o < mine).length;
const letter = (v) => LETTERS.find(([min]) => v >= min)[1];

// 企画書6節の例の形
function regretSentence(rank, g, avoided) {
  if (!g) return 'これ以上の並びはなかった';
  // 企画書6節：実際の転倒が、入れ替えで起きなかったなら「転倒がなく」と添える
  const head = (g.kind === 'swap' ? `${g.a.section}区と${g.b.section}区が逆なら、` : `${g.a.section}区が${g.b.name}なら、`) + (avoided ? `${avoided}がなく、` : '');
  if (g.rank === rank) return `${head}${span(g.gainSec)}速い（順位は同じ${g.rank}位）`;
  const reach = g.reach === 'win' ? '＝総合優勝' : g.reach === 'seed' ? '＝シード権' : '';
  return `${head}${span(g.gainSec)}速くて${g.rank}位${reach}`;
}

// 同じ年を、悔いの言う1か所だけ入れ替えて、声は区間に付けたまま走り直す
function replay(D, entryState, calls, g) {
  const lineup = D.engine.actions(entryState)[0].lineup.slice();
  lineup.splice(0, 8, ...g.lineup);
  lineup[g.a.section - 1] = g.b.memberId;
  if (g.kind === 'swap') lineup[g.b.section - 1] = g.a.memberId;
  let s = D.engine.apply(entryState, { type: 'enter', lineup }).state;
  assert.equal(s.phase, 'race', '入れ替えた並びを出せない');
  for (const call of calls) s = D.engine.apply(s, { type: 'run', call }).state;
  const view = D.engine.view(D.engine.apply(s, { type: 'next' }).state);
  return { rank: view.result.rank, total: view.result.total, accidents: view.race.runs.map((x) => x.accident) };
}

// 大会の結果の「選んだことの答え」：view.result の menus・calls・rookies・honors の文。走った区間と順位は、数え直したものと合う
function chosenWant(view, lineup, sectionRankOf, where) {
  const r = view.result;
  const menus = r.menus;
  const pick = menus && menus.pick;
  const rows = [];
  if (menus && menus.sec > 0) rows.push(`個人メニュー8人で ${Math.abs(menus.sec)}秒速くなった`);
  if (r.calls && r.calls.sec) rows.push(`声の札${Math.abs(r.calls.sec)}秒${r.calls.sec > 0 ? '速くなった' : 'おそくなった'}`);
  if (r.rookies.length) {
    const hits = r.rookies.filter((m) => m.mood === 'hit');
    rows.push('春に取った' + (hits.length ? hits : r.rookies).map((m) => `${surname(m.name)}${hits.length ? 'は ' : ' '}${m.pace.label}`).join(''));
  }
  if (r.honors.length) rows.push('今年の称号' + r.honors.map((h) => surname(h.name) + h.titles.map((t) => t.label).join('')).join(''));
  if (!pick && !rows.length) return { text: '', pick: null, rows };
  let one = '';
  if (pick) {
    const at = lineup.indexOf(pick.memberId);
    assert.equal(!!pick.ran, at >= 0, `${where}：個人メニューの1人が走ったか`);
    const member = view.members.find((m) => m.id === pick.memberId);
    one = `${pick.isOwn ? 'あなたが' : ''}${pick.section.name}で育てた ${surname(pick.name)}`;
    if (pick.ran) {
      assert.deepEqual([pick.ran.section.no, pick.ran.rank], [at + 1, sectionRankOf(at)], `${where}：走った区間と区間順位`);
      const same = pick.ran.section.no === pick.section.no;
      one += `${same ? '' : `${pick.ran.section.name}を走って `}${same ? pick.ran.section.name : ''}${pick.ran.rank}位${same && pick.ran.sec > 0 ? `ふつうより ${pick.ran.sec}秒速い` : ''}`;
    } else {
      one += pick.out === 'injured' ? '故障で走れなかった' : member.grade < 4 && !r.isLastYear ? '今年は控え。来年に残る' : '今年は控え';
      one += `力は ${pick.from.rank} ${pick.from.value} → ${pick.to.rank} ${pick.to.value}`;
    }
  }
  return { text: `選んだことの答え${one}${rows.join('')}`, pick, rows };
}

test('T-205 の1〜4・7・9（D-061・D-076）：結果・くわしい結果の板・契約更新・監督のまとめの画面の文字は、数え直した値と合い、悔いの文は入れ替えて走り直したとおり', () => {
  const { D, ui } = loadUi();
  const seen = {
    results: 0, 'swap-reach': 0, 'swap-miss': 0, 'bench-reach': 0, 'bench-miss': 0, none: 0, swapSame: 0, benchSame: 0, reachWin: 0, reachSeed: 0,
    won: 0, seeded: 0, missed: 0, newBest: 0, call: 0, lost: 0, record: 0, underHour: 0, legend: 0, retired: 0, dismissed: 0,
    noAlumni: 0, alumni: 0, capped: 0, easy: 0, noRun: 0, honors: 0, noHonors: 0, gain: 0, titled: 0, slip: 0, avoided: 0,
    chosen: 0, chosenRan: 0, chosenOut: 0, review: 0, renewed: 0, spared: 0, reviewDismissed: 0, failedReview: 0, lastSoon: 0, exemptNext: 0, freeNext: 0, spareNext: 0, mustNext: 0, left: 0,
  };
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    const mode = seed % 3 ? 'normal' : 'easy';
    // 10契約に1つは、評判の高い監督に、弱い決め方（でたらめな勧誘と並び、いつも営業）をさせる（続けて落ちて「評判で続投」になる道）
    const weak = seed % 10 === 9;
    const prestige = weak ? 100 : [0, 0, 50, 90, 100, 3, 45][seed % 7];
    // ふつうの分の数（20分。D-052）では、繰り上げはまず起きない。4契約に1つは数を小さくして、「繰り上げ」の字が出る場面を作る
    // （決まりの数え方は sash-line-spec が別に確かめる。ここは画面の字が view の値と合うこと）
    Object.assign(D.config.race.handoff, seed % 4 ? { massStartSec: 600, limitSec: 1200 } : { massStartSec: 60, limitSec: 120 });
    const ai = weak ? { recruit: 'random', place: 'sellAlways', menu: 'random', lineup: 'random', call: 'none' }
      : { recruit: 'total', place: 'random', menu: 'advised', lineup: ['fit', 'auto', 'total', 'random'][seed % 4], call: seed % 2 ? 'advised' : 'rarest' };
    const carry = { ...D.save.carry(D.save.emptyProfile()), prestige };
    ui.app.state = D.engine.create({ seed, mode, school: D.engine.suggestSchool(seed), carry });
    const years = []; // { ran, rank, seeded, won, handoffs }
    const prizesOf = new Map(); // 部員 id → [{ year, section, isRecord }]
    const graduated = []; // 卒業した部員 id
    const typeOf = new Map(); // 卒業した部員の id → 型の key（中の値）
    let prizes = 0;
    let records = 0;
    let entryState = null;
    let lineup = null;
    let failStreak = 0;
    let reputation = prestige; // 評判：毎年の成績で動く
    let ran = null; // この年の結果（契約更新の画面で使う）：{ rank, sections: Map 部員 id → 区間 }
    let dismissed = false;
    for (let guard = 0; D.engine.actions(ui.app.state).length; guard += 1) {
      assert.ok(guard < 1500, '契約が終わらない');
      const state = ui.app.state;
      const view = D.engine.view(state);
      const where = `seed ${seed}・${view.year}年目・${view.phase}`;
      let action = D.sim.choose(state, ai);
      // 5契約に1つは、控えの2・3年の1人を「自分で替えた」ことにする（結果の「選んだことの答え」が、走らなかった人の形になる）
      if (action.type === 'train' && seed % 5 === 0) {
        const bench = view.train.board.members.find((m) => !m.runs && [2, 3].includes(view.members.find((x) => x.id === m.memberId).grade));
        if (bench) action = { ...action, keep: [bench.memberId] };
      }

      if (view.phase === 'entry') { entryState = state; lineup = action.lineup.slice(); }

      if (view.phase === 'result') {
        const day = state.day;
        const times = view.race.runs.map((x) => x.time);
        const total = sum(times);
        const rank = rankOf(total, day.rivals.map((t) => sum(t.times)));
        const legRank = (from) => rankOf(sum(times.slice(from, from + 4)), day.rivals.map((t) => sum(t.times.slice(from, from + 4))));
        const sectionRankOf = (i) => rankOf(times[i], day.rivals.map((t) => t.times[i]));
        const won = rank === 1;
        const seeded = rank <= SEED_RANK;
        const before = [carry.bestRank, ...years.filter((y) => y.ran).map((y) => y.rank)].filter((x) => x !== null);
        const newBest = !before.length || rank < Math.min(...before);
        const g = view.result.regret;
        assert.equal(view.result.isLastYear, view.year === YEARS, where);

        // 悔い：文のとおりに入れ替えて走り直すと、その秒だけ速く、その順位になる
        let avoided = null;
        if (g) {
          assert.ok(g.gainSec >= 1, where);
          assert.equal(g.a.name, state.members.find((m) => m.id === lineup[g.a.section - 1]).name, where);
          assert.equal(g.b.name, state.members.find((m) => m.id === g.b.memberId).name, where);
          assert.equal(g.kind === 'swap', lineup.includes(g.b.memberId), where);
          if (g.kind === 'swap') assert.equal(lineup[g.b.section - 1], g.b.memberId, where);
          const again = replay(D, entryState, day.calls, { ...g, lineup });
          assert.deepEqual({ rank: again.rank, total: again.total }, { rank: g.rank, total: total - g.gainSec }, `${where}：走り直し`);
          // 動いた区間で実際に起きたアクシデントがあり、入れ替えた先ではどちらの区間でも起きないときだけ
          const moved = [g.a.section, ...(g.kind === 'swap' ? [g.b.section] : [])];
          const actual = moved.map((no) => view.race.runs[no - 1].accident).filter(Boolean).sort((x, y) => y.sec - x.sec);
          if (actual.length && moved.every((no) => !again.accidents[no - 1])) { avoided = actual[0].label; seen.avoided += 1; }
          const reach = !won && g.rank === 1 ? 'win' : !seeded && g.rank <= SEED_RANK ? 'seed' : null;
          assert.equal(g.reach, reach, where);
          seen[`${g.kind}-${reach ? 'reach' : 'miss'}`] += 1;
          if (g.rank === rank) seen[`${g.kind}Same`] += 1;
          if (reach) seen[reach === 'win' ? 'reachWin' : 'reachSeed'] += 1;
        } else seen.none += 1;

        // 区間ごとの8行
        const honors = [];
        const rows = view.race.runs.map((x, i) => {
          const id = lineup[i];
          const sectionRank = sectionRankOf(i);
          const prize = sectionRank === 1;
          const record = prize && times[i] < day.records[i];
          if (prize) {
            prizes += 1;
            const had = prizesOf.get(id) || [];
            const beforeTitles = titleText(had);
            const now = had.concat({ year: view.year, section: i + 1, isRecord: record, weather: day.weather[i < 4 ? 'out' : 'back'] });
            prizesOf.set(id, now);
            // T-628 の2：今年の称号の札。本番力 +3 は、初めての区間賞で、来年も残る（4年生でなく、契約の最後の年でない）部員
            const member = state.members.find((m) => m.id === id);
            const gain = !had.length && member.grade < 4 && view.year < YEARS;
            if (gain) seen.gain += 1;
            honors.push(`${i + 1}区 区間賞${member.name}${titleText(now).filter((t) => !beforeTitles.includes(t)).join('')}${gain ? '来年から本番力 +3' : ''}`);
          }
          if (record) { records += 1; seen.record += 1; }
          const call = { push: '行け！', calm: '落ち着け', water: '給水', cheer: '大声援', front: '前に付け', secret: '秘策', zone: 'ゾーン' }[day.calls[i]] || null;
          const lost = view.race.handoffsLost.includes(i + 1);
          if (call) seen.call += 1;
          if (lost) seen.lost += 1;
          if (times[i] < 3600) seen.underHour += 1;
          const name = state.members.find((m) => m.id === id).name;
          // T-626 の6：転倒した区間は「転倒 +3分12秒」（中の値の数から。雪の4区・5区だけ）
          const who = state.members.find((m) => m.id === id);
          const luck = day.slips[id];
          const fell = (i === 3 || i === 4) && day.weather[i < 4 ? 'out' : 'back'] === 'snow' &&
            luck[0] < Math.min(0.6, Math.max(0.02, 0.3 - (who.abilities.rough - 50) * 0.01)) * (day.calls[i] === 'calm' ? 0.5 : 1)
            ? 150 + Math.floor(luck[1] * 211) : null;
          if (fell) seen.slip += 1;
          const slip = fell ? `${fell >= 270 ? '立ち往生' : '転倒'} +${span(fell)}` : '';
          const title = titleText(prizesOf.get(id))[0] || '';
          if (title) seen.titled += 1;
          return `${i + 1}区${name}${title}${clock(times[i])}区間${sectionRank}位${slip}${call ? `声かけ「${call}」` : ''}${lost ? '繰り上げスタート' : ''}` +
            `${prize ? '区間賞' : ''}${record ? '区間新' : ''}${x.tierLabel}`;
        });

        // 卒業する4年生
        const four = state.members.filter((m) => m.grade === 4);
        assert.equal(four.length, 3, where);
        const order = view.result.graduates.map((m) => m.id);
        assert.deepEqual(order.slice().sort(), four.map((m) => m.id).sort(), where);
        const grads = order.map((id) => {
          const m = four.find((x) => x.id === id);
          const value = Math.floor(sum(Object.values(m.abilities)) / 5);
          const n = (prizesOf.get(id) || []).length;
          return `${m.name}総合 ${letter(value)} ${value}${SUITS[m.type]}向き在学中の区間賞 ${n ? `${n}回` : 'なし'}`;
        });

        const leg = (label, from) => `${label}${legRank(from)}位${legRank(from) === 1 ? `${label}優勝` : ''}`;
        const primary = view.year === YEARS ? '監督のまとめへ' : '契約更新へ';
        const chosen = chosenWant(view, lineup, sectionRankOf, where);
        const want = hudText(view, '正月') +
          `${won ? '総合優勝' : seeded ? 'シード権獲得' : 'シード権を逃した'}総合${rank}位${newBest ? '最高順位を更新' : ''}` +
          `${leg('往路', 0)}${leg('復路', 4)}合計${clock(total)}` +
          (g
            ? `悔いの1区間その日の出来のまま、1か所だけ替えると${regretSentence(rank, g, avoided)}` +
              `${g.a.section}区${g.a.name}→${g.b.name}${g.kind === 'swap' ? `${g.b.section}区${g.b.name}→${g.a.name}` : ''}`
            : '悔いの1区間これ以上の並びはなかったどこを1か所替えても、これより速くならない') +
          chosen.text +
          `くわしく見る${primary}`;
        seen[honors.length ? 'honors' : 'noHonors'] += 1;
        const local = {};
        const tree = ui.findScreen('result').render(local);
        assert.equal(tree.textContent, want, where);
        assert.equal(primaryOf(tree).textContent, primary, where);
        assert.doesNotMatch(tree.textContent, /[0-9]+月[0-9]+日|(^|[^0-9])0時間/, where);
        assert.equal(ui.findScreen('result').sheet(local), null, `${where}：板が勝手に開いている`);
        // 「くわしく見る」の板：今年の称号、区間ごとの記録、卒業する4年生
        find(tree, (x) => x.attrs['data-key'] === 'table')[0].on.click();
        assert.equal(local.table, true, where);
        const sheet = ui.findScreen('result').sheet(local);
        assert.equal(sheet.title, '今年の、くわしい結果', where);
        assert.equal(textsOfSheet(sheet),
          (honors.length ? `今年の称号${honors.join('')}` : '') +
          `区間ごとの記録1日目（往路）${SKY[day.weather.out]}${rows.slice(0, 4).join('')}2日目（復路）${SKY[day.weather.back]}${rows.slice(4).join('')}` +
          `卒業する4年生${grads.join('')}`, `${where}：板`);
        sheet.onclose();
        assert.equal(ui.findScreen('result').sheet(local), null, where);
        seen.results += 1;
        if (chosen.pick) { seen.chosen += 1; seen[chosen.pick.ran ? 'chosenRan' : 'chosenOut'] += 1; }
        seen[won ? 'won' : seeded ? 'seeded' : 'missed'] += 1;
        if (newBest) seen.newBest += 1;

        years.push({ ran: true, rank, seeded, won, handoffs: view.race.handoffsLost.length });
        failStreak = 0;
        ran = { rank, sections: new Map(lineup.slice(0, 8).map((id, i) => [id, i + 1])) };
        graduated.push(...four.map((m) => m.id));
        four.forEach((m) => typeOf.set(m.id, m.type));
        primaryOf(tree).on.click(); // 画面の主ボタンで次へ
        assert.equal(ui.app.screen, view.year === YEARS ? 'contract' : 'review', where);
        continue;
      }

      if (view.phase === 'review') {
        // 契約更新：成績・評判・予算・来年を、数え直す
        const result = resultKey(ran ? ran.rank : null);
        const before = reputation;
        const streak = failStreak;
        const verdict = streak >= 2 ? (before >= SPARE.reputation ? 'spared' : 'dismissed') : 'renewed';
        const after = clamp(before + REPUTATION[result], 0, 100) - (verdict === 'spared' ? SPARE.cost : 0);
        const delta = after - before;
        const sponsorsBefore = state.sponsors;
        const sponsorsAfter = clamp(sponsorsBefore + (result === 'failed' ? -1 : (ran.rank <= SEED_RANK ? 1 : 0) + (ran.rank === 1 ? 1 : 0)), 0, 5);
        const amounts = [100, Math.floor(after * 0.5), PRIZE_MONEY[result], 20 * sponsorsAfter];
        const out = verdict === 'dismissed';
        assert.equal(view.review.verdict, verdict, where);
        assert.equal(view.review.result, result, where);
        const tree = ui.findScreen('review').render({});
        const verdictText = out ? `解任${streak}年続けて、予選会で落選${view.year}年間、おつかれさまでした`
          : `続投${result === 'failed' ? '予選会で落選' : `総合${ran.rank}位　${RESULT_WORDS[result]}`}${verdict === 'spared' ? '評判を20使って、首がつながった' : ''}`;
        const repText = `評判${before} → ${after}${signed(delta)}${verdict === 'spared' ? 'うち 続投に−20' : out ? '次の監督へ残る' : ''}`;
        let rest = '';
        if (!out) {
          const b = view.review.budget;
          assert.deepEqual(b.items.map((x) => x.amount), amounts.filter((a, i) => b.items.length === 4 || a), `${where}：予算の内訳`);
          assert.equal(b.income, sum(amounts), `${where}：予算の合計`);
          assert.deepEqual([b.sponsors.before, b.sponsors.after], [sponsorsBefore, sponsorsAfter], `${where}：スポンサー`);
          const money = state.money;
          rest += `来年の予算${b.income}万円${money ? `＋残り ${money}万円` : ''}` +
            b.items.map((x) => `${x.label}${x.amount}${x.key === 'sponsor' ? (sponsorsBefore === sponsorsAfter ? `${sponsorsAfter}社` : `${sponsorsBefore} → ${sponsorsAfter}社`) : ''}`).join('');
          if (money) seen.left += 1;
          const four = state.members.filter((m) => m.grade === 4);
          assert.deepEqual(view.review.next.leaves.map((l) => l.memberId).sort(), four.map((m) => m.id).sort(), `${where}：抜ける4年生`);
          const exempt = !!ran && ran.rank <= SEED_RANK;
          const left = YEARS - view.year;
          const stake = streak >= 1 ? (after >= SPARE.reputation ? 'spare' : 'must') : 'free';
          const ahead = left === 1 ? '来年が、監督の最後の年' : exempt ? '来年はシード権で、予選会なし'
            : { free: '来年、予選会に落ちても続投', spare: '来年落ちたら、評判を20使って続投', must: '来年、予選会に落ちたら解任' }[stake];
          seen[left === 1 ? 'lastSoon' : exempt ? 'exemptNext' : `${stake}Next`] += 1;
          rest += `監督 ${view.year + 1}年目へ最長${YEARS}年来年抜ける4年生` +
            view.review.next.leaves.map((l) => {
              const name = surname(four.find((m) => m.id === l.memberId).name);
              if (result === 'failed') return name;
              const no = ran.sections.get(l.memberId);
              return `${name}${no ? `${no}区` : '控え'}`;
            }).join('') + ahead;
        }
        const primary = out ? '監督のまとめへ' : '来年の春へ';
        assert.equal(tree.textContent, `契約更新${view.year}年目の終わり${verdictText}${repText}${rest}${primary}`, where);
        assert.equal(primaryOf(tree).textContent, primary, where);
        seen.review += 1;
        seen[out ? 'reviewDismissed' : verdict] += 1;
        if (result === 'failed') seen.failedReview += 1;
        reputation = after;
        dismissed = out;
        ran = null;
        primaryOf(tree).on.click();
        assert.equal(ui.app.screen, out ? 'contract' : 'recruit', where);
        continue;
      }

      const next = D.engine.apply(state, action).state;
      if (view.phase === 'qualifier') {
        const q = D.engine.view(next).qualifier;
        if (q && q.done && !q.result.passed) {
          years.push({ ran: false });
          failStreak += 1;
          ran = null;
          graduated.push(...state.members.filter((m) => m.grade === 4).map((m) => m.id));
          state.members.forEach((m) => typeOf.set(m.id, m.type));
        }
      }
      ui.app.state = next;
    }

    // ---- 監督のまとめ ----
    const view = D.engine.view(ui.app.state);
    const where = `seed ${seed}：監督のまとめ`;
    assert.equal(view.phase, 'contract', where);
    const served = years.filter((y) => y.ran);
    const wins = served.filter((y) => y.won).length;
    const seeds = served.filter((y) => y.seeded).length;
    const ending = dismissed ? 'dismissed' : wins ? 'legend' : 'retired';
    if (ending !== 'dismissed') assert.equal(years.length, YEARS, where);
    // 10年目は契約更新を通らないので、ここで評判が動く
    if (!dismissed) reputation = clamp(reputation + REPUTATION[resultKey(years[YEARS - 1].ran ? years[YEARS - 1].rank : null)], 0, 100);
    const delta = reputation - prestige;
    const best = served.length ? Math.min(...served.map((y) => y.rank)) : null;
    const entering = graduated.filter((id) => prizesOf.has(id));
    const alumni = view.contract.alumni;
    assert.deepEqual(alumni.map((a) => a.id).sort(), entering.slice().sort(), `${where}：名鑑に入る部員`);
    const alumniText = alumni.map((a) => {
      assert.deepEqual(a.prizes.map((p) => [p.year, p.section, p.isRecord]), prizesOf.get(a.id).map((p) => [p.year, p.section, p.isRecord]), `${where}：${a.id}`);
      return `${a.name}${SUITS[typeOf.get(a.id)]}向き総合 ${letter(a.total)} ${a.total}${titleText(prizesOf.get(a.id)).join('')}区間賞` +
        prizesOf.get(a.id).map((p) => `${p.year}年目の${p.section}区${p.isRecord ? '区間新' : ''}`).join('');
    }).join('');
    const yearText = years.map((y, i) => `${i + 1}年目${y.ran ? `${y.rank}位` : '予選落ち'}${y.won ? '優勝' : ''}${y.seeded ? 'シード権' : ''}${y.handoffs ? `繰り上げ${y.handoffs}回` : ''}`).join('');
    const want = `監督のまとめ${view.school.name}${ENDINGS[ending]}${ending === 'legend' ? 'クリア' : ''}` +
      `最高順位${best === null ? '—' : `${best}位`}${seeds ? '' : `シード権は${SEED_RANK}位以内`}` +
      `評判${prestige} → ${reputation}${signed(delta)}` +
      `${yearText}優勝${wins}シード権${seeds}区間賞${prizes}区間新${records}ドパ襷 ver ${D.config.version}${mode === 'easy' ? '接待' : '通常'}モード` +
      `名鑑に入る卒業生${alumni.length ? `（${alumni.length}人）${alumniText}` : 'なし区間賞を取った部員が、卒業すると入る'}タイトルへ`;
    const tree = ui.findScreen('contract').render({});
    assert.equal(tree.textContent, want, where);
    seen[ending] += 1;
    seen[alumni.length ? 'alumni' : 'noAlumni'] += 1;
    if (reputation === 0 || reputation === 100) seen.capped += 1;
    if (mode === 'easy') seen.easy += 1;
    if (best === null) seen.noRun += 1;
    primaryOf(tree).on.click();
    assert.deepEqual([ui.app.screen, ui.app.state], ['title', null], where);
  }
  assert.ok(seen.results > 1500, `大会の結果が ${seen.results} 件しかない`);
  for (const [k, v] of Object.entries(seen)) assert.ok(v > 0, `${k} の場面がない ${JSON.stringify(seen)}`);
  console.log(`結果と契約の画面：${JSON.stringify(seen)}`);
});
