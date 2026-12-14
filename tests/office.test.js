'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const INSTALL = path.join(ROOT, 'install.js');
const CODEX = path.join(__dirname, 'stubs', 'codex.js');
const CLAUDE = path.join(__dirname, 'stubs', 'claude.js');

const read = (f) => fs.readFileSync(f, 'utf8');
const sleepMs = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
function waitFor(fn, ms = 15000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('timed out waiting');
    sleepMs(100);
  }
}

function makeEnv() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'avt-office-'));
  const env = { base, home: path.join(base, 'home'), vault: path.join(base, 'vault'), engine: path.join(base, 'engine') };
  fs.mkdirSync(env.home, { recursive: true });
  env.log = path.join(base, 'stub.log');
  return env;
}

function childEnv(env, extra = {}) {
  return {
    ...process.env, USERPROFILE: env.home, HOME: env.home, AGENT_VAULT_NO_NETWORK: '1', AGENT_VAULT_GH: 'none', AGENT_VAULT_TESTING: '1',
    AGENT_VAULT_HOME: env.engine, AGENT_VAULT_DIR: env.vault, AGENT_VAULT_CODEX: CODEX, AGENT_VAULT_CLAUDE: CLAUDE,
    AGENT_VAULT_PLUGINS: path.join(env.base, 'no-plugins'), STUB_LOG: env.log, AGENT_VAULT_COMPUTER: 'testbox', ...extra,
  };
}

function install(env, extra = []) {
  return spawnSync(process.execPath, [INSTALL, '--vault', env.vault, '--engine', env.engine, ...extra], { encoding: 'utf8', env: childEnv(env), cwd: env.base, timeout: 120000 });
}

function vault(env, args, extra = {}) {
  return spawnSync(process.execPath, [path.join(env.engine, 'vault.js'), ...args], { encoding: 'utf8', env: childEnv(env, extra), cwd: env.base, timeout: 120000 });
}

function office(env, args, extra = {}) { return vault(env, ['office', ...args], extra); }

function project(env, name) {
  const dir = path.join(env.base, name);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function newTask(env, title, args = []) {
  const r = office(env, ['new', title, '--brief', 'Do the small thing described here.', '--accept', 'The thing exists.', ...args]);
  assert.strictEqual(r.status, 0, r.stderr + r.stdout);
  const m = r.stdout.match(/Created task (\S+)/);
  assert.ok(m, r.stdout);
  return m[1];
}

function stubCalls(env) {
  return fs.existsSync(env.log) ? read(env.log).split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l)) : [];
}

function boardFile(env, id) { return path.join(env.vault, 'office', 'board', id + '.md'); }
function field(env, id, key) { const m = read(boardFile(env, id)).match(new RegExp('^' + key + ':[ \\t]*(.*)$', 'm')); return m ? m[1].trim() : ''; }

function logRecords(env) {
  const dir = path.join(env.vault, 'office', 'log');
  const out = [];
  for (const f of fs.readdirSync(dir)) if (f.endsWith('.jsonl')) for (const l of read(path.join(dir, f)).split(/\r?\n/)) if (l.trim()) out.push(JSON.parse(l));
  return out;
}

const cleanup = (env) => fs.rmSync(env.base, { recursive: true, force: true });

test('install without a flag does not install the office and says how to ask', (t) => {
  const env = makeEnv();
  t.after(() => cleanup(env));
  const r = install(env);
  assert.strictEqual(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /Office add-on: not installed/);
  assert.ok(!fs.existsSync(path.join(env.vault, 'office')));
  const md = read(path.join(env.home, '.claude', 'CLAUDE.md'));
  assert.ok(!md.includes('{{OFFICE}}') && !md.includes('office/director.md'));
});

test('--no-office installs nothing and --office with --no-office is an error', (t) => {
  const env = makeEnv();
  t.after(() => cleanup(env));
  const r = install(env, ['--no-office']);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.ok(!fs.existsSync(path.join(env.vault, 'office')));
  const bad = install(env, ['--office', '--no-office']);
  assert.notStrictEqual(bad.status, 0);
  assert.match(bad.stderr, /only one of --office and --no-office/);
});

