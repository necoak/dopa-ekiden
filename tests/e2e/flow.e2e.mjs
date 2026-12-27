// 【動き】の完了条件のテスト：タイトルから主ボタンを押し続けると、1契約が最後まで進んでタイトルに戻る
// （M2 の「全タスクに共通」の2・7、T-205 の7・9、T-301 の2・3。持ち主：e2e）
// - 押すのは、いつも「いまの画面の主ボタン」（data-primary）だけ。勧誘も練習も、おすすめがはじめから選ばれている（T-639 の9・16）
// - 局面と同じ名前の画面が出るはず（docs/api.md 4節）。通った並びは、エンジンの局面で確かめる
// - 保存は、押すたびに書いた回数を数える。書いてよいのは、勧誘（契約の始まりと翌年の春）と契約の判定に着いたときの1回だけ。閉じて開き直す道は save.e2e.mjs が見る
// - 見たい道（通る局面と終わり方）は、シードを直書きせず、エンジンで調べて選ぶ（support.mjs の findRoad）
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { PAGE, guard, noTapGuard, findRoad, useSeed, waitReady, watchStorage } from './support.mjs';

const KEY = 'dopaekiden.v1'; // 使ってよい保存のキー。config の値が変わったら、ここで気づけるように書いておく
const MAX_PRESSES = 400; // この回数までに終わる約束（docs/backlog.md の T-006 の5）
const PHASES = ['recruit', 'train', 'qualifier', 'entry', 'race', 'result', 'review', 'contract']; // 8つの局面（契約更新は D-061）
const GOAL = 25; // おすすめのまま進めたときの、1年のタップの目標（22。「1つずつ選ぶ」で、3回まで増えてよい。D-076）
// 1つの局面で、主ボタンを押す数（勧誘は1人ずつ3回。D-057。練習は、春と秋が「回す・次へ」、夏は「予算・回す・次へ」。D-076）。本番は、朝の2択が出た朝だけ1回増える（D-062）
const TAPS = { recruit: 3, train: 7, qualifier: 2, entry: 1, race: 9, result: 1, review: 1, contract: 1 };
const START = { normal: '通常ではじめる', easy: '接待ではじめる' };

const pairs = (list) => list.slice(1).map((to, i) => [list[i], to]);
const passes = (list, [from, to]) => pairs(list).some(([a, b]) => a === from && b === to);
const all = (list) => PHASES.every((p) => list.includes(p));
const failsOnce = (list) => passes(list, ['qualifier', 'review']) && passes(list, ['qualifier', 'entry']);

// want：この道で見たいこと。選んだシードと、画面で実際に通った道の、両方に使う
const MODES = [
  { name: 'flow normal', key: 'normal', want: (r) => all(r.phases) && r.ending !== 'dismissed' },
  { name: 'flow easy', key: 'easy', want: (r) => all(r.phases) && r.ending !== 'dismissed' },
  // 予選会に落ちて翌年へ続く道と、受かってエントリーへ進む道を、1つの契約で両方通る（T-203）
  { name: 'flow failed year', key: 'normal', want: (r) => failsOnce(r.phases) },
  // 正月を走ったあと、2年続けて予選会に落ちて解任される。8つの局面の画面も全部通る（T-205 の9）
  { name: 'flow dismissed', key: 'normal', want: (r) => all(r.phases) && r.ending === 'dismissed' },
  // 正月を一度も走らずに、2年目で解任される。いちばん短い契約
  { name: 'flow dismissed early', key: 'normal', want: (r) => !r.phases.includes('race') && r.ending === 'dismissed' },
];

// 次に来てよいもの（docs/api.md 4節の図）。title と school はエンジンの外の画面
const NEXT = {
  title: ['school'],
  school: ['recruit'],
  recruit: ['train'],
  train: ['qualifier', 'entry'], // 免除の年は予選会を飛ばす
  qualifier: ['entry', 'review', 'contract'], // 落ちても、契約更新を通る。契約の最後の年だけは、そのまま監督のまとめ
  entry: ['race'],
  race: ['result'],
  result: ['review', 'contract'],
  review: ['recruit', 'contract'],
  contract: ['title'],
};

