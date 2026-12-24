'use strict';
// 称号を、企画書7節の表から組み立てる（持ち主：qa）。実装の Dopa.member.titles は使わない。
//
// 出す順：○区の顔 → 雪将軍 → 雨将軍 → 記録破り → 万能 → 区間の称号（新しいもの）。
// ○区の顔＝同じ区間の区間賞を2年続けて（2つあれば、新しく取った区間が先）。
// 万能＝2つ以上の区間で区間賞。区間の称号は、新しく取った区間が先。

const SECTION_TITLES = ['号砲の一番槍', '大黒柱', '海風切り', '峠の特急', '朝駆けの疾風', 'つなぎの名人', '鉄の脚', '締めの鬼'];

// prizes：[{ year, section, isRecord, weather? }] → [{ key, label }]
function titlesOf(prizes) {
  const newest = prizes.slice().sort((a, b) => b.year - a.year);
  const sections = [...new Set(newest.map((p) => p.section))]; // 新しく取った区間が先
  const faces = prizes
    .filter((p) => prizes.some((q) => q.section === p.section && q.year === p.year - 1))
    .sort((a, b) => b.year - a.year);
  const out = [...new Set(faces.map((p) => p.section))].map((no) => ({ key: `face${no}`, label: `${no}区の顔` }));
  if (prizes.some((p) => p.weather === 'snow')) out.push({ key: 'snow', label: '雪将軍' });
  if (prizes.some((p) => p.weather === 'rain')) out.push({ key: 'rain', label: '雨将軍' });
  if (prizes.some((p) => p.isRecord)) out.push({ key: 'record', label: '記録破り' });
  if (sections.length >= 2) out.push({ key: 'all', label: '万能' });
  return out.concat(sections.map((no) => ({ key: `section${no}`, label: SECTION_TITLES[no - 1] })));
}

module.exports = { titlesOf, SECTION_TITLES };
