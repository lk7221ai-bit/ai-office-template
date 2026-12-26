import { fail, identifier } from './chat-store.mjs';

const schema = [
  'CREATE TABLE IF NOT EXISTS mail (id INTEGER PRIMARY KEY, room TEXT NOT NULL, sender TEXT NOT NULL, recipient TEXT NOT NULL, key TEXT NOT NULL, text TEXT NOT NULL, created TEXT NOT NULL, UNIQUE(room,sender,key), FOREIGN KEY(room,sender) REFERENCES members(room,id), FOREIGN KEY(room,recipient) REFERENCES members(room,id)) STRICT;',
  'CREATE INDEX IF NOT EXISTS mail_to ON mail(room,recipient,id);',
  'CREATE INDEX IF NOT EXISTS mail_from ON mail(room,sender,id);',
  "CREATE TABLE IF NOT EXISTS mail_events (id INTEGER PRIMARY KEY, message INTEGER NOT NULL REFERENCES mail(id), kind TEXT NOT NULL CHECK(kind IN ('check','read','reply','handoff')), key TEXT NOT NULL, text TEXT NOT NULL, created TEXT NOT NULL, UNIQUE(message,kind,key)) STRICT;"
].join('\n');
const fields = 'id,sender,recipient,key AS clientKey,text,created';
const layouts = new Map([
  ['solo', ['agent']], ['dot-dot', ['dot', 'dot']], ['dot-muse', ['dot', 'muse']],
  ['muse-muse', ['muse', 'muse']]
]);
const kinds = new Map([['agent', 'Agent'], ['dot', 'Dot'], ['muse', 'Muse']]);
const now = () => new Date().toISOString();

function messageText(value) {
  if (typeof value !== 'string' || value.length > 2000 || !value.trim()) fail(400, 'invalid_text');
  return value.trim();
}

export function attachMailbox(store) {
  if (!store) return null;
  store.db.exec(schema);
  return new Mailbox(store);
}

class Mailbox {
  constructor(store) { this.store = store; this.db = store.db; }

  configure(room, body) {
    const kindsToAdd = layouts.get(body.layout) ?? (body.layout === 'custom' ? body.agents : null);
    if (!Array.isArray(kindsToAdd) || kindsToAdd.length < 1 || kindsToAdd.length > 8 ||
        kindsToAdd.some(kind => !kinds.has(kind))) fail(400, 'invalid_layout');
    return this.store.atomic(() => {
      const created = this.store.saveRoom(room, {
        name: body.name, description: '本機定向收件匣', createOnly: true
      });
      const members = kindsToAdd.map((kind, index) => this.store.saveMember(room, 'agent-' + (index + 1), {
        name: kinds.get(kind) + ' ' + (index + 1), role: index === 0 ? '主要' : '協作', kind: 'bot'
      }));
      return { room: created, members, wake: 'pending_configuration' };
    });
  }

  roster(room) {
    this.store.room(room);
    return this.store.members(room).map(({ id, name, role, kind, authorized }) => ({
      id, name, role, kind, pairing: kind === 'human' ? 'local_operator' : authorized ? 'grant_present' : 'pending_configuration',
      wake: kind === 'bot' ? 'pending_configuration' : 'not_applicable'
    }));
  }

  enrich(row) {
    const events = this.db.prepare('SELECT id,kind,key AS clientKey,text,created FROM mail_events WHERE message=? ORDER BY id').all(row.id);
    return {
      ...row, sent: true, pending: !events.some(event => event.kind === 'check'),
      checked: events.find(event => event.kind === 'check')?.created ?? null,
      read: events.find(event => event.kind === 'read')?.created ?? null,
      replies: events.filter(event => event.kind === 'reply'),
      handoff: events.find(event => event.kind === 'handoff')?.created ?? null
    };
  }

  list(room, member, lane, after, limit) {
    const column = lane === 'inbox' ? 'recipient' : 'sender';
    const items = this.db.prepare('SELECT ' + fields + ' FROM mail WHERE room=? AND ' + column + '=? AND id>? ORDER BY id LIMIT ?')
      .all(room, member, after, limit);
    return { items: items.map(row => this.enrich(row)), nextCursor: items.at(-1)?.id ?? after };
  }

  lookup(room, member, sender, clientKey) {
    identifier(sender);
    identifier(clientKey);
    const row = this.db.prepare('SELECT ' + fields + ' FROM mail WHERE room=? AND sender=? AND key=? AND (sender=? OR recipient=?)')
      .get(room, sender, clientKey, member, member);
    if (!row) fail(404, 'message_missing');
    return this.enrich(row);
  }

  send(room, sender, body) {
    const recipient = identifier(body.recipient);
    const clientKey = identifier(body.clientKey);
    const payload = messageText(body.text);
    if (sender === recipient) fail(400, 'same_principal');
    if (!this.db.prepare('SELECT 1 FROM members WHERE room=? AND id=?').get(room, recipient)) fail(404, 'recipient_missing');
    const before = this.db.prepare('SELECT ' + fields + ' FROM mail WHERE room=? AND sender=? AND key=?')
      .get(room, sender, clientKey);
    if (before) {
      if (before.recipient !== recipient || before.text !== payload) fail(409, 'key_conflict');
      return { message: this.enrich(before), duplicate: true };
    }
    const row = this.db.prepare('INSERT INTO mail(room,sender,recipient,key,text,created) VALUES (?,?,?,?,?,?) RETURNING ' + fields)
      .get(room, sender, recipient, clientKey, payload, now());
    return { message: this.enrich(row), duplicate: false };
  }

  event(room, principal, id, body) {
    if (!Number.isSafeInteger(id) || id < 1) fail(400, 'invalid_message');
    const message = this.db.prepare('SELECT ' + fields + ' FROM mail WHERE room=? AND id=? AND recipient=?')
      .get(room, id, principal);
    if (!message) fail(404, 'message_missing');
    const kind = body.kind;
    if (!['check', 'read', 'reply', 'handoff'].includes(kind)) fail(400, 'invalid_event');
    const clientKey = kind === 'reply' ? identifier(body.clientKey) : kind;
    const payload = kind === 'reply' ? messageText(body.text) : '';
    const old = this.db.prepare('SELECT text FROM mail_events WHERE message=? AND kind=? AND key=?')
      .get(id, kind, clientKey);
    if (old && old.text !== payload) fail(409, 'key_conflict');
    if (!old) {
      if (kind === 'reply' && this.db.prepare("SELECT COUNT(*) AS n FROM mail_events WHERE message=? AND kind='reply'").get(id).n >= 50)
        fail(409, 'reply_limit');
      this.db.prepare('INSERT INTO mail_events(message,kind,key,text,created) VALUES (?,?,?,?,?)')
        .run(id, kind, clientKey, payload, now());
    }
    return { message: this.enrich(message), duplicate: Boolean(old) };
  }
}
