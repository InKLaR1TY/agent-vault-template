import { h, clear } from './dom.js';
import { startRecording, voiceName, formatTime, errorKey, isSupported } from './voice.js';

export function openVoice({ t, lang, wantDraft, env = {} }) {
  return new Promise((resolve) => {
    const previous = document.activeElement;
    const dlg = h('dialog', { class: 'full', 'aria-label': t('voice.title') });
    const body = h('div', { class: 'panel' });
    const live = h('p', { role: 'status', 'aria-live': 'polite', class: 'status' });
    dlg.append(h('h2', { text: t('voice.title') }), body, live);
    let rec = null;
    let result = null;
    let url = '';
    function close(value) {
      if (rec) rec.cancel();
      rec = null;
      if (url) URL.revokeObjectURL(url);
      dlg.close();
      dlg.remove();
      if (previous && previous.focus) previous.focus();
      resolve(value);
    }
    dlg.addEventListener('cancel', (e) => {
      e.preventDefault();
      close(null);
    });
    function showError(key) {
      clear(body);
      live.textContent = '';
      body.append(h('p', { class: 'error', role: 'alert', text: t(key) }), h('button', { type: 'button', class: 'primary', onclick: () => close(null) }, t('common.close')));
      body.querySelector('button').focus();
    }
    function showIdle() {
      clear(body);
      const start = h('button', { type: 'button', class: 'primary big', onclick: begin }, t('voice.record'));
      body.append(start, h('button', { type: 'button', onclick: () => close(null) }, t('common.cancel')));
      start.focus();
    }
    async function begin() {
      try {
        rec = await startRecording({ lang, wantDraft, onTick: (s) => timer && (timer.textContent = formatTime(s)), ...env });
      } catch (e) {
        showError(errorKey(e));
        return;
      }
      showRecording();
    }
    let timer = null;
    function showRecording() {
      clear(body);
      timer = h('p', { class: 'timer', 'aria-hidden': 'true', text: '00:00' });
      const pauseBtn = h('button', { type: 'button', onclick: () => {
        if (rec.isPaused()) {
          rec.resume();
          pauseBtn.textContent = t('voice.pause');
          live.textContent = t('voice.recording');
        } else {
          rec.pause();
          pauseBtn.textContent = t('voice.resume');
          live.textContent = t('voice.paused');
        }
      } }, t('voice.pause'));
      const stopBtn = h('button', { type: 'button', class: 'primary big', onclick: async () => {
        stopBtn.disabled = true;
        try {
          result = await rec.stop();
          rec = null;
        } catch (e) {
          rec = null;
          showError('voice.failed');
          return;
        }
        showReview();
      } }, t('voice.stop'));
      body.append(...[timer, stopBtn, rec.canPause ? pauseBtn : null, h('button', { type: 'button', onclick: () => close(null) }, t('voice.discard'))].filter(Boolean));
      live.textContent = t('voice.recording');
      stopBtn.focus();
    }
    function showReview() {
      clear(body);
      live.textContent = '';
      if (!result.bytes.length) {
        showError('voice.empty');
        return;
      }
      url = URL.createObjectURL(new Blob([result.bytes], { type: result.mime }));
      const keep = h('button', { type: 'button', class: 'primary big', onclick: () => close({ attachment: { name: voiceName(result.mime), mime: result.mime, bytes: result.bytes }, draftText: result.draftText }) }, t('voice.keep'));
      body.append(...[
        h('p', { text: t('voice.length', { time: formatTime(result.seconds) }) }),
        h('audio', { controls: true, src: url, 'aria-label': t('voice.preview') }),
        result.draftText ? h('p', { class: 'muted', text: result.draftText }) : null,
        keep,
        h('button', { type: 'button', onclick: () => { URL.revokeObjectURL(url); url = ''; showIdle(); } }, t('voice.again')),
        h('button', { type: 'button', onclick: () => close(null) }, t('voice.discard')),
      ].filter(Boolean));
      keep.focus();
    }
    document.body.append(dlg);
    dlg.showModal();
    if (!isSupported(env.nav, env.Recorder)) showError('voice.unsupported');
    else showIdle();
  });
}
