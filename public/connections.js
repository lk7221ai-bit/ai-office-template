import { officialUrl, reviewedOn, serviceById, services } from './connection-catalog.js';
import { maxProfiles, normalizeProfile, profileStates, readProfiles, storageKey } from './connection-profiles.js';

const demo = [
  { id: 'fixture-muse-one', service: 'muse', name: 'Muse1', role: '規劃', rank: 'main' },
  { id: 'fixture-muse-two', service: 'muse', name: 'Muse2', role: '校對', rank: 'backup' },
  { id: 'fixture-dot', service: 'dot', name: 'Dot 示範', role: '協作', rank: 'main' }
];
const roots = new WeakMap();
const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[character]);
const icon = name => '<svg class="icon" aria-hidden="true"><use href="/icons.svg#' + name + '"></use></svg>';
const priority = rank => rank === 'main' ? '主要' : '備援';

function fmtTime(value) {
  if (!value || !Number.isFinite(Date.parse(value))) return '未記錄';
  return new Intl.DateTimeFormat('zh-TW', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

function officialLink(value, label, className = 'text-link') {
  const url = officialUrl(value);
  return url ? '<a class="' + className + '" href="' + escape(url) + '" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">' +
    escape(label) + icon('arrow') + '</a>' : '';
}

function systemCard(state) {
  const node = state.node;
  const runtime = node ? 'v' + node.version + ' · ' + (node.sqlite ? 'SQLite 可用' : 'SQLite 未確認') : '未知 · 等待本機檢查';
  return '<details class="panel connection-plan"' + (state.planOpen ? ' open' : '') + '>' +
    '<summary class="connection-plan-summary"><strong>最小安裝計畫</strong><span class="connection-meta">Node.js ' +
    escape(node ? 'v' + node.version : '待檢查') + ' · Git 待確認</span></summary>' +
    '<div class="connection-plan-head"><button type="button" class="mini-button" data-system-check>重新檢查本機</button></div>' +
    '<dl class="connection-plan-items"><div><dt>Node.js 22.13+</dt><dd>' + escape(runtime) +
    '</dd><dd class="connection-meta">本機程序 · ' + escape(fmtTime(node?.checkedAt)) +
    '</dd></div><div><dt>Git</dt><dd>未知 · 由持有人執行 <code>git --version</code></dd>' +
    '<dd class="connection-meta">由公開 URL 取用 repo 時必需</dd></div></dl>' +
    '<p class="connection-meta" data-local-bot>' + escape(state.botMode === 'local'
      ? '通用 Bot adapter · 本機聊天室已啟用；個別回執見協作頁。'
      : state.botMode === 'demo' ? '通用 Bot adapter · 示範模式，個別接線待手動設定。'
      : '通用 Bot adapter · 本機模式未知。') + '</p></details>';
}

function serviceList(selected) {
  return '<aside class="panel connection-services" aria-label="服務"><h2>服務</h2>' +
    '<label class="connection-picker">選擇服務<select data-service-select>' +
    services.map(service => '<option value="' + service.id + '"' + (service.id === selected ? ' selected' : '') + '>' +
      escape(service.name + ' · ' + (service.required ? '必需' : '選用')) + '</option>').join('') +
    '</select></label><ul class="connection-service-list">' +
    services.map(service => '<li><button class="connection-service-button" type="button" data-service="' + service.id +
      '" aria-pressed="' + String(service.id === selected) + '"><span><strong>' + escape(service.name) +
      '</strong><small>' + escape(service.short) + '</small></span><span class="connection-meta">' +
      (service.required ? '必需' : '選用') + '</span></button></li>').join('') + '</ul></aside>';
}

function memberCard(member, service, sample) {
  const figures = profileStates(service, member, sample);
  const loginMeta = figures.reportTime ? '本機表單 · ' + fmtTime(figures.reportTime) :
    service.signIn ? '來源未取得' : '無帳號登入資料';
  const head = '<div class="connection-member-head"><span class="avatar bot">' + icon('person') + '</span><div><h3>' +
    escape(member.name) + '</h3><p>' + escape(member.role + ' · ' + priority(member.rank)) + '</p></div>' +
    (sample ? '<span class="badge demo">示範</span>' : '<button class="mini-button" data-edit-member="' + member.id + '">編輯</button>') + '</div>';
  return '<article class="connection-member">' + head +
    '<dl class="connection-statuses"><div><dt>接線</dt><dd>' + escape(figures.connection) +
    '</dd><dd class="connection-meta">中控接線目錄</dd></div><div><dt>登入</dt><dd>' + escape(figures.login) +
    '</dd><dd class="connection-meta">' + escape(loginMeta) +
    '</dd></div><div><dt>測試</dt><dd>' + escape(figures.test) +
    '</dd><dd class="connection-meta">來源與時間未記錄</dd></div></dl>' +
    (service.url ? '<button class="mini-button connection-open" data-member-entry="' + escape(member.id) + '">' +
      icon('lock') + escape(service.button) + '</button>' : '<p class="connection-meta">官方入口尚未核對。</p>') + '</article>';
}

function rosterMode(mode) {
  return '<div class="connection-mode" role="group" aria-label="名冊">' +
    [['demo', '示範名冊'], ['local', '本機名冊']].map(([key, label]) =>
      '<button class="mini-button" data-roster-mode="' + key + '" aria-pressed="' + String(mode === key) + '">' + label + '</button>'
    ).join('') + '</div>';
}

function servicePanel(state, service) {
  const sample = state.mode === 'demo';
  const members = (sample ? demo : state.members).filter(member => member.service === service.id);
  const add = !sample ? '<button type="button" class="primary" data-add-member>新增成員</button>' : '';
  return '<section class="panel connection-detail" aria-labelledby="selected-service-title"><div class="connection-detail-head">' +
    '<div><h2 id="selected-service-title">' + escape(service.name) + '</h2><p>' + escape(service.short) + ' · ' +
    (service.required ? '必需' : '選用') + '</p></div>' + add + '</div>' +
    '<div class="connection-entry-info"><div><strong>' + escape(service.setup) + '</strong><p>' +
    (service.url ? '官方文件核對 · ' + reviewedOn : '來源未知 · 尚未新增官方入口') + '</p></div>' +
    (service.url ? '<button class="mini-button" data-service-entry>查看服務指引</button>' : '') + '</div>' +
    (members.length ? '<div class="connection-member-list">' + members.map(member => memberCard(member, service, sample)).join('') :
    '<p class="connection-empty">' + (sample ? '此服務沒有示範成員。' : '這個服務還沒有成員。可先新增代稱與角色。') + '</p>') + '</section>';
}

function openEntry(dialog, service, member) {
  if (!officialUrl(service.url)) return;
  dialog.innerHTML = '<h2>' + escape(member ? member.name + ' · ' + service.name : service.name + ' 官方指引') + '</h2>' +
    '<p class="connection-meta">官方入口 · ' + escape(new URL(service.url).hostname) + '</p>' +
    '<ol class="connection-steps">' + service.notes.map(note => '<li>' + escape(note) + '</li>').join('') + '</ol>' +
    (service.signIn ? '<p>若要登入，先核對帳號和工作區。切換不同成員時，請用平台的帳號選擇器或由本人分開使用瀏覽器設定檔。登入由本人完成，面板只開啟入口。</p>' : '') +
    '<div class="connection-source-links">' +
    service.sources.map((url, index) => officialLink(url, '官方參考 ' + (index + 1))).join('') + '</div>' +
    '<div class="chat-controls"><button class="mini-button" type="button" data-close>取消</button>' +
    officialLink(service.url, service.button, 'primary') + '</div>';
  dialog.showModal();
}

function editMember(dialog, service, member) {
  dialog.innerHTML = '<form class="connection-form"><h2>' + (member ? '編輯成員' : '新增成員') + ' · ' +
    escape(service.name) + '</h2><p class="connection-meta">僅保存代稱和角色。請勿輸入帳號、電子郵件或憑證。</p>' +
    '<label>成員代稱<input name="name" maxlength="32" required value="' + escape(member?.name) + '"></label>' +
    '<label>角色<input name="role" maxlength="32" required value="' + escape(member?.role) + '"></label>' +
    '<label>分類<select name="rank"><option value="main">主要</option><option value="backup"' +
    (member?.rank === 'backup' ? ' selected' : '') + '>備援</option></select></label>' +
    (service.signIn ? '<label>本人登入回報<select name="report"><option value="unknown">未知或清除回報</option>' +
      '<option value="reported"' + (member?.reportedAt ? ' selected' : '') + '>本人回報已登入（未驗證）</option></select></label>' : '') +
    '<p class="connection-meta" data-form-result role="status"></p><div class="chat-controls">' +
    (member ? '<button class="mini-button" type="button" data-remove-member="' + member.id + '">移除</button>' : '') +
    '<button class="mini-button" type="button" data-close>取消</button><button class="primary" type="submit">儲存</button></div></form>';
  dialog.querySelector('form').dataset.member = member?.id ?? '';
  dialog.showModal();
}

function selectedIn(state, id) {
  return (state.mode === 'demo' ? demo : state.members).find(entry => entry.id === id && entry.service === state.service);
}

export function mountConnections(root, focusHeading = false) {
  let members = [];
  let storageUnavailable = false;
  try { members = readProfiles(localStorage.getItem(storageKey)); }
  catch { storageUnavailable = true; }
  const state = { mode: members.length ? 'local' : 'demo', service: 'muse', members, node: null, botMode: null, planOpen: false };
  root.innerHTML = '<div class="connections-page"><div class="connection-heading"><div>' +
    '<h1 tabindex="-1">接線中心</h1><p>按成員選擇官方入口，分開核對接線、登入與測試。</p></div></div>' +
    '<div class="connection-system"></div><div class="connection-content"></div>' +
    '<p class="connection-feedback" role="status" aria-live="polite"></p>' +
    '<dialog class="chat-dialog connection-dialog" aria-label="接線設定"></dialog></div>';
  const page = root.querySelector('.connections-page');
  const system = page.querySelector('.connection-system');
  const content = page.querySelector('.connection-content');
  const feedback = page.querySelector('.connection-feedback');
  const dialog = page.querySelector('dialog');

  function paint() {
    content.innerHTML = '<div class="connection-roster-head"><h2>服務與成員</h2>' + rosterMode(state.mode) + '</div>' +
      '<div class="connection-grid">' + serviceList(state.service) + servicePanel(state, serviceById(state.service)) + '</div>';
  }

  function persist(profiles) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(profiles));
      state.members = profiles;
      return true;
    } catch {
      return false;
    }
  }

  let checking = false;
  async function check(announce = false) {
    if (checking) return;
    checking = true;
    try {
      const load = async path => {
        const response = await fetch(path, { signal: AbortSignal.timeout(4000), redirect: 'error' });
        if (!response.ok) throw Error();
        return response.json();
      };
      const [local, chat] = await Promise.allSettled([load('/api/connections'), load('/api/chat/status')]);
      state.node = local.status === 'fulfilled' ? local.value.node : null;
      state.botMode = chat.status === 'fulfilled' ? chat.value.mode : null;
      state.planOpen = system.querySelector('details')?.open ?? false;
      system.innerHTML = systemCard(state);
      if (announce) feedback.textContent = state.node ? '已讀回本機 Node.js。此檢查不會登入外部平台。' : '本機檢查失敗，請確認服務仍在執行。';
    } finally { checking = false; }
  }

  page.addEventListener('change', event => {
    if (!event.target.hasAttribute('data-service-select') || !serviceById(event.target.value)) return;
    state.service = event.target.value;
    paint();
    content.querySelector('[data-service-select]')?.focus();
  });
  page.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    const data = button.dataset;
    const service = serviceById(state.service);
    if (data.service && serviceById(data.service)) {
      state.service = data.service;
      paint();
      content.querySelector('[data-service="' + state.service + '"]')?.focus();
    } else if (['local', 'demo'].includes(data.rosterMode)) {
      state.mode = data.rosterMode;
      paint();
      content.querySelector('[data-roster-mode="' + state.mode + '"]')?.focus();
    } else if (button.hasAttribute('data-system-check')) {
      void check(true);
    } else if (button.hasAttribute('data-service-entry')) {
      openEntry(dialog, service);
    } else if (data.memberEntry) {
      const member = selectedIn(state, data.memberEntry);
      if (member) openEntry(dialog, service, member);
    } else if (button.hasAttribute('data-add-member') && state.mode === 'local') {
      editMember(dialog, service);
    } else if (data.editMember && state.mode === 'local') {
      const member = selectedIn(state, data.editMember);
      if (member) editMember(dialog, service, member);
    } else if (data.removeMember && state.mode === 'local') {
      const member = selectedIn(state, data.removeMember);
      if (!member) return;
      dialog.innerHTML = '<h2>移除本機代稱</h2><p>移除「' + escape(member.name) +
        '」只會刪除這個瀏覽器的名冊資料。官方帳號、登入與授權由持有人在正式工具管理。</p>' +
        '<div class="chat-controls"><button class="mini-button" data-close>取消</button>' +
        '<button class="primary" data-confirm-remove="' + member.id + '">移除代稱</button></div>';
    } else if (data.confirmRemove && state.mode === 'local') {
      if (persist(state.members.filter(member => member.id !== data.confirmRemove))) {
        dialog.close();
        paint();
        feedback.textContent = '已移除本機代稱。';
      } else {
        feedback.textContent = '瀏覽器無法儲存名冊。';
        dialog.close();
      }
    } else if (button.hasAttribute('data-close')) {
      dialog.close();
    }
  });
  dialog.addEventListener('close', () => {
    if (!dialog.open) dialog.replaceChildren();
  });
  dialog.addEventListener('submit', event => {
    event.preventDefault();
    if (state.mode !== 'local') return;
    const form = event.target;
    const result = form.querySelector('[data-form-result]');
    const { name, role, rank, report } = Object.fromEntries(new FormData(form));
    const before = selectedIn(state, form.dataset.member);
    const now = new Date().toISOString();
    const profile = normalizeProfile({
      id: before?.id ?? crypto.randomUUID(), name, role, rank, service: state.service,
      updatedAt: now, reportedAt: report === 'reported' && (!before || before.name === name.trim()) ? before?.reportedAt ?? now : null
    });
    if (!profile) {
      result.textContent = '代稱與角色使用 1–32 字的文字、數字、空格、底線或連字號，不含帳號或網址。';
      return;
    }
    if (!before && state.members.length >= maxProfiles) {
      result.textContent = '名冊已達 100 位。請先移除一個本機代稱。';
      return;
    }
    const profiles = before ? state.members.map(member => member.id === profile.id ? profile : member) : [...state.members, profile];
    if (!persist(profiles)) {
      result.textContent = '瀏覽器無法儲存名冊。';
      return;
    }
    dialog.close();
    paint();
    feedback.textContent = '已儲存本機代稱與角色。';
  });
  roots.set(root, check);
  system.innerHTML = systemCard(state);
  paint();
  if (storageUnavailable) feedback.textContent = '目前瀏覽器不允許儲存本機名冊。仍可查看示範與官方指引。';
  if (focusHeading) page.querySelector('h1')?.focus({ preventScroll: true });
  void check();
}

export function refreshConnections(root) { return roots.get(root)?.(true); }
