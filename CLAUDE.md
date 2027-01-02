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
   書籤檢查 Firefox（電腦 1.0.42 起）：判斷 Firefox 開著用設定檔 parent.lock 是否被鎖＋主程式（不算 --backgroundtask 背景更新等背景工作）；殘留的 places.sqlite-wal 照 SQLite WAL 格式套回再讀寫，寫回後刪掉 -wal、-shm。
   電腦 1.0.43 起（作者要的）：刪除、修改、整理 Firefox 書籤前直接把 Firefox 全部關掉（包含背景）：taskkill 先正常關、8 秒沒關掉再強制，關不掉才顯示請手動關。Chrome 照舊請使用者先關。
   投影用內附 adb 與 scrcpy-server 2.7（Apache 2.0），只看畫面不控制。
   書籤空資料夾（電腦 1.0.47（surgeNative 17））：作者問「整理後為啥不刪除空資料夾」後說「改」。lib/bookmarks.js 共用 chromePrune／ffPrune：整理時空資料夾一律刪（沒有要歸類的網站也照刪），Firefox 只剩分隔線也算空，Chrome 不再因資料夾名稱等於網站名而保留（只保留這次歸類用的資料夾）；刪除書籤後，因此變空的資料夾（含往上一層層變空的）也一起刪。最上層書籤列／其他書籤、Firefox 系統資料夾與標籤不動。
4. 兩端互讀規格相同：手機 8686、電腦 8688、搜尋 UDP 8689；每次開啟產生 6 位數配對碼，只放記憶體，不寫進任何地方。
5. 不在手機或電腦存使用者資料（檢視、排序偏好也只放記憶體）。唯一例外是 Google 雲端硬碟登入狀態（使用者同意）：
   電腦版加密存在 userData/gdrive.bin（Electron safeStorage），手機版由 Android 的 Google 服務保管，Surge 不另外存。
   第二個例外是「私密」的聊天與檔案紀錄（使用者 2026/12/29 同意）：存在各自裝置的 IndexedDB（surge-private），收到的檔案存 下載/Surge；
   設定可選「斷線後刪除」或「清除全部紀錄」。配對站不存任何對話或檔案。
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
13. 私密（2026/12/29 起，電腦 1.0.34、手機 1.0.18）：手機、電腦 Surge 互通聊天與傳檔。
   畫面與邏輯 shared/assets/www/private.js、private.css；自動防護 private-mod.js（只用本機關鍵字與 vendor/nsfw 圖片模型，不連 AI）。
   配對站 server/（Cloudflare Worker + Durable Object，wss://surge-private.bearbaby2025.workers.dev/ws），推 server/ 會由 .github/workflows/server.yml 自動部署並檢查，
   用 GitHub secret CLOUDFLARE_API_TOKEN、CLOUDFLARE_ACCOUNT_ID。配對站只記好友、群組、邀請、停用名單（裝置識別碼雜湊），訊息只轉送不留存。
   私密碼 7 位數一次有效 10 分鐘；作者私密碼固定 1314520，要用作者綁定碼綁到作者裝置（綁定碼只給作者，不放程式庫，wrangler.toml 只放雜湊）。
   自動防護（廣告、辱罵、色情、股票、投資、詐騙）作者規定「有出現就封鎖」：任何一個字眼出現就踢出並停用對方整台裝置的私密功能（不是整個 Surge），沒有解除鈕。
   自動防護是內建、一律開啟（電腦 1.0.36、手機 1.0.20 起拿掉設定裡的開關，作者規定使用者不能選）。
   投影停不停用看私密頁「我的狀態」（電腦 1.0.37、手機 1.0.21 起，聊天室的斷線開關拿掉）：在線＝可私密連接、投影停用；離線＝私密全部斷開、只能自己投影。剛裝好還沒取暱稱時算離線，取完暱稱自動在線；Surge 一開就在背景載入私密套用狀態。
   大檔案傳送（電腦 1.0.38、手機 1.0.22 起）：連線中途斷掉（網路切換、配對站重連、直連失敗）不算失敗，自動重新連線（直連不行改配對站轉送），問對方收到哪裡再接著傳，連續 2 分鐘接不上才失敗；接收端斷線保留已收部分 90 秒等續傳。失敗訊息照實顯示原因（對方離線、對方切換離線、讀取檔案失敗、存檔失敗、檔案不完整等），不再一律寫「對方離線」。
   需要解除時用 worker secret ADMIN_KEY 呼叫 /admin/unban（沒設就不能用）。
   同一次選取的多個檔案合成一則相簿泡泡（全部接收／挑選／拒絕）；聊天室右上「相簿／檔案」依日期分組，可多選複製、搬移。
   暱稱（電腦 1.0.35、手機 1.0.19 起）：第一次進私密要先取暱稱（最多 12 字，不能用防護字眼），好友、群組、邀請都只顯示暱稱，不送裝置名稱；設定可改，改了配對站即時通知好友。
   電腦端可把檔案、圖片直接拖進聊天室傳送（一次多個＝同一批），沒有路徑的圖檔（從瀏覽器等拖來）先存一份到 下載/Surge 再傳；拖文字或網址放進輸入框。
   私密連接中投影停用。手機橋接 pvDevice／pvSave／pvClose／pvRemove／pvMail，電腦 pv:* 在 desktop/main.js、desktop/lib/private.js。
   語音通話（試用）（電腦 1.0.54（surgeNative 20）、手機 1.0.28（NATIVE 7）起，作者要的「直接連線」「不用cloudflare」「這次的語音功能 為試用」）：聊天室右上的電話鈕，只有一對一，shared/assets/www/private-call.js。聲音兩台直接連（WebRTC，STUN 只用 Google，不開 TURN／Cloudflare 轉送），配對站只傳響鈴、接聽等訊號，server/ 沒改。不錄音，只在聊天室記一行通話時間。沒通會再試兩次，還是不行就顯示「這個網路打不通，請其中一邊改用 Wi-Fi 再試」。兩邊都要開著 Surge、在線、新版。手機 CallService.java（麥克風前景服務、聽筒／擴音／耳機、靠近耳朵關螢幕），麥克風權限在 MainActivity 的 onPermissionRequest。沒有視訊、沒有推播響鈴。
   好友名單右邊的⋯（同版，作者要的）：刪除好友（之後可再加回）、封鎖（對方再邀請也收不到，對方不會知道；沒有解除鈕）。用配對站原有的 unfriend、block。這台的聊天紀錄不刪。
