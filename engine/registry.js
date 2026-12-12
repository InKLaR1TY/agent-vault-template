'use strict';
const fs = require('fs');
const path = require('path');

const LOCAL_KEYS = ['path', 'also'];

module.exports = function registryFor(VAULT) {
  const shared = path.join(VAULT, '_system', 'projects.json');
  const local = path.join(VAULT, '_system', 'paths.local.json');
  const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch { return {}; } };
  const writeJson = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(o, null, 2) + '\n', 'utf8'); };
  const split = () => fs.existsSync(local);

  function read() {
    const s = readJson(shared);
    if (!split()) return s;
    const l = readJson(local);
    const out = {};
    for (const k of new Set([...Object.keys(s), ...Object.keys(l)])) out[k] = { ...(s[k] || {}), ...(l[k] || {}) };
    return out;
  }

  function write(reg) {
    if (!split()) { writeJson(shared, reg); return; }
    const s = {};
    const l = {};
    for (const [slug, entry] of Object.entries(reg)) {
      const a = {};
      const b = {};
      for (const [field, value] of Object.entries(entry)) (LOCAL_KEYS.includes(field) ? b : a)[field] = value;
      s[slug] = a;
      if (Object.keys(b).length) l[slug] = b;
    }
    writeJson(shared, s);
    writeJson(local, l);
  }

  function enableSplit() {
    if (split()) return false;
    const reg = readJson(shared);
    writeJson(local, {});
    write(reg);
    return true;
  }

  return { read, write, enableSplit, shared, local };
};
