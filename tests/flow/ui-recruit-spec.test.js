'use strict';
// 勧誘の画面（T-202、D-057・D-076）のうち、ブラウザなしで確かめられる所（持ち主：qa）。
// 正は docs/game-design.md 3〜5節・10節（選びの原則、1つずつ選ぶ）、docs/api.md 7・11節、docs/decisions.md の D-049・D-057・D-076・D-077。
// 練習の画面は ui-train-spec.test.js。道具は ui-play-kit.js。

const { hudText } = require('./hud-text');
const test = require('node:test');
const assert = require('node:assert/strict');
const K = require('./ui-play-kit.js');
const { fit, SECTIONS } = require('./spec-calc.js');

const SEEDS = 300; // はじめの選びは、全部の春を広く見る
// ほかの3本は、10年の契約なので 150契約（春は約1500。4年で300契約の約1200より多い）
const DEEP = 150;
const SEASON = '春';

const show = (ui, state, local) => {
  ui.app.state = state;
  return ui.findScreen('recruit').render(local);
};
const sheetOf = (ui, state, local) => {
  ui.app.state = state;
  return ui.findScreen('recruit').sheet(local);
};
const boardOf = (D, state, picks) => D.engine.recruitBoard(state, picks);
// エンジンのおすすめの区間（区間がなければ「先の楽しみ」）
const bestSection = (now) => (now.suggest.reason.section ? String(now.suggest.reason.section.no) : 'future');
const runsAt = (board, id) => { const hit = board.next.find((n) => n.id === id); return hit ? hit.no : null; };

// ---- 漏れ ----

test('T-202 の2・api 7節：候補の隠し値（能力・素質）を変えても、勧誘の画面も表の板も、文字も属性も1つも変わらない', () => {
  const { D, ui } = K.loadUi();
  let checked = 0;
  for (let seed = 1; seed <= DEEP; seed += 1) {
    K.walk(D, seed, seed % 3 ? 'normal' : 'easy', (state) => {
      if (state.phase !== 'recruit') return;
      const view = D.engine.view(state);
      // 画面の開き方（4通り）は、春ごとに順に替える。どれも、画面と表の板の両方を見る
      const locals = [{}, { picks: [0, 3] }, { wide: true, more: true }, { picks: [2], section: 'future', more: true }];
      const l = Object.assign({ table: true }, locals[(seed + view.year) % locals.length]);
      const render = (s) => K.dump(show(ui, s, Object.assign({}, l))) + K.dumpSheet(sheetOf(ui, s, Object.assign({}, l)));
      const before = render(state);
      // 総合は見せてよい（docs/api.md 7節）。総合を変えずに、5つの能力の中身だけを替える：平らにする／大きくばらす
      const shapes = {
        平ら: (mean) => [mean, mean, mean, mean, mean],
        ばらばら: (mean) => { const d = Math.min(mean - 1, 100 - mean); return [mean + d, mean - d, mean + d, mean - d, mean]; },
      };
      for (const [label, shape] of Object.entries(shapes)) {
        const other = structuredClone(state);
        other.candidates.forEach((c) => {
          const mean = D.member.total(c);
          shape(mean).forEach((v, i) => { c.abilities[Object.keys(c.abilities)[i]] = v; });
          assert.equal(Math.floor(D.member.total(c)), Math.floor(mean), '総合が変わっていない');
        });
        assert.equal(render(other), before, `seed ${seed}：能力を${label}にすると画面が変わった`);
      }
      // このテストに検出する力があること：見える値を変えれば画面が変わる
      const visible = structuredClone(state);
      const types = D.config.member.types.map((t) => t.key);
      visible.candidates[2].type = types[(types.indexOf(visible.candidates[2].type) + 1) % types.length];
      assert.notEqual(render(visible), before);
      // 素質は隠した値（企画書3節）：どの候補の素質を、どれに替えても、画面は1文字も変わらない
      for (const pace of ['genius', 'early', 'normal', 'late', 'lazy']) {
        const hidden = structuredClone(state);
        hidden.candidates.forEach((c) => (c.pace = pace));
        assert.equal(render(hidden), before, `seed ${seed}：素質を ${pace} にすると画面が変わった`);
      }
      // 見立ては見える値：変えれば画面が変わる
      const read = structuredClone(state);
      read.candidates[4].read = read.candidates[4].read === 'steady' ? 'finished' : 'steady';
      assert.notEqual(render(read), before);
      checked += 1;
    });
  }
  assert.ok(checked > 500, `勧誘の場面が ${checked} 件しかない`);
});

// ---- はじめの選び（D-049 の2・D-057 の5） ----

