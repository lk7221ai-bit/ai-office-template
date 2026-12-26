import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { test } from 'node:test';
import { checked, localChat } from '../lib/chat-client.mjs';
import { initChat, openChat, readOperatorKey } from '../lib/chat-store.mjs';
import { makeServer } from '../server.mjs';

const exec = promisify(execFile);
const example = fileURLToPath(new URL('../scripts/bot-example.mjs', import.meta.url));
const qa = fileURLToPath(new URL('../.qa/', import.meta.url));
const admin = '/api/chat/admin';
const route = (room, resource = 'messages') => '/api/chat/rooms/' + room + '/' + resource;

async function listen(server) {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return server.address().port;
}

test('default demo preserves separation and refuses real chat routes', async t => {
  const server = makeServer();
  const port = await listen(server);
  t.after(() => new Promise(resolve => server.close(resolve)));
  assert.equal(checked(await localChat('/api/chat/status', { port })).mode, 'demo');
  const demo = checked(await localChat('/api/chat/demo', { port }));
  assert.ok(demo.members.every(row => !row.authorized));
  assert.deepEqual(demo.receipts, []);
  const write = await localChat(route('studio'), { method: 'POST', port, body: { clientKey: 'fixture', text: 'synthetic' } });
  assert.equal(write.status, 404);
});

