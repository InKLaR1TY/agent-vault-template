import { createMockGithub } from './mock-github.js';
import { createClient } from '../lib/github.js';

export async function setup(options = {}) {
  const mock = createMockGithub(options);
  const port = await mock.listen(0);
  const sleeps = [];
  const sleep = async (ms) => {
    sleeps.push(ms);
  };
  const client = createClient({
    token: mock.token,
    repo: mock.repo,
    branch: mock.branch,
    baseUrl: `http://127.0.0.1:${port}`,
    sleep,
  });
  return { mock, port, client, sleeps, close: () => mock.close() };
}

export function sampleItem(n = 1) {
  const id = `20261213-09150${n}-abcd`;
  const folder = `inbox/phone/${id}/`;
  return { id, folder, files: [{ path: `${folder}item.md`, content: `---\nid: ${id}\n---\n\nhello ${n}\n` }] };
}
