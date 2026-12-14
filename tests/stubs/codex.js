'use strict';
const fs = require('fs');
const path = require('path');
const args = process.argv.slice(2);
let input = '';
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => {
  const mode = process.env.STUB_MODE || 'ok';
  if (process.env.STUB_LOG) fs.appendFileSync(process.env.STUB_LOG, JSON.stringify({ worker: 'codex', args, input, cwd: process.cwd() }) + '\n');
  const out = args[args.indexOf('-o') + 1];
  const emit = (o) => process.stdout.write(JSON.stringify(o) + '\n');
  emit({ type: 'thread.started', thread_id: 'thread-stub-1' });
  if (process.env.STUB_WRITE) fs.writeFileSync(path.join(process.cwd(), process.env.STUB_WRITE), 'written by stub\n');
  const text = process.env.STUB_TEXT || 'stub codex done';
  if (mode === 'sleep') { setTimeout(() => {}, 60000); return; }
  emit({ type: 'item.completed', item: { type: 'command_execution', command: 'echo hi', exit_code: 0 } });
  emit({ type: 'item.completed', item: { type: 'agent_message', text } });
  const big = mode === 'hog' ? 9000000 : 1200;
  emit({ type: 'turn.completed', usage: { input_tokens: big + 300, cached_input_tokens: 300, output_tokens: 50 } });
  if (mode === 'hog') { setTimeout(() => {}, 60000); return; }
  if (out) fs.writeFileSync(out, text);
});
