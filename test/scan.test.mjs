import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sourceFlags } from '../scripts/public-files.mjs';

test('source scan flags token-like text and non-loopback IPv6, permits local and synthetic placeholders', () => {
  const bearer = 'Bearer ' + 'synthetic-'.repeat(4);
  const compact = ['eyJ' + 's'.repeat(10), 'x'.repeat(10), 'y'.repeat(14)].join('.');
  const chat = 'aoc_' + 'bot_' + 'X'.repeat(43);
  const ipv6 = ['fd00', '', 'a'].join(':');
  assert.ok(sourceFlags(bearer).includes('chat or bearer token'));
  assert.ok(sourceFlags(compact).includes('JWT'));
  assert.ok(sourceFlags(chat).includes('chat or bearer token'));
  assert.ok(sourceFlags('[' + ipv6 + ']').includes('non-loopback IPv6'));
  assert.deepEqual(sourceFlags('127.0.0.1 [::1] ::before Bearer <BOT_KEY> https://fixture.invalid'), []);
});
