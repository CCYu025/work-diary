# 交接文件：工作日誌（整合版）

最後更新：2026-12-10

## 現況

- **M0 規劃**：架構已定，見 [ADR 0001](adr/0001-雲端架構.md)：GitHub Pages ＋ Apps Script ＋ Google 雲端硬碟上的 JSON，不用試算表。
- 規格：[`spec.md`](spec.md) v0.2。
- 下一步是 **M0 spike**（spec §6）。
- 預覽第 1 輪（`preview/`）是本機版的三種版面方案，已被「啟動頁加手機優先」取代。顧問意見見 [`reviews/2026-12-10-預覽第1輪-顧問審查.md`](reviews/2026-12-10-預覽第1輪-顧問審查.md)，第 2 輪預覽要逐條修正。
- 本資料夾還不是 git repo。等使用者建立 GitHub 組織後再建 repo。

## 已完成的里程碑與 PR

- 無

## 下一步

1. **等使用者**：
   - 建立免費 GitHub 組織（網址會是 `<組織名>.github.io`）。
   - 決定 repo 名稱。
2. 建 repo，第一個 commit 放 docs 與 repo-scan。推送前連 git 歷史一起掃，確認沒有個資。
3. 建立 TEST 用的雲端硬碟資料夾與 Apps Script 專案（「工作日誌 backend (TEST)」），放範例資料。
4. Codex 製作 spike（最小前端頁＋後端），逐項跑 S1–S15。需要 iPhone 的項目（S1、S2、S6、S7、S8、S15）請使用者實測。
5. spike 通過後：第 2 輪預覽（啟動頁、手機優先、修正預覽顧問意見）→ 顧問審查 → 使用者確認 → M1。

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
