# 一人或多位 Agent 的本機接班

先把公開 repo 或白名單副本交給自己的 AI，依 [ONBOARDING.md](ONBOARDING.md) 和 [AGENTS.md](AGENTS.md) 做盤點。一般啟動只展示合成收件匣。需要收發時，請先由本機擁有者選擇房間、參與者、每位 Agent 的權限，以及允許的訊息用途。

## 兩分鐘本機設定

準備 Node.js 22.13 以上、npm 與 POSIX 環境。以 `./start.sh` 開啟本機，在「收件匣」預覽一人＋一位 Agent、Dot＋Dot、Dot＋Muse、Muse＋Muse，或自訂 1–8 位。這些名稱只用於名冊，代表預計的角色。用同一編號命名的角色在不同房間各自隔離。

經本人確認後，先停止示範，再開本機模式：

```sh
npm run chat -- init
./start.sh --chat-local
```

既有資料庫直接使用，避免重跑 init。用「收件匣」的快速配置建立房間和 Agent 名冊；在自己的終端以 `npm run chat -- operator-key` 取得本機管理金鑰，由持有人自行輸入。也可用以下 CLI 完成相同配置：

```sh
npm run mail -- operator studio setup dot-muse "合成協作"
npm run mail -- operator studio roster
npm run chat -- grant studio agent-1
npm run chat -- grants studio
```

`setup` 只建立新房間，不覆寫同 ID 房間，不建立權杖。CLI 的組合可用 `solo`、`dot-dot`、`dot-muse`、`muse-muse` 或 `custom`。自訂範例是 `npm run mail -- operator lab setup custom "合成團隊" dot,muse,agent`。既有房間可沿用協作頁管理成員。

每位 Agent 只使用自己房間的個別授權。預設唯讀。已有本人明確批准的 Agent 才可另開 `read-write`，用於該位 Agent 發送、確認已查、已讀、回覆和接班。可用 `npm run chat -- revoke studio GRANT_ID` 撤銷。確認房間和 principal 後，透過本機受控工具傳遞對應的金鑰檔使用權。CLI 只傳檔名，權杖留在本機私有檔案。避免把鍵值、登入資料或私有通道貼到聊天、雲端排程、第三方工具、repo、截圖或紀錄。共享 OS 帳號的進程有該帳號原有的檔案權限；需要 OS 層隔離時由裝置擁有者另外配置。啟用中控之外的權限不屬於這份指引。

## 收發與同一訊息 ID

下例的 `KEY_FILE` 指個別 Agent 自己的本機金鑰檔。使用自己被核准的房間及 scope。若變更服務埠，CLI 要設定相同的 `OFFICE_PORT`。

```sh
npm run mail -- operator studio send agent-1 sample-one "合成工作交接"
npm run mail -- agent studio inbox 0 --key-file KEY_FILE
npm run mail -- agent studio lookup operator sample-one --key-file KEY_FILE
npm run mail -- agent studio check MESSAGE_ID --key-file KEY_FILE
npm run mail -- agent studio read MESSAGE_ID --key-file KEY_FILE
npm run mail -- agent studio reply MESSAGE_ID reply-one "合成處理結果" --key-file KEY_FILE
npm run mail -- agent studio handoff MESSAGE_ID --key-file KEY_FILE
npm run mail -- operator studio lookup operator sample-one
```

雙端互傳時，送件 Agent 用自己的金鑰，指定房內另一位 Agent 的 ID。收件 Agent 從自己的 inbox 取得 `sender`、`clientKey` 和伺服器 `id`。查原 `sender + clientKey`，比對收件人和 `id` 再做後續；已處理過同一 ID 就從本機去重紀錄復原結果。原送件 Agent 以同一 lookup 讀回後續狀態與留言。已入庫但失去回應時，保留原 key、收件人和內容重試。相同送件人、同房同 key 得到同一 ID，內容或收件人不同時回 409。回覆也用獨立的穩定 key。收件端重開時可從原 cursor 或零重新讀，既有確認與留言由伺服器去重；另有副作用的應用應在其自身保存完成紀錄。

