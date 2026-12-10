# 舊版 JSON 格式

- 兩版的 `backend/lib/store.js` 都在 `saveStore()` 以 `JSON.stringify(payload, null, 2)` 寫成 UTF-8。縮排用兩格、內部換行是 LF，檔首無 BOM，檔尾無換行。物件陣列中的每一筆展開為多行。陣列保持原順序，內部物件依 JavaScript 自身的鍵順序輸出。
- 個人版 `loadStore()` 組成的 meta 先有 `schemaVersion`、`app`，再合併原檔的 meta。`saveStore()` 固定最上層為 `_meta`、`projects`、`todos`、`logs`，代入 schema `1.0`、App 名稱和當下的 ISO UTC `savedAt`。既有 meta 鍵的位置保留，新鍵放在後面。
- 產線版 `loadStore()` 讀取時容許檔首 BOM，先放 `schemaVersion`、`app` 再合併原 meta。`saveStore()` 固定最上層為 `_meta`、`records`、`equipmentMap`，代入 schema `1.2` 和當下的 ISO UTC `exportedAt`，沿用讀入的 `app`。同檔 `nextId()` 取所有紀錄最大 ID 加一。
- Spike 的預設格式化器沿用上述順序與時間戳。既有的額外頂層欄位附在標準欄位後，額外 meta 與紀錄欄位也會保留，符合 R2。
- 兩份舊範例都是 UTF-8、無 BOM、LF，且檔尾有一個 LF。個人範例的 `projects` 在同一行，`todos` 與 `logs` 中每筆物件各佔一行，且 meta 沒有 `savedAt`。產線範例的紀錄本來就展開，schema 仍是 `1.1`，並附固定的 `exportedAt`。測試使用格式化器的 `example: true`，固定保留這些原檔值，逐位元組和兩份未改動的範例複本比較。另一項測試固定時間，驗證預設格式化器的實際存檔規則。
- 產線版 `backend/server.js` 的 `safeFilename()` 將不支援的字元換成底線，收合連續的點。它的 `upload` → `multer.diskStorage` → `filename()` 在副檔名前補 `-1`、`-2`。Spike 在鎖內同時檢查原圖與縮圖，並限制為 JPEG 檔名。
- 產線版 `backend/lib/photos.js` 的 `isPhotoReferenced()` 以日期加檔名查找所有紀錄。Spike 沿用這個參照規則，依 R5 改用 Drive 建立時間與 24 小時門檻。
