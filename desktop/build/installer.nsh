; 解除安裝時：先停掉 Surge 自己帶的 adb，最後把空掉的安裝資料夾也刪掉
; 安裝或更新完成：安裝程式結束後把下載的安裝檔刪掉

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
