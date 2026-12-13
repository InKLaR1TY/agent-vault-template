'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const ENGINE_SRC = path.join(ROOT, 'engine');

function machine(root, name) {
  const dir = path.join(root, name);
  const home = path.join(dir, 'home');
  fs.mkdirSync(home, { recursive: true });
  const m = { dir, home, vault: path.join(dir, 'vault'), engine: path.join(dir, 'engine') };
  m.env = { ...process.env, AGENT_VAULT_GH: 'none', AGENT_VAULT_TESTING: '1', USERPROFILE: home, HOME: home, AGENT_VAULT_HOME: m.engine, AGENT_VAULT_NO_NETWORK: '1', GIT_TERMINAL_PROMPT: '0' };
  delete m.env.AGENT_VAULT_DELEGATED;
  m.install = (...args) => spawnSync(process.execPath, [path.join(ROOT, 'install.js'), '--vault', m.vault, '--engine', m.engine, ...args], { encoding: 'utf8', env: m.env });
  m.vj = (args, input) => spawnSync(process.execPath, [path.join(m.engine, 'vault.js'), ...args], { encoding: 'utf8', env: m.env, input, cwd: dir });
  m.git = (cwd, ...args) => spawnSync('git', ['-C', cwd, '-c', 'user.name=t', '-c', 'user.email=t@localhost', ...args], { encoding: 'utf8', env: m.env });
  return m;
}

function sandbox() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'av-inbox-'));
  const m = machine(root, 'a');
  fs.mkdirSync(m.engine, { recursive: true });
  fs.mkdirSync(path.join(m.vault, 'me'), { recursive: true });
  fs.mkdirSync(path.join(m.vault, '_system'), { recursive: true });
  for (const f of fs.readdirSync(ENGINE_SRC).filter((n) => n.endsWith('.js'))) fs.copyFileSync(path.join(ENGINE_SRC, f), path.join(m.engine, f));
  fs.writeFileSync(path.join(m.engine, 'config.json'), JSON.stringify({ vault: m.vault }));
  fs.writeFileSync(path.join(m.vault, 'me', 'profile.md'), '# Profile\n- clean\n');
  return { root, m, vault: m.vault, run: m.vj };
}

function item(vault, id, o = {}) {
  const dir = path.join(vault, 'inbox', 'phone', id);
  fs.mkdirSync(dir, { recursive: true });
  const fm = ['---', `id: ${id}`, 'created: 2026-01-02T03:04:05+03:00', `type: ${o.type || 'note'}`, `tags: [${(o.tags || ['idea']).join(', ')}]`, `new_tags: [${(o.newTags || []).join(', ')}]`, 'device: test-phone', 'lang: ru', '---'];
  fs.writeFileSync(path.join(dir, 'item.md'), fm.join('\n') + '\n' + (o.body === undefined ? 'Buy a new notebook' : o.body) + '\n');
  for (const [n, size] of Object.entries(o.files || {})) fs.writeFileSync(path.join(dir, n), Buffer.alloc(size, 1));
  return dir;
}

