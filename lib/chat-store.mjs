import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const schema = String.raw`
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
  CREATE TABLE IF NOT EXISTS rooms (id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL) STRICT;
  CREATE TABLE IF NOT EXISTS members (
    room TEXT NOT NULL REFERENCES rooms(id), id TEXT NOT NULL, name TEXT NOT NULL,
    role TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('human','bot')), PRIMARY KEY(room,id)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS grants (
    id TEXT PRIMARY KEY, hash TEXT NOT NULL UNIQUE, room TEXT NOT NULL, member TEXT NOT NULL,
    scope TEXT NOT NULL CHECK(scope IN ('read','read-write')), expires INTEGER NOT NULL, revoked INTEGER,
    FOREIGN KEY(room,member) REFERENCES members(room,id)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY, room TEXT NOT NULL, member TEXT NOT NULL, key TEXT NOT NULL,
    text TEXT NOT NULL, created TEXT NOT NULL, FOREIGN KEY(room,member) REFERENCES members(room,id),
    UNIQUE(room,member,key)
  ) STRICT;
  CREATE INDEX IF NOT EXISTS messages_room ON messages(room,id);
  CREATE TABLE IF NOT EXISTS receipts (
    id INTEGER PRIMARY KEY, room TEXT NOT NULL, message INTEGER NOT NULL REFERENCES messages(id),
    member TEXT NOT NULL, created TEXT NOT NULL, UNIQUE(message,member),
    FOREIGN KEY(room,member) REFERENCES members(room,id)
  ) STRICT;
  CREATE INDEX IF NOT EXISTS receipts_room ON receipts(room,id);
  CREATE TABLE IF NOT EXISTS audit (
    id INTEGER PRIMARY KEY, action TEXT NOT NULL, room TEXT, target TEXT NOT NULL, created TEXT NOT NULL
  ) STRICT;
`;

export class ChatError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export const fail = (status, code) => { throw new ChatError(status, code); };
const hash = value => createHash('sha256').update(value).digest('hex');
const key = prefix => prefix + randomBytes(32).toString('base64url');
const iso = () => new Date().toISOString();
const oneWeek = 7 * 24 * 60 * 60_000;

export function identifier(value) {
  if (typeof value !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,47}$/.test(value)) fail(400, 'invalid_id');
  return value;
}

function label(value, limit, allowEmpty = false) {
  if (typeof value !== 'string' || value.length > limit) fail(400, 'invalid_text');
  const clean = value.trim();
  if (!clean && !allowEmpty) fail(400, 'invalid_text');
  return clean;
}

function privatePath(path, directory) {
  const entry = lstatSync(path);
  if ((directory ? !entry.isDirectory() : !entry.isFile()) || (entry.mode & 0o077) ||
      (process.getuid && entry.uid !== process.getuid())) throw Error('Chat path must be owned and private.');
}

export const chatDirectory = base => resolve(base, '.chat-local');

export function initChat(directory) {
  if (process.platform === 'win32') throw Error('Local chat requires POSIX file permissions. Use a supported shell environment.');
  mkdirSync(directory, { mode: 0o700 });
  try {
    const token = key('aoc_op_');
    writeFileSync(resolve(directory, 'operator.key'), token + '\n', { mode: 0o600, flag: 'wx' });
    const database = resolve(directory, 'chat.sqlite');
    writeFileSync(database, '', { mode: 0o600, flag: 'wx' });
    const store = openChat(directory);
    try {
      store.db.prepare("INSERT INTO settings VALUES ('operator', ?)").run(hash(token));
      store.log('initialize', null, 'local');
    } finally {
      store.close();
    }
  } catch (error) {
    rmSync(directory, { recursive: true, force: true });
    throw error;
  }
}

export function readOperatorKey(directory) {
  const path = resolve(directory, 'operator.key');
  privatePath(directory, true);
  privatePath(path, false);
  return readFileSync(path, 'utf8').trim();
}

export function openChat(directory) {
  const path = resolve(directory, 'chat.sqlite');
  privatePath(directory, true);
  privatePath(path, false);
  const db = new DatabaseSync(path);
  try {
    db.exec('PRAGMA busy_timeout = 2500;');
    db.exec(schema);
    return new ChatStore(db);
  } catch (error) {
    db.close();
    throw error;
  }
}

class ChatStore {
  constructor(db) { this.db = db; }
  close() { this.db.close(); }

  atomic(run) {
    if (this.inTransaction) return run();
    this.db.exec('BEGIN IMMEDIATE');
    this.inTransaction = true;
    try {
      const result = run();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    } finally {
      this.inTransaction = false;
    }
  }

  log(action, room, target) {
    this.db.prepare('INSERT INTO audit(action,room,target,created) VALUES (?, ?, ?, ?)').run(action, room, target, iso());
  }

  authenticate(token, room, write = false) {
    if (!token) fail(401, 'authorization_required');
    const match = room
      ? this.db.prepare('SELECT id,room,member,scope,expires,revoked FROM grants WHERE hash = ?').get(hash(token))
      : this.db.prepare("SELECT value FROM settings WHERE key = 'operator' AND value = ?").get(hash(token));
    if (!match || (room && (match.revoked !== null || match.expires <= Date.now()))) fail(401, 'invalid_authorization');
    if (room && (match.room !== room || (write && match.scope !== 'read-write'))) fail(403, 'scope_denied');
    return match;
  }

  rooms() {
    return this.db.prepare('SELECT id,name,description FROM rooms ORDER BY rowid').all();
  }

  room(id) {
    const room = this.db.prepare('SELECT id,name,description FROM rooms WHERE id = ?').get(id);
    if (!room) fail(404, 'room_missing');
    return room;
  }

