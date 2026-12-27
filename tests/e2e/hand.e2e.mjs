// 【動き】の完了条件のテスト：本番の声の札のガチャ（docs/backlog.md の T-649 の3・4・8・11・12、docs/decisions.md D-060・D-066、docs/api.md 11.5節「声の札」。持ち主：e2e）
// めくれる演出・飛ばし方・連打・引き直しを、ふつうの設定（動きを減らさない）で、本物の押しで見る。道具は motion-kit.mjs。
// 札そのもの（選ぶ・％・おすすめ・キーボード）は race.e2e.mjs、段ごとの飛ばし方は motion.e2e.mjs の motion skip
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { COUNT, MS, SHOWN, SLOW, STILL, back, beatNow, beats, calm, expected, forget, holdAt, lively, noProblems, open, page, passGuard, press, setGuard, shorten, stopAt, taps, waitBeat, waitEnd, waitStep, where } from './motion-kit.mjs';
import { readInsets, setDevice, setHandoff } from './support.mjs';

const STEPS = 5; // めくれる段の区切り：裏3枚 → 1枚目 → 2枚目 → 3枚目 → そのまま見せる
const ran = (browser) => browser.evaluate(() => globalThis.Dopa.ui.view().race.runs.length);
const left = (browser) => browser.evaluate(() => globalThis.Dopa.ui.view().race.dealsLeft);
const hand = (browser) => browser.evaluate(() => globalThis.Dopa.ui.view().race.choices.map((c) => c.call).join('・'));
const turned = (browser) => browser.evaluate(() => [...document.querySelectorAll('#app .calling .opt')].map((n) => (n.matches('.turned') ? '裏' : '表')).join(''));
const primary = (browser) => browser.evaluate(() => document.querySelector('#app [data-primary]').textContent);

// 押す前に、次の区間に配られる札だけを替えた state を作る。引き直した回数の合計（残り）は同じまま、「次の区間で、もう何回引き直したことになっているか」だけを替えると、
// ほかの抽選も、いま見えているものも、1つも変わらずに、次の札だけが別の組になる（札の流れは、年・区間・その区間で何回目の配りか、で決まる）
const variants = (browser) => browser.evaluate(() => {
  const { engine } = globalThis.Dopa;
  window.__twist = (state, k) => { // k：次の区間で何回目か（0〜2）。残りは、いつも1
    const s = structuredClone(state);
    const next = s.day.calls.length + 1;
    s.day.deals = s.day.deals.map(() => 0);
    s.day.deals[next] = k;
    s.day.deals[next - 1] = 2 - k; // 走る区間のぶんは、もう配ってあるので、いくつでも同じ
    return s;
  };
  window.__next3 = (state) => engine.view(engine.apply(state, window.__next(state)).state).race.choices.map((c) => `${c.call} ${c.rare}`);
});