test('D-049・D-057：勧誘の画面で、はじめから選ばれている区間と子が、いつもエンジンのおすすめ（全部の春の、何人目でも。区間のカードを押し直しても）', () => {
  const { D, ui } = K.loadUi();
  const wrong = [];
  const seen = { turns: 0, springs: 0, afterOther: 0, again: 0, future: 0 };
  for (let seed = 1; seed <= SEEDS; seed += 1) {
    K.walk(D, seed, seed % 3 ? 'normal' : 'easy', (state) => {
      if (state.phase !== 'recruit') return;
      const view = D.engine.view(state);
      seen.springs += 1;
      const tip0 = boardOf(D, state, []).suggest.index;
      const tip1 = boardOf(D, state, [tip0]).suggest.index;
      const other = [0, 1, 2, 3, 4, 5].find((i) => i !== tip0 && i !== (seed + view.year) % 6);
      for (const [picks, label] of [[[], '1人目'], [[tip0], '2人目'], [[tip0, tip1], '3人目'], [[other], '1人目でおすすめでない子を取ったあと']]) {
        const where = `seed ${seed} ${view.year}年目 ${label}`;
        const now = boardOf(D, state, picks);
        const tip = String(now.suggest.index);
        const at = bestSection(now);
        const tree = show(ui, state, { picks: picks.slice() });
        seen.turns += 1;
        if (picks[0] === other) seen.afterOther += 1;
        if (at === 'future') seen.future += 1;
        const section = K.checkedOf(tree, 'section');
        const person = K.checkedOf(tree, 'candidate');
        assert.equal(section.key, at, `${where}：はじめの区間`);
        assert.ok(section.best, `${where}：区間のおすすめの印`);
        // D-077 の(1)：おすすめの理由は、緑の帯がそのまま言う（理由の区間の「前 → 後」。区間のない理由は、見込みの正月の力）
        const lead = K.changeOf(tree, where).lead;
        assert.ok(lead.endsWith(at === 'future' ? 'の力は' : `の${at}区は`), `${where}：はじめの帯「${lead}」に、おすすめの理由の区間 ${at} が出ていない`);
        const tipCard = K.groupOf(tree, 'candidate').cards.find((c) => c.key === tip);
        if (person.key !== tip) wrong.push(`${where}：おすすめ ${view.recruit.candidates[Number(tip)].name}（${tipCard ? tipCard.value : '画面にない'}）でなく ${person.title}（${person.value}）`);
        else assert.ok(person.best, `${where}：おすすめの印`);
        assert.ok(tipCard, `${where}：おすすめの子のカードが画面にない`);
        // おすすめの区間のカードを押し直す
        const local = { picks: picks.slice() };
        const first = show(ui, state, local);
        K.press(K.checkedOf(first, 'section').input);
        const again = K.checkedOf(show(ui, state, local), 'candidate').key;
        seen.again += 1;
        if (again !== tip && person.key === tip) wrong.push(`${where}：区間を押し直すと ${again}（おすすめ ${tip}）`);
      }
    });
  }
  assert.ok(seen.springs > 2000 && seen.future > 20, JSON.stringify(seen));
  console.log(`はじめの選び：${JSON.stringify(seen)}・ちがった所 ${wrong.length}`);
  assert.deepEqual(wrong.slice(0, 5), [], `はじめの選びがおすすめでない所が ${wrong.length} 件`);
});

// ---- 問い・カード・緑の帯・主ボタン（D-076） ----

