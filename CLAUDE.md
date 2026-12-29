# Surge 接手說明

先讀雲端「熊熊綜合系統」資料夾的〈各系統總表 版本 進度 規格 命名〉：
https://docs.google.com/document/d/17N-Wezr-6sV7zQcbIITkZcsy1E88XdRBzcF-VAFZckE
所有規則（修改前備份、更新總表與更新紀錄、配色、命名、簽章）以總表為準。

1. 系統：Surge，手機 APK 與電腦程式同一套。角色是 SURGE（棕色毛絨熊），不是熊寶，不可混用。
2. 手機端（android/，畫面在 android/app/src/main/assets/www 與 shared/assets/www）：
   優化（一鍵加速、清除暫存但保留登入帳號、大型與重複檔案、刪除修改新增）、
   檔案管理（容量、九類 3x3、上傳、QR Code、快速拍照記錄、最近檔案、移除 App、讀取電腦檔案、讓電腦讀取手機）。
   檔案清單共用 shared/assets/www/explorer.js：八種檢視、排序、上一層、搜尋這裡的檔案、多選批次。
   返回用手機返回鍵（MainActivity → window.surgeBack）。套件名稱 io.github.bearbabybaby_ai.surge。
3. 電腦端（desktop/，Electron）：檔案總管、檔案分析（方塊圖，可分析本機與 Google 雲端硬碟，右鍵選單、多選、上傳雲端、移到雲端）、手機（USB／同網路連線、投影、檔案共用、讓手機讀取這台電腦、清除手機全部 App 暫存）。
   書籤檢查（Chrome、Firefox 書籤的危險、失效、異常、重複）；應用程式移除（desktop/lib/apps.js：列出已安裝程式與市集 App → 執行它自己的解除安裝 → 找殘留資料夾、捷徑、登錄、排程 → 檔案丟資源回收筒、登錄先備份到 userData/app-removal-backups）。
   投影用內附 adb 與 scrcpy-server 2.7（Apache 2.0），只看畫面不控制。
4. 兩端互讀規格相同：手機 8686、電腦 8688、搜尋 UDP 8689；每次開啟產生 6 位數配對碼，只放記憶體，不寫進任何地方。
5. 不在手機或電腦存使用者資料（檢視、排序偏好也只放記憶體）。唯一例外是 Google 雲端硬碟登入狀態（使用者同意）：
   電腦版加密存在 userData/gdrive.bin（Electron safeStorage），手機版由 Android 的 Google 服務保管，Surge 不另外存。
10. Google 雲端硬碟（使用者用自己的 Google 帳號登入，只讀寫他自己的雲端硬碟，不預設任何資料夾，上傳時自己選）：
   Google Cloud 專案 bearbaby-2026，同意畫面已發布（外部）。電腦版用「Surge 電腦版」桌面用戶端（desktop/lib/gdrive.js，PKCE＋本機回呼）；
   手機版用「Surge 手機版」Android 用戶端（套件名稱＋簽章 SHA-1 DD:1A:05:FA:A2:A2:25:67:11:6C:F4:64:4D:68:61:81:61:86:0A:AD，GDrive.java）。
   兩端共用 shared/assets/www/gdrive.js（瀏覽、分析、刪除到垃圾桶、新增資料夾、搬移）與 treemap.js。
   首頁與隱私權政策在 docs/（GitHub Pages：bearbabybaby-ai.github.io/surge/）。
6. 推送 GitHub 不需要金鑰，修改後直接推 main。GitHub Actions 自動建置：
   手機 surge-unsigned.apk → 發佈標籤 native-build；電腦 surge-setup.exe → 發佈標籤 desktop-build。
7. 交付命名：Surge_手機版_版本號.apk、Surge_電腦版_版本號.exe。版本號在 android/app/build.gradle 與 desktop/package.json，改到哪一邊就升哪一邊。
8. 數位簽章（在 GitHub 以外完成，簽章檔不可上傳 GitHub、不可修改原檔）：
   APK 用 key 資料夾 signing.keystore；電腦安裝檔用 熊寶_程式碼簽章.pfx（osslsigncode sign -h sha256，verify 簽章者為「熊寶」）。
   密碼見 key 資料夾說明檔，不寫進程式庫。
9. 每次修改前先在雲端「更新記錄」資料夾留修改前備份，改完更新總表與更新紀錄。
11. 線上更新（2026/12/28 起，電腦 1.0.23、手機 1.0.13 開始有）：App 開啟後讀 update/web.json，只換畫面與功能邏輯的程式檔
   （電腦 desktop/renderer、shared/assets/www；手機 assets/www、shared/assets/www），下載後逐檔核對 SHA-256 才換上，使用者按「立即套用」或下次開啟生效。
   更新檔只放在程式自己的資料夾（電腦 userData/web-update、手機 App 內部 files/web-update），不是使用者資料；重裝不同版本的安裝檔時自動清掉。
   每次改完畫面檔都要執行 node scripts/update-manifest.js 產生 update/web.json 一起推上去。
   底層有改（電腦 main.js、lib、preload；手機 Java、AndroidManifest）時，先把 desktop/package.json 的 surgeNative、Updater.java 的 NATIVE 加一，
   舊安裝檔就不會套用新畫面檔，要重下安裝檔。

12. 新版安裝檔自動更新（2026/12/29 起，電腦 1.0.33、手機 1.0.17 開始有）：底層改了、線上更新換不了時，App 開啟後讀 update/installer.json，
   有比自己新的版本就背景下載 download 資料夾裡的安裝檔，逐檔核對 SHA-256 與大小。電腦端下載到 userData/installer-update，使用者按「立即安裝」或關掉 Surge 時
   用 /S --updated 安裝到原位置（立即安裝加 --force-run 裝完重開）；手機端下載到 App 暫存資料夾，跳出 Android 安裝畫面（使用者要按「安裝」，第一次要允許 Surge 安裝應用程式）。
   每次把簽章好的安裝檔放進 download 後，一定要執行 node scripts/installer-manifest.js 產生 update/installer.json 一起推上去，
   否則使用者收不到新版。手機 APK 交付時 build.gradle 的 versionName 要跟檔名版本一樣（versionCode 由它對應）。
