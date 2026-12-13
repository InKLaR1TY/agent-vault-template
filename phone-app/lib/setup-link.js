const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const TOKEN_RE = /^[A-Za-z0-9_]{20,255}$/;
const BRANCH_RE = /^[A-Za-z0-9._/-]{1,100}$/;

export function parseSetupHash(hash) {
  const raw = String(hash || '').replace(/^#/, '');
  if (!raw) return null;
  const params = new URLSearchParams(raw);
  if (params.get('s') !== '1') return null;
  const repo = (params.get('r') || '').trim();
  if (!REPO_RE.test(repo)) return null;
  const out = { repo };
  const branch = (params.get('b') || '').trim();
  if (branch && BRANCH_RE.test(branch)) out.branch = branch;
  const token = (params.get('t') || '').trim();
  if (token && TOKEN_RE.test(token)) out.token = token;
  const device = (params.get('d') || '').trim().slice(0, 40);
  if (device) out.device = device;
  const lang = params.get('l');
  if (lang === 'ru' || lang === 'en') out.lang = lang;
  return out;
}

export function applySetup(settings, link) {
  const next = { ...settings, repo: link.repo };
  if (link.branch) next.branch = link.branch;
  if (link.token) next.token = link.token;
  if (link.device) next.device = link.device;
  if (link.lang) {
    next.uiLang = link.lang;
    next.tagLang = link.lang;
  }
  return next;
}
