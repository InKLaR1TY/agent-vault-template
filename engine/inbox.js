'use strict';
const fs = require('fs');
const path = require('path');

const HIDDEN = '(line hidden: possible secret)';
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const FIRST_MAX = 80;

module.exports = function inbox({ VAULT, V, hasSecret }) {
  const DIR = path.join(VAULT, 'inbox', 'phone');
  const read = (f) => { try { return fs.readFileSync(f, 'utf8').replace(/^﻿/, ''); } catch { return ''; } };
  const ls = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }); } catch { return []; } };

  function sizeOf(dir) {
    let n = 0;
    for (const e of ls(dir)) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) n += sizeOf(f);
      else { try { n += fs.statSync(f).size; } catch { /* ignore */ } }
    }
    return n;
  }

  const human = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);

  function names() {
    return ls(DIR).filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => e.name).sort();
  }

  const pending = () => names().length;

  function parseItem(text) {
    const lines = text.split(/\r?\n/);
    if (lines[0] !== '---') return { meta: {}, body: text, ok: false };
    const end = lines.indexOf('---', 1);
    if (end < 0) return { meta: {}, body: text, ok: false };
    const meta = {};
    for (const l of lines.slice(1, end)) {
      const m = l.match(/^([A-Za-z_][\w-]*):[ \t]*(.*)$/);
      if (m) meta[m[1]] = m[2].trim();
    }
    return { meta, body: lines.slice(end + 1).join('\n'), ok: true };
  }

  const list = (v) => String(v || '').replace(/^\[|\]$/g, '').split(',').map((s) => s.trim().replace(/^["']|["']$/g, '')).filter(Boolean);

  function visible(text) {
    let key = false;
    return text.split(/\r?\n/).map((l) => {
      if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(l)) { key = !/-----END [A-Z ]*PRIVATE KEY-----/.test(l); return HIDDEN; }
      if (key) { if (/-----END [A-Z ]*PRIVATE KEY-----/.test(l)) key = false; return HIDDEN; }
      return hasSecret(l) ? HIDDEN : l;
    }).join('\n');
  }

  function firstLine(body) {
    const l = body.split(/\r?\n/).find((x) => x.trim()) || '';
    return visible(l.trim()).slice(0, FIRST_MAX);
  }

  function summary(name) {
    const dir = path.join(DIR, name);
    const file = path.join(dir, 'item.md');
    const size = human(sizeOf(dir));
    if (!fs.existsSync(file)) return `${name}  ?  -  ${size}  (malformed: no item.md)`;
    const it = parseItem(read(file));
    if (!it.ok) return `${name}  ?  -  ${size}  (malformed: no frontmatter) ${firstLine(it.body)}`;
    const tags = list(it.meta.tags).map((t) => '#' + t).join(' ') || '-';
    const fresh = list(it.meta.new_tags);
    return `${name}  ${it.meta.type || '?'}  ${tags}${fresh.length ? ` new: ${fresh.join(',')}` : ''}  ${size}  ${firstLine(it.body)}`;
  }

  function target(id) {
    const name = String(id || '').trim();
    if (!name) throw new Error('usage: inbox show|done <id>');
    if (!NAME_RE.test(name) || name.includes('..')) throw new Error(`not a valid inbox id: ${name}`);
    const dir = path.join(DIR, name);
    let st;
    try { st = fs.lstatSync(dir); } catch { throw new Error(`no such inbox item: ${name}`); }
    if (!st.isDirectory() || st.isSymbolicLink()) throw new Error(`not an inbox item folder: ${name}`);
    return dir;
  }

  function show(id) {
    const dir = target(id);
    const name = path.basename(dir);
    const file = path.join(dir, 'item.md');
    const out = [`Inbox item ${name}`];
    if (fs.existsSync(file)) {
      const it = parseItem(read(file));
      if (!it.ok) out.push('Warning: item.md has no valid frontmatter.');
      out.push('', visible(read(file)).trim());
    } else out.push('Warning: no item.md in this folder.');
    const files = ls(dir).filter((e) => e.isFile() && e.name !== 'item.md');
    out.push('', files.length ? 'Attachments:' : 'Attachments: none');
    for (const e of files) out.push(`- ${e.name} (${human(fs.statSync(path.join(dir, e.name)).size)})`);
    return out.join('\n');
  }

  function done(id) {
    const dir = target(id);
    fs.rmSync(dir, { recursive: true, force: true });
    return `Removed inbox item ${path.basename(dir)}. Run ${V} sync now to publish the removal.`;
  }

  function listAll() {
    const all = names();
    if (!all.length) return 'The phone inbox is empty.';
    return [`Phone inbox: ${all.length} pending (${V} inbox show <id>; after sorting: ${V} inbox done <id>)`, ...all.map(summary)].join('\n');
  }

  function command(o) {
    const sub = o._[1];
    if (!sub) return listAll();
    if (sub === 'show') return show(o._[2]);
    if (sub === 'done') return done(o._[2]);
    throw new Error('usage: inbox [show <id> | done <id>]');
  }

  const block = () => { const n = pending(); return n ? [`Phone inbox: ${n} pending, run ${V} inbox`] : []; };

  return { command, block, pending, show, done };
};
