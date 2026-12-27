'use strict';
// 練習の画面（T-202、D-058・D-069・D-071・D-076）のうち、ブラウザなしで確かめられる所（持ち主：qa）。
// 正は docs/game-design.md 3〜5節・10節、docs/api.md 11節。勧誘の画面は ui-recruit-spec.test.js。道具は ui-play-kit.js。
// ソースの決まり（直書き・古い別名）も、ここで見る。

const { hudText } = require('./hud-text');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const K = require('./ui-play-kit.js');
const { fit, SECTIONS } = require('./spec-calc.js');

const TRAIN_SEEDS = 420; // 練習の画面の場面を、前と同じくらい（約1万）にする
const EVENT_TAGS = [['injured', '故障'], ['reformed', '改心'], ['awakened', '覚醒'], ['recovered', '回復']];
// 夏の行き先の値段（D-071(5)）
const YEN = { home: '0円', cross: '100万円', altitude: '100万円', abroad: '330万円', sales: '＋80万円' };
const COST = { home: 0, cross: 100, altitude: 100, abroad: 330, sales: 0 };
const SEASONS = { spring: '春', summer: '夏', autumn: '秋' };

const screenOf = (ui, state, local) => {
  ui.app.state = state;
  return ui.findScreen('train').render(local);
};
const sheetOf = (ui, state, local) => {
  ui.app.state = state;
  return ui.findScreen('train').sheet(local);
};

// 素質が開くのは最初の春の練習（企画書3節）。その前の練習の画面も板も、素質を替えて1文字も変わらない
test('T-610 の7：最初の練習の前の練習の画面と板は、新入生の素質を替えても変わらない', () => {
  const { D, ui } = K.loadUi();
  let checked = 0;
  // 10年の契約は春が10回あるので、本数を 120 にする（場面は約1000。4年・300本のときと同じくらい）
  for (let seed = 1; seed <= 120; seed += 1) {
    K.walk(D, seed, seed % 3 ? 'normal' : 'easy', (state) => {
      if (state.phase !== 'train' || state.train.done !== 0) return;
      const rookies = state.members.filter((m) => m.grade === 1);
      assert.equal(rookies.length, 3);
      const id = rookies[checked % 3].id; // 新入生1人の板は、春ごとに順に替える
      const render = (s) => [{}, { open: id }, { table: true }].map((local) => {
        const tree = screenOf(ui, s, Object.assign({}, local));
        return K.dump(tree) + K.dumpSheet(sheetOf(ui, s, Object.assign({}, local)));
      }).join('\n');
      const before = render(state);
      for (const pace of ['genius', 'early', 'normal', 'late', 'lazy']) {
        const other = structuredClone(state);
        other.members.filter((m) => m.grade === 1).forEach((m) => (m.pace = pace));
        assert.equal(render(other), before, `seed ${seed}：素質を ${pace} にすると画面が変わった`);
      }
      // このテストに検出する力があること：新入生の見える値（見立て）を変えれば画面が変わる。型は、練習の画面に出ない
      const visible = structuredClone(state);
      const first = visible.members.find((m) => m.grade === 1);
      first.read = first.read === 'steady' ? 'finished' : 'steady';
      assert.notEqual(render(visible), before);
      checked += 1;
    });
  }
  assert.ok(checked > 800, `最初の練習の前の場面が ${checked} 件しかない`);
});

// 夏の予算の、おすすめの理由の文が、言っていることのとおり
function checkReason(why, t, view, places, where) {
  const weakName = /^補強したい([1-8]区)が速くなる$/.exec(why);
  if (weakName) assert.ok(t.sections.some((x) => x.weak && `${x.no}区` === weakName[1]), `${where}：「${why}」なのに弱点でない`);
  else if (why === '部費が足りない。今年は自校で') assert.ok(places[0].key === 'home' && view.money.amount < COST.cross, `${where}：「${why}」なのに部費 ${view.money.amount}`);
  else if (why === 'いちばん速くなる') assert.ok(places[0].sec >= Math.max(...places.map((p) => p.sec)) * 0.9 - 1, `${where}：「${why}」なのに ${places.map((p) => p.sec)}`);
  else assert.equal(why, '来年の夏、海外に行ける', `${where}：知らない理由の文（api.md 11.6節の save）`);
}

