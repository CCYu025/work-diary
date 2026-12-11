# M0 spike

這套量測用獨立的 TEST Apps Script、空的 TEST 雲端硬碟根資料夾，以及兩份舊 App 的虛構範例。先完成 [TEST 部署](gas/DEPLOY.md)，再依下節設定 Pages。前端直接使用原生 ES modules。

## GitHub Pages

在 GitHub repo 的「Settings → Pages → Build and deployment」把 Source 設為「GitHub Actions」。若 `github-pages` 環境已限制部署分支，請在「Settings → Environments → github-pages」允許 `main` 和 `m0/spike`。

預設分支有這份 workflow 後，可在「Actions → Pages → Run workflow」選擇分支手動執行。也可由含 `spike/web/**` 或 `preview2/**` 變更的 `main` 或 `m0/spike` 推送觸發。部署完成後，可在該次執行的 `github-pages` 環境連結或「Settings → Pages → Visit site」取得網址。網站以 `/work-diary/` 為根路徑。TEST Apps Script 的 `PAGES_ORIGIN` 填該網址的 origin，`PAGES_PATH` 填 `/work-diary/preview/`。Pages 根目錄與驗證前端共用裝置註冊設定。

## 開始量測

1. 確認 TEST 專案的指令碼屬性已填 `API_URL`。用 iPhone Safari 登入部署者的 Google 帳號，開啟 TEST 註冊站並按「發註冊碼」。
2. 十分鐘內點「前往測試網頁註冊」。Pages 會儲存 API 站網址並自動註冊，看到「已註冊」為 true 即完成。若未設定 `API_URL`，可在 Pages 的「S2 設定／註冊」貼上 API 站網址，再按「執行／儲存」。主畫面 App 若有獨立設定，可發一組新碼，再在該 App 的設定區貼上 API 站網址與一次性註冊碼。
3. S5 和 S10／S11 需要先匯入範例。桌機可以用獨立的 TEST 權杖執行下方的 `--seed`。每個工作區只會在 `data.json` 尚未存在時建立。
4. 在每個區塊按「執行」、等結果表出現，再按「複製為 JSON」。S6 用不含私人內容的測試照片。

## 量測項目

| 項目 | 操作 | 通過標準 |
| --- | --- | --- |
| S1 | 關閉 iPhone 的 Wi-Fi、用 4G 開測試頁。「S1／S3 延遲」連跑 20 次 ping。若要量冷啟動，等 TEST 後端閒置後再跑，第一筆是冷啟動候選。 | 暖機 p95 < 3 秒；冷啟動 < 8 秒。 |
| S2 | 在 Safari 及「分享 → 加入主畫面」的 App 各註冊一次。多個 Google 帳號登入時，確認只有部署者能發碼。主畫面 App 閒置 8 天後重開並跑 ping。 | 兩種模式完成註冊或找到可重現的解法，主畫面模式第 8 天仍可驗證權杖。 |
| S3 | 在「S1／S3 延遲」查看每次的 `authMs` 和最大值。該值含 Script Properties 讀取與裝置驗證，距上次使用時間更新超過 12 小時時才包含寫入。鎖等待另計。 | 每次驗權杖耗時 < 100 ms。 |
| S4 | 在「S4 JSON 位元組與讀寫延遲」執行。它在 `system/raw-test.json` 寫入約 1 MiB，再讀回逐位元組比較。另嘗試加 BOM 的同一份 JSON。 | 中英文、emoji、CRLF 與 LF 完全一致，單次寫入和讀取各 < 2 秒。BOM 版本應回 `BAD_REQUEST`，原測試檔的位元組與版本維持原值。 |
| S5 | 在「S5 五個並發請求」執行，最後兩個請求共用 requestId。 | 共成功寫入四筆，兩個重複請求回同一個 ID，重讀筆數與 ID 一致。遇到鎖逾時會顯示 `LOCK_TIMEOUT`，可搭配本機假服務測試確認。 |
| S6 | 在 iPhone 分別拍 12 MP、48 MP 測試照片。選檔可重傳同一張，按「執行上傳」，再從預覽確認方向。 | 方向正確，4G 下每張從壓縮到上傳完成 < 10 秒，同名依序加 `-1` 等後綴。 |
| S7 | 在 S6 按「產生 20 張測試圖」，再到「S7 照片快取」執行比較。接著重開頁面按「僅讀取快取」，也可執行「讀取一張原圖」。 | 20 張縮圖第一次下載並顯示 < 3 秒，從快取讀取並顯示 < 300 ms，重開後 20 張都還在。 |
| S8 | 到「S8 12 張照片報表」按「執行／載入」，等結果顯示 12 張。分別按「列印」及「開新視窗」。 | iOS 列印預覽和新視窗都能看到 12 張照片。 |
| S10 | 下載 TEST 的兩份 JSON，以舊 App 讀取函式與欄位規則驗證。 | 舊 App 讀得到兩份資料，位元組比對遵循 [格式說明](FORMAT.md)。 |
| S11 | 執行下方的 TEST 桌機演練。本機測試另覆蓋 24 小時門檻、維護旗標及失敗時的回復。 | 保留一般及已刪除紀錄參照的照片，孤兒移進垃圾桶，換日期後的紀錄與照片位置一致。 |

