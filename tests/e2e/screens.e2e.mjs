// 全画面と全見本を開き、自己テストの合否・横スクロール・例外・外部への通信を確かめてから、基準画像と比べる（S-01。持ち主：e2e）
// 高さ560でも収める約束の画面（support.mjs の SHORT_SCREENS）は、360×640 の環境で 360×560 も回す
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { SHOT, SHORT_SCREENS, SHORT_VIEWPORT, guard, loadTargets, readSelftest, settle } from './support.mjs';

function check(r, net) {
  expect.soft(r.failed).toEqual([]); // 自己テストの不合格
  expect.soft(r.scrollWidth).toBeLessThanOrEqual(r.innerWidth); // 横スクロール
  expect.soft([...r.problems, ...net]).toEqual([]); // 例外・console.error・外部への通信
}

for (const t of loadTargets()) {
  test(t.name, async ({ app, screen, browser }) => {
    const net = await guard(browser);
    await app.open(t.path);
    const r = await readSelftest(browser);
    check(r, net);
    await settle(browser);
    await expect(screen).toHaveScreenshot(`${t.name}.png`, SHOT);

    if (SHORT_SCREENS.includes(t.screen) && r.innerWidth === 360 && r.innerHeight === 640) {
      await browser.setViewport(SHORT_VIEWPORT);
      await app.open(t.path);
      const short = await readSelftest(browser);
      check(short, net);
      await settle(browser);
      await expect(screen).toHaveScreenshot(`${t.name}-${SHORT_VIEWPORT.width}x${SHORT_VIEWPORT.height}.png`, SHOT);
    }
  });
}
