export function mountDesign(root) {
  root.innerHTML = '<div class="page-heading"><h1 tabindex="-1">AI 辦公室設計公版</h1><p>視覺參數、介面元件與合成狀態示例</p></div>' +
    '<div class="design-grid">' +
      '<section class="panel design-card"><h2>基礎色彩</h2><div class="design-items">' +
        '<span class="swatch bg">頁面底色</span><span class="swatch surface">互動底色</span>' +
        '<span class="swatch accent">主要行動</span><span class="swatch text">主要文字</span></div>' +
        '<p>同一套色彩和間距用於總覽、會話與表單。狀態同時使用文字和色彩。</p></section>' +
      '<section class="panel design-card"><h2>會話與成員</h2><div class="design-items">' +
        '<span class="badge demo"><span class="dot"></span>示範 · 唯讀</span>' +
        '<span class="badge"><span class="dot"></span>未授權 · 未驗證</span>' +
        '<span class="badge"><span class="dot"></span>有授權 · 未驗證在線</span>' +
        '<span class="badge mismatch"><span class="dot"></span>授權已撤銷</span></div>' +
        '<p>示範群組可以切換至有訊息或空會話。成員可配置名稱與角色。</p></section>' +
      '<section class="panel design-card"><h2>送達與重送</h2><div class="design-items">' +
        '<span class="badge"><span class="dot"></span>已存入本機 · 送達未驗證</span>' +
        '<span class="badge done"><span class="dot"></span>Bot 回報收到</span>' +
        '<span class="badge"><span class="dot"></span>重送已合併</span></div>' +
        '<p>回執是 Bot 的主動回報。儲存成功時，仍保留送達未驗證的狀態。</p></section>' +
      '<section class="panel design-card"><h2>響應式版面</h2>' +
        '<p>375 和 430 像素採單欄，群組、會話、成員依序排列。1440 像素採三欄，優先保留會話空間。</p>' +
        '<a class="text-link" href="/#chat">檢閱會話頁</a></section>' +
    '</div>';
}
