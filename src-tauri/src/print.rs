//! Printing. Macs print the PDF itself with PDFKit; elsewhere the page shows pictures of the
//! sheets (`printPdf.ts`) and the web view prints those.

/// Open the system's print window for what the page shows when printed.
#[tauri::command]
pub fn print_window(window: tauri::WebviewWindow) -> Result<(), String> {
    window.print().map_err(|error| error.to_string())
}

/// Header with the password of a protected PDF, written with `encodeURIComponent`.
#[cfg(target_os = "macos")]
const PASSWORD_HEADER: &str = "x-pdf-password";

/// Open the print window of macOS for a PDF.
#[cfg(target_os = "macos")]
#[tauri::command]
pub async fn print_pdf(
    window: tauri::WebviewWindow,
    request: tauri::ipc::Request<'_>,
) -> Result<(), String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected a PDF.".into());
    };
    let bytes = bytes.clone();
    let password = request
        .headers()
        .get(PASSWORD_HEADER)
        .and_then(|value| value.to_str().ok())
        .and_then(crate::files::percent_decode);
    let (send, receive) = std::sync::mpsc::channel();
    let target = window.clone();
    window
        .run_on_main_thread(move || {
            let _ = send.send(mac::print(&target, &bytes, password.as_deref()));
        })
        .map_err(|error| error.to_string())?;
    tauri::async_runtime::spawn_blocking(move || receive.recv())
        .await
        .map_err(|error| error.to_string())?
        .map_err(|error| error.to_string())?
}

#[cfg(not(target_os = "macos"))]
#[tauri::command]
pub fn print_pdf() -> Result<(), String> {
    Err("This system prints from the page.".into())
}

#[cfg(target_os = "macos")]
mod mac {
    use objc2::rc::Retained;
    use objc2::{AnyThread, MainThreadMarker};
    use objc2_app_kit::{NSPrintInfo, NSWindow};
    use objc2_foundation::{NSData, NSString};
    use objc2_pdf_kit::{PDFDocument, PDFPrintScalingMode};

    pub fn open(bytes: &[u8], password: Option<&str>) -> Result<Retained<PDFDocument>, String> {
        // SAFETY: plain calls with valid objects.
        unsafe {
            let data = NSData::with_bytes(bytes);
            let document = PDFDocument::initWithData(PDFDocument::alloc(), &data)
                .ok_or("macOS could not read this PDF.")?;
            if let Some(password) = password.filter(|_| document.isLocked()) {
                document.unlockWithPassword(&NSString::from_str(password));
            }
            if document.isLocked() || !document.allowsPrinting() {
                return Err("This PDF does not allow printing.".into());
            }
            Ok(document)
        }
    }

    pub fn print(
        window: &tauri::WebviewWindow,
        bytes: &[u8],
        password: Option<&str>,
    ) -> Result<(), String> {
        let main_thread = MainThreadMarker::new().ok_or("Printing needs the main thread.")?;
        let document = open(bytes, password)?;
        let window = window.ns_window().map_err(|error| error.to_string())?;
        // SAFETY: called on the main thread, with the live window of the app.
        unsafe {
            let window: &NSWindow = &*window.cast();
            let info = NSPrintInfo::sharedPrintInfo();
            for set_margin in [
                NSPrintInfo::setTopMargin,
                NSPrintInfo::setBottomMargin,
                NSPrintInfo::setLeftMargin,
                NSPrintInfo::setRightMargin,
            ] {
                set_margin(&info, 0.0);
            }
            let operation = document
                .printOperationForPrintInfo_scalingMode_autoRotate(
                    Some(&info),
                    PDFPrintScalingMode::PageScaleToFit,
                    true,
                    main_thread,
                )
                .ok_or("macOS could not print this PDF.")?;
            operation.runOperationModalForWindow_delegate_didRunSelector_contextInfo(
                window,
                None,
                None,
                std::ptr::null_mut(),
            );
        }
        Ok(())
    }

    #[cfg(test)]
    mod tests {
        use super::open;

        #[test]
        fn reads_pdfs_only() {
            assert!(open(b"not a PDF", None).is_err());
            let page = b"%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 300]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF";
            assert_eq!(unsafe { open(page, None).unwrap().pageCount() }, 1);
        }
    }
}