test('--office installs core and the mandatory knowledge pack and adds the instruction line', (t) => {
  const env = makeEnv();
  t.after(() => cleanup(env));
  const r = install(env, ['--office']);
  assert.strictEqual(r.status, 0, r.stderr + r.stdout);
  const dir = path.join(env.vault, 'office');
  for (const f of ['director.md', 'routes.md', 'README.md', 'README.ru.md', 'departments/_template.md', 'departments/engineering.md', 'departments/quality.md', 'departments/registry.md', 'departments/research-documents.md', '.gitignore']) {
    assert.ok(fs.existsSync(path.join(dir, f)), f);
  }
  assert.ok(!fs.existsSync(path.join(dir, 'departments', 'infrastructure.md')));
  assert.ok(fs.existsSync(path.join(env.vault, 'playbooks', 'office-dispatch.md')));
  assert.match(read(path.join(dir, 'routes.md')), /\| backend \| engineering \|/);
  assert.match(read(path.join(dir, 'routes.md')), /\| research \| research-documents \|/);
  assert.doesNotMatch(read(path.join(dir, 'routes.md')), /\| deploy \|/);
  assert.match(read(path.join(env.vault, '_system', 'tags.md')), /^- office:/m);
  for (const f of [path.join(env.home, '.claude', 'CLAUDE.md'), path.join(env.home, '.codex', 'AGENTS.md')]) {
    assert.match(read(f), /office\/director\.md/);
    assert.ok(!read(f).includes('{{'));
  }
});

test('knowledge and core packs are added when missing from --office-packs; unknown packs fail', (t) => {
  const env = makeEnv();
  t.after(() => cleanup(env));
  const r = install(env, ['--office-packs', 'marketing']);
  assert.strictEqual(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /mandatory with the office and were added/);
  const deps = fs.readdirSync(path.join(env.vault, 'office', 'departments'));
  for (const d of ['engineering.md', 'quality.md', 'registry.md', 'research-documents.md', 'marketing.md', 'creative.md', 'advertising.md']) assert.ok(deps.includes(d), d);
  assert.ok(!deps.includes('infrastructure.md'));
  const bad = install(env, ['--office-packs', 'nonsense']);
  assert.notStrictEqual(bad.status, 0);
  assert.match(bad.stderr, /Unknown office pack/);
});

test('office install is idempotent and never overwrites edited files; later packs merge in', (t) => {
  const env = makeEnv();
  t.after(() => cleanup(env));
  assert.strictEqual(install(env, ['--office']).status, 0);
  const eng = path.join(env.vault, 'office', 'departments', 'engineering.md');
  const routes = path.join(env.vault, 'office', 'routes.md');
  fs.writeFileSync(eng, read(eng) + '\nMy own rule.\n');
  fs.writeFileSync(routes, read(routes).replace('| backend | engineering | claude | -/high |', '| backend | engineering | codex | -/high |'));
  const before = read(eng) + read(routes);
  assert.strictEqual(install(env, ['--office']).status, 0);
  assert.strictEqual(read(eng) + read(routes), before);
  const add = install(env, ['--office-packs', 'product']);
  assert.strictEqual(add.status, 0, add.stderr);
  assert.ok(fs.existsSync(path.join(env.vault, 'office', 'departments', 'infrastructure.md')));
  assert.match(read(routes), /\| deploy \| infrastructure \|/);
  assert.match(read(routes), /\| backend \| engineering \| codex \|/);
  assert.strictEqual(read(routes).split('| backend |').length, 2);
  assert.ok(read(eng).includes('My own rule.'));
  const plain = install(env);
  assert.strictEqual(plain.status, 0);
  assert.match(read(path.join(env.home, '.claude', 'CLAUDE.md')), /office\/director\.md/);
});

function fullOffice(t) {
  const env = makeEnv();
  t.after(() => cleanup(env));
  const r = install(env, ['--office-packs', 'core,product,marketing,knowledge']);
  assert.strictEqual(r.status, 0, r.stderr + r.stdout);
  return env;
}

test('check passes on a fresh install and reports broken routes, missing sections and a missing knowledge department', (t) => {
  const env = fullOffice(t);
  const ok = office(env, ['check']);
  assert.strictEqual(ok.status, 0, ok.stdout + ok.stderr);
  assert.match(ok.stdout, /Office check: ok/);
  assert.match(ok.stdout, /plugin marketing-agent-system is not installed/);
  const dept = path.join(env.vault, 'office', 'departments');
  fs.rmSync(path.join(dept, 'creative.md'));
  fs.writeFileSync(path.join(dept, 'quality.md'), read(path.join(dept, 'quality.md')).replace('## Acceptance', '## Checks'));
  fs.rmSync(path.join(dept, 'research-documents.md'));
  const bad = office(env, ['check']);
  assert.notStrictEqual(bad.status, 0);
  assert.match(bad.stdout, /department "creative" has no charter/);
  assert.match(bad.stdout, /charter quality: section "Acceptance" is missing/);
  assert.match(bad.stdout, /knowledge pack is mandatory/);
});

