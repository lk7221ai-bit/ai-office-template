import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadOffice } from './lib/office.mjs';

import { chatDirectory, openChat } from './lib/chat-store.mjs';
import { attachMailbox } from './lib/mailbox.mjs';
import { replyChat } from './lib/chat-http.mjs';

const root = new URL('./', import.meta.url);
const host = '127.0.0.1';
const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/mailbox', ['index.html', 'text/html']],
  ['/mailbox.css', ['mailbox.css', 'text/css']],
  ['/mailbox-ui.js', ['mailbox-ui.js', 'text/javascript']],
  ['/connections', ['index.html', 'text/html']],
  ['/connections.css', ['connections.css', 'text/css']],
  ['/connections.js', ['connections.js', 'text/javascript']],
  ['/connection-catalog.js', ['connection-catalog.js', 'text/javascript']],
  ['/connection-profiles.js', ['connection-profiles.js', 'text/javascript']],
  ['/app.css', ['app.css', 'text/css']],
  ['/chat-ui.js', ['chat-ui.js', 'text/javascript']],
  ['/chat.css', ['chat.css', 'text/css']],
  ['/design.js', ['design.js', 'text/javascript']],
  ['/design', ['index.html', 'text/html']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/office.svg', ['office.svg', 'image/svg+xml']],
  ['/icons.svg', ['icons.svg', 'image/svg+xml']],
  ['/mark.svg', ['mark.svg', 'image/svg+xml']]
]);

export function makeServer({ configRoot = root, chat = null } = {}) {
  const mailbox = attachMailbox(chat);
  return createServer(async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Content-Security-Policy',
      "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");

    const send = (status, type, body) => {
      response.writeHead(status, { 'Content-Type': type + '; charset=utf-8' });
      response.end(request.method === 'HEAD' ? undefined : body);
    };

    const localPort = request.socket.localPort;
    const allowedHosts = [host + ':' + localPort, 'localhost:' + localPort];
    const requestHost = request.headers.host;
    if (!allowedHosts.includes(requestHost)) return send(403, 'text/plain', '僅限本機存取');
    if (request.headers.origin && request.headers.origin !== 'http://' + requestHost) {
      return send(403, 'text/plain', '僅限同源存取');
    }
    if (request.url.startsWith('/api/chat/')) return replyChat(request, send, chat, mailbox);
    if (!['GET', 'HEAD'].includes(request.method)) {
      response.setHeader('Allow', 'GET, HEAD');
      return send(405, 'text/plain', '此服務只提供讀取');
    }

    const path = request.url.split('?')[0];
    try {
      if (path === '/api/connections') {
        return send(200, 'application/json', JSON.stringify({
          node: { version: process.versions.node, sqlite: Boolean(process.versions.sqlite), checkedAt: new Date().toISOString() }
        }));
      }
      if (path === '/api/office') {
        if (request.method === 'HEAD') return send(200, 'application/json');
        return send(200, 'application/json', JSON.stringify(await loadOffice(configRoot)));
      }

      const asset = assets.get(path);
      if (!asset) return send(404, 'text/plain', '找不到此頁面');
      const [file, type] = asset;
      return send(200, type, await readFile(new URL('public/' + file, root)));
    } catch {
      return send(500, 'text/plain', '暫時無法讀取');
    }
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const major = Number(process.versions.node.split('.')[0]);
  const args = process.argv.slice(2);
  const local = args.includes('--chat-local');
  const ports = args.filter(arg => arg !== '--chat-local');
  const portArg = ports[0] ?? '4399';
  const port = Number(portArg);
  if (major < 22 || (major === 22 && Number(process.versions.node.split('.')[1]) < 13)) {
    console.error('請先安裝 Node.js 22.13 或更新版。');
    process.exitCode = 1;
  } else if (ports.length > 1 || args.length > Number(local) + ports.length || !/^\d+$/.test(portArg) || port < 1024 || port > 65535) {
    console.error('請提供 1024 至 65535 的埠號，例如 ./start.sh 4400。');
    process.exitCode = 1;
  } else {
    let chat;
    try {
      if (local) chat = openChat(chatDirectory(fileURLToPath(root)));
    } catch {
      console.error('無法開啟本機聊天室。請先執行 npm run chat -- init，並檢查本機檔案權限。');
      process.exit(1);
    }
    const server = makeServer({ chat });
    server.once('close', () => chat?.close());
    server.once('error', error => {
      console.error(error.code === 'EADDRINUSE' ? '埠號使用中。請以 ./start.sh 指定另一個埠號。' : '無法啟動本機服務。');
      chat?.close();
      process.exitCode = 1;
    });
    server.listen(port, host, () => console.log('AI 辦公室已啟動 · http://' + host + ':' + port));
  }
}