14. 問題檔案防護（2026/12/30 起，電腦 1.0.40（surgeNative 12）、手機 1.0.23）：偵測、阻擋、清除釣魚壓縮檔、偽裝檔、木馬、遠端控制與被偷開的通訊埠。
   規則共用 shared/assets/www/guard-rules.js（LINE 木馬三個藏匿點、假稅務審查／稽查名單／「請電腦查閱」檔名、雙副檔名、Rainmeter DLL 側載、壓縮檔裡的 .img/.exe/.dll 等）；
   電腦端 desktop/lib/guard.js：深度檢查排程、開機啟動、服務、WMI、程序、對外連線、開放的通訊埠、防火牆開放規則、遠端控制（木馬、AnyDesk 等、遠端桌面／協助／WinRM）、
   暫存／ProgramData／AppData 近期與隱藏檔；有效數位簽章的不列。即時阻擋：監看 下載、桌面、文件 與木馬藏匿點，確定危險的直接隔離（userData/guard/quarantine）。
   隔離、刪除、還原都在「防護」頁；關閉通訊埠用防火牆封鎖規則、遠端服務改成停用，都可還原；Surge 自己的程式與只聽本機的不列。
   手機端（優化頁「問題檔案防護」）：檢查壓縮檔、安裝檔、下載、文件、LINE 收到的檔案（含 zip 內容）與遠端控制 App；開啟 Surge 自動檢查，確定危險的移到 內部儲存/.SurgeQuarantine。
   手機看不到其他 App 的通訊埠，也不能在背景監看（要開 Surge 才檢查）。
   誤判修正（電腦 1.0.41（surgeNative 13）、手機 1.0.24）：作者說「讓你偵測 沒讓你亂偵測」「連自己弄得都可疑」。捷徑、腳本、光碟映像不再只因類型和位置列可疑；
   資安署「壓縮檔可能夾帶 .exe/.dll/.js/.bat/.lnk」只在檔名同時像假通知（稅務審查、稽查名單、請電腦查閱等）才算；拿掉「程式＋DLL＋bin 放一起」（Electron 程式都長這樣）；
   用熊寶程式碼簽章（指紋 DB2CE01B…582E）簽的程式視同已簽章，不列。
   手機深度檢查（手機 1.0.25，Updater.NATIVE 4，作者說「查驗的那個 手機也要」＝防護的立即深度檢查）：橋接 guardApps 回傳已安裝 App 的安裝來源、是否同簽章、有無桌面圖示、讀簡訊權限，
   以及開著無障礙、通知讀取、裝置管理員的 App；phone.js 判斷：冒充官方 App（名字像 LINE／Google／系統更新等但不是商店安裝、套件名不對）、木馬特徵（非商店安裝＋無障礙＋藏圖示／裝置管理員／讀簡訊）為危險；
   遠端控制 App、非商店安裝卻開無障礙或裝置管理員為可疑。商店安裝且沒特徵的、與 Surge 同簽章（熊寶自己的 App）不列。可移除 App、開無障礙／安全性設定。
   通訊埠真正關閉（電腦 1.0.46（surgeNative 16））：作者問「通訊埠都封鎖關掉了 為啥還是開?」並說「既然都顯示高風險」要關。高風險通訊埠按關閉＝防火牆封鎖＋停用開這個通訊埠的服務（21 ftpsvc、23 TlntSvr、139/445 LanmanServer、3389 TermService、5985/5986 WinRM，其他用監聽程序 PID 對應服務），139 另關閉各網卡 NetBIOS；服務還在跑就算失敗。還原時恢復原本啟動類型與 NetBIOS。掃描會讀隔離紀錄，已封鎖的通訊埠顯示「已封鎖」，服務還在跑才再列出。
   手機最深度檢查（手機 1.0.26（NATIVE 5））：作者要「最深度 最廣 最齊全」。立即深度檢查改用 Java GuardScan（guardFiles）：走遍內部儲存＋SD 卡每個資料夾（含隱藏資料夾，Android/data、obb 系統不給讀），每個檔案讀檔頭核對真實格式（MZ、APK、ELF、DEX 配上不符的副檔名＝偽裝），ZIP 用 ZipFile、RAR4／RAR5 自己解析檔頭讀裡面檔名（7z 檔名被壓縮看不到），安裝檔用 getPackageArchiveInfo 分析套件、標籤、讀簡訊、覆蓋畫面、無障礙服務、裝置管理員、簽章；只回傳候選檔，照片影音檔頭相符的只計數。App 全部列入（含系統內建，內建只查更新過的遠端控制），新增隱藏圖示＋木馬型權限、宣告無障礙＋簡訊／裝置管理員規則。畫面顯示「這次檢查」數量與沒檢查到的部分（沒有所有檔案存取權時不顯示沒有問題）。開啟 Surge 的自動檢查仍是快速版。
