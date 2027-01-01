// 下ごしらえ（support.mjs の guard）が効いているかの対照（S-01。持ち主：e2e）
// e2e の版を上げたときなどに、網や固定が黙って外れて「0件で合格」になるのを防ぐ
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { PAGE, guard, readSelftest, waitReady, watchStorage } from './support.mjs';

test('harness net', async ({ app, browser }) => {
  const net = await guard(browser);
  await app.open(PAGE);
  await waitReady(browser);
  await browser.evaluate(() => {
    console.error('わざとのエラー');
    setTimeout(() => {
      throw new Error('わざとの例外');
    }, 0);
    Promise.reject(new Error('わざとの拒否'));
    new Image().src = 'https://example.invalid/harness.png';
    fetch('https://example.invalid/harness').catch(() => {});
    try { new WebSocket('wss://example.invalid/harness'); } catch { /* 止めたしるし */ }
  });
  await new Promise((r) => setTimeout(r, 1500));
  const problems = await browser.evaluate(() => window.__dopaProblems);
  expect(problems.some((p) => p.startsWith('console.error:') && p.includes('わざとのエラー'))).toBe(true);
  expect(problems.some((p) => p.startsWith('例外:'))).toBe(true); // 中身はブラウザによって伏せられる（support.mjs）
  expect(problems.some((p) => p.startsWith('Promise の拒否:'))).toBe(true);
  expect(net.some((n) => n.endsWith('https://example.invalid/harness.png'))).toBe(true); // 画像
  expect(net.some((n) => n.endsWith('https://example.invalid/harness'))).toBe(true); // fetch
  expect(problems).toContain('外部への通信: wss://example.invalid/harness'); // WebSocket
});

test('harness activation', async ({ app, browser }) => {
  await guard(browser);
  await app.open(PAGE);
  await waitReady(browser);
  // e2e の evaluate はページを「操作の直後」にする。固定が効いていれば、ここで読む値は false のまま
  const act = await browser.evaluate(() => [navigator.userActivation.isActive, navigator.userActivation.hasBeenActive]);
  expect(act).toEqual([false, false]);
});

// 開いているのが自己テスト入りの検査用の1枚であること（本番の1枚を開くと、自己テストが走らないまま時間切れになる）
test('harness selftest page', async ({ app, browser }) => {
  await guard(browser);
  await app.open(`${PAGE}?selftest`);
  const r = await readSelftest(browser);
  expect(r.count).toBeGreaterThan(0);
  const has = await browser.evaluate(() => typeof globalThis.Dopa.ui.runSelfTest === 'function');
  expect(has).toBe(true);
});

// 保存の見張り（watchStorage）が、書き込みを捕まえること。file:// で localStorage が使えない環境では、ここで落ちて分かる
test('harness storage', async ({ app, browser }) => {
  await guard(browser);
  await watchStorage(browser);
  await app.open(PAGE);
  await waitReady(browser);
  const r = await browser.evaluate(() => {
    const before = localStorage.length;
    localStorage.setItem('harness', '1');
    const kept = localStorage.length;
    localStorage.removeItem('harness');
    return { before, kept, seen: window.__dopaStorage };
  });
  expect(r).toEqual({ before: 0, kept: 1, seen: ['setItem: harness = 1', 'removeItem: harness'] });
});
