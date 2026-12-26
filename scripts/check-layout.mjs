import { serviceById } from '../public/connection-catalog.js';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { makeServer } from '../server.mjs';
import { checked, localChat } from '../lib/chat-client.mjs';
import { initChat, openChat, readOperatorKey } from '../lib/chat-store.mjs';

const binary = process.argv[2];
if (!binary) {
  console.error('用法：npm run test:browser -- /path/to/chromium');
  process.exit(1);
}

const qa = fileURLToPath(new URL('../.qa/', import.meta.url));
await mkdir(qa, { recursive: true });
const scratch = await mkdtemp(qa + 'browser-');
const root = new URL(pathToFileURL(scratch).href + '/');
const evidence = resolve(qa, 'screenshots');
await mkdir(evidence, { recursive: true });
const server = makeServer({ configRoot: root });
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
let origin = 'http://127.0.0.1:' + server.address().port;
let localServer;
let chatStore;
const browser = spawn(binary, [
  '--headless', '--remote-debugging-pipe', '--disable-background-networking', '--disable-sync',
  '--no-first-run', '--no-default-browser-check', '--disable-component-update', '--disable-breakpad',
  '--disable-features=MediaRouter,Translate,OptimizationHints',
  '--proxy-server=http://127.0.0.1:9', '--proxy-bypass-list=127.0.0.1',
  '--user-data-dir=' + resolve(scratch, 'profile'), 'about:blank'
], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], env: { ...process.env, TMPDIR: scratch } });
const stopped = new Promise(resolve => browser.once('close', resolve));

const pending = new Map();
const blocked = [];
const browserErrors = [];
const receiptResponses = [];
let sessionId;
let counter = 0;
let remainder = '';

function command(method, params = {}, session) {
  return new Promise((resolve, reject) => {
    const id = ++counter;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error('Chromium command timed out: ' + method));
    }, 8000);
    pending.set(id, { resolve, reject, timer });
    browser.stdio[3].write(JSON.stringify({ id, method, params, sessionId: session }) + '\0', error => {
      if (!error) return;
      clearTimeout(timer);
      pending.delete(id);
      reject(error);
    });
  });
}

browser.once('error', error => {
  for (const request of pending.values()) {
    clearTimeout(request.timer);
    request.reject(error);
  }
  pending.clear();
});

browser.stdio[4].setEncoding('utf8').on('data', chunk => {
  const packets = (remainder + chunk).split('\0');
  remainder = packets.pop();
  for (const packet of packets) {
    const event = JSON.parse(packet);
    const request = pending.get(event.id);
    if (request) {
      pending.delete(event.id);
      clearTimeout(request.timer);
      if (event.error) request.reject(new Error(event.error.message));
      else request.resolve(event.result);
    } else if (event.method === 'Fetch.requestPaused') {
      const { requestId, request } = event.params;
      const url = new URL(request.url);
      const localAdminWrite = localServer && ['/api/chat/admin/', '/api/chat/mail/operator/'].some(prefix => url.pathname.startsWith(prefix)) && ['PUT', 'POST'].includes(request.method);
      const allowed = url.origin === origin && (['GET', 'HEAD'].includes(request.method) || localAdminWrite);
      if (!allowed) blocked.push(request.url);
      const action = allowed ? 'Fetch.continueRequest' : 'Fetch.failRequest';
      void command(action, allowed ? { requestId } : { requestId, errorReason: 'BlockedByClient' }, event.sessionId)
        .catch(error => browserErrors.push(error.message));
    } else if (event.method === 'Network.responseReceived') {
      const { url, status } = event.params.response;
      const pathname = new URL(url).pathname;
      if (pathname.startsWith('/api/chat/mail/operator/') && pathname.includes('/event/')) receiptResponses.push({ pathname, status });
    } else if (event.method === 'Runtime.exceptionThrown') {
      browserErrors.push(event.params.exceptionDetails.text);
    }
  }
});

