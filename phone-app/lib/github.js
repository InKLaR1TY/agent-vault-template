import { base64Encode, base64Decode, utf8Decode, toBytes, defaultSleep } from './util.js';

export class GitHubError extends Error {
  constructor(kind, message, extra = {}) {
    super(message);
    this.name = 'GitHubError';
    this.kind = kind;
    Object.assign(this, extra);
  }
}

const MAX_COMMIT_ATTEMPTS = 5;
const MAX_RATE_WAIT_MS = 120000;
const MAX_RATE_RETRIES = 3;

function encodePath(path) {
  return path.split('/').map(encodeURIComponent).join('/');
}

function rateLimited(res) {
  if (res.status !== 403 && res.status !== 429) return false;
  return res.headers.get('x-ratelimit-remaining') === '0' || res.headers.get('retry-after') !== null || res.status === 429;
}

function rateWaitMs(res, now) {
  const retry = res.headers.get('retry-after');
  if (retry !== null && retry !== '' && !Number.isNaN(Number(retry))) return Math.max(0, Number(retry) * 1000);
  const reset = Number(res.headers.get('x-ratelimit-reset'));
  if (reset) return Math.max(0, reset * 1000 - now());
  return 1000;
}

function classify(res, message) {
  const s = res.status;
  if (s === 401 || s === 403) return new GitHubError('auth', message, { status: s });
  if (s === 404) return new GitHubError('notfound', message, { status: s });
  if (s === 413) return new GitHubError('toolarge', message, { status: s });
  if (s === 409 || s === 422) return new GitHubError('conflict', message, { status: s });
  if (s >= 500) return new GitHubError('server', message, { status: s });
  return new GitHubError('server', message, { status: s });
}

export function createClient({ token, repo, branch, baseUrl = 'https://api.github.com', fetchImpl = fetch, sleep = defaultSleep, now = Date.now } = {}) {
  if (!token || !repo || !branch) throw new Error('token, repo and branch are required');
  const root = `${baseUrl.replace(/\/+$/, '')}/repos/${repo}`;

  async function request(method, path, body) {
    let rateRetries = 0;
    for (;;) {
      let res;
      try {
        res = await fetchImpl(root + path, {
          method,
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/vnd.github+json',
            'X-GitHub-Api-Version': '2022-11-28',
            ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
      } catch (e) {
        throw new GitHubError('network', `network error: ${e && e.message ? e.message : e}`, { cause: e });
      }
      const raw = await res.text();
      let data = null;
      if (raw) {
        try {
          data = JSON.parse(raw);
        } catch {
          data = null;
        }
      }
      if (res.ok) return { status: res.status, data };
      const message = (data && data.message) || `HTTP ${res.status}`;
      if (rateLimited(res)) {
        const wait = rateWaitMs(res, now);
        if (wait > MAX_RATE_WAIT_MS || rateRetries >= MAX_RATE_RETRIES) {
          throw new GitHubError('ratelimit', message, { status: res.status, retryAfterMs: wait });
        }
        rateRetries++;
        await sleep(wait);
        continue;
      }
      throw classify(res, message);
    }
  }

  async function readBlob(sha) {
    const { data } = await request('GET', `/git/blobs/${sha}`);
    return base64Decode(data.content);
  }

  async function getFile(path) {
    let data;
    try {
      ({ data } = await request('GET', `/contents/${encodePath(path)}?ref=${encodeURIComponent(branch)}`));
    } catch (e) {
      if (e.kind === 'notfound') return null;
      throw e;
    }
    if (!data || Array.isArray(data) || data.type !== 'file') return null;
    const bytes = data.encoding === 'base64' && data.content ? base64Decode(data.content) : await readBlob(data.sha);
    return { text: utf8Decode(bytes), bytes, sha: data.sha };
  }

  async function getHead() {
    const { data } = await request('GET', `/git/ref/heads/${encodePath(branch)}`);
    return data.object.sha;
  }

  async function commitFiles({ message, files }) {
    if (!files || !files.length) throw new Error('no files to commit');
    const blobs = new Map();
    let lastError = null;
    for (let attempt = 1; attempt <= MAX_COMMIT_ATTEMPTS; attempt++) {
      if (attempt > 1) await sleep(100 * 2 ** (attempt - 2));
      const head = await getHead();
      const { data: parent } = await request('GET', `/git/commits/${head}`);
      const entries = [];
      for (const f of files) {
        if (!blobs.has(f.path)) {
          const { data } = await request('POST', '/git/blobs', { content: base64Encode(toBytes(f.content)), encoding: 'base64' });
          blobs.set(f.path, data.sha);
        }
        entries.push({ path: f.path, mode: '100644', type: 'blob', sha: blobs.get(f.path) });
      }
      const { data: tree } = await request('POST', '/git/trees', { base_tree: parent.tree.sha, tree: entries });
      const { data: commit } = await request('POST', '/git/commits', { message, tree: tree.sha, parents: [head] });
      try {
        await request('PATCH', `/git/refs/heads/${encodePath(branch)}`, { sha: commit.sha, force: false });
        return { sha: commit.sha, attempts: attempt };
      } catch (e) {
        if (e.kind !== 'conflict') throw e;
        lastError = e;
      }
    }
    throw new GitHubError('conflict', `ref update kept conflicting after ${MAX_COMMIT_ATTEMPTS} attempts: ${lastError.message}`, { status: lastError.status });
  }

  async function verify() {
    const { data } = await request('GET', '');
    let branchOk = true;
    try {
      await getHead();
    } catch (e) {
      if (e.kind !== 'notfound') throw e;
      branchOk = false;
    }
    const canWrite = Boolean(data && data.permissions && data.permissions.push);
    return { ok: branchOk, repo: data.full_name || repo, branch, canWrite };
  }

  return { getFile, commitFiles, verify };
}