// いまの画面と局面。at：局面の名前（契約がないときは画面の名前）
const readNow = (browser) => browser.evaluate((key) => {
  const { ui, engine, save } = globalThis.Dopa;
  const app = document.getElementById('app');
  const view = ui.app.state ? engine.view(ui.app.state) : null;
  const screen = app.getAttribute('data-screen');
  const kept = save.unpack(localStorage.getItem(key));
  return {
    screen,
    at: view ? view.phase : screen,
    primary: [...app.querySelectorAll('[data-primary]')].map((n) => n.textContent).join('｜'),
    school: view && view.school,
    mode: view && view.mode.key,
    year: view && view.year,
    members: view && view.members.map((m) => m.name).join(),
    lastYear: Boolean(view && view.result && view.result.isLastYear),
    dismissed: Boolean(view && view.review && view.review.verdict === 'dismissed'),
    ending: view && view.contract && view.contract.ending,
    // 契約の終わりの画面に、終わり方の言葉が出ているか
    endingShown: Boolean(view && view.contract && app.textContent.includes(view.contract.endingLabel)),
    // 保存：ここまでに書いた回数、残っている続きはいまの局面そのものか、足し終わった契約の数
    writes: window.__dopaStorage.length,
    run: kept.run && (JSON.stringify(kept.run) === JSON.stringify(ui.app.state) ? 'いまの春' : 'ほかの state'),
    contracts: save.profileView(kept.profile).contracts,
  };
}, KEY);

// 引数なしで開く。?seed などを付けると画面が保存を止めるので、書く時を確かめたことにならない
async function openTitle({ app, browser }) {
  const net = await guard(browser);
  await watchStorage(browser);
  await app.open(PAGE);
  await waitReady(browser);
  await noTapGuard(browser);
  expect((await readNow(browser)).screen).toBe('title');
  return net;
}

// 見たい道を通るシードを、画面が次に決めるシードにする
async function takeRoad(browser, { key, want }) {
  const road = await findRoad(browser, want, { mode: key });
  await useSeed(browser, road.seed);
  return road;
}

