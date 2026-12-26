const safe = value => String(value ?? '').replace(/[&<>"']/g, key => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[key]);
const icon = name => '<svg class="icon" aria-hidden="true"><use href="/icons.svg#' + name + '"></use></svg>';
const messages = {
  authorization_required: '請先輸入本機管理金鑰。', invalid_authorization: '本機管理金鑰無效。',
  local_chat_disabled: '請用本機模式啟動聊天室。', invalid_text: '請確認名稱、角色或訊息的長度。',
  invalid_id: '識別碼須用小寫英數、底線或連字號，並以英數字開頭。',
  already_exists: '這個識別碼已使用，請選擇其他識別碼。',
  immutable_member_kind: '既有成員的類型無法更改。', key_conflict: '重送的內容和先前的訊息不同。',
  chat_unavailable: '聊天室暫時無法讀取。', room_missing: '這個房間已找不到。'
};
const roots = new WeakMap();

async function api(path, token, method = 'GET', body) {
  const headers = token ? { Authorization: 'Bearer ' + token } : {};
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetch('/api/chat/' + path, {
    method, headers, body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(6000), redirect: 'error'
  });
  const data = await response.json();
  if (!response.ok) throw Error(messages[data.error] ?? '操作未完成，請重新整理後再試。');
  return data;
}

const mark = (label, kind = '') => '<span class="badge ' + kind + '"><span class="dot"></span>' + safe(label) + '</span>';

function heading(mode) {
  return '<div class="chat-heading"><div><h1 tabindex="-1">雲端 AI 協作</h1><p>群組會話、具名成員與 Bot 回執</p></div>' +
    mark(mode === 'local' ? '本機模式' : '示範 · 唯讀', mode === 'local' ? '' : 'demo') + '</div>';
}

function participants(data, editable) {
  if (!data.members.length) return '<p class="chat-empty">尚未加入成員。</p>';
  return '<ul class="chat-members">' + data.members.map(member =>
    '<li><span class="avatar ' + (member.kind === 'bot' ? 'bot' : '') + '">' + icon(member.kind === 'bot' ? 'bot' : 'person') + '</span>' +
    '<div><strong>' + safe(member.name) + '</strong><small>' + safe(member.role) + ' · ' +
    (member.kind === 'bot' ? member.authorized ? '有授權 · 未驗證在線' : '未授權 · 未驗證' : '成員') + '</small></div>' +
    (editable ? '<button class="mini-button" data-edit-member="' + safe(member.id) + '" aria-label="編輯 ' + safe(member.name) + '">編輯</button>' : '') + '</li>'
  ).join('') + '</ul>';
}

function timeLabel(stamp, demo) {
  if (demo) return stamp.slice(11, 16);
  return new Intl.DateTimeFormat('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(stamp));
}

function thread(data, demo) {
  if (!data.messages.length) return '<p class="chat-empty">還沒有訊息。</p>';
  const members = new Map(data.members.map(member => [member.id, member]));
  return '<ol class="thread-list">' + data.messages.map(message => {
    const member = members.get(message.member);
    const operator = message.member === 'operator' || (demo && message.member === 'editor');
    const receipts = data.receipts.filter(receipt => receipt.message === message.id);
    const receiptNames = receipts.map(receipt => members.get(receipt.member)?.name ?? '成員').join('、');
    return '<li class="thread-message ' + (operator ? 'outgoing' : '') + '"><span class="avatar ' +
      (member?.kind === 'bot' ? 'bot' : '') + '">' + icon(member?.kind === 'bot' ? 'bot' : 'person') + '</span>' +
      '<div class="message-body"><div class="message-meta"><strong>' + safe(member?.name ?? '成員') + '</strong>' +
      '<span>' + safe(member?.role ?? '') + '</span><time datetime="' + safe(message.created) + '">' +
      safe(timeLabel(message.created, demo)) + '</time></div><p>' + safe(message.text) + '</p>' +
      '<small class="delivery">' + (demo ? '示範 · 送達未驗證' : receipts.length
        ? 'Bot 回報收到 · ' + safe(receiptNames) : '已存入本機 · 送達未驗證') + '</small></div></li>';
  }).join('') + '</ol>';
}

function panel(state, data) {
  const demo = state.mode === 'demo';
  const selected = data?.room;
  return '<div class="chat-workspace panel"><aside class="chat-sidebar" aria-label="群組"><div class="chat-pane-title"><h2>' +
    icon('group') + '群組</h2>' + (!demo ? '<button class="mini-button" data-form="room">新增</button>' : '') + '</div>' +
    '<ul class="room-list">' + state.rooms.map(room => '<li><button class="room-button" data-room="' + safe(room.id) +
    '" aria-pressed="' + String(room.id === state.room) + '"><span class="room-symbol">#</span><span><strong>' + safe(room.name) +
    '</strong><small>' + safe(room.description || '群組會話') + '</small></span></button></li>').join('') + '</ul>' +
    (state.rooms.length ? '' : '<p class="chat-empty">新增你的第一個群組。</p>') + '</aside>' +
    '<section class="chat-thread" aria-label="會話">' + (selected ? '<header class="chat-thread-head"><div><h2>' + safe(selected.name) +
    '</h2><p>' + safe(selected.description || '群組會話') + '</p></div>' +
    (!demo ? '<div class="chat-controls"><button class="mini-button" data-form="edit-room">設定</button><button class="mini-button" data-sync>同步</button></div>' : '') +
    '</header><div class="chat-thread-body">' + thread(data, demo) + '</div>' +
    (demo ? '<p class="composer-locked">' + icon('lock') + '示範會話僅供瀏覽。</p>' :
      '<form class="chat-composer"><label class="sr-only" for="chat-message">訊息</label><textarea id="chat-message" rows="2" maxlength="2000" required placeholder="輸入訊息"></textarea>' +
      '<button class="primary" type="submit">送出 ' + icon('arrow') + '</button></form>') :
    '<p class="chat-empty">請選擇或新增一個群組。</p>') + '</section>' +
    (selected ? '<aside class="chat-roster" aria-label="群組成員"><div class="chat-pane-title"><h2>' + icon('person') +
      '成員 <span class="count">' + data.members.length + '</span></h2>' +
      (!demo ? '<button class="mini-button" data-form="member">新增</button>' : '') +
      '</div>' + participants(data, !demo) + '</aside>' : '') + '</div>';
}

function roomForm(room) {
  return '<h2>' + (room ? '編輯群組' : '新增群組') + '</h2>' +
    '<label>群組 ID<input name="id" required pattern="[a-z0-9][a-z0-9_\\-]{0,47}" value="' + safe(room?.id) + '"' + (room ? ' readonly' : '') + '></label>' +
    '<label>名稱<input name="name" required maxlength="60" value="' + safe(room?.name) + '"></label>' +
    '<label>簡介<input name="description" maxlength="220" value="' + safe(room?.description) + '"></label>';
}

function memberForm(member) {
  return '<h2>' + (member ? '編輯成員' : '新增成員') + '</h2>' +
    '<label>成員 ID<input name="id" required pattern="[a-z0-9][a-z0-9_\\-]{0,47}" value="' + safe(member?.id) + '"' + (member ? ' readonly' : '') + '></label>' +
    '<label>姓名<input name="name" required maxlength="60" value="' + safe(member?.name) + '"></label>' +
    '<label>角色<input name="role" required maxlength="60" value="' + safe(member?.role) + '"></label>' +
    (member ? '<input name="kind" type="hidden" value="' + member.kind + '">' :
      '<label>類型<select name="kind"><option value="bot">Bot</option><option value="human">成員</option></select></label>');
}

export function mountChat(root) {
  const state = { mode: null, room: null, rooms: [], token: null, data: null, draft: null };
  root.innerHTML = '<div class="chat-page"><div class="chat-content"><p class="loading">正在讀取會話…</p></div>' +
    '<p class="chat-feedback" role="status" aria-live="polite"></p><dialog class="chat-dialog"><form></form></dialog></div>';
  const content = root.querySelector('.chat-content');
  const feedback = root.querySelector('.chat-feedback');
  const dialog = root.querySelector('dialog');
  const form = dialog.querySelector('form');

  function paint() {
    if (state.mode === 'local' && !state.token) {
      content.innerHTML = heading(state.mode) + '<section class="panel chat-access"><h2>' + icon('lock') + '本機群組已鎖定</h2>' +
        '<p>先用本機管理金鑰開啟會話。金鑰只留在本頁記憶體。</p><form class="access-form">' +
        '<label>本機管理金鑰<input type="password" name="token" autocomplete="off" required></label>' +
        '<button type="submit" class="primary">開啟會話</button></form>' +
        '<a class="text-link" href="/design">瀏覽示範介面</a></section>';
      return;
    }
    content.innerHTML = heading(state.mode) + (state.token ? '<button class="mini-button chat-lock" data-lock>鎖定會話</button>' : '') +
      panel(state, state.data);
  }

  async function select(room) {
    state.room = room;
    if (state.mode === 'demo') {
      const spec = state.rooms.find(row => row.id === room);
      state.data = { room: spec, members: state.demo.members, messages: room === 'studio' ? state.demo.messages : [], receipts: [] };
    } else {
      state.data = room ? await api('admin/' + encodeURIComponent(room), state.token) : null;
    }
    paint();
  }

  let busy = false;
  async function run(action) {
    if (busy) return;
    busy = true;
    feedback.textContent = '';
    try { await action(); }
    catch (error) { feedback.textContent = error.message; }
    finally { busy = false; }
  }

  async function reload() {
    const { mode } = await api('status');
    state.mode = mode;
    if (mode === 'demo') {
      state.token = null;
      state.demo = await api('demo');
      state.rooms = state.demo.rooms;
    } else if (state.token) {
      ({ rooms: state.rooms } = await api('admin', state.token));
    } else {
      paint();
      return;
    }
    const room = state.rooms.some(row => row.id === state.room) ? state.room : state.rooms[0]?.id;
    await select(room);
  }

  function edit(kind, member) {
    const room = state.data?.room;
    form.dataset.kind = kind === 'member' ? 'member' : 'room';
    form.dataset.create = String(kind === 'room' || (kind === 'member' && !member));
    form.innerHTML = (kind === 'member' ? memberForm(member) : roomForm(kind === 'edit-room' ? room : null)) +
      '<p class="form-feedback" role="status"></p><div class="chat-controls"><button class="mini-button" type="button" data-cancel>取消</button>' +
      '<button class="primary" type="submit">儲存</button></div>';
    dialog.showModal();
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    run(async () => {
      const { id, ...body } = Object.fromEntries(new FormData(form));
      const member = form.dataset.kind === 'member';
      const prefix = member ? 'admin/' + state.room + '/members/' : 'admin/';
      try {
        await api(prefix + encodeURIComponent(id), state.token, 'PUT', { ...body, createOnly: form.dataset.create === 'true' });
        if (!member) state.room = id;
        dialog.close();
        await reload();
        feedback.textContent = member ? '已儲存成員。' : '已儲存群組。';
      } catch (error) {
        form.querySelector('.form-feedback').textContent = error.message;
      }
    });
  });
  dialog.addEventListener('click', event => {
    if (event.target.closest('[data-cancel]')) dialog.close();
  });
  content.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.room) run(() => select(button.dataset.room));
    if (button.hasAttribute('data-sync')) run(async () => { await reload(); feedback.textContent = '已同步本機會話。'; });
    if (button.hasAttribute('data-lock')) {
      Object.assign(state, { token: null, rooms: [], room: null, data: null, draft: null });
      paint();
    }
    if (button.dataset.form) edit(button.dataset.form);
    if (button.dataset.editMember) edit('member', state.data.members.find(member => member.id === button.dataset.editMember));
  });
  content.addEventListener('submit', event => {
    event.preventDefault();
    const submitted = event.target;
    if (submitted.matches('.access-form')) {
      const token = new FormData(submitted).get('token').trim();
      submitted.reset();
      run(async () => { await api('admin', token); state.token = token; await reload(); });
    }
    if (submitted.matches('.chat-composer')) {
      const text = submitted.querySelector('textarea').value.trim();
      if (!text) return;
      if (state.draft?.text !== text || state.draft.room !== state.room) {
        state.draft = { room: state.room, text, clientKey: crypto.randomUUID() };
      }
      run(async () => {
        await api('admin/' + state.room + '/messages', state.token, 'POST', state.draft);
        state.draft = null;
        await reload();
        feedback.textContent = '已存入本機。Bot 回執會另行顯示。';
      });
    }
  });
  roots.set(root, { sync: () => run(reload), forget: () => { state.token = null; state.draft = null; } });
  run(reload);
}

export function syncChat(root) { return roots.get(root)?.sync(); }
export function unmountChat(root) {
  roots.get(root)?.forget();
  roots.delete(root);
}