// T-649 の4・8：めくれる前の札の中身・レア度・おすすめが、文字にも属性にも aria にも出ない。次の札だけを替えた state で同じ1回を押し、ページの中身（全部のタグ）が1文字も変わらないことで見る。
// - 走っているあいだ（reel〜sky）と、裏の3枚のとき：次の札が何でも同じ
// - 1枚目がめくれたとき：1枚目が同じなら同じ。2枚目がめくれたとき：2枚目まで同じなら同じ
// - ドパ級があると分かってよいのは、charge の段が始まってから。どの札かは、めくれるまで分からない
const PARTS = [['裏', 'ドパ級'], ['裏 4区', '1枚目が同じ', '2枚目まで同じ']]; // 1本が長くなりすぎないように、2つに分ける
for (const [part, only] of PARTS.entries()) test(`hand secret ${part + 1}`, async ({ app, browser }) => {
  const net = await open({ app, browser });
  await variants(browser);
  const plan = await browser.evaluate(() => {
    const kept = {};
    const got = {};
    const dopa = (h) => h.some((x) => x.endsWith('dopa'));
    window.__findRace((y) => {
      for (const n of [1, 2, 3, 4, 5, 6, 7]) {
        const states = [0, 1, 2].map((k) => window.__twist(y.states[n], k));
        const hands = states.map(window.__next3);
        const put = (name, list, step) => {
          if (got[name]) return;
          got[name] = { no: n, step, hands: list.map((i) => hands[i]) };
          list.forEach((i, at) => { kept[`${name} ${at}`] = states[i]; });
        };
        const plain = [0, 1, 2].filter((i) => !dopa(hands[i]));
        const rares = new Set(plain.map((i) => hands[i].map((x) => x.split(' ')[1]).join()));
        if (plain.length === 3 && rares.size === 3 && hands.some((h) => h.some((x) => x.endsWith('super')))) put(n === 4 ? '裏 4区' : '裏', plain, 0);
        for (const [a, b] of [[0, 1], [0, 2], [1, 2]].filter((p) => p.every((i) => plain.includes(i)))) {
          if (hands[a][0] === hands[b][0] && hands[a][1] !== hands[b][1]) put('1枚目が同じ', [a, b], 1);
          if (hands[a][0] === hands[b][0] && hands[a][1] === hands[b][1] && hands[a][2] !== hands[b][2]) put('2枚目まで同じ', [a, b], 2);
        }
        if (plain.length === 2 && plain.includes(0)) put('ドパ級', [0, [1, 2].find((i) => !plain.includes(i))], 0);
      }
      return Object.keys(got).length === 5;
    });
    window.__kept = kept;
    return got;
  });
  await browser.emulateMedia(lively);
  for (const [name, { no, step, hands }] of Object.entries(plan).filter(([n]) => only.includes(n))) {
    console.log(`hand secret: ${name}（${no}区を走る） ${hands.map((h) => h.join('・')).join(' ／ ')}`);
    const looks = async (beat, at) => {
      const seen = [];
      for (const i of hands.keys()) {
        await stopAt(browser, `${name} ${i}`, beat, at);
        seen.push(await page(browser));
      }
      return new Set(seen).size;
    };
    await back(browser, `${name} 0`);
    const list = (await expected(browser)).filter((b) => !SHOWN.includes(b));
    for (const beat of list) for (const at of beat === 'reel' ? [0, 1, 2] : [0]) expect.soft([name, beat, at, await looks(beat, at)]).toEqual([name, beat, at, 1]);
    if (name === 'ドパ級') { // 台が光るのは charge から。どの札かは、裏のあいだ、どこにもない
      await stopAt(browser, `${name} 1`, 'charge');
      const glow = await browser.evaluate(() => ({ turned: document.querySelectorAll('#app .opt.turned').length, glow: document.querySelector('#app .calling').getAttribute('data-glow'), word: /ドパ級|ゾーン|zone|激走が|data-rare/.exec(document.querySelector('#app .calling').outerHTML)?.[0] ?? null }));
      expect.soft(glow).toEqual({ turned: 3, glow: 'dopa', word: null });
      continue;
    }
    for (let at = 0; at < step; at++) expect.soft([name, 'deal', at, await looks('deal', at)]).toEqual([name, 'deal', at, 1]);
    expect.soft([name, 'deal', step, await looks('deal', step)]).toEqual([name, 'deal', step, 1]);
    expect.soft([name, 'deal', step + 1, (await looks('deal', step + 1)) > 1]).toEqual([name, 'deal', step + 1, true]); // 次にめくれた札で、違いが出る（見分けられている）
  }
  expect(Object.keys(plan).length).toBe(5);
  await noProblems(browser, net);
});