// タイトルから始めて、1契約を終わらせてタイトルに戻る。返すもの：契約の最初の画面（1年目の勧誘）の様子と、シード
async function playContract({ screen, browser }, m) {
  const road = await takeRoad(browser, m);
  const path = ['title']; // 通った局面（同じものが続くあいだは1つ）
  const screens = ['title']; // 出た画面（同じ）
  const wrong = []; // 局面と違う画面が出たところ、主ボタンの文言が違うところ、書いてはいけない所で書いたか、書く所で書かなかったところ
  let before = await readNow(browser);
  const { contracts } = before; // この契約の前に終えた数
  let presses = 0;
  let ending = null;
  const years = []; // 年ごとの、局面ごとの押した数
  const arrive = async () => {
    const now = await readNow(browser);
    if (path.at(-1) !== now.at) path.push(now.at);
    if (screens.at(-1) !== now.screen) screens.push(now.screen);
    if (now.screen !== now.at) wrong.push(`${presses}回目のあと：局面 ${now.at} で画面 ${now.screen}`);
    const label = { result: now.lastYear ? '監督のまとめへ' : '契約更新へ', review: now.dismissed ? '監督のまとめへ' : '来年の春へ', contract: 'タイトルへ' }[now.at];
    if (label && now.primary !== label) wrong.push(`${presses}回目のあと：${now.at} の主ボタンが「${now.primary}」（「${label}」のはず）`);
    const arrived = now.at !== before.at;
    const saves = arrived && (now.at === 'recruit' || now.at === 'contract');
    if (now.writes - before.writes !== (saves ? 1 : 0)) wrong.push(`${presses}回目のあと：${before.at} → ${now.at} で ${now.writes - before.writes}回書いた`);
    if (saves) {
      const want = now.at === 'recruit' ? ['いまの春', contracts] : [null, contracts + 1];
      if (now.run !== want[0] || now.contracts !== want[1]) wrong.push(`${presses}回目のあと：${now.at} の保存が、続き ${now.run}・契約 ${now.contracts}回`);
    }
    before = now;
    if (now.at === 'contract') {
      ending = now.ending;
      if (!now.endingShown) wrong.push(`契約の終わりの画面に、終わり方（${ending}）が出ていない`);
    }
    return now;
  };

  await screen.getByRole('button', START[m.key]).tap();
  let now = await arrive();
  expect(now.screen).toBe('school');
  const chosen = {
    name: await screen.getByLabel('大学名').inputValue(),
    color: await browser.evaluate(() => document.querySelector('#app input[type="radio"]:checked').value),
  };
  expect(chosen.name).not.toBe(''); // 開いたときから入っている（1タップで進める）

  let first = null;
  while (now.at !== 'title' && presses < MAX_PRESSES) {
    if (now.year) {
      const count = (years[now.year - 1] ??= {});
      count[now.at] = (count[now.at] ?? 0) + 1;
    }
    await browser.locator('#app [data-primary]').tap(); // 主ボタンが2つあれば、ここで落ちる
    presses += 1;
    now = await arrive();
    first ??= now;
  }
  console.log(`${m.name}: シード${road.seed}、主ボタン${presses}回、終わり方 ${ending}。局面 ${path.join(' → ')}`);
  const upTo = (count, list) => list.reduce((n, at) => n + (count[at] ?? 0), 0);
  console.log(`${m.name}: ${years.map((c, i) => `${i + 1}年目 春〜12月 ${upTo(c, ['recruit', 'train', 'qualifier', 'entry'])}タップ${c.qualifier ? '' : '（予選会なし）'}・正月〜契約更新 ${upTo(c, ['race', 'result', 'review'])}タップ`).join('、')}`);
  const total = years.map((c) => upTo(c, PHASES.filter((at) => at !== 'contract')));
  console.log(`${m.name}: 1年のタップの合計 ${total.join('・')}（いちばん多い年 ${Math.max(...total)}、目標 ${GOAL} を超えた年 ${total.filter((n) => n > GOAL).length}）`);
  const mornings = (year) => road.entries.find((e) => e.year === year)?.advice.length ?? 0;
  for (const [i, count] of years.entries()) expect.soft([i + 1, count]).toEqual([i + 1, Object.fromEntries(Object.keys(count).map((at) => [at, TAPS[at] + (at === 'race' ? mornings(i + 1) : 0)]))]);
  expect.soft([first.at, first.year, first.mode, first.school]).toEqual(['recruit', 1, m.key, chosen]); // 見えていた名前と色で、1年目から始まる
  expect.soft(now.at).toBe('title'); // 400回以内にタイトルへ戻る
  expect.soft(wrong).toEqual([]);
  expect.soft(screens).toEqual(path); // 本物の画面だけで通った
  expect.soft(pairs(path).filter(([from, to]) => !(NEXT[from] || []).includes(to))).toEqual([]); // 並びが図のとおり
  expect.soft([path.slice(2, -1), ending]).toEqual([road.phases, road.ending]); // 選んだ道のとおり（見たい局面と終わり方を通った）
  return { ...first, seed: road.seed };
}

// 例外・console.error・外部への通信がなく、保存は決まったキーに書くだけ（消さない。sessionStorage は使わない）。残っているのは最後に書いたもの
async function checkClean(browser, net) {
  const r = await browser.evaluate((key) => ({
    problems: window.__dopaProblems,
    others: window.__dopaStorage.filter((w) => !w.startsWith(`setItem: ${key} = `)),
    keys: Object.keys(localStorage),
    session: sessionStorage.length,
    last: window.__dopaStorage.at(-1) === `setItem: ${key} = ${localStorage.getItem(key)}`,
  }), KEY);
  expect.soft([...r.problems, ...net]).toEqual([]);
  expect.soft([r.others, r.keys, r.session, r.last]).toEqual([[], [KEY], 0, true]);
}

for (const m of MODES) {
  test(m.name, async ({ app, screen, browser }) => {
    const net = await openTitle({ app, browser });
    await playContract({ screen, browser }, m);
    await checkClean(browser, net);
  });
}

// T-205 の7：「タイトルへ」で戻ったあと、開き直さずに次の契約を始めて、最後まで遊べる。前の契約のもの（モード・大学・部員）は残らない
test('flow next contract', async ({ app, screen, browser }) => {
  const net = await openTitle({ app, browser });
  const one = await playContract({ screen, browser }, { name: 'flow next contract 1', key: 'normal', want: (r) => r.ending === 'dismissed' });
  const two = await playContract({ screen, browser }, { name: 'flow next contract 2', key: 'easy', want: (r) => r.seed !== one.seed && all(r.phases) });
  expect.soft(two.members).not.toBe(one.members);
  expect.soft(two.school).not.toEqual(one.school);
  await checkClean(browser, net);
});
