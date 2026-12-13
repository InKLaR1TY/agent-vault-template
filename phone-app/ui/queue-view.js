import { h, clear } from './dom.js';
import { formatSize } from './image-math.js';

export function createQueueView(ctx) {
  const { t } = ctx;
  const el = h('section', { class: 'screen', 'aria-labelledby': 'q-title' });
  let heading;
  let listEl;
  let note;
  let bar;

  function when(ms) {
    return new Date(ms).toLocaleString(ctx.state.settings.uiLang === 'ru' ? 'ru-RU' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' });
  }

  function row(entry) {
    const files = Math.max(0, (entry.fileNames || []).length - 1);
    const bits = [t('status.' + entry.status), t('queue.files', { n: files }), formatSize(entry.size), when(entry.createdAt)];
    const li = h('li', { class: 'q-item', 'data-status': entry.status, 'data-id': entry.id },
      h('p', { class: 'preview', text: entry.preview || t('queue.noText') }),
      h('p', { class: 'muted', text: bits.join(' / ') }),
    );
    if (entry.warning) li.append(h('p', { class: 'error', text: t('capture.warnLarge') }));
    if (entry.error) li.append(h('p', { class: 'error', text: t('err.' + entry.error.kind) }));
    const buttons = h('div', { class: 'row-line' });
    if (entry.status === 'error' || entry.status === 'queued') {
      buttons.append(h('button', { type: 'button', class: 'retry', onclick: async () => {
        await ctx.retry(entry.id);
      } }, t('queue.retry')));
    }
    buttons.append(h('button', { type: 'button', class: 'remove', onclick: async () => {
      if (entry.status !== 'sent' && !window.confirm(t('queue.confirmRemove'))) return;
      await ctx.queue.remove(entry.id);
      await refresh();
    } }, t('common.remove')));
    li.append(buttons);
    return li;
  }

  async function refresh() {
    const items = (await ctx.queue.list()).slice().reverse();
    clear(listEl);
    if (!items.length) listEl.append(h('li', { class: 'muted', text: t('queue.empty') }));
    for (const e of items) listEl.append(row(e));
    const configured = ctx.isConfigured();
    note.textContent = configured ? '' : t('queue.notConfigured');
  }

  function render() {
    clear(el);
    heading = h('h2', { id: 'q-title', tabindex: '-1', text: t('queue.title') });
    note = h('p', { class: 'error', role: 'status' });
    bar = h('div', { class: 'actions' },
      h('button', { type: 'button', id: 'btn-sendnow', onclick: () => ctx.kick(true) }, t('queue.sendNow')),
      h('button', { type: 'button', id: 'btn-clearsent', onclick: async () => {
        await ctx.queue.clearSent();
        await refresh();
      } }, t('queue.clearSent')),
    );
    listEl = h('ul', { class: 'plain', 'aria-label': t('queue.title') });
    el.append(heading, note, bar, listEl);
    refresh();
  }

  render();
  return { el, render, refresh, focus: () => heading.focus() };
}
