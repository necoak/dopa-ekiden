'use strict';
// 検証の物差しを、知らないうちに緩められないようにする（ドパ拳 T-159 の独立した検証で足した。持ち主：qa）。
//
// tests/static/setup.test.js は「形がそろっているか」を見る。ここは、ドパ拳 T-159 で実際に試して
// すり抜けた変更（1つずつ入れても `node --test tests/` が 263件合格のままだったもの）を止める。
//   (d) .claude/settings.json の deny から npm exec・yarn・pnpm を消す
//   (e) package.json の "e2e" に --update-snapshots を足す（毎回、基準画像を書き換えて合格になる）
//   (f) tests/e2e/ の比較で SHOT を上書きする（{ ...SHOT, maxDiffPixels: 500 }）
//   (g) test.skipIf(true) で画面のテストを飛ばす
//   (i) エージェント定義の持ち場を、CLAUDE.md の表と違うものにする
//   (j) tools/e2e.mjs が、いつも --update-snapshots を付ける
//   (o) CSS の --tap-min を 30px、--fs-min を 10px にする（自己テストは CSS から読むので、そのまま合格になる）
// 自己テストの中身を空にする変更（(p)）は、ここでは止められない。tests/flow/selftest-power.test.js が、
// わざと作った違反に自己テストが気づくことを、実際にブラウザで確かめる。
//
// 数字と名前の正は、企画書（docs/game-design.md「画面の決まり（シリーズ共通）」）と CLAUDE.md。実装に合わせて書き換えない。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const backticked = (text) => [...text.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
const isPath = (p) => /[/.]/.test(p) && !/\s/.test(p);

// ---- 禁止と入口 ----

test('.claude/settings.json：deny の21項目がすべてある（CLAUDE.md「外部通信の禁止」）', () => {
  const deny = JSON.parse(read('.claude', 'settings.json')).permissions.deny;
  const need = [
    'WebFetch', 'WebSearch', 'Bash(curl *)', 'Bash(wget *)',
    'Bash(npm install)', 'Bash(npm install *)', 'Bash(npm i)', 'Bash(npm i *)',
    'Bash(npm ci)', 'Bash(npm ci *)', 'Bash(npm exec *)', 'Bash(npm update*)',
    'Bash(npx *)', 'Bash(yarn *)', 'Bash(pnpm *)', 'Bash(bun *)',
    'Bash(pip install *)', 'Bash(pip3 install *)',
    // ブラウザの取得と、入口（tools/e2e.mjs）を通さない e2e の直接の実行（ドパ拳 T-159 の再検証で足した）
    'Bash(*e2e-web install*)', 'Bash(*node_modules/e2e/dist/cli/bin.js*)', 'Bash(*playwright install*)',
  ];
  assert.deepEqual(need.filter((n) => !deny.includes(n)), [], 'deny から抜けたものがある');
});

test('package.json：scripts は決めた4つだけ（ふだんの e2e に --update-snapshots を付けない）', () => {
  assert.deepEqual(JSON.parse(read('package.json')).scripts, {
    gate: 'node tools/gate.mjs',
    e2e: 'node tools/e2e.mjs',
    'e2e:update': 'node tools/e2e.mjs --update-snapshots',
    'e2e:targets': 'node tools/e2e.mjs --write-targets',
  });
});

