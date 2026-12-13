export const MIME_ORDER = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];

export function pickMime(recorderClass = globalThis.MediaRecorder) {
  if (!recorderClass || typeof recorderClass.isTypeSupported !== 'function') return '';
  for (const m of MIME_ORDER) if (recorderClass.isTypeSupported(m)) return m;
  return '';
}

export function voiceName(mime) {
  return /mp4/i.test(mime || '') ? 'voice.m4a' : 'voice.webm';
}

export function formatTime(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function errorKey(error) {
  const name = error && error.name;
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') return 'voice.denied';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'voice.nomic';
  if (name === 'NotReadableError' || name === 'AbortError') return 'voice.busy';
  return 'voice.failed';
}

export function isSupported(nav = globalThis.navigator, recorderClass = globalThis.MediaRecorder) {
  return Boolean(nav && nav.mediaDevices && typeof nav.mediaDevices.getUserMedia === 'function' && recorderClass);
}

export async function startRecording({ lang, wantDraft, onDraft, onTick, nav = navigator, Recorder = globalThis.MediaRecorder, Speech = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition } = {}) {
  const stream = await nav.mediaDevices.getUserMedia({ audio: true });
  const mime = pickMime(Recorder);
  let recorder;
  try {
    recorder = mime ? new Recorder(stream, { mimeType: mime }) : new Recorder(stream);
  } catch (e) {
    stream.getTracks().forEach((t) => t.stop());
    throw e;
  }
  const chunks = [];
  let startedAt = performance.now();
  let accumulated = 0;
  let running = true;
  let draftText = '';
  let recognition = null;
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size) chunks.push(e.data);
  };
  const elapsed = () => (accumulated + (running ? performance.now() - startedAt : 0)) / 1000;
  const timer = setInterval(() => onTick && onTick(elapsed()), 250);
  if (wantDraft && Speech) {
    try {
      recognition = new Speech();
      recognition.lang = lang === 'ru' ? 'ru-RU' : 'en-US';
      recognition.continuous = true;
      recognition.interimResults = false;
      recognition.onresult = (e) => {
        for (let i = e.resultIndex; i < e.results.length; i++) {
          if (e.results[i].isFinal) {
            draftText += (draftText ? ' ' : '') + e.results[i][0].transcript.trim();
            if (onDraft) onDraft(draftText);
          }
        }
      };
      recognition.onerror = () => {};
      recognition.onend = () => {
        if (recognition && running) {
          try {
            recognition.start();
          } catch {
            recognition = null;
          }
        }
      };
      recognition.start();
    } catch {
      recognition = null;
    }
  }
  recorder.start();
  function release() {
    clearInterval(timer);
    if (recognition) {
      const rec = recognition;
      recognition = null;
      try {
        rec.stop();
      } catch {
        recognition = null;
      }
    }
    stream.getTracks().forEach((t) => t.stop());
  }
  return {
    mime: mime || recorder.mimeType || '',
    canPause: typeof recorder.pause === 'function',
    pause() {
      if (running && recorder.state === 'recording') {
        recorder.pause();
        accumulated += performance.now() - startedAt;
        running = false;
      }
    },
    resume() {
      if (!running && recorder.state === 'paused') {
        recorder.resume();
        startedAt = performance.now();
        running = true;
      }
    },
    isPaused: () => !running,
    stop() {
      return new Promise((resolve, reject) => {
        const seconds = elapsed();
        recorder.onstop = async () => {
          release();
          const type = recorder.mimeType || mime || 'audio/webm';
          const blob = new Blob(chunks, { type });
          resolve({ bytes: new Uint8Array(await blob.arrayBuffer()), mime: type, seconds, draftText });
        };
        recorder.onerror = (e) => {
          release();
          reject(e.error || new Error('recording failed'));
        };
        running = false;
        try {
          recorder.stop();
        } catch (e) {
          release();
          reject(e);
        }
      });
    },
    cancel() {
      running = false;
      recorder.onstop = null;
      try {
        if (recorder.state !== 'inactive') recorder.stop();
      } catch {
        running = false;
      }
      release();
    },
  };
}
