import { mountMailbox, refreshMailbox, unmountMailbox } from './mailbox-ui.js';
import { mountChat, syncChat, unmountChat } from './chat-ui.js';
import { mountDesign } from './design.js';

import { mountConnections, refreshConnections } from './connections.js';

const view = document.querySelector('#view');
const statusLine = document.querySelector('#status');
const modeBadge = document.querySelector('#mode');
const refresh = document.querySelector('#refresh');

const taskLabels = { todo: '待處理', doing: '進行中', done: '已完成' };
const deviceLabels = {
  demo: '示範', unconfigured: '未設定', unverified: '未驗證', mismatch: '鏈路不符',
  error: '讀取失敗', stale: '回報過期', reporting: '最近回報', offline: '回報離線'
};
const notices = {
  'config-error': '設定檔無法讀取。請檢查 office.local.json 的 JSON 格式和 schemaVersion。',
  'adapter-error': '狀態來源無法讀取。請檢查 observations.local.json 或已設定的 adapter。',
  'adapter-unknown': '找不到設定的 adapter。請檢查 office.local.json 的 adapter 欄位。'
};
const offices = [
  { id: 'cloud', name: '雲端辦公室', subtitle: '雲端工具與協作成員', icon: 'cloud' },
  { id: 'local', name: '地端辦公室', subtitle: '本機設備與執行成員', icon: 'local' }
];
const pages = ['home', 'offices', 'tasks', 'devices', 'chat', 'design', 'connections', 'mailbox'];

let office = null;
let failed = false;
let taskFilter = 'all';

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
}

const icon = name => '<svg aria-hidden="true" class="icon"><use href="/icons.svg#' + name + '"></use></svg>';
const badge = (label, cls = '') => '<span class="badge ' + cls + '"><span class="dot"></span>' + esc(label) + '</span>';
const arrowLink = (label, href) => '<a class="text-link" href="' + href + '">' + esc(label) + icon('arrow') + '</a>';
const taskHref = id => '#tasks/' + encodeURIComponent(id);
const empty = message => '<p class="empty">' + esc(message) + '</p>';

function pageTitle(title, description) {
  return '<div class="page-heading"><h1 tabindex="-1">' + esc(title) + '</h1><p>' + esc(description) + '</p></div>';
}

function panelTitle(title, symbol, action = '') {
  return '<div class="panel-head"><h2>' + icon(symbol) + esc(title) + '</h2>' + action + '</div>';
}

function hero() {
  const focus = office.tasks.find(task => task.id === office.focus);
  const title = focus?.title ?? '還沒有設定首頁焦點';
  const summary = focus?.description || (focus ? '' : '可在本機設定檔選一件任務，顯示在首頁。');
  return '<section class="hero" aria-labelledby="focus-title">' +
    '<img class="hero-art" src="/office.svg" alt="" width="620" height="360">' +
    '<div class="hero-copy"><p class="eyebrow">' + icon('target') + '首頁焦點</p>' +
    '<h1 id="focus-title" tabindex="-1">' + esc(title) + '</h1>' +
    (summary ? '<p class="hero-summary">' + esc(summary) + '</p>' : '') +
    '<div class="hero-actions"><a class="primary" href="' + (focus ? taskHref(focus.id) : '#tasks') + '">' +
    (focus ? '查看這件事' : '瀏覽任務') + icon('arrow') + '</a>' +
    (focus ? badge(taskLabels[focus.status], focus.status) : '') + '</div></div></section>';
}

function officePreview(entry) {
  const members = office.members.filter(row => row.group === entry.id);
  const plural = members.length ? members.map(member => member.name).slice(0, 3).join('、') : '尚未配置成員';
  return '<a class="office-preview panel" href="#offices/' + entry.id + '"><span class="tile-icon ' + entry.id + '">' +
    icon(entry.icon) + '</span><div class="office-preview-copy"><h3>' + entry.name + '</h3><p>' + esc(plural) +
    '</p></div><span class="office-count">' + members.length + ' 位</span>' + icon('arrow') + '</a>';
}

function taskRows(rows, compact = false) {
  if (!rows.length) return empty(compact ? '目前沒有任務。' : '這個篩選條件下沒有任務。');
  return '<ul class="row-list">' + rows.map(task => (
    '<li><a class="task-row" href="' + taskHref(task.id) + '"><span class="row-symbol ' + task.status + '">' +
    icon('tasks') + '</span><div class="row-copy"><strong>' + esc(task.title) + '</strong><small>' +
    esc(task.memberName ?? '未指定成員') + '</small></div>' + badge(taskLabels[task.status], task.status) + '</a></li>'
  )).join('') + '</ul>';
}

