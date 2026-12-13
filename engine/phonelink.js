'use strict';
const { spawnSync } = require('child_process');
const qr = require('./qr');

const DEFAULT_APP = 'https://inklar1ty.github.io/agent-vault-template/';
const TOKEN_RE = /^[A-Za-z0-9_]{20,255}$/;
const TOKEN_PAGE = 'https://github.com/settings/personal-access-tokens/new';

function git(vault, args) {
  const r = spawnSync('git', ['-C', vault, ...args], { encoding: 'utf8' });
  return r.status === 0 ? (r.stdout || '').trim() : '';
}

function repoOf(vault) {
  const m = /github\.com[:/]+([^/\s]+)\/([^/\s]+?)(?:\.git)?\s*$/i.exec(git(vault, ['remote', 'get-url', 'origin']));
  return m ? `${m[1]}/${m[2]}` : '';
}

function buildLink({ app, repo, branch, token, device }) {
  const parts = ['s=1', `r=${repo}`];
  if (branch && branch !== 'main') parts.push(`b=${encodeURIComponent(branch)}`);
  if (token) parts.push(`t=${token}`);
  if (device) parts.push(`d=${encodeURIComponent(device)}`);
  return `${app.replace(/#.*$/, '')}#${parts.join('&')}`;
}

function readHidden(prompt, stdin, stdout) {
  return new Promise((resolve) => {
    stdout.write(prompt);
    let value = '';
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    const finish = (v) => {
      stdin.removeListener('data', onData);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write('\n');
      resolve(v);
    };
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') return finish(value);
        if (ch === '') return finish('');
        if (ch === '' || ch === '\b') value = value.slice(0, -1);
        else if (ch >= ' ') value += ch;
      }
    };
    stdin.on('data', onData);
  });
}

async function run(opts) {
  const env = opts.env || process.env;
  const stdin = opts.stdin || process.stdin;
  const stdout = opts.stdout || process.stdout;
  const out = opts.out || ((s) => stdout.write(`${s}\n`));
  const vault = opts.vault;
  const app = env.AGENT_VAULT_PHONE_APP || opts.app || DEFAULT_APP;
  const repo = opts.repo || (vault ? repoOf(vault) : '');
  if (!repo) {
    throw new Error('The vault has no GitHub remote yet, so there is nothing to connect the phone to. Turn sync on first: node install.js --vault <folder> --sync');
  }
  const branch = (vault && git(vault, ['rev-parse', '--abbrev-ref', 'HEAD'])) || 'main';
  const interactive = Boolean(stdin.isTTY && stdout.isTTY);
  let token = '';
  if (!opts.noToken) {
    token = (env.AGENT_VAULT_PHONE_TOKEN || '').trim();
    if (!token && interactive) {
      out(`Create the token first: ${TOKEN_PAGE}`);
      out(`Repository access: only ${repo}. Permissions: Contents, Read and write. Set an expiry date.`);
      for (let attempt = 0; attempt < 2 && !token; attempt++) {
        const prompt = attempt ? 'Nothing was received. Paste the token again (right-click pastes in most terminals), or press Enter to skip: ' : 'Paste the token here (input is hidden; right-click pastes in most terminals), or press Enter to skip: ';
        token = (await readHidden(prompt, stdin, stdout)).trim();
        if (token) out(`Received ${token.length} characters.`);
      }
    }
    if (token && !TOKEN_RE.test(token)) throw new Error('That does not look like a GitHub token.');
    if (token && !interactive) throw new Error('A link with a token must be made in a terminal you are looking at yourself, not by an agent. Run this command in your own terminal.');
  }
  const link = buildLink({ app, repo, branch, token, device: opts.device });
  const lines = [];
  if (token) {
    lines.push('This QR code contains your token. Scan it from the screen with the phone camera, do not send it anywhere, then clear the screen.');
  } else {
    lines.push('This link sets the repository only. Create the token yourself and type it in the app settings (or rerun this command in your own terminal and paste the token).');
  }
  lines.push(`Repository: ${repo}, branch: ${branch}`);
  lines.push('');
  lines.push(qr.toTerminal(qr.encode(link)));
  lines.push('');
  lines.push('Phone: open the camera, scan the code, open the link in Chrome. The app fills in the settings and checks the connection. Then Chrome menu, Install app.');
  if (!token || opts.showLink) lines.push(`Link: ${link}`);
  else lines.push('Run with --show-link to print the link as text (it contains the token).');
  out(lines.join('\n'));
  return { link, repo, branch, hasToken: Boolean(token) };
}

module.exports = { run, buildLink, repoOf, TOKEN_RE, DEFAULT_APP };
