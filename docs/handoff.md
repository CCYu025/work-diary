# 交接文件：工作日誌（整合版）

最後更新：2026-12-11（使用者說 handoff，工作停在安全點）

## 現況

- **架構已定**：見 [ADR 0001](adr/0001-雲端架構.md)。前端 GitHub Pages，後端 Apps Script，資料是 Google 雲端硬碟上的 JSON，不用試算表。規格見 [`spec.md`](spec.md) v0.2。
- repo：<https://github.com/CCYu025/work-diary>（公開）。Pages 用個人帳號，不另開組織（使用者 12-10 決定）。
- **M0 spike 進行中**（spec §6）。
  - 分支 `m0/spike`，草稿 PR #2，CI 綠燈。
  - Pages 從這個分支部署：<https://ccyu025.github.io/work-diary/>（`github-pages` 環境已允許 `main` 與 `m0/spike`）。
- **TEST 環境**：
  - 雲端硬碟「工作日誌」資料夾下的 `TEST/`。
  - Apps Script「工作日誌 backend (TEST)」，有註冊站與 API 站兩個部署。
  - ID 與網址只記在本機 `local/paths.md`。
  - clasp 3.4.1 已全域安裝並登入擁有者帳號，部署由主 session 在本機執行。
- **iPhone 實測連結**：使用者雲端硬碟 `TEST/` 裡的文件「iPhone 測試連結（M0 TEST）」。

### spike 結果（12-10～12-11）

| # | 結果 | 證據 |
|---|---|---|
| S1 | 桌機 ✓：Node 熱 p95 1.6 秒；Chrome p50 1.2 秒、p95 2.4 秒。**iPhone 4G 待測** | bench、Chrome |
| S2 | 桌機 ✓：註冊站 → 一鍵連結 → 自動註冊，fragment 已清除。**iPhone Safari／主畫面待測（含 8 天）** | Chrome |
| S3 | 邊緣：多數 10–50 ms，偶爾 108–136 ms（標準 100 ms） | bench、Chrome |
| S4 | ✓：1 MB 位元組一致、BOM 被拒；真實大小（個人 120 KB、產線 350 KB）伺服器讀 0.5–0.9 秒、寫約 2 秒。標準已改為以真實大小驗收（spec §6） | bench |
| S5 | ✓：5 筆並發加重複 requestId，不遺失、不重複 | bench |
| S6 | 桌機每張 3.8–6.5 秒（優化後，見下方）。**iPhone 4G 待測（標準 < 10 秒）** | Chrome |
| S7 | ✓：20 張縮圖第一次 2.3 秒（原 28 秒），快取 23 ms。**iPhone 4G 待測** | Chrome |
| S8 | 桌機 12 張全部載入 ✓。**iOS 列印與開新視窗待測** | Chrome |
| S9 | 未開始：要建私人 ops repo 與權杖，**待使用者同意** | — |
| S10 | ✓：舊 App 用自己的 `loadStore` 開啟雲端兩份 data.json，驗證 0 錯誤、位元組格式一致，舊 repo 無任何新檔 | `s10-old-app.mjs` |
| S11 | ✓：同名補 `-1`；被參照與 `deleted:true` 參照的照片保留；孤兒進垃圾桶；換日期正確 | `bench --s11` |
| S13 | 未開始 | — |
| S15 | 未開始：Excel 需要套件，**待使用者同意先查舊 App 用的套件** | — |

### iPhone 第一次實測（12-11 傍晚，驗證用前端 `/preview/`）