// 緑の帯が、エンジンの並びのとおりか。→ { no: 帯が言っている区間（'future' は先の楽しみ）, to: 「後」の字 }
function checkChange(D, view, state, tree, o, where, seen) {
  const { picks, section, chosen } = o;
  const c = view.recruit.candidates[chosen];
  const name = K.surname(c.name);
  const last = view.recruit.grid.isLastYear;
  const season = last ? 'この正月' : '来年';
  const before = boardOf(D, state, picks);
  const then = boardOf(D, state, [...picks, chosen]);
  const band = K.changeOf(tree, where);
  const sectionName = (no) => view.recruit.sections[no - 1].name;
  const text = (cell) => (cell.value === null || cell.id === null ? 'いない' : `${cell.rank} ${cell.value}`);
  const up = then.next.filter((cell, i) => cell.value !== before.next[i].value && (before.next[i].id === null || cell.value > before.next[i].value)).map((cell) => cell.no);
  const runs = runsAt(then, c.id);
  const gaps = then.next.filter((n) => n.id === null).map((n) => n.no);
  const had = before.next.some((n) => n.id === null);

  let no;
  if (band.lead.startsWith(`${name}を取ると、`) && /の力は$/.test(band.lead)) {
    // 先の楽しみ：見込みの正月の力
    assert.equal(section, 'future', `${where}：「${band.lead}」`);
    no = 'future';
    const g = view.recruit.grid.candidates[chosen].grown;
    assert.equal(band.to, `約 ${g.rank} ${g.value}`, `${where}：帯の数`);
    assert.equal(band.from, null, where);
    seen.future += 1;
  } else {
    const hit = new RegExp(`^(.+)${season}の([1-8])区は$`).exec(band.lead);
    assert.ok(hit, `${where}：緑の帯の問い「${band.lead}」`);
    no = Number(hit[2]);
    assert.equal(sectionName(no), `${no}区`, where);
    // 問いの区間がよくなるなら、それを言う。よくならず、ほかがよくなるなら、よくなる区間を言う。どこもなら、問いの区間のまま
    if (section !== 'future' && up.includes(Number(section))) assert.equal(no, Number(section), `${where}：問いは ${section}区なのに帯は ${no}区`);
    else if (up.length) assert.ok(up.includes(no), `${where}：よくなるのは ${up}区なのに、帯は ${no}区`);
    else assert.equal(String(no), section, `${where}：どこもよくならないのに、問いと違う区間`);
    const b = before.next[no - 1];
    const a = then.next[no - 1];
    // D-077 の(3)：問いとほかの区間を見せるときは、上の行で、その子の走る区間から言う
    let head;
    if (String(no) === section) head = `${name}を取ると、`;
    else if (runs === no) {
      head = `${name}は、${no}区を走る見込み。`; // 本人がその区間を走る
      assert.equal(a.id, c.id, `${where}：走ると言う区間の走者が本人でない`);
      seen.self = (seen.self || 0) + 1;
      if (last) seen.lastSelf = (seen.lastSelf || 0) + 1;
    } else {
      // 本人はほかの区間を走り、前からいる人がその区間へ動く
      assert.ok(runs !== null, `${where}：走らない子を取って、${no}区が変わった`);
      head = `${name}が${runs}区を走ると、`;
      assert.equal(then.next[runs - 1].id, c.id, where);
      // 前からいる人：部員か、先に取った子
      const already = state.members.some((m) => m.id === a.id) || picks.some((i) => view.recruit.candidates[i].id === a.id);
      assert.ok(a.id !== null && a.id !== c.id && a.id !== b.id && already, `${where}：${no}区へ動く走者がいない`);
      if (picks.some((i) => view.recruit.candidates[i].id === a.id)) seen.movesTaken = (seen.movesTaken || 0) + 1;
      seen.moves = (seen.moves || 0) + 1;
      if (last) seen.lastMoves = (seen.lastMoves || 0) + 1;
    }
    assert.equal(hit[1], head, `${where}：緑の帯の上の行「${band.lead}」`);
    if (b.value === a.value) {
      assert.deepEqual([band.from, band.to], [null, `${text(a)} のまま`], `${where}：変わらない`);
      seen.same += 1;
    } else {
      assert.deepEqual([band.from, band.to], [text(b), text(a)], `${where}：前 → 後`);
      if (b.id === null) seen.filled += 1;
    }
  }
  // 上の行で走る区間を言うとき（問いとほかの区間）は、右の「○○は 6区」を出さない
  const elsewhere = no !== 'future' && String(no) !== section;
  const want = [
    elsewhere ? null : runs === null ? `${season}は控え` : runs === no ? null : `${name}は ${runs}区`,
    gaps.length ? `残る穴は ${gaps.join('・')}区` : had ? '穴は、全部埋まる' : null,
  ].filter(Boolean);
  assert.deepEqual(band.notes, want, `${where}：帯の右の字`);
  return { no, to: band.to };
}