  audit() {
    return this.db.prepare('SELECT action,room,target,created FROM audit ORDER BY id DESC LIMIT 50').all();
  }

  saveRoom(id, body) {
    const name = label(body.name, 60);
    const description = label(body.description ?? '', 220, true);
    return this.atomic(() => {
      if (body.createOnly === true && this.db.prepare('SELECT 1 FROM rooms WHERE id=?').get(id)) fail(409, 'already_exists');
      this.db.prepare('INSERT INTO rooms VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, description=excluded.description')
        .run(id, name, description);
      this.db.prepare("INSERT OR IGNORE INTO members VALUES (?, 'operator', '本機操作者', '協作者', 'human')").run(id);
      this.log('save_room', id, id);
      return this.room(id);
    });
  }

  members(room) {
    return this.db.prepare(String.raw`
      SELECT m.id,m.name,m.role,m.kind,
        EXISTS(SELECT 1 FROM grants g WHERE g.room=m.room AND g.member=m.id AND g.revoked IS NULL AND g.expires>?) AS authorized
      FROM members m WHERE m.room=? ORDER BY m.rowid`).all(Date.now(), room).map(row => ({
      ...row, authorized: Boolean(row.authorized)
    }));
  }

  saveMember(room, id, body) {
    this.room(room);
    const name = label(body.name, 60);
    const role = label(body.role, 60);
    if (!['human', 'bot'].includes(body.kind) || (id === 'operator' && body.kind !== 'human')) fail(400, 'invalid_member');
    return this.atomic(() => {
      const existing = this.db.prepare('SELECT kind FROM members WHERE room=? AND id=?').get(room, id);
      if (existing && body.createOnly === true) fail(409, 'already_exists');
      if (existing && existing.kind !== body.kind) fail(409, 'immutable_member_kind');
      this.db.prepare('INSERT INTO members VALUES (?, ?, ?, ?, ?) ON CONFLICT(room,id) DO UPDATE SET name=excluded.name,role=excluded.role')
        .run(room, id, name, role, body.kind);
      this.log('save_member', room, id);
      return this.members(room).find(member => member.id === id);
    });
  }

  grants(room) {
    this.room(room);
    return this.db.prepare('SELECT id,member,scope,expires,revoked FROM grants WHERE room=? ORDER BY rowid DESC LIMIT 100').all(room);
  }

  grant(room, body) {
    this.room(room);
    const member = identifier(body.member);
    const scope = body.scope ?? 'read';
    if (!['read', 'read-write'].includes(scope)) fail(400, 'invalid_scope');
    if (this.db.prepare('SELECT kind FROM members WHERE room=? AND id=?').get(room, member)?.kind !== 'bot') fail(404, 'bot_missing');
    return this.atomic(() => {
      const id = randomBytes(12).toString('hex');
      const token = key('aoc_bot_');
      const expires = Date.now() + oneWeek;
      this.db.prepare('INSERT INTO grants VALUES (?, ?, ?, ?, ?, ?, NULL)').run(id, hash(token), room, member, scope, expires);
      this.log('grant_' + scope, room, id);
      return { id, member, scope, expires, token };
    });
  }

  revoke(room, id) {
    return this.atomic(() => {
      const record = this.db.prepare('SELECT revoked FROM grants WHERE room=? AND id=?').get(room, id);
      if (!record) fail(404, 'grant_missing');
      if (record.revoked === null) {
        this.db.prepare('UPDATE grants SET revoked=? WHERE room=? AND id=?').run(Date.now(), room, id);
        this.log('revoke', room, id);
      }
      return { id, revoked: true };
    });
  }

  messages(room, after, limit, latest = false) {
    const fields = 'SELECT id,member,text,created FROM messages WHERE room=?';
    if (latest) return this.db.prepare(fields + ' ORDER BY id DESC LIMIT ?').all(room, limit).reverse();
    return this.db.prepare(fields + ' AND id>? ORDER BY id LIMIT ?').all(room, after, limit);
  }

  receipts(room, after, limit, latest = false) {
    const fields = 'SELECT id,message,member,created FROM receipts WHERE room=?';
    if (latest) return this.db.prepare(fields + ' ORDER BY id DESC LIMIT ?').all(room, limit).reverse();
    return this.db.prepare(fields + ' AND id>? ORDER BY id LIMIT ?').all(room, after, limit);
  }

  send(room, member, body) {
    const clientKey = identifier(body.clientKey);
    const message = label(body.text, 2000);
    return this.atomic(() => {
      const existing = this.db.prepare('SELECT id,member,text,created FROM messages WHERE room=? AND member=? AND key=?')
        .get(room, member, clientKey);
      if (existing) {
        if (message !== existing.text) fail(409, 'key_conflict');
        return { message: existing, duplicate: true };
      }
      const row = this.db.prepare('INSERT INTO messages(room,member,key,text,created) VALUES (?, ?, ?, ?, ?) RETURNING id,member,text,created')
        .get(room, member, clientKey, message, iso());
      return { message: row, duplicate: false };
    });
  }

  acknowledge(room, member, body) {
    if (!Number.isSafeInteger(body.message) || body.message <= 0) fail(400, 'invalid_message');
    return this.atomic(() => {
      const message = this.db.prepare('SELECT member FROM messages WHERE id=? AND room=?').get(body.message, room);
      if (!message) fail(404, 'message_missing');
      if (message.member === member) fail(400, 'own_message');
      const inserted = this.db.prepare('INSERT OR IGNORE INTO receipts(room,message,member,created) VALUES (?, ?, ?, ?)')
        .run(room, body.message, member, iso());
      return { message: body.message, member, duplicate: inserted.changes === 0 };
    });
  }
}
