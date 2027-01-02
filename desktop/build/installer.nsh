; 解除安裝時：先停掉 Surge 自己帶的 adb，最後把空掉的安裝資料夾也刪掉
; 安裝或更新完成：安裝程式結束後把下載的安裝檔刪掉

; 安裝、更新、解除安裝前：自動關掉從 Surge 安裝資料夾執行的程式（Surge 自己和附的 adb；用系統管理員開的會跳一次 Windows 權限確認），不然檔案被占用會一直跳「無法關閉」
; 只認安裝資料夾裡的，別的程式（Surge 桌面、其他軟體的 adb）不動
!macro surgeStop
  InitPluginsDir
  File "/oname=$PLUGINSDIR\stop-surge.ps1" "${BUILD_RESOURCES_DIR}\stop-surge.ps1"
  Push $0
  Push $1
  ReadRegStr $0 HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
  ReadRegStr $1 HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation
  System::Call 'kernel32::SetEnvironmentVariable(t "SURGE_DIR1", t "$INSTDIR")'
  System::Call 'kernel32::SetEnvironmentVariable(t "SURGE_DIR2", t r0)'
  System::Call 'kernel32::SetEnvironmentVariable(t "SURGE_DIR3", t r1)'
  StrCpy $0 "-Ui"
  ${if} ${Silent}
    StrCpy $0 ""
  ${endIf}
  nsExec::Exec `powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\stop-surge.ps1" -Exe "${APP_EXECUTABLE_FILENAME}" $0`
  Pop $0
  StrCpy $R0 $0
  Pop $1
  Pop $0
!macroend

!macro customCheckAppRunning
  ${if} ${isUpdated}
    Sleep 1300 ; 自動更新時 Surge 正在自己結束，先等它
  ${endIf}
  StrCpy $R1 0
  ${do}
    !insertmacro surgeStop
    ${if} $R0 == 0
      ${break}
    ${endIf}
    ${if} $R0 != 3
      ; PowerShell 不能用時改用 taskkill
      nsExec::Exec `"$SYSDIR\cmd.exe" /c taskkill /f /im "${APP_EXECUTABLE_FILENAME}" /fi "USERNAME eq %USERNAME%"`
      Pop $R0
      Sleep 1500
      ${break}
    ${endIf}
    IntOp $R1 $R1 + 1
    ${if} $R1 > 1
      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(appCannotBeClosed)" /SD IDCANCEL IDRETRY +2
      Quit
    ${endIf}
  ${loop}
!macroend

; 裝給所有使用者時，真正安裝的是提升權限後的那一個安裝程式，內建檢查會跳過，在這裡補
!macro customInit
  ${if} ${UAC_IsInnerInstance}
    !insertmacro surgeStop
  ${endIf}
!macroend

!macro customUnInit
  IfFileExists "$INSTDIR\resources\platform-tools\adb.exe" 0 +3
    nsExec::Exec '"$INSTDIR\resources\platform-tools\adb.exe" kill-server'
    Pop $0
  nsExec::Exec `powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-Process adb -ErrorAction SilentlyContinue | Where-Object { $$_.Path -like '$INSTDIR\*' } | Stop-Process -Force"`
  Pop $0
!macroend

!macro customUnInstall
  ${ifNot} ${isUpdated}
    SetOutPath "$TEMP"
    FileOpen $0 "$TEMP\surge_rmdir.cmd" w
    FileWrite $0 '@echo off$\r$\n'
    FileWrite $0 'for /l %%i in (1,1,30) do ($\r$\n'
    FileWrite $0 '  rmdir "$INSTDIR" 2>nul$\r$\n'
    FileWrite $0 '  if not exist "$INSTDIR" goto done$\r$\n'
    FileWrite $0 '  ping -n 2 127.0.0.1 >nul$\r$\n'
    FileWrite $0 ')$\r$\n'
    FileWrite $0 ':done$\r$\n'
    FileWrite $0 'del "%~f0"$\r$\n'
    FileClose $0
    ExecShell "open" "$TEMP\surge_rmdir.cmd" "" SW_HIDE
  ${endIf}
!macroend

!macro customInstall
  SetOutPath "$TEMP"
  FileOpen $0 "$TEMP\surge_delsetup.cmd" w
  FileWrite $0 '@echo off$\r$\n'
  FileWrite $0 'for /l %%i in (1,1,600) do ($\r$\n'
  FileWrite $0 '  del /f /q "$EXEPATH" 2>nul$\r$\n'
  FileWrite $0 '  if not exist "$EXEPATH" goto done$\r$\n'
  FileWrite $0 '  ping -n 2 127.0.0.1 >nul$\r$\n'
  FileWrite $0 ')$\r$\n'
  FileWrite $0 ':done$\r$\n'
  FileWrite $0 'del "%~f0"$\r$\n'
  FileClose $0
  ExecShell "open" "$TEMP\surge_delsetup.cmd" "" SW_HIDE
  SetOutPath "$INSTDIR"
!macroend
