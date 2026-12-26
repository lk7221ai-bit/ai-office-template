# 接線中心

在中控執行 `./start.sh`，進入導覽列的「接線」，或開啟 `http://127.0.0.1:4399/connections`。先按 [ONBOARDING.md](ONBOARDING.md) 完成訪談及唯讀盤點，再由持有人決定本輪要用的工具。未被選用的服務可直接跳過。

## 新增成員與開啟官方入口

1. 在「最小安裝計畫」檢視中控 Node.js 版本及 SQLite 狀態。Git 用於從公開 repo 取得版本，請在中控執行 `git --version`。已取得最小白名單副本時，執行服務本身無須 Git。Chromium 只供選用版面測試。
2. 可先閱覽「示範名冊」。要新增成員時切至「本機名冊」，選擇服務，填入本機代稱、角色和「主要」或「備援」。例如可分別建立兩個 Muse 代稱。每張卡片各有入口；同一服務可重複新增獨立的代稱和角色。
3. 點選該成員的入口。先核對對話框中顯示的成員代稱和官方網域，再由持有人按下一步開啟。公版使用固定的 HTTPS 網址；不把代稱、信箱、帳號提示或任意 URL 傳給平台。
4. 在正式網站或 App 用自己的帳號完成登入並核對工作區。切換不同成員時使用官方帳號選擇器，或由各持有人使用自己的瀏覽器設定檔。中控的代稱不會替平台切帳、建立帳號、傳遞 cookie 或完成 OAuth。
5. 有本機控制權的 AI 在擁有者同意後可開啟官方頁面，立即把操作交還持有人。它應停止畫面讀取或錄製；不得讀取密碼、MFA、cookie、回呼網址或憑證。持有人可選擇在卡片手動記錄「本人回報 · 未驗證」，也可保留「未知」。

先安裝獲同意的必需缺件。選用工具需逐項確認來源、用途、既有授權、驗證及回滾；有需要才安裝。Tailscale 登入和可遠端存取是兩件事。私人遠端的來源、目的、最小權限、允許／拒絕測試均須另核准，按 [ONBOARDING.md](ONBOARDING.md) 的 Tailscale 章節檢查。

## 官方入口與本版支援

下表列出 2026-12-26 查閱的官方公開頁面。網址指向入口或文件，不代表已授權。案例中的 Dot 指 OpenAI 的 ChatGPT Dot，Muse 指 Meta 的 Muse；若所用工具同名但發行者不同，須另行核對。