// T-649 の4・8・11：1年ぶんの本番（区間エントリー → 8区間 ＋ 引き直し3回）を、演出のまま流して、描き直すたびに全部のコマを見る。
// 札は左から1枚ずつめくれる。裏の札の key・名前・説明・レア度が、画面のどこにもない。めくれ終わるまで、おすすめ・理由・選んだ印・主ボタンの声の名前がない。
// 走っているあいだと襷を渡すあいだは、札も緑の帯も、どこにもない（D-076）
test('hand frames', async ({ app, browser }) => {
  const net = await open({ app, browser });
  await browser.evaluate(() => {
    // 秘策（激レア）か、ドパ級が配られる大会
    const { engine } = globalThis.Dopa;
    window.__kept = { from: window.__findRace((y) => y.states.slice(1).some((s) => engine.view(s).race.choices.some((c) => c.rare === 'dopa')) && y.states.slice(1).some((s) => engine.view(s).race.choices.some((c) => c.rare === 'super'))).states[0] };
    const { ui, config } = globalThis.Dopa;
    window.__bad = [];
    window.__walk = [];
    let was = []; // 押す前の札
    window.__mind = () => { const v = ui.view(); was = v.phase === 'race' ? v.race.choices.map((c) => c.call) : []; window.__walk = []; };
    new MutationObserver(() => {
      const root = document.getElementById('app');
      const beat = root.getAttribute('data-beat');
      if (!beat) return;
      const cards = [...root.querySelectorAll('.calling .opt')];
      const shown = cards.map((n) => n.querySelector('input')?.value ?? null);
      const say = `${beat} ${cards.map((n, i) => (shown[i] ? '表' : '裏')).join('')}`;
      if (window.__walk.at(-1) !== say) window.__walk.push(say);
      const dealing = ['charge', 'deal'].includes(beat);
      const now = ui.view().race.choices.map((c) => c.call);
      const may = dealing ? shown.filter(Boolean) : was; // 出ていてよい札
      if (dealing && may.some((k, i) => k !== now[i])) window.__bad.push(`${beat} 札の順が違う ${may}`);
      if (!dealing && (cards.length || root.querySelector('.change, [data-key="deal"], [data-key="log-open"]'))) window.__bad.push(`${beat} 結果を見る時に、選ぶ物が出ている`); // D-076
      const box = (root.querySelector('.calling')?.outerHTML ?? '') + root.querySelector('.foot').outerHTML;
      // 札の置き場：裏の札の、key・名前・説明・レア度の名前
      for (const k of config.call.kinds.filter((x) => now.includes(x.key) && !may.includes(x.key))) {
        const words = [`call-${k.key}`, `"${k.key}"`, k.label, k.note];
        if (!config.call.kinds.some((x) => may.includes(x.key) && x.rare === k.rare) && k.rare !== 'normal') words.push(`data-rare="${k.rare}"`, `>${ui.parts.RARES[k.rare]}<`);
        for (const w of words) if (box.includes(w)) window.__bad.push(`${beat} 裏の札の「${w}」が出ている`);
      }
      if (dealing) {
        for (const w of ['おすすめ', 'checked', 'で走る', 'いちばん', '%', 'なら']) if (box.includes(w)) window.__bad.push(`${beat} くらべた結果「${w}」が出ている`);
        if (root.querySelector('.screen').hasAttribute('data-call')) window.__bad.push(`${beat} 主ボタンの色`);
        if (root.querySelector('.opt input:checked')) window.__bad.push(`${beat} 選んだ印`);
      }
      const glow = root.querySelector('.calling')?.getAttribute('data-glow');
      const rares = config.call.kinds.filter((x) => may.includes(x.key)).map((x) => x.rare);
      if (glow === 'super' && !rares.includes('super')) window.__bad.push(`${beat} 激レアの光`);
      if (glow === 'dopa' && !rares.includes('dopa') && !(dealing && config.call.kinds.some((x) => now.includes(x.key) && x.rare === 'dopa'))) window.__bad.push(`${beat} ドパ級の光`);
    }).observe(document.getElementById('app'), { childList: true, attributes: true, attributeFilter: ['data-beat'] });
  });
  await browser.emulateMedia(lively);
  await back(browser, 'from');
  await setGuard(browser, 100);
  const go = async (place) => {
    await passGuard(browser);
    const list = place === 'deal' ? null : await expected(browser);
    await forget(browser);
    await browser.evaluate(() => window.__mind());
    await press(browser, place);
    await waitEnd(browser);
    const seen = (await beats(browser)).slice(0, -1).map((x) => x.split(' ')[0]);
    if (list) expect.soft(seen).toEqual(list);
    else expect.soft(seen.filter((b) => b !== 'charge')).toEqual(['deal']); // 引き直したときは、札だけ
    const walk = (await browser.evaluate(() => window.__walk)).filter((x) => /^(deal|charge)/.test(x));
    if (seen.includes('deal')) expect.soft(walk).toEqual([...(seen.includes('charge') ? ['charge 裏裏裏'] : []), 'deal 裏裏裏', 'deal 表裏裏', 'deal 表表裏', 'deal 表表表']);
    return seen;
  };
  const roads = [await go('primary')];
  for (let no = 1; no <= COUNT; no++) {
    for (let k = 0; k < { 2: 1, 5: 2 }[no]; k++) {
      const before = await hand(browser);
      roads.push(await go('deal'));
      expect.soft([await ran(browser), (await hand(browser)) !== before]).toEqual([no - 1, true]);
    }
    roads.push(await go('primary'));
    expect.soft(await ran(browser)).toBe(no);
  }
  expect.soft(await browser.evaluate(() => [...new Set(window.__bad)])).toEqual([]);
  expect.soft([await left(browser), await browser.evaluate(() => document.querySelectorAll('#app [data-key="deal"]').length)]).toEqual([0, 0]);
  console.log(`hand frames: ${roads.map((r) => r.join('>')).join(' ｜ ')}`);
  await noProblems(browser, net);
});

