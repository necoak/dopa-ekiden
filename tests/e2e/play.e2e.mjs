// 【動き】の完了条件のテスト：人が遊ぶつもりで、2年目の終わりまで（持ち主：e2e）
// おすすめどおりには進まない道：勧誘で区間と人を替える、全員の表で取り消す、個人メニューを2人替える、夏の予算を替える、声の札を引き直して別の声を選ぶ、朝の2択は交互に、プロフィール・全員の表・順位表の板を開いて閉じる。
// 演出はふつうの設定（動きを減らさない）、連打よけも既定のまま。押すたびに、画面のどこかが変わったか（押しても何も起きない所がないか）、おかしな字・横へのはみ出し・例外がないかを見る
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { PAGE, findRoad, guard, useSeed, waitReady } from './support.mjs';

const LONG = 400_000; // 約100回押すあいだ、毎回、演出と連打よけが終わるのを待つので、ふつうの上限（2分）では足りない

// 演出が終わって、連打よけの間も過ぎるまで待つ
const ready = (browser) => browser.evaluate(() => new Promise((done, fail) => {
  const until = performance.now() + 20_000;
  let calmFrom = null;
  const look = () => {
    const now = performance.now();
    if (document.getElementById('app').getAttribute('data-beat')) calmFrom = null;
    else calmFrom ??= now;
    if (calmFrom !== null && now - calmFrom > globalThis.Dopa.ui.tapGuard.ms + 10) return done(true);
    if (now > until) return fail(new Error('演出が終わらない'));
    setTimeout(look, 10);
  };
  look();
}));
const look = (browser) => browser.evaluate(() => {
  const app = document.getElementById('app');
  const v = globalThis.Dopa.ui.app.state ? globalThis.Dopa.ui.view() : null;
  return {
    at: v ? `${v.phase} ${v.year}` : app.getAttribute('data-screen'),
    screen: app.getAttribute('data-screen'),
    html: app.innerHTML,
    bad: /undefined|null|NaN|\[object/.exec(app.textContent)?.[0] ?? null,
    wide: document.documentElement.scrollWidth - innerWidth,
    primaries: app.querySelectorAll('.screen:not([inert]) [data-primary]').length,
    problems: window.__dopaProblems.length,
  };
});

for (const [name, want] of [
  ['raced', (r) => r.entries.filter((e) => e.year <= 2).length === 2], // 2年とも正月を走る
  ['failed', (r) => r.phases.join(' ').startsWith('recruit train qualifier review recruit') && r.entries.some((e) => e.year === 2)], // 1年目は落選して、2年目は走る
]) test(`play two years ${name}`, { timeout: LONG }, async ({ app, screen, browser }) => {
  const net = await guard(browser);
  await browser.emulateMedia({ reducedMotion: 'no-preference' });
  await app.open(PAGE);
  await waitReady(browser);
  const road = await findRoad(browser, want, { years: 2 });
  await useSeed(browser, road.seed);
  const trail = [];
  let count = 0;
  // css を押す。何かが変わるはず
  const tap = async (css, note) => {
    await ready(browser);
    const before = await look(browser);
    await browser.locator(css).first().tap();
    count += 1;
    const after = await look(browser);
    expect.soft([note, after.html !== before.html]).toEqual([note, true]); // 押しても何も起きない所は、ない
    await ready(browser);
    const end = await look(browser);
    expect.soft([note, end.bad, Math.max(0, end.wide), end.primaries, end.problems, end.screen]).toEqual([note, null, 0, 1, 0, end.at.split(' ')[0]]);
    trail.push(note);
    return end;
  };
  const key = (k, note = k) => tap(`#app [data-key="${k}"]`, note);
  const go = (note) => tap('#app [data-primary]', note);
  const view = () => browser.evaluate(() => globalThis.Dopa.ui.view());
  const has = (css) => browser.evaluate((s) => document.querySelectorAll(`#app ${s}`).length > 0, css);
  // 一覧の人のプロフィールを開いて閉じる。閉じると、もとのまま
  const profile = async (where) => {
    await ready(browser);
    const before = (await look(browser)).html;
    const id = await browser.evaluate(() => [...document.querySelectorAll('#app .person-open')].at(1).getAttribute('data-key'));
    await key(id, `${where}：プロフィールを開く`);
    await key('profile-close', `${where}：とじる`);
    expect.soft([where, (await look(browser)).html === before]).toEqual([where, true]);
  };

  await screen.getByRole('button', '通常ではじめる').tap();
  await tap('#app [data-key="おまかせ"]', 'おまかせ');
  await go('はじめる');
  for (const year of [1, 2]) {
    // 勧誘：1人目は、区間を替えて、おすすめでない子。2人目はおすすめ。表で1人目を取り消して、取り直す。3人目
    expect((await look(browser)).at).toBe(`recruit ${year}`);
    await tap('#app [data-key^="section-"]:not(:checked):not([data-key="section-other"])', '別の区間');
    await key('section-other', 'ほかの区間');
    await key('more', 'ほかの候補');
    await tap('#app [data-key^="candidate-"]:not(:checked)', '別の候補');
    await tap('#app [data-key^="face-"]', '候補のくわしく');
    await key('profile-close', '候補のとじる');
    await go('1人目');
    await go('2人目');
    await key('table', '全員の表');
    await profile('全員の表の中'); // 板の上に、もう1枚
    await tap('#app [data-roster="candidates"] > [data-tone="taken"]', '取り消し');
    await key('sheet-close', '表をとじる');
    await go('取り直し');
    await go('3人目');
    expect((await look(browser)).at).toBe(`train ${year}`);
    // 練習
    for (const index of [1, 2, 3]) {
      if (index === 2) {
        const other = '#app .opt input[data-key^="place-"]:not(:checked)';
        await tap(other, '夏の予算を替える');
        const place = await browser.evaluate(() => document.querySelector('#app .opt input[data-key^="place-"]:checked').value);
        await go('予算を決める');
        if (await has('[data-key="budget"]')) { // 自分で替えた人がいると、この場所は「全員をおすすめに戻す」になり、予算へ戻る道がない
          await key('budget', '予算を選び直す');
          expect.soft(await browser.evaluate(() => document.querySelector('#app .opt input[data-key^="place-"]:checked').value)).toBe(place);
          await go('もう一度決める');
        }
      }
      if (index < 3) { // 春と夏に、1人ずつ替える（年に2人）
        const ids = await browser.evaluate(() => globalThis.Dopa.ui.view().train.menus.filter((m) => m.own === null).map((m) => m.memberId));
        await key(`member-${ids[index]}`, `${index}回目：選手`);
        await tap('#app .aims input:not(:checked)', `${index}回目：育てる区間`);
        await key('sheet-close', `${index}回目：とじる`);
        expect.soft((await browser.evaluate(() => Object.keys(globalThis.Dopa.ui.app.local.own ?? {}).length))).toBeGreaterThan(0);
      }
      await go(`${index}回目を回す`);
      expect.soft((await view()).train.last.index).toBe(index);
      if (index < 3) await go(`${index}回目の次へ`);
    }
    await key('table', '部員の一覧');
    await profile('練習のあと');
    await key('sheet-close', '一覧をとじる');
    await go('練習の終わり');
    if ((await view()).phase === 'qualifier') {
      await go('予選会に挑む');
      await go('予選会のあと');
    }
    if ((await view()).phase === 'entry') {
      await key('table', '全員の能力');
      await profile('区間エントリー');
      await key('sheet-close', '能力をとじる');
      await key('slot-0', '1区の板');
      await tap('#app .runners input:not(:checked)', '1区の走者を替える');
      await key('sheet-close', '1区の板をとじる');
      await key('reset', 'はじめに戻す');
      await key('slot-3', '4区の板');
      await tap('#app .runners .opt:last-child input', '4区を、いちばん下の人に');
      await key('sheet-close', '4区の板をとじる');
      await go('この並びで走る');
      let mornings = 0;
      for (let no = 1; no <= 8; no++) {
        if (await has('.calling.morning')) {
          mornings += 1;
          if (mornings % 2 === 0) await key('morning-keep', `${no}区の朝：そのまま`);
          await go(`${no}区の朝の答え`);
          expect.soft(await has('.morning')).toBe(false);
        }
        if ([2, 5, 8].includes(no)) {
          const left = (await view()).race.dealsLeft;
          await key('deal', `${no}区：引き直す`);
          expect.soft((await view()).race.dealsLeft).toBe(left - 1);
        }
        if (no % 2) await tap('#app .opt input[data-key^="call-"]:not(:checked)', `${no}区：別の声`);
        if (no === 4) {
          await key('log-open', '順位表の板');
          await key('sheet-close', '順位表をとじる');
        }
        await go(`${no}区を走る`);
        expect.soft((await view()).race.runs.length).toBe(no);
      }
      await go('結果へ');
      expect((await look(browser)).at).toBe(`result ${year}`);
      await key('table', 'くわしく見る');
      await key('sheet-close', '結果の板をとじる');
      await go('契約更新へ');
    }
    expect((await look(browser)).at).toBe(`review ${year}`);
    await go('来年の春へ');
  }
  expect((await look(browser)).at).toBe('recruit 3');
  await key('title', 'タイトルへ');
  await go('続きから');
  expect((await look(browser)).at).toBe('recruit 3');
  console.log(`play two years ${name}: シード${road.seed}、${count}回押した。${(await view()).history.map((h) => `${h.year}年目 ${h.rank ? `${h.rank}位` : '予選落ち'}`).join('、')}`);
  expect.soft([...(await browser.evaluate(() => window.__dopaProblems)), ...net]).toEqual([]);
});
