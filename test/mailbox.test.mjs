import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { test } from 'node:test';
import { checked, localChat } from '../lib/chat-client.mjs';
import { initChat, openChat, readOperatorKey } from '../lib/chat-store.mjs';
import { makeServer } from '../server.mjs';

const exec = promisify(execFile);
const root = fileURLToPath(new URL('../.qa/', import.meta.url));
const client = fileURLToPath(new URL('../scripts/mailctl.mjs', import.meta.url));
const path = (room, operation, mode = 'agent') => '/api/chat/mail/' + mode + '/' + room + '/' + operation;

test('demo serves the wizard but refuses directed mailbox access', async t => {
  const server = makeServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const port = server.address().port;
  assert.match(await (await fetch('http://127.0.0.1:' + port + '/mailbox')).text(), /data-page="mailbox"/);
  assert.equal((await localChat(path('demo', 'inbox'), { port })).status, 404);
});

test('fresh directed mail supports solo, all pairs, scoped principals, retries and restart', async t => {
  await mkdir(root, { recursive: true });
  const temp = await mkdtemp(root + 'mail-');
  const directory = resolve(temp, 'db');
  initChat(directory);
  const operator = readOperatorKey(directory);
  let store;
  let server;
  let port;
  const start = async () => {
    store = openChat(directory);
    server = makeServer({ chat: store });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    port = server.address().port;
  };
  const close = async () => {
    if (!server) return;
    await new Promise(resolve => server.close(resolve));
    store.close();
    server = null;
  };
  t.after(async () => {
    await close();
    await rm(temp, { recursive: true });
  });
  await start();

  const call = (url, token, body) => localChat(url, { port, token, method: body ? 'POST' : 'GET', body });
  const op = async (room, action, body) => checked(await call(path(room, action, 'operator'), operator, body));
  async function grant(room, member, scope = 'read-write') {
    const value = checked(await call('/api/chat/admin/' + room + '/grants', operator, { member, scope }));
    const file = resolve(temp, value.id + '.key');
    await writeFile(file, value.token, { flag: 'wx', mode: 0o600 });
    return { ...value, file };
  }
  async function agent(room, key, ...args) {
    const { stdout } = await exec(process.execPath, [client, 'agent', room, ...args, '--key-file', key.file], {
      env: { ...process.env, OFFICE_PORT: String(port) }
    });
    return JSON.parse(stdout);
  }
  assert.equal((await call(path('solo', 'inbox'))).status, 401);
  const solo = await op('solo', 'setup', { layout: 'solo', name: '合成單人' });
  assert.equal(solo.members.length, 1);
  assert.equal(solo.wake, 'pending_configuration');
  assert.equal((await call(path('solo', 'setup', 'operator'), operator, { layout: 'solo', name: '重複' })).status, 409);
  const soloAgent = await grant('solo', 'agent-1');
  assert.equal((await call(path('solo', 'send', 'operator'), soloAgent.token, {})).status, 401);
  const soloMail = await op('solo', 'send', { recipient: 'agent-1', clientKey: 'one', text: '合成人員需求' });
  assert.equal((await agent('solo', soloAgent, 'inbox')).items[0].id, soloMail.message.id);
  await agent('solo', soloAgent, 'check', String(soloMail.message.id));
  await agent('solo', soloAgent, 'read', String(soloMail.message.id));
  await agent('solo', soloAgent, 'reply', String(soloMail.message.id), 'solo-answer', '合成單人回覆');
  assert.equal((await op('solo', 'lookup?sender=operator&key=one')).replies[0].text, '合成單人回覆');

  let retained;
  for (const layout of ['dot-dot', 'dot-muse', 'muse-muse']) {
    const room = layout;
    const created = await op(room, 'setup', { layout, name: '合成雙端' });
    const [a, b] = created.members;
    const keyA = await grant(room, a.id);
    const keyB = await grant(room, b.id);
    assert.notEqual(keyA.token, keyB.token);
    assert.deepEqual((await op(room, 'roster')).members.filter(person => person.kind === 'bot').map(person => person.wake),
      ['pending_configuration', 'pending_configuration']);

    const sent = await agent(room, keyA, 'send', b.id, 'task-one', '合成待接工作');
    const id = String(sent.message.id);
    assert.deepEqual([sent.message.sender, sent.message.recipient, sent.message.pending, sent.message.read, sent.message.handoff],
      [a.id, b.id, true, null, null]);
    const duplicate = await agent(room, keyA, 'send', b.id, 'task-one', '合成待接工作');
    assert.equal(duplicate.duplicate, true);
    assert.equal(duplicate.message.id, sent.message.id);
    assert.equal((await call(path(room, 'send'), keyA.token, { recipient: 'operator', clientKey: 'task-one', text: '合成待接工作' })).status, 409);
    assert.equal((await call(path(room, 'send'), keyA.token, { recipient: 'missing', clientKey: 'x', text: '合成' })).status, 404);
    assert.equal((await call(path(room, 'send'), keyA.token, { recipient: a.id, clientKey: 'x', text: '合成' })).status, 400);
    assert.deepEqual((await agent(room, keyA, 'inbox')).items, []);
    const inbox = await agent(room, keyB, 'inbox');
    assert.equal(inbox.items[0].id, sent.message.id);
    assert.deepEqual((await agent(room, keyB, 'inbox', String(inbox.nextCursor))).items, []);
    assert.equal((await agent(room, keyB, 'lookup', a.id, 'task-one')).id, sent.message.id);
    assert.equal((await call(path(room, 'event/' + id), keyA.token, { kind: 'handoff' })).status, 404);
    assert.equal((await call(path(room, 'event/' + id, 'operator'), operator, { kind: 'read' })).status, 404);
    assert.equal((await call(path(room, 'lookup?sender=agent-1&key=task-one', 'operator'), operator)).status, 404);
    assert.equal((await call(path('solo', 'inbox'), keyB.token)).status, 403);
    if (layout === 'dot-muse') {
      const outsider = await localChat('/api/chat/admin/' + room + '/members/agent-3', {
        port, token: operator, method: 'PUT', body: { name: '合成第三端', role: '隔離', kind: 'bot' }
      });
      assert.equal(outsider.status, 200);
      const keyC = await grant(room, 'agent-3');
      assert.deepEqual((await agent(room, keyC, 'inbox')).items, []);
      assert.equal((await call(path(room, 'lookup?sender=agent-1&key=task-one'), keyC.token)).status, 404);
      assert.equal((await call(path(room, 'event/' + id), keyC.token, { kind: 'reply', clientKey: 'wrong', text: '合成' })).status, 404);
    }

    const found = await agent(room, keyB, 'check', id);
    assert.equal(found.message.pending, false);
    assert.equal(found.message.read, null);
    assert.equal(found.message.handoff, null);
    assert.deepEqual(found.message.replies, []);
    assert.equal((await agent(room, keyB, 'check', id)).duplicate, true);
    await agent(room, keyB, 'read', id);
    const reply = await agent(room, keyB, 'reply', id, 'answer-one', '合成回覆');
    assert.equal(reply.message.id, sent.message.id);
    assert.equal(reply.message.replies.length, 1);
    assert.equal(reply.message.handoff, null);
    assert.equal((await agent(room, keyB, 'reply', id, 'answer-one', '合成回覆')).duplicate, true);
    assert.equal((await call(path(room, 'event/' + id), keyB.token, { kind: 'reply', clientKey: 'answer-one', text: '不同回覆' })).status, 409);
    await agent(room, keyB, 'handoff', id);
    const confirmed = (await agent(room, keyA, 'outbox')).items[0];
    assert.equal(confirmed.id, sent.message.id);
    assert.ok(confirmed.checked && confirmed.read && confirmed.handoff);
    assert.equal(confirmed.replies[0].text, '合成回覆');
    const back = await agent(room, keyB, 'send', a.id, 'task-one', '反向合成留言');
    assert.notEqual(back.message.id, sent.message.id);
    assert.equal((await agent(room, keyA, 'inbox')).items[0].id, back.message.id);
    t.diagnostic(layout + ': two separate Node principals, same ID and idempotent receive, read, reply and handoff');
    retained = { room, keyA, keyB, id, back, confirmed };
  }

  const { room, keyA, keyB, id, back, confirmed } = retained;
  const readOnly = await grant(room, 'agent-2', 'read');
  assert.equal((await agent(room, readOnly, 'inbox')).items.length, 1);
  assert.equal((await call(path(room, 'event/' + id), readOnly.token, { kind: 'check' })).status, 403);
  assert.equal((await call(path(room, 'send'), readOnly.token, { recipient: 'operator', clientKey: 'read-only', text: '合成' })).status, 403);
  checked(await call('/api/chat/admin/' + room + '/revoke/' + keyB.id, operator, {}));
  for (const [action, body] of [['inbox'], ['send', { recipient: 'operator', clientKey: 'revoked', text: '合成' }], ['event/' + id, { kind: 'read' }]]) {
    assert.equal((await call(path(room, action), keyB.token, body)).status, 401);
  }

  const daemon = spawn(process.execPath, [client, 'agent', room, 'watch', '0', '--key-file', keyA.file], {
    env: { ...process.env, OFFICE_PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe']
  });
  try {
    const chunk = await Promise.race([once(daemon.stdout, 'data'), once(daemon, 'exit').then(() => assert.fail('watch exited'))]);
    assert.equal(JSON.parse(chunk[0].toString()).id, back.message.id);
  } finally {
    const ended = once(daemon, 'exit');
    daemon.kill();
    await ended;
  }

  await close();
  await start();
  assert.deepEqual((await agent(room, keyA, 'outbox')).items[0], confirmed);
  await assert.rejects(agent(room, keyB, 'inbox'), /401 invalid_authorization/);
  const extra = await op('custom', 'setup', { layout: 'custom', name: '合成自訂', agents: ['dot', 'muse', 'agent'] });
  assert.equal(extra.members.length, 3);
  t.diagnostic('Scope/retention: unauthorized 401, cross-room 403, wrong recipient 404, revoke survives server restart; watch receives without changing state');
});
