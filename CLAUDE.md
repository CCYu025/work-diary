# 工作日誌（整合版）：專案規則

接手先讀 [`docs/handoff.md`](docs/handoff.md)，再讀 [`docs/spec.md`](docs/spec.md)（特別是第 3 節「紅線」）與 [`docs/adr/`](docs/adr/)。
本檔與 `AGENTS.md` 內容相同（給不同 AI 工具讀）。

## 必守

- **真實資料不得讀寫**。開發與測試只用兩個舊 repo 的 `backend/data/example/` 複本。路徑記在本機 `local/paths.md`（不進 git）。
- **兩個舊 repo 只能唯讀參考**，不修改、不切分支、不 stash。週報工具 `weekly-mail` 的 `.env.example` 含個資，不得讀入或複製。
- **repo 是公開的**：雲端硬碟 ID、信箱、姓名、權杖、PAT、個人路徑、真實資料與截圖一律不進 repo（R12）。commit 前執行 `npm run verify`（含 repo-scan；建立後）。
- **TEST 與 PROD 完全分開**；自動化與 CI 不得持有 PROD 的寫入權杖（R14）。正式搬遷與 PROD 部署要使用者明確同意（R13）。
- **在 git worktree 中工作**，不寫入主 checkout。不得執行 `git config`、不得改 `.git/config` 或 hooks；commit 用 `git -c user.name=… -c user.email=… commit`。
- **新增套件或下載任何東西之前，先問使用者。**
- **不得結束不是自己啟動的程式。**
- 既有功能「不新增也不刪減」（R8、R9）。兩個舊 App 的 `CLAUDE.md`「核心不變量」全部繼承，除了 Cyber、OS、全像模式，以及本機專屬的條目。

## Git

- `main` 只透過 PR 合併，CI 綠燈才合併。
- commit 結尾加 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`；PR 本文結尾加 `🤖 Generated with [Claude Code](https://claude.com/claude-code)`。
