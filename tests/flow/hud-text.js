// 上の帯の文字（docs/decisions.md D-074、docs/api.md 11.7節）：「○年目（最長10年）」と、今年の見通し。
// 見通しは view.stake の3通り（stake の中身は contract-spec.test.js が数え直して確かめる）。勧誘・練習・予選会（結果が出るまで）で、最後の年でないとき。
// 免除の年は「シード権あり」。勧誘の画面の「・来年も続投」は決定記録にない足し言葉だが、免除の年は予選会がなく落ちないので、うそではない。大会の結果が出たあとは出さない（D-021）
'use strict';

const SEASONS = { spring: '春', summer: '夏', autumn: '秋', winter: '12月', newyear: '正月' };
const OUTLOOK = { free: '予選会に落ちても続投', spare: '落ちたら評判を20使って続投', must: '予選会に落ちたら解任' };
const YEARS = 10;

function outlook(view) {
  const last = view.year === YEARS;
  if (view.result) return '';
  if (view.exempt) return 'シード権あり' + (view.phase === 'recruit' && !last ? '・来年も続投' : '');
  if (last || !view.stake || !(view.recruit || view.train || (view.qualifier && !view.qualifier.done))) return '';
  return OUTLOOK[view.stake.key];
}

function hudText(view, season) {
  return `${view.school.name}${season || SEASONS[view.season]}${view.year}年目（最長${YEARS}年）${outlook(view)}`;
}

module.exports = { hudText, OUTLOOK };