// 問い・区間のカード・人のカード・主ボタンが、エンジンの並びのとおりか → { section, chosen }
function checkCards(D, view, state, tree, picks, where, seen, initial) {
  const { grid, sections, candidates } = view.recruit;
  const last = grid.isLastYear;
  const endGrade = Math.min(4, 10 - view.year + 1);
  const now = boardOf(D, state, picks);
  const tip = now.suggest.index;
  const best = bestSection(now);
  assert.equal(K.byClass(tree, 'hud')[0].textContent, hudText(view, SEASON), where);

  const sectionGroup = K.groupOf(tree, 'section');
  const checkedSection = K.checkedOf(tree, 'section').key;
  const name = (key) => (key !== 'future' ? sections[Number(key) - 1].name : last ? '総合の力' : '先の楽しみ');
  const asks = K.askOf(tree);
  assert.deepEqual(asks[0], { q: 'どの区間を補強する？', side: `${picks.length + 1}人目／3人` }, where);
  assert.equal(asks[1].q, checkedSection === 'future' ? (last ? 'だれを取る？' : '先の楽しみに、だれを取る？') : `${name(checkedSection)}に、だれを取る？`, where);
  assert.equal(asks.length, 2, where);
  for (const card of sectionGroup.cards) {
    assert.equal(card.figures, 0, where);
    if (card.key === 'other') { assert.deepEqual([card.title, card.sub], ['ほか', '全部の区間'], where); continue; }
    assert.equal(card.title, name(card.key), where);
    // D-077 の(1)：おすすめの区間のカードには、ほかを選んでいても「おすすめ」の印。戻れる
    assert.equal(card.best, card.key === best, `${where}：区間 ${card.key} のおすすめの印（おすすめは ${best}）`);
    const cell = card.key === 'future' ? null : now.next[Number(card.key) - 1];
    const sub = !cell ? (last ? 'この正月' : `${endGrade}年で強い`) : cell.id === null ? '来年いない' : `${last ? '正月' : '来年'} ${cell.rank} ${cell.value}`;
    assert.equal(card.sub, sub, `${where}：区間 ${card.key}`);
    assert.equal(card.bad, !!cell && cell.id === null, `${where}：区間 ${card.key} の赤`);
    if (cell && cell.id === null) seen.gap += 1;
  }
  if (initial) {
    // D-049 の1：はじめに出る選択肢は3つまで（区間2つ＋ほか、人3人）
    assert.ok(sectionGroup.cards.length <= 3, `${where}：区間のカードが ${sectionGroup.cards.length} 枚`);
    assert.ok(sectionGroup.cards.some((c) => c.key === best), where);
  }

  assert.equal(sectionGroup.cards.filter((card) => card.best).length, 1, `${where}：区間の「おすすめ」は1つ`);

  const group = K.groupOf(tree, 'candidate');
  const chosen = Number(K.checkedOf(tree, 'candidate').key);
  assert.ok(!picks.includes(chosen), where);
  const open = [0, 1, 2, 3, 4, 5].filter((i) => !picks.includes(i));
  const moves = !!now.suggest.reason.section && runsAt(boardOf(D, state, [...picks, tip]), candidates[tip].id) !== now.suggest.reason.section.no;
  const team = checkedSection === best && moves;
  const label = checkedSection === 'future' ? (endGrade > 1 ? `${endGrade}年の力` : '正月の力') : team ? `取ると${name(checkedSection)}は` : `${name(checkedSection)}の力`;
  const valueOf = (i) => (checkedSection === 'future' ? grid.candidates[i].grown : team ? boardOf(D, state, [...picks, i]).next[Number(checkedSection) - 1] : grid.candidates[i].next[Number(checkedSection) - 1]);
  const textOf = (cell) => (cell.value === null ? 'いない' : `${cell.rank} ${cell.value}`);
  for (const card of group.cards) {
    const i = Number(card.key);
    const c = candidates[i];
    assert.ok(open.includes(i), `${where}：取った子がカードにある`);
    assert.equal(card.title, K.surname(c.name), where);
    assert.equal(card.sub, K.READS[state.candidates[i].read][0] + (c.like ? `・${c.like.label}` : ''), where);
    // D-076 の(4)：1人に数は1つ。いまの問いに効く数
    assert.equal(card.figures, 1, where);
    assert.deepEqual([card.label, card.value], [label, textOf(valueOf(i))], `${where} ${c.name}`);
    assert.equal(card.best, i === tip, `${where} ${c.name} のおすすめの印`);
  }
  if (team) seen.team += 1;
  // 出ていない子に、出ている子より高い子がいない
  const shown = group.cards.map((c) => Number(c.key));
  const top = Math.max(...shown.map((i) => valueOf(i).value || 0));
  for (const i of open) if (!shown.includes(i)) assert.ok((valueOf(i).value || 0) <= top, `${where}：${candidates[i].name} のほうが高いのに出ていない`);
  const more = K.byClass(tree, 'link').filter((n) => n.attrs['data-key'] === 'more');
  if (initial) {
    assert.ok(shown.length <= 3, `${where}：人のカードが ${shown.length} 枚`);
    assert.equal(shown.length, Math.min(3, open.length), where);
    assert.deepEqual(more.map((n) => n.textContent), open.length > 3 ? [`ほかの${open.length - 3}人`] : [], where);
  }
  assert.equal(K.byKey(tree, 'table').textContent, '全員の表で見る', where);
  const go = K.primaryOf(tree);
  assert.equal(go.textContent, `${K.surname(candidates[chosen].name)}を取る`, where);
  assert.equal(go.attrs['data-key'], 'go', where);
  // 能力・素質・型・順位づけの言葉は出ない
  assert.doesNotMatch(tree.textContent, /★|☆|噂|最善|ベスト|有利|不利|お得|狙い目/, where);
  assert.doesNotMatch(K.dump(tree), new RegExp(K.TYPE_LABELS.join('|')), where);
  return { section: checkedSection, chosen };
}

