import { officialUrl } from '../public/connection-catalog.js';
import { createHash } from 'node:crypto';
import { copyFile, lstat, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { isIP } from 'node:net';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const inventory = 'PUBLIC-FILES.txt';
const manifest = 'SHA256SUMS';
const local = new Set(['.git', '.qa', '.chat-local', '.release', 'node_modules', 'office.local.json', 'observations.local.json', '.DS_Store']);
const pathPattern = /^(?:(?:lib|public|scripts|test)\/)?[a-zA-Z0-9][a-zA-Z0-9._-]*$|^\.(?:gitattributes|gitignore)$/;
const checks = [
  ['private key', /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/],
  ['provider token', /\b(?:sk-(?:proj-|live_|test_)?[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[baprs]-[A-Za-z0-9-]{12,}|AKIA[0-9A-Z]{16}|AIza[A-Za-z0-9_-]{35})\b/],
  ['chat or bearer token', /\b(?:aoc_(?:op|bot)_[A-Za-z0-9_-]{43}|Bearer[ \t]+[A-Za-z0-9._~+\/=-]{18,})\b/i],
  ['JWT', /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{10,}\b/],
  ['credential literal', /(?:^|[,{;\s])["']?(?:api[_-]?key|access[_-]?token|client[_-]?secret|password|authorization)["']?\s*[:=]\s*["'][^"'\r\n]{8,}["']/im],
  ['user directory', /(?:\/(?:Users|home)\/[a-zA-Z0-9._-]+|[A-Z]:\\Users\\[a-zA-Z0-9._-]+)/i],
  ['tailnet or SSH remote', /\.ts\.net\b|\b[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+:[\w./-]+/i],
  ['non-example email', /\b[\w.%+-]+@(?!example\.(?:com|net|org)\b)[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/],
  ['non-local URL', /https?:\/\/(?!(?:www\.w3\.org\/2000\/svg\b|(?:127\.0\.0\.1|localhost)(?=[:/\s'"]|$)|[a-z0-9.-]+\.invalid\b))[a-z0-9.-]+\b/i]
];

// Binary files remain forbidden except these individually reviewed, metadata-free demo screenshots.
const approvedPreviewImages = new Map([
  ['public/preview-desktop.png', 'a995122f192632158772226d7c4d6201ad52329c7b4010271697ded821d24e45'],
  ['public/preview-mobile.png', 'b7804812ec0e832c9abf578c6eb09179ea8e2443da4d6c78da71210d43787027'],
  ['public/preview-inbox.png', '059f3a012847ef2743426bbbd3dead9b4a064e5b924b73ca50c23d2d01c082d4'],
]);

const officialSources = new Set(['public/connection-catalog.js', 'CONNECTIONS.md', 'SHARE-READY.md']);
const officialHosts = new Set([
  'nodejs.org', 'git-scm.com', 'login.tailscale.com', 'tailscale.com',
  'orca.dev', 'learn.chatgpt.com', 'code.claude.com', 'cursor.com', 'chatgpt.com', 'help.openai.com',
  'muse.ai', 'www.meta.com', 'about.fb.com', 'grok.com'
]);

export function sourceFlags(content, path = '') {
  const checkedLinks = officialSources.has(path)
    ? content.replace(/https:\/\/[^\s"'<>()\[\]\x60]+/g, value => {
      const url = officialUrl(value);
      return url && officialHosts.has(new URL(url).hostname) ? '' : value;
    })
    : content;
  const found = checks.filter(([label, pattern]) =>
    pattern.test(label === 'non-local URL' ? checkedLinks : content)).map(([label]) => label);
  if (/^version https:\/\/git-lfs\.github\.com\/spec\/v1\s*$/m.test(content)) found.push('Git LFS pointer');
  if (content.includes('\0')) found.push('binary data');
  const addresses = [...content.matchAll(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g)].map(row => row[0]);
  if (addresses.some(value => isIP(value) === 4 && !value.startsWith('127.'))) found.push('non-loopback IPv4');
  const ipv6 = [...content.matchAll(/(?<![\w:])(?:[a-f0-9]*:){2,}[a-f0-9:.]*(?![\w:])/ig)].map(row => row[0]);
  if (ipv6.some(value => isIP(value) === 6 && !/^(?:0{1,4}:)*(?:::|:)0{0,3}1$/.test(value))) found.push('non-loopback IPv6');
  return found;
}

async function inventoryLines() {
  const path = join(root, inventory);
  if (!(await lstat(path)).isFile()) throw Error('Inventory must be a regular file.');
  const paths = (await readFile(path, 'utf8')).trim().split('\n');
  if (!paths.includes(inventory) || paths.includes(manifest) ||
      !paths.every(path => pathPattern.test(path) && !local.has(path)) ||
      new Set(paths).size !== paths.length || [...paths].sort().join('\n') !== paths.join('\n')) throw Error('Invalid inventory.');
  return paths;
}

async function collect(directory = root) {
  const paths = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const full = join(directory, entry.name);
    const path = relative(root, full).split('\\').join('/');
    if (entry.isSymbolicLink()) throw Error('Unexpected symlink: ' + path);
    if (directory === root && (local.has(entry.name) || entry.name === manifest || /^\.env(?:\.|$)/.test(entry.name))) continue;
    if (entry.isDirectory() && directory === root && /^(lib|public|scripts|test)$/.test(entry.name)) paths.push(...await collect(full));
    else if (entry.isFile() && pathPattern.test(path)) paths.push(path);
    else throw Error('Unexpected candidate path: ' + path);
  }
  return paths.sort();
}

async function inspect(paths) {
  const failures = [];
  const hashes = [];
  for (const path of paths) {
    const bytes = await readFile(join(root, path));
    const digest = createHash('sha256').update(bytes).digest('hex');
    if (approvedPreviewImages.has(path)) {
      if (digest !== approvedPreviewImages.get(path)) failures.push(path + ' · unreviewed preview image');
    } else {
      const content = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      for (const flag of sourceFlags(content, path)) failures.push(path + ' · ' + flag);
    }
    hashes.push(digest + '  ' + path);
  }
  if (failures.length) throw Error(failures.join('\n'));
  return hashes.join('\n') + '\n';
}

async function run(operation) {
  if (!['scan', 'write', 'verify', 'pack'].includes(operation)) throw Error('Expected scan, write, verify or pack.');
  const expected = await inventoryLines();
  const actual = await collect();
  const unexpected = actual.filter(path => !expected.includes(path));
  const missing = expected.filter(path => !actual.includes(path));
  if (unexpected.length || missing.length) throw Error('Inventory drift. Extra: ' + unexpected.join(', ') + '. Missing: ' + missing.join(', '));
  const contents = await inspect(expected);
  const manifestPath = join(root, manifest);
  if (operation === 'write') await writeFile(manifestPath, contents);
  if (['verify', 'pack'].includes(operation) && contents !== await readFile(manifestPath, 'utf8')) throw Error('SHA256SUMS differs from the candidate.');
  if (operation === 'pack') {
    const release = join(root, '.release');
    await mkdir(release, { recursive: true, mode: 0o700 });
    const target = join(release, 'ai-office-v0.4-share-ready');
    await mkdir(target, { mode: 0o700 });
    for (const path of [...expected, manifest]) {
      const file = join(target, path);
      await mkdir(dirname(file), { recursive: true });
      await copyFile(join(root, path), file);
    }
    const packed = await Promise.all(expected.map(async path =>
      createHash('sha256').update(await readFile(join(target, path))).digest('hex') + '  ' + path));
    if (packed.join('\n') + '\n' !== contents) throw Error('Packed contents differ.');
    console.log('.release/ai-office-v0.4-share-ready ready for local review');
  }
  console.log(operation + ' OK · ' + expected.length + ' public files');
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try { await run(process.argv[2]); }
  catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
