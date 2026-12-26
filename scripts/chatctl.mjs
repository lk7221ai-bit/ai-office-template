import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chatDirectory, identifier, initChat, readOperatorKey } from '../lib/chat-store.mjs';
import { checked, localChat } from '../lib/chat-client.mjs';

const directory = chatDirectory(fileURLToPath(new URL('../', import.meta.url)));
const [command, roomArg, a, b, c, d] = process.argv.slice(2);
const base = '/api/chat/admin';

try {
  let output;
  if (command === 'init') {
    initChat(directory);
    output = { initialized: true, directory: '.chat-local', mode: 'local_opt_in' };
  } else if (command === 'operator-key' && process.stdout.isTTY) {
    process.stdout.write(readOperatorKey(directory) + '\n');
  } else {
    if (command === 'operator-key') throw Error('Operator key requires a direct terminal.');
    const token = readOperatorKey(directory);
    const call = async (path, method, body) => checked(await localChat(base + path, { token, method, body }));
    const room = roomArg ? '/' + identifier(roomArg) : '';
    switch (command) {
      case 'rooms': output = await call(''); break;
      case 'audit': output = await call('/audit'); break;
      case 'room': output = await call(room, 'PUT', { name: a, description: b ?? '' }); break;
      case 'member': output = await call(room + '/members/' + identifier(a), 'PUT', { name: b, role: c, kind: d ?? 'bot' }); break;
      case 'grants': output = await call(room + '/grants'); break;
      case 'grant': {
        const { token: secret, ...grant } = await call(room + '/grants', 'POST', { member: a, scope: b ?? 'read' });
        const file = 'bot-' + grant.id + '.key';
        try {
          writeFileSync(resolve(directory, file), secret + '\n', { mode: 0o600, flag: 'wx' });
        } catch {
          await call(room + '/revoke/' + grant.id, 'POST', {});
          throw Error('Key file could not be created; grant revoked.');
        }
        output = { ...grant, keyFile: '.chat-local/' + file };
        break;
      }
      case 'revoke': output = await call(room + '/revoke/' + identifier(a), 'POST', {}); break;
      case 'send': output = await call(room + '/messages', 'POST', { clientKey: a, text: b }); break;
      default: throw Error('Use init, rooms, room, member, grants, grant, revoke, send, audit or operator-key.');
    }
  }
  if (output) console.log(JSON.stringify(output, null, 2));
} catch (error) {
  const message = error.code ? String(error.code) : error.message;
  console.error(message);
  process.exitCode = 1;
}