重測 S6／S7 前，依 [TEST 部署說明](gas/DEPLOY.md#照片索引) 重建既有照片索引。S6 顯示每張的 `roundTripMs`、日期資料夾解析 `folderMs`、Drive 並行上傳 `uploadMs` 和分片索引 `indexMs`。桌機以 `roundTripMs` < 3 秒為目標，iPhone 4G 仍以壓縮與上傳合計 < 10 秒為準。S7 以四批並行讀取縮圖，結果列出各批的 `indexMs` 和 `fetchMs`，單張讀取失敗時仍儲存其餘成功的圖檔。

S9 週報、S13 觸發器與 S15 Excel 由後續輪次量測。S12 已取消。

## 桌機量測

透過自己的本機終端設定環境變數 `SPIKE_API_URL`、`SPIKE_TOKEN`。請使用 TEST 裝置的權杖。可在註冊後的瀏覽器桌機開發者工具中，從該測試頁的本機儲存空間取得自己的權杖。

```sh
node spike/tools/bench.mjs --seed
node spike/tools/bench.mjs
```

第二個指令跑 S1、S3、S4、S5，將 JSON 印到終端並另存到已忽略的 `spike/results/`。桌機門檻為 S1 熱啟動 p95 < 2 秒、S3 < 100 ms、S4 讀寫各 < 4 秒，加上 S5 五個請求成功且去重正確。超過門檻或 API 回錯會回非零代碼。S4 和 S5 的伺服器 timing 可查看 `driveReadMs`、`driveWriteMs` 和鎖等待；4G 的驗收仍以 iPhone 結果為準。

## 驗證前端自動量測

驗證前端會在裝置上累積量測，再批次寫入 TEST 的 `system/logs/metrics-<YYYYMMDD>.jsonl`。使用上節的兩個環境變數讀回台北當天的數據；可傳入日期讀取指定天。

```sh
node spike/tools/metrics.mjs
node spike/tools/metrics.mjs 2026-12-11
```

各 action 的 p50、p95 與最大值使用往返時間。照片另列每張壓縮與上傳合計。

## S10 舊 App 讀取相容性

使用上述 TEST 環境變數，並把兩個舊 repo 的本機目錄分別設為環境變數 `OLD_PERSONAL_REPO`、`OLD_PRODUCTION_REPO`。

```sh
node spike/tools/bench.mjs --download
node spike/tools/s10-old-app.mjs spike/results/download-XXXXXX/personal.json spike/results/download-XXXXXX/production.json
```

第二個指令請代入下載結果中兩個 `file` 欄位的路徑。下載使用 `readRaw`，比對伺服器與本機的 SHA-256，並在 JSON 中列出位元組數和 SHA-256。每次存到 `spike/results/` 下不同的下載目錄。

相容性腳本唯讀匯入兩個舊 App 的 `backend/lib/store.js`，把各輸入檔複製到 `spike/results/` 的獨立暫存目錄，讓 `loadStore(dataDir)` 讀取其中的 `data.json`。個人資料使用舊版待辦與日誌規則驗證。產線資料使用舊版部分欄位驗證，時間或耗時為空時沿用舊資料的容許規則。結果列出 `loaded`、`validated`、`formatMatch` 和整體 `pass`。

只驗證 TEST 的範例資料。也可以先用本機範例測試讀檔與格式。逐位元組比對採用 [舊版 JSON 格式](FORMAT.md)，原始 seed 範例比對原始範例格式，已寫入的資料比對舊版存檔格式。

```sh
node spike/tools/s10-old-app.mjs spike/gas/fixtures/personal.json spike/gas/fixtures/production.json
```

## S11 TEST 照片清理與換日期

先在獨立 TEST 專案的「專案設定 → 指令碼屬性」設 `ENV=TEST` 與 `ORPHAN_MIN_AGE_MINUTES=0`，並確認 `MAINTENANCE` 未設為 `1`。沿用桌機量測的 TEST 權杖和 API 設定，先執行 `--seed`。

```sh
node spike/tools/bench.mjs --s11
```

每次上傳四份測試 JPEG，包含一張同名重傳，寫入一般紀錄與 `deleted:true` 紀錄。預覽須只列出本次的兩份孤兒照片，寫入掃描會在鎖內再次核對清單。驗證清理後兩筆參照的原圖和縮圖都能讀取，再把一般紀錄的照片搬至隔日，確認紀錄的日期與新舊位置。終端輸出各項檢查的 JSON。測試結束後移除 `ORPHAN_MIN_AGE_MINUTES` 以恢復 24 小時門檻。

本機執行 `npm run verify` 可用假 Google 服務檢查 24 小時門檻、維護旗標及換日期寫入失敗時的回復。推送前可另外執行 `node tools/repo-scan.mjs --history`。