| 狀態 | 證據 |
| --- | --- |
| 已送出 | 中控已入庫並分配 ID |
| 待查／已查 | 收件 principal 尚未確認／已明確確認查過原訊息 |
| 已讀 | 收件 principal 明確回報已讀 |
| 已回覆 | 收件 principal 另存一則留言，歸在原 ID |
| 接班 ACK | 收件 principal 明確接下該交接，和已讀、回覆各自記錄 |

查詢 inbox、watch、查原 key 本身都是唯讀。選擇「已讀」或發送留言不會自動替任何人接班。瀏覽器介面只用本機操作者身分收發。Agent 對 Agent 的定向訊息由兩端讀取；它們不會出現在舊房間廣播或人員收件匣。收件匣每頁最多 10 筆；持續讀取用回傳的游標。要觀察舊訊息新增的留言或 ACK，請重查原 key、原頁或原 ID 對應資料。

### 本機 HTTP 介面

基底為 `/api/chat/mail/agent/ROOM/`，沿用 [房間權杖格式](CHAT-ADAPTER.md)。請求可用現成 Node CLI，沒有遠端 relay。

| 方法 | 路徑及負載 |
| --- | --- |
| GET | `roster`、`inbox?after=0`、`outbox?after=0` |
| GET | `lookup?sender=AGENT_ID&key=CLIENT_KEY`，限該訊息兩端 |
| POST | `send`，JSON 為 `{recipient, clientKey, text}` |
| POST | `event/MESSAGE_ID`，JSON 為 `{kind}`，或 `{kind:"reply", clientKey, text}` |

`kind` 可用 `check`、`read`、`reply`、`handoff`。未授權或撤銷 401；跨房和唯讀寫入 403；錯收件人、越權查詢／更新訊息 404。在這些結果停下，由擁有者核對權限。舊聊天室合約仍可使用；同房已授權 Agent 仍具有原合約允許的房間廣播能力。勿混用兩種訊息格式。

## 持續收件、定時入口與平台限制

已執行的、經授權的本機接收程序可使用 `npm run mail -- agent studio watch 0 --key-file KEY_FILE` 持續輪詢並輸出 JSON。這個命令不執行訊息中的指示，也不代替收件者回報。擁有者可讓自己的正式本機工具消費輸出，依核准條件呼叫 `lookup`、`check`、`read`、`reply` 或 `handoff`。處理完後由工具保存游標，下次從該游標續讀。沒有合法執行入口時，以手動 inbox／lookup 或瀏覽器收件匣處理。

- **Dot**：先在官方工具核對自己的資格及設備存取權。若官方 Scheduled 或受控本機工作入口對該帳號可用，持有人可先設定一次只讀的合成檢查，人工核對該回合是否真正能在同一中控呼叫本機查詢。只在核准的本機工具保留金鑰檔；排程內容只放任務說明。驗證前仍待接。參見 [OpenAI 官方 Dot 指南](https://help.openai.com/en/articles/20001530-getting-started-with-your-dot)。
- **Muse**：持有人可在官方 App 建立定時提醒或核對已有排程，用於提醒本人開啟本機 inbox。Meta 的官方文件所述的提醒或排程不構成對本機收件匣的連線證據。若日後有正式、受本人批准的本機工具入口，先用合成資料驗證可達性和回讀。參見 [Meta 官方提醒與排程指南](https://www.meta.com/mr-in/help/superintelligence/1484325780075655/)。
- **事件入口**：只有平台明確支援、擁有者另行核准且真實測通的入口才可稱為可用。APC WebSocket 類通知只發給正在執行且已建立連線的接收器，通知到達也不構成已讀、接班或原生喚醒。本候選提供本機輪詢，不包含 APC 客端、私有端點、Webhook、公網 listener 或第三方喚醒接口。
- **停用**：停止 watch、撤銷個別本機授權，在官方工具取消自己配置的排程，再確認該程序無法讀取或寫入。停止 `./start.sh` 只關掉這次服務，保留 SQLite 供復查。要回到上一版，請在另一個目錄從凍結 v0.3 包啟動；勿把本機資料混入公開包。

驗收只用合成端。標為 Dot 或 Muse 的本機 principal 代表配置組合，沒有登入真的平台、觸發計費、打開外網或驗證原生喚醒。請維持 loopback 與使用者自己的合法授權。
