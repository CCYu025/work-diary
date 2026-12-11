# M0 TEST Apps Script 部署

在 Google 雲端硬碟新建空的 TEST 根資料夾，另外建一個獨立的 TEST Apps Script 專案。兩個 TEST 網頁部署使用同一個 Apps Script 專案，共用指令碼屬性和鎖。

1. 在 `spike/gas/` 內，把 `.clasp.json.example` 複製成 `.clasp.json`，填入 TEST 專案的 Script ID。`.claspignore` 只允許上傳 manifest 和 Apps Script 後端程式。
2. 在 Apps Script 的「專案設定 → 指令碼屬性」填入下表設定。
3. 在 `appsscript.json` 保持 `webapp.executeAs` 為 `USER_DEPLOYING`，先設 `webapp.access` 為 `MYSELF`。從此目錄執行 `clasp push`，在 Apps Script 編輯器選 `initializeTest` 並執行一次，依 Google 提示用部署者帳號授權 Drive 與帳號信箱存取。確認空的工作區資料夾已建立。
4. 執行 `clasp version "M0 TEST 註冊站"`，記下版本號。以 `clasp deploy --versionNumber <VERSION> --description "M0 TEST 註冊站"` 建立一個新部署，記下它的執行網址。
5. 把 `webapp.access` 改為 `ANYONE_ANONYMOUS`，再執行 `clasp push` 和 `clasp version "M0 TEST API 站"`。以新版本號執行 `clasp deploy --versionNumber <VERSION> --description "M0 TEST API 站"`。用新的部署記錄，保留前一個部署和版本。確認兩個部署的存取設定各自正確。
6. 把 API 站的 `/exec` 網址填入 TEST 專案的 `API_URL` 指令碼屬性，再開註冊站發碼。註冊站會用 `Session` 核對目前帳號和部署者帳號，每次發碼會替換前一個未使用的碼。取得一次性碼後，依 [量測說明](../README.md) 註冊和匯入虛構範例。

| 指令碼屬性 | 值 |
| --- | --- |
| `ROOT_FOLDER_ID` | 空的 TEST 根資料夾 ID |
| `PAGES_ORIGIN` | GitHub Pages 的 HTTPS origin，比如 `https://example.github.io` |
| `PAGES_PATH` | 驗證前端使用 `/work-diary/preview/` |
| `API_URL` | TEST API 站的 HTTPS `/exec` 網址。選填，設定後註冊連結會帶入此網址並在 Pages 自動註冊。 |
| `ENV` | 使用 `TEST` 啟用驗證前端與自動量測 API |
| `MAINTENANCE` | 可選，設定為 `1` 時暫停孤兒清理 |
| `ENROLL_CODES` | 由程式管理，包含一次性註冊碼的雜湊與期限 |

DriveApp 需要 Drive scope 才能寫入指定資料夾、搬動檔案和使用垃圾桶。信箱 scope 用於核對註冊站的操作者。指令碼屬性沒有額外 scope。部署瀏覽器與桌機腳本都使用獨立的 TEST 裝置權杖。

因為 ContentService 回應會轉址，前端允許連線到 Apps Script 的兩個網域。判斷請求結果請看 JSON 的 `ok` 和 `error.code`。例如 `CONFLICT` 是應用層的 409 等價。

## 已部署第一版的 TEST 更新方式

1. 暫停跑 bench 和前端操作，避免舊版在切換過程中寫入。沿用原 TEST 專案與根資料夾。
2. 上傳修正版程式後，在 Apps Script 編輯器用部署者帳號執行一次 `initializeTest`。它會匯入舊有權杖雜湊與 7 天內的去重結果。如有舊版中斷的寫入，會先對照資料版本復原。完成後可沿用目前的 TEST 權杖與範例資料。
3. 分別更新原有的註冊站和 API 站部署至對應 access 的新版本，再重跑 bench。舊 Drive 狀態檔會留在原處，既有註冊與去重改用 Script Properties。

裝置每次都以 `DEV_` 記錄驗證。唯讀請求超過 12 小時才更新獨立的 `SEEN_` 使用時間，在下一次該裝置發送 Drive 寫入時合併回 `DEV_`。五分鐘快取只保存使用時間，撤銷時清除。

## 驗證前端更新 TEST

暫停 TEST 寫入，保留既有根資料夾、`PAGES_ORIGIN`、`API_URL` 與部署網址，將 `ENV` 設成 `TEST`，`PAGES_PATH` 改成 `/work-diary/preview/`。上傳這次後端程式後，以各自的 access 設定建立新版本並更新兩個既有部署。已完成照片索引版部署的專案可沿用授權、權杖與範例資料。這次更新沿用原有的 OAuth scope，已初始化的 TEST 專案可直接更新版本。

先確認 Pages 能載入驗證前端，再從註冊站發新碼驗證入口。若既有 TEST 的照片還沒建索引，先依下節重建。

## 照片索引

更新 TEST API 站後，以部署者帳號重新授權新增的外部要求權限。照片上傳與下載皆透過 Apps Script 呼叫 Drive API v3。若 Drive API 尚未啟用，請為 Apps Script 專案啟用。使用預設 Cloud 專案時，可在 Apps Script 的「服務」加入 Drive API。

使用 README 的 TEST 環境變數，在專案根目錄執行下列指令，把既有原圖和縮圖建入 `system/photo-index/<YYYYMM>.json` 的月份分片。所有分片寫入成功後，程式會把舊的 `system/photo-index.json` 移到垃圾桶。

```sh
node --input-type=module -e "import { createApi, checked } from './spike/web/lib.mjs'; console.log(checked(await createApi(process.env.SPIKE_API_URL, process.env.SPIKE_TOKEN)({ action: 'rebuildPhotoIndex' })))"
```

如在 Drive 介面手動搬動、改名或替換照片或資料夾，請先暫停 TEST 請求，清除相關的 `ID_` 指令碼屬性，再執行 `rebuildPhotoIndex`，完成後恢復量測。
