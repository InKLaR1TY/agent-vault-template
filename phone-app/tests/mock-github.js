import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const LARGE = 1024 * 1024;

function sha1(...parts) {
  const h = crypto.createHash('sha1');
  for (const p of parts) h.update(p);
  return h.digest('hex');
}

function json(res, status, body, headers = {}) {
  const text = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(text), ...headers });
  res.end(text);
}

export function createMockGithub({ repo = 'owner/name', token = 'test-token', branch = 'main', files = {} } = {}) {
  const blobs = new Map();
  const trees = new Map();
  const commits = new Map();
  const refs = new Map();
  const requests = [];
  let rules = [];
  let counter = 0;

  function putBlob(buf) {
    const sha = sha1(`blob ${buf.length}\0`, buf);
    blobs.set(sha, buf);
    return sha;
  }

  function putTree(map) {
    const sorted = [...map.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
    const sha = sha1('tree\0', JSON.stringify(sorted));
    trees.set(sha, new Map(map));
    return sha;
  }

  function putCommit({ tree, parents, message }) {
    const sha = sha1('commit\0', String(++counter), tree, parents.join(','), message);
    commits.set(sha, { tree, parents, message });
    return sha;
  }

  function isAncestor(ancestor, of) {
    const seen = new Set();
    const stack = [of];
    while (stack.length) {
      const sha = stack.pop();
      if (sha === ancestor) return true;
      if (seen.has(sha) || !commits.has(sha)) continue;
      seen.add(sha);
      stack.push(...commits.get(sha).parents);
    }
    return false;
  }

  function commitDirect({ files: add, message = 'direct commit', remove = [] }) {
    const head = refs.get(branch);
    const map = new Map(trees.get(commits.get(head).tree));
    for (const [path, content] of Object.entries(add || {})) {
      map.set(path, putBlob(Buffer.from(content)));
    }
    for (const path of remove) map.delete(path);
    const sha = putCommit({ tree: putTree(map), parents: [head], message });
    refs.set(branch, sha);
    return sha;
  }

  const initialTree = new Map();
  for (const [path, content] of Object.entries(files)) initialTree.set(path, putBlob(Buffer.from(content)));
  refs.set(branch, putCommit({ tree: putTree(initialTree), parents: [], message: 'initial' }));

  function inspect() {
    const head = refs.get(branch);
    const tree = trees.get(commits.get(head).tree);
    const out = {};
    for (const [path, sha] of tree) out[path] = new Uint8Array(blobs.get(sha));
    const log = [];
    let cur = head;
    while (cur && commits.has(cur)) {
      const c = commits.get(cur);
      log.push({ sha: cur, message: c.message, parents: c.parents });
      cur = c.parents[0];
    }
    return {
      head,
      files: out,
      paths: Object.keys(out).sort(),
      text: (path) => (out[path] ? Buffer.from(out[path]).toString('utf8') : null),
      log,
    };
  }

  function fail(rule) {
    rules.push({ times: 1, ...rule, used: 0 });
  }

  function clearFailures() {
    rules = [];
  }

  function matchRule(req, path) {
    return rules.find((r) => {
      if (r.used >= r.times) return false;
      if (r.method && r.method !== req.method) return false;
      if (r.path && !(r.path instanceof RegExp ? r.path.test(path) : path.includes(r.path))) return false;
      return true;
    });
  }

  async function readBody(req) {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    return Buffer.concat(chunks);
  }

  const prefix = `/repos/${repo}`;

  async function route(req, res, url, body) {
    const path = url.pathname;
    if (path === '/__mock/inspect') {
      const s = inspect();
      return json(res, 200, { head: s.head, paths: s.paths, log: s.log });
    }
    if (path === '/__mock/fail' && req.method === 'POST') {
      fail(JSON.parse(body.toString('utf8') || '{}'));
      return json(res, 200, { ok: true });
    }
    if (path === '/__mock/reset' && req.method === 'POST') {
      clearFailures();
      return json(res, 200, { ok: true });
    }
    const auth = req.headers.authorization || '';
    if (auth !== `Bearer ${token}`) return json(res, 401, { message: 'Bad credentials' });
    if (path !== prefix && !path.startsWith(prefix + '/')) return json(res, 404, { message: 'Not Found' });
    const rest = path.slice(prefix.length);
    const data = body.length ? JSON.parse(body.toString('utf8')) : {};
    let m;
    if (rest === '' && req.method === 'GET') {
      return json(res, 200, { full_name: repo, default_branch: branch, permissions: { push: true, pull: true, admin: false } });
    }
    if ((m = rest.match(/^\/contents\/(.+)$/)) && req.method === 'GET') {
      const ref = url.searchParams.get('ref') || branch;
      const sha = ref === branch ? refs.get(branch) : null;
      if (!sha) return json(res, 404, { message: 'No commit found for the ref ' + ref });
      const target = decodeURIComponent(m[1]).replace(/\/+$/, '');
      const tree = trees.get(commits.get(sha).tree);
      if (tree.has(target)) {
        const buf = blobs.get(tree.get(target));
        const big = buf.length > LARGE;
        return json(res, 200, {
          type: 'file',
          name: target.split('/').pop(),
          path: target,
          sha: tree.get(target),
          size: buf.length,
          encoding: big ? 'none' : 'base64',
          content: big ? '' : buf.toString('base64').replace(/(.{60})/g, '$1\n'),
        });
      }
      const children = [...tree.keys()].filter((p) => p.startsWith(target + '/'));
      if (children.length) {
        return json(res, 200, [...new Set(children.map((p) => p.slice(target.length + 1).split('/')[0]))].map((n) => ({ type: 'dir', name: n, path: `${target}/${n}` })));
      }
      return json(res, 404, { message: 'Not Found' });
    }
    if ((m = rest.match(/^\/git\/refs?\/heads\/(.+)$/))) {
      const name = decodeURIComponent(m[1]);
      if (!refs.has(name)) return json(res, 404, { message: 'Not Found' });
      if (req.method === 'GET') return json(res, 200, { ref: `refs/heads/${name}`, object: { type: 'commit', sha: refs.get(name) } });
      if (req.method === 'PATCH') {
        if (!commits.has(data.sha)) return json(res, 422, { message: 'Object does not exist' });
        if (!data.force && !isAncestor(refs.get(name), data.sha)) return json(res, 422, { message: 'Update is not a fast forward' });
        refs.set(name, data.sha);
        return json(res, 200, { ref: `refs/heads/${name}`, object: { type: 'commit', sha: data.sha } });
      }
    }
    if ((m = rest.match(/^\/git\/commits\/([0-9a-f]+)$/)) && req.method === 'GET') {
      const c = commits.get(m[1]);
      if (!c) return json(res, 404, { message: 'Not Found' });
      return json(res, 200, { sha: m[1], message: c.message, tree: { sha: c.tree }, parents: c.parents.map((sha) => ({ sha })) });
    }
    if (rest === '/git/commits' && req.method === 'POST') {
      if (!trees.has(data.tree)) return json(res, 422, { message: 'Tree SHA does not exist' });
      for (const p of data.parents || []) if (!commits.has(p)) return json(res, 422, { message: 'Parent does not exist' });
      const sha = putCommit({ tree: data.tree, parents: data.parents || [], message: data.message || '' });
      return json(res, 201, { sha, message: data.message, tree: { sha: data.tree } });
    }
    if (rest === '/git/trees' && req.method === 'POST') {
      let map = new Map();
      if (data.base_tree) {
        if (!trees.has(data.base_tree)) return json(res, 422, { message: 'Base tree does not exist' });
        map = new Map(trees.get(data.base_tree));
      }
      for (const e of data.tree || []) {
        if (!blobs.has(e.sha)) return json(res, 422, { message: 'Blob does not exist' });
        map.set(e.path, e.sha);
      }
      return json(res, 201, { sha: putTree(map) });
    }
    if (rest === '/git/blobs' && req.method === 'POST') {
      const buf = data.encoding === 'base64' ? Buffer.from(data.content, 'base64') : Buffer.from(String(data.content), 'utf8');
      return json(res, 201, { sha: putBlob(buf) });
    }
    if ((m = rest.match(/^\/git\/blobs\/([0-9a-f]+)$/)) && req.method === 'GET') {
      const buf = blobs.get(m[1]);
      if (!buf) return json(res, 404, { message: 'Not Found' });
      return json(res, 200, { sha: m[1], size: buf.length, encoding: 'base64', content: buf.toString('base64') });
    }
    return json(res, 404, { message: 'Not Found' });
  }

  const server = http.createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, Accept, X-GitHub-Api-Version, If-None-Match');
    res.setHeader('Access-Control-Expose-Headers', 'x-ratelimit-remaining, x-ratelimit-reset, retry-after');
    res.setHeader('Access-Control-Max-Age', '600');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      return res.end();
    }
    try {
      const url = new URL(req.url, 'http://mock.local');
      const body = await readBody(req);
      requests.push({ method: req.method, path: url.pathname + url.search, authorization: req.headers.authorization || null, headers: req.headers });
      const rule = url.pathname.startsWith('/__mock/') ? null : matchRule(req, url.pathname);
      if (rule) {
        rule.used++;
        if (rule.delay) await new Promise((r) => setTimeout(r, rule.delay));
        if (rule.run) await rule.run();
        if (rule.drop) return req.socket.destroy();
        if (rule.status) {
          const headers = { ...(rule.headers || {}) };
          if (rule.status === 429 && !headers['retry-after'] && !headers['x-ratelimit-remaining']) headers['retry-after'] = '1';
          return json(res, rule.status, { message: rule.message || `injected ${rule.status}` }, headers);
        }
      }
      await route(req, res, url, body);
    } catch (e) {
      json(res, 500, { message: String(e && e.message ? e.message : e) });
    }
  });

  function listen(port = 0, host = '127.0.0.1') {
    return new Promise((resolve) => {
      server.listen(port, host, () => resolve(server.address().port));
    });
  }

  function close() {
    server.closeAllConnections?.();
    return new Promise((resolve) => server.close(resolve));
  }

  return {
    server,
    listen,
    close,
    fail,
    clearFailures,
    commitDirect,
    inspect,
    requests,
    repo,
    token,
    branch,
  };
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) out[argv[i].slice(2)] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'true';
  }
  return out;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const args = parseArgs(process.argv.slice(2));
  const files = {};
  if (args.tags) files['_system/phone-tags.json'] = fs.readFileSync(args.tags, 'utf8');
  const mock = createMockGithub({ repo: args.repo || 'owner/name', token: args.token || 'test-token', branch: args.branch || 'main', files });
  const port = await mock.listen(Number(args.port || 8787), args.host || '127.0.0.1');
  console.log(`mock github on http://${args.host || '127.0.0.1'}:${port} repo=${mock.repo} branch=${mock.branch}`);
}
