# Added to the setup that electron-builder makes: "Start with Windows" on its last page, and removing
# that again with the program. The name has to be the one in src/main.ts.

!define RUN_KEY "Software\Microsoft\Windows\CurrentVersion\Run"
# Where Windows keeps what was turned off in Task Manager: the first byte is then odd.
!define APPROVED_KEY "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run"

!macro customFinishPage
  # As on electron-builder's own page, which this macro replaces.
  Function StartApp
    ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" ""
  FunctionEnd
  !define MUI_FINISHPAGE_RUN
  !define MUI_FINISHPAGE_RUN_FUNCTION "StartApp"

  # The page has one more checkbox, meant for a readme.
  Function StartupNothing
  FunctionEnd
  !define MUI_FINISHPAGE_SHOWREADME
  !define MUI_FINISHPAGE_SHOWREADME_NOTCHECKED
  !define MUI_FINISHPAGE_SHOWREADME_TEXT "Start with Windows"
  !define MUI_FINISHPAGE_SHOWREADME_FUNCTION "StartupNothing"

  !define MUI_PAGE_CUSTOMFUNCTION_SHOW StartupShow
  !define MUI_PAGE_CUSTOMFUNCTION_LEAVE StartupLeave
  !insertmacro MUI_PAGE_FINISH

  # These two come after the page, which declares its checkbox.

  # Installed over an earlier version: shows what was chosen before.
  Function StartupShow
    ReadRegStr $0 HKCU "${RUN_KEY}" "${PRODUCT_NAME}"
    # A binary value, which ReadRegStr cannot read: 0x80000001 is HKCU, 8 is binary. Nothing there: 0.
    System::Alloc 12
    Pop $2
    System::Call 'advapi32::RegGetValue(p 0x80000001, t "${APPROVED_KEY}", t "${PRODUCT_NAME}", i 8, p 0, p r2, *i 12)'
    System::Call '*$2(i .r1)'
    System::Free $2
    IntOp $1 $1 & 1
    ${if} $0 != ""
    ${andIf} $1 = 0
      SendMessage $mui.FinishPage.ShowReadme ${BM_SETCHECK} ${BST_CHECKED} 0
    ${endIf}
  FunctionEnd

  # Before the program starts, so it sees the choice.
  # ponytail: installed for all users with another administrator's account, this is that account's; the setting in the window is always the user's own.
  Function StartupLeave
    SendMessage $mui.FinishPage.ShowReadme ${BM_GETCHECK} 0 0 $0
    DeleteRegValue HKCU "${APPROVED_KEY}" "${PRODUCT_NAME}"
    ${if} $0 = ${BST_CHECKED}
      WriteRegStr HKCU "${RUN_KEY}" "${PRODUCT_NAME}" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}"'
    ${else}
      DeleteRegValue HKCU "${RUN_KEY}" "${PRODUCT_NAME}"
    ${endIf}
  FunctionEnd
!macroend

!macro customUnInstall
  # An update removes the old version first; the choice stays.
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "${RUN_KEY}" "${PRODUCT_NAME}"
    DeleteRegValue HKCU "${APPROVED_KEY}" "${PRODUCT_NAME}"
  ${endIf}
!macroend