// T-649 の3・11：引き直しを、続けて押しても（2度押し・5連打）、1回しか減らない。区間も進まない。めくれ終わってから押せば、もう1回。3回で、ボタンが消え、同じ場所を押しても何も起きない。
// 引き直しているあいだも、あとも、窓と、次に走る人は、1文字も・1px も動かない。札・問い・緑の帯・主ボタンの場所も同じ
for (const [name, media] of [['', lively], [' calm', calm]]) {
  test(`hand redeal mash${name}`, async ({ app, browser }) => {
    const net = await open({ app, browser });
    await browser.evaluate(() => {
      window.__kept = { from: window.__raceOf('clear').states[3] };
      const box = (n) => { const r = n.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].join(' '); };
      // タグの1つずつと、場所。読み上げの知らせの印（role=status。演出のあいだは付かない）は除く
      window.__around = () => ['.view', '.next-up', '.choose', '.calling .ask h2', '.change', '[data-primary]'].flatMap((s) => { const n = document.querySelector(`#app ${s}`); return [...(['.view', '.next-up'].includes(s) ? n.outerHTML.replaceAll(' role="status"', '').split('<') : []), `${s} ${/h2/.test(s) ? n.getBoundingClientRect().top : box(n)}`]; });
    });
    await browser.emulateMedia(media);
    await back(browser, 'from');
    await setGuard(browser, MS);
    await passGuard(browser);
    const at = await where(browser);
    const around = await browser.evaluate(() => window.__around());
    // 描き直すたびに、めくれている途中の、札のほかの全部を見る
    await browser.evaluate((was) => {
      window.__dealt = [];
      new MutationObserver(() => { if (document.getElementById('app').getAttribute('data-beat') === 'deal') window.__dealt.push(window.__around().filter((s, i) => s !== was[i]).map((s) => s.slice(0, 200))); }).observe(document.getElementById('app'), { childList: true });
    }, around);
    const [x, y] = await browser.evaluate(() => { const r = document.querySelector('#app [data-key="deal"]').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
    for (const [n, times] of [[1, 2], [2, 5], [3, 5]]) {
      const before = await hand(browser);
      await forget(browser);
      await browser.mouse.move(x, y);
      for (let i = 0; i < times; i++) { await browser.mouse.down(); await browser.mouse.up(); }
      const t = await taps(browser);
      expect(t.length).toBeGreaterThanOrEqual(Math.max(2, times - 1)); // 押して離すあいだに描き直しが入ると、WebKit は、その1回を押しと数えないことがある
      expect(t.at(-1).from - t[0].from).toBeLessThan(MS); // ここで落ちたら、機械が遅い
      expect.soft([n, await left(browser), await where(browser)]).toEqual([n, 3 - n, at]);
      const now = await hand(browser);
      expect.soft([n, now !== before]).toEqual([n, true]);
      if (media === lively) {
        await waitEnd(browser);
        const { draws, off } = await browser.evaluate(() => window.__dealt.splice(0).reduce((a, d) => ({ draws: a.draws + 1, off: [...a.off, ...d] }), { draws: 0, off: [] }));
        expect(draws).toBeGreaterThanOrEqual(STEPS); // 裏3枚・1枚目・2枚目・3枚目・そのまま、の描き直しを全部見ている
        expect.soft([n, [...new Set(off)]]).toEqual([n, []]);
      }
      await passGuard(browser);
      expect.soft([n, await left(browser), await hand(browser), await where(browser)]).toEqual([n, 3 - n, now, at]); // 止めた押しが、あとから効くこともない
      const moved = await browser.evaluate((was) => window.__around().filter((s, i) => s !== was[i]).map((s) => s.slice(0, 200)), around);
      expect.soft([n, moved]).toEqual([n, []]);
    }
    // もう引き直せない
    expect.soft(await browser.evaluate(() => [document.querySelectorAll('#app [data-key="deal"]').length, document.getElementById('app').textContent.includes('引き直す')])).toEqual([0, false]);
    const last = [await hand(browser), await where(browser)];
    await browser.mouse.move(x, y);
    await browser.mouse.down();
    await browser.mouse.up();
    expect.soft([await hand(browser), await where(browser)]).toEqual(last);
    // 引き直した札で走れる
    await passGuard(browser);
    await press(browser, 'primary');
    expect.soft(await where(browser)).not.toBe(at);
    await noProblems(browser, net);
  });
}

// T-649 の4・11：演出を飛ばしても、札がめくれるところは見せる。長さも連打よけも既定のまま、本物の押しで。
// 1. 走っている途中で押す → 裏の3枚から → 触らなければ、最後まで1枚ずつめくれて、自分で終わる
// 2. もう1回押す → 全部めくれて終わる。まだ走らない → 次の1回で、選んである声で走る
test('hand skip', async ({ app, browser }) => {
  const net = await open({ app, browser });
  await browser.evaluate(() => { window.__kept = { from: window.__raceOf('clear').states[3] }; });
  await browser.emulateMedia(lively);
  const start = async () => {
    await back(browser, 'from');
    await setGuard(browser, MS);
    await passGuard(browser);
    await press(browser, 'primary');
    await passGuard(browser);
    expect(['reel', 'gap']).toContain(await beatNow(browser)); // まだ走っている
    expect.soft(await primary(browser)).toBe('タップで飛ばす');
    await forget(browser);
    await press(browser, 'primary');
    expect.soft([await beatNow(browser), await turned(browser), await ran(browser)]).toEqual(['deal', '裏裏裏', 3]);
  };
  await start();
  await waitEnd(browser);
  expect.soft([await turned(browser), await ran(browser), (await beats(browser)).map((b) => b.split(' ')[0]).slice(-2)]).toEqual(['表表表', 3, ['deal', 'なし']]); // 押す直前に段が1つ進むことがあるので、終わりの2つを見る

  await start();
  await waitStep(browser, 'deal', 1);
  await setGuard(browser, 0); // 1枚目がめくれたところで、よける間が過ぎたことにする
  await press(browser, 'primary');
  await setGuard(browser, SLOW);
  const best = await browser.evaluate(() => globalThis.Dopa.ui.view().race.choices.find((c) => c.best));
  expect.soft([await beatNow(browser), await turned(browser), await ran(browser), await primary(browser)]).toEqual([null, '表表表', 3, `「${best.label}」で走る`]);
  await press(browser, 'primary'); // すぐは効かない
  expect.soft(await ran(browser)).toBe(3);
  await passGuard(browser);
  await press(browser, 'primary');
  expect.soft([await ran(browser), await browser.evaluate(() => globalThis.Dopa.ui.view().race.runs.at(-1).call)]).toEqual([4, best.call]);
  await noProblems(browser, net);
});

// 5連打：止まっている所・走っている途中・めくれている途中のどこから始めても、進むのは1区間まで。指の速さ（およそ0.1秒に1回）でも同じ
test('hand mash', async ({ app, browser }) => {
  const net = await open({ app, browser });
  await browser.evaluate(() => { const { states } = window.__raceOf('clear'); window.__kept = { 1: states[1], 4: states[4], 8: states[8], enter: states[0] }; });
  await browser.emulateMedia(lively);
  // ページの時計で gap ミリ秒おきに、times 回押す
  const mash = async (times, gap) => {
    await forget(browser);
    const at = await browser.evaluate(() => { const r = document.querySelector('#app [data-primary]').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; });
    await browser.mouse.move(...at);
    for (let i = 0; i < times; i++) {
      const from = (await taps(browser))[0]?.from;
      if (from !== undefined) await browser.evaluate((t) => new Promise((done) => { const look = () => (performance.now() >= t ? done(true) : setTimeout(look, 2)); look(); }), from + i * gap);
      await browser.mouse.down();
      await browser.mouse.up();
    }
    const t = await taps(browser);
    expect(t.length).toBeGreaterThanOrEqual(times - 1); // 押して離すあいだに描き直しが入ると、WebKit は、その1回を押しと数えないことがある
    return Math.round(t.at(-1).from - t[0].from);
  };
  const spent = [];
  for (const from of ['enter', '1', '4', '8']) {
    const was = from === 'enter' ? 0 : Number(from);
    for (const gap of [0, 100]) {
      await back(browser, from);
      await setGuard(browser, MS);
      await passGuard(browser);
      spent.push(await mash(5, gap));
      expect.soft([from, gap, await ran(browser)]).toEqual([from, gap, was]); // 押す前の1つ先まで
      await waitEnd(browser);
      expect.soft([from, gap, await ran(browser), await browser.evaluate(() => globalThis.Dopa.ui.app.screen)]).toEqual([from, gap, was, 'race']);
    }
  }
  // 走っている途中・めくれている途中から（1回目の押しは、もう効く）
  for (const [beat, step] of [['gap', 0], ['deal', 0], ['deal', 3], ['deal', STEPS - 1]]) {
    await back(browser, '4');
    await holdAt(browser, beat, step);
    await press(browser, 'primary');
    await setGuard(browser, MS);
    await waitStep(browser, beat, step);
    await passGuard(browser);
    const ms = await mash(5, 0);
    expect(ms).toBeLessThan(MS); // ここで落ちたら、機械が遅い
    expect.soft([beat, step, await ran(browser), await beatNow(browser)]).toEqual([beat, step, 4, beat === 'gap' ? 'deal' : null]);
    await passGuard(browser);
    expect.soft([beat, step, await ran(browser)]).toEqual([beat, step, 4]);
  }
  console.log(`hand mash: 5回の長さ ${spent.join('・')}ミリ秒`);
  await noProblems(browser, net);
});

// T-649 の12・T-641：札・主ボタン・窓の場所が、引き直しのあいだも、襷がつながらない知らせのある区間の前でも、動かない（場所は、めくれる動きの形ではなく、置き場所）。
// ユーザーの iPhone の大きさ（402×874、上116・下34）と、360×560
for (const [name, device] of Object.entries(STILL)) {
  test(`hand still ${name}`, async ({ app, browser }) => {
    await setDevice(browser, device);
    const net = await open({ app, browser });
    expect((await readInsets(browser))[0]).toBe(device.top ?? 0);
    await setHandoff(browser, 60, 90); // 襷が途切れる場面が出るように
    await browser.evaluate(() => {
      const { engine } = globalThis.Dopa;
      const lost = (s) => engine.view(s).race.nextHandoffLost;
      const { states } = window.__findRace((y) => lost(y.states[7]) && engine.view(y.states[5]).race.massStart?.mine);
      window.__kept = { plain: states[2], mass: states[5], lost: states[7] };
      const spot = (n) => { let [x, y] = [0, 0]; for (let k = n; k; k = k.offsetParent) { x += k.offsetLeft; y += k.offsetTop; } return [x, y, n.offsetWidth, n.offsetHeight].join(' '); };
      window.__spots = () => Object.fromEntries(['.opt', '.choose', '.next-up', '.change', '.road', '[data-primary]'].map((s) => [s, [...document.querySelectorAll(`#app ${s}`)].map(spot).join('｜')]));
    });
    await browser.emulateMedia(lively);
    for (const from of ['plain', 'mass', 'lost']) {
      for (const place of ['deal', 'primary']) {
        await back(browser, from);
        const was = await browser.evaluate(() => {
          window.__moved = [];
          const first = window.__spots();
          const look = () => {
            if (!window.__moved) return;
            const beat = document.getElementById('app').getAttribute('data-beat');
            const now = window.__spots();
            // 天候の発表の段には、窓もない
            const always = ['.road', '[data-primary]']; // 窓の道と主ボタンは、選ぶ時も、結果を見る時も同じ場所。ほかは、選ぶ時（札がめくれるあいだも）どうしで同じ
            if (beat && beat !== 'sky') for (const [k, v] of Object.entries(now)) if ((always.includes(k) || ['charge', 'deal'].includes(beat)) && v !== first[k]) window.__moved.push(`${beat} ${k} ${first[k]}→${v}`);
            requestAnimationFrame(look);
          };
          look();
          return first;
        });
        expect(was['.opt'].split('｜').length).toBe(3);
        await press(browser, place);
        await waitEnd(browser);
        const moved = await browser.evaluate(() => { const list = [...new Set(window.__moved)]; window.__moved = null; return list; });
        expect.soft([from, place, moved]).toEqual([from, place, []]);
      }
    }
    // 引き直すボタンも、札も、主ボタンも、送らずに見える
    await back(browser, 'lost');
    expect.soft(await browser.evaluate((bottom) => [...document.querySelectorAll('#app :is([data-key="deal"], .opt, .change, [data-primary])')].filter((n) => { const r = n.getBoundingClientRect(); return r.top < 0 || r.bottom > innerHeight - bottom; }).length, device.bottom ?? 0)).toBe(0);
    await noProblems(browser, net);
  });
}

// 朝の2択（D-062）：「○○に替える」「○○のまま」を2度押ししても、替わるのは1回だけで、走らない。2回目の押しは、めくれる札も飛ばさない
const readBoard = (browser) => browser.evaluate(() => { const { race } = globalThis.Dopa.ui.view(); return { morning: document.querySelectorAll('#app .morning').length, swaps: race.swaps.length, ran: race.runs.length, hand: race.choices.map((c) => c.call).join(), left: race.dealsLeft }; });
for (const answer of ['swap', 'keep']) {
  test(`hand morning twice ${answer}`, async ({ app, browser }) => {
    const net = await open({ app, browser });
    await browser.evaluate(() => { window.__kept = { '1区': window.__findMorning('out').ask, '5区': window.__findMorning('back').ask }; });
    for (const [name, device] of Object.entries(STILL)) {
      await browser.setViewport({ width: device.width, height: device.height });
      for (const media of [calm, lively]) {
        await browser.emulateMedia(media);
        for (const from of ['1区', '5区']) {
          await back(browser, from);
          await setGuard(browser, MS);
          await passGuard(browser);
          const before = await readBoard(browser);
          expect(before.morning).toBe(1);
          if (answer === 'keep') await press(browser, 'morningKeep');
          await forget(browser);
          for (let i = 0; i < 2; i++) await press(browser, 'primary');
          const t = await taps(browser);
          expect(t[1].from - t[0].from).toBeLessThan(MS); // ここで落ちたら、機械が遅い
          if (media === lively) {
            expect.soft([name, from, await beatNow(browser)]).toEqual([name, from, expect.stringMatching(/^(charge|deal)$/)]);
            await waitBeat(browser, null);
          }
          await passGuard(browser);
          expect.soft([name, from, await readBoard(browser)]).toEqual([name, from, { ...before, morning: 0, swaps: before.swaps + (answer === 'swap' ? 1 : 0) }]);
          expect.soft(await primary(browser)).toMatch(/^「.+」で走る$/);
        }
      }
    }
    await noProblems(browser, net);
  });
}

// 「見終わると、自分で選ぶ時に替わる」所（D-076）。長さは短くするが、連打よけは既定の 0.4秒 のまま、本物の押しで。押した時刻は、替わり終えた時刻からの差を、ページの時計で測って判定する。
// - 0.4秒までの押しは、主ボタン（「○○」で走る）にも「引き直す」にも効かない。過ぎた押しは、1回で効き、走るのは、主ボタンに名前の出ている札
// - 札の場所を押したら、その札が選ばれて、主ボタンの名前も替わる。すぐ続けて主ボタンを押しても、走らない
for (const [name, from] of [['clear', 3], ['next day', 4]]) test(`hand turn ${name}`, async ({ app, browser }) => {
  const net = await open({ app, browser });
  await browser.evaluate((n) => {
    window.__kept = { from: window.__raceOf('clear').states[n] };
    new MutationObserver(() => { const beat = document.getElementById('app').getAttribute('data-beat'); if (!beat) window.__turnedAt ??= performance.now(); }).observe(document.getElementById('app'), { attributes: true, attributeFilter: ['data-beat'] });
  }, from);
  // 次の選ぶ時の、物の場所
  await browser.emulateMedia(calm);
  await back(browser, 'from');
  await press(browser, 'primary');
  const spots = await browser.evaluate(() => {
    const at = (n) => { const r = n.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
    const { choices } = globalThis.Dopa.ui.view().race;
    const other = choices.findIndex((c) => !c.best);
    return { go: at(document.querySelector('#app [data-primary]')), card: at(document.querySelectorAll('#app .calling .opt')[other]), deal: at(document.querySelector('#app [data-key="deal"]')), other: choices[other].call, best: choices.find((c) => c.best).call };
  });
  await browser.emulateMedia(lively);
  await shorten(browser, 6);
  const now = () => browser.evaluate(() => { const { race } = globalThis.Dopa.ui.view(); return { ran: race.runs.length, left: race.dealsLeft, last: race.runs.at(-1)?.call ?? null, picked: document.querySelector('#app .calling .opt input:checked')?.value ?? null, primary: document.querySelector('#app [data-primary]').textContent }; });
  const label = (key) => browser.evaluate((k) => `「${globalThis.Dopa.config.call.kinds.find((x) => x.key === k).label}」で走る`, key);
  const start = async () => {
    await back(browser, 'from');
    await setGuard(browser, MS);
    await passGuard(browser);
    await browser.evaluate(() => { delete window.__turnedAt; });
    await press(browser, 'primary');
    await browser.evaluate(() => { delete window.__turnedAt; });
  };
  const tap = async ([x, y]) => { await browser.mouse.move(x, y); await browser.mouse.down(); await browser.mouse.up(); };
  const since = async (at) => (await taps(browser)).at(at).from - (await browser.evaluate(() => window.__turnedAt)); // 替わり終えてからの、押した時刻
  const wait = (ms) => browser.evaluate((t) => new Promise((done) => { const look = () => (window.__turnedAt !== undefined && performance.now() >= window.__turnedAt + t ? done(true) : setTimeout(look, 1)); look(); }), ms);
  const told = [];
  for (const place of ['go', 'deal', 'card']) for (const delay of [0, 100, 250, 350, 430, 600]) {
    await start();
    await wait(delay);
    await tap(spots[place]);
    const ms = await since(-1);
    const got = await now();
    const at = [place, delay, Math.round(ms)];
    told.push(at.join(' '));
    if (place === 'card') {
      expect.soft([...at, got.ran, got.picked, got.primary]).toEqual([...at, from, spots.other, await label(spots.other)]); // 選ばれるだけ。主ボタンの名前も替わる
      if (ms < MS - 100) {
        await tap(spots.go);
        if ((await since(-1)) < MS) expect.soft([...at, 'すぐ主ボタン', (await now()).ran]).toEqual([...at, 'すぐ主ボタン', from]);
      }
      continue;
    }
    if (ms > MS - 5 && ms < MS + 15) continue; // ちょうど境目は、どちらでもよい
    const works = ms >= MS;
    if (place === 'go') expect.soft([...at, got.ran, got.last === spots.best]).toEqual([...at, from + (works ? 1 : 0), works ? true : got.last === spots.best]);
    else expect.soft([...at, got.ran, got.left]).toEqual([...at, from, works ? 2 : 3]);
  }
  // 替わる前に押し込んで、替わったあとに離す：走らず、選ばれず、引き直さない
  for (const place of ['go', 'deal', 'card']) {
    await start();
    await browser.mouse.move(...spots[place]);
    await waitBeat(browser, 'deal');
    await browser.mouse.down();
    await wait(MS + 60); // よける間が過ぎてから離す
    await browser.mouse.up();
    const got = await now();
    expect.soft(['またいで押す', place, got.ran, got.left, got.picked]).toEqual(['またいで押す', place, from, 3, spots.best]);
  }
  // 結果を見ているあいだから、同じ所を続けて押す（0.15秒おき）。飛ばし終わったら、1区間も先へ行かない
  for (const place of ['go', 'card']) {
    await start();
    for (let i = 0; i < 12 && (await now()).ran === from; i++) {
      await tap(spots[place]);
      if (await browser.evaluate(() => window.__turnedAt !== undefined)) break;
      await browser.evaluate(() => new Promise((done) => { setTimeout(done, 150); }));
    }
    await browser.evaluate(() => new Promise((done) => { setTimeout(done, 150); }));
    await tap(spots[place]);
    const ms = await since(-1);
    const got = await now();
    if (ms < MS) expect.soft([place, got.ran]).toEqual([place, from]);
    console.log(`hand turn ${name}: ${place === 'go' ? '主ボタン' : '札'}の場所を続けて押すと、替わって ${Math.round(ms)}ミリ秒の押しで、選ばれているのは ${got.picked}（おすすめは ${spots.best}）、走った区間 ${got.ran}`);
  }
  console.log(`hand turn ${name}: ${told.join('、')}`);
  await noProblems(browser, net);
});