test('D-076：問い・区間のカード・人のカード・緑の帯・主ボタンがエンジンの数のとおりで、帯の「前 → 後」は、取ったあとの画面と表の数と同じ', () => {
  const { D, ui, acted } = K.loadUi();
  const seen = { turns: 0, other: 0, wide: 0, more: 0, gap: 0, filled: 0, same: 0, future: 0, team: 0, after: 0, shownAfter: 0, acted: 0 };
  for (let seed = 1; seed <= DEEP; seed += 1) {
    K.walk(D, seed, seed % 3 ? 'normal' : 'easy', (state) => {
      if (state.phase !== 'recruit') return;
      const view = D.engine.view(state);
      const local = {};
      acted.length = 0;
      for (let turn = 0; turn < 3; turn += 1) {
        const picks = (local.picks || []).slice();
        assert.equal(picks.length, turn);
        const where = `seed ${seed} ${view.year}年目 ${turn + 1}人目`;
        let tree = show(ui, state, local);
        let o = checkCards(D, view, state, tree, picks, where, seen, true);
        checkChange(D, view, state, tree, { picks, ...o }, where, seen);
        seen.turns += 1;

        // ほかの区間のカード・ほかの人のカードを押すと、選びと帯が変わる
        const kind = (seed + view.year + turn) % 4;
        if (kind === 1) {
          K.press(K.groupOf(tree, 'section').cards.find((c) => c.key === 'other').input);
          tree = show(ui, state, local);
          const cards = K.groupOf(tree, 'section').cards;
          assert.equal(cards.length, 9, `${where}：「ほか」で全部の区間`);
          K.press(cards[(seed + turn) % 9].input);
          tree = show(ui, state, local);
          o = checkCards(D, view, state, tree, picks, `${where}（区間を替えた）`, seen, false);
          checkChange(D, view, state, tree, { picks, ...o }, `${where}（区間を替えた）`, seen);
          assert.equal(o.section, cards[(seed + turn) % 9].key, where);
          seen.wide += 1;
        } else if (kind >= 2) {
          const more = K.byClass(tree, 'link').filter((n) => n.attrs['data-key'] === 'more');
          if (more.length) {
            K.press(more[0]);
            tree = show(ui, state, local);
            assert.equal(K.groupOf(tree, 'candidate').cards.length, 6 - turn, `${where}：ほかの人を出すと全員`);
            seen.more += 1;
          }
          const cards = K.groupOf(tree, 'candidate').cards;
          const pick = cards[(seed + view.year) % cards.length];
          K.press(pick.input);
          tree = show(ui, state, local);
          o = checkCards(D, view, state, tree, picks, `${where}（人を替えた）`, seen, false);
          assert.equal(String(o.chosen), pick.key, where);
          checkChange(D, view, state, tree, { picks, ...o }, `${where}（人を替えた）`, seen);
        }
        if (o.chosen !== boardOf(D, state, picks).suggest.index) seen.other += 1;

        const { no, to } = checkChange(D, view, state, tree, { picks, ...o }, where, seen);
        K.press(K.primaryOf(tree));
        const nextPicks = [...picks, o.chosen];
        const board = boardOf(D, state, nextPicks);
        if (turn < 2) {
          assert.deepEqual(local.picks, nextPicks, `${where}：取った子が入っていない`);
          assert.equal(acted.length, 0, `${where}：3人そろう前に進んだ`);
          // 帯の「後」は、取ったあとの画面と表に出る数と同じ
          if (no !== 'future') {
            const cell = board.next[no - 1];
            const want = cell.id === null ? 'いない' : `${cell.rank} ${cell.value}`;
            assert.equal(to.replace(' のまま', ''), want, `${where}：帯の後と、取ったあとの ${no}区`);
            const sheet = sheetOf(ui, state, Object.assign({}, local, { table: true }));
            const tableCell = K.bandCells(K.bandOf(K.rootOf(sheet), 'next'))[no - 1];
            assert.equal(tableCell.textContent, cell.id === null ? '抜け' : want, `${where}：取ったあとの表の ${no}区`);
            const after = show(ui, state, Object.assign({}, local));
            const card = K.groupOf(after, 'section').cards.find((c) => c.key === String(no));
            if (card) {
              assert.equal(card.sub, cell.id === null ? '来年いない' : `${view.recruit.grid.isLastYear ? '正月' : '来年'} ${want}`, `${where}：取ったあとの区間のカード`);
              seen.shownAfter += 1;
            }
            seen.after += 1;
          }
        } else {
          assert.deepEqual(acted, [{ type: 'recruit', picks: nextPicks }], where);
          if (no !== 'future') {
            const cell = board.next[no - 1];
            assert.equal(to.replace(' のまま', ''), cell.id === null ? 'いない' : `${cell.rank} ${cell.value}`, where);
          }
          seen.acted += 1;
        }
      }
    });
  }
  for (const [k, n] of Object.entries(seen)) assert.ok(n > 0, `${k} の場面がない`);
  console.log(`勧誘の選び：${JSON.stringify(seen)}`);
});

