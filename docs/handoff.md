# 交接文件：工作日誌（整合版）

最後更新：2026-12-10

## 現況

- **M0 規劃**：架構已定，見 [ADR 0001](adr/0001-雲端架構.md)：GitHub Pages ＋ Apps Script ＋ Google 雲端硬碟上的 JSON，不用試算表。
- 規格：[`spec.md`](spec.md) v0.2。
- **M0 spike 進行中**（spec §6），分支 `m0/spike`。
  - A 輪完成：TEST 後端已部署（ID 與網址只記在本機 `local/paths.md`），`npm run verify` 已建立。
  - 桌機實測（12-10）：S1 熱 p95 1.6 秒；S3 驗權杖 10–108 ms；S4 位元組一致，真實大小下伺服器讀 0.5–0.9 秒、寫約 2 秒；S5 五筆並發加重複 requestId 全對。
  - 教訓：第一版把所有請求包在鎖內、驗權杖走雲端硬碟，慢到 6–9 秒；改為「鎖只包寫入、權杖與去重存指令碼屬性、ID 快取」。
  - B 輪完成：CI、Pages（https://ccyu025.github.io/work-diary/ ，`m0/spike` 分支可部署）、S10 舊 App 能開雲端 data.json（雲端實測通過）、S11 清理與換日期（雲端實測通過）。草稿 PR #2。
  - iPhone 實測連結放在使用者雲端硬碟 `TEST/`「iPhone 測試連結（M0 TEST）」。
  - 待做：使用者 iPhone 實測 S1、S2、S6、S7、S8；C 輪 S9 週報、S13 觸發器、S15 Excel；期末 L2；顧問審查。
  - 部署注意：clasp 推送時若只刪檔不改內容會被判定「已是最新」，要搭配 manifest 變更或重推再建版本；每次部署後用 `clasp pull --versionNumber` 確認版本內容。
- 預覽第 1 輪（`preview/`）是本機版的三種版面方案，已被「啟動頁加手機優先」取代。顧問意見見 [`reviews/2026-12-10-預覽第1輪-顧問審查.md`](reviews/2026-12-10-預覽第1輪-顧問審查.md)，第 2 輪預覽要逐條修正。
- repo：<https://github.com/CCYu025/work-diary>（公開）。Pages 用個人帳號，不另開組織（使用者 12-10）。

## 已完成的里程碑與 PR

- 無

## 下一步

1. repo-scan 與一鍵驗證指令（隨 spike 一起由 Codex 做）。
2. 建立 TEST 用的雲端硬碟資料夾與 Apps Script 專案（「工作日誌 backend (TEST)」），放範例資料。
3. Codex 製作 spike（最小前端頁＋後端），逐項跑 S1–S15。需要 iPhone 的項目（S1、S2、S6、S7、S8、S15）請使用者實測。
4. spike 通過後：第 2 輪預覽（啟動頁、手機優先、修正預覽顧問意見）→ 顧問審查 → 使用者確認 → M1。

## 角色

- 主 session（Opus）：規格、派工、審查、決定合併。
- 協調者：Codex（ChatGPT Plus，`codex` skill）；Sonnet 是備援。
- L1 Haiku、L2 Sonnet、顧問 Opus（每次新開）。

## 進行中的討論

- 無。2026-12-10 雲端架構討論已結案，見 [ADR 0001](adr/0001-雲端架構.md)。

## 已決定事項

見 spec §1。

## 安全規則（本專案特有）

- 實際路徑與雲端 ID 記在本機的 `local/paths.md`（不進 git）。
- **真實資料不得讀寫**（兩個舊 App 的 `DATA_DIR`）。開發與 spike 只用兩個舊 repo 的 `backend/data/example/` 複本。M6 用真實資料「複本」演練，以及 M7 正式搬遷，都要使用者明確同意。
- **兩個舊 repo 只能唯讀參考**（`personal-work-diary`、`production-line-diary`）：不修改、不切分支、不 stash。
- **weekly-mail 不得影響**：`personal-work-diary/tools/weekly-mail` 是排程中的週報工具，依賴舊個人 App。M7 才由使用者停用舊排程。它的 `.env.example` 含真實姓名與信箱，不得讀入或複製到新 repo。
- **repo 是公開的**：雲端硬碟 ID、信箱、姓名、權杖、個人路徑一律不進 repo（R12）。
- **TEST 與 PROD 完全分開**；任何自動化都不得持有 PROD 的寫入權杖（R14）。

## 接手檢查清單

1. 讀本文件、`spec.md`、ADR 0001。
2. 確認 spike 進度（本文件「下一步」）。
3. 用三句話向使用者重述：停在哪裡、已決定什麼、現在要決定什麼。
