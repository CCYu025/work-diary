# M0 spike A 輪

這套量測用獨立的 TEST Apps Script、空的 TEST 雲端硬碟根資料夾，以及兩份舊 App 的虛構範例。先完成 [TEST 部署](gas/DEPLOY.md)，再把 `spike/web/` 的內容放到對應的 Pages 路徑。此輪的前端直接使用原生 ES modules。

## 開始量測

1. 用 iPhone Safari 打開 Pages 測試頁。在「S2 設定／註冊」貼上 API 站網址，按「執行／儲存」。
2. 用部署者的 Google 帳號開啟 TEST 註冊站，按「發註冊碼」，十分鐘內點「前往測試網頁註冊」。看到「已註冊」為 true 即完成。主畫面 App 可以在自己的設定區貼上 API 網址與一次性註冊碼。Safari 與主畫面 App 可能各自保存設定，因此請各發一次新碼。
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
| S10 | 執行本機驗證，確認兩份範例的逐位元組測試。從 TEST Drive 取回兩份範例資料，放入各舊 App 的隔離測試資料夾複本，以舊 App 開啟。產線可先跑一次 S5，檢查實際格式化後的檔案。 | 兩個舊 App 都能讀取。位元組比對遵循 [格式說明](FORMAT.md)。 |
| S11 | 由 TEST 操作者依下節演練，也可先用本機假服務驗證時間與故障情境。 | 保留被任何紀錄參照的照片（含回收桶）、保留未滿 24 小時的照片、其他候選可進垃圾桶、維護時暫停，每次有紀錄；換日期失敗會把已搬的照片搬回。 |

S9 週報、S13 觸發器與 S15 Excel 由後續輪次量測。S12 已取消。

## 桌機量測

透過自己的本機終端設定環境變數 `SPIKE_API_URL`、`SPIKE_TOKEN`。請使用 TEST 裝置的權杖。可在註冊後的瀏覽器桌機開發者工具中，從該測試頁的本機儲存空間取得自己的權杖。

```sh
node spike/tools/bench.mjs --seed
node spike/tools/bench.mjs
```

第二個指令跑 S1、S3、S4、S5，將 JSON 印到終端並另存到已忽略的 `spike/results/`。桌機門檻為 S1 熱啟動 p95 < 2 秒、S3 < 100 ms、S4 讀寫各 < 4 秒，加上 S5 五個請求成功且去重正確。超過門檻或 API 回錯會回非零代碼。S4 和 S5 的伺服器 timing 可查看 `driveReadMs`、`driveWriteMs` 和鎖等待；4G 的驗收仍以 iPhone 結果為準。

## S11 TEST API 演練

用上述環境變數在專案根目錄開 `node`，再輸入以下程式。它會經過相同的 POST 驗證。

```js
const { createApi, checked } = await import('./spike/web/lib.mjs')
const call = createApi(process.env.SPIKE_API_URL, process.env.SPIKE_TOKEN)
const scan = dryRun => call({ action: 'orphanScan', dryRun }).then(checked)
```

- 先匯入產線範例，從 S6 上傳 TEST 照片。挑其中一張，以 `appendTestRecord` 寫入測試參照。POST 欄位為 `workspace: 'production'`、新的 `requestId`，以及 `payload: { date, photos: [name], deleted: true }`，其中 `date` 與 `name` 為上傳回應的值。另一張保留無參照。
- 立即執行 `await scan(true)`，兩張都不應列出。等它們超過 24 小時後加傳一張新照片，再執行 `await scan(true)`，應只列出舊的無參照照片。開啟 `MAINTENANCE=1` 後執行 `await scan(false)`，應回報維護中。關掉旗標，先確認預覽，再執行 `await scan(false)` 並確認垃圾桶及 `system/logs/`。唯讀預覽的摘要可在 Apps Script 執行記錄查看。
- 用 `moveDate` 送出 `fromDate`、`toDate`、`name`，移動只有一張照片的測試紀錄。以 `getPhotos` 和 `readRaw` 核對新位置與資料日期。若同一筆紀錄還有別的照片，會回 `CONFLICT`。本機測試模擬資料寫入失敗，確認原圖與縮圖都搬回。
- 本機執行 `npm run verify` 也會用假 Google 服務檢查註冊、時效、去重、檔案操作、資料寫入失敗及維護旗標。推送前可另外執行 `node tools/repo-scan.mjs --history`。
