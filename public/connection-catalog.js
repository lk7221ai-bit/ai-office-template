// External destinations are reviewed as exact URLs. Keep them free of member data.
export const reviewedOn = '2026-12-26';

const links = Object.freeze({
  nodeDownload: 'https://nodejs.org/en/download',
  nodeSqlite: 'https://nodejs.org/download/docs/latest/api/sqlite.html',
  git: 'https://git-scm.com/downloads',
  tailscaleLogin: 'https://login.tailscale.com/',
  tailscaleInstall: 'https://tailscale.com/docs/install',
  tailscaleGrants: 'https://tailscale.com/docs/features/access-control/grants',
  orca: 'https://orca.dev/docs/install',
  codex: 'https://learn.chatgpt.com/docs/auth',
  claude: 'https://code.claude.com/docs/en/authentication',
  cursor: 'https://cursor.com/dashboard',
  cursorDownload: 'https://cursor.com/download',
  dot: 'https://chatgpt.com/dots/',
  dotHelp: 'https://help.openai.com/en/articles/20001530-getting-started-with-your-dot',
  muse: 'https://muse.ai/',
  museHelp: 'https://www.meta.com/en-gb/help/superintelligence/1331373868832401/',
  museSchedule: 'https://www.meta.com/mr-in/help/superintelligence/1484325780075655/',
  museNews: 'https://about.fb.com/news/2026/09/introducing-muse-personal-ai-agent/',
  grok: 'https://grok.com/',
  grokProduct: 'https://grok.com/product/grok'
});

const exactUrls = new Set(Object.values(links));

export function officialUrl(value) {
  if (typeof value !== 'string' || !exactUrls.has(value)) return null;
  const url = new URL(value);
  return url.protocol === 'https:' && !url.username && !url.password && !url.port && !url.search && !url.hash
    ? url.href : null;
}

function service(id, name, short, options) {
  return Object.freeze({
    id, name, short, required: false, signIn: true, setup: '尚未支援', button: '開啟官方網站',
    ...options,
    notes: Object.freeze(options.notes), sources: Object.freeze(options.sources ?? [])
  });
}

export const services = Object.freeze([
  service('node', 'Node.js', '執行環境', {
    required: true, signIn: false, setup: '本機執行環境', button: '開啟官方下載頁', url: links.nodeDownload, sources: [links.nodeSqlite],
    notes: ['到官方下載頁選與中控 OS、CPU 相符的版本。已有 Node.js 22.13 以上且可載入 SQLite 時，沿用既有安裝。', '以 node --version 及 npm test 驗證。']
  }),
  service('git', 'Git', '公開 repo', {
    required: true, signIn: false, setup: '待手動設定', button: '開啟官方下載頁', url: links.git,
    notes: ['先在指定中控執行 git --version。已有 Git 時沿用；由公開 HTTPS URL 取得 repo 時無須在這裡登入。', '收到白名單本機副本時，啟動中控本身不依賴 Git。']
  }),
  service('tailscale', 'Tailscale', '私人遠端另核', {
    setup: '待手動設定', button: '開啟官方帳號頁', url: links.tailscaleLogin, sources: [links.tailscaleInstall, links.tailscaleGrants],
    notes: ['持有人自行在官方頁面選擇既有帳號。需要設備登入時，從本人裝置的官方 Tailscale App 開始。', '遠端須另核准來源、目的與權限，完成允許與拒絕測試；保持中控只監聽本機。']
  }),
  service('orca', 'Orca', '工作環境', {
    button: '查看官方安裝指引', url: links.orca,
    notes: ['有需要才依官方安裝文件選 OS 與架構。已安裝時從本機 App 開啟需要的工具。', '依官方指引在各權限所有者的工具登入。此中控尚未驗證 Orca 原生接線。']
  }),
  service('codex', 'Codex', '開發代理', {
    button: '查看官方 App 登入指引', url: links.codex,
    notes: ['在已有授權的官方 Codex 工具選擇 ChatGPT 登入；使用 CLI 時由持有人執行 codex login。', '持有人在官方視窗完成並核對帳號與工作區。中控不取回工具會話。']
  }),
  service('claude', 'Claude Code', '開發代理', {
    button: '查看官方 App 登入指引', url: links.claude,
    notes: ['啟動已安裝的 Claude Code，依官方指引進入登入。使用持有人已授權的帳號及組織。', '在官方流程核對帳號與權限。不要把設定目錄或會話複製到中控。']
  }),
  service('cursor', 'Cursor', '開發環境', {
    button: '開啟官方帳號頁', url: links.cursor, sources: [links.cursorDownload],
    notes: ['從 Cursor 官方帳號頁登入並核對現有帳號。若目的是啟用編輯器內的會話，從已安裝的 Cursor 內開始登入。', '帳號頁的會話不會被中控讀取。']
  }),
  service('dot', 'Dot', 'OpenAI 的 ChatGPT Dot', {
    url: links.dot, sources: [links.dotHelp],
    notes: ['在桌面瀏覽器開啟官方 Dots 網站，切到這個成員所對應的 ChatGPT 帳號與工作區。', '使用手機時依官方說明從 ChatGPT App 的 Dot 入口進入。中控不判定方案或工作區資格。']
  }),
  service('muse', 'Muse', 'Meta 的個人 AI', {
    url: links.muse, sources: [links.museHelp, links.museNews, links.museSchedule],
    notes: ['開啟 Muse 官方網站。持有人使用這個成員所對應的 Meta 帳號，在官方網站或已安裝的 App 登入。', '在官方頁面核對目前帳號。中控無法代選帳號或驗證 Meta 會話。']
  }),
  service('grok', 'Grok', 'xAI 的助理', {
    url: links.grok, sources: [links.grokProduct],
    notes: ['開啟 Grok 官方網站並選 Sign in。持有人在官方頁面確認使用的是這個成員所對應的帳號。', '網站登入與 API 或 Bot 接線需分別確認。']
  }),
  service('stacking', '疊號', '待確認產品', {
    signIn: false,
    notes: ['先確認完整產品名、官方發行者與正當用途；目前沒有經核對的官方入口。', '不得共用、租借或買賣帳號，也不得以接線規避平台的帳號及席次限制。']
  })
]);

export const serviceById = id => services.find(entry => entry.id === id);
