; This file is part of Open Ant, under the GNU General Public License,
; version 3 or later.
;
; The start of OpenAnt-windows.exe. It takes the place of the script that comes
; with electron-builder (see portable.js), which unpacks the whole app again at
; every start. This one does it only the first time, and keeps the app in
; %LOCALAPPDATA%\OpenAnt. After that it starts at once.

!include "common.nsh"
!include "extractAppPackage.nsh"

; every build has a folder of its own, so a new download never starts an old app
!define /date STAMP "%Y%m%d%H%M%S"
!define APPS "$LOCALAPPDATA\OpenAnt"

CRCCheck off
WindowIcon Off
AutoCloseWindow True
RequestExecutionLevel ${REQUEST_EXECUTION_LEVEL}

Function .onInit
  !insertmacro check64BitAndSetRegView
  StrCpy $INSTDIR "${APPS}\app-${STAMP}"
  ; "ready" is written last: without it, unpacking was broken off
  ${if} ${FileExists} "$INSTDIR\ready"
  ${andIf} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
    SetSilent silent
  ${endIf}
FunctionEnd

Function .onGUIInit
  InitPluginsDir
  File /oname=$PLUGINSDIR\splash.bmp "${SPLASH_IMAGE}"
  BgImage::SetBg $PLUGINSDIR\splash.bmp
  BgImage::Redraw
FunctionEnd

Function unpack
  ; somebody who clicks twice should not unpack twice
  System::Call 'kernel32::CreateMutex(p 0, i 0, t "OpenAnt is being unpacked") p .r1 ?e'
  Pop $R1
  ${if} $R1 = 183
    Quit
  ${endIf}

  ; the apps of older downloads, but not one that is running
  FindFirst $0 $1 "${APPS}\app-*"
  ${doWhile} $1 != ""
    ${if} $1 != "app-${STAMP}"
      ClearErrors
      Delete "${APPS}\$1\${APP_EXECUTABLE_FILENAME}"
      ${ifNot} ${Errors}
        RMDir /r "${APPS}\$1"
      ${endIf}
    ${endIf}
    FindNext $0 $1
  ${loop}
  FindClose $0

  RMDir /r $INSTDIR
  SetOutPath $INSTDIR
  !ifdef COMPRESS
    SetCompress off
  !endif
  Var /GLOBAL packageArch
  !insertmacro identify_package
  !insertmacro compute_files_for_current_arch
  !ifdef COMPRESS
    SetCompress "${COMPRESS}"
  !endif
  Nsis7z::Extract "$PLUGINSDIR\app-$packageArch.7z"
  Delete "$PLUGINSDIR\app-$packageArch.7z"

  ${ifNot} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
  ${orIfNot} ${FileExists} "$INSTDIR\resources\app.asar"
  ${orIfNot} ${FileExists} "$INSTDIR\vulkan-1.dll"
    BgImage::Destroy
    MessageBox MB_OK|MB_ICONEXCLAMATION "OpenAnt could not be unpacked. It needs about 400 MB of free space on your disk."
    RMDir /r $INSTDIR
    Quit
  ${endIf}
  FileOpen $0 "$INSTDIR\ready" w
  FileClose $0
  BgImage::Destroy
FunctionEnd

Section
  ${ifNot} ${Silent}
    HideWindow
    Call unpack
  ${endIf}
  SetOutPath $INSTDIR
  ${StdUtils.GetAllParameters} $R0 0
  ExecWait '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" $R0' $0
  SetErrorLevel $0
SectionEnd