// 緑の帯の右の1行（行き先だけのこと）が、見込みの数と合う
function checkSpecial(note, state, t, board, key, where) {
  const own = board.places.find((p) => p.key === key);
  const home = board.places[0];
  if (key === 'sales') {
    assert.match(note, /^スポンサー(＋[0-9]+社|上限)$/, where);
    const n = /＋([0-9]+)社/.exec(note);
    assert.equal(n ? Number(n[1]) : 0, state.sponsors < 5 ? 1 : 0, `${where}：スポンサー（営業は +1社、5社まで。企画書7節）`);
    return 'sponsor';
  }
  const big = /^大当たり ([0-9]+)%$/.exec(note);
  if (big) {
    const jackpot = t.places.find((p) => p.key === key).jackpot;
    assert.equal(Number(big[1]), jackpot, `${where}：大当たり`);
    assert.ok(jackpot > t.places[0].jackpot, `${where}：自校より高くない`);
    return 'jackpot';
  }
  const hit = /^([1-8](?:・[1-8])*)区に効く$/.exec(note);
  assert.ok(hit, `${where}：知らない字「${note}」`);
  const nos = hit[1].split('・').map(Number);
  assert.ok(nos.length <= 3, where);
  const gain = own.sections.map((sec, i) => sec - home.sections[i]);
  for (const no of nos) assert.ok(gain[no - 1] > 0, `${where}：${no}区は自校より速くならない`);
  assert.ok(nos.some((no) => gain[no - 1] === Math.max(...gain)), `${where}：いちばん効く区間がない`);
  return 'sections';
}

