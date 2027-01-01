// ?name=long（docs/api.md 9節）で全画面・全見本を開き、いちばん長い名前でも自己テストに合格するかを見る（M2 の「全タスクに共通」の8。持ち主：e2e）
// 画像は撮らない。高さ560でも収める約束の画面は、screens.e2e.mjs と同じく 360×560 も回す
import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import { SHORT_SCREENS, SHORT_VIEWPORT, guard, loadTargets, readSelftest } from './support.mjs';

// 約束の長さ（docs/api.md 9節）：大学名8文字、部員の名前7文字（姓3・空白・名3）
const LENGTHS = { school: 8, member: 7 };

// 差し替えが効いているか：short は約束の長さでない名前、left は画面に残っている元の名前（部員・候補・大学。契約の外の画面では、続きの大学と、名鑑・区間の記録）
const readNames = (browser) => browser.evaluate((len) => {
  const { ui, engine, save } = globalThis.Dopa;
  const root = document.getElementById('app');
  const shown = root.textContent;
  const people = (v) => [...v.members, ...(v.recruit ? v.recruit.candidates : [])].map((x) => x.name);
  if (!ui.app.state) {
    // 契約の外の画面（title・records）。大学名の入力欄は、画面の自己テストが見る
    const names = (run, kept) => {
      const holders = kept.sections.map((s) => s.holder).filter(Boolean);
      return {
        schools: [...(run ? [run.school.name] : []), ...holders.map((h) => h.school), ...kept.alumni.map((m) => m.school.name)],
        members: [...holders, ...kept.alumni].map((m) => m.name),
      };
    };
    const now = names(ui.runView(), ui.profileView());
    const own = names(save.runView(ui.app.run), save.profileView(ui.app.profile));
    return {
      short: now.schools.filter((n) => n.length !== len.school).concat(now.members.filter((n) => n.length !== len.member)),
      left: [...own.schools, ...own.members].filter((n) => shown.includes(n) && n !== ui.longName.school), // title:full の大学は、もともといちばん長い名前
    };
  }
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
