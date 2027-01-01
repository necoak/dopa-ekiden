// 試遊版（ユーザーが頼んだ非公開のアーティファクト）に載せる1枚を、dist/index.html から作る（持ち主：PO）。
// 替えるのは題名と、説明の1行だけ。遊びの中身は dist と同じ。
//   node tools/make-trial.mjs 出力先.html
import { readFileSync, writeFileSync } from 'node:fs';

const out = process.argv[2];
if (!out) {
  console.error('使い方: node tools/make-trial.mjs 出力先.html');
  process.exit(2);
}
const about = 'スマホ縦画面で遊ぶ、架空の大学駅伝の監督になる育成スロットゲームの試遊版。勧誘、練習のスピン、予選会、区間エントリー、8区間の本番と声の札を最長10年くり返し、総合優勝を目指す。続きは端末の中に保存する。青を基調にした画面で、駅伝シミュレーションやスロットゲームに近い。';
const html = readFileSync(new URL('../dist/index.html', import.meta.url), 'utf8');
const title = /<title>[^<]*<\/title>/;
if (!title.test(html)) throw new Error('dist/index.html に題名がない');
writeFileSync(out, html.replace(title, () => `<title>ドパ襷 試遊版</title>\n<meta name="claude:search" content="${about}">`));
