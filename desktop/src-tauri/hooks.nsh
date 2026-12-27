; An installer only puts its own files down: what an older version had and this one has not would stay for good.
!macro NSIS_HOOK_PREINSTALL
  RMDir /r "$INSTDIR\site"
  RMDir /r "$INSTDIR\update"
  Delete "$INSTDIR\*.old"
!macroend
; Files that came with updates are not on the installer's list.
!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $UpdateMode <> 1
    RMDir /r "$INSTDIR\site"
    RMDir /r "$INSTDIR\update"
    Delete "$INSTDIR\site.json"
    Delete "$INSTDIR\*.old"
    RMDir "$INSTDIR"
  ${EndIf}
!macroend
