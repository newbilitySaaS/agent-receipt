Unicode True
Name "MuseRooms"
OutFile "out\MuseRooms-Setup-0.3.0-x64.exe"
RequestExecutionLevel user
InstallDir "$LOCALAPPDATA\Programs\MuseRooms"
!define uninstallKey "Software\Microsoft\Windows\CurrentVersion\Uninstall\MuseRooms"
Page instfiles
UninstPage uninstConfirm
UninstPage instfiles
LoadLanguageFile "${NSISDIR}\Contrib\Language files\SimpChinese.nlf"

Section "MuseRooms"
  SetOutPath "$INSTDIR"
  File /r "out\MuseRooms-win32-x64\*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$SMPROGRAMS\MuseRooms.lnk" "$INSTDIR\MuseRooms.exe"
  WriteRegStr HKCU "${uninstallKey}" "DisplayName" "MuseRooms"
  WriteRegStr HKCU "${uninstallKey}" "DisplayVersion" "0.3.0"
  WriteRegStr HKCU "${uninstallKey}" "DisplayIcon" "$INSTDIR\MuseRooms.exe"
  WriteRegStr HKCU "${uninstallKey}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
SectionEnd

Section "Uninstall"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "MuseRooms"
  DeleteRegKey HKCU "${uninstallKey}"
  Delete "$SMPROGRAMS\MuseRooms.lnk"
  RMDir /r "$INSTDIR\resources"
  RMDir /r "$INSTDIR\locales"
  Delete "$INSTDIR\*.dll"
  Delete "$INSTDIR\*.bin"
  Delete "$INSTDIR\*.pak"
  Delete "$INSTDIR\LICENSE"
  Delete "$INSTDIR\LICENSES.chromium.html"
  Delete "$INSTDIR\version"
  Delete "$INSTDIR\icudtl.dat"
  Delete "$INSTDIR\vk_swiftshader_icd.json"
  Delete "$INSTDIR\MuseRooms.exe"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