15. PDF 工具（電腦 1.0.48（surgeNative 18）、手機 1.0.27（NATIVE 6）起，作者要的 14 項）：合併、拆分、刪除／重排頁面、壓縮、旋轉頁面、加頁碼、加水印、PDF 轉圖片、圖片轉 PDF、加密、解密、填表單、提取文字、快速列印。
   入口：手機「檔案管理」的「PDF 工具」、電腦「PDF 工具」分頁。畫面與邏輯兩端共用 shared/assets/www/pdftools.js、pdftools.css，平台差異由 SPdf.init 的 H 提供；程式庫在 vendor/pdf（PDF.js 4.10.38、@cantoo/pdf-lib 2.11.1、@cantoo/fontkit），寫進 PDF 的中文用 fonts/huninn-full.ttf（只嵌用到的字）。
   全部在本機處理不上傳；做好的存新檔在原檔旁邊，同名加 (1)，不改原檔；選項、密碼只放記憶體。
   紙張預設 A4，另有 A3、A5、B4、B5（JIS）、Letter、Legal、4×6 相片、同圖片大小（只有圖片轉 PDF）、自訂尺寸。
   快速列印：預設印表機是名稱含 L5190 的那台，沒有才用系統預設；紙張大小（預設 A4）、列印範圍（全部或 1-3,5）、份數、彩色／黑白、單面／雙面。每頁先畫成 300 dpi 整張紙（四周留 3.4 mm）再送，份數由 Surge 展開成頁序。
   Epson L5190：最大 Legal，選它時沒有 A3、B4；沒有自動雙面，雙面是先印單數頁、提示翻面再印雙數頁。
   手機列印 Ipp.java（純 Java 的 IPP 用戶端，直接連印表機 631 埠，送 PWG Raster／URF／JPEG）＋ PdfHost.java（_ipp._tcp 尋找印表機、存檔、Android 系統列印）；找不到時可輸入網路位址，或用「Android 系統列印」。電腦列印 desktop/lib/print.js（已安裝的印表機，隱藏視窗靜默列印；紙張與雙面能力問 System.Drawing.Printing）。
   GitHub 單檔上限 100 MB（104857600 位元組），電腦安裝檔要放 download 所以不能超過：package.json 的 electronLanguages 只留 zh-TW、en-US（1.0.48 起）。
   電腦 1.0.49（surgeNative 維持 18；手機 1.0.27 用線上更新拿到同一份畫面）：開著的 PDF 可從畫面移除（電腦標題列「移除檔案」、手機檔案列的 ✕，只從畫面拿掉不動原檔）；PDF 轉圖片直接存在原檔同一個資料夾（檔名_頁數），不再另建「_圖片」資料夾，拆分照舊放「_拆分」資料夾。
   安裝程式（電腦 1.0.49，電腦版與外出版）：安裝、更新、解除安裝前自動關掉從安裝資料夾執行的程式（Surge 自己、附的 adb），desktop/build/stop-surge.ps1＋installer.nsh 的 customCheckAppRunning；只認安裝資料夾路徑，Surge 桌面、別的軟體的 adb 不動；用系統管理員開的會跳一次 Windows 權限確認。electron-builder 的「無法關閉」訊息在舊版解除失敗（資料夾裡有檔案被占用）時也會跳，不一定是程式開著。
   第一次安裝時安裝程式偶爾直接當掉（0xC0000005，electron-builder 範本的問題）：desktop/scripts/fix-nsis.js 在 npm run dist 時先修範本（做法同 Surge 桌面），升級 electron-builder 時要重看。
   安裝程式（電腦 1.0.50，電腦版與外出版）：先跑舊版的解除安裝，失敗兩次就由 desktop/build/clear-old.ps1 清掉舊版檔案再裝新版，不再跳「無法關閉」。檔案被別的程式鎖死才停下來，寫出程式名稱與檔名，關掉按「重試」續裝，按「取消」舊版原樣保留。接點在 desktop/scripts/fix-nsis.js（改 electron-builder 範本 installUtil.nsh）。
   Word 轉 PDF、Word 轉圖片（電腦 1.0.51（surgeNative 19），電腦版與外出版，作者要的「word 不開檔案情況下轉」「納入 PDF 分頁內」）：desktop/lib/word.js 用 PowerShell 叫這台電腦的 Word 在背景轉（不顯示視窗、不執行巨集、用暫存複本不動原檔），轉圖片是先轉 PDF 再用 PDF.js 畫；可一次多個，存在原檔旁邊，同名加 (1)。沒裝 Word 就顯示無法轉。手機沒有這兩項（SPdf.init 有給 word 才加進 TOOLS）。
   電腦 1.0.52（surgeNative 維持 19，1.0.51 用線上更新也拿得到；作者要的）：快速列印、提取文字可以直接選或拖 Word 檔（先用 word.js 轉成 PDF 再走原本流程，手機沒有）；預覽區右下角加「縮小、恢復、放大」，放大後滑鼠拖著看（這時拖動是移動畫面，調整順序用箭頭，按恢復後才能拖動排序），兩端共用。合併、Word 轉檔的檔案清單沒有預覽所以沒有這三個鈕。
   圖片壓縮／放大（同 1.0.52，兩端共用，作者要的「圖片大小壓縮功能 一樣放在PDF工具」「壓縮、放大」「放大須確保 解析度」）：壓縮存 JPG（有透明存 WebP），可選畫質與尺寸，沒有變小就不存；放大 2／4 倍用本機模型 vendor/sr（Real-ESRGAN realesr-general-x4v3，TensorFlow.js WebGL，在 Worker 裡跑，不跟 nsfw 的 TensorFlow 共用），不可改回只拉大的作法。輸出上限手機 4 千萬、電腦 1.2 億像素。新檔「_壓縮」「_放大N倍」存在原圖旁邊。
   電腦 1.0.53（surgeNative 維持 19，兩端都由線上更新拿到；作者要的「改成進度條」）：圖片壓縮／放大改在背景做，右下角（手機在最上方）一條進度條，顯示檔名、百分比、約剩時間、停止，不擋畫面，換工具換分頁照常做；一次做一件，其他排隊（pdftools.js 的 addJob／nextJob）。只有這一項是背景，其他工具照舊。
   手機選檔案畫面（手機 1.0.27 線上更新；作者說「中間太小」）：PDF 工具選 PDF／圖片與系統選檔時（來源 picking:true），已選、全選、取消多選、選取收成最下面一列，不顯示用不到的新增資料夾、複製、搬移、改名、刪除，中間留給檔案；一般檔案管理照舊。
