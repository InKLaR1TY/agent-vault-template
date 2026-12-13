export const SETTINGS_KEY = 'cfg:settings';
export const DRAFT_KEY = 'cfg:draft';
export const RECENT_KEY = 'cfg:recent';
export const SHARED_KEY = 'cfg:shared';
export const API_DEFAULT = 'https://api.github.com';

export function detectLang(navLang) {
  return /^ru/i.test(navLang || '') ? 'ru' : 'en';
}

export function defaultSettings(navLang) {
  const lang = detectLang(navLang);
  return { repo: '', branch: 'main', token: '', device: 'phone', uiLang: lang, tagLang: lang, theme: 'system', voiceDraft: false, apiBase: '' };
}

export function normalizeSettings(raw, navLang) {
  const d = defaultSettings(navLang);
  if (!raw || typeof raw !== 'object') return d;
  const pick = (v, allowed, fallback) => (allowed.includes(v) ? v : fallback);
  return {
    repo: typeof raw.repo === 'string' ? raw.repo.trim() : d.repo,
    branch: typeof raw.branch === 'string' && raw.branch.trim() ? raw.branch.trim() : d.branch,
    token: typeof raw.token === 'string' ? raw.token : '',
    device: typeof raw.device === 'string' && raw.device.trim() ? raw.device.trim() : d.device,
    uiLang: pick(raw.uiLang, ['ru', 'en'], d.uiLang),
    tagLang: pick(raw.tagLang, ['ru', 'en'], d.tagLang),
    theme: pick(raw.theme, ['system', 'light', 'dark'], 'system'),
    voiceDraft: raw.voiceDraft === true,
    apiBase: typeof raw.apiBase === 'string' ? raw.apiBase : '',
  };
}

export function isValidRepo(repo) {
  return /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(String(repo || '').trim());
}

export function isConfigured(settings) {
  return Boolean(settings.token) && isValidRepo(settings.repo);
}

export function isLocalHost(hostname) {
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]' || hostname === '::1';
}

export function effectiveBase(settings, hostname) {
  return isLocalHost(hostname) && settings.apiBase ? settings.apiBase : API_DEFAULT;
}

export function checkResultKey(outcome) {
  if (outcome.error) {
    const kind = outcome.error.kind;
    if (kind === 'auth') return 'check.badToken';
    if (kind === 'notfound') return 'check.noRepo';
    if (kind === 'network') return 'check.offline';
    if (kind === 'ratelimit') return 'check.ratelimit';
    return 'check.server';
  }
  const r = outcome.result;
  if (!r.ok) return 'check.noBranch';
  if (!r.canWrite) return 'check.noWrite';
  return 'check.ok';
}
