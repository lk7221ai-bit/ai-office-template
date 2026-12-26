import { lstatSync, readFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chatDirectory, identifier, readOperatorKey } from '../lib/chat-store.mjs';
import { checked, localChat } from '../lib/chat-client.mjs';

const args = process.argv.slice(2);
const [mode, roomArg, operation, a, b, c] = args;
const directory = chatDirectory(fileURLToPath(new URL('../', import.meta.url)));
const print = value => console.log(JSON.stringify(value));

function botKey(file) {
  const entry = lstatSync(file);
  if (!entry.isFile() || (entry.mode & 0o077) || (process.getuid && process.getuid() !== entry.uid))
    throw Error('Use the owner-only key file for this Agent.');
  return readFileSync(file, 'utf8').trim();
}

try {
  if (!['operator', 'agent'].includes(mode)) throw Error('Usage: mail operator ROOM OP, or mail agent ROOM OP [ARGS] --key-file FILE');
  const room = identifier(roomArg);
  const keyAt = args.indexOf('--key-file');
  const token = mode === 'operator' ? readOperatorKey(directory) : botKey(args[keyAt + 1]);
  const call = async (tail, method, body) => checked(await localChat('/api/chat/mail/' + mode + '/' + room + '/' + tail, {
    method, body, token
  }));
  const lane = (name, after) => call(name + '?after=' + encodeURIComponent(after ?? '0'));
  const event = (id, body) => {
    if (!/^[1-9]\d*$/.test(id ?? '')) throw Error('Invalid message ID');
    return call('event/' + id, 'POST', body);
  };
  let output;
  switch (operation) {
    case 'setup': output = await call('setup', 'POST', { layout: a, name: b ?? '本機交接', agents: c?.split(',') }); break;
    case 'roster': output = await call('roster'); break;
    case 'inbox': case 'outbox': output = await lane(operation, a === '--key-file' ? undefined : a); break;
    case 'lookup': output = await call('lookup?sender=' + encodeURIComponent(identifier(a)) + '&key=' + encodeURIComponent(identifier(b))); break;
    case 'send': output = await call('send', 'POST', { recipient: a, clientKey: b, text: c }); break;
    case 'check': case 'read': case 'handoff': output = await event(a, { kind: operation }); break;
    case 'reply': output = await event(a, { kind: 'reply', clientKey: b, text: c }); break;
    case 'watch': {
      let cursor = a && a !== '--key-file' ? a : '0';
      while (true) {
        const page = await lane('inbox', cursor);
        for (const item of page.items) print(item);
        cursor = page.nextCursor;
        if (!page.items.length) await delay(2500);
      }
    }
    default: throw Error('Use setup, roster, inbox, outbox, lookup, send, check, read, reply, handoff or watch.');
  }
  if (output) print(output);
} catch (error) {
  console.error(error.code ?? error.message);
  process.exitCode = 1;
}