- iPhone iOS 18.7，Safari 分頁（不是主畫面 → S2 主畫面仍待測）。`connection` 在 iOS 讀不到，無法確認是不是 4G。
- 註冊 2.8 秒；開 App 載入第一次 4.1 秒、之後 2.3 秒；個人「記一筆」4.2 秒（已寫入）；看照片 2.7 秒；上傳 1 張 5.7 秒（585 KB → 168 KB，壓縮 0.1 秒，1920 px）→ S6 單張合格。
- 有一次 `logMetrics` 因 App 進背景斷線（NETWORK，341 秒），重開後自動補送成功。
- **待查**：照片上傳成功，但**沒有 `addRecord`**，產線沒有新增紀錄（孤兒照片，在 `production/照片/2026-12-11/`）。也沒有勾待辦、改處理狀態的紀錄。已問使用者：有沒有按「儲存」、有沒有錯誤訊息（尚未回答）。可能是表單驗證擋下、`live.write` 失敗沒有回報，或使用者沒按。下一步先確認，再看 `preview2/line.mjs` 的 `lineSubmit` 與 `live.write` 的錯誤路徑。
- 第一次註冊的教訓：裝置註冊頁沒有註冊站連結（網址不能進公開 repo），使用者無從點起。這次改用 Gmail 草稿傳連結。**正式版要提供可直接點的入口**（例如註冊站網址只存在使用者本機或雲端硬碟文件中，由頁面提示去哪裡找）。
- 讀量測：`node spike/tools/metrics.mjs <YYYY-MM-DD>`，環境變數 `SPIKE_API_URL`（API 站）、`SPIKE_TOKEN`（scratchpad `enroll.json` 的 `data.token`）。

### S6 上傳優化（12-11 完成）

- 原圖與縮圖用 `fetchAll` 同時上傳；照片索引按月分片（`system/photo-index/<YYYYMM>.json`）；同名檢查以索引為準。
- 桌機 Chrome 實測每張 3.8–6.5 秒（上傳 1–1.7 秒、索引 1.3–2.8 秒）。S7 仍合格（20 張 2.5 秒）。
- 判斷：先用 iPhone 4G 實測（標準 < 10 秒）。若超標，再把索引改存指令碼屬性。代價是屬性區總量只有 500 KB，要先估照片總張數。

## 已完成的里程碑與 PR

- PR #1：前端改用個人帳號 Pages（已合併）。
- M0 還沒完成。

## 下一步

1. **等使用者回覆**（12-10 已問，尚未回）：
   - S9：可否建私人 repo `work-diary-ops`，以及只限該 repo、只能觸發 workflow 的權杖？
   - S15：可否先查舊產線 App 的 Excel 套件與版本？查完再決定要不要下載。
2. **查產線新增沒存進去的原因**（見上方「iPhone 第一次實測」），修好後請使用者再測：新增產線紀錄（含拍照）、勾待辦、改處理狀態、從主畫面開啟。預覽第 2 輪修正 4180c0d 已推送，Pages 已部署；L1 尚未跑。
3. 請使用者用 iPhone 實測 S1（4G）、S2（Safari 與主畫面，8 天後再測）、S6（12 MP／48 MP 拍照、方向）、S7、S8（列印與開新視窗）。其中 S1、S6、S7 可以在驗證用前端的實際操作中一併完成。
4. C 輪：S9、S13、S15。
5. 期末 L2（Sonnet），要一併確認 L1 第一輪的疑點：repo-scan 規則本身與測試假字串的命中。
6. 顧問審查 spike 結論與預覽 → 使用者確認 → PR #2 轉正式並合併。
7. 正式前端：React 重寫，改成「做完一塊就讓使用者測一塊」的順序（個人今天／待辦／日誌 → 產線紀錄／新增 → 其餘），開始前先修訂 spec §4 里程碑。

## 部署方式（TEST）

- 部署用目錄在 scratchpad 的 `gas-deploy`，不在 repo。重開機可能被清掉，清掉就照 `spike/gas/DEPLOY.md` 重建（`.clasp.json` 只放 Script ID，從 `local/paths.md` 取）。
- 要設指令碼屬性或觸發授權時：推一個暫時的 `zz_setup.js`，在編輯器執行一次（新權限要使用者在彈出視窗按允許）。之後刪掉它再推。
- **clasp 陷阱**：只刪檔時 `clasp push` 會回「已是最新」而不刪。所以要搭配 manifest 的 `access` 切換一起推；部署後一律用 `clasp pull --versionNumber <版本>` 確認版本裡沒有 `zz_setup`、`access` 正確。
- 兩個部署共用同一份程式，只差 `access`：註冊站是 `MYSELF`，API 站是 `ANYONE_ANONYMOUS`。用 `clasp update-deployment <部署ID> -V <版本>` 更新，網址不變。
- TEST 指令碼屬性：`ROOT_FOLDER_ID`、`PAGES_ORIGIN`、`PAGES_PATH`、`API_URL`、`ENV=TEST`、`ORPHAN_MIN_AGE_MINUTES=0`。最後一項只在 TEST 生效，正式環境會忽略。
- 桌機量測權杖：scratchpad 的 `enroll.json`，可能被清掉。清掉就到註冊站重發註冊碼，再 `enroll`。權杖不得寫進任何檔案或 repo。

