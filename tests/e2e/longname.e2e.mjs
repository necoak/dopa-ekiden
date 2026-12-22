// ?name=long（docs/api.md 9節）で全画面・全見本を開き、いちばん長い名前でも自己テストに合格するかを見る（M2 の「全タスクに共通」の8。持ち主：e2e）
// 画像は撮らない。高さ560でも収める約束の画面は、screens.e2e.mjs と同じく 360×560 も回す
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { SHORT_SCREENS, SHORT_VIEWPORT, guard, loadTargets, readSelftest } from './support.mjs';

// 約束の長さ（docs/api.md 9節）：大学名8文字、部員の名前7文字（姓3・空白・名3）
const LENGTHS = { school: 8, member: 7 };

// 差し替えが効いているか：short は約束の長さでない名前、left は画面に残っている元の名前（部員・候補・大学）
const readNames = (browser) => browser.evaluate((len) => {
  const { ui, engine } = globalThis.Dopa;
  const root = document.getElementById('app');
  const shown = root.textContent;
  const people = (v) => [...v.members, ...(v.recruit ? v.recruit.candidates : [])].map((x) => x.name);
  if (!ui.app.state) return { short: [], left: [] }; // 契約の始まる前の画面（大学名の入力欄は、画面の自己テストが見る）
  const long = ui.view();
  const v = engine.view(ui.app.state);
  return {
    short: [long.school.name].filter((n) => n.length !== len.school).concat(people(long).filter((n) => n.length !== len.member)),
    left: [v.school.name, ...people(v)].filter((n) => shown.includes(n)),
  };
}, LENGTHS);

for (const t of loadTargets()) {
  test(`longname ${t.name}`, async ({ app, browser }) => {
    const net = await guard(browser);
    const run = async () => {
      await app.open(`${t.path}&name=long`);
      const r = await readSelftest(browser);
      expect.soft(r.failed).toEqual([]); // 自己テストの不合格（名前の折れとはみ出しを含む）
      expect.soft(r.scrollWidth).toBeLessThanOrEqual(r.innerWidth); // 横スクロール
      expect.soft([...r.problems, ...net]).toEqual([]); // 例外・console.error・外部への通信
      expect.soft(await readNames(browser)).toEqual({ short: [], left: [] });
      return r;
    };
    const r = await run();
    if (SHORT_SCREENS.includes(t.screen) && r.innerWidth === 360 && r.innerHeight === 640) {
      await browser.setViewport(SHORT_VIEWPORT);
      await run();
    }
  });
}