test('D-058・D-069・D-071・D-076（T-639 の10〜14 の引き継ぎ）：練習の画面（予算・個人メニュー・板・全員の表・リール・結果・部員の行）が state と view に合い、帯の秒は実際に回したあとの見込みと同じ', () => {
  const { D, ui, acted } = K.loadUi();
  let guards = 0;
  ui.tapGuard.start = () => { guards += 1; };
  const seen = { states: 0, results: 0, budget: 0, menu: 0, spins: 0, changed: 0, own: 0, reset: 0, slower: 0, exempt: 0, warned: 0, out: 0, opened: 0, reformed: 0, done: 0, faster: 0, awakened: 0, injured: 0, acted: 0, sponsor: 0, jackpot: 0, sections: 0 };
  const advised = () => null;
  for (let seed = 1; seed <= TRAIN_SEEDS; seed += 1) {
    let previous = null; // 直前に描いた練習の画面の state
    K.walk(D, seed, seed % 3 ? 'normal' : 'easy', (state) => {
      const view = D.engine.view(state);
      if (view.phase !== 'train') { previous = null; return; }
      const t = view.train;
      const last = t.last;
      const where = `seed ${seed} ${view.year}年目 ${t.index}回目${t.done ? '（終わり）' : ''}`;
      seen.states += 1;
      const probe = (seed + view.year + t.index) % 4 === 0;
      const byId = (id) => state.members.find((m) => m.id === id);
      const season = SEASONS[view.season];
      const local = {};
      let tree = screenOf(ui, state, local);
      assert.equal(K.byClass(tree, 'hud')[0].textContent, hudText(view, season), where);
      if (view.exempt) seen.exempt += 1;
      else if (view.year !== 10 && view.stake.key !== 'free') seen.warned += 1;

      // 回したあとは、はじめに結果だけ（D-076 の5：選ぶ時と、結果を見る時を分ける）
      const before = last && previous && previous.year === state.year ? previous : null;
      if (last) assert.ok(before, `${where}：回す前の画面がない`);
      const gainOf = (m, key) => (before ? K.floor(m.abilities[key]) - K.floor(before.members.find((x) => x.id === m.id).abilities[key]) : 0);
      if (last) {
        seen.results += 1;
        assert.equal(K.find(tree, (n) => n.tag === 'input').length, 0, `${where}：結果の画面に選ぶものがある`);
        assert.equal(K.byClass(tree, 'change').length, 0, where);
        assert.deepEqual(K.texts(tree, 'reel'), t.reels.map((r, i) => r.label + `${last.reels[i].tierLabel}+${last.reels[i].gain.toFixed(1)}`), where);
        assert.equal(K.texts(tree, 'train-outcome')[0], `見込み ${last.expected}秒→実際 ${last.sec}秒速くなった`, where);
        if (last.sec > last.expected) seen.faster += 1;
        assert.equal(K.texts(tree, 'extra')[0], last.extraSec > 0 ? `うち個人メニューの分 ${last.extraSec}秒` : '全員の、5つの能力', where);

        const lines = K.find(K.listOf(tree, 'growth'), (n) => 'data-person' in n.attrs);
        assert.equal(lines.length, 12, where);
        lines.forEach((line, i) => {
          const m = state.members[i];
          const hit = EVENT_TAGS.find(([k]) => last[k].some((x) => x.memberId === m.id));
          assert.equal(K.fieldText(line, 'name'), K.surname(m.name), where);
          assert.equal(K.fieldText(line, 'tag'), hit ? hit[1] : `${m.grade}年`, `${where} ${m.name}`);
          for (const key of K.ABILITY_KEYS) {
            const gain = view.members[i].abilities.length && gainOf(m, key);
            assert.equal(K.fieldText(line, key), `${K.rankOf(K.floor(m.abilities[key]))}${K.floor(m.abilities[key])}` + (gain ? `+${gain}` : ''), `${where} ${m.name} ${key}`);
          }
          // 育てた区間の前とあと：適性を、前の state と今の state から数える
          const got = last.members.find((x) => x.memberId === m.id).menu;
          if (got) {
            const no = got.section.no;
            const was = K.floor(fit(before.members.find((x) => x.id === m.id).abilities, SECTIONS[no - 1]));
            const is = fit(m.abilities, SECTIONS[no - 1]);
            assert.equal(K.fieldText(line, 'aim'), `${no}区${K.rankOf(K.floor(is))}${K.floor(is)}${K.floor(is) > was ? `+${K.floor(is) - was}` : ''}`, `${where} ${m.name} 育てた区間`);
          } else {
            assert.equal(K.fieldText(line, 'aim'), '—', where);
          }
        });
        seen.spins += 1;
        assert.equal(last.opened.length, last.index === 1 ? 3 : 0, where);
        if (last.opened.length) seen.opened += 1;
        if (last.reformed.length) seen.reformed += 1;
        if (last.awakened.length) seen.awakened += 1;
        if (last.injured.length) seen.injured += 1;

        // 部員の一覧（板）：伸びた数と、走る区間が何秒速くなったか
        const sheet = sheetOf(ui, state, { table: true });
        assert.equal(sheet.title, '部員の一覧', where);
        checkSquad(K.rootOf(sheet), state, view, t, last, where, before && gainOf);
      }

      if (t.done) {
        const lost = view.members.filter((m) => !m.canRun);
        const box = K.byClass(tree, 'finished')[0].textContent;
        assert.ok(box.includes('走れる部員は' + (view.members.length - lost.length) + '人'), where);
        assert.equal(box.includes('今年は走れない'), lost.length > 0, where);
        if (lost.length) assert.ok(box.includes(lost.map((m) => K.surname(m.name)).join('・')), where);
        assert.equal(K.primaryOf(tree).textContent, view.exempt ? '区間エントリーへ' : '予選会へ', where);
        acted.length = 0;
        K.press(K.primaryOf(tree));
        assert.deepEqual(acted, [{ type: 'next' }], where);
        seen.done += 1;
        seen.out += lost.length;
        previous = state;
        return;
      }

      // ---- 選ぶ画面 ----
      const places = t.board.places.filter((p) => p.order).sort((a, b) => a.order - b.order);
      if (last) {
        assert.equal(K.primaryOf(tree).textContent, `次は、${season}の練習`, where);
        const g = guards;
        K.press(K.primaryOf(tree));
        assert.equal(local.step, places.length ? 'budget' : 'menu', where);
        assert.equal(guards, g + 1, `${where}：次の選びへ進んだ直後の連打よけがない`);
        tree = screenOf(ui, state, local);
      }
      assert.equal(K.byClass(tree, 'reel').length, 0, `${where}：選ぶ画面にリールがある`);

      let place = t.board.place;
      if (places.length) {
        // 夏：予算をどう使う？
        seen.budget += 1;
        assert.equal(view.season, 'summer', where);
        assert.ok(places.length >= 2 && places.length <= 3, `${where}：カードが ${places.length} 枚`);
        assert.deepEqual(K.askOf(tree), [{ q: '予算をどう使う？', side: `部費 ${view.money.amount}万円` }], where);
        for (const p of places) assert.ok(COST[p.key] <= view.money.amount, `${where}：部費 ${view.money.amount} で出せない ${p.key}`);
        const group = K.groupOf(tree, 'place');
        const label = (key) => t.places.find((p) => p.key === key).label;
        assert.deepEqual(group.cards.map((c) => [c.key, c.title, c.sub, c.label, c.value, c.figures]), places.map((p) => [p.key, label(p.key), YEN[p.key], '速くなる', `${p.sec}秒`, 1]), where);
        assert.equal(K.checkedOf(tree, 'place').key, places[0].key, `${where}：おすすめが選ばれていない`);
        assert.ok(K.checkedOf(tree, 'place').best, where);
        checkReason(K.texts(tree, 'look')[0].replace(/^おすすめ：/, ''), t, view, places, where);
        assert.match(K.texts(tree, 'look')[0], /^おすすめ：./, where);
        const budgetCheck = (at) => {
          const board = D.engine.trainBoard(state, { menus: Object.fromEntries(t.menus.map((m) => [m.memberId, m.suggested.no])), place });
          const band = K.changeOf(tree, at);
          const p = t.places.find((x) => x.key === place);
          assert.equal(band.lead, `${p.label}${p.key === t.places[0].key ? 'で練習すると' : p.income ? 'に行くと' : 'へ行くと'}、8人が`, at);
          const own = board.places.find((x) => x.key === place);
          assert.deepEqual([band.from, band.to], [null, `約 ${own.sec}秒 速くなる`], at);
          const notes = band.notes.slice();
          if (own.chance !== null) assert.equal(notes.pop(), `予選会の突破 ${own.chance}%`, at);
          if (place !== t.places[0].key) {
            assert.equal(notes.length, 1, `${at}：右の字 ${band.notes}`);
            seen[checkSpecial(notes[0], state, t, board, place, at)] += 1;
          } else assert.deepEqual(notes, [], at);
          assert.equal(K.primaryOf(tree).textContent, `${p.label}に決める`, at);
        };
        budgetCheck(where);
        if (probe || (seed + view.year) % 3 === 0) {
          const other = places[(seed + view.year) % places.length];
          K.press(group.cards.find((c) => c.key === other.key).input);
          place = other.key;
          tree = screenOf(ui, state, local);
          assert.equal(K.checkedOf(tree, 'place').key, place, where);
          budgetCheck(`${where}（${place}）`);
          seen.changed += 1;
        }
        const g = guards;
        K.press(K.primaryOf(tree));
        assert.deepEqual([local.step, local.place], ['menu', place], where);
        assert.equal(guards, g + 1, `${where}：予算を決めた直後の連打よけがない`);
        tree = screenOf(ui, state, local);
      }

      // 個人メニュー：はじめは12人ぶんおすすめが入っている
      seen.menu += 1;
      const tips = Object.fromEntries(t.menus.map((m) => [m.memberId, m.suggested.no]));
      const own = Object.fromEntries(t.menus.filter((m) => m.own !== null).map((m) => [m.memberId, m.own]));
      const boardFor = (mine) => D.engine.trainBoard(state, { menus: Object.assign({}, tips, mine), place });
      const goLabel = () => {
        if (!places.length) return '練習する';
        const p = t.places.find((x) => x.key === place);
        return p.label + (p.key === t.places[0].key ? 'で練習する' : p.income ? 'に行く' : 'へ行く');
      };
      const menuCheck = (screen, mine, at) => {
        const board = boardFor(mine);
        const count = Object.keys(mine).length;
        assert.deepEqual(K.askOf(screen), [{ q: 'だれを、何区で育てる？', side: `${t.index}回目／3回` }], at);
        assert.deepEqual(K.texts(screen, 'look'), [count ? `自分で替えた人が ${count}人。ほかはおすすめのまま` : 'おすすめを入れてある。このままでOK'], at);
        const openers = K.byClass(screen, 'opener');
        assert.deepEqual(openers.map((n) => n.attrs['data-key']), t.grid.map((g) => `member-${g.memberId}`), at);
        openers.forEach((node, i) => {
          const m = byId(t.grid[i].memberId);
          const v = view.members.find((x) => x.id === m.id);
          const no = mine[m.id] || tips[m.id];
          assert.equal(K.one(node, 'opt-title').textContent, K.surname(m.name), at);
          assert.equal(K.one(node, 'opt-sub').textContent, `${m.grade}年${v.injured ? '・故障' : ''}`, at);
          assert.equal(K.one(node, 'opener-value').textContent, `${no}区`, `${at} ${m.name}`);
          assert.equal('data-own' in node.attrs, !!mine[m.id], `${at} ${m.name}`);
          assert.equal(K.byClass(node, 'opener-flag').length, 0, at);
          assert.equal(board.members.find((x) => x.memberId === m.id).section, no, at);
        });
        const band = K.changeOf(screen, at);
        const sec = board.places.find((p) => p.key === board.place).sec;
        assert.deepEqual([band.lead, band.from, band.to], ['この練習で、8人が', null, `約 ${sec}秒 速くなる`], at);
        const diff = count ? board.diffSec : 0;
        const chance = board.places.find((p) => p.key === board.place).chance;
        assert.deepEqual(band.notes, [
          !diff ? null : diff > 0 ? `この正月だけなら ${diff}秒速い` : `おすすめより正月 ${-diff}秒おそい`,
          chance === null || chance === undefined ? null : `予選会の突破 ${chance}%`,
        ].filter(Boolean), at);
        if (count) assert.ok(K.byKey(screen, 'reset'), at);
        assert.equal(K.primaryOf(screen).textContent, goLabel(), at);
        assert.equal(K.byClass(screen, 'strength').length, 0, at);
        assert.doesNotMatch(screen.textContent, /どこを伸ばす|新しく入った|チームの平均|覚醒も故障もなかった|[0-9.]+倍/, at);
        return sec;
      };
      if (!places.length) assert.equal(K.byClass(tree, 'fund').length, 0, where);
      let mine = own;
      let sec = menuCheck(tree, mine, where);

      // 全員の表（板）：人 × 1〜8区と、部員の一覧
      const table = sheetOf(ui, state, Object.assign({}, local, { table: true }));
      assert.equal(table.title, '全員の表', where);
      const root = K.rootOf(table);
      const board0 = boardFor(mine);
      assert.deepEqual(K.bandCells(K.bandOf(root, 'now')).map((x) => x.textContent), SECTIONS.map((x, i) => K.rankValue(fit(byId(t.sections[i].runner.memberId).abilities, x))), where);
      assert.deepEqual(K.bandCells(K.bandOf(root, 'then')).map((x) => x.textContent), board0.team.map((x) => `${x.then.rank} ${x.then.value}`), where);
      const rows = K.rowsOf(root, 'menus');
      assert.deepEqual(rows.map((r) => r.attrs['data-person']).sort(), state.members.map((m) => String(m.id)).sort(), where);
      rows.forEach((row) => {
        const m = byId(row.attrs['data-person']);
        const v = view.members.find((x) => x.id === m.id);
        const menu = t.menus.find((x) => x.memberId === m.id);
        const plan = board0.members.find((x) => x.memberId === m.id);
        const no = mine[m.id] || menu.suggested.no;
        assert.equal(plan.section, no, `${where} ${m.name}：選んでいないのに、おすすめでない`);
        assert.equal(K.fieldText(row, 'name'), K.surname(m.name), where);
        assert.equal(K.fieldText(row, 'grade'), `${m.grade}年`, where);
        assert.equal(K.fieldText(row, 'aim'), `${no}区`, `${where} ${m.name}`);
        assert.equal(K.fieldText(row, 'role'), v.injured ? '故障' : plan.runs ? '' : '控え', `${where} ${m.name}`);
        const cells = K.rowCells(row);
        assert.deepEqual(cells.map((x) => x.childNodes[0].textContent), SECTIONS.map((x) => K.rankValue(fit(m.abilities, x))), `${where} ${m.name}`);
        cells.forEach((cell, i) => {
          const aim = i + 1 === no;
          assert.equal(cell.textContent, `${K.rankValue(fit(m.abilities, SECTIONS[i]))}${aim ? `${plan.then.rank} ${plan.then.value}` : ''}`, `${where} ${m.name} ${i + 1}区`);
          assert.equal(cell.attrs['data-look'], aim ? (mine[m.id] ? 'own' : 'aim') : undefined, where);
          assert.equal('data-frame' in cell.attrs, i + 1 === plan.runs, `${where} ${m.name} ${i + 1}区の枠`);
        });
      });
      checkSquad(root, state, view, t, null, where, null);

      // 1人を押すと、8区間のカード（おすすめの印が1つ）。替えると、すぐカードと帯と見込みが変わる
      if (probe) {
        const target = state.members[(seed + view.year + t.index) % state.members.length];
        const tip = tips[target.id];
        K.press(K.byKey(tree, `member-${target.id}`));
        assert.equal(local.open, target.id, where);
        const personCheck = (no, at) => {
          const sheet = sheetOf(ui, state, local);
          assert.equal(sheet.title, `${K.surname(target.name)}を、何区で育てる？`, at);
          const person = K.rootOf(sheet);
          const board = boardFor(mine);
          const plan = board.members.find((x) => x.memberId === target.id);
          const group = K.groupOf(person, 'aim');
          assert.deepEqual(group.cards.map((c) => [c.title, c.sub, c.best]), plan.options.map((x, i) => [`${i + 1}区`, `${x.then.rank} ${x.then.value}`, x.no === tip]), at);
          assert.equal(K.checkedOf(person, 'aim').key, String(no), at);
          const now = t.grid.find((g) => g.memberId === target.id).now[no - 1];
          const band = K.changeOf(person, at);
          assert.deepEqual([band.lead, band.from, band.to], [`${K.surname(target.name)}を${no}区で育てると、正月の${no}区は`, `${now.rank} ${now.value}`, `${plan.then.rank} ${plan.then.value}`], at);
          const diff = mine[target.id] ? board.diffSec : 0;
          assert.deepEqual(band.notes, [
            plan.runs === plan.section ? null : plan.runs ? `走るのは ${plan.runs}区` : '正月は控え',
            plan.next ? `来年の正月 ${plan.next.rank} ${plan.next.value}` : null,
            !diff ? null : diff > 0 ? `この正月だけなら ${diff}秒速い` : `おすすめより正月 ${-diff}秒おそい`,
          ].filter(Boolean), at);
          return { sheet: person, board };
        };
        const first = personCheck(mine[target.id] || tip, where);
        const to = (tip % 8) + 1;
        K.press(K.groupOf(first.sheet, 'aim').cards.find((c) => c.key === String(to)).input);
        mine = Object.assign({}, mine, { [target.id]: to });
        assert.deepEqual(local.own, mine, where);
        const changed = personCheck(to, `${where}（${to}区に）`);
        sec = menuCheck(screenOf(ui, state, local), mine, `${where}（替えたあと）`);
        seen.own += 1;
        if (changed.board.diffSec < 0) seen.slower += 1;
        if ((seed + t.index) % 2 === 0) {
          K.press(K.byKey(changed.sheet, 'menu-back'));
          delete mine[target.id];
          assert.deepEqual(local.own, mine, `${where}：おすすめに戻す`);
          personCheck(tip, `${where}（戻したあと）`);
          seen.reset += 1;
        }
        K.press(K.byKey(screenOf(ui, state, local), 'table'));
        assert.equal(local.table, true, where);
        sheetOf(ui, state, local).onclose();
        sheetOf(ui, state, local).onclose();
        assert.deepEqual([local.open, local.table], [undefined, false], `${where}：板が閉じない`);
        sec = menuCheck(screenOf(ui, state, local), mine, `${where}（板を閉じたあと）`);
      }

      // 回す：帯の秒が、そのまま回したあとの「見込み」になる
      acted.length = 0;
      K.press(K.primaryOf(screenOf(ui, state, local)));
      const menus = Object.assign({}, tips, mine);
      assert.equal(acted.length, 1, where);
      assert.deepEqual(acted[0], { type: 'train', place, menus, keep: Object.keys(mine) }, where);
      if ((seed + view.year + t.index) % 2 === 0) {
        const done = D.engine.apply(state, acted[0]).state;
        assert.equal(D.engine.view(done).train.last.expected, sec, `${where}：帯の秒と、回したあとの見込み`);
        seen.acted += 1;
      }
      previous = state;
    }, advised);
  }
  for (const key of Object.keys(seen)) assert.ok(seen[key] > 0, `${key} の場面が出ていない`);
  assert.ok(seen.states > 9000, `練習の場面が ${seen.states} 件しかない`);
  console.log(`練習の画面：${JSON.stringify(seen)}`);
});