test('check detects installed plugins', (t) => {
  const env = fullOffice(t);
  const plugins = path.join(env.base, 'plugins');
  fs.mkdirSync(path.join(plugins, 'cache', 'mk', 'marketing-agent-system'), { recursive: true });
  const r = office(env, ['check'], { AGENT_VAULT_PLUGINS: plugins });
  assert.match(r.stdout, /department marketing: plugin marketing-agent-system is installed/);
});

test('routes dry run matches by keywords and kind, and reports no match', (t) => {
  const env = fullOffice(t);
  const a = office(env, ['routes', 'add an endpoint to the api server']);
  assert.match(a.stdout, /Route: backend -> engineering/);
  const b = office(env, ['routes', 'deploy the site to production']);
  assert.match(b.stdout, /deploy -> infrastructure/);
  assert.match(b.stdout, /approval/);
  const c = office(env, ['routes', 'xyzzy plugh']);
  assert.match(c.stdout, /No route matches/);
  assert.match(office(env, ['routes']).stdout, /scripts -> engineering, worker codex/);
});

test('new rejects secrets and creates a board file with the route defaults', (t) => {
  const env = fullOffice(t);
  const secret = 'sk-' + 'a1'.repeat(14);
  const bad = office(env, ['new', 'Fix thing', '--kind', 'backend', '--brief', `use key ${secret}`]);
  assert.notStrictEqual(bad.status, 0);
  assert.match(bad.stderr, /secret/);
  const proj = project(env, 'p1');
  const id = newTask(env, 'Add endpoint', ['--kind', 'backend', '--project', proj]);
  const text = read(boardFile(env, id));
  assert.match(text, /^status: new$/m);
  assert.match(text, /^dept: engineering$/m);
  assert.match(text, /^worker: claude$/m);
  assert.match(text, /^mode: write$/m);
  assert.match(text, /^budget: 400000$/m);
  assert.match(text, /^approved: $/m);
  assert.match(text, /## Acceptance\nThe thing exists\./);
  assert.match(office(env, ['board']).stdout, new RegExp(id));
});

test('dispatch to Codex: safe flags, board moves to review, log has tokens and minutes', (t) => {
  const env = fullOffice(t);
  const proj = project(env, 'p2');
  const id = newTask(env, 'Write script', ['--kind', 'scripts', '--project', proj]);
  const r = office(env, ['dispatch', 'engineering', '--task', id, '--write'], { STUB_WRITE: 'made.txt', STUB_TEXT: 'codex finished the script' });
  assert.strictEqual(r.status, 0, r.stderr + r.stdout);
  assert.match(r.stdout, /: done \(codex, work, write\)/);
  const call = stubCalls(env).find((c) => c.worker === 'codex');
  assert.ok(call);
  const a = call.args.join(' ');
  assert.match(a, /^exec --json/);
  assert.match(a, /-s workspace-write/);
  assert.match(a, /approval_policy="never"/);
  assert.doesNotMatch(a, /dangerous|bypass|network_access/);
  assert.strictEqual(path.resolve(call.cwd), path.resolve(proj));
  assert.match(call.input, /Department charter \(engineering\)/);
  assert.match(call.input, /The thing exists\./);
  assert.ok(fs.existsSync(path.join(proj, 'made.txt')));
  assert.strictEqual(field(env, id, 'status'), 'review');
  assert.match(read(boardFile(env, id)), /codex finished the script/);
  const rec = logRecords(env).find((x) => x.task === id);
  assert.strictEqual(rec.worker, 'codex');
  assert.strictEqual(rec.status, 'done');
  assert.strictEqual(rec.tokens, 1200 + 50);
  assert.strictEqual(rec.cached, 300);
  assert.ok(rec.minutes >= 0);
  assert.strictEqual(rec.computer, 'testbox');
  assert.match(office(env, ['result', id]).stdout, /codex finished the script/);
});

test('dispatch to Claude: stream-json, permission mode and never a dangerous flag; read mode uses plan', (t) => {
  const env = fullOffice(t);
  const proj = project(env, 'p3');
  const id = newTask(env, 'Fix endpoint', ['--kind', 'backend', '--project', proj]);
  const r = office(env, ['dispatch', 'engineering', '--task', id, '--write']);
  assert.strictEqual(r.status, 0, r.stderr + r.stdout);
  const call = stubCalls(env).find((c) => c.worker === 'claude');
  const a = call.args.join(' ');
  assert.match(a, /^-p --output-format stream-json --verbose --permission-mode acceptEdits --max-turns \d+/);
  assert.doesNotMatch(a, /dangerous|bypass|skip-permissions/);
  assert.strictEqual(field(env, id, 'session'), 'sess-stub-1');
  const rec = logRecords(env).find((x) => x.task === id);
  assert.strictEqual(rec.tokens, 100 + 40 + 500);
  assert.strictEqual(rec.cached, 27000);
  assert.strictEqual(rec.cost_usd, 0.05);
  const rid = newTask(env, 'Compare options', ['--kind', 'research', '--project', proj]);
  const rr = office(env, ['dispatch', 'research-documents', '--task', rid]);
  assert.strictEqual(rr.status, 0, rr.stderr + rr.stdout);
  assert.match(stubCalls(env).pop().args.join(' '), /--permission-mode plan/);
  const resumed = office(env, ['dispatch', 'engineering', '--task', id, '--write', '--resume']);
  assert.strictEqual(resumed.status, 0, resumed.stderr);
  assert.match(stubCalls(env).pop().args.join(' '), /--resume sess-stub-1/);
});

test('network access flag is passed to Codex only when the route says so and the run writes', (t) => {
  const env = fullOffice(t);
  const proj = project(env, 'p4');
  const routes = path.join(env.vault, 'office', 'routes.md');
  fs.writeFileSync(routes, read(routes).replace('| scripts | engineering | codex | - | write | no |', '| scripts | engineering | codex | - | write | yes |'));
  const id = newTask(env, 'Fetch data script', ['--kind', 'scripts', '--project', proj]);
  assert.strictEqual(office(env, ['dispatch', 'engineering', '--task', id, '--write']).status, 0);
  assert.match(stubCalls(env).pop().args.join(' '), /sandbox_workspace_write\.network_access=true/);
});

test('a write task without --write is refused and nothing runs', (t) => {
  const env = fullOffice(t);
  const proj = project(env, 'p5');
  const id = newTask(env, 'Change code', ['--kind', 'backend', '--project', proj]);
  const r = office(env, ['dispatch', 'engineering', '--task', id]);
  assert.notStrictEqual(r.status, 0);
  assert.match(r.stderr, /pass --write/);
  assert.strictEqual(stubCalls(env).length, 0);
  assert.strictEqual(field(env, id, 'status'), 'new');
});

test('lock: a second writer on the same folder is refused until the first is cancelled', (t) => {
  const env = fullOffice(t);
  const proj = project(env, 'p6');
  const a = newTask(env, 'First writer', ['--kind', 'scripts', '--project', proj]);
  const b = newTask(env, 'Second writer', ['--kind', 'scripts', '--project', proj]);
  const start = office(env, ['dispatch', 'engineering', '--task', a, '--write', '--background'], { STUB_MODE: 'sleep' });
  assert.strictEqual(start.status, 0, start.stderr + start.stdout);
  const run = start.stdout.match(/Started run (\S+)/)[1];
  waitFor(() => /running/.test(office(env, ['status', run]).stdout) && stubCalls(env).length > 0);
  const st = office(env, ['status', run]).stdout;
  assert.match(st, new RegExp(`task ${a}`));
  assert.match(st, /codex\/work\/write running/);
  const second = office(env, ['dispatch', 'engineering', '--task', b, '--write']);
  assert.notStrictEqual(second.status, 0);
  assert.match(second.stderr, /LOCKED/);
  const c = office(env, ['cancel', run]);
  assert.strictEqual(c.status, 0, c.stderr);
  waitFor(() => /cancelled/.test(office(env, ['status', run]).stdout));
  assert.strictEqual(waitFor(() => (field(env, a, 'status') === 'failed' ? 'failed' : '')), 'failed');
  const third = office(env, ['dispatch', 'engineering', '--task', b, '--write']);
  assert.strictEqual(third.status, 0, third.stderr + third.stdout);
  const rec = logRecords(env).find((x) => x.task === a);
  assert.strictEqual(rec.status, 'cancelled');
});

test('budget overrun kills the run, marks the task failed and logs it', (t) => {
  const env = fullOffice(t);
  const proj = project(env, 'p7');
  for (const [worker, kind] of [['codex', 'scripts'], ['claude', 'backend']]) {
    const id = newTask(env, `Hog ${worker}`, ['--kind', kind, '--project', proj, '--budget', '5000']);
    const t0 = Date.now();
    const r = office(env, ['dispatch', 'engineering', '--task', id, '--write'], { STUB_MODE: 'hog' });
    assert.ok(Date.now() - t0 < 40000);
    assert.match(r.stdout, /: failed/);
    assert.match(r.stdout, /token budget of 5000 exceeded/);
    assert.strictEqual(field(env, id, 'status'), 'failed');
    const rec = logRecords(env).find((x) => x.task === id);
    assert.strictEqual(rec.status, 'failed');
    assert.match(rec.reason, /budget/);
  }
});

test('approvals gate: deploy is refused without approved, short words are refused, recorded words pass and reach the worker', (t) => {
  const env = fullOffice(t);
  const proj = project(env, 'p8');
  const id = newTask(env, 'Deploy the site', ['--kind', 'deploy', '--project', proj]);
  const no = office(env, ['dispatch', 'infrastructure', '--task', id, '--write']);
  assert.notStrictEqual(no.status, 0);
  assert.match(no.stderr, /REFUSED/);
  assert.strictEqual(stubCalls(env).length, 0);
  const short = office(env, ['approve', id, 'ok']);
  assert.notStrictEqual(short.status, 0);
  const yes = office(env, ['approve', id, 'yes', 'deploy', 'the', 'site', 'now']);
  assert.strictEqual(yes.status, 0, yes.stderr);
  assert.match(field(env, id, 'approved'), /^"yes deploy the site now"$/);
  const go = office(env, ['dispatch', 'infrastructure', '--task', id, '--write']);
  assert.strictEqual(go.status, 0, go.stderr + go.stdout);
  assert.match(stubCalls(env).pop().input, /approved exactly this action[^\n]*yes deploy the site now/);
  const prep = newTask(env, 'Prepare docker setup', ['--kind', 'infrastructure', '--project', proj]);
  assert.strictEqual(office(env, ['dispatch', 'infrastructure', '--task', prep, '--write']).status, 0);
  const input = stubCalls(env).pop().input;
  assert.match(input, /Never run git commit, push/);
  assert.match(input, /needs the user's approval/);
});

test('review step uses the other vendor, reads only, and PASS closes the task while FAIL keeps it in review', (t) => {
  const env = fullOffice(t);
  const proj = project(env, 'p9');
  const id = newTask(env, 'Write script', ['--kind', 'scripts', '--project', proj]);
  assert.strictEqual(office(env, ['dispatch', 'engineering', '--task', id, '--write']).status, 0);
  const fail = office(env, ['dispatch', 'quality', '--task', id, '--review'], { STUB_TEXT: 'Finding: major, run.js:3, wrong.\nVERDICT: FAIL' });
  assert.strictEqual(fail.status, 0, fail.stderr + fail.stdout);
  const call = stubCalls(env).pop();
  assert.strictEqual(call.worker, 'claude');
  assert.match(call.args.join(' '), /--permission-mode plan/);
  assert.match(call.input, /independent reviewer/);
  assert.match(call.input, /VERDICT: PASS/);
  assert.strictEqual(field(env, id, 'status'), 'review');
  assert.match(read(boardFile(env, id)), /verdict FAIL/);
  const pass = office(env, ['dispatch', 'quality', '--task', id, '--review', '--worker', 'codex'], { STUB_TEXT: 'No findings.\nVERDICT: PASS' });
  assert.strictEqual(pass.status, 0);
  assert.strictEqual(field(env, id, 'status'), 'done');
  assert.match(read(boardFile(env, id)), /Reviewer: codex/);
  assert.match(office(env, ['done', id]).stdout, /is done/);
});

test('worktree: the writer works in an isolated branch and finish merges or discards it', (t) => {
  const env = fullOffice(t);
  const proj = project(env, 'p10');
  const git = (...a) => spawnSync('git', ['-C', proj, '-c', 'user.name=t', '-c', 'user.email=t@localhost', ...a], { encoding: 'utf8' });
  git('init', '-q');
  fs.writeFileSync(path.join(proj, 'a.txt'), 'one\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'init');
  const id = newTask(env, 'Add a file', ['--kind', 'scripts', '--project', proj]);
  const r = office(env, ['dispatch', 'engineering', '--task', id, '--write', '--worktree'], { STUB_WRITE: 'new.txt' });
  assert.strictEqual(r.status, 0, r.stderr + r.stdout);
  assert.ok(!fs.existsSync(path.join(proj, 'new.txt')));
  const call = stubCalls(env).pop();
  assert.notStrictEqual(path.resolve(call.cwd), path.resolve(proj));
  assert.match(field(env, id, 'branch'), /^office\//);
  assert.match(read(boardFile(env, id)), /new\.txt/);
  const fin = office(env, ['finish', id]);
  assert.strictEqual(fin.status, 0, fin.stderr + fin.stdout);
  assert.ok(fs.existsSync(path.join(proj, 'new.txt')));
  const id2 = newTask(env, 'Another file', ['--kind', 'scripts', '--project', proj]);
  office(env, ['dispatch', 'engineering', '--task', id2, '--write', '--worktree'], { STUB_WRITE: 'dropped.txt' });
  assert.strictEqual(office(env, ['finish', id2, '--discard']).status, 0);
  assert.ok(!fs.existsSync(path.join(proj, 'dropped.txt')));
});

test('worktree writers may run in parallel with another writer on the main folder', (t) => {
  const env = fullOffice(t);
  const proj = project(env, 'p11');
  const git = (...a) => spawnSync('git', ['-C', proj, '-c', 'user.name=t', '-c', 'user.email=t@localhost', ...a], { encoding: 'utf8' });
  git('init', '-q');
  fs.writeFileSync(path.join(proj, 'a.txt'), 'one\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'init');
  const a = newTask(env, 'Main writer', ['--kind', 'scripts', '--project', proj]);
  const b = newTask(env, 'Branch writer', ['--kind', 'scripts', '--project', proj]);
  const start = office(env, ['dispatch', 'engineering', '--task', a, '--write', '--background'], { STUB_MODE: 'sleep' });
  const run = start.stdout.match(/Started run (\S+)/)[1];
  waitFor(() => stubCalls(env).length > 0);
  const second = office(env, ['dispatch', 'engineering', '--task', b, '--write', '--worktree']);
  assert.strictEqual(second.status, 0, second.stderr + second.stdout);
  office(env, ['cancel', run]);
  waitFor(() => /cancelled/.test(office(env, ['status', run]).stdout));
});

test('cost merges the per-computer logs and honours --days', (t) => {
  const env = fullOffice(t);
  const dir = path.join(env.vault, 'office', 'log');
  const rec = (computer, ts, dept, worker, tokens, status = 'done') => JSON.stringify({ ts, computer, run: 'r', task: 't', dept, worker, role: 'work', status, tokens, cached: 10, cost_usd: 0.5, minutes: 2 });
  const now = new Date().toISOString();
  const old = new Date(Date.now() - 90 * 86400000).toISOString();
  fs.writeFileSync(path.join(dir, '2026-12-alpha.jsonl'), [rec('alpha', now, 'engineering', 'codex', 1000), rec('alpha', now, 'quality', 'claude', 500, 'failed')].join('\n') + '\n');
  fs.writeFileSync(path.join(dir, '2026-12-beta.jsonl'), [rec('beta', now, 'engineering', 'codex', 2000), rec('beta', old, 'engineering', 'codex', 9999)].join('\n') + '\n');
  const r = office(env, ['cost']);
  assert.match(r.stdout, /3 runs on 2 computer\(s\)/);
  assert.match(r.stdout, /engineering\/codex\s+2\s+0\s+3000/);
  assert.match(r.stdout, /quality\/claude\s+1\s+1\s+500/);
  assert.match(r.stdout, /total\s+3\s+1\s+3500/);
  assert.match(office(env, ['cost', '--days', '200']).stdout, /4 runs/);
});

test('workers cannot dispatch, and session start shows the open task count', (t) => {
  const env = fullOffice(t);
  const ctx0 = vault(env, ['context', env.base]);
  assert.match(ctx0.stdout, /Office: 0 open tasks/);
  const proj = project(env, 'p12');
  const id = newTask(env, 'Count me', ['--kind', 'scripts', '--project', proj]);
  assert.match(vault(env, ['context', env.base]).stdout, /Office: 1 open task /);
  const r = office(env, ['dispatch', 'engineering', '--task', id, '--write'], { AGENT_VAULT_DELEGATED: '1' });
  assert.notStrictEqual(r.status, 0);
  assert.match(r.stderr, /must not dispatch/);
});

test('audit lists office problems', (t) => {
  const env = fullOffice(t);
  fs.rmSync(path.join(env.vault, 'office', 'departments', 'creative.md'));
  const r = vault(env, ['audit']);
  assert.match(r.stdout, /## Office/);
  assert.match(r.stdout, /department "creative" has no charter/);
});

test('office commands explain themselves when the office is not installed', (t) => {
  const env = makeEnv();
  t.after(() => cleanup(env));
  assert.strictEqual(install(env).status, 0);
  const r = office(env, ['routes', 'anything']);
  assert.notStrictEqual(r.status, 0);
  assert.match(r.stderr, /not installed/);
  const ctx = vault(env, ['context', env.base]);
  assert.doesNotMatch(ctx.stdout, /Office:/);
});

test('Windows spawn: executables resolve to a direct spawn, a script through node, and a .cmd shim through its target', (t) => {
  const env = makeEnv();
  t.after(() => cleanup(env));
  fs.mkdirSync(env.vault, { recursive: true });
  const make = () => require('../engine/office.js')({ VAULT: env.vault, BASE: env.engine, V: 'v', hasSecret: () => false });
  const saved = { c: process.env.AGENT_VAULT_CODEX, k: process.env.AGENT_VAULT_CLAUDE };
  t.after(() => { process.env.AGENT_VAULT_CODEX = saved.c; process.env.AGENT_VAULT_CLAUDE = saved.k; if (saved.c === undefined) delete process.env.AGENT_VAULT_CODEX; if (saved.k === undefined) delete process.env.AGENT_VAULT_CLAUDE; });
  const js = path.join(env.base, 'bin', 'codex.js');
  fs.mkdirSync(path.dirname(js), { recursive: true });
  fs.writeFileSync(js, '');
  process.env.AGENT_VAULT_CODEX = js;
  assert.deepStrictEqual(make().resolveExe('codex'), { cmd: process.execPath, pre: [js] });
  const real = path.join(env.base, 'bin', 'claude.exe');
  fs.writeFileSync(real, '');
  process.env.AGENT_VAULT_CLAUDE = real;
  assert.deepStrictEqual(make().resolveExe('claude'), { cmd: real, pre: [] });
  const shimJs = path.join(env.base, 'npm', 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
  fs.mkdirSync(path.dirname(shimJs), { recursive: true });
  fs.writeFileSync(shimJs, '');
  const cmd = path.join(env.base, 'npm', 'codex.cmd');
  fs.writeFileSync(cmd, '@ECHO off\r\nSETLOCAL\r\nSET dp0=%~dp0\r\n"%_prog%"  "%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js" %*\r\n');
  process.env.AGENT_VAULT_CODEX = cmd;
  assert.deepStrictEqual(make().resolveExe('codex'), { cmd: process.execPath, pre: [shimJs] });
  const lone = path.join(env.base, 'npm', 'lone.cmd');
  fs.writeFileSync(lone, '@ECHO off\r\necho hi\r\n');
  process.env.AGENT_VAULT_CODEX = lone;
  assert.throws(() => make().resolveExe('codex'), /\.cmd shim/);
  process.env.AGENT_VAULT_CODEX = path.join(env.base, 'missing', 'codex');
  assert.throws(() => make().resolveExe('codex'), /not found/);
});

test('a missing worker executable fails the task with an actionable message', (t) => {
  const env = fullOffice(t);
  const proj = project(env, 'p13');
  const id = newTask(env, 'No codex here', ['--kind', 'scripts', '--project', proj]);
  const r = office(env, ['dispatch', 'engineering', '--task', id, '--write'], { AGENT_VAULT_CODEX: path.join(env.base, 'nowhere', 'codex') });
  assert.match(r.stdout, /: failed/);
  assert.match(r.stdout, /executable not found/);
  assert.strictEqual(field(env, id, 'status'), 'failed');
});
