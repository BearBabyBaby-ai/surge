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
3. 電腦端（desktop/，Electron）：檔案總管（含上傳雲端：複製到 Google 雲端硬碟電腦版的同步資料夾）、檔案分析（方塊圖）、手機（USB／同網路連線、投影、檔案共用、讓手機讀取這台電腦、清除手機全部 App 暫存）。
   投影用內附 adb 與 scrcpy-server 2.7（Apache 2.0），只看畫面不控制。
4. 兩端互讀規格相同：手機 8686、電腦 8688、搜尋 UDP 8689；每次開啟產生 6 位數配對碼，只放記憶體，不寫進任何地方。
5. 不在手機或電腦存使用者資料（檢視、排序偏好也只放記憶體）。
6. 推送 GitHub 不需要金鑰，修改後直接推 main。GitHub Actions 自動建置：
   手機 surge-unsigned.apk → 發佈標籤 native-build；電腦 surge-setup.exe → 發佈標籤 desktop-build。
7. 交付命名：Surge_手機版_版本號.apk、Surge_電腦版_版本號.exe。版本號在 android/app/build.gradle 與 desktop/package.json，改到哪一邊就升哪一邊。
8. 數位簽章（在 GitHub 以外完成，簽章檔不可上傳 GitHub、不可修改原檔）：
   APK 用 key 資料夾 signing.keystore；電腦安裝檔用 熊寶_程式碼簽章.pfx（osslsigncode sign -h sha256，verify 簽章者為「熊寶」）。
   密碼見 key 資料夾說明檔，不寫進程式庫。
9. 每次修改前先在雲端「更新記錄」資料夾留修改前備份，改完更新總表與更新紀錄。
