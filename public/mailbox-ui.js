const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[c]);
const layouts = {
  solo: '一人＋一位 Agent', 'dot-dot': 'Dot＋Dot', 'dot-muse': 'Dot＋Muse', 'muse-muse': 'Muse＋Muse', custom: '自訂 1–8 位 Agent'
};
const errors = {
  invalid_authorization: '本機管理金鑰無效。', authorization_required: '請由管理者開啟本機收件匣。',
  local_chat_disabled: '需另行啟動本機聊天室。', already_exists: '房間 ID 已存在，請選擇新 ID。',
  invalid_id: 'ID 需為小寫英數、底線或連字號。', invalid_layout: '請確認人數和 Agent 類別。',
  recipient_missing: '此房間找不到該收件人。', invalid_text: '請確認文字內容和長度。',
  key_conflict: '這個送出識別碼已用於其他內容。'
};
const roots = new WeakMap();
const fixture = {
  id: 1, sender: 'operator', recipient: 'agent-1', clientKey: 'fixture-one',
  text: '請檢查手機上的任務卡片。檢查完成後，回覆一則留言。',
  sent: true, pending: false, checked: 'example', read: 'example', handoff: null,
  replies: [{ id: 1, text: '我先檢查主要按鈕的點擊區。' }]
};

async function request(path, token, body) {
  const headers = token ? { Authorization: 'Bearer ' + token } : {};
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetch('/api/chat/' + path, {
    method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(6000), redirect: 'error'
  });
  const result = await response.json();
  if (!response.ok) throw Error(errors[result.error] ?? '操作未完成。請確認房間、權限或本機服務。');
  return result;
}

function selectOptions(values) {
  return Object.entries(values).map(([value, label]) => '<option value="' + esc(value) + '">' + esc(label) + '</option>').join('');
}
function time(value, sample) {
  return sample ? '示範時間' : new Intl.DateTimeFormat('zh-TW', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value));
}

function card(item, memberNames, { sample = false, inbox = false } = {}) {
  const display = id => memberNames.get(id) ?? id;
  const label = (state, text) => '<span class="badge ' + (state ? 'done' : '') + '">' + text + '</span>';
  return '<li class="mail-card"><p class="mail-id">#' + esc(item.id) + ' · ' + esc(display(item.sender)) + ' → ' +
    esc(display(item.recipient)) + '</p><p class="mail-text">' + esc(item.text) + '</p><div class="mail-badges">' +
    label(item.sent, '已送出') + label(item.pending, item.pending ? '待查' : '收件端已查') +
    label(item.read, item.read ? '已讀' : '未回報已讀') +
    label(item.replies.length, item.replies.length ? '已回覆' : '未回覆') +
    label(item.handoff, item.handoff ? '已接班 ACK' : '未接班') + '</div>' +
    (item.read ? '<small>已讀回報 · ' + esc(time(item.read, sample)) + '</small>' : '') +
    (item.handoff ? '<small>接班回報 · ' + esc(time(item.handoff, sample)) + '</small>' : '') +
    (item.replies.length ? '<ul class="mail-replies">' + item.replies.map(reply => '<li>' + esc(reply.text) + '</li>').join('') + '</ul>' : '') +
    (inbox ? '<div class="mail-actions"><button class="mini-button" data-event="check" data-id="' + item.id + '">確認已查</button><button class="mini-button" data-event="read" data-id="' + item.id + '">標為已讀</button>' +
      '<button class="mini-button" data-event="handoff" data-id="' + item.id + '">接班 ACK</button></div>' +
      '<form class="mail-reply" data-reply="' + item.id + '"><label>回覆留言<textarea name="text" rows="2" maxlength="2000" required></textarea></label>' +
      '<button class="mini-button" type="submit">送出回覆</button></form>' : '') + '</li>';
}

function preview(layout) {
  const labels = {
    solo: '本機操作者 ↔ Agent 1', 'dot-dot': 'Dot 1 ↔ Dot 2',
    'dot-muse': 'Dot 1 ↔ Muse 2', 'muse-muse': 'Muse 1 ↔ Muse 2',
    custom: '1–8 位 Agent，每位各自核准、各自授權'
  };
  return esc(labels[layout]) + ' · 未配對／原生喚醒待配置';
}