const unpath = (t) => t.replace(/\r/g, '').replace(/[^"\n]*vault\.js/g, 'VJ');

const A = '20260102-030405-ab12';
const B = '20260102-040506-cd34';

test('inbox lists, shows and removes items', () => {
  const s = sandbox();
  try {
    item(s.vault, A, { tags: ['idea', 'vault'], newTags: ['coffee'], files: { 'photo-1.jpg': 2048 } });
    item(s.vault, B, { type: 'voice', tags: [], body: '', files: { 'voice.webm': 10 } });
    const l = s.run(['inbox']);
    assert.strictEqual(l.status, 0, l.stderr);
    assert.match(l.stdout, /2 pending/);
    assert.match(l.stdout, new RegExp(`${A}  note  #idea #vault new: coffee  \\d\\.\\d KB  Buy a new notebook`));
    assert.match(l.stdout, new RegExp(`${B}  voice`));
    const sh = s.run(['inbox', 'show', A]);
    assert.strictEqual(sh.status, 0, sh.stderr);
    assert.match(sh.stdout, /Buy a new notebook/);
    assert.match(sh.stdout, /photo-1\.jpg \(2\.0 KB\)/);
    const d = s.run(['inbox', 'done', A]);
    assert.strictEqual(d.status, 0, d.stderr);
    assert.ok(!fs.existsSync(path.join(s.vault, 'inbox', 'phone', A)));
    assert.ok(fs.existsSync(path.join(s.vault, 'inbox', 'phone', B)));
    assert.match(s.run(['inbox']).stdout, /1 pending/);
    assert.notStrictEqual(s.run(['inbox', 'done', A]).status, 0);
  } finally {
    fs.rmSync(s.root, { recursive: true, force: true });
  }
});

test('inbox tolerates a missing folder and malformed items', () => {
  const s = sandbox();
  try {
    const none = s.run(['inbox']);
    assert.strictEqual(none.status, 0, none.stderr);
    assert.match(none.stdout, /empty/);
    fs.mkdirSync(path.join(s.vault, 'inbox', 'phone', 'broken-one'), { recursive: true });
    const bare = path.join(s.vault, 'inbox', 'phone', 'no-frontmatter');
    fs.mkdirSync(bare, { recursive: true });
    fs.writeFileSync(path.join(bare, 'item.md'), 'just text without frontmatter\n');
    const l = s.run(['inbox']);
    assert.strictEqual(l.status, 0, l.stderr);
    assert.match(l.stdout, /broken-one.*malformed: no item\.md/);
    assert.match(l.stdout, /no-frontmatter.*malformed: no frontmatter.*just text/);
    assert.strictEqual(s.run(['inbox', 'show', 'broken-one']).status, 0);
  } finally {
    fs.rmSync(s.root, { recursive: true, force: true });
  }
});

test('inbox refuses ids that escape the inbox folder', () => {
  const s = sandbox();
  try {
    item(s.vault, A);
    const keep = path.join(s.vault, 'me');
    fs.mkdirSync(path.join(s.vault, 'inbox', 'sibling'), { recursive: true });
    for (const id of ['..', '../phone', '../sibling', '../../me', '.', 'a/b', 'a\\b', '.hidden', path.join(keep)]) {
      for (const sub of ['show', 'done']) {
        const r = s.run(['inbox', sub, id]);
        assert.notStrictEqual(r.status, 0, `${sub} ${id}`);
      }
    }
    assert.ok(fs.existsSync(keep));
    assert.ok(fs.existsSync(path.join(s.vault, 'inbox', 'sibling')));
    assert.ok(fs.existsSync(path.join(s.vault, 'inbox', 'phone', A)));
  } finally {
    fs.rmSync(s.root, { recursive: true, force: true });
  }
});

test('inbox never prints a line that looks like a secret', () => {
  const s = sandbox();
  try {
    const token = 'ghp_' + 'a1B2c3D4'.repeat(5);
    item(s.vault, A, { body: `${token}\nnormal line\n${'pass' + 'word'}: ${'Hunter2' + 'Hunter2'}\n-----${'BEGIN'} PRIVATE ${'KEY'}-----\nMIIEvQIBADANBgkqhkiG9w0B\n-----${'END'} PRIVATE ${'KEY'}-----\nlast line` });
    const l = s.run(['inbox']);
    const sh = s.run(['inbox', 'show', A]);
    for (const out of [l.stdout, sh.stdout]) {
      assert.ok(!out.includes(token));
      assert.ok(!out.includes('Hunter2'));
      assert.ok(!out.includes('MIIEvQ'));
    }
    assert.match(l.stdout, /\(line hidden: possible secret\)/);
    assert.match(sh.stdout, /normal line/);
    assert.match(sh.stdout, /last line/);
    assert.match(sh.stdout, /\(line hidden: possible secret\)/);
  } finally {
    fs.rmSync(s.root, { recursive: true, force: true });
  }
});

const OLD_TAGS = '# Tags\n\n## Areas\n- vault: the vault itself\n- school: university coursework\n\n## Kinds\n- idea: something to do\n';
const NEW_TAGS = '# Tags\n\n## Areas\n- vault: the vault itself | ru: хранилище\n- school: university coursework | ru: учёба\n\n## Kinds\n- idea: something to do\n\n## Projects\n- demo: demo project | ru: демо\n';

const BASE_REF = 'v0.3.1';
const HAS_BASE = spawnSync('git', ['rev-parse', '--verify', `${BASE_REF}^{commit}`], { cwd: ROOT, encoding: 'utf8' }).status === 0;
const NEEDS_BASE = { skip: HAS_BASE ? false : `tag ${BASE_REF} is not in this checkout` };

function tagsFile(s, text) { fs.writeFileSync(path.join(s.vault, '_system', 'tags.md'), text); }

test('tags without translations behave exactly as before', NEEDS_BASE, () => {
  const s = sandbox();
  try {
    const old = path.join(s.root, 'old-engine');
    fs.mkdirSync(old);
    for (const f of fs.readdirSync(ENGINE_SRC).filter((n) => n.endsWith('.js') && n !== 'inbox.js')) {
      const r = spawnSync('git', ['show', `${BASE_REF}:engine/${f}`], { cwd: ROOT, encoding: 'utf8' });
      if (r.status === 0) fs.writeFileSync(path.join(old, f), r.stdout);
    }
    fs.writeFileSync(path.join(old, 'config.json'), JSON.stringify({ vault: s.vault }));
    tagsFile(s, OLD_TAGS);
    fs.writeFileSync(path.join(s.vault, 'me', 'later.md'), '# Later\n- 2026-01-01 try it #idea #school ^ab12\n');
    const runOld = (args) => spawnSync(process.execPath, [path.join(old, 'vault.js'), ...args], { encoding: 'utf8', env: { ...s.m.env, AGENT_VAULT_HOME: old }, cwd: s.root });
    for (const args of [['tags'], ['later', '--tag', 'school'], ['find', '--tag', 'school'], ['audit']]) {
      const a = runOld(args);
      const b = s.run(args);
      assert.strictEqual(unpath(b.stdout), unpath(a.stdout), args.join(' '));
      assert.doesNotMatch(b.stdout, /"\| ru:"/);
    }
  } finally {
    fs.rmSync(s.root, { recursive: true, force: true });
  }
});

test('translations are stripped from meanings and audit flags missing ru names only when some exist', () => {
  const s = sandbox();
  try {
    tagsFile(s, NEW_TAGS);
    const t = s.run(['tags']).stdout;
    assert.match(t, /#school .*university coursework\s*$/m);
    assert.doesNotMatch(t, /ru:|учёба/);
    const audit = s.run(['audit']).stdout;
    assert.match(audit, /#idea has no "\| ru:" name/);
    assert.doesNotMatch(audit, /#school has no/);
    assert.doesNotMatch(audit, /#demo has no/);
    tagsFile(s, OLD_TAGS);
    assert.doesNotMatch(s.run(['audit']).stdout, /has no "\| ru:"/);
  } finally {
    fs.rmSync(s.root, { recursive: true, force: true });
  }
});

test('phone-tags writes the tag file only when the content changes', () => {
  const s = sandbox();
  try {
    tagsFile(s, NEW_TAGS);
    fs.writeFileSync(path.join(s.vault, 'me', 'later.md'), '# Later\n- 2026-01-01 try it #idea #school ^ab12\n');
    fs.writeFileSync(path.join(s.vault, '_system', 'projects.json'), JSON.stringify({ demo: { about: 'x' }, other: { about: 'y' } }));
    const r = s.run(['phone-tags']);
    assert.strictEqual(r.status, 0, r.stderr);
    const file = path.join(s.vault, '_system', 'phone-tags.json');
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.ok(!Number.isNaN(Date.parse(j.updated)));
    const school = j.tags.find((t) => t.name === 'school');
    assert.deepStrictEqual({ ru: school.ru, meaning: school.meaning, group: school.group, uses: school.uses }, { ru: 'учёба', meaning: 'university coursework', group: 'Areas', uses: 1 });
    assert.strictEqual(j.tags.find((t) => t.name === 'idea').ru, null);
    assert.ok(!j.tags.some((t) => t.name === 'demo'));
    assert.deepStrictEqual(j.projects, [{ slug: 'demo', ru: 'демо' }, { slug: 'other', ru: null }]);
    assert.deepStrictEqual(Object.keys(j.tags[0]).sort(), ['group', 'meaning', 'meaning_ru', 'name', 'ru', 'uses']);
    const before = fs.readFileSync(file, 'utf8');
    assert.match(s.run(['phone-tags']).stdout, /up to date/);
    assert.strictEqual(fs.readFileSync(file, 'utf8'), before);
    tagsFile(s, NEW_TAGS.replace('## Projects', '- extra: more | ru: ещё\n\n## Projects'));
    s.run(['phone-tags']);
    assert.ok(JSON.parse(fs.readFileSync(file, 'utf8')).tags.some((t) => t.name === 'extra'));
  } finally {
    fs.rmSync(s.root, { recursive: true, force: true });
  }
});

test('session end refreshes phone-tags before the snapshot commit', () => {
  const s = sandbox();
  try {
    spawnSync('git', ['-C', s.vault, 'init', '-q']);
    tagsFile(s, NEW_TAGS);
    const r = s.run(['hook', 'stop', '--agent', 'claude'], JSON.stringify({ cwd: s.root, session_id: 'e1' }));
    assert.strictEqual(r.status, 0, r.stderr);
    const tracked = s.m.git(s.vault, 'ls-files').stdout;
    assert.match(tracked, /_system\/phone-tags\.json/);
  } finally {
    fs.rmSync(s.root, { recursive: true, force: true });
  }
});

test('session start adds the inbox line only when items are pending', NEEDS_BASE, () => {
  const s = sandbox();
  try {
    const payload = JSON.stringify({ cwd: s.root, session_id: 'h1' });
    const start = () => s.run(['hook', 'session-start', '--agent', 'claude'], payload);
    const old = path.join(s.root, 'old-engine');
    fs.mkdirSync(old);
    for (const f of fs.readdirSync(ENGINE_SRC).filter((n) => n.endsWith('.js') && n !== 'inbox.js')) {
      const r = spawnSync('git', ['show', `${BASE_REF}:engine/${f}`], { cwd: ROOT, encoding: 'utf8' });
      if (r.status === 0) fs.writeFileSync(path.join(old, f), r.stdout);
    }
    fs.writeFileSync(path.join(old, 'config.json'), JSON.stringify({ vault: s.vault }));
    const before = spawnSync(process.execPath, [path.join(old, 'vault.js'), 'hook', 'session-start', '--agent', 'claude'], { encoding: 'utf8', env: { ...s.m.env, AGENT_VAULT_HOME: old }, input: payload, cwd: s.root });
    fs.rmSync(path.join(s.m.engine, 'state'), { recursive: true, force: true });
    const zero = start();
    assert.strictEqual(zero.status, 0, zero.stderr);
    assert.doesNotMatch(zero.stdout, /Phone inbox/);
    assert.strictEqual(unpath(zero.stdout), unpath(before.stdout));
    item(s.vault, A);
    item(s.vault, B);
    const two = start();
    assert.match(two.stdout, /^Phone inbox: 2 pending, run node ".*vault\.js" inbox$/m);
    fs.rmSync(path.join(s.vault, 'inbox', 'phone', A), { recursive: true });
    fs.rmSync(path.join(s.vault, 'inbox', 'phone', B), { recursive: true });
    assert.doesNotMatch(start().stdout, /Phone inbox/);
  } finally {
    fs.rmSync(s.root, { recursive: true, force: true });
  }
});

test('a phone commit on the remote and local unpushed commits both survive sync', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'av-inbox-sync-'));
  try {
    const bare = path.join(root, 'remote.git');
    spawnSync('git', ['init', '--bare', '-q', bare]);
    const a = machine(root, 'a');
    const inst = a.install('--sync-url', bare, '--no-hooks', '--no-instructions');
    assert.strictEqual(inst.status, 0, inst.stdout + inst.stderr);
    const phone = path.join(root, 'phone');
    assert.strictEqual(spawnSync('git', ['clone', '-q', bare, phone], { encoding: 'utf8' }).status, 0);
    item(phone, A, { body: 'from the phone' });
    a.git(phone, 'add', '-A');
    assert.strictEqual(a.git(phone, 'commit', '-q', '-m', 'phone item').status, 0);
    const push = a.git(phone, 'push', '-q', 'origin', 'HEAD');
    assert.strictEqual(push.status, 0, push.stderr);

    fs.appendFileSync(path.join(a.vault, 'me', 'profile.md'), '- local line one\n');
    assert.strictEqual(a.git(a.vault, 'add', '-A').status, 0);
    assert.strictEqual(a.git(a.vault, 'commit', '-q', '-m', 'local commit').status, 0);
    fs.appendFileSync(path.join(a.vault, 'me', 'profile.md'), '- local line two\n');

    const n = a.vj(['sync', 'now']);
    assert.strictEqual(n.status, 0, n.stdout + n.stderr);
    assert.ok(fs.existsSync(path.join(a.vault, 'inbox', 'phone', A, 'item.md')));
    const prof = fs.readFileSync(path.join(a.vault, 'me', 'profile.md'), 'utf8');
    assert.match(prof, /local line one/);
    assert.match(prof, /local line two/);
    assert.match(a.vj(['inbox']).stdout, new RegExp(A));
    const remote = spawnSync('git', ['-C', bare, 'ls-tree', '-r', '--name-only', 'HEAD'], { encoding: 'utf8' }).stdout;
    assert.match(remote, new RegExp(`inbox/phone/${A}/item\\.md`));
    assert.match(spawnSync('git', ['-C', bare, 'show', 'HEAD:me/profile.md'], { encoding: 'utf8' }).stdout, /local line two/);

    const done = a.vj(['inbox', 'done', A]);
    assert.strictEqual(done.status, 0, done.stderr);
    assert.strictEqual(a.vj(['sync', 'now']).status, 0);
    const after = spawnSync('git', ['-C', bare, 'ls-tree', '-r', '--name-only', 'HEAD'], { encoding: 'utf8' }).stdout;
    assert.doesNotMatch(after, /inbox\/phone\/\d/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