// 緑の帯の言い方が、エンジンの並び（recruitBoard）と食い違わないこと。取り方はでたらめ（おすすめでない子も）。
// 春ごと・何人目ごとに、8つの区間と「先の楽しみ」の問い × 残りの候補の全部
test('D-077 の(3)：どの区間を問いにして、どの子を選んでも、帯の上の行・前 → 後・右の字が recruitBoard のとおり（でたらめな取り方で）', () => {
  const { D, ui } = K.loadUi();
  const seen = { bands: 0, self: 0, moves: 0, lastSelf: 0, lastMoves: 0, same: 0, filled: 0, future: 0, bench: 0, notTip: 0 };
  for (let seed = 1; seed <= 70; seed += 1) {
    K.walk(D, seed, seed % 3 ? 'normal' : 'easy', (state) => {
      if (state.phase !== 'recruit') return;
      const view = D.engine.view(state);
      const picks = [];
      for (let turn = 0; turn < 3; turn += 1) {
        const open = [0, 1, 2, 3, 4, 5].filter((i) => !picks.includes(i));
        for (const no of [1, 2, 3, 4, 5, 6, 7, 8, 'future']) {
          for (const i of open) {
            const where = `seed ${seed} ${view.year}年目 取った子 [${picks}] 問い ${no} 候補${i}`;
            const tree = show(ui, state, { picks: picks.slice(), section: no, chosen: i });
            checkChange(D, view, state, tree, { picks, section: String(no), chosen: i }, where, seen);
            seen.bands += 1;
            if (!boardOf(D, state, [...picks, i]).next.some((n) => n.id === view.recruit.candidates[i].id)) seen.bench += 1;
          }
        }
        const tip = boardOf(D, state, picks).suggest.index;
        const next = open[(seed * 7 + view.year * 3 + turn * 5) % open.length];
        if (next !== tip) seen.notTip += 1;
        picks.push(next);
      }
    });
  }
  for (const [k, n] of Object.entries(seen)) assert.ok(n > 0, `${k} の場面がない`);
  console.log(`帯の言い方：${JSON.stringify(seen)}`);
});

// ---- 全員の表の板（D-057 の表は、板の中に残る。D-076 の(5)） ----

