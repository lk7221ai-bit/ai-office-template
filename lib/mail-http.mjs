import { fail, identifier } from './chat-store.mjs';

export async function mailResponse(request, url, store, mailbox, token, readBody, pollParams) {
  const { method } = request;
  const route = /^\/api\/chat\/mail\/(operator|agent)\/([a-z0-9_-]+)\/(setup|roster|inbox|outbox|lookup|send|event)(?:\/([0-9]+))?$/.exec(url.pathname);
  if (!route) fail(404, 'route_missing');
  const [, mode, room, action, entry] = route;
  identifier(room);
  if ((action === 'event') !== Boolean(entry)) fail(404, 'route_missing');
  const operator = mode === 'operator';
  const authorize = write => {
    const grant = store.authenticate(token, operator ? undefined : room, write);
    return operator ? 'operator' : grant.member;
  };
  const get = ['roster', 'inbox', 'outbox', 'lookup'].includes(action);
  if (method !== (get ? 'GET' : 'POST')) fail(405, 'method_denied');
  if (action === 'setup' && !operator) fail(403, 'scope_denied');
  if (get) {
    const member = authorize(false);
    store.room(room);
    let value;
    if (action === 'roster') value = { members: mailbox.roster(room) };
    else if (action === 'lookup') value = mailbox.lookup(room, member, url.searchParams.get('sender'), url.searchParams.get('key'));
    else {
      const [after, limit] = pollParams(url);
      value = mailbox.list(room, member, action, after, Math.min(limit, 10));
    }
    return { status: 200, value };
  }
  const body = await readBody(request);
  return store.atomic(() => {
    const member = authorize(true);
    if (action === 'setup') return { status: 201, value: mailbox.configure(room, body) };
    store.room(room);
    const value = action === 'send' ? mailbox.send(room, member, body) : mailbox.event(room, member, Number(entry), body);
    return { status: value.duplicate ? 200 : 201, value };
  });
}
