'use strict';
// 体制の整合（S-03）。エージェント定義・権限設定・package.json・ルールの文書が食い違っていないことを確かめる。
// 文書と定義は別々に書き換えられるので、放っておくと「定義にいる役が CLAUDE.md にいない」
// 「禁止したはずのコマンドが設定から抜けた」が起きる。持ち主：qa。
//
// ここで見るのは形だけ。定義の文章の中身（指示として良いか）は見ない。

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const exists = (...p) => fs.existsSync(path.join(ROOT, ...p));
// ゲームの名前（template.json。tools/init-game.mjs が新しいゲームの名前に書き換える）
const GAME = JSON.parse(read('template.json')).game.name;

// 役と、その定義に要る決まり。writes：書いてよい役か（false は読むだけ）
const ROLES = {
  pm: { model: 'opus', effort: 'high' },
  'senior-pm': { model: 'fable', effort: 'xhigh', readOnly: true },
  pmo: { model: 'sonnet', effort: 'low' },
  'dev-engine': { model: 'opus', effort: 'high' },
  'dev-ui': { model: 'opus', effort: 'medium' },
  qa: { model: 'sonnet', effort: 'high' },
  e2e: { model: 'opus', effort: 'medium' },
};

// 定義の先頭（--- で挟んだ部分）を読む。値は1行の文字列だけを使っている
function frontmatter(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n/);
  assert.ok(m, '先頭に --- で挟んだ設定がない');
  const out = {};
  for (const line of m[1].split('\n')) {
    const i = line.indexOf(':');
    if (i > 0) out[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return { meta: out, body: text.slice(m[0].length) };
}

const agentFiles = fs.readdirSync(path.join(ROOT, '.claude', 'agents')).filter((n) => n.endsWith('.md')).sort();

test('エージェント定義は、決めた7役がちょうどある', () => {
  assert.deepEqual(agentFiles, Object.keys(ROLES).map((n) => `${n}.md`).sort());
});

for (const [name, want] of Object.entries(ROLES)) {
  test(`定義 ${name}：名前・モデル・エフォートが計画書の表と合う`, () => {
    const { meta, body } = frontmatter(read('.claude', 'agents', `${name}.md`));
    assert.equal(meta.name, name, 'name がファイル名と違う');
    assert.equal(meta.model, want.model);
    assert.equal(meta.effort, want.effort);
    assert.ok(meta.description && meta.description.includes(GAME), `description に「${GAME}」がない（どのプロジェクトの役か分からない）`);
    assert.ok(!/ドパ球の|ドパ球開発|ドパ拳の|ドパ拳開発/.test(meta.description), 'description がほかのゲームのままになっている');
    assert.ok(body.includes(GAME), `本文に「${GAME}」がない`);
  });

  test(`定義 ${name}：外へ通信する道具と、エージェントの起動を持たない`, () => {
    const { meta } = frontmatter(read('.claude', 'agents', `${name}.md`));
    if (want.readOnly) {
      // 読むだけの役は、使える道具を並べる形（tools）。書く道具と通信の道具が入っていないこと
      const tools = (meta.tools || '').split(',').map((s) => s.trim());
      assert.ok(tools.length > 0 && tools[0], 'tools がない');
      for (const bad of ['Edit', 'Write', 'NotebookEdit', 'WebFetch', 'WebSearch', 'Agent']) {
        assert.ok(!tools.includes(bad), `tools に ${bad} が入っている`);
      }
      return;
    }
    const denied = (meta.disallowedTools || '').split(',').map((s) => s.trim());
    // サブエージェントは、さらにサブエージェントを起動できない（S-02）。起動は PO だけ
    for (const need of ['WebFetch', 'WebSearch', 'Agent']) {
      assert.ok(denied.includes(need), `disallowedTools に ${need} がない`);
    }
  });
}

test('CLAUDE.md と計画書に、7役すべてが出てくる', () => {
  const rules = read('CLAUDE.md');
  const plan = read('docs', 'dev-plan.md');
  for (const name of Object.keys(ROLES)) {
    const word = name === 'senior-pm' ? 'senior-pm' : name;
    assert.ok(rules.includes(`\`${word}\``) || rules.includes(` ${word} `) || rules.includes(`| ${word} |`), `CLAUDE.md に ${name} がない`);
    assert.ok(plan.includes(`.claude/agents/${name}.md`), `docs/dev-plan.md の体制の表に ${name} がない`);
  }
});

test('計画書のモデルとエフォートの表が、定義と同じ', () => {
  const plan = read('docs', 'dev-plan.md');
  const label = { pm: 'PM', 'senior-pm': 'シニアPM', pmo: 'PMO', 'dev-engine': 'dev-engine', 'dev-ui': 'dev-ui', qa: 'qa', e2e: 'e2e（テストエージェント）' };
  const modelName = { opus: 'Opus', sonnet: 'Sonnet', fable: 'Fable' };
  for (const [name, want] of Object.entries(ROLES)) {
    const row = plan.split('\n').find((l) => l.startsWith(`| ${label[name]} | `) && /\| (low|medium|high|xhigh) \|/.test(l));
    assert.ok(row, `モデルとエフォートの表に ${label[name]} の行がない`);
    const cells = row.split('|').map((c) => c.trim());
    assert.ok(cells[2].startsWith(modelName[want.model]), `${name} のモデルが表では ${cells[2]}、定義では ${want.model}`);
    assert.equal(cells[3], want.effort, `${name} のエフォートが表と定義で違う`);
  }
});

test('持ち場の表にあるパスが実在する（CLAUDE.md「ディレクトリの持ち主」）', () => {
  const rules = read('CLAUDE.md');
  const start = rules.indexOf('## ディレクトリの持ち主');
  const end = rules.indexOf('\n## ', start + 1);
  const section = rules.slice(start, end);
  const paths = [...section.matchAll(/`([^`]+)`/g)].map((m) => m[1]).filter((p) => /[/.]/.test(p) && !p.startsWith('dist') && !p.startsWith('docs/qa/shots'));
  assert.ok(paths.length >= 20, `持ち場の表のパスが少なすぎる（${paths.length}）`);
  for (const p of paths) assert.ok(exists(p.replace(/\/$/, '')), `持ち場の表の ${p} がない`);
});

test('.claude/settings.json：外へ通信するコマンドとパッケージの取得を禁止している', () => {
  const settings = JSON.parse(read('.claude', 'settings.json'));
  const deny = settings.permissions.deny;
  for (const need of [
    'WebFetch', 'WebSearch', 'Bash(curl *)', 'Bash(wget *)',
    'Bash(npm install)', 'Bash(npm install *)', 'Bash(npm i)', 'Bash(npm i *)',
    'Bash(npm ci)', 'Bash(npm ci *)', 'Bash(npx *)', 'Bash(pip install *)',
  ]) {
    assert.ok(deny.includes(need), `deny に ${need} がない`);
  }
  // 許可は、決まったゲートのコマンドと、読むだけの git に限る
  for (const a of settings.permissions.allow || []) {
    assert.match(a, /^Bash\((node tools\/[a-z0-9]+\.mjs\*|node --test \*|npm run (gate|e2e)\*|git (status|diff|log|rev-parse)\*)\)$/, `allow の ${a} は想定の外`);
  }
});

test('package.json：外部パッケージは e2e のテスト専用の2つだけで、版を固定している（S-01）', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.private, true);
  assert.equal(pkg.dependencies, undefined, 'dependencies を持たない（ゲーム本体は外部パッケージを使わない）');
  assert.deepEqual(Object.keys(pkg.devDependencies).sort(), ['@e2e-dev/web', 'e2e']);
  for (const [name, version] of Object.entries(pkg.devDependencies)) {
    assert.match(version, /^\d+\.\d+\.\d+$/, `${name} の版が固定されていない（${version}）`);
  }
  const lock = JSON.parse(read('package-lock.json'));
  assert.equal(lock.name, pkg.name);
  assert.deepEqual(lock.packages[''].devDependencies, pkg.devDependencies, 'package-lock.json が package.json と違う');
  for (const script of Object.values(pkg.scripts)) {
    assert.match(script, /^node tools\/[a-z0-9]+\.mjs( --[a-z-]+)*$/, `scripts は tools/ の道具を node で呼ぶだけにする（${script}）`);
  }
});

test('.gitignore：node_modules・e2e の記録・検査用の1枚・ほかの OS の基準画像を入れない', () => {
  const ignore = read('.gitignore').split('\n').map((l) => l.trim());
  for (const need of ['node_modules/', '.e2e/', 'dist/index.test.html', 'tests/e2e/**/*-win32.png', 'tests/e2e/**/*-darwin.png']) {
    assert.ok(ignore.includes(need), `.gitignore に ${need} がない`);
  }
});

test('e2e：設定の環境の名前が「ブラウザ名-幅x高さ」で、幅320・360・390 と WebKit がある', () => {
  const config = read('e2e.config.mjs');
  const names = [...config.matchAll(/name: '([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(names, ['chromium-390x844', 'chromium-360x640', 'chromium-320x568', 'webkit-390x844']);
  assert.match(config, /retries: 0/, 'retries は 0（落ちたら再実行で済ませない）');
  for (const name of names) assert.match(name, /^(chromium|webkit)-\d+x\d+$/);
});

test('e2e：比較を緩めていない（しきい値0.1・許容0画素、塗りつぶしなし、飛ばすテストなし）', () => {
  const support = read('tests', 'e2e', 'support.mjs');
  assert.match(support, /export const SHOT = \{ threshold: 0\.1, maxDiffPixels: 0 \};/);
  assert.match(support, /export const PAGE = 'index\.test\.html';/, '開くのは自己テスト入りの検査用の1枚');
  const dir = path.join(ROOT, 'tests', 'e2e');
  for (const name of fs.readdirSync(dir).filter((n) => n.endsWith('.mjs'))) {
    const code = fs.readFileSync(path.join(dir, name), 'utf8');
    assert.ok(!/\bmask\s*:/.test(code), `${name} に塗りつぶし（mask）がある`);
    assert.ok(!/maxDiffPixelRatio/.test(code), `${name} に maxDiffPixelRatio がある`);
    assert.ok(!/\btest\.(skip|fixme|only)\b/.test(code), `${name} に test.skip / fixme / only がある`);
    assert.ok(!/\bagent\.(act|assert)\b/.test(code), `${name} が e2e の AI の機能を使っている`);
  }
});

// 本番の1枚（dist/index.html）を開いてよいのは release.e2e.mjs だけ（T-502 の2）。ほかのテストは自己テスト入りの検査用を開く。
// app.open('index.html') の形だけを見ると、定数に入れて開けばすり抜けるので、コメントを除いたコードの文字列そのものを見る
test('e2e：本番の1枚（index.html）を開くのは release.e2e.mjs だけ', () => {
  const dir = path.join(ROOT, 'tests', 'e2e');
  const RELEASE_TEST = 'release.e2e.mjs';
  const bare = (name) => fs.readFileSync(path.join(dir, name), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
  const literal = /['"`](?:[^'"`\n]*\/)?index\.html(?![\w.])/;
  const names = fs.readdirSync(dir).filter((n) => n.endsWith('.mjs'));
  assert.deepEqual(names.filter((n) => n !== RELEASE_TEST && literal.test(bare(n))), [], '本番の1枚の名前を持つファイルがある');
  // 例外のファイル：開くのは定数 RELEASE だけ。連打よけを切らない（本番の1枚は、そのままの速さで遊ぶ）
  const code = bare(RELEASE_TEST);
  assert.match(code, /^const RELEASE = 'index\.html';$/m);
  const opens = [...code.matchAll(/app\.open\(\s*([^),+\s]+)/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(opens)], ['RELEASE'], 'release.e2e.mjs が本番の1枚のほかを開いている');
  assert.ok(!/noTapGuard|tapGuard\.ms\s*=/.test(code), 'release.e2e.mjs が連打よけを切っている');
});

// 基準画像が「ない」ことは e2e 自身が落として知らせる（e2e が回せないセッションでは作れないので、ここでは見ない）。
// ここで見るのは、どのセッションでも直せるほう：一覧から消えた画面の基準画像が残っていないこと
test('e2e：基準画像に、撮る対象の一覧（targets.json）にない画面のものが残っていない', () => {
  const targets = JSON.parse(read('tests', 'e2e', 'targets.json'));
  assert.ok(targets.length > 0, 'targets.json が空');
  const names = new Set(targets.map((t) => (t.preset ? `${t.screen}-${t.preset}` : t.screen)));
  const snap = path.join(ROOT, 'tests', 'e2e', 'screens.e2e.mjs-snapshots');
  const have = fs.existsSync(snap) ? fs.readdirSync(snap) : [];
  const orphans = have.filter((file) => {
    const m = file.match(/^(.+?)(-\d+x\d+)?-(chromium|webkit)-\d+x\d+-linux\.png$/);
    return !m || !names.has(m[1]);
  });
  assert.deepEqual(orphans, [], '一覧にない画面の基準画像が残っている。テストエージェントが消す');
});