function deviceRows(rows) {
  if (!rows.length) return empty('目前沒有裝置。');
  return '<ul class="row-list">' + rows.map(device => {
    const location = offices.find(entry => entry.id === device.group)?.name ?? '未分組';
    const symbol = device.group === 'local' ? 'local' : 'server';
    return '<li class="task-row"><span class="row-symbol node">' + icon(symbol) + '</span><div class="row-copy"><strong>' +
      esc(device.name) + '</strong><small>' + esc(location + (device.memberName ? ' · ' + device.memberName : '')) +
      '</small></div>' + badge(deviceLabels[device.status], device.status) + '</li>';
  }).join('') + '</ul>';
}

function homePage() {
  return hero() +
    '<section class="section"><div class="section-heading"><h2>辦公室</h2>' + arrowLink('檢視成員', '#offices') +
    '</div><div class="split">' + offices.map(officePreview).join('') + '</div></section>' +
    '<div class="split section summary"><section class="panel">' +
    panelTitle('任務清單', 'tasks', arrowLink('所有任務', '#tasks')) + taskRows(office.tasks.slice(0, 3), true) +
    '</section><section class="panel">' + panelTitle('裝置狀態', 'activity', arrowLink('所有裝置', '#devices')) +
    deviceRows(office.devices.slice(0, 3)) + '</section></div>';
}

function memberRows(rows) {
  if (!rows.length) return empty('尚未配置成員。');
  return '<ul class="row-list">' + rows.map(member => '<li class="task-row">' +
    '<span class="row-symbol node">' + icon('person') + '</span><div class="row-copy"><strong>' + esc(member.name) +
    '</strong><small>' + esc(member.role) + '</small></div>' +
    badge(office.mode === 'demo' ? '示範' : member.hasAgent ? '已填代理 ID' : '未填代理 ID') + '</li>').join('') + '</ul>';
}

function officesPage(selected) {
  const sections = [...offices, { id: '', name: '未分組成員', icon: 'person' }];
  return pageTitle('辦公室', '依雲端與地端分組，查看成員角色與代理設定。') +
    '<div class="split subpage">' + sections.map(entry => {
      const members = office.members.filter(row => (row.group ?? '') === entry.id);
      if (!entry.id && !members.length) return '';
      return '<section class="panel' + (entry.id && entry.id === selected ? ' selected' : '') + '">' +
        panelTitle(entry.name, entry.icon, '<span class="count">' + members.length + ' 位</span>') +
        (entry.subtitle ? '<p class="panel-description">' + entry.subtitle + '</p>' : '') +
        memberRows(members) + '</section>';
    }).join('') + '</div>';
}

function notesRows() {
  if (!office.notes.length) return empty('目前沒有留言。');
  return '<ul class="row-list notes">' + office.notes.map(note => '<li class="note-row"><div class="note-meta"><strong>' +
    esc(note.memberName ?? '未署名') + '</strong>' + (note.taskTitle ? '<span>' + esc(note.taskTitle) + '</span>' : '') +
    '</div><p>' + esc(note.text) + '</p></li>').join('') + '</ul>';
}

function filteredTasks() {
  return taskRows(taskFilter === 'all' ? office.tasks : office.tasks.filter(task => task.status === taskFilter));
}

function tasksPage(selected) {
  const task = office.tasks.find(row => row.id === selected);
  const filters = Object.entries({ all: '全部', ...taskLabels }).map(([value, label]) => (
    '<button type="button" data-filter="' + value + '" aria-pressed="' + (taskFilter === value) + '">' + label + '</button>'
  )).join('');
  return pageTitle('任務與留言', '瀏覽本機資料中的工作清單與留言。') +
    (selected && !task ? '<p class="notice">' + icon('info') + '找不到這筆任務，請從清單選擇。</p>' : '') +
    (task ? '<section class="panel task-detail"><p class="eyebrow">' + icon('tasks') + '任務詳情</p>' +
      '<h2>' + esc(task.title) + '</h2><p>' + esc(task.description || '尚未填寫說明。') + '</p><div>' +
      badge(taskLabels[task.status], task.status) + '<span>' + esc(task.memberName ?? '未指定成員') + '</span></div></section>' : '') +
    '<div class="split subpage"><section class="panel">' + panelTitle('任務清單', 'tasks') +
    '<div class="filters" role="group" aria-label="任務狀態">' + filters + '</div>' +
    '<div id="task-results" aria-live="polite">' + filteredTasks() + '</div></section><section class="panel">' +
    panelTitle('留言', 'note') + notesRows() + '</section></div>';
}