test('D-057・D-076（T-639 の2・6・7 の引き継ぎ）：「全員の表で見る」の板の段・候補・部員の行と下の1行が、state と企画書の表のとおりで、能力と素質は候補に出ない。行を押すと選べる・取り消せる', () => {
  const { D, ui } = K.loadUi();
  const seen = { springs: 0, gap: 0, down: 0, leave: 0, last: 0, taken: 0, other: 0, half: 0, rate: 0, grownOnly: 0, four: 0, three: 0, idle: 0, same: 0, titled: 0, pressed: 0, cancelled: 0 };
  for (let seed = 1; seed <= DEEP; seed += 1) {
    K.walk(D, seed, seed % 3 ? 'normal' : 'easy', (state) => {
      if (state.phase !== 'recruit') return;
      const view = D.engine.view(state);
      const { sections, candidates, grid } = view.recruit;
      const where = `seed ${seed} ${view.year}年目`;
      const isLast = view.year === 10;
      const byId = (id) => state.members.find((m) => m.id === id);
      assert.equal(view.members.length, 9);
      if (isLast) seen.last += 1;

      // 1人ずつ3回（0人、1人、2人取ったところ）。おすすめでない子を選んだ所も見る
      const picks = [];
      for (let turn = 0; turn < 3; turn += 1) {
        const now = D.engine.recruitBoard(state, picks);
        const tip = now.suggest.index;
        const open = [0, 1, 2, 3, 4, 5].filter((i) => !picks.includes(i));
        const chosen = (seed + turn) % 2 === 0 ? tip : open[(seed + view.year + turn) % open.length];
        const then = D.engine.recruitBoard(state, [...picks, chosen]);
        const at = `${where} ${turn + 1}人目`;
        const sheet = sheetOf(ui, state, { picks: picks.slice(), chosen, table: true });
        assert.equal(sheet.title, '全員の表', at);
        const tree = K.rootOf(sheet);
        assert.deepEqual(K.find(tree, (n) => K.hasClass(n, 'matrix-no')).map((n) => n.textContent), SECTIONS.map((x) => `${x.no}区`), at);

        // いまの段：今年走る人の適性（state の能力から数え直す）。4年の所は色（最後の年は付けない）
        const nowValue = {};
        const nowBand = K.bandOf(tree, 'now');
        assert.equal(nowBand.childNodes[0].textContent, 'いま', at);
        K.bandCells(nowBand).forEach((cell, i) => {
          const runner = byId(sections[i].runner.memberId);
          const value = fit(runner.abilities, SECTIONS[i]);
          nowValue[i + 1] = K.floor(value);
          assert.equal(cell.textContent, K.rankValue(value), `${at} いま ${i + 1}区`);
          assert.equal(cell.attrs['data-look'], runner.grade === 4 && !isLast ? 'leave' : undefined, `${at} いま ${i + 1}区 の色`);
          if (cell.attrs['data-look'] === 'leave') seen.leave += 1;
        });

        // 来年の段：走る人がいない区間は「抜け」。列の見出しも色。いまより低い所に色
        const nextBand = K.bandOf(tree, 'next');
        assert.equal(nextBand.childNodes[0].textContent, `${isLast ? '正月' : '来年'} 約`, at);
        K.bandCells(nextBand).forEach((cell, i) => {
          const n = now.next[i];
          assert.equal(cell.textContent, n.id === null ? '抜け' : `${n.rank} ${n.value}`, `${at} 来年 ${i + 1}区`);
          const look = n.id === null ? 'gap' : !isLast && n.value < nowValue[i + 1] ? 'down' : undefined;
          assert.equal(cell.attrs['data-look'], look, `${at} 来年 ${i + 1}区 の色`);
          if (look) seen[look] += 1;
        });
        assert.deepEqual(K.find(tree, (n) => K.hasClass(n, 'matrix-no') && 'data-gap' in n.attrs).map((n) => n.textContent),
          now.next.filter((n) => n.id === null).map((n) => `${n.no}区`), at);

        // ＋選んでいる子の段：表の数が変わる区間だけ
        const c = candidates[chosen];
        const changed = then.next.filter((cell, i) => cell.value !== now.next[i].value);
        const plus = K.bandOf(tree, 'plus');
        assert.equal(plus.childNodes[0].textContent, `＋${K.surname(c.name)}`, at);
        if (changed.length) {
          assert.deepEqual(K.bandCells(plus).map((x) => x.textContent),
            then.next.map((cell, i) => (cell.value !== now.next[i].value ? `${cell.rank} ${cell.value}` : '')), at);
        } else {
          const runs = then.next.some((n) => n.id === candidates[chosen].id);
          assert.equal(K.byClass(plus, 'matrix-whole')[0].textContent, runs ? '数は変わらない' : `${isLast ? 'この正月' : '来年'}は控えの見込み`, at);
          if (runs) seen.same += 1; else seen.idle += 1;
        }

        // 候補6人：顔・姓・見立て。8区間の数は来年の見込み。取った子と、おすすめの札
        const people = K.rowsOf(tree, 'candidates');
        assert.equal(people.length, 6, at);
        people.forEach((row, i) => {
          const cand = state.candidates[i];
          const turnOf = picks.indexOf(i);
          assert.equal(K.fieldText(row, 'name'), K.surname(cand.name), at);
          assert.equal(K.fieldText(row, 'read'), K.READS[cand.read][0], at);
          assert.equal(K.fieldText(row, 'like'), candidates[i].like ? candidates[i].like.mark : '', at);
          assert.equal(row.attrs['aria-pressed'], String(i === chosen), at);
          const flag = K.byClass(row, 'matrix-flag').map((n) => n.textContent);
          assert.deepEqual(flag, turnOf >= 0 ? [`${turnOf + 1}人目（押すと取り消し）`] : i === tip ? ['おすすめ'] : [], `${at} ${cand.name} の札`);
          const cells = K.rowCells(row);
          assert.deepEqual(cells.map((x) => x.textContent), grid.candidates[i].next.map((x) => `${x.rank} ${x.value}`), at);
          const runs = (turnOf >= 0 ? now.next : i === chosen ? then.next : []).filter((x) => x.id === candidates[i].id).map((x) => x.no)[0];
          assert.deepEqual(cells.map((x) => x.attrs['data-look']), SECTIONS.map((x) => (x.no === runs ? 'run' : K.SUITS[cand.type].includes(x.no) ? 'suit' : undefined)), `${at} ${cand.name} の色`);
          assert.equal(K.byClass(row, 'matrix-head')[0].textContent, `${K.surname(cand.name)}${candidates[i].like ? candidates[i].like.mark : ''}${K.READS[cand.read][0]}`, `${at}：行の左にほかの字（能力・素質）がある`);
        });
        if (turn) seen.taken += 1;
        if (chosen !== tip) seen.other += 1;

        // いまの部員9人：4年→2年。8区間の適性は state の能力から。走る区間と、4年の色
        const mates = K.rowsOf(tree, 'mates');
        const order = state.members.slice().sort((a, b) => b.grade - a.grade);
        assert.deepEqual(mates.map((r) => r.attrs['data-person']), order.map((m) => String(m.id)), at);
        mates.forEach((row, i) => {
          const m = order[i];
          const run = sections.find((x) => x.runner.memberId === m.id);
          const leaves = m.grade === 4 && !isLast;
          assert.equal(K.fieldText(row, 'name'), K.surname(m.name), at);
          assert.equal(K.fieldText(row, 'grade'), `${m.grade}年`, at);
          assert.equal(row.attrs['data-tone'], leaves ? 'leave' : undefined, `${at} ${m.name}`);
          const cells = K.rowCells(row);
          assert.deepEqual(cells.map((x) => x.textContent), SECTIONS.map((x) => K.rankValue(fit(m.abilities, x))), `${at} ${m.name}`);
          assert.deepEqual(cells.map((x) => x.attrs['data-look']), SECTIONS.map((x) => (run && x.no === run.no ? (leaves ? 'leave' : 'run') : undefined)), `${at} ${m.name} の色`);
          if (m.grade === 4) seen.four += 1; else seen.three += 1;
        });

        // 下の1行：見込みの数は4年の正月（契約の終わりが先なら、最後の正月。api.md 11.7節）
        const grade = Math.min(4, 10 - view.year + 1);
        const g = grid.candidates[chosen];
        const sp = g.spread;
        const want = `${grade > 1 ? `${grade}年生で ` : '総合 '}${sp ? `${sp.hit.rank} ${sp.hit.value} か ${sp.miss.rank} ${sp.miss.value}${sp.percent === 50 ? '（半々）' : `（当たり${sp.percent}%）`}` : `約${g.grown.rank} ${g.grown.value}`}`;
        const say = K.byClass(tree, 'say')[0];
        assert.equal(say.textContent, `${K.surname(c.name)}${want}`, at);
        if (sp) seen[sp.percent === 50 ? 'half' : 'rate'] += 1;
        else seen.grownOnly += 1;
        assert.equal(K.find(tree, (n) => n.attrs.type === 'radio').length, 0, at);
        const words = tree.childNodes.map((n) => n.textContent).join('');
        assert.doesNotMatch(words, /★|☆|噂|最善|ベスト|有利|不利|お得|狙い目/, at);
        assert.doesNotMatch(K.dump(tree), new RegExp(K.TYPE_LABELS.join('|')), at);

        // 表の下の、いまの部員の一覧（共通の行）
        if (turn === 0) {
          const rows = K.rowsOf(tree, 'members');
          K.checkRoster(rows, state.members, view.members, at);
          rows.forEach((row, i) => {
            const m = state.members[i];
            const run = sections.find((x) => x.runner.memberId === m.id);
            assert.equal(K.fieldText(row, 'tag'), run ? `${run.no}区` : '控え', at);
            assert.equal(K.fieldText(row, 'side'), run ? `適性${K.rankValue(fit(m.abilities, SECTIONS[run.no - 1]))}` : '—', at);
            assert.equal(K.fieldText(row, 'talent'), K.PACES[m.pace][0], at);
          });
          if (state.members.some((m) => m.prizes.length)) seen.titled += 1;
        }

        // 表の行を押すと選べる（画面の選びと帯もその子になる）。取った子を押すと、取り消して、その子が選ばれる
        if ((seed + view.year + turn) % 5 === 0) {
          const pickRow = open[(seed + turn) % open.length];
          const local = { picks: picks.slice(), table: true };
          K.press(K.byKey(K.rootOf(sheetOf(ui, state, local)), `row-${pickRow}`));
          const screen = show(ui, state, local);
          assert.equal(K.checkedOf(screen, 'candidate').key, String(pickRow), `${at}：表で選んだ子`);
          assert.equal(K.primaryOf(screen).textContent, `${K.surname(candidates[pickRow].name)}を取る`, at);
          seen.pressed += 1;
          if (picks.length) {
            const taken = picks[0];
            const back = { picks: picks.slice(), table: true };
            K.press(K.byKey(K.rootOf(sheetOf(ui, state, back)), `row-${taken}`));
            assert.deepEqual(back.picks, picks.slice(1), `${at}：取り消し`);
            assert.equal(K.checkedOf(show(ui, state, back), 'candidate').key, String(taken), `${at}：取り消した子が選ばれる`);
            seen.cancelled += 1;
          }
        }
        picks.push(chosen);
      }
      seen.springs += 1;
    });
  }
  for (const [k, n] of Object.entries(seen)) assert.ok(n > 0, `${k} の場面がない`);
  console.log(`勧誘の表：${JSON.stringify(seen)}`);
});
