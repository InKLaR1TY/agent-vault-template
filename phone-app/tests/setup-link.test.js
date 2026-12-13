import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSetupHash, applySetup } from '../lib/setup-link.js';

const TOKEN = 'x'.repeat(30);

test('a full link yields repo, branch, token, device and language', () => {
  const link = parseSetupHash(`#s=1&r=owner/vault&b=dev&t=${TOKEN}&d=My%20phone&l=ru`);
  assert.deepEqual(link, { repo: 'owner/vault', branch: 'dev', token: TOKEN, device: 'My phone', lang: 'ru' });
});

test('a repository-only link has no token', () => {
  assert.deepEqual(parseSetupHash('#s=1&r=owner/vault'), { repo: 'owner/vault' });
});

test('bad input is ignored', () => {
  assert.equal(parseSetupHash(''), null);
  assert.equal(parseSetupHash('#r=owner/vault'), null);
  assert.equal(parseSetupHash('#s=1&r=not-a-repo'), null);
  assert.equal(parseSetupHash('#s=1&r=a/b&t=short').token, undefined);
  assert.equal(parseSetupHash('#s=1&r=a/b&t=bad token with spaces and more chars').token, undefined);
  assert.equal(parseSetupHash('#s=1&r=a/b&b=bad%20branch').branch, undefined);
  assert.equal(parseSetupHash('#s=1&r=a/b&l=de').lang, undefined);
});

test('applying keeps existing values that the link does not carry', () => {
  const before = { repo: 'old/one', branch: 'main', token: 'keep-me', device: 'phone', uiLang: 'en', tagLang: 'en' };
  assert.deepEqual(applySetup(before, { repo: 'new/two' }), { ...before, repo: 'new/two' });
  const after = applySetup(before, { repo: 'new/two', token: TOKEN, lang: 'ru', device: 'Pixel' });
  assert.equal(after.token, TOKEN);
  assert.equal(after.uiLang, 'ru');
  assert.equal(after.tagLang, 'ru');
  assert.equal(after.device, 'Pixel');
});