function devicesPage() {
  const reporting = office.devices.filter(device => device.status === 'reporting').length;
  const title = office.mode === 'demo' ? '展示合成裝置資料。' : '狀態依最近一次本機回報判定。';
  return pageTitle('裝置狀態', title) + '<section class="panel device-panel">' +
    panelTitle('裝置清單', 'activity', '<span class="count">' + office.devices.length + ' 台' +
      (office.mode === 'local' ? ' · ' + reporting + ' 台最近回報' : '') + '</span>') +
    deviceRows(office.devices) + '</section>';
}

function showNotice(message, kind = 'warning') {
  statusLine.innerHTML = message ? '<p class="notice ' + kind + '">' + icon('info') + esc(message) + '</p>' : '';
}

function render({ navigate = false } = {}) {
  const [target, selected] = location.hash.slice(1).split('/');
  const landing = { '/design': 'design', '/connections': 'connections', '/mailbox': 'mailbox' }[location.pathname] ?? 'home';
  const page = pages.includes(target) ? target : landing;
  for (const link of document.querySelectorAll('nav [data-page]')) {
    if (link.dataset.page === page) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }

  if (view.dataset.page === 'chat' && page !== 'chat') unmountChat(view);
  if (view.dataset.page === 'mailbox' && page !== 'mailbox') unmountMailbox(view);
  const special = page === 'chat' || page === 'design' || page === 'connections' || page === 'mailbox';
  refresh.hidden = page === 'design';
  modeBadge.hidden = special || !office;
  if (special) {
    if (view.dataset.page !== page) {
      showNotice('');
      if (page === 'chat') mountChat(view);
      else if (page === 'connections') mountConnections(view, navigate);
      else if (page === 'mailbox') mountMailbox(view, navigate);
      else mountDesign(view);
      view.dataset.page = page;
      if (navigate) window.scrollTo(0, 0);
    }
    return;
  }
  view.dataset.page = page;
  if (!office) {
    if (failed) {
      showNotice('無法讀取辦公室資料。請確認本機服務仍在執行，再按右上角重新整理。');
      view.innerHTML = pageTitle('辦公室資料暫時無法讀取', '本機 API 回應失敗。');
    }
    return;
  }
  modeBadge.textContent = office.mode === 'demo' ? '示範資料' : '本機資料';
  modeBadge.classList.toggle('demo-mode', office.mode === 'demo');
  showNotice(notices[office.notice] ?? (office.focusMissing && page === 'home' ? '首頁焦點對應的任務不存在，請檢查設定。' : ''));
  const draw = { home: homePage, offices: officesPage, tasks: tasksPage, devices: devicesPage };
  view.innerHTML = draw[page](selected);
  if (navigate && target !== 'main') {
    window.scrollTo(0, 0);
    view.querySelector('h1')?.focus({ preventScroll: true });
  }
}

async function loadOffice() {
  refresh.disabled = true;
  try {
    const response = await fetch('/api/office', { signal: AbortSignal.timeout(6000) });
    if (!response.ok) throw new Error('Office data unavailable');
    office = await response.json();
    failed = false;
  } catch {
    office = null;
    failed = true;
  } finally {
    refresh.disabled = false;
    render();
  }
}

view.addEventListener('click', event => {
  const filter = event.target.closest('button[data-filter]');
  if (!filter) return;
  taskFilter = filter.dataset.filter;
  for (const button of view.querySelectorAll('[data-filter]')) {
    button.setAttribute('aria-pressed', String(button === filter));
  }
  document.querySelector('#task-results').innerHTML = filteredTasks();
});
refresh.addEventListener('click', () => {
  if (view.dataset.page === 'chat') syncChat(view);
  else if (view.dataset.page === 'connections') refreshConnections(view);
  else if (view.dataset.page === 'mailbox') refreshMailbox(view);
  else loadOffice();
});
window.addEventListener('hashchange', () => {
  if (location.hash !== '#main') render({ navigate: true });
});
render();
loadOffice();
