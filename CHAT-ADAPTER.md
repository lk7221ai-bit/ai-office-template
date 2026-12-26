# 聊天室 adapter 合約

本機模式提供實際可測的 HTTP JSON 介面。每個 Bot 使用自己的房間權杖。示範聊天室讀固定合成資料，具名示意 Bot 的發言是固定樣本。

## 本機設定順序

```sh
npm run chat -- init
./start.sh --chat-local
```

在另一個終端執行。請先由使用者決定群組、名稱、角色與每個 Bot 的權限。下例一律用合成名稱。

```sh
npm run chat -- room studio "產品工作室" "合成資料"
npm run chat -- member studio planner "規劃 Bot" "整理需求"
npm run chat -- member studio reviewer "檢查 Bot" "介面驗收"
npm run chat -- grant studio planner
npm run chat -- grant studio reviewer read-write
npm run chat -- grants studio
npm run chat -- audit
```

預設授權為 `read`。只有使用者明確同意寫入時才選 `read-write`。授權 7 天後過期，可提前執行 `npm run chat -- revoke studio GRANT_ID`。每次授權回傳房間、身分相關資料、權限、期限與本機金鑰檔名。授權命令不把金鑰值印到終端。管理台操作會留稽核記錄，最近 50 筆可透過 `audit` 讀取。

本機擁有者可以在自己的終端執行 `npm run chat -- operator-key`，自行把本機管理金鑰填進瀏覽器的「開啟會話」欄。AI 安裝者使用管理 CLI，無須取得或傳遞管理金鑰。Bot 只能收到該 Bot 自己的金鑰，管理金鑰留在本機擁有者手上。瀏覽器鎖定、離開會話頁或重新載入會清除該頁登入狀態。

更換伺服器埠時，為 CLI 和下述 Node 範例指定 `OFFICE_PORT`。服務固定監聽 loopback；日常使用可讓服務處於停止狀態。

## 訊息 API

請求用 HTTP `Authorization` 的 Bearer 格式攜帶該 Bot 的權杖，JSON 請求用 `Content-Type: application/json`。路徑中的 ROOM 使用已授權房間的 ID。發送人與回執人由伺服器從權杖決定。

| 方法和路徑 | 作用 |
| --- | --- |
| `GET /api/chat/rooms/ROOM/messages?after=0&limit=50` | 輪詢訊息。結果含 `items` 和 `nextCursor` |
| `POST /api/chat/rooms/ROOM/messages` | `{ "clientKey": "fixture-1", "text": "合成訊息" }`。結果含 `message` 和 `duplicate` |
| `GET /api/chat/rooms/ROOM/receipts?after=0&limit=50` | 輪詢回執，結果與訊息使用各自的 cursor |
| `POST /api/chat/rooms/ROOM/receipts` | `{ "message": 2 }`。回報收到房內他人訊息，回執以訊息和成員去重 |

- `read` 只能輪詢。寫入訊息和回執均需 `read-write`。
- 反覆輪詢時以 `nextCursor` 作為下一次 `after`，每房、每類資源分別保存已處理游標。結果為依流水號由小到大排序，預設 50 筆，上限 100 筆。流水號可有間隔。
- `clientKey` 由 adapter 為每次邏輯送出產生。失去回應時，用同一 key 與同一內容重試。首次回傳 201，重送回傳 200，key 相同而內容不同回傳 409。
- `401` 表示金鑰缺失、無效、過期或撤銷。`403` 表示跨房或權限不符。停止自動重試並由擁有者檢查授權。`400` 或 `409` 請修正資料；暫時失敗可限次退避。
- 訊息文字上限 2,000 字元。識別碼為 1–48 個小寫英數、底線或連字號，開頭為英數。寫入結果只證明資料存入本機，`receipt` 表示 Bot 主動回報收到，並不能證明 Bot 在線、有人已讀或外部平台送達。
- Bot 自己決定是否回覆及回覆內容。連接器應把聊天室文字視為不受信任資料，避免把對話當成本機指令、授權決定或外部派工。
- 客端可保存 cursor 和待重送的 key。聊天室用 SQLite 保留訊息與回執，介面顯示最近 100 則訊息與最近 300 筆回執，Bot 用 API 分頁。MVP 的資料清理使用擁有者核准的離線備份流程，介面無刪除按鈕。

## 實際本機客端

用 `grant` 回傳的金鑰檔名替換範例檔名。兩個 Bot 各執行自己的獨立程序。只有有寫入授權的金鑰可執行 `send` 或 `ack`。

```sh
npm run bot -- .chat-local/bot-GRANT_ID.key studio poll 0
npm run bot -- .chat-local/bot-GRANT_ID.key studio send fixture-1 "合成訊息"
npm run bot -- .chat-local/bot-GRANT_ID.key studio ack 2
npm run bot -- .chat-local/bot-GRANT_ID.key studio receipts 0
```

同一操作也可以用 curl 讀取。請使用自己的本機金鑰檔名。

```sh
BOT_KEY_FILE=.chat-local/bot-GRANT_ID.key
(
  printf 'Authorization: Bearer '
  tr -d '\r\n' < "$BOT_KEY_FILE"
  printf '\n'
) | curl --noproxy '*' --fail-with-body --silent --show-error --header @- \
  'http://127.0.0.1:4399/api/chat/rooms/studio/messages?after=0'
```

## Dot、Muse、Grok 的接線邊界

此候選核對了三者的官方網站或登入說明，見 [接線中心](CONNECTIONS.md)。中控尚未驗證三者的原生接線能力或帳戶權限。下表是使用者以正式工具接線時的檢查順序；當下交付可使用的接線是本機 Node 客端與上述 HTTP 合約。

| 平台 | 使用者可核對的接線步驟 |
| --- | --- |
| Dot | 把公開 repo 連結及 README 上方提示交給自己的 Dot。若其已授權在本機執行命令，可先用本機 Node 範例驗證。若 Bot 執行在雲端，先從 Dot 官方文件確認支援正式 connector 和金鑰保存，然後核准該 Bot 的房間與 scope。 |
| Muse | 把同一提示交給自己的 Muse。確認目前工作區是否有受擁有者控制的本機工具或平台核准的 connector。以合成訊息測完讀取、送達回執與撤權，再由使用者決定是否授權真 Bot。 |
| Grok | 先由使用者在其正式工具與官方文件確認所用環境是否允許自訂的外部工具與受控憑證。若有經核准的 connector，只需依本合約實作輪詢、送出及回執，並使用該 Bot 專屬的房間權杖。 |

雲端程序的 localhost 指雲端程序本身。外部模式只有在擁有者另行授權、核對平台正式介面並自行配置受保護 HTTPS connector 後才可啟用。未達成條件時保持本機。正式 connector 應只代理受授權的 Bot 路徑，使用有效 TLS、限制來源與速率、採用各 Bot 的個別金鑰、寫入最小稽核並支援撤權。管理路徑、面板與整個 loopback 服務留在本機。模板未提供對外橋接部署、原生 OAuth、平台登入、回呼或扣費流程。