test('two separate Bot processes exchange durable messages and enforce local authorization', async t => {
  await mkdir(qa, { recursive: true });
  const scratch = await mkdtemp(qa + 'chat-');
  const directory = resolve(scratch, '.chat-local');
  initChat(directory);
  const store = openChat(directory);
  const server = makeServer({ chat: store });
  const port = await listen(server);
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    store.close();
    await rm(scratch, { recursive: true, force: true });
  });

  const op = readOperatorKey(directory);
  const api = (path, token, method, body) => localChat(path, { port, token, method, body });
  const manage = async (path, method, body) => checked(await api(admin + path, op, method, body));
  assert.equal((await api(admin)).status, 401);
  assert.equal((await api(route('studio'))).status, 401);
  assert.equal((await fetch('http://127.0.0.1:' + port + admin, { headers: { Origin: 'https://fixture.invalid' } })).status, 403);
  assert.equal(checked(await api('/api/chat/status')).mode, 'local');
  assert.equal((await fetch('http://127.0.0.1:' + port + '/.chat-local/operator.key')).status, 404);
  assert.equal((await stat(resolve(directory, 'operator.key'))).mode & 0o777, 0o600);
  const room = await manage('/studio', 'PUT', { name: '合成群組', description: '合成驗證' });
  assert.equal(room.name, '合成群組');
  await manage('/studio', 'PUT', { name: '改名後群組' });
  await manage('/other', 'PUT', { name: '隔離群組' });
  await manage('/other/messages', 'POST', { text: '隔離合成訊息', clientKey: 'other-fixture' });
  for (const id of ['planner', 'reviewer']) {
    await manage('/studio/members/' + id, 'PUT', { name: '合成 ' + id, role: '測試', kind: 'bot' });
  }

  async function credential(member, scope) {
    const grant = await manage('/studio/grants', 'POST', { member, scope });
    const file = resolve(directory, 'client-' + grant.id + '.key');
    await writeFile(file, grant.token, { mode: 0o600, flag: 'wx' });
    return { ...grant, file };
  }

  const alpha = await credential('planner', 'read-write');
  const beta = await credential('reviewer', 'read-write');
  const viewer = await credential('planner');
  assert.equal(viewer.scope, 'read');
  assert.notEqual(alpha.token, beta.token);
  assert.equal((await api(admin, alpha.token)).status, 401);
  assert.equal((await api(route('studio'), op)).status, 401);
  assert.equal((await api(route('other'), alpha.token)).status, 403);
  assert.equal((await api(route('other'), alpha.token, 'POST', { clientKey: 'cross', text: 'fixture' })).status, 403);
  assert.equal((await api(route('studio'), viewer.token, 'POST', { clientKey: 'deny', text: 'fixture' })).status, 403);
  assert.equal((await api(route('studio', 'receipts'), viewer.token, 'POST', { message: 1 })).status, 403);
  assert.deepEqual(checked(await api(route('studio'), viewer.token)).items, []);
  t.diagnostic('Authorization evidence: anonymous 401, cross-room read/write 403, read-only write/ack 403, Bot admin 401');

  const bot = async (client, ...args) => {
    const { stdout } = await exec(process.execPath, [example, client.file, 'studio', ...args], {
      env: { ...process.env, OFFICE_PORT: String(port) }
    });
    return JSON.parse(stdout);
  };

  const first = await bot(alpha, 'send', 'fixture-one', '規劃 Bot 送出合成需求');
  const retry = await bot(alpha, 'send', 'fixture-one', '規劃 Bot 送出合成需求');
  assert.equal(first.message.member, 'planner');
  assert.equal(first.message.id, retry.message.id);
  assert.equal(retry.duplicate, true);
  assert.equal((await api(route('studio'), alpha.token, 'POST', { clientKey: 'fixture-one', text: 'different synthetic text' })).status, 409);
  const read = await bot(beta, 'poll');
  assert.deepEqual(read.items, [first.message]);
  assert.equal(read.nextCursor, first.message.id);
  assert.deepEqual((await bot(beta, 'poll', String(read.nextCursor))).items, []);
  const ack = await bot(beta, 'ack', String(first.message.id));
  const ackRetry = await bot(beta, 'ack', String(first.message.id));
  assert.equal(ack.member, 'reviewer');
  assert.equal(ackRetry.duplicate, true);
  const receipt = (await bot(alpha, 'receipts')).items[0];
  assert.deepEqual([receipt.message, receipt.member], [first.message.id, 'reviewer']);
  const response = await bot(beta, 'send', 'fixture-one', '檢查 Bot 回送合成結果');
  assert.equal(response.message.member, 'reviewer');
  assert.deepEqual((await bot(alpha, 'poll', String(read.nextCursor))).items, [response.message]);
  assert.equal((await bot(alpha, 'ack', String(response.message.id))).member, 'planner');
  assert.equal((await api(route('studio', 'receipts'), alpha.token, 'POST', { message: 1 })).status, 404);
  assert.equal((await api(route('studio', 'receipts'), alpha.token, 'POST', { message: first.message.id })).status, 400);
  const snapshot = await manage('/studio');
  assert.equal(snapshot.messages.length, 2);
  assert.equal(snapshot.receipts.length, 2);
  assert.ok(!JSON.stringify(snapshot).includes(alpha.token));
  const concurrent = await Promise.all([1, 2].map(() => api(route('studio'), alpha.token, 'POST', {
    clientKey: 'concurrent', text: '並行合成重送', member: 'reviewer'
  })));
  assert.deepEqual(concurrent.map(reply => reply.status).sort(), [200, 201]);
  assert.ok(concurrent.every(reply => reply.data.message.member === 'planner'));
  t.diagnostic('Roundtrip evidence: planner → reviewer → planner, receipts both ways, identical retry 200, conflict 409, concurrent write 201/200');

  await manage('/studio/revoke/' + beta.id, 'POST', {});
  assert.equal((await api(route('studio'), beta.token)).status, 401);
  assert.equal((await api(route('studio'), beta.token, 'POST', { clientKey: 'deny', text: 'fixture' })).status, 401);
  assert.equal((await api(route('studio', 'receipts'), beta.token, 'POST', { message: first.message.id })).status, 401);
  await assert.rejects(bot(beta, 'poll'), /401 invalid_authorization/);
  assert.equal((await bot(alpha, 'poll')).items.length, 3);
  const audit = (await manage('/audit')).records;
  assert.ok(audit.some(event => event.action === 'revoke' && event.target === beta.id));
  assert.ok(!JSON.stringify(audit).includes(beta.token));
  const dbBytes = await readFile(resolve(directory, 'chat.sqlite'));
  assert.ok(!dbBytes.includes(Buffer.from(beta.token)));
  const reopen = openChat(directory);
  try {
    assert.equal(reopen.messages('studio', 0, 100).length, 3);
    assert.throws(() => reopen.authenticate(beta.token, 'studio'), { status: 401 });
  } finally { reopen.close(); }
  t.diagnostic('Revocation evidence: reviewer poll/send/ack denied with 401; planner remains active; state reopens durably');
});
