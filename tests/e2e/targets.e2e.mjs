// 撮る対象の一覧（targets.json）が、dist に登録された画面と見本（listScreens・listPresets）と同じかを確かめる（S-01。持ち主：e2e）
// 画面か見本が増減したら落ちる。npm run e2e:targets で作り直し、増減を報告に書く
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { PAGE, TARGETS_FILE, toTargets, waitReady } from './support.mjs';

test('targets', async ({ app, browser }) => {
  await app.open(PAGE);
  await waitReady(browser);
  const live = toTargets(await browser.evaluate(() => ({
    screens: globalThis.Dopa.ui.listScreens(),
    presets: globalThis.Dopa.ui.listPresets(),
  })));
  if (process.env.DOPA_WRITE_TARGETS === '1') writeFileSync(TARGETS_FILE, `${JSON.stringify(live, null, 1)}\n`);
  const saved = existsSync(TARGETS_FILE) ? JSON.parse(readFileSync(TARGETS_FILE, 'utf8')) : [];
  expect(saved).toEqual(live);
});
