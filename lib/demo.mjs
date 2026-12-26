export const demo = {
  schemaVersion: 1,
  mode: 'demo',
  adapter: 'none',
  focus: 'sample-focus',
  members: [
    { id: 'sample-planner', name: '規劃員', role: '需求整理', group: 'cloud' },
    { id: 'sample-editor', name: '編輯員', role: '內容編輯', group: 'cloud' },
    { id: 'sample-reviewer', name: '檢查員', role: '介面驗收', group: 'local' }
  ],
  devices: [
    { id: 'sample-sandbox', name: '測試工作站', group: 'local', memberId: 'sample-reviewer' },
    { id: 'sample-runner', name: '雲端執行節點', group: 'cloud', memberId: 'sample-planner' }
  ],
  tasks: [
    { id: 'sample-focus', title: '整理本週工作重點', description: '把零散想法整理成一頁摘要，讓夥伴打開辦公室就知道接下來要做什麼。', status: 'doing', memberId: 'sample-planner' },
    { id: 'sample-check', title: '檢查手機版配置', description: '確認導覽、卡片與清單在小螢幕上都容易閱讀。', status: 'todo', memberId: 'sample-reviewer' },
    { id: 'sample-edit', title: '完成首頁文案初稿', description: '給夥伴一個簡潔的起點。', status: 'done', memberId: 'sample-editor' }
  ],
  notes: [
    { text: '摘要完成後，可以把首頁焦點切換到手機版驗收。', memberId: 'sample-editor', taskId: 'sample-focus' },
    { text: '準備了兩種手機寬度的檢查情境。', memberId: 'sample-reviewer', taskId: 'sample-check' }
  ]
};