| 服務 | 分類 | 使用者可開啟的入口 |
| --- | --- | --- |
| Node.js | 必需 | [官方下載](https://nodejs.org/en/download)與 [SQLite 文件](https://nodejs.org/download/docs/latest/api/sqlite.html)。最低版本 22.13，無需登入。 |
| Git | 公開 URL 開箱時必需 | [官方下載](https://git-scm.com/downloads)。使用者在指定中控手動確認版本，公開 repo 的讀取無須在中控登入。 |
| Tailscale | 選用，遠端另核 | [官方帳號頁](https://login.tailscale.com/)、[安裝指引](https://tailscale.com/docs/install)及 [Grants 文件](https://tailscale.com/docs/features/access-control/grants)。加入設備時依官方 App 登入；原生接線待手動設定。 |
| Orca | 選用 | [官方安裝指引](https://orca.dev/docs/install)。依已安裝工具的官方流程登入，中控尚未支援原生接線。 |
| Codex | 選用 | [官方登入指引](https://learn.chatgpt.com/docs/auth)。持有人透過自己的官方 App、CLI 或 IDE 擴充開始；中控尚未支援原生接線。 |
| Claude Code | 選用 | [官方登入指引](https://code.claude.com/docs/en/authentication)。在官方工具開啟既有帳號；中控尚未支援原生接線。 |
| Cursor | 選用 | [官方帳號頁](https://cursor.com/dashboard)與[官方下載](https://cursor.com/download)。帳號頁可能交由 Cursor 自己的登入流程處理；中控尚未支援原生接線。 |
| Dot | 選用 | [ChatGPT Dots 官方網站](https://chatgpt.com/dots/)及[官方啟用指引](https://help.openai.com/en/articles/20001530-getting-started-with-your-dot)。手機依指引用官方 App；中控尚未支援原生接線。 |
| Muse | 選用 | [Muse 官方網站](https://muse.ai/)、[Meta 登入說明](https://www.meta.com/en-gb/help/superintelligence/1331373868832401/)及 [Meta 官方公告](https://about.fb.com/news/2026/09/introducing-muse-personal-ai-agent/)。持有人使用自己的 Meta 帳號；中控尚未支援原生接線。 |
| Grok | 選用 | [官方網站](https://grok.com/)及[產品頁](https://grok.com/product/grok)。本人在網站選擇登入；中控尚未支援原生接線。 |
| 疊號 | 待確認產品，尚未支援 | 無核對過的官方入口。請先確認完整產品名、發行者及正當用途。 |

## 狀態與接線介面

- **接線**是中控具備的實際接線能力或其設定狀態。若只核對到官方網站或登入指南，接線仍標為「尚未支援」或「待手動設定」。
- **登入**只表示有無能核對的身份回報。手動回報只記瀏覽器來源和時間，顯示「本人回報 · 未驗證」。開啟連結不會改變登入或測試狀態。
- **測試**需有該連接路徑實測與來源／時間。中控 Node.js 檢查只讀自己的程序資料。合成案例、網站可達、文件核對日期和 Bot 聊天室回執都不能當成第三方帳號的測試。
- **MCP／peer** 在本版不展示可用狀態；要加入時須公開官方文件證明支援該使用方式、明確的本地或遠端邊界、真實受授權的試接，以及明確撤權。平台本身宣稱有相關能力不代表中控支援。

現有通用接線保留 [CHAT-ADAPTER.md](CHAT-ADAPTER.md) 的 loopback 房間 Bot 合約，以及 [lib/adapters.mjs](lib/adapters.mjs) 的裝置 `local-file` 觀測介面。聊天室可用範例客端實際送出、輪詢和讀取回執，該授權範圍只認本機房間與 Bot。裝置觀測只證明既有資料來源曾回報。

未來的官方 adapter 應採服務端註冊並由擁有者明確啟用。建議的唯讀介面是 `readAccountProof({ serviceId, memberId, authorizationRef })`。其中 `authorizationRef` 只指由擁有者控制的授權機制，不能由瀏覽器任意提供或當作 URL。回執應有可驗證的來源、該服務對應的穩定帳號識別與 member 綁定、同意範圍、觀測時間及有效期限，並能撤銷。只有該 adapter 依官方文件驗證身份或授權回執且證據有效，才可標記該成員已連；測試證據則獨立記錄。未驗證、過期、撤銷或對不上帳號時，保留未知或未連。此版不接受使用者填入回執、不處理第三方 OAuth 回呼，也沒有已註冊的原生服務 adapter。

## 資料與回滾

名冊只存在這個瀏覽器的同源儲存區，內容是代稱、角色、主備及可選的本人回報時間。不同的瀏覽器設定檔或 loopback 埠位各有自己的名冊。名冊不會寫入伺服器、聊天資料庫或候選包。請勿把敏感資料當代稱。每個代稱可在「編輯」內移除，或清除此來源的網站儲存資料。刪除本機名冊不會改變官方帳號會話，正式的登出與撤權由持有人在官方工具辦理。

中控沒有任意 URL 欄位。外部連結使用精確 HTTPS 白名單，新分頁不帶 Referrer 且無 opener；官方頁面之後的轉址由該平台處理，持有人應再次核對發行者與網域。載入接線頁時不會預先連到平台。完成後可停止自己啟動的服務。回到前版時保留 v0.2.1 的原目錄，從它單獨啟動，保留其他既有程序與平台設定。
