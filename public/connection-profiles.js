import { serviceById } from './connection-catalog.js';

export const storageKey = 'ai-office.connection-roster.v1';
export const maxProfiles = 100;
const labelPattern = /^[\p{L}\p{N}][\p{L}\p{N} _-]{0,31}$/u;
const idPattern = /^[a-f0-9-]{36}$/;
const looksSensitive = /(?:aoc_(?:op|bot)_|sk-(?:proj-|live_)?|gh[pousr]_)/i;

function cleanLabel(value) {
  if (typeof value !== 'string') return null;
  const label = value.trim();
  return labelPattern.test(label) && !looksSensitive.test(label) ? label : null;
}

function isoTime(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString() === value ? value : null;
}

export function normalizeProfile(input) {
  if (input === null || typeof input !== 'object' || !idPattern.test(input.id ?? '') || !serviceById(input.service)) return null;
  const name = cleanLabel(input.name);
  const role = cleanLabel(input.role);
  if (!name || !role || !['main', 'backup'].includes(input.rank)) return null;
  return {
    id: input.id, service: input.service, name, role, rank: input.rank,
    updatedAt: isoTime(input.updatedAt),
    reportedAt: serviceById(input.service).signIn ? isoTime(input.reportedAt) : null
  };
}

export function readProfiles(raw) {
  let values;
  try { values = JSON.parse(raw); }
  catch { return []; }
  if (!Array.isArray(values)) return [];
  const profiles = new Map();
  for (const entry of values.slice(0, maxProfiles)) {
    const profile = normalizeProfile(entry);
    if (profile && !profiles.has(profile.id)) profiles.set(profile.id, profile);
  }
  return [...profiles.values()];
}

export function profileStates(service, profile, isDemo = false) {
  const missingEntry = !service.url && !service.signIn;
  return {
    connection: service.setup,
    login: missingEntry ? '尚未支援' : !service.signIn ? '不適用' :
      profile.reportedAt && !isDemo ? '本人回報 · 未驗證' : '未知 · 未驗證',
    test: '尚未實測',
    reportTime: !isDemo && service.signIn ? profile.reportedAt : null
  };
}
