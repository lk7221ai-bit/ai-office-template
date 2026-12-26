import { get } from 'node:http';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadOffice } from '../lib/office.mjs';
import { makeServer } from '../server.mjs';

const stamp = '2026-01-01T12:00:00.000Z';
const config = {
  schemaVersion: 1,
  mode: 'local',
  adapter: 'local-file',
  focus: 'missing-task',
  members: [{ id: 'member-a', name: '合成成員', role: '合成角色', group: 'local', agentId: 'fixture-agent' }],
  devices: [{ id: 'a', name: '合成裝置', group: 'local', deviceId: 'fixture-device', memberId: 'member-a' }],
  tasks: [],
  notes: [{ text: '合成留言', memberId: 'missing-member', taskId: 'missing-task' }]
};
const report = { deviceId: 'fixture-device', agentId: 'fixture-agent', state: 'reporting', observedAt: stamp };

async function fixture(t) {
  const base = fileURLToPath(new URL('../.qa/', import.meta.url));
  await mkdir(base, { recursive: true });
  const directory = await mkdtemp(base + 'unit-');
  t.after(() => rm(directory, { recursive: true, force: true }));
  const root = new URL(pathToFileURL(directory).href + '/');
  const put = (file, value) => writeFile(new URL(file, root), JSON.stringify(value));
  return {
    root,
    read: () => loadOffice(root, { now: Date.parse(stamp) }),
    configure: value => put('office.local.json', value),
    observe: devices => put('observations.local.json', { schemaVersion: 1, devices })
  };
}

test('missing configuration uses clearly marked demo data; local nulls produce empty lists', async t => {
  const f = await fixture(t);
  const demo = await f.read();
  assert.equal(demo.mode, 'demo');
  assert.ok(demo.devices.every(device => device.status === 'demo'));
  await f.configure({ schemaVersion: 1, mode: 'local', focus: null, devices: null, members: null, tasks: null, notes: [] });
  const local = await f.read();
  assert.equal(local.mode, 'local');
  assert.equal(local.focus, null);
  for (const key of ['members', 'devices', 'tasks', 'notes']) assert.deepEqual(local[key], []);
});

test('device reports require matching device and assigned agent IDs, valid recency and unique keys', async t => {
  const f = await fixture(t);
  await f.configure(config);
  const cases = [
    [[], 'unverified'],
    [[{ ...report, deviceId: 'other-fixture-device' }], 'unverified'],
    [[{ ...report, agentId: 'other-fixture-agent' }], 'mismatch'],
    [[report, report], 'mismatch'],
    [[{ ...report, observedAt: '2025-12-31T23:00:00Z' }], 'stale'],
    [[{ ...report, observedAt: '2026-01-01T12:05:00Z' }], 'mismatch'],
    [[{ ...report, observedAt: '2026-02-30T12:00:00Z' }], 'mismatch'],
    [[{ ...report, state: 'connected' }], 'mismatch'],
    [[{ ...report, state: 'offline' }], 'offline'],
    [[report], 'reporting']
  ];
  for (const [records, expected] of cases) {
    await f.observe(records);
    const data = await f.read();
    assert.equal(data.devices[0].status, expected);
    assert.equal(data.focus, null);
    assert.equal(data.focusMissing, true);
    assert.deepEqual(data.notes, [{ text: '合成留言', memberName: null, taskTitle: null }]);
    assert.equal(data.members[0].hasAgent, true);
    assert.equal(JSON.stringify(data).includes('fixture-agent'), false);
    assert.equal(JSON.stringify(data).includes('fixture-device'), false);
  }

  const device = config.devices[0];
  await f.configure({ ...config, devices: [{ ...device, deviceId: null }] });
  assert.equal((await f.read()).devices[0].status, 'unconfigured');
  await f.configure({ ...config, members: [{ ...config.members[0], agentId: null }] });
  assert.equal((await f.read()).devices[0].status, 'unconfigured');
  await f.configure({ ...config, devices: [{ ...device, memberId: 'missing-member' }] });
  assert.equal((await f.read()).devices[0].status, 'mismatch');
  await f.configure({ ...config, devices: [{ ...device, group: 'cloud' }] });
  assert.equal((await f.read()).devices[0].status, 'mismatch');
  await f.configure({ ...config, devices: [device, { ...device, id: 'secondary' }] });
  assert.deepEqual((await f.read()).devices.map(row => row.status), ['mismatch', 'mismatch']);
  await f.configure({ ...config, adapter: 'none' });
  assert.equal((await f.read()).devices[0].status, 'unverified');
});

test('file problems fall back to local errors and never expose paths', async t => {
  const f = await fixture(t);
  await f.configure(config);
  assert.equal((await f.read()).notice, 'adapter-error');
  await f.configure({ ...config, adapter: 'unknown-fixture-adapter' });
  assert.equal((await f.read()).notice, 'adapter-unknown');
  await writeFile(new URL('office.local.json', f.root), '{');
  assert.equal((await f.read()).notice, 'config-error');
  const configFile = new URL('office.local.json', f.root);
  await rm(configFile);
  await f.observe([]);
  await symlink('observations.local.json', configFile);
  assert.equal((await f.read()).notice, 'config-error');
});

test('HTTP serves the allowlisted app and read-only API on loopback', async t => {
  const f = await fixture(t);
  const server = makeServer({ configRoot: f.root });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  assert.equal(server.address().address, '127.0.0.1');
  const base = 'http://127.0.0.1:' + server.address().port;
  const landing = await fetch(base);
  assert.equal(landing.status, 200);
  assert.match(landing.headers.get('content-security-policy'), /default-src 'none'/);
  assert.match(await landing.text(), /lang="zh-Hant"/);
  const head = await fetch(base + '/api/office', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  const post = await fetch(base + '/api/office', { method: 'POST', body: '{}' });
  assert.equal(post.status, 405);
  assert.equal(post.headers.get('allow'), 'GET, HEAD');
  const wrongHost = await new Promise((resolve, reject) => {
    get(base + '/api/office', { headers: { Host: 'fixture.invalid' } }, response => {
      response.resume();
      resolve(response.statusCode);
    }).on('error', reject);
  });
  assert.equal(wrongHost, 403);
  assert.equal((await fetch(base + '/api/office', { headers: { Origin: 'https://fixture.invalid' } })).status, 403);
  for (const path of ['/office.local.json', '/.git/config', '/%2e%2e%2foffice.example.json', '/not-found']) {
    assert.equal((await fetch(base + path)).status, 404);
  }
});
