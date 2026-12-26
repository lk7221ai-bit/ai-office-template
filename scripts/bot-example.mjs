import { lstatSync, readFileSync } from 'node:fs';
import { checked, localChat } from '../lib/chat-client.mjs';

try {
  const [keyFile, room, operation, arg, text] = process.argv.slice(2);
  if (!keyFile || !/^[a-z0-9][a-z0-9_-]{0,47}$/.test(room ?? '')) {
    throw Error('Use KEY_FILE ROOM poll [CURSOR], receipts [CURSOR], send KEY TEXT, or ack MESSAGE_ID.');
  }
  const file = lstatSync(keyFile);
  if (!file.isFile() || (file.mode & 0o077)) throw Error('Use an owner-only regular key file.');
  const token = readFileSync(keyFile, 'utf8').trim();
  const path = '/api/chat/rooms/' + room;
  const call = (tail, method, body) => localChat(path + tail, { token, method, body });
  let reply;
  switch (operation) {
    case 'poll': reply = await call('/messages?after=' + encodeURIComponent(arg ?? 0)); break;
    case 'receipts': reply = await call('/receipts?after=' + encodeURIComponent(arg ?? 0)); break;
    case 'send': reply = await call('/messages', 'POST', { clientKey: arg, text }); break;
    case 'ack': reply = await call('/receipts', 'POST', { message: Number(arg) }); break;
    default: throw Error('Unknown operation.');
  }
  console.log(JSON.stringify(checked(reply), null, 2));
} catch (error) {
  console.error(error.code ?? error.message);
  process.exitCode = 1;
}