// 部員12人（共通の行）。last があれば、伸びた数と速くなった秒。回す前は素質が閉じている新入生は見立て
function checkSquad(tree, state, view, t, last, where, gain) {
  const rows = K.rowsOf(tree, 'train');
  K.checkRoster(rows, state.members, view.members, where, { gain });
  rows.forEach((row, i) => {
    const m = state.members[i];
    const v = view.members[i];
    assert.equal(K.fieldText(row, 'talent'), m.isNew || v.pace === null ? K.READS[m.read][0] : K.PACES[m.pace][0], `${where} ${m.name}`);
    const hit = last && EVENT_TAGS.find(([k]) => last[k].some((x) => x.memberId === m.id));
    const from = last ? last.sections : t.sections.map((x) => ({ no: x.no, memberId: x.runner.memberId }));
    const at = from.find((x) => x.memberId === m.id);
    const tag = hit ? hit[1] : !last && v.injured ? '故障' : at ? `${at.no}区` : '控え';
    assert.equal(K.fieldText(row, 'tag'), tag, `${where} ${m.name}`);
    const side = last && !v.canRun ? '今年は走れない'
      : !at ? '—'
        : last ? `${at.before.rank} ${at.before.value} → ${at.rank} ${at.value}${at.sec}秒${at.sec ? '速い' : ''}` : `適性${K.rankValue(fit(m.abilities, SECTIONS[at.no - 1]))}`;
    assert.equal(K.fieldText(row, 'side'), side, `${where} ${m.name}`);
  });
}

