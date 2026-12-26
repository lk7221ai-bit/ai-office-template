# AI 辦公室公版 v0.4 · 接班收件匣

GitHub：`lk7221ai-bit/ai-office-template` · [MIT 授權](LICENSE)。原生自動喚醒須另行配置及驗收。

只有一位或兩位 Agent，也能先用本機定向收件匣。貼公開 repo URL 給你自己的 AI，或連同下方提示一併貼上。

## 中控台實際畫面

以下為公版 v0.4 本機介面的實際截圖，所有成員、裝置與任務均為合成示範資料。

![AI 辦公室中控台桌面總覽](public/preview-desktop.png)

<details>
<summary>手機版與 Agent 收件匣</summary>

<img src="public/preview-mobile.png" width="430" alt="手機版中控台">

![Agent 定向收件、已讀與接班示範](public/preview-inbox.png)

</details>

畫面供參考；不表示已完成真實 Dot、Muse 或 Grok 的原生接線、自動通知或喚醒。

> 請先讀 AGENTS.md、ONBOARDING.md 和 SHARE-READY.md。問我中控環境、人數、各位 Agent 的角色和授權，先用合成資料測試。我逐項同意後才建立本機房間和個別權限；以同一訊息 ID 檢查指定收件人、已讀、留言和接班。原生喚醒未驗證時請保留手動收件。請勿索取憑證、啟用外網或產生費用。

執行 `./start.sh`，從「收件匣」預覽一人＋一位 Agent、Dot＋Dot、Dot＋Muse、Muse＋Muse或自訂組合。真實本機收發須由擁有者開啟本機模式並逐人授權。原生 Dot／Muse 自動喚醒待配置。

[本機接班與官方來源](SHARE-READY.md) · [開箱訪談](ONBOARDING.md) · [官方登入入口](CONNECTIONS.md) · [候選收據](PUBLIC-TEMPLATE-RECEIPT.md)

## 一鍵示範

準備 Node.js 22.13 以上及 POSIX shell。若從公開 URL 取得 repo，還需要 Git。在模板目錄執行下列一行。專案只用 Node.js 內建模組，無需安裝 npm 套件或登入。

```sh
./start.sh
```

開啟 `http://127.0.0.1:4399`。上方「接線」可查看服務及每個成員的官方入口，「協作」可切換示範群組，頁尾「設計公版」可獨立檢閱元件和各狀態。預設資料均為示範，Bot 發言是固定文字。啟動後只監聽 loopback，手機上的 localhost 指手機本身。

## 接線中心

開啟 `http://127.0.0.1:4399/connections`。先查 Node.js 和 Git 的最小計畫。選擇服務後切到「本機名冊」，可分別新增及編輯具名角色、主要／備援和本人回報。按各張卡片的入口核對成員與官方網域，由持有人完成登入。[官方來源、驗證邊界及回滾](CONNECTIONS.md)

新增名冊只寫這個瀏覽器的非敏感代稱資料。接線、登入、測試各有獨立狀態。Dot、Muse、Grok 等可開官方網站或觀看指引，原生接線仍待支援。MCP／peer 沒有真實驗證證據時不顯示為可用。Tailscale 遠端需獨立審核。

## 選用本機模式

先由擁有者決定房間、具名成員、角色和授權，再執行。

```sh
npm run chat -- init
./start.sh --chat-local
```

初始化只建立權限受限的 `.chat-local/` 儲存區，已有同名資料時會停止。用管理 CLI，或由擁有者把本機管理金鑰填入面板，在本機建立與編輯群組、成員並送出訊息。Bot 須各持一個限定房間的權杖，預設只讀，寫入與回執由擁有者逐一授權。會話用「同步」按鈕更新。詳見 [Chat adapter、curl、Node 與平台接線](CHAT-ADAPTER.md)。

第一次若要更換啟動埠，可用 `./start.sh 4400` 或 `./start.sh 4400 --chat-local`，並在 Bot 與管理 CLI 指定 `OFFICE_PORT=4400`。用 `Ctrl+C` 關閉。沒有 shell 時，POSIX 系統也可用 `node server.mjs` 或 `node server.mjs --chat-local`。

## 設定成員與工作

用 `office.example.json` 建立本機設定。若已有 `office.local.json`，直接編輯既有檔案。

```sh
cp -n office.example.json office.local.json
```

| 欄位 | 內容 |
| --- | --- |
| `schemaVersion` | 使用 `1` |
| `mode` | `local` 讀取本機設定，`demo` 使用內建示範 |
| `focus` | 首頁顯示的任務 `id`，或 `null` |
| `members` | 成員 `id`、`name`、`role`、`group`、`agentId` |
| `devices` | 裝置 `id`、`name`、`group`、`deviceId`、`memberId` |
| `tasks` | 任務 `id`、`title`、`description`、`status`、`memberId` |
| `notes` | 留言 `text`、`memberId`、`taskId` |
| `adapter` | 預設 `none`，也可指定內建的 `local-file` |

