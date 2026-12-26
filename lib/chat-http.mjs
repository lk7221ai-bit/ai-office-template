import { mailResponse } from './mail-http.mjs';
import { ChatError, fail, identifier } from './chat-store.mjs';

const demo = {
  rooms: [
    { id: 'studio', name: '產品工作室', description: '整理想法、核對介面與交接。' },
    { id: 'notes', name: '研究筆記', description: '收錄探索過程與參考。' }
  ],
  members: [
    { id: 'planner', name: '提案 Bot', role: '需求整理', kind: 'bot', authorized: false },
    { id: 'reviewer', name: '校對 Bot', role: '介面檢查', kind: 'bot', authorized: false },
    { id: 'editor', name: '編輯員', role: '內容協調', kind: 'human', authorized: false }
  ],
  messages: [
    { id: 1, member: 'editor', text: '這一輪先確認首頁的任務焦點。請把想法集中在這個群組。', created: '2026-01-01T01:10:00.000Z' },
    { id: 2, member: 'planner', text: '建議把目標寫成一件可以馬上開始的小任務。', created: '2026-01-01T01:12:00.000Z' },
    { id: 3, member: 'reviewer', text: '我會從手機版檢查導覽、字級和空狀態。', created: '2026-01-01T01:15:00.000Z' }
  ]
};

async function readBody(request) {
  if (request.headers['content-type']?.split(';')[0].trim() !== 'application/json') fail(415, 'json_required');
  if (Number(request.headers['content-length']) > 16384) fail(413, 'body_too_large');
  let size = 0;
  const chunks = [];
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 16384) {
      request.resume();
      fail(413, 'body_too_large');
    }
    chunks.push(chunk);
  }
  let value;
  try { value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))); }
  catch { fail(400, 'invalid_json'); }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) fail(400, 'object_required');
  return value;
}

function tokenFrom(request) {
  return /^Bearer (aoc_(?:op|bot)_[A-Za-z0-9_-]{43})$/i.exec(request.headers.authorization ?? '')?.[1];
}

function pollParams(url) {
  const after = url.searchParams.get('after') ?? '0';
  const limit = url.searchParams.get('limit') ?? '50';
  if (!/^\d+$/.test(after) || !Number.isSafeInteger(Number(after)) || !/^\d+$/.test(limit) ||
      Number(limit) < 1 || Number(limit) > 100) fail(400, 'invalid_pagination');
  return [Number(after), Number(limit)];
}

function result(status, value) { return { status, value }; }
const ok = value => result(200, value);

function adminGet(store, room, action) {
  if (!room) return ok({ rooms: store.rooms() });
  if (room === 'audit' && !action) return ok({ records: store.audit() });
  if (action === 'grants') return ok({ grants: store.grants(room) });
  if (action) fail(404, 'route_missing');
  return ok({
    room: store.room(room), members: store.members(room),
    messages: store.messages(room, 0, 100, true), receipts: store.receipts(room, 0, 300, true)
  });
}

function adminWrite(store, method, room, action, item, body) {
  if (!room || room === 'audit') fail(404, 'route_missing');
  identifier(room);
  if (method === 'PUT' && !action) return ok(store.saveRoom(room, body));
  if (method === 'PUT' && action === 'members' && item) return ok(store.saveMember(room, identifier(item), body));
  if (method === 'POST' && action === 'grants' && !item) return result(201, store.grant(room, body));
  if (method === 'POST' && action === 'revoke' && item) return ok(store.revoke(room, identifier(item)));
  if (method === 'POST' && action === 'messages' && !item) {
    store.room(room);
    const sent = store.send(room, 'operator', body);
    return result(sent.duplicate ? 200 : 201, sent);
  }
  fail(404, 'route_missing');
}

export async function chatResponse(request, store, mailbox) {
  const url = new URL(request.url, 'http://localhost');
  const path = url.pathname;
  const method = request.method;
  if (!['GET', 'POST', 'PUT'].includes(method)) fail(405, 'method_denied');
  if (method === 'GET' && path === '/api/chat/status') return ok({ mode: store ? 'local' : 'demo' });
  if (method === 'GET' && path === '/api/chat/demo') return ok({ ...demo, receipts: [] });
  if (!store) fail(404, 'local_chat_disabled');

  const token = tokenFrom(request);
  if (!token) fail(401, 'authorization_required');
  if (path.startsWith('/api/chat/mail/')) return mailResponse(request, url, store, mailbox, token, readBody, pollParams);
  const admin = /^\/api\/chat\/admin(?:\/([a-z0-9_-]+)(?:\/([a-z]+)(?:\/([a-z0-9_-]+))?)?)?$/.exec(path);
  if (admin) {
    const [, room, action, item] = admin;
    if (method === 'GET' && !item) {
      store.authenticate(token);
      return adminGet(store, room, action);
    }
    if (method === 'GET') fail(404, 'route_missing');
    const body = await readBody(request);
    return store.atomic(() => {
      store.authenticate(token);
      return adminWrite(store, method, room, action, item, body);
    });
  }

  const bot = /^\/api\/chat\/rooms\/([a-z0-9_-]+)\/(messages|receipts)$/.exec(path);
  if (!bot) fail(404, 'route_missing');
  const [, room, resource] = bot;
  identifier(room);
  if (method === 'GET') {
    store.authenticate(token, room);
    const [after, limit] = pollParams(url);
    const items = store[resource](room, after, limit);
    return ok({ items, nextCursor: items.at(-1)?.id ?? after });
  }
  if (method !== 'POST') fail(405, 'method_denied');
  const body = await readBody(request);
  return store.atomic(() => {
    const grant = store.authenticate(token, room, true);
    if (resource === 'receipts') {
      const receipt = store.acknowledge(room, grant.member, body);
      return result(receipt.duplicate ? 200 : 201, receipt);
    }
    const sent = store.send(room, grant.member, body);
    return result(sent.duplicate ? 200 : 201, sent);
  });
}

export async function replyChat(request, send, store, mailbox) {
  try {
    const { status, value } = await chatResponse(request, store, mailbox);
    send(status, 'application/json', JSON.stringify(value));
  } catch (error) {
    const status = error instanceof ChatError ? error.status : 500;
    const code = error instanceof ChatError ? error.code : 'chat_unavailable';
    send(status, 'application/json', JSON.stringify({ error: code }));
  }
}