// ---- ソースの決まり ----

test('T-606 の1：本番の1枚に、なくした見せ方の字（★・☆・噂・得意）がない', () => {
  const dist = fs.readFileSync(path.join(K.ROOT, 'dist', 'index.html'), 'utf8');
  assert.doesNotMatch(dist, /[★☆]|噂|得意/);
});

const sources = () => {
  const dir = path.join(K.ROOT, 'src', 'ui');
  return fs.readdirSync(dir).filter((f) => f.endsWith('.js') && !f.startsWith('selftest'))
    .map((name) => [name, fs.readFileSync(path.join(dir, name), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/.*$/gm, '$1')]);
};

// T-613 の4・9（画面の決まり）：素質・見立て・型の言葉や％を、画面のファイルが持たない。コメントは数えない
test('T-613 の1・4：src/ui の画面のコードに、素質・見立て・型の名前と％・倍率の直書きがなく、「空く区間」もない', () => {
  const words = [...Object.values(K.PACES).map((p) => p[0]), ...Object.values(K.READS).map((r) => r[0]), ...K.TYPE_LABELS, '空く区間'];
  const files = sources();
  for (const [name, code] of files) {
    assert.doesNotMatch(code, new RegExp(words.join('|')), name);
    assert.doesNotMatch(code, /[0-9]+%['"]|[0-9]+(\.[0-9]+)?倍|growthTimes|member\.tiers/, name);
  }
  assert.ok(files.length > 15, `${files.length} ファイル`);
});

// T-613 の9 → T-621：段1の別名（型・specialty・stars・openings）は view から消えた（view に無いことは spec.test.js）。
// 画面のコードが、消えた項目を読んだままだと undefined が出るので、読んでいないことを見る
test('T-621：src/ui の画面のコードは、段1の別名（specialty・stars・openings・rumor）を読まない', () => {
  const files = sources();
  for (const [name, code] of files) assert.doesNotMatch(code, /\.(specialty|stars|starsMax|starsLabel|openings)\b|rumor/, name);
  assert.ok(files.length > 15, `${files.length} ファイル`);
});
