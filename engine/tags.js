'use strict';
const fs = require('fs');
const path = require('path');

const DAY = 24 * 3600 * 1000;
const NOT_TAGS = new Set(['include', 'define', 'ifdef', 'ifndef', 'endif', 'pragma', 'if', 'else', 'elif', 'region', 'endregion', 'error', 'warning', 'import', 'todo', 'fixme', 'index']);
const HEX = /^(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/;
const TAG_RE = /(^|[\s(,;>])#([a-z][a-z0-9-]{1,30})(?![A-Za-z0-9_-])/g;
const ENTRY_RE = /^- (\d{4}-\d\d-\d\d)\s+(.+)$/;
const SKIP = ['assets', 'node_modules', 'backfill'];
const LATER_MAX = 60;
const LATER_OLD_DAYS = 60;
const PRINT = 30;
const SUBS = new Set(['add', 'done', 'tags', 'due']);

module.exports = function tags({ VAULT, BASE, hasSecret }) {
  const read = (f) => { try { return fs.readFileSync(f, 'utf8').replace(/^﻿/, ''); } catch { return ''; } };
  const ls = (d) => { try { return fs.readdirSync(d, { withFileTypes: true }); } catch { return []; } };
  const rel = (f) => path.relative(VAULT, f).split(path.sep).join('/');
  const V = `node "${path.join(BASE, 'vault.js').replace(/\\/g, '/')}"`;
  const LATER = path.join(VAULT, 'me', 'later.md');
  const VOCAB = path.join(VAULT, '_system', 'tags.md');
  const registry = () => { try { return JSON.parse(read(path.join(VAULT, '_system', 'projects.json'))); } catch { return {}; } };
  const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const age = (date) => Math.floor((Date.now() - Date.parse(date + 'T00:00:00')) / DAY);

  function walk(dir, skip) {
    let out = [];
    for (const e of ls(dir)) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) { if (!e.name.startsWith('.') && !(skip || SKIP).includes(e.name)) out = out.concat(walk(f, skip)); }
      else if (e.name.toLowerCase().endsWith('.md')) out.push(f);
    }
    return out;
  }

  function normTags(csv) {
    return [...new Set(String(csv || '').split(/[,\s]+/).map((t) => t.replace(/^#/, '').toLowerCase()).filter(Boolean))];
  }

  const tagsIn = (s) => {
    const out = [];
    for (const m of String(s).matchAll(TAG_RE)) {
      const t = m[2].replace(/-+$/, '');
      if (!HEX.test(t) && !NOT_TAGS.has(t)) out.push(t);
    }
    return [...new Set(out)];
  };

  const fileTags = (f) => {
    const head = read(f).split(/\r?\n/).slice(0, 12).join('\n');
    const m = head.match(/^tags:[ \t]*(.*)$/mi);
    if (!m) return [];
    return m[1].includes('#') ? tagsIn(' ' + m[1]) : normTags(m[1]).filter((t) => /^[a-z][a-z0-9-]+$/.test(t));
  };

  const slugOf = (f) => { const m = rel(f).match(/^projects\/([^/]+)\//); return m ? m[1] : null; };

  const RU_RE = /\s*\|\s*ru\s*:\s*(.*)$/i;

  function vocabEntries() {
    const out = [];
    let group = '';
    for (const l of read(VOCAB).split(/\r?\n/)) {
      const h = l.match(/^#{2,}\s+(.*?)\s*$/);
      if (h) { group = h[1]; continue; }
      const m = l.match(/^-\s*#?([a-z][a-z0-9-]*)\s*:\s*(.*)$/);
      if (!m) continue;
      const ru = (m[2].match(RU_RE) || [])[1];
      out.push({ name: m[1], meaning: m[2].replace(RU_RE, '').trim(), ru: ru ? ru.trim() : '', group });
    }
    return out;
  }

  function vocabulary() {
    const v = new Map();
    for (const e of vocabEntries()) v.set(e.name, e.meaning);
    return v;
  }

  function translations() {
    const t = new Map();
    for (const e of vocabEntries()) if (e.ru) t.set(e.name, e.ru);
    return t;
  }

  const isProjectGroup = (g) => /^projects$/i.test(g);

  const known = () => { const v = vocabulary(); for (const s of Object.keys(registry())) v.set(s, v.get(s) || 'project'); return v; };

  function parseLater() {
    const out = [];
    read(LATER).split(/\r?\n/).forEach((l, i) => {
      const m = l.match(ENTRY_RE);
      if (!m) return;
      const text = m[2];
      const id = (text.match(/\^([a-z0-9]{3,8})\s*$/) || [])[1] || '';
      const due = (text.match(/@(\d{4}-\d\d-\d\d)/) || [])[1] || '';
      const title = text.replace(/\^[a-z0-9]{3,8}\s*$/, '').replace(/@\d{4}-\d\d-\d\d/, '').replace(/(^|\s)#[a-z][a-z0-9-]*/g, ' ').replace(/\s+/g, ' ').trim();
      out.push({ line: i, date: m[1], text, id, due, tags: tagsIn(' ' + text), title });
    });
    return out;
  }

  const show = (e, n) => `^${e.id || '-'} ${e.date}${e.due ? ' due ' + e.due : ''} ${e.tags.map((t) => '#' + t).join(' ')} - ${e.title.slice(0, n || 220)}`;

  function counts(entries) {
    const c = {};
    for (const e of entries) for (const t of e.tags) c[t] = (c[t] || 0) + 1;
    return Object.entries(c).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t, n]) => `#${t}(${n})`).join(' ');
  }

  function laterBlock(slug) {
    const all = parseLater();
    if (!all.length) return [];
    const mine = new Set([slug].filter(Boolean));
    if (slug) fileTags(path.join(VAULT, 'projects', slug, 'card.md')).forEach((t) => mine.add(t));
    const due = all.filter((e) => e.due && e.due <= today());
    const rel1 = all.filter((e) => !due.includes(e) && e.tags.some((t) => mine.has(t)));
    const out = [`Later list (me/later.md, ${all.length} postponed items; never read the whole file, query it: ${V} later [--tag a,b] [words]). Tags: ${counts(all)}`];
    if (due.length) out.push('Due now, tell the user when it fits:', ...due.slice(0, 5).map((e) => '- ' + show(e, 120)));
    if (rel1.length) out.push('Postponed items matching this project (mention only if relevant):', ...rel1.slice(0, 5).map((e) => '- ' + show(e, 120)));
    return out;
  }

  function laterAdd(o) {
    const text = String(o.text || '').replace(/\s*[\r\n]+\s*/g, ' / ').trim();
    if (!text) throw new Error('usage: later add --text "self-contained note: what, why postponed, options, what decides it" --tags a,b [--on YYYY-MM-DD]');
    if (hasSecret && hasSecret(text)) throw new Error('the text looks like it contains a secret (password, token or key): not stored; describe where it is kept instead');
    const list = normTags(o.tags);
    if (!list.length) throw new Error('--tags is required: at least one area or project tag plus a kind (idea, decision, buy, learn, risk, someday). See ' + V + ' tags');
    if (o.on && !/^\d{4}-\d\d-\d\d$/.test(o.on)) throw new Error('--on must be YYYY-MM-DD');
    const entries = parseLater();
    const norm = (s) => s.toLowerCase().replace(/\s+/g, ' ');
    const dup = entries.find((e) => norm(e.title) === norm(text.replace(/(^|\s)#[a-z][a-z0-9-]*/g, ' ').replace(/\s+/g, ' ').trim()));
    if (dup) return `Already there: ${show(dup)}`;
    const used = new Set(entries.map((e) => e.id));
    let id; do { id = Math.random().toString(36).slice(2, 6); } while (used.has(id) || id.length < 4);
    const line = `- ${today()} ${text} ${list.map((t) => '#' + t).join(' ')}${o.on ? ' @' + o.on : ''} ^${id}`;
    let body = read(LATER);
    if (!body.trim()) body = '# Later\nIdeas and decisions the user postponed. One line per item: `- date text #tags @revisit-date ^id`. Delete the line when the matter is closed (git keeps history). Do not read this whole file: use `' + V + ' later`.\n\n';
    fs.mkdirSync(path.dirname(LATER), { recursive: true });
    fs.writeFileSync(LATER, body.replace(/\s*$/, '\n') + line + '\n', 'utf8');
    const k = known();
    const unknown = list.filter((t) => !k.has(t));
    return `Added ^${id}.${unknown.length ? ` Unknown tag(s): ${unknown.map((t) => '#' + t).join(' ')}. Prefer existing tags (${V} tags) or add the new one to _system/tags.md.` : ''}`;
  }

  function laterDone(ref) {
    if (!ref) throw new Error('usage: later done <id or unique words of the item>');
    const entries = parseLater();
    const r = ref.replace(/^\^/, '').toLowerCase();
    let hit = entries.filter((e) => e.id === r);
    if (!hit.length) hit = entries.filter((e) => e.text.toLowerCase().includes(r));
    if (hit.length !== 1) throw new Error(hit.length ? 'several items match, use the id:\n' + hit.map((e) => show(e, 100)).join('\n') : 'no such item: ' + ref);
    const lines = read(LATER).split(/\r?\n/);
    lines.splice(hit[0].line, 1);
    fs.writeFileSync(LATER, lines.join('\n'), 'utf8');
    return `Removed: ${show(hit[0], 120)}`;
  }

  function later(o) {
    const sub = SUBS.has(o._[1]) ? o._[1] : '';
    if (sub === 'add') return laterAdd(o);
    if (sub === 'done') return laterDone(o._.slice(2).join(' '));
    const entries = parseLater();
    if (!entries.length) return 'The later list is empty.';
    if (sub === 'tags') return counts(entries);
    let list = entries;
    const want = normTags(o.tag);
    if (want.length) list = list.filter((e) => (o.any ? want.some((t) => e.tags.includes(t)) : want.every((t) => e.tags.includes(t))));
    if (sub === 'due') list = list.filter((e) => e.due && e.due <= today());
    const terms = (sub ? o._.slice(2) : o._.slice(1)).join(' ').toLowerCase().split(/\s+/).filter(Boolean);
    if (terms.length) list = list.filter((e) => terms.every((t) => e.text.toLowerCase().includes(t)));
    if (!list.length) return 'Nothing matches. Tags in use: ' + counts(entries);
    list = list.slice().sort((a, b) => b.date.localeCompare(a.date));
    const out = list.slice(0, PRINT).map((e) => '- ' + show(e));
    if (list.length > PRINT) out.push(`(${list.length - PRINT} older items: narrow with --tag or words)`);
    if (!want.length && !terms.length && !sub) out.unshift('Tags: ' + counts(entries));
    return out.join('\n');
  }

  function implicit(f) { const s = slugOf(f); return s ? [s] : []; }

  function openTasks() {
    const out = [];
    for (const e of ls(path.join(VAULT, 'projects'))) {
      for (const t of ls(path.join(VAULT, 'projects', e.name, 'tasks'))) {
        const f = path.join(VAULT, 'projects', e.name, 'tasks', t.name);
        if (t.name.endsWith('.md') && /^status:[ \t]*(open|queued|running)/m.test(read(f).slice(0, 600))) out.push(f);
      }
    }
    return out;
  }

  function scanTargets(opts) {
    let files = walk(VAULT, opts.all ? ['assets', 'node_modules'] : SKIP);
    if (!opts.all) files = files.filter((f) => !rel(f).includes('/tasks/')).concat(openTasks());
    if (opts.project) files = files.filter((f) => rel(f).startsWith(`projects/${opts.project}/`) || rel(f).startsWith(`my-notes/${opts.project}/`));
    if (!opts.all) files = files.filter((f) => path.basename(f) !== 'archive.md' && rel(f) !== '_system/audit.md');
    return files;
  }

  function byTag(tagList, words, opts) {
    const want = normTags(tagList);
    if (!want.length) throw new Error('usage: find --tag a[,b] [words] [--any] [--project slug]');
    const test = (have) => (opts.any ? want.some((t) => have.includes(t)) : want.every((t) => have.includes(t)));
    const terms = words.join(' ').toLowerCase().split(/\s+/).filter(Boolean);
    const inTerms = (s) => !terms.length || terms.some((t) => s.toLowerCase().includes(t));
    const label = want.map((t) => '#' + t).join(opts.any ? ' or ' : ' ');
    const fileHits = [];
    const lineHits = [];
    for (const f of scanTargets(opts)) {
      const r = rel(f);
      const lines = read(f).split(/\r?\n/);
      const fileLevel = test(fileTags(f).concat(implicit(f)));
      const heads = [];
      lines.forEach((l, i) => { const m = l.match(/^(#{1,6})\s/); if (m) heads.push({ i, depth: m[1].length }); });
      let shown = 0;
      lines.forEach((l, i) => {
        const have = tagsIn(' ' + l);
        if (!have.length || !test(have) || /^Tags:/.test(l)) return;
        const h = heads.find((x) => x.i === i);
        if (h && inTerms(l)) {
          const next = heads.find((x) => x.i > i && x.depth <= h.depth);
          lineHits.push(`${r}:${i + 1}-${next ? next.i : lines.length}: [section] ${l.replace(/(^|\s)#[a-z][a-z0-9-]*/g, ' ').replace(/^#+\s*/, '').trim()}`);
          shown++;
        } else if (!h && inTerms(l)) { lineHits.push(`${r}:${i + 1}: ${l.trim().slice(0, 200)}`); shown++; }
      });
      if (fileLevel) {
        const body = lines.join('\n');
        if (!terms.length || terms.some((t) => body.toLowerCase().includes(t))) {
          const when = (body.match(/^When:[ \t]*(.+)$/m) || [])[1];
          const fmEnd = lines[0] === '---' ? lines.indexOf('---', 1) + 1 : 0;
          const title = (lines.slice(fmEnd).find((l) => l.trim() && !/^Tags:/.test(l)) || r).replace(/^#+\s*/, '');
          fileHits.push(`- ${r} - ${title.slice(0, 80)}${when ? ' - ' + when.slice(0, 110) : ''}`);
        }
      }
    }
    if (!fileHits.length && !lineHits.length) return `Nothing tagged ${label}${terms.length ? ' with ' + terms.join(' ') : ''}. Tags in use: ${V} tags`;
    const out = [];
    if (fileHits.length) out.push(`Files tagged ${label} (open the one you need):`, ...fileHits.slice(0, PRINT));
    if (lineHits.length) out.push(`Tagged sections and lines (path:from-to, read only that range):`, ...lineHits.slice(0, PRINT));
    return out.join('\n');
  }

  function usage() {
    const file = {};
    const line = {};
    const where = {};
    const bump = (m, t) => { m[t] = (m[t] || 0) + 1; };
    for (const f of walk(VAULT, ['assets', 'node_modules', 'backfill', 'inbox'])) {
      if (rel(f) === '_system/tags.md' || rel(f) === '_system/audit.md') continue;
      fileTags(f).forEach((t) => { bump(file, t); where[t] = where[t] || rel(f); });
      read(f).split(/\r?\n/).forEach((l) => { if (!/^Tags:/.test(l)) tagsIn(' ' + l).forEach((t) => { bump(line, t); where[t] = where[t] || rel(f); }); });
    }
    const later = {};
    parseLater().forEach((e) => e.tags.forEach((t) => bump(later, t)));
    return { file, line, later, where };
  }

  function tagsReport() {
    const k = known();
    const { file, line, later, where } = usage();
    const projectSlugs = new Set(Object.keys(registry()));
    const rows = [...k.entries()].filter(([t]) => !projectSlugs.has(t) || file[t] || line[t]).map(([t, m]) => `#${t}  files ${file[t] || 0}  lines ${line[t] || 0}  later ${later[t] || 0}  ${m}`);
    const unknown = Object.keys({ ...file, ...line }).filter((t) => !k.has(t)).map((t) => `#${t} (first seen in ${where[t]})`);
    return [`Tag vocabulary (_system/tags.md; project slugs are tags too). Usage: ${V} find --tag a,b [words]  |  ${V} later --tag a`, ...rows, ...(unknown.length ? ['', 'Tags used but not in the vocabulary (add them or switch to an existing tag):', ...unknown.map((x) => '- ' + x)] : [])].join('\n');
  }

  function auditTags(add) {
    const k = known();
    const noTags = (r) => r.startsWith('playbooks/') || /^projects\/[^/]+\/(reference\/.+|card|decisions)\.md$/.test(r) || r === 'shared/services.md';
    const seen = {};
    for (const f of walk(VAULT, ['assets', 'node_modules', 'backfill', 'my-notes', 'inbox'])) {
      const r = rel(f);
      if (r === '_system/tags.md' || r === '_system/audit.md') continue;
      if (r.includes('/tasks/')) {
        if (/^status:[ \t]*(open|queued|running)/m.test(read(f).slice(0, 600)) && !fileTags(f).length) add('Tags', `${r}: open task without a "tags:" line`);
        continue;
      }
      if ((noTags(r) || r.endsWith('/archive.md')) && !fileTags(f).length) add('Tags', `${r}: no "Tags:" line (add 2-4 tags from ${V} tags)`);
      if (r.endsWith('/archive.md')) continue;
      read(f).split(/\r?\n/).forEach((l, i) => tagsIn(' ' + l.replace(/^Tags:/, ' ')).forEach((t) => { if (!k.has(t) && !seen[t]) seen[t] = `${r}:${i + 1}`; }));
    }
    for (const [t, where] of Object.entries(seen)) add('Tags', `#${t} is not in _system/tags.md (first seen ${where})`);
    const ru = translations();
    if (ru.size) for (const e of vocabEntries()) if (!ru.has(e.name) && !isProjectGroup(e.group)) add('Tags', `#${e.name} has no "| ru:" name in _system/tags.md`);
    const entries = parseLater();
    if (entries.length > LATER_MAX) add('Tags', `me/later.md has ${entries.length} items (limit ${LATER_MAX}): ask the user which are still wanted`);
    for (const e of entries) {
      if (!e.tags.length) add('Tags', `me/later.md: item without tags: ${e.title.slice(0, 80)}`);
      if (!e.id) add('Tags', `me/later.md: item without id: ${e.title.slice(0, 80)}`);
      if (e.due && e.due <= today()) add('Tags', `me/later.md: revisit date passed (${e.due}): ${show(e, 100)}`);
      else if (!e.due && age(e.date) > LATER_OLD_DAYS) add('Tags', `me/later.md: waiting ${age(e.date)} days, ask the user if it is still wanted: ${show(e, 100)}`);
    }
  }

  function phoneTags() {
    const entries = vocabEntries();
    if (!entries.length && !Object.keys(registry()).length) return 'nothing to write';
    const u = usage();
    const tags = entries.filter((e) => !isProjectGroup(e.group)).map((e) => ({ name: e.name, ru: e.ru || null, meaning: e.meaning, meaning_ru: null, group: e.group, uses: (u.file[e.name] || 0) + (u.line[e.name] || 0) }));
    const ruOf = new Map(entries.filter((e) => isProjectGroup(e.group)).map((e) => [e.name, e.ru || null]));
    const slugs = [...new Set([...Object.keys(registry()), ...ruOf.keys()])];
    const projects = slugs.map((slug) => ({ slug, ru: ruOf.get(slug) || null }));
    const file = path.join(VAULT, '_system', 'phone-tags.json');
    let prev = null;
    try { prev = JSON.parse(read(file)); } catch { /* none yet */ }
    const same = prev && JSON.stringify({ tags: prev.tags, projects: prev.projects }) === JSON.stringify({ tags, projects });
    if (same) return 'phone-tags.json is up to date';
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ updated: new Date().toISOString(), tags, projects }, null, 2) + '\n', 'utf8');
    return `phone-tags.json written (${tags.length} tags, ${projects.length} projects)`;
  }

  const projectTags = (slug) => fileTags(path.join(VAULT, 'projects', slug, 'card.md'));

  return { laterBlock, later, byTag, tagsReport, auditTags, fileTags, tagsIn, norm: normTags, projectTags, vocabulary, translations, phoneTags };
};