- 分組使用 `cloud` 或 `local`。成員可留空，會出現在「未分組成員」。
- `id` 是面板內部識別碼。同一清單內請使用唯一值。`agentId` 和 `deviceId` 是資料來源的識別碼，可先填 `null`。ID 支援 1 至 64 個英數字、點、底線、連字號，並以英數字開頭。每台要讀取回報的裝置需有唯一的 `deviceId`。
- `memberId` 指向成員 `id`，`taskId` 指向任務 `id`。任務狀態可填 `todo`、`doing` 或 `done`。空清單用 `[]`，無對象的參照用 `null`。
- 每個清單最多取前 200 筆。每個本機 JSON 檔上限為 256 KiB。編輯後按右上角的重新整理，或重新載入網頁。

## 接上唯讀的裝置狀態

`none` 適合先配置成員與設備。已填欄位的裝置顯示「未驗證」，缺少必要欄位的裝置顯示「未設定」。

使用 `local-file` 時，把 [observations.example.json](observations.example.json) 複製成 `observations.local.json`，由你授權的來源提供 `devices` 陣列。每筆回報包含以下欄位。

| 欄位 | 內容 |
| --- | --- |
| `deviceId` | 與設定中的裝置 ID 相同 |
| `agentId` | 與該裝置的指定成員代理 ID 相同 |
| `state` | `reporting` 或 `offline` |
| `observedAt` | 狀態實際觀測時刻，UTC ISO 8601，例如由 `Date.toISOString()` 產生 |

裝置與指定成員需同組。兩個 ID 都吻合、回報唯一且在 15 分鐘內，才會標「最近回報」或「回報離線」。時間超過 15 分鐘時顯示「回報過期」，時鐘快於現在超過 1 分鐘則判為「鏈路不符」。最近回報代表資料來源曾觀測到狀態。建議資料來源先在本機寫好完整 JSON，再以同目錄的原子改名替換回報檔。

可用 [lib/adapters.mjs](lib/adapters.mjs) 的具名登錄表替換資料來源。Orca 或其他平台的身份與授權由你在各自的工具內管理。本模板只提供唯讀 adapter 介面。接線中心提供官方入口與登入指引；模板不承接登入流程、OAuth 回呼或帳號會話。

## 驗證與疑難排解

```sh
npm test
npm run scan
npm run sha:verify
npm run test:browser -- /path/to/chromium
```

- `npm test` 包含兩個獨立 Node Bot 程序在 loopback 的合成收發、送達回執、未授權、跨房、重送及撤權測試。
- 瀏覽器測試需要本機已有的 Chromium，會以 375、430、1440 CSS px 實測。截圖存於忽略的 `.qa/screenshots/`。示範與本機測試資料皆為合成。
- `node:sqlite` 找不到時，確認呼叫的是 Node.js 22.13 以上且內建模組可用。`npm --version` 與 `node --version` 也應來自預期的本機工具鏈。
- 若畫面是「示範 · 唯讀」，請確認已由擁有者初始化並使用 `--chat-local`。本機模式若鎖定，擁有者可在自己的終端與頁面完成解鎖。
- Bot 收到 401 時核對撤權、期限與所用金鑰。403 時核對房間和 scope。收不到訊息時檢查游標，核對是否已切換到正確房間。需要回執時用「同步」重新載入。
- 本機模式支援使用 POSIX 權限的檔案系統。macOS 已實測；Linux 或 WSL2 請把專案放在可保留 POSIX 權限的檔案系統再檢查。原生 Windows 本機模式不支援。

## 公版包與設計

[設計指南](DESIGN-GUIDE.md) 說明桌面與手機版面、共用元件、排版、色彩、減少動態效果及品牌替換。[PUBLIC-FILES.txt](PUBLIC-FILES.txt) 是最小包白名單，[SHA256SUMS](SHA256SUMS) 是內容核對表。對候選作受控修改後，用 `npm run sha:write` 重建 SHA 並核對。用 `npm run pack:public` 在本機建立可檢閱的白名單副本，目的地已存在時會停止。

維持公版與私人版的目錄、資料、帳號和權限隔離。私人資料、本機設定、聊天室儲存區、環境檔及測試產物留在各自環境。正式 GitHub 帳號、repo 名稱與 LICENSE 由維護者確認。當前狀態見 [PUBLIC-TEMPLATE-RECEIPT.md](PUBLIC-TEMPLATE-RECEIPT.md)。
