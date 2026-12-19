; Tells Windows that PDF Studio opens PDFs: it is then listed under "Open with" and in
; Settings -> Apps -> Default apps. It does not take over .pdf by itself; the user chooses.
; SHCTX is the current user for this per-user installer.

!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr SHCTX "Software\Classes\PDFStudio.pdf" "" "PDF document"
  WriteRegStr SHCTX "Software\Classes\PDFStudio.pdf\DefaultIcon" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\",0"
  WriteRegStr SHCTX "Software\Classes\PDFStudio.pdf\Application" "ApplicationName" "${PRODUCTNAME}"
  WriteRegStr SHCTX "Software\Classes\PDFStudio.pdf\shell\open\command" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""
  WriteRegStr SHCTX "Software\Classes\.pdf\OpenWithProgids" "PDFStudio.pdf" ""

  WriteRegStr SHCTX "Software\Classes\Applications\${MAINBINARYNAME}.exe" "FriendlyAppName" "${PRODUCTNAME}"
  WriteRegStr SHCTX "Software\Classes\Applications\${MAINBINARYNAME}.exe\SupportedTypes" ".pdf" ""
  WriteRegStr SHCTX "Software\Classes\Applications\${MAINBINARYNAME}.exe\shell\open\command" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""

  WriteRegStr SHCTX "Software\PDFStudio\Capabilities" "ApplicationName" "${PRODUCTNAME}"
  WriteRegStr SHCTX "Software\PDFStudio\Capabilities" "ApplicationDescription" "Read, mark up, organize, create and convert PDFs."
  WriteRegStr SHCTX "Software\PDFStudio\Capabilities\FileAssociations" ".pdf" "PDFStudio.pdf"
  WriteRegStr SHCTX "Software\RegisteredApplications" "${PRODUCTNAME}" "Software\PDFStudio\Capabilities"

  ; SHCNE_ASSOCCHANGED: Explorer reads the list again.
  System::Call "shell32::SHChangeNotify(i 0x08000000, i 0x1000, p 0, p 0)"
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  DeleteRegValue SHCTX "Software\RegisteredApplications" "${PRODUCTNAME}"
  DeleteRegKey SHCTX "Software\PDFStudio"
  DeleteRegKey SHCTX "Software\Classes\Applications\${MAINBINARYNAME}.exe"
  DeleteRegValue SHCTX "Software\Classes\.pdf\OpenWithProgids" "PDFStudio.pdf"
  DeleteRegKey SHCTX "Software\Classes\PDFStudio.pdf"
  System::Call "shell32::SHChangeNotify(i 0x08000000, i 0x1000, p 0, p 0)"
!macroend
