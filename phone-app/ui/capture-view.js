import { h, clear } from './dom.js';
import { searchTags, resolveInput, displayName } from '../lib/tags.js';
import { buildItem } from '../lib/item.js';
import { MAX_BYTES } from '../lib/queue.js';
import { addTag, addNewTag, removeTag, removeNewTag, isEmpty, emptyDraft, pushRecent } from './draft.js';
import { formatSize, totalBytes, sizeState } from './image-math.js';
import { fileToAttachment } from './media.js';
import { openSketch } from './sketch.js';
import { openVoice } from './voice-dialog.js';

export function createCaptureView(ctx) {
  const { state, t } = ctx;
  const el = h('section', { class: 'screen', 'aria-labelledby': 'cap-title' });
  let area;
  let chipsEl;
  let listEl;
  let attachEl;
  let statusEl;
  let pickerInput;
  let suggestEl;
  let heading;

  function grow() {
    area.style.height = 'auto';
    area.style.height = area.scrollHeight + 'px';
  }

  function setText(value) {
    state.draft.text = value;
    area.value = value;
    grow();
    ctx.saveDraftSoon();
  }

  function say(message, kind = '') {
    statusEl.textContent = message;
    statusEl.className = 'status ' + kind;
  }

  function tagLabel(name) {
    const tag = (state.tagData.tags || []).find((x) => x.name === name);
    if (tag) return displayName(tag, state.settings.tagLang);
    const proj = (state.tagData.projects || []).find((p) => p.slug === name);
    return proj && state.settings.tagLang === 'ru' && proj.ru ? proj.ru : name;
  }

  function drawChips() {
    clear(chipsEl);
    const chips = [
      ...state.draft.tags.map((n) => ({ key: n, label: tagLabel(n), isNew: false })),
      ...state.draft.newTags.map((n) => ({ key: n, label: n, isNew: true })),
    ];
    if (!chips.length) chipsEl.append(h('li', { class: 'muted', text: t('capture.noTags') }));
    for (const c of chips) {
      chipsEl.append(h('li', {}, h('button', { type: 'button', class: 'chip', 'aria-label': t('capture.removeTag', { name: c.label }), onclick: () => {
        if (c.isNew) removeNewTag(state.draft, c.key);
        else removeTag(state.draft, c.key);
        ctx.saveDraftSoon();
        drawChips();
        drawSuggestions();
        pickerInput.focus();
      } }, c.label + (c.isNew ? ' (' + t('capture.newTag') + ')' : ''), h('span', { class: 'x', 'aria-hidden': 'true', text: ' x' }))));
    }
  }

  function chooseTag(tag) {
    addTag(state.draft, tag);
    afterPick();
  }

  function afterPick() {
    state.recent = pushRecent(state.recent, [...state.draft.tags]);
    ctx.saveRecent();
    ctx.saveDraftSoon();
    pickerInput.value = '';
    drawChips();
    drawSuggestions();
    pickerInput.focus();
  }

  function submitInput() {
    const r = resolveInput(state.tagData, pickerInput.value);
    if (!r) return;
    if (r.tag) addTag(state.draft, r.tag);
    else addNewTag(state.draft, r.newTag);
    afterPick();
  }

  function drawSuggestions() {
    clear(suggestEl);
    const q = pickerInput.value;
    const lang = state.settings.tagLang;
    const taken = new Set(state.draft.tags);
    const found = searchTags(state.tagData, q, lang, state.recent).filter((x) => !taken.has(x.name)).slice(0, 8);
    for (const tag of found) {
      const main = displayName(tag, lang);
      const other = lang === 'ru' ? tag.name : tag.ru;
      suggestEl.append(h('li', {}, h('button', { type: 'button', class: 'row', onclick: () => chooseTag(tag.name) }, h('span', { text: main }), other && other !== main ? h('span', { class: 'muted', text: other }) : null)));
    }
    const r = resolveInput(state.tagData, q);
    if (r && r.newTag && !state.draft.newTags.includes(r.newTag)) {
      suggestEl.append(h('li', {}, h('button', { type: 'button', class: 'row', onclick: submitInput }, t('capture.createTag', { name: r.newTag }))));
    }
    if (!suggestEl.children.length) suggestEl.append(h('li', { class: 'muted', text: t('capture.noMatches') }));
  }

  function drawAttachments() {
    clear(attachEl);
    const items = state.draft.attachments;
    if (!items.length) return;
    const list = h('ul', { class: 'plain', 'aria-label': t('capture.attachments') });
    items.forEach((a, i) => {
      list.append(h('li', { class: 'row-line' }, h('span', { class: 'grow' }, h('span', { text: a.name }), h('span', { class: 'muted', text: ' ' + formatSize(a.bytes.length) })), h('button', { type: 'button', 'aria-label': t('capture.removeFile', { name: a.name }), onclick: () => {
        state.draft.attachments.splice(i, 1);
        ctx.saveDraftSoon();
        drawAttachments();
      } }, t('common.remove'))));
    });
    const total = totalBytes(items);
    const st = sizeState(total);
    attachEl.append(list, h('p', { class: st === 'ok' ? 'muted' : 'error', text: t('capture.total', { size: formatSize(total) }) + (st === 'warn' ? ' ' + t('capture.warnLarge') : st === 'refuse' ? ' ' + t('capture.tooLarge') : '') }));
  }

  function tryAdd(list) {
    const have = totalBytes(state.draft.attachments);
    const add = totalBytes(list);
    if (have + add > MAX_BYTES) {
      say(t('capture.tooLargeAdd', { size: formatSize(have + add) }), 'error');
      return false;
    }
    state.draft.attachments.push(...list);
    ctx.saveDraftSoon();
    drawAttachments();
    return true;
  }

  async function pickFiles(input, photo) {
    const files = [...input.files];
    input.value = '';
    if (!files.length) return;
    say(t('capture.processing'));
    const out = [];
    try {
      let n = state.draft.attachments.filter((a) => /^photo-\d+\./.test(a.name)).length;
      for (const f of files) out.push(await fileToAttachment(f, photo ? { photoBase: `photo-${++n}` } : {}));
    } catch (e) {
      say(t('capture.fileFailed'), 'error');
      return;
    }
    if (tryAdd(out)) say(t('capture.added', { n: out.length }));
  }

  async function doVoice() {
    const r = await openVoice({ t, lang: state.settings.uiLang, wantDraft: state.settings.voiceDraft });
    if (r) {
      if (tryAdd([r.attachment]) && r.draftText) setText(state.draft.text.trim() ? state.draft.text.replace(/\s+$/, '') + '\n' + r.draftText : r.draftText);
    }
    focusAfter();
  }

  async function doSketch() {
    const r = await openSketch(t);
    if (r) tryAdd(r);
    focusAfter();
  }

  function focusAfter() {
    area.focus();
  }

  async function save() {
    const d = state.draft;
    if (isEmpty(d)) {
      say(t('capture.empty'), 'error');
      area.focus();
      return;
    }
    let item;
    try {
      item = buildItem({ text: d.text, tags: d.tags, newTags: d.newTags, device: state.settings.device, lang: state.settings.uiLang, attachments: d.attachments.map((a) => ({ name: a.name, mime: a.mime, bytes: a.bytes })) });
      await ctx.queue.add(item);
    } catch (e) {
      say(e.kind === 'toolarge' ? t('capture.tooLarge') : t('capture.saveFailed', { reason: e.message }), 'error');
      return;
    }
    state.draft = emptyDraft();
    await ctx.clearDraft();
    area.value = '';
    grow();
    drawChips();
    drawAttachments();
    drawSuggestions();
    say(t('capture.queued'), 'ok');
    ctx.kick();
    area.focus();
  }

  function fileInput(accept, photo, multiple) {
    const input = h('input', { type: 'file', accept, class: 'hidden-input', tabindex: '-1', 'aria-hidden': 'true', multiple: multiple, capture: photo ? 'environment' : null });
    input.addEventListener('change', () => pickFiles(input, photo));
    return input;
  }

  function render() {
    clear(el);
    heading = h('h2', { id: 'cap-title', tabindex: '-1', text: t('capture.title') });
    area = h('textarea', { id: 'note', class: 'note', rows: '5', placeholder: t('capture.placeholder'), 'aria-label': t('capture.textLabel'), autocomplete: 'off', value: state.draft.text });
    area.addEventListener('input', () => {
      state.draft.text = area.value;
      grow();
      ctx.saveDraftSoon();
    });
    const photoInput = fileInput('image/*', true, false);
    const fileIn = fileInput('*/*', false, true);
    const actions = h('div', { class: 'actions' },
      h('button', { type: 'button', id: 'btn-voice', onclick: doVoice }, t('capture.voice')),
      h('button', { type: 'button', id: 'btn-sketch', onclick: doSketch }, t('capture.sketch')),
      h('button', { type: 'button', id: 'btn-photo', onclick: () => photoInput.click() }, t('capture.photo')),
      h('button', { type: 'button', id: 'btn-file', onclick: () => fileIn.click() }, t('capture.file')),
      photoInput,
      fileIn,
    );
    chipsEl = h('ul', { class: 'chips plain', 'aria-label': t('capture.selectedTags') });
    pickerInput = h('input', { type: 'search', id: 'tag-input', class: 'field', 'aria-label': t('capture.tagSearch'), placeholder: t('capture.tagSearch'), autocomplete: 'off', enterkeyhint: 'done' });
    pickerInput.addEventListener('input', drawSuggestions);
    pickerInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        submitInput();
      }
    });
    suggestEl = h('ul', { class: 'plain suggest', 'aria-label': t('capture.suggestions') });
    attachEl = h('div', { id: 'attachments' });
    statusEl = h('p', { id: 'cap-status', class: 'status', role: 'status', 'aria-live': 'polite' });
    el.append(
      heading,
      area,
      actions,
      h('h3', { text: t('capture.tags') }),
      chipsEl,
      pickerInput,
      suggestEl,
      attachEl,
      h('button', { type: 'button', id: 'btn-save', class: 'primary big', onclick: save }, t('capture.save')),
      statusEl,
    );
    drawChips();
    drawSuggestions();
    drawAttachments();
    requestAnimationFrame(grow);
  }

  render();
  return {
    el,
    render,
    focus: () => heading.focus(),
    say,
    refreshTags: () => {
      drawChips();
      drawSuggestions();
    },
    reloadDraft: () => {
      area.value = state.draft.text;
      grow();
      drawChips();
      drawAttachments();
      drawSuggestions();
    },
  };
}