## git 注意

- 不只 `commit`，`merge --squash` 也需要身分。兩者都要加 `git -c user.name=… -c user.email=…`（12-11 曾因此 merge 失敗）。
- 刪分支之類的不可逆指令，一律用 `&&` 接在前一步成功之後，不要用 `;`（12-11 曾在 merge 失敗後仍刪掉 WIP 分支，靠 reflog 救回）。

## Codex 派工注意

- `codex exec resume` 不會沿用寫入權限。要先 `cd` 到 worktree，再加 `-c sandbox_mode="workspace-write"`。不能用 `-p`、`-C`。（已記入 `codex` skill）
- 使用者電腦上的 Codex 桌面 App 也會有 `codex.exe` 程式在跑，那些不是我們派的，不得結束。

## 角色

- 主 session（Opus）：規格、派工、審查、部署 TEST、決定合併。
- 協調者：Codex（ChatGPT Plus，`codex` skill）；Sonnet 是備援。
- L1 Haiku、L2 Sonnet、顧問 Opus（每次新開）。

## 進行中的討論

- 無。2026-12-10 雲端架構討論已結案，見 [ADR 0001](adr/0001-雲端架構.md)。

## 已決定事項

見 spec §1。12-10 另外決定：

- 不另開組織。
- 總資料夾用使用者指定的「工作日誌」，TEST 和 PROD 是它的子資料夾。
- Apps Script 由主 session 用 clasp 全權處理。
- S4 以真實資料大小驗收。
- （12-11 使用者決定）先做「驗證用前端」給使用者在 iPhone 實際操作：以第 2 輪預覽 `preview2/` 為畫面，把「個人：今天」「產線：新增紀錄、紀錄列表＋詳情」接上 TEST 後端，其餘畫面維持預覽。使用者測完、架構確認後，再照規格用 React 重寫正式前端。驗證用前端是拋棄式的，使用者的意見要記下帶進正式版。

## 安全規則（本專案特有）

- 實際路徑與雲端 ID 記在本機 `local/paths.md`（不進 git）。
- **真實資料不得讀寫**。開發與 spike 只用兩個舊 repo 的 `backend/data/example/` 複本。
  - M6 用真實資料「複本」演練、M7 正式搬遷，都要使用者明確同意。
- **兩個舊 repo 只能唯讀參考**：不修改、不切分支、不 stash。
- **weekly-mail 不得受影響**：它的 `.env.example` 含個資，不得讀入或複製。
- **repo 是公開的**：雲端硬碟 ID、Script ID、部署網址、信箱、姓名、權杖、個人路徑一律不進 repo（R12）。`.clasp.json` 已列入 gitignore。
- **TEST 與 PROD 完全分開**；任何自動化都不得持有 PROD 的寫入權杖（R14）。clasp 憑證只在本機使用。
- 總資料夾裡使用者原有的「工作日誌規範與範本.md」不讀也不改。

## 接手檢查清單

1. 讀本文件、`spec.md`（§3 紅線、§6 spike）、ADR 0001、本機 `local/paths.md`。
2. `git worktree list`：worktree 在 repo 旁的 `diary-work-wt-spike`，分支 `m0/spike`。
3. 在 worktree 跑 `npm run verify`，應該全綠。
4. 先問使用者 S9、S15 兩個待回覆的問題，再決定 S6 WIP 要續做還是重派。
5. 用三句話向使用者重述：停在哪裡、已決定什麼、現在要決定什麼。