export function mountMailbox(root, focus) {
  root.innerHTML = '<div class="mail-page"><div class="page-heading"><h1 tabindex="-1">Agent 收件匣</h1>' +
    '<p>指定收件人，用同一訊息 ID 追蹤已讀、留言與接班。</p></div>' +
    '<div class="mail-state"></div><p class="connection-feedback" role="status" aria-live="polite"></p></div>';
  const page = root.querySelector('.mail-page');
  const content = page.querySelector('.mail-state');
  const feedback = page.querySelector('[role=status]');
  const state = { mode: 'loading', token: null, room: '', rooms: [], people: [], items: [], lane: 'inbox', after: 0, next: 0, layout: 'solo' };
  let busy = false;
  const drafts = new Map();

  const call = (action, body) => request('mail/operator/' + encodeURIComponent(state.room) + '/' + action, state.token, body);
  const sync = async () => {
    ({ rooms: state.rooms } = await request('admin', state.token));
    if (!state.rooms.some(item => item.id === state.room)) state.room = state.rooms[0]?.id ?? '';
    if (state.room) {
      const [roster, result] = await Promise.all([call('roster'), call(state.lane + '?after=' + state.after)]);
      state.people = roster.members;
      state.items = result.items;
      state.next = result.nextCursor;
    } else Object.assign(state, { people: [], items: [], next: 0 });
    paint();
  };
  const run = async action => {
    if (busy) return;
    busy = true;
    feedback.textContent = '';
    try { await action(); }
    catch (error) { feedback.textContent = error.message; }
    finally { busy = false; }
  };
  function wizard() {
    return '<section class="panel mail-panel"><h2>快速配置</h2><form class="mail-form" data-form="setup">' +
      '<label>組合<select name="layout">' + selectOptions(layouts) + '</select></label>' +
      '<p class="mail-preview">' + preview(state.layout) + '</p>' + (state.token ?
        '<label>新房間 ID<input name="room" required maxlength="48" placeholder="studio"></label>' +
        '<label>房間名稱<input name="name" required maxlength="60"></label>' +
        '<label data-custom hidden>Agent 依序填入 dot、muse 或 agent<input name="custom" placeholder="dot,muse,agent"></label>' +
        '<button class="primary" type="submit">建立房間與名冊</button><p>每位 Agent 需在本機另行授權。建立名冊後仍待配對。</p>' :
        '<p>先確認組合，取得本人同意後，再啟用本機聊天室與逐位授權。</p>') + '</form></section>';
  }

  function paint() {
    if (state.mode === 'loading') { content.textContent = '正在讀取本機模式…'; return; }
    let panel;
    if (state.mode === 'demo') {
      panel = '<section class="panel mail-panel"><h2>收件匣示範</h2><p>唯讀合成示意</p><ul>' +
        card(fixture, new Map([['operator', '本機操作者'], ['agent-1', 'Agent 1']]), { sample: true }) + '</ul></section>';
    } else if (!state.token) {
      panel = '<section class="panel mail-panel"><h2>本機收件匣已鎖定</h2><form class="mail-form" data-form="unlock">' +
        '<label>本機管理金鑰<input name="token" type="password" autocomplete="off" required></label><button class="primary" type="submit">開啟收件匣</button></form></section>';
    } else if (!state.room) {
      panel = '<section class="panel mail-panel"><h2>本機收件匣</h2><p>先用快速配置建立房間。</p><button class="mini-button" data-lock>鎖定</button></section>';
    } else {
      const names = new Map(state.people.map(person => [person.id, person.name]));
      const rooms = Object.fromEntries(state.rooms.map(room => [room.id, room.name]));
      const recipients = Object.fromEntries(state.people.filter(person => person.id !== 'operator').map(person => [person.id, person.name + ' · ' + person.id]));
      panel = '<section class="panel mail-panel"><div class="mail-title"><h2>本機收件匣</h2><button class="mini-button" data-lock>鎖定</button></div>' +
        '<label class="mail-room">房間<select name="room">' + selectOptions(rooms) + '</select></label><ul class="mail-roster">' +
        state.people.filter(person => person.kind === 'bot').map(person => '<li>' + esc(person.name + ' · ' + person.id + ' · ' +
          (person.pairing === 'grant_present' ? '有本機授權' : '待配對') + ' · 原生喚醒待配置') + '</li>').join('') + '</ul>' +
        '<div class="mail-actions"><button class="mini-button" data-lane="inbox" aria-pressed="' + (state.lane === 'inbox') + '">收到</button>' +
        '<button class="mini-button" data-lane="outbox" aria-pressed="' + (state.lane === 'outbox') + '">寄出</button>' +
        '<button class="mini-button" data-sync>重新查詢</button></div>' +
        (state.items.length ? '<ul class="mail-items">' + state.items.map(item => card(item, names, { inbox: state.lane === 'inbox' })).join('') +
          '</ul><button class="mini-button" data-next>下一頁</button>' : '<p>這一頁尚無訊息。</p>') +
        (state.after ? '<button class="mini-button" data-first>回到第一頁</button>' : '') +
        (Object.keys(recipients).length ? '<form class="mail-form mail-compose" data-form="send"><h3>傳送本機訊息</h3>' +
          '<label>指定收件人<select name="recipient" required><option value="">選擇成員</option>' + selectOptions(recipients) + '</select></label>' +
          '<label>內容<textarea name="text" rows="2" maxlength="2000" required></textarea></label><button class="primary" type="submit">送出</button></form>' : '') + '</section>';
    }
    content.innerHTML = '<div class="mail-grid">' + wizard() + panel + '</div>';
    const layout = content.querySelector('[name=layout]');
    layout.value = state.layout;
    const custom = content.querySelector('[data-custom]');
    if (custom) custom.hidden = state.layout !== 'custom';
    const room = content.querySelector('.mail-room select');
    if (room) room.value = state.room;
  }

  content.addEventListener('change', event => {
    if (event.target.name === 'layout') {
      state.layout = event.target.value;
      content.querySelector('.mail-preview').textContent = preview(state.layout);
      const custom = content.querySelector('[data-custom]');
      if (custom) custom.hidden = state.layout !== 'custom';
    } else if (event.target.matches('.mail-room select')) {
      const room = event.target.value;
      run(async () => { state.room = room; state.after = 0; await sync(); });
    }
  });
  content.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    const { lane, id } = button.dataset;
    if (button.hasAttribute('data-lock') && !busy) {
      Object.assign(state, { token: null, room: '', rooms: [], people: [], items: [], after: 0 });
      drafts.clear();
      paint();
    } else if (button.hasAttribute('data-sync')) run(sync);
    else if (lane || button.hasAttribute('data-next') || button.hasAttribute('data-first')) {
      run(async () => {
        if (lane) state.lane = lane;
        state.after = button.hasAttribute('data-next') ? state.next : 0;
        await sync();
      });
    } else if (id && button.dataset.event) {
      run(async () => { await call('event/' + id, { kind: button.dataset.event }); await sync(); });
    }
  });
  content.addEventListener('submit', event => {
    event.preventDefault();
    const form = event.target;
    if (!state.token && form.dataset.form !== 'unlock') return;
    const data = Object.fromEntries(new FormData(form));
    run(async () => {
      if (form.dataset.form === 'unlock') {
        form.reset();
        await request('admin', data.token.trim());
        state.token = data.token.trim();
      } else if (form.dataset.form === 'setup') {
        await request('mail/operator/' + encodeURIComponent(data.room) + '/setup', state.token, {
          layout: data.layout, name: data.name, agents: data.custom?.split(',').map(value => value.trim())
        });
        state.room = data.room;
        state.after = 0;
        feedback.textContent = '本機名冊已建立。請由擁有者逐一授權 Agent。';
      } else {
        const draftId = form.dataset.reply ? 'reply:' + form.dataset.reply : 'send:' + state.room;
        const identity = JSON.stringify(data);
        if (drafts.get(draftId)?.identity !== identity) drafts.set(draftId, { identity, key: crypto.randomUUID() });
        const clientKey = drafts.get(draftId).key;
        if (form.dataset.reply) await call('event/' + form.dataset.reply, { kind: 'reply', text: data.text, clientKey });
        else {
          await call('send', { ...data, clientKey });
          state.lane = 'outbox';
          state.after = 0;
        }
        drafts.delete(draftId);
        form.reset();
        feedback.textContent = '已寫入本機收件匣。';
      }
      await sync();
    });
  });
  const load = async () => {
    ({ mode: state.mode } = await request('status'));
    if (state.mode === 'local' && state.token) await sync();
    else paint();
  };
  roots.set(root, { refresh: () => run(load), forget: () => { state.token = null; drafts.clear(); } });
  if (focus) page.querySelector('h1').focus({ preventScroll: true });
  run(load);
}
export function refreshMailbox(root) { return roots.get(root)?.refresh(); }
export function unmountMailbox(root) { roots.get(root)?.forget(); roots.delete(root); }
