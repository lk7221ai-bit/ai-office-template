import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeServer } from '../server.mjs';
import { officialUrl, serviceById, services } from '../public/connection-catalog.js';
import { normalizeProfile, profileStates, readProfiles } from '../public/connection-profiles.js';
import { sourceFlags } from '../scripts/public-files.mjs';

test('connection catalogue restricts outbound routes to exact reviewed HTTPS links', () => {
  assert.deepEqual(services.map(item => item.id),
    ['node', 'git', 'tailscale', 'orca', 'codex', 'claude', 'cursor', 'dot', 'muse', 'grok', 'stacking']);
  assert.deepEqual(services.filter(item => item.required).map(item => item.id), ['node', 'git']);
  const muse = serviceById('muse');
  assert.match(muse.url, /^https:\/\/muse\.ai\/$/);
  assert.equal(serviceById('stacking').url, undefined);
  for (const service of services) {
    if (service.url) assert.equal(officialUrl(service.url), new URL(service.url).href);
    for (const url of service.sources) assert.equal(officialUrl(url), new URL(url).href);
  }

  const site = new URL(muse.url);
  for (const url of [
    'https://fixture.invalid/',
    'javascript:alert(1)', muse.url + '?account=fixture', muse.url + '#fixture',
    muse.url.replace('https:', 'http:'), muse.url + 'oauth', muse.url.replace(site.host, site.host + '.fixture.invalid'),
    muse.url.replace(site.host, 'fixture@' + site.host), muse.url.replace(site.host, site.host + ':443')
  ]) assert.equal(officialUrl(url), null);

  assert.deepEqual(sourceFlags(muse.url, 'CONNECTIONS.md'), []);
  assert.ok(sourceFlags(muse.url + '?account=fixture', 'CONNECTIONS.md').includes('non-local URL'));
  assert.ok(sourceFlags(muse.url, 'README.md').includes('non-local URL'));
});

test('editable roster metadata cannot become verified identity, test evidence or a destination', () => {
  const input = {
    id: '78922319-08c4-4c10-a035-e7d78e62dc59', service: 'muse', name: '合成規劃員', role: '規劃', rank: 'backup',
    reportedAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', verified: true,
    nativeReceipt: 'fixture', url: 'https://fixture.invalid/', mcp: true
  };
  const profile = normalizeProfile(input);
  assert.deepEqual(Object.keys(profile), ['id', 'service', 'name', 'role', 'rank', 'updatedAt', 'reportedAt']);
  assert.equal(normalizeProfile({ ...input, name: 'fixture@example.com' }), null);
  assert.equal(normalizeProfile({ ...input, role: 'https://fixture.invalid/' }), null);
  assert.equal(normalizeProfile({ ...input, service: 'unknown' }), null);
  assert.equal(normalizeProfile({ ...input, reportedAt: '2026-02-30T00:00:00.000Z' }).reportedAt, null);
  assert.equal(readProfiles(JSON.stringify([input, input])).length, 1);
  assert.deepEqual(readProfiles('bad fixture'), []);
  assert.deepEqual(profileStates(serviceById('muse'), profile), {
    connection: '尚未支援', login: '本人回報 · 未驗證', test: '尚未實測', reportTime: profile.reportedAt
  });
  assert.equal(profileStates(serviceById('muse'), profile, true).reportTime, null);
  assert.equal(profileStates(serviceById('stacking'), profile).login, '尚未支援');
});

test('connection preflight uses only loopback Node metadata and cannot make writes', async t => {
  const server = makeServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  const page = await fetch(base + '/connections');
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-security-policy'), /connect-src 'self'/);
  assert.match(await page.text(), /data-page="connections"/);
  const request = await fetch(base + '/api/connections');
  assert.equal(request.status, 200);
  const data = await request.json();
  assert.deepEqual(Object.keys(data), ['node']);
  assert.deepEqual(Object.keys(data.node), ['version', 'sqlite', 'checkedAt']);
  assert.equal(data.node.version, process.versions.node);
  assert.equal(typeof data.node.sqlite, 'boolean');
  assert.ok(Number.isFinite(Date.parse(data.node.checkedAt)));
  assert.equal((await fetch(base + '/api/connections', { method: 'POST', body: '{}' })).status, 405);
  assert.equal((await fetch(base + '/api/connections', { headers: { Origin: 'https://fixture.invalid' } })).status, 403);
  assert.equal((await fetch(base + '/api/connections/oauth')).status, 404);
});
