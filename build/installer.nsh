; Custom NSIS hooks for the DND Music installer (included by electron-builder).

; On a real uninstall (not during an update), ask whether to delete the user's music
; library and settings. Default answer is No, so data is kept unless the user opts in.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "ลบคลังเพลง การตั้งค่า และ bot token ของ DND Music ด้วยไหม?$\r$\n(ถ้าเลือก No จะเก็บไว้ ติดตั้งใหม่แล้วใช้ต่อได้เลย)$\r$\n$\r$\nAlso delete your DND Music library, settings and bot token?$\r$\n(Choose No to keep them for a future install.)" /SD IDNO IDNO keepUserData
      ; The uninstaller runs elevated for an all-users install; switch to the current
      ; user's profile so $APPDATA / $LOCALAPPDATA point at that user's folders.
      SetShellVarContext current
      RMDir /r "$LOCALAPPDATA\DND Music"
      RMDir /r "$APPDATA\DND Music"
      SetShellVarContext all
    keepUserData:
  ${endIf}
!macroend
