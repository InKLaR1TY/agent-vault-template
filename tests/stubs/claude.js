'use strict';
const fs = require('fs');
const path = require('path');
const args = process.argv.slice(2);
let input = '';
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => {
  const mode = process.env.STUB_MODE || 'ok';
  if (process.env.STUB_LOG) fs.appendFileSync(process.env.STUB_LOG, JSON.stringify({ worker: 'claude', args, input, cwd: process.cwd() }) + '\n');
  const emit = (o) => process.stdout.write(JSON.stringify(o) + '\n');
  emit({ type: 'system', subtype: 'init', session_id: 'sess-stub-1' });
  if (process.env.STUB_WRITE) fs.writeFileSync(path.join(process.cwd(), process.env.STUB_WRITE), 'written by stub\n');
  const text = process.env.STUB_TEXT || 'stub claude done';
  if (mode === 'sleep') { setTimeout(() => {}, 60000); return; }
  const big = mode === 'hog' ? 9000000 : 100;
  emit({ type: 'assistant', message: { id: 'm1', content: [{ type: 'text', text }], usage: { input_tokens: big, output_tokens: 40, cache_creation_input_tokens: 500, cache_read_input_tokens: 27000 } } });
  if (mode === 'hog') { setTimeout(() => {}, 60000); return; }
  emit({ type: 'result', subtype: 'success', is_error: false, result: text, session_id: 'sess-stub-1', total_cost_usd: 0.05, usage: { input_tokens: 100, output_tokens: 40, cache_creation_input_tokens: 500, cache_read_input_tokens: 27000 } });
});