const send = (method, params) => command(method, params, sessionId);
async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  assert.equal(result.exceptionDetails, undefined);
  return result.result.value;
}
const visible = selector => 'Boolean(document.querySelector(' + JSON.stringify(selector) + '))';
const pageIncludes = text => 'document.querySelector("main")?.textContent.includes(' + JSON.stringify(text) + ')';

async function waitFor(expression) {
  for (let index = 0; index < 80; index++) {
    if (await evaluate(expression)) return;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.fail('Browser condition did not appear: ' + expression);
}

async function go(path, expected) {
  await send('Page.navigate', { url: origin + path });
  await waitFor(pageIncludes(expected));
}

async function click(selector, mobile) {
  const query = JSON.stringify(selector);
  await waitFor(visible(selector));
  const { x, y } = await evaluate('(() => { const item = document.querySelector(' + query +
    '); item.scrollIntoView({block:"center"}); const box = item.getBoundingClientRect(); ' +
    'return {x: box.x + box.width / 2, y: box.y + box.height / 2}; })()');
  if (mobile) {
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else {
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  }
}

async function noOverflow(width) {
  const layout = await evaluate('({ width: innerWidth, scroll: document.documentElement.scrollWidth })');
  assert.equal(layout.width, width);
  assert.ok(layout.scroll <= width, 'Horizontal overflow at ' + width + 'px');
}

async function screenshot(name) {
  await evaluate('document.fonts.ready.then(() => Promise.all(Array.from(document.images, img => img.decode())))');
  await evaluate('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))');
  const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  await writeFile(resolve(evidence, name + '.png'), Buffer.from(data, 'base64'));
}

async function checkRecipientReceipt() {
  const chatDirectory = resolve(scratch, 'receipt-chat');
  initChat(chatDirectory);
  chatStore = openChat(chatDirectory);
  localServer = makeServer({ configRoot: root, chat: chatStore });
  await new Promise(resolve => localServer.listen(0, '127.0.0.1', resolve));
  const port = localServer.address().port;
  origin = 'http://127.0.0.1:' + port;
  const operator = readOperatorKey(chatDirectory);
  const room = 'receipt-fixture';
  chatStore.saveRoom(room, { name: '合成收件回歸' });
  chatStore.saveMember(room, 'fixture-sender', { name: '合成寄件端', role: '測試', kind: 'bot' });
  const { token } = chatStore.grant(room, { member: 'fixture-sender', scope: 'read-write' });
  const agent = (route, body) => localChat('/api/chat/mail/agent/' + room + '/' + route, {
    port, token, method: body ? 'POST' : 'GET', body
  });
  const lookup = async () => checked(await agent('lookup?sender=fixture-sender&key=receipt-one'));
  const { message } = checked(await agent('send', {
    recipient: 'operator', clientKey: 'receipt-one', text: '合成收件回歸訊息'
  }));
  const id = String(message.id);
  assert.equal(message.pending, true);
  await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await go('/mailbox', '本機收件匣已鎖定');
  await evaluate('document.querySelector(".mail-page [name=token]").value = ' + JSON.stringify(operator));
  await click('[data-form="unlock"] button', false);
  await waitFor(pageIncludes('合成收件回歸訊息'));

  const badge = label => 'Array.from(document.querySelectorAll(".mail-card .badge")).some(b => b.textContent === ' +
    JSON.stringify(label) + ')';
  const selector = kind => '[data-event="' + kind + '"]';
  const dataId = kind => 'document.querySelector(' + JSON.stringify(selector(kind)) + ').dataset.id';
  const receiptPath = '/api/chat/mail/operator/' + room + '/event/' + id;
  const responseStatuses = () => receiptResponses.filter(response => response.pathname === receiptPath).map(response => response.status);
  const waitResponses = async count => {
    for (let attempt = 0; attempt < 80 && responseStatuses().length < count; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.equal(responseStatuses().length, count);
  };
  assert.equal(await evaluate(dataId('check')), id);
  await waitFor(badge('待查'));
  await click(selector('check'), false);
  await waitFor(badge('收件端已查'));
  let record = await lookup();
  assert.equal(record.id, message.id);
  assert.equal(record.pending, false);
  assert.ok(record.checked);
  assert.equal(record.read, null);
  await waitResponses(1);
  assert.deepEqual(responseStatuses(), [201]);

  await evaluate('globalThis.previousReceiptButton = document.querySelector(".mail-card [data-event=check]"); true');
  await click(selector('check'), false);
  await waitResponses(2);
  assert.deepEqual(responseStatuses(), [201, 200]);
  assert.equal((await lookup()).checked, record.checked);
  await waitFor('!document.querySelector(".mail-card [data-event=check]").isSameNode(globalThis.previousReceiptButton)');

  assert.equal(await evaluate(dataId('read')), id);
  await click(selector('read'), false);
  await waitFor(badge('已讀'));
  record = await lookup();
  assert.ok(record.read);
  assert.equal(record.id, message.id);
  assert.deepEqual(record.replies, []);
  assert.equal(record.handoff, null);

  const reply = '.mail-reply[data-reply="' + id + '"]';
  await evaluate('document.querySelector(' + JSON.stringify(reply + ' textarea') + ').value = "合成收件端回覆"');
  await click(reply + ' button', false);
  await waitFor(badge('已回覆'));
  record = await lookup();
  assert.equal(record.id, message.id);
  assert.equal(record.replies[0].text, '合成收件端回覆');
  assert.equal(record.handoff, null);

  assert.equal(await evaluate(dataId('handoff')), id);
  await click(selector('handoff'), false);
  await waitFor(badge('已接班 ACK'));
  record = await lookup();
  assert.equal(record.id, message.id);
  assert.equal(record.pending, false);
  assert.ok(record.checked && record.read && record.handoff);
  assert.equal(record.replies.length, 1);
  await waitResponses(5);
  assert.deepEqual(responseStatuses(), [201, 200, 201, 201, 201]);
  assert.equal(receiptResponses.length, 5);
  assert.deepEqual(blocked, []);
  assert.deepEqual(browserErrors, []);
  await screenshot('mailbox-receipt-regression');
  console.log('Chromium recipient #' + id + ': check 201, repeated check 200, pending=false, read/reply/handoff 201 on the same ID');
}

async function checkLayout() {
  for (const [width, height] of [[375, 812], [430, 932], [1440, 1000]]) {
    const mobile = width < 641;
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
    await send('Emulation.setTouchEmulationEnabled', { enabled: mobile });
    await go('/?viewport=' + width + '#home', '整理本週工作重點');
    await waitFor('document.querySelector("#mode").textContent === "示範資料"');
    await noOverflow(width);
    if (!mobile) await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 0, y: 0 });
    await screenshot('home-' + width);
    await click('.hero .primary', mobile);
    await waitFor(pageIncludes('任務詳情'));
    await noOverflow(width);
    await click('[data-filter="done"]', mobile);
    await waitFor('document.querySelector("#task-results").textContent.includes("完成首頁文案初稿")');
    assert.equal(await evaluate('document.querySelectorAll("#task-results li").length'), 1);
    await click('nav [data-page="offices"]', mobile);
    await waitFor(pageIncludes('地端辦公室'));
    assert.equal(await evaluate('document.querySelectorAll(".subpage section").length'), 2);
    await noOverflow(width);
    await click('nav [data-page="devices"]', mobile);
    await waitFor(pageIncludes('雲端執行節點'));
    await noOverflow(width);
    assert.equal(await evaluate('document.querySelectorAll(".badge.demo").length'), 2);
    await go('/?chat=' + width + '#chat', '產品工作室');
    await waitFor(pageIncludes('送達未驗證'));
    await noOverflow(width);
    if (!mobile) await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 0, y: 0 });
    await screenshot('chat-' + width);
    await click('[data-room="notes"]', mobile);
    await waitFor(pageIncludes('還沒有訊息'));
    assert.equal(await evaluate(visible('.chat-composer')), false);
    await go('/design', 'AI 辦公室設計公版');
    await noOverflow(width);
    await screenshot('design-' + width);
    await go('/connections?width=' + width, 'Muse1');
    await waitFor(pageIncludes('SQLite 可用'));
    await noOverflow(width);
    await screenshot('connections-' + width);
    for (const [index, name] of [[1, 'Muse1'], [2, 'Muse2']]) {
      await click('[data-member-entry="fixture-muse-' + (index === 1 ? 'one' : 'two') + '"]', mobile);
      await waitFor(visible('.connection-dialog[open]'));
      assert.equal(await evaluate('document.querySelector(".connection-dialog h2").textContent'), name + ' · Muse');
      const link = await evaluate('(() => { const a = document.querySelector(".connection-dialog a.primary"); return {href:a.href, target:a.target, rel:a.rel, referrer:a.referrerPolicy}; })()');
      assert.equal(link.href, serviceById('muse').url);
      assert.equal(link.target, '_blank');
      assert.equal(link.rel, 'noopener noreferrer');
      assert.equal(link.referrer, 'no-referrer');
      if (index === 1 && width === 430) await screenshot('connections-official-430');
      await click('.connection-dialog [data-close]', mobile);
    }
    await go('/mailbox?width=' + width, '收件匣示範');
    await noOverflow(width);
    assert.equal(await evaluate(pageIncludes('未配對／原生喚醒待配置')), true);
    assert.equal(await evaluate('document.querySelector("[name=layout]").options.length'), 5);
    await screenshot('mailbox-' + width);
    console.log(width + ' px · existing pages and mailbox OK');
  }

  await go('/connections?case=roster', 'Muse1');
  await click('[data-roster-mode="local"]', false);
  await waitFor(pageIncludes('這個服務還沒有成員'));
  await click('[data-add-member]', false);
  await waitFor(visible('.connection-dialog[open]'));
  await evaluate('document.querySelector(".connection-dialog [name=name]").value = "合成角色"; document.querySelector(".connection-dialog [name=role]").value = "規劃"; document.querySelector(".connection-dialog [name=rank]").value = "backup"; document.querySelector(".connection-dialog [name=report]").value = "reported"');
  await click('.connection-dialog button[type=submit]', false);
  await waitFor(pageIncludes('本人回報 · 未驗證'));
  await waitFor(pageIncludes('尚未實測'));
  assert.equal(await evaluate(pageIncludes('已連線')), false);
  await click('[data-edit-member]', false);
  await waitFor(visible('.connection-dialog[open]'));
  await evaluate('document.querySelector(".connection-dialog [name=role]").value = "檢查"');
  await click('.connection-dialog button[type=submit]', false);
  await waitFor(pageIncludes('檢查 · 備援'));
  await go('/connections?case=persisted', '合成角色');
  assert.equal(await evaluate(pageIncludes('本人回報 · 未驗證')), true);
  await screenshot('connections-local-1440');
  await click('[data-service="stacking"]', false);
  await waitFor(pageIncludes('來源未知 · 尚未新增官方入口'));
  assert.equal(await evaluate(visible('[data-service-entry]')), false);
  await click('[data-service="muse"]', false);
  await click('[data-edit-member]', false);
  await waitFor(visible('.connection-dialog[open]'));
  await click('[data-remove-member]', false);
  await click('[data-confirm-remove]', false);
  await waitFor(pageIncludes('已移除本機代稱'));
  await click('[data-roster-mode="demo"]', false);
  await waitFor(pageIncludes('Muse1'));
  assert.equal(await evaluate('document.querySelector(".connection-member-list").textContent.includes("合成角色")'), false);
  console.log('Browser independent member entry links, safe handoff, local add/edit/persist/remove, and unsupported service OK');

  await go('/design', 'AI 辦公室設計公版');
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  assert.equal(await evaluate('matchMedia("(prefers-reduced-motion: reduce)").matches'), true);
  assert.ok(await evaluate('parseFloat(getComputedStyle(document.querySelector(".design-card")).transitionDuration) < 0.001'));
  await send('Emulation.setEmulatedMedia', { features: [] });

  await go('/#devices', '雲端執行節點');
  const put = (name, object) => writeFile(new URL(name, root), JSON.stringify(object));
  await put('office.local.json', { schemaVersion: 1, mode: 'local', focus: null, members: null, devices: null });
  await click('#refresh', false);
  await waitFor(pageIncludes('目前沒有裝置'));
  await go('/#home', '還沒有設定首頁焦點');
  await go('/#tasks/missing-fixture', '找不到這筆任務');
  assert.equal(await evaluate(pageIncludes('目前沒有留言')), true);
  await go('/#offices', '尚未配置成員');
  console.log('Browser empty state, missing task and refresh OK');

  await put('office.local.json', {
    schemaVersion: 1, mode: 'local', adapter: 'local-file', focus: 'missing-fixture',
    members: [{ id: 'm', name: '合成成員', group: 'local', agentId: 'synthetic-agent' }],
    devices: [
      { id: 'a', name: '錯誤鏈路案例', deviceId: 'synthetic-device', group: 'local', memberId: 'm' },
      { id: 'b', name: '空識別碼案例', deviceId: null, group: 'local', memberId: 'm' }
    ]
  });
  await put('observations.local.json', {
    schemaVersion: 1, devices: [
      { deviceId: 'synthetic-device', agentId: 'wrong-fixture-agent', state: 'reporting', observedAt: new Date().toISOString() }
    ]
  });
  await go('/?case=invalid#devices', '錯誤鏈路案例');
  await waitFor(pageIncludes('鏈路不符'));
  assert.equal(await evaluate(pageIncludes('未設定')), true);
  assert.equal(await evaluate(pageIncludes('已連線')), false);
  await send('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 1, mobile: true });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await noOverflow(375);
  await screenshot('devices-invalid');
  await go('/#home', '首頁焦點對應的任務不存在');
  assert.equal(await evaluate(pageIncludes('還沒有設定首頁焦點')), true);
  assert.deepEqual(blocked, []);
  assert.deepEqual(browserErrors, []);
  console.log('Browser mismatched chain, unset device and missing focus OK');

  const chatDirectory = resolve(scratch, '.chat-local');
  initChat(chatDirectory);
  chatStore = openChat(chatDirectory);
  localServer = makeServer({ configRoot: root, chat: chatStore });
  await new Promise(resolve => localServer.listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + localServer.address().port;
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await send('Emulation.setTouchEmulationEnabled', { enabled: false });
  await go('/#chat', '本機群組已鎖定');
  await screenshot('chat-locked');
  await evaluate('document.querySelector("[name=token]").value = ' + JSON.stringify(readOperatorKey(chatDirectory)));
  await click('.access-form .primary', false);
  await waitFor(pageIncludes('新增你的第一個群組'));
  await click('[data-form="room"]', false);
  await waitFor(visible('dialog[open]'));
  await evaluate('document.querySelector("dialog [name=id]").value = "fixture"; document.querySelector("dialog [name=name]").value = "合成會話"');
  await click('dialog .primary', false);
  await waitFor(pageIncludes('已儲存群組'));
  await click('[data-form="edit-room"]', false);
  await waitFor(visible('dialog[open]'));
  await evaluate('document.querySelector("dialog [name=name]").value = "合成會話改名"');
  await click('dialog .primary', false);
  await waitFor(pageIncludes('合成會話改名'));
  await click('[data-form="member"]', false);
  await waitFor(visible('dialog[open]'));
  await evaluate('document.querySelector("dialog [name=id]").value = "fixture-bot"; document.querySelector("dialog [name=name]").value = "合成測試員"; document.querySelector("dialog [name=role]").value = "測試"');
  await click('dialog .primary', false);
  await waitFor(pageIncludes('已儲存成員'));
  await waitFor(pageIncludes('未授權 · 未驗證'));
  await click('[data-edit-member="fixture-bot"]', false);
  await waitFor(visible('dialog[open]'));
  await evaluate('document.querySelector("dialog [name=role]").value = "驗收觀測"');
  await click('dialog .primary', false);
  await waitFor(pageIncludes('驗收觀測'));
  await evaluate('document.querySelector("#chat-message").value = "人員送出合成訊息"');
  await click('.chat-composer .primary', false);
  await waitFor(pageIncludes('人員送出合成訊息'));
  await waitFor(pageIncludes('已存入本機 · 送達未驗證'));
  await screenshot('chat-local-1440');
  const grant = chatStore.grant('fixture', { member: 'fixture-bot', scope: 'read-write' });
  const roomMessages = await localChat('/api/chat/rooms/fixture/messages', { port: localServer.address().port, token: grant.token });
  const first = checked(roomMessages).items[0];
  checked(await localChat('/api/chat/rooms/fixture/receipts', {
    port: localServer.address().port, token: grant.token, method: 'POST', body: { message: first.id }
  }));
  await click('[data-sync]', false);
  await waitFor(pageIncludes('Bot 回報收到 · 合成測試員'));
  await screenshot('chat-receipt-1440');
  await click('[data-lock]', false);
  await waitFor(pageIncludes('本機群組已鎖定'));
  assert.deepEqual(blocked, []);
  assert.deepEqual(browserErrors, []);
  console.log('Browser local chat: room, members, send, receipt and lock OK');
  await go('/mailbox', '本機收件匣已鎖定');
  await evaluate('document.querySelector(".mail-page [name=token]").value = ' + JSON.stringify(readOperatorKey(chatDirectory)));
  await click('[data-form="unlock"] button', false);
  await waitFor(visible('[data-form=setup] [name=room]'));
  await evaluate('document.querySelector(".mail-page [name=layout]").value = "dot-muse"; document.querySelector(".mail-page [name=layout]").dispatchEvent(new Event("change", {bubbles:true}));');
  await evaluate('document.querySelector("[data-form=setup] [name=room]").value = "mail-fixture"; document.querySelector("[data-form=setup] [name=name]").value = "合成房間";');
  await click('[data-form=setup] button', false);
  await waitFor(pageIncludes('Muse 2 · agent-2'));
  await waitFor(pageIncludes('待配對'));
  await evaluate('document.querySelector(".mail-compose [name=recipient]").value = "agent-2"; document.querySelector(".mail-compose textarea").value = "瀏覽器合成收發";');
  await click('.mail-compose button', false);
  await waitFor(pageIncludes('瀏覽器合成收發'));
  await waitFor(pageIncludes('待查'));
  await screenshot('mailbox-local-1440');
  await click('.mail-page [data-lock]', false);
  await waitFor(pageIncludes('本機收件匣已鎖定'));
  assert.deepEqual(blocked, []);
  assert.deepEqual(browserErrors, []);
  console.log('Browser mailbox: local wizard, Dot + Muse roster, directed send, pending and lock OK');
}

try {
  await once(browser, 'spawn');
  const { targetId } = await command('Target.createTarget', { url: 'about:blank' });
  ({ sessionId } = await command('Target.attachToTarget', { targetId, flatten: true }));
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  if (!process.argv.includes('--mail-receipt-only')) await checkLayout();
  if (localServer) {
    await new Promise(resolve => localServer.close(resolve));
    chatStore.close();
    localServer = null;
    chatStore = null;
  }
  await checkRecipientReceipt();
} finally {
  if (browser.pid) browser.kill();
  await stopped;
  if (localServer) await new Promise(resolve => localServer.close(resolve));
  chatStore?.close();
  await new Promise(resolve => server.close(resolve));
  await rm(scratch, { recursive: true, force: true });
}
