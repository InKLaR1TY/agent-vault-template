import { h, clear } from './dom.js';
import { createClient } from '../lib/github.js';
import { loadTags } from '../lib/tags.js';
import { effectiveBase, checkResultKey, isValidRepo, normalizeSettings } from './config.js';
import { VERSION } from '../version.js';

export function createSettingsView(ctx) {
  const { state, t } = ctx;
  const el = h('section', { class: 'screen', 'aria-labelledby': 's-title' });
  let heading;
  let out;
  const api = { el, check: () => {}, focus: () => heading.focus() };

  function field(label, input, hint) {
    const id = input.id;
    return h('div', { class: 'form-row' }, h('label', { for: id, text: label }), input, hint ? h('p', { class: 'muted', id: id + '-hint', text: hint }) : null);
  }

  function select(id, value, options) {
    const s = h('select', { id, class: 'field' }, options.map(([v, label]) => h('option', { value: v, selected: v === value }, label)));
    s.value = value;
    return s;
  }

  function say(message, kind = '') {
    out.textContent = message;
    out.className = 'status ' + kind;
  }

  function render() {
    const s = state.settings;
    clear(el);
    heading = h('h2', { id: 's-title', tabindex: '-1', text: t('settings.title') });
    out = h('p', { id: 's-status', class: 'status', role: 'status', 'aria-live': 'polite' });
    const repo = h('input', { id: 's-repo', class: 'field', type: 'text', value: s.repo, placeholder: 'owner/name', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false' });
    const branch = h('input', { id: 's-branch', class: 'field', type: 'text', value: s.branch, autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false' });
    const token = h('input', { id: 's-token', class: 'field', type: 'password', value: '', placeholder: s.token ? '••••••••••••' : '', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false' });
    const device = h('input', { id: 's-device', class: 'field', type: 'text', value: s.device, autocomplete: 'off' });
    const uiLang = select('s-uilang', s.uiLang, [['ru', 'Русский'], ['en', 'English']]);
    const tagLang = select('s-taglang', s.tagLang, [['ru', 'Русский'], ['en', 'English']]);
    const theme = select('s-theme', s.theme, [['system', t('settings.themeSystem')], ['light', t('settings.themeLight')], ['dark', t('settings.themeDark')]]);
    const voice = h('input', { id: 's-voicedraft', type: 'checkbox', checked: s.voiceDraft });

    function read() {
      return normalizeSettings({ ...s, repo: repo.value, branch: branch.value, device: device.value, uiLang: uiLang.value, tagLang: tagLang.value, theme: theme.value, voiceDraft: voice.checked, token: token.value.trim() || s.token });
    }

    async function save() {
      const next = read();
      if (!isValidRepo(next.repo)) {
        say(t('settings.badRepo'), 'error');
        repo.focus();
        return;
      }
      await ctx.saveSettings(next);
      token.value = '';
      say(t('settings.saved'), 'ok');
    }

    async function check() {
      const next = read();
      if (!next.token || !isValidRepo(next.repo)) {
        say(t('settings.needBoth'), 'error');
        return;
      }
      say(t('settings.checking'));
      let outcome;
      try {
        const client = createClient({ token: next.token, repo: next.repo, branch: next.branch, baseUrl: effectiveBase(next, location.hostname) });
        outcome = { result: await client.verify() };
      } catch (e) {
        outcome = { error: { kind: e && e.kind ? e.kind : 'network' } };
      }
      const key = checkResultKey(outcome);
      say(t(key), key === 'check.ok' ? 'ok' : 'error');
    }

    api.check = check;

    async function refreshTags() {
      const next = state.settings;
      if (!ctx.isConfigured()) {
        say(t('settings.needBoth'), 'error');
        return;
      }
      say(t('settings.tagsLoading'));
      try {
        const data = await loadTags(ctx.currentClient(), ctx.store);
        state.tagData = data;
        ctx.tagsChanged();
        say(t(data.fromCache ? 'settings.tagsCached' : 'settings.tagsFresh', { n: data.tags.length + data.projects.length }), data.fromCache ? 'error' : 'ok');
      } catch (e) {
        say(t('err.' + (e && e.kind ? e.kind : 'network')), 'error');
      }
      return next;
    }

    async function forget() {
      await ctx.saveSettings({ ...state.settings, token: '' });
      say(t('settings.forgotten'), 'ok');
    }

    el.append(
      heading,
      h('p', { class: 'muted', text: t('settings.intro') }),
      field(t('settings.repo'), repo, t('settings.repoHint')),
      field(t('settings.branch'), branch),
      field(t('settings.token'), token, s.token ? t('settings.tokenSaved') : t('settings.tokenNone')),
      h('p', { class: 'note-box', text: t('settings.tokenInfo') }),
      field(t('settings.device'), device),
      field(t('settings.uiLang'), uiLang),
      field(t('settings.tagLang'), tagLang),
      field(t('settings.theme'), theme),
      h('div', { class: 'form-row inline' }, voice, h('label', { for: 's-voicedraft', text: t('settings.voiceDraft') })),
      h('p', { class: 'muted', text: t('settings.voiceDraftHint') }),
      h('div', { class: 'actions' },
        h('button', { type: 'button', id: 's-save', class: 'primary', onclick: save }, t('settings.save')),
        h('button', { type: 'button', id: 's-check', onclick: check }, t('settings.check')),
        h('button', { type: 'button', id: 's-tags', onclick: refreshTags }, t('settings.refreshTags')),
        h('button', { type: 'button', id: 's-forget', disabled: !s.token, onclick: forget }, t('settings.forget')),
      ),
      out,
      h('p', { class: 'muted', id: 's-version', text: t('settings.version', { v: VERSION }) }),
    );
  }

  render();
  api.render = render;
  return api;
}
