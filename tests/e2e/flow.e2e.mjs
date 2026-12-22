// 【動き】の完了条件のテスト：タイトルから主ボタンを押し続けると、1契約が最後まで進んでタイトルに戻る（M2 の「全タスクに共通」の2・7。持ち主：e2e）
// 画面が増えても（T-202〜T-205）書き直さずに使う形にしてある：
// - 押すのは、いつも「いまの画面の主ボタン」（data-primary）。勧誘の画面でだけ、先に候補を3人押す
// - 局面の画面が登録されていれば、その画面が出るはず。なければ仮の play が出るはず（docs/backlog.md「仮の play からの乗り換え方」）
// - 通った並びは、エンジンの局面（docs/api.md 4節）で確かめる。1契約が何年で終わるか、予選会に受かるかは前提にしない
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { PAGE, guard, readRoads, useSeed, waitReady, watchStorage } from './support.mjs';

const MAX_PRESSES = 400; // この回数までに終わる約束（docs/backlog.md の T-006 の5）
const FIXED_RANDOM = 0.5; // 画面が決める1回ごとのシードを毎回同じにする（落ちたときに同じ道をたどれるように）

const MODES = [
  { name: 'flow normal', key: 'normal', start: '通常ではじめる' },
  { name: 'flow easy', key: 'easy', start: '接待ではじめる' },
  // 予選会に落ちて翌年へ続く道と、受かってエントリーへ進む道を、1つの契約で両方通る（T-203）
  { name: 'flow failed year', key: 'normal', start: '通常ではじめる', through: [['qualifier', 'recruit'], ['qualifier', 'entry']] },
];
const pairs = (list) => list.slice(1).map((to, i) => [list[i], to]);
const passes = (list, [from, to]) => pairs(list).some(([a, b]) => a === from && b === to);

// 次に来てよいもの（docs/api.md 4節の図）。title と school はエンジンの外の画面
const NEXT = {
  title: ['school'],
  school: ['recruit'],
  recruit: ['train'],
  train: ['qualifier', 'entry'], // 免除の年は予選会を飛ばす
  qualifier: ['entry', 'recruit', 'contract'],
  entry: ['race'],
  race: ['result'],
  result: ['recruit', 'contract'],
  contract: ['title'],
};

// いまの画面と局面。at：局面の名前（契約がないときは画面の名前）。want：出ているはずの画面
const readNow = (browser) => browser.evaluate(() => {
  const { ui, engine } = globalThis.Dopa;
  const screen = document.getElementById('app').getAttribute('data-screen');
  const view = ui.app.state ? engine.view(ui.app.state) : null;
  const at = view ? view.phase : screen;
  return {
    screen,
    at,
    want: ui.listScreens().includes(at) ? at : 'play',
    hasContract: ui.listScreens().includes('contract'),
    school: view && view.school,
    mode: view && view.mode.key,
  };
});

// 勧誘の画面で、候補を上から、選ぶ人数だけ押す（名前の入った、最初の押せるもの）
async function pickCandidates(browser) {
  const names = await browser.evaluate(() => {
    const { ui, config } = globalThis.Dopa;
    return ui.view().recruit.candidates.slice(0, config.recruit.pick).map((c) => c.name);
  });
  for (const name of names) await browser.locator('#app button, #app label').filter({ hasText: name }).first().tap();
}

for (const m of MODES) {
  test(m.name, async ({ app, screen, browser }) => {
    const net = await guard(browser);
    await watchStorage(browser);
    await browser.addInitScript((v) => {
      Math.random = () => v;
    }, FIXED_RANDOM);
    // 引数なしで開く。?seed などを付けると画面が保存を止めるので、「何も書かれない」を確かめたことにならない
    await app.open(PAGE);
    await waitReady(browser);

    const path = ['title']; // 通った局面（同じものが続くあいだは1つ）
    const screens = ['title']; // 出た画面（同じ）
    const wrong = []; // 局面と違う画面が出たところ
    let presses = 0;
    const arrive = async () => {
      const now = await readNow(browser);
      // 契約の終わりの画面ができるまで（T-205）は、契約の終わりから止まらずにタイトルへ戻る
      if (now.at === 'title' && !now.hasContract && path.at(-1) !== 'contract') path.push('contract');
      if (path.at(-1) !== now.at) path.push(now.at);
      if (screens.at(-1) !== now.screen) screens.push(now.screen);
      if (now.screen !== now.want) wrong.push(`${presses}回目のあと：局面 ${now.at} で画面 ${now.screen}（${now.want} のはず）`);
      return now;
    };

    if (m.through) {
      const road = (await readRoads(browser, { mode: m.key })).find((r) => m.through.every((p) => passes(r.phases, p)));
      expect(road).toBeDefined(); // 見たい道を通るシードがある
      await useSeed(browser, road.seed);
    }
    expect((await readNow(browser)).screen).toBe('title');
    await screen.getByRole('button', m.start).tap();
    let now = await arrive();
    expect(now.screen).toBe('school');
    const chosen = {
      name: await screen.getByLabel('大学名').inputValue(),
      color: await browser.evaluate(() => document.querySelector('#app input[type="radio"]:checked').value),
    };
    expect(chosen.name).not.toBe(''); // 開いたときから入っている（1タップで進める）

    while (now.at !== 'title' && presses < MAX_PRESSES) {
      if (now.screen === 'recruit') await pickCandidates(browser);
      await browser.locator('#app [data-primary]').tap(); // 主ボタンが2つあれば、ここで落ちる
      presses += 1;
      now = await arrive();
      if (presses === 1) {
        expect.soft(now.school).toEqual(chosen); // 見えていた名前と色で始まる
        expect.soft(now.mode).toBe(m.key);
      }
    }
    console.log(`${m.name}: 主ボタン${presses}回。局面 ${path.join(' → ')} ／ 画面 ${screens.join(' → ')}`);
    expect.soft(now.at).toBe('title'); // 400回以内にタイトルへ戻る
    expect.soft(wrong).toEqual([]);
    expect.soft(pairs(path).filter(([from, to]) => !(NEXT[from] || []).includes(to))).toEqual([]); // 並びが図のとおり
    for (const p of m.through || []) expect.soft(passes(path, p) ? p : path).toEqual(p); // 見たい道を通った
    expect.soft(path.slice(0, 4)).toEqual(['title', 'school', 'recruit', 'train']);
    expect.soft(passes(screens, ['entry', 'race']) ? 'race' : screens).toBe('race'); // どの道も、本物の本番の画面を通る（T-204）

    const r = await browser.evaluate(() => ({ problems: window.__dopaProblems, writes: window.__dopaStorage, stored: localStorage.length }));
    expect.soft([...r.problems, ...net]).toEqual([]); // 例外・console.error・外部への通信
    expect.soft(r.writes).toEqual([]); // 書く・消す操作
    expect.soft(r.stored).toBe(0); // 残っているもの
  });
}
