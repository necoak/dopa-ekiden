// measure-simple.mjs の結果を読める形で出す。分けて測った --json のファイルを渡すと、足して出す。
import { readFileSync } from 'node:fs';
const pct = (a, b) => ((100 * a) / b).toFixed(1) + '%';
const avg = (l) => l.reduce((a, b) => a + b, 0) / l.length;
const sd = (l) => { const m = avg(l); return Math.sqrt(avg(l.map((x) => (x - m) ** 2))); };
const q = (l, p) => l.slice().sort((a, b) => a - b)[Math.floor((l.length - 1) * p)];
const NAMES = ['いつもの並び', '予報に合わせる', '本番力に賭ける'];
export function print(table, rows) {
  for (const [name, t] of Object.entries(table)) console.log(`${name.padEnd(7)}${t.n}契約：10年で1回でも優勝 ${pct(t.won, t.n)}、年 ${pct(t.wins, t.years)}（平均${(t.wins / t.n).toFixed(2)}回、うち8年目から${(t.late / t.n).toFixed(2)}回）、1年目の予選落ち ${pct(t.fail1, t.n)}、解任 ${pct(t.fired, t.n)}、平均順位 ${(t.rank / t.races).toFixed(1)}、シード ${pct(t.seeded, t.races)}、3連覇以上 ${pct(t.streak3, t.n)}、5連覇以上 ${pct(t.streak5, t.n)}、5勝以上 ${pct(t.many, t.n)}`);
  if (!rows.length) return;
  const show = (title, list) => {
    console.log(`\n${title}：${list.length}回`);
    const base = avg(list.map((r) => avg(r.secs)));
    NAMES.forEach((name, i) => {
      const d = list.map((r) => r.secs[i] - r.secs[0]);
      const best = list.filter((r) => r.secs[i] === Math.min(...r.secs)).length;
      console.log(`  ${name} いつもとの差：平均 ${avg(d).toFixed(0)}秒、下位5% ${q(d, 0.95)}、上位5% ${q(d, 0.05)}、差のぶれ ${sd(d).toFixed(0)}秒、いちばん速かった日 ${pct(best, list.length)}、入れ替わる区間 ${avg(list.map((r) => r.moved[i])).toFixed(1)}、日をまたぐ人 ${avg(list.map((r) => r.crossed[i])).toFixed(1)}`);
    });
  };
  const all = rows.filter((r) => r.leg === 'all');
  show('1日目の前（8区間まとめて）', all);
  for (const h of [2, 1, 0]) show(`  予報が ${h}日 当たった年`, all.filter((r) => r.hits === h));
  show('2日目の前（2日目だけ）', rows.filter((r) => r.leg === 'back'));
}
const files = process.argv[1]?.endsWith('measure-simple-print.mjs') ? process.argv.slice(2) : [];
if (files.length) {
  const table = {};
  const rows = [];
  for (const f of files) {
    const x = JSON.parse(readFileSync(f, 'utf8'));
    rows.push(...x.rows);
    for (const [name, t] of Object.entries(x.table)) { table[name] ??= {}; for (const k in t) table[name][k] = (table[name][k] || 0) + t[k]; }
  }
  print(table, rows);
}
