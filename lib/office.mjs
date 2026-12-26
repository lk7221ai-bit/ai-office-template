import { adapters } from './adapters.mjs';
import { demo } from './demo.mjs';
import { readLocalJson } from './read-json.mjs';

const groups = ['cloud', 'local'];
const taskStates = ['todo', 'doing', 'done'];
const observationStates = ['reporting', 'offline'];
const freshFor = 15 * 60_000;
const allowedClockSkew = 60_000;

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const list = value => Array.isArray(value) ? value.slice(0, 200).filter(object) : [];
const text = (value, limit) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
const id = value => typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$/.test(value) ? value : null;
const group = value => groups.includes(value) ? value : null;

function unique(rows) {
  const seen = new Set();
  return rows.filter(row => {
    if (!row.id || seen.has(row.id)) return false;
    seen.add(row.id);
    return true;
  });
}

export function normalizeConfig(raw) {
  if (!object(raw) || raw.schemaVersion !== 1 || !['demo', 'local'].includes(raw.mode)) {
    throw new Error('Invalid office configuration');
  }
  return {
    mode: raw.mode,
    adapter: typeof raw.adapter === 'string' ? id(raw.adapter) : 'none',
    focus: id(raw.focus),
    members: unique(list(raw.members).map(row => ({
      id: id(row.id), name: text(row.name, 60) || '未命名成員',
      role: text(row.role, 80) || '未設定角色', group: group(row.group), agentId: id(row.agentId)
    }))),
    devices: unique(list(raw.devices).map(row => ({
      id: id(row.id), name: text(row.name, 80) || '未命名裝置',
      group: group(row.group), deviceId: id(row.deviceId), memberId: id(row.memberId)
    }))),
    tasks: unique(list(raw.tasks).map(row => ({
      id: id(row.id), title: text(row.title, 120) || '未命名任務', description: text(row.description, 600),
      status: taskStates.includes(row.status) ? row.status : 'todo', memberId: id(row.memberId)
    }))),
    notes: list(raw.notes).map(row => ({
      text: text(row.text, 600), memberId: id(row.memberId), taskId: id(row.taskId)
    })).filter(row => row.text)
  };
}

function validateObservations(raw) {
  if (!object(raw) || raw.schemaVersion !== 1 || !Array.isArray(raw.devices) || raw.devices.length > 200) {
    throw new Error('Invalid adapter output');
  }
  return raw.devices;
}

function deviceState(device, member, { mode, adapter, adapterFailed, observations, now, ambiguous }) {
  if (mode === 'demo') return 'demo';
  if (!device.deviceId || !device.group || !device.memberId) return 'unconfigured';
  if (!member || member.group !== device.group || ambiguous) return 'mismatch';
  if (!member.agentId) return 'unconfigured';
  if (adapterFailed) return 'error';
  if (adapter === 'none') return 'unverified';

  const matches = observations.filter(row => object(row) && row.deviceId === device.deviceId);
  if (!matches.length) return 'unverified';
  const [match] = matches;
  if (matches.length !== 1 || match.agentId !== member.agentId || !observationStates.includes(match.state)) return 'mismatch';

  const timestamp = typeof match.observedAt === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(match.observedAt)
    ? Date.parse(match.observedAt) : NaN;
  const canonical = Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : '';
  if (!canonical || ![canonical, canonical.replace(/\.000Z$/, 'Z')].includes(match.observedAt) || timestamp > now + allowedClockSkew) return 'mismatch';
  if (now - timestamp > freshFor) return 'stale';
  return match.state;
}

export function projectOffice(config, { observations = [], adapterFailed = false, now = Date.now(), notice = null } = {}) {
  const members = new Map(config.members.map(member => [member.id, member]));
  const tasks = new Map(config.tasks.map(task => [task.id, task]));
  const deviceCounts = new Map();
  for (const { deviceId } of config.devices) deviceCounts.set(deviceId, (deviceCounts.get(deviceId) ?? 0) + 1);

  return {
    mode: config.mode,
    notice,
    focus: tasks.has(config.focus) ? config.focus : null,
    focusMissing: Boolean(config.focus && !tasks.has(config.focus)),
    members: config.members.map(({ id, name, role, group, agentId }) => ({ id, name, role, group, hasAgent: Boolean(agentId) })),
    devices: config.devices.map(device => {
      const member = members.get(device.memberId);
      const status = deviceState(device, member, {
        ...config, adapterFailed, observations, now, ambiguous: deviceCounts.get(device.deviceId) > 1
      });
      return { id: device.id, name: device.name, group: device.group, status, memberName: member?.name ?? null };
    }),
    tasks: config.tasks.map(({ memberId, ...task }) => ({ ...task, memberName: members.get(memberId)?.name ?? null })),
    notes: config.notes.map(({ text, memberId, taskId }) => ({
      text, memberName: members.get(memberId)?.name ?? null, taskTitle: tasks.get(taskId)?.title ?? null
    }))
  };
}

export async function loadOffice(root, { now = Date.now(), registry = adapters } = {}) {
  let config;
  try {
    const raw = await readLocalJson(new URL('office.local.json', root));
    const supplied = normalizeConfig(raw);
    config = supplied.mode === 'demo' ? normalizeConfig(demo) : supplied;
  } catch (error) {
    if (error.code === 'ENOENT') return projectOffice(normalizeConfig(demo));
    return projectOffice(normalizeConfig({ mode: 'local', schemaVersion: 1 }), { notice: 'config-error' });
  }

  if (config.mode === 'demo' || config.adapter === 'none') return projectOffice(config);
  const adapter = registry.get(config.adapter);
  try {
    const observations = validateObservations(await adapter.readObservations({ root }));
    return projectOffice(config, { observations, now });
  } catch {
    return projectOffice(config, { adapterFailed: true, notice: adapter ? 'adapter-error' : 'adapter-unknown' });
  }
}
