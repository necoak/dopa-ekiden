// 【動き】の完了条件のテスト：称号（docs/backlog.md の T-628 の1・2・3・7。持ち主：e2e）
// タイトルから契約の判定まで本物の操作（tap）で進め、区間賞のある大会ごとに、結果の「今年の称号」と、翌年の一覧の称号・本番力を見る。
// 出るはずの称号は、企画書7節の表から組み立てる（tests/flow/titles.js。qa が書いたもの。画面とエンジンの称号の作り方は使わない）
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { titlesOf } from '../flow/titles.js';
import { PAGE, guard, noTapGuard, useSeed, waitReady } from './support.mjs';

const PRIMARY = '#app [data-primary]';
const GAIN = 3; // 初めての区間賞で、来年から増える本番力（企画書7節）
const GRADES = 4;
const YEARS = 4;

// 今年の区間賞（区間の順）と、大会のあとの部員
const readRace = (browser) => browser.evaluate(() => {
  const v = globalThis.Dopa.ui.view();
  return {
    year: v.year,
    prizes: v.race.runs.filter((r) => r.isPrize).map((r) => ({ memberId: r.memberId, year: v.year, section: r.section, isRecord: r.isRecord, weather: r.weather })),
    members: v.members.map((m) => ({ id: m.id, name: m.name, grade: m.grade, nerve: m.abilities.find((a) => a.key === 'nerve').value })),
  };
});
// 結果の札「今年の称号」：[区間賞の区間, 名前, 称号, 本番力の一言]。札がなければ null
const readHonors = (browser) => browser.evaluate(() => {
  const card = document.querySelector('#app .honors-card');
  if (!card) return null;
  return [...card.querySelectorAll('li')].map((li) => [
    li.querySelector('.medal').textContent, li.querySelector('.honors-name').textContent, [...li.querySelectorAll('.honor')].map((n) => n.textContent), li.querySelector('.honors-gain')?.textContent ?? null,
  ]);
});
// 春の一覧の1行：閉じているときの称号と、開いたときの全部、本番力
async function readMember(browser, id) {
  const row = () => browser.evaluate((k) => {
    const box = document.querySelector(`#app [data-key="member-${k}"]`).closest('.member');
    const nerve = [...box.querySelectorAll('.ability')].find((n) => n.textContent.startsWith('本番力'));
    return { titles: [...box.querySelectorAll('.honor')].map((n) => n.textContent), nerve: nerve ? Number(/\d+$/.exec(nerve.textContent)[0]) : null };
  }, id);
  const closed = await row();
  await browser.locator(`#app [data-key="member-${id}"]`).tap();
  const open = await row();
  return { closed: closed.titles, open: open.titles, nerve: open.nerve };
}

// 見る契約。3年目までの結果に出る区間賞の種類（'初めて'＝来年も残って本番力が増える、'2度目'＝来年も残るが増えない、'4年生'、'天候'＝来年も残る部員の、雪か雨の日の区間賞、'区間新'＝同じく区間新）がそろう道
const CONTRACTS = [
  { name: 'gain', needs: ['初めて', '2度目', '4年生'] },
  { name: 'weather', needs: ['天候', '区間新'] },
];
for (const { name, needs } of CONTRACTS) test(`titles contract ${name}`, async ({ app, screen, browser }) => {
  const net = await guard(browser);
  await app.open(PAGE);
  await waitReady(browser);
  await noTapGuard(browser);
  const seed = await browser.evaluate((kinds) => {
    const { engine } = globalThis.Dopa;
    for (let s = 1; s <= 3000; s++) {
      let state = engine.create({ seed: s, mode: 'normal', school: engine.suggestSchool(s) });
      const before = new Set();
      const seen = new Set();
      for (let a; (a = engine.actions(state)[0]);) {
        const v = engine.view(state);
        if (v.phase === 'result' && !v.result.isLastYear) {
          for (const run of v.race.runs.filter((r) => r.isPrize)) {
            const stays = v.members.find((m) => m.id === run.memberId).grade < 4;
            seen.add(!stays ? '4年生' : before.has(run.memberId) ? '2度目' : '初めて');
            if (stays && ['snow', 'rain'].includes(run.weather)) seen.add('天候');
            if (stays && run.isRecord) seen.add('区間新');
            before.add(run.memberId);
          }
        }
        state = engine.apply(state, a).state;
      }
      if (kinds.every((k) => seen.has(k))) return s;
    }
    throw new Error('見たい契約が見つからない');
  }, needs);
  await useSeed(browser, seed);
  await screen.getByRole('button', '通常ではじめる').tap();
  await browser.locator(PRIMARY).tap();

  const won = {}; // 部員の id → 区間賞の全部
  let last = null; // 前の年の大会のあと
  const count = { honors: 0, gains: 0, again: 0, checked: 0 };
  for (let i = 0; i < 120; i++) {
    const at = await browser.evaluate(() => [document.getElementById('app').getAttribute('data-screen'), globalThis.Dopa.ui.view().race?.done ?? false]);
    if (at[0] === 'contract') break;
    if (at[0] === 'recruit') {
      if (last) {
        for (const m of last.members.filter((x) => x.grade < GRADES)) {
          const want = titlesOf(won[m.id] ?? []).map((t) => t.label);
          const now = await readMember(browser, m.id);
          expect.soft([m.name, now]).toEqual([m.name, { closed: want.slice(0, 1), open: want, nerve: Math.min(100, m.nerve + (last.gains.includes(m.id) ? GAIN : 0)) }]);
          count.checked += want.length > 0;
        }
      }
      last = null;
      for (const n of [0, 1, 2]) await browser.locator('#app button[aria-pressed]').nth(n).tap();
    }
    await browser.locator(PRIMARY).tap();
    if (at[0] !== 'race' || !at[1]) continue;
    // 結果に着いた
    const race = await readRace(browser);
    const names = Object.fromEntries(race.members.map((m) => [m.id, m.name]));
    const gains = [];
    const want = race.prizes.map(({ memberId, ...prize }) => {
      const old = won[memberId] ?? [];
      const had = titlesOf(old).map((t) => t.key);
      won[memberId] = [...old, prize];
      const gain = old.length === 0 && race.members.find((m) => m.id === memberId).grade < GRADES && race.year < YEARS;
      if (gain) gains.push(memberId);
      count.again += old.length > 0;
      return [`${prize.section}区 区間賞`, names[memberId], titlesOf(won[memberId]).filter((t) => !had.includes(t.key)).map((t) => t.label), gain ? `来年から本番力 +${GAIN}` : null];
    });
    expect.soft([race.year, await readHonors(browser)]).toEqual([race.year, want.length ? want : null]);
    count.honors += want.length;
    count.gains += gains.length;
    last = { ...race, gains };
  }
  expect(await browser.evaluate(() => globalThis.Dopa.ui.view().phase)).toBe('contract');
  console.log(`titles contract ${name}: シード${seed}、区間賞 ${count.honors}（2度目から ${count.again}、本番力の増える部員 ${count.gains}）、翌年に見た称号のある部員 ${count.checked}`);
  expect([count.gains > 0, count.checked > 0]).toEqual([true, true]);
  if (needs.includes('2度目')) expect(count.again).toBeGreaterThan(0);
  expect.soft([...(await browser.evaluate(() => window.__dopaProblems)), ...net]).toEqual([]);
});