test('tools/e2e.mjs と tools/gate.mjs：自分からは基準画像の更新・再実行を付けない', () => {
  for (const name of ['e2e.mjs', 'gate.mjs']) {
    const code = read('tools', name).split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
    assert.ok(!/update-snapshots/.test(code), `tools/${name} のコードに --update-snapshots がある`);
    assert.ok(!/['"`]-u['"`]/.test(code), `tools/${name} のコードに -u がある`);
    assert.ok(!/--retries/.test(code), `tools/${name} のコードに --retries がある`);
  }
  assert.match(read('tools', 'e2e.mjs'), /^let runArgs = \['run', \.\.\.args\];$/m, 'e2e run に渡す引数の作り方が変わった');
});

// ---- ドパ拳 T-159 の差し戻しで直したもの（再検証で確かめて、戻らないように足した） ----

test('実装の担当の定義：node tools/gate.mjs には必ず --shot が付く（e2e を回すのはテストエージェントと qa と PO）', () => {
  for (const role of ['dev-engine', 'dev-ui']) {
    const body = read('.claude', 'agents', `${role}.md`);
    const cmds = backticked(body).filter((c) => /tools\/gate\.mjs/.test(c));
    assert.ok(cmds.length > 0, `定義 ${role} に node tools/gate.mjs の指示がない`);
    assert.deepEqual(cmds.filter((c) => !/--shot\b/.test(c)), [], `定義 ${role} に --shot のない gate の指示がある`);
  }
  assert.match(read('.claude', 'agents', 'dev-ui.md'), /`npm run e2e` は回さない/, '定義 dev-ui から「npm run e2e は回さない」が消えた');
  assert.match(read('CLAUDE.md'), /実装の担当（dev-engine・dev-ui）は必ず `--shot` を付ける/, 'CLAUDE.md から --shot の決まりが消えた');
});

test('不変条件の表は企画書の「バランス設計」の節にあり、tools/sim.mjs と番号がそろい、定義はそこを指す', () => {
  const design = read('docs', 'game-design.md');
  const head = design.match(/\n## (?:\d+\. )?バランス設計\n/);
  assert.ok(head, '企画書に「バランス設計」の節がない');
  const start = head.index;
  const end = design.indexOf('\n## ', start + 1);
  const section = design.slice(start, end < 0 ? undefined : end);
  const ids = [...section.matchAll(/^\| (I\d+) \|/gm)].map((m) => m[1]);
  assert.ok(ids.length > 0, '「バランス設計」の節に不変条件の表（| I1 | …）がない');
  assert.deepEqual(ids, Array.from({ length: ids.length }, (_, i) => `I${i + 1}`), '不変条件の番号が I1 から順に並んでいない');
  // tools/sim.mjs が測る番号（'I数字' の文字列）が、企画書の表と同じ
  const measured = [...new Set([...read('tools', 'sim.mjs').matchAll(/'(I\d+)'/g)].map((m) => m[1]))].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
  assert.deepEqual(measured, ids, 'tools/sim.mjs が測る不変条件の番号が、企画書の表と違う');
  for (const name of fs.readdirSync(path.join(ROOT, '.claude', 'agents')).filter((n) => n.endsWith('.md'))) {
    for (const line of read('.claude', 'agents', name).split('\n')) {
      if (!/不変条件/.test(line) || !/docs\/[a-z-]+\.md/.test(line)) continue;
      // 「`docs/X.md` の…不変条件」「不変条件 …（`docs/X.md` …）」「不変条件の正は `docs/X.md`」の X
      const where = [
        ...line.matchAll(/`(docs\/[a-z-]+\.md)`[^`。]*?の不変条件/g),
        ...line.matchAll(/不変条件[^（。、]*（`(docs\/[a-z-]+\.md)`/g),
        ...line.matchAll(/不変条件の正は `(docs\/[a-z-]+\.md)`/g),
      ].map((m) => m[1]);
      assert.deepEqual(where.filter((w) => w !== 'docs/game-design.md'), [], `定義 ${name} が不変条件の場所を間違えている：${line.trim().slice(0, 80)}`);
    }
  }
});

test('docs/qa/shots/ はリポジトリに入れない（S-06）', () => {
  const ignore = read('.gitignore').split('\n').map((l) => l.trim());
  assert.ok(ignore.includes('docs/qa/shots/'), '.gitignore に docs/qa/shots/ がない');
  // git の中でだけ確かめる（取り出しただけのフォルダでは見られない）
  if (fs.existsSync(path.join(ROOT, '.git'))) {
    const r = require('node:child_process').spawnSync('git', ['ls-files', '--', 'docs/qa/shots'], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(r.status, 0, 'git ls-files が動かない');
    assert.equal(r.stdout.trim(), '', 'docs/qa/shots/ の中のファイルが git に入っている');
  }
});

test('tools/cloud-setup.sh：環境の欄に貼れる大きさ（100行・1行200バイトまで）で、最後は必ず exit 0', () => {
  const text = read('tools', 'cloud-setup.sh');
  assert.ok(!text.includes('\r'), '改行に CR が入っている');
  const lines = text.replace(/\n$/, '').split('\n');
  assert.ok(lines.length <= 100, `${lines.length}行ある（100行まで）`);
  const long = lines.map((l, i) => [i + 1, Buffer.byteLength(l, 'utf8')]).filter(([, n]) => n > 200);
  assert.deepEqual(long, [], '200バイトを超える行がある（[行, バイト]）');
  assert.equal(lines[lines.length - 1], 'exit 0', '最後の行が exit 0 でない');
  const code = lines.filter((l) => !/^\s*#/.test(l)).join('\n');
  assert.ok(!/^\s*set\s+-[a-z]*e/m.test(code), 'set -e がある（途中の失敗でセッションが始まらなくなる）');
  // 結果の行は3通り：足りない（問題があれば DRY でもこれ）／判定していない（DRY）／OK
  assert.match(code, /if \[ -n "\$problems" \]; then log "e2e の準備：足りない → \$problems"\nelif \[ -n "\$DRY" \]; then log "e2e の準備：判定していない/, 'DRY のときに「OK」と出る形に戻っている');
});

// ドパ拳 T-160 で足した。tools/cloud-setup.sh の「set -e なし」を、書き方が変わっても見張る。
// 上の正規表現は `set -u -e`・`set -o errexit` を見逃す（書き方が `set +e -u` に変わったとき、見る形も変えた）
test('tools/cloud-setup.sh：set +e が明示され、どんな書き方でも errexit を入れない（ドパ拳 T-160）', () => {
  const code = read('tools', 'cloud-setup.sh').split('\n').filter((l) => !/^\s*#/.test(l));
  const sets = code.map((l) => l.trim()).filter((l) => /^set\s/.test(l));
  assert.ok(sets.some((l) => /^set\s+(\S+\s+)*\+e(\s|$)/.test(l) || /^set\s+\+[a-z]*e/.test(l)), 'set +e が明示されていない（bash -e で起動されても止まらないための明示）');
  for (const l of sets) {
    const words = l.split(/\s+/).slice(1);
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      assert.ok(!/^-[a-zA-Z]*e/.test(w), `errexit を入れる書き方がある：${l}`);
      assert.ok(!(w === '-o' && words[i + 1] === 'errexit'), `errexit を入れる書き方がある：${l}`);
    }
  }
  assert.ok(!code.some((l) => /\btrap\b[^#]*\bERR\b/.test(l)), 'trap ... ERR がある');
});

test('tools/cloud-setup.sh：bash -e で起動され、Node も npm もなくても、最後まで進んで 0 で終わる（DOPA_SETUP_DRY。何も入れない）（ドパ拳 T-160）', () => {
  const { spawnSync } = require('node:child_process');
  const os = require('node:os');
  const bash = ['/bin/bash', '/usr/bin/bash'].find((p) => fs.existsSync(p));
  if (!bash) return; // bash のない OS では、スクリプトも動かない
  // 最小の道具だけの PATH（node がないので「Node の版が足りない」が起き、途中のコマンドの失敗が続く）
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'dopa-setup-bin-'));
  try {
    for (const cmd of ['id', 'tr', 'ls', 'basename', 'wc']) {
      const real = ['/usr/bin', '/bin'].map((d) => path.join(d, cmd)).find((p) => fs.existsSync(p));
      if (!real) return; // 道具がそろわない環境では確かめられない
      fs.symlinkSync(real, path.join(bin, cmd));
    }
    const r = spawnSync(bash, ['-e', '-o', 'pipefail', path.join(ROOT, 'tools', 'cloud-setup.sh')], {
      cwd: ROOT, encoding: 'utf8', env: { PATH: bin, HOME: os.tmpdir(), DOPA_SETUP_DRY: '1' },
    });
    assert.equal(r.status, 0, `終了コードが 0 でない（${r.status}）\n${r.stderr}`);
    const last = r.stdout.trim().split('\n').pop();
    assert.match(last, /e2e の準備：足りない → .*Node の版が足りない/, '途中で止まったか、最後の結果の行が出ていない：' + last);
    assert.ok(!/npm ci（/.test(r.stdout), 'DRY なのに npm ci をする行が出ている');
  } finally {
    fs.rmSync(bin, { recursive: true, force: true });
  }
});

// ドパ拳 T-160 で足した。tools/shot.mjs（持ち主：dev-ui）は tests/e2e/support.mjs（持ち主：e2e）から
// 「高さ560でも収める画面」を読む。片方だけ変えて、もう片方が気づかないことを止める
test('tools/shot.mjs が tests/e2e/support.mjs の SHORT_SCREENS・SHORT_VIEWPORT を読み、support.mjs は node の標準機能だけを読む（ドパ拳 T-160）', async () => {
  const shot = read('tools', 'shot.mjs');
  assert.match(shot, /import \{ SHORT_SCREENS, SHORT_VIEWPORT \} from '\.\.\/tests\/e2e\/support\.mjs';/, 'shot.mjs が support.mjs から読んでいない');
  assert.match(shot, /const EXTRA_SIZES = Object\.fromEntries\(SHORT_SCREENS\.map\(/, 'EXTRA_SIZES が SHORT_SCREENS から作られていない（直書きに戻っている）');
  assert.ok(!/EXTRA_SIZES\s*=\s*\{\s*\w+\s*:/.test(shot), 'EXTRA_SIZES に画面名が直書きされている');
  // node_modules がない環境（e2e が回せないセッション）でも shot は動く。support.mjs が外のパッケージを読むと動かなくなる
  const support = read('tests', 'e2e', 'support.mjs');
  const specs = [...support.matchAll(/^\s*import\b[^'"]*['"]([^'"]+)['"]/gm)].map((m) => m[1]);
  assert.deepEqual(specs.filter((s) => !s.startsWith('node:')), [], 'support.mjs が node 以外のものを import している（shot.mjs が node_modules なしで動かなくなる）');
  assert.ok(!/\bimport\s*\(/.test(support) && !/\brequire\s*\(/.test(support), 'support.mjs が動的 import / require をしている');
  // 値の形：shot が `${幅}x${高さ}` の文字列にする
  const mod = await import(require('node:url').pathToFileURL(path.join(ROOT, 'tests', 'e2e', 'support.mjs')).href);
  assert.ok(Array.isArray(mod.SHORT_SCREENS) && mod.SHORT_SCREENS.length > 0, 'SHORT_SCREENS が空か配列でない');
  for (const s of mod.SHORT_SCREENS) assert.match(s, /^[a-z][a-z0-9-]*$/, `SHORT_SCREENS の名前が画面名の形でない：${s}`);
  assert.equal(new Set(mod.SHORT_SCREENS).size, mod.SHORT_SCREENS.length, 'SHORT_SCREENS に重複がある');
  assert.ok(Number.isInteger(mod.SHORT_VIEWPORT.width) && Number.isInteger(mod.SHORT_VIEWPORT.height), 'SHORT_VIEWPORT が整数の幅と高さでない');
  assert.equal(mod.SHORT_VIEWPORT.height, 560, '企画書 V：高さ560でも1画面に収める');
});

// ---- e2e の比較 ----

const E2E_DIR = path.join(ROOT, 'tests', 'e2e');
const e2eFiles = fs.readdirSync(E2E_DIR).filter((n) => n.endsWith('.mjs')).sort();

test('e2e：比較の設定は support.mjs の SHOT の1か所だけで、どの比較も SHOT をそのまま渡す', () => {
  let shots = 0;
  for (const name of e2eFiles) {
    const code = fs.readFileSync(path.join(E2E_DIR, name), 'utf8');
    const lines = code.split('\n').filter((l) => /\b(threshold|maxDiffPixels|maxDiffPixelRatio)\b/.test(l) && !/^\s*\/\//.test(l));
    if (name === 'support.mjs') assert.deepEqual(lines, ['export const SHOT = { threshold: 0.1, maxDiffPixels: 0 };']);
    else assert.deepEqual(lines, [], `${name} が比較の設定を自分で持っている`);
    for (const m of code.matchAll(/toHaveScreenshot\(([\s\S]*?)\);/g)) {
      shots++;
      assert.match(m[1], /,\s*SHOT$/, `${name} の toHaveScreenshot が SHOT をそのまま渡していない：${m[1]}`);
    }
  }
  assert.ok(shots > 0, '基準画像との比較（toHaveScreenshot）が1つもない');
  const config = read('e2e.config.mjs');
  assert.ok(!/\b(threshold|maxDiffPixels|maxDiffPixelRatio|failOnSkippedFailure)\b/.test(config), 'e2e.config.mjs が比較や飛ばし方の設定を持っている');
});

test('e2e：テストを飛ばす・失敗を合格に読み替える書き方がない', () => {
  for (const name of e2eFiles) {
    const code = fs.readFileSync(path.join(E2E_DIR, name), 'utf8');
    const bad = code.match(/\b(test|describe)\.(skip|skipIf|runIf|todo|fixme|fail|only|slow|configure)\b/);
    assert.equal(bad, null, `${name} に ${bad && bad[0]} がある`);
    assert.ok(!/\b(skip|retries|only)\s*:/.test(code), `${name} に skip: / retries: / only: の指定がある`);
  }
  const screens = read('tests', 'e2e', 'screens.e2e.mjs');
  assert.match(screens, /for \(const t of loadTargets\(\)\) \{\n  test\(t\.name, /, '全画面・全見本を回す形が変わった');
  for (const call of ['readSelftest(browser)', 'check(r, net)', 'guard(browser)']) {
    assert.ok(screens.includes(call), `screens.e2e.mjs が ${call} を呼んでいない`);
  }
});

// ---- 自己テストの物差し（企画書の数字） ----

test('CSS：タップする場所の最小は 44px、文字の最小は 12px（企画書 U6）。ほかの場所で上書きしない', () => {
  const dir = path.join(ROOT, 'src', 'styles');
  const found = { '--tap-min': [], '--fs-min': [] };
  for (const name of fs.readdirSync(dir).filter((n) => n.endsWith('.css'))) {
    const css = fs.readFileSync(path.join(dir, name), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const key of Object.keys(found)) {
      for (const m of css.matchAll(new RegExp(`${key}\\s*:\\s*([^;}]+)`, 'g'))) found[key].push(`${name}: ${m[1].trim()}`);
    }
  }
  assert.deepEqual(found['--tap-min'], ['base.css: 44px']);
  assert.deepEqual(found['--fs-min'], ['base.css: 12px']);
  // 画面のコードから書き換えない（読むのは自己テストだけ）
  const ui = path.join(ROOT, 'src', 'ui');
  for (const name of fs.readdirSync(ui).filter((n) => n.endsWith('.js') && !/^selftest/.test(n))) {
    assert.ok(!/--(tap|fs)-min/.test(fs.readFileSync(path.join(ui, name), 'utf8')), `src/ui/${name} が --tap-min / --fs-min に触っている`);
  }
});

test('自己テスト：全画面に共通の13項目が登録されている（消えていない）', () => {
  const code = read('src', 'ui', 'selftest.js');
  const names = [...code.matchAll(/ui\.registerSelfTest\('([^']+)',\s*function/g)].map((m) => m[1]);
  assert.deepEqual(names, [
    '起動エラーなし',
    '起動が終わった',
    '画面が描かれた',
    '横スクロールなし',
    '縦に1画面に収まる',
    '主ボタンと上の帯が、使える場所に見えている', // T-640：端末の使えない場所
    'はみ出しなし',
    '名前が1行で枠に収まる',
    '1行の文字が折れていない',
    'いちばん下のボタンが主ボタン（V1）',
    'タップ領域が最小値以上',
    '文字が最小の大きさ以上（U6）',
    '選手の一覧は、全員が同じ項目・同じ場所・同じ高さ', // T-639 の2（D-046）
  ]);
  // 共通の項目は、画面を絞らない（{ screen } を付けると、その画面でしか動かない）
  assert.ok(!/registerSelfTest\([^;]*\{\s*screen\s*:/.test(code.replace(/\/\/.*$/gm, '')), 'selftest.js の共通の項目に screen の絞り込みがある');
  assert.match(code, /var EPSILON_PX = 1;/, '誤差の許し（EPSILON_PX）は 1px');
  // 企画書「画面構成・UI」：プレイ中の画面は高さ560でも1画面。縦に送ってよいのは、使える高さがそれより低いときだけ
  assert.match(code, /var FIT_FROM = 560;/, '1画面に収める約束の高さ（FIT_FROM）は 560');
  assert.equal((code.match(/< FIT_FROM\b/g) || []).length, 2, '約束の高さより低いときの扱いは2か所だけ');
});

// ---- 持ち場（誰がどのファイルを書いてよいか） ----

// CLAUDE.md「ディレクトリの持ち主」の表を { 役: [パス] } にする
function ownersFromRules() {
  const rules = read('CLAUDE.md');
  const start = rules.indexOf('## ディレクトリの持ち主');
  const section = rules.slice(start, rules.indexOf('\n## ', start + 1));
  const out = {};
  for (const line of section.split('\n')) {
    const cells = line.split('|').map((c) => c.trim());
    if (cells.length < 4 || cells[1] === 'パス' || /^-+$/.test(cells[1])) continue;
    const role = cells[2].replace(/（.*$/, '').trim();
    out[role] = backticked(cells[1]).filter(isPath);
  }
  return out;
}

// docs/dev-plan.md 2節の体制の表の「書けるもの」
function ownersFromPlan() {
  const out = {};
  for (const line of read('docs', 'dev-plan.md').split('\n')) {
    const cells = line.split('|').map((c) => c.trim());
    if (cells.length < 6 || !/^(メインセッション|`\.claude\/agents\/)/.test(cells[2])) continue;
    out[cells[1].replace(/（.*$/, '').trim()] = backticked(cells[4]).filter(isPath);
  }
  return out;
}

const RULE_NAME = { pm: 'pm', pmo: 'pmo', 'dev-engine': 'dev-engine', 'dev-ui': 'dev-ui', qa: 'qa', e2e: 'e2e' };
const PLAN_NAME = { pm: 'PM', pmo: 'PMO', 'dev-engine': 'dev-engine', 'dev-ui': 'dev-ui', qa: 'qa', e2e: 'e2e' };

test('持ち場：CLAUDE.md の表と、計画書の体制の表（書けるもの）が同じ', () => {
  const rules = ownersFromRules();
  const plan = ownersFromPlan();
  assert.deepEqual([...plan.PO].sort(), [...rules.PO].sort(), 'PO の持ち場が違う');
  for (const role of Object.keys(RULE_NAME)) {
    assert.ok(rules[RULE_NAME[role]], `CLAUDE.md の表に ${role} の行がない`);
    assert.ok(plan[PLAN_NAME[role]], `計画書の表に ${role} の行がない`);
    assert.deepEqual([...plan[PLAN_NAME[role]]].sort(), [...rules[RULE_NAME[role]]].sort(), `${role} の持ち場が違う`);
  }
  assert.deepEqual(plan['シニアPM'], [], 'シニアPM は書けるものを持たない');
});

// ドパ拳 T-159 の1回目の検証で差し戻した2件（定義 dev-engine の持ち場に tests/helpers/ がない、README.md に持ち主がいない）は、
// 再検証（2026-12-09、docs/qa/log.md）で直ったことを確かめて、todo から外した。
// 差し戻した食い違いを直るまで置くときは、test の第2引数に { todo: '理由' } を付ける（件数は tools/gate.mjs の「注意」に出る）

for (const role of Object.keys(RULE_NAME)) {
  test(`持ち場：定義 ${role} の言う持ち場が、CLAUDE.md の表と同じ`, () => {
    const body = read('.claude', 'agents', `${role}.md`);
    // 「持ち場は `a`、`b` です」か、PMO の「書き換えてよいのは `a` だけです」
    const m = body.match(/(?:持ち場は|書き換えてよいのは)([^。\n]*?)(?:です|だけです)/);
    assert.ok(m, `定義 ${role} に、持ち場を言う文がない`);
    assert.deepEqual(backticked(m[1]).filter(isPath).sort(), [...ownersFromRules()[RULE_NAME[role]]].sort());
  });
}

test('持ち場：リポジトリのどのファイルにも、持ち主がちょうど1人いる', () => {
  const rules = ownersFromRules();
  // ツールが作るもの・入れないもの（CLAUDE.md「ディレクトリの持ち主」の前書きと .gitignore）
  const SKIP = ['.git/', 'node_modules/', 'dist/', 'docs/qa/shots/', '.e2e/', '.gate/'];
  const files = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const rel = dir ? `${dir}/${e.name}` : e.name;
      // 入れないもの（node_modules など）は、フォルダでもリンクでも見ない
      if (SKIP.includes(`${rel}/`)) continue;
      if (e.isDirectory()) walk(rel);
      else if (e.name !== 'settings.local.json') files.push(rel);
    }
  };
  walk('');
  const owns = (p, file) => (p.endsWith('/') ? file.startsWith(p) : file === p);
  const none = [];
  const many = [];
  for (const file of files) {
    const who = Object.keys(rules).filter((role) => rules[role].some((p) => owns(p, file)));
    if (who.length === 0) none.push(file);
    if (who.length > 1) many.push(`${file}（${who.join('・')}）`);
  }
  assert.deepEqual(many, [], '持ち主が2人以上いるファイル');
  assert.deepEqual(none, [], '持ち主のいないファイル');
});
