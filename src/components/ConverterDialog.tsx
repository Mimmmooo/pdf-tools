import * as Dialog from "@radix-ui/react-dialog";
import { Download } from "lucide-react";
import { useEffect } from "react";
import { formatMegabytes } from "../lib/updates";
import { selectConverterReady, useConverterStore } from "../store/converterStore";
import { DownloadBar } from "./UpdateDialog";

/** Progress of adding LibreOffice, with a way to stop the download. */
export function ConverterProgressBar() {
  const progress = useConverterStore((state) => state.progress);
  const cancel = useConverterStore((state) => state.cancel);
  if (progress?.phase === "checking" || progress?.phase === "installing") {
    return (
      <div className="download" role="status">
        <progress aria-label="Installing LibreOffice" />
        <span>
          {progress.phase === "checking" ? "Checking the download…" : "Installing LibreOffice…"}
        </span>
      </div>
    );
  }
  return (
    <div className="converter-download">
      <DownloadBar progress={progress} />
      <button className="link-button" onClick={cancel}>
        Stop
      </button>
    </div>
  );
}

/** Explains that a conversion needs LibreOffice, and installs it or offers the basic version. */
export default function ConverterDialog() {
  const { request, downloadSize, installing, error, install, closeRequest } = useConverterStore();
  const ready = useConverterStore(selectConverterReady);

  // Nothing left to ask once the converter is there.
  useEffect(() => {
    if (ready) closeRequest();
  }, [ready, closeRequest]);

  if (!request) return null;
  const { task, basic } = request;
  return (
    <Dialog.Root open onOpenChange={(open) => !open && closeRequest()}>
      <Dialog.Portal>
        <Dialog.Overlay className="modal-backdrop">
          <Dialog.Content
            className="modal converter-dialog"
            aria-describedby={undefined}
            onKeyDown={(event) => event.stopPropagation()}
          >
            <div className="update-heading">
              <span className="tool-icon">
                <Download size={20} />
              </span>
              <div>
                <Dialog.Title>{task} needs LibreOffice</Dialog.Title>
                <p>PDF Studio uses it to keep fonts, pictures and layout when it converts.</p>
              </div>
            </div>
            {downloadSize === null ? (
              <p>Install LibreOffice on this computer, then open PDF Studio again.</p>
            ) : (
              <p>
                It is free and works offline. The download is {formatMegabytes(downloadSize)} and
                takes about 800 MB once installed. You only do this once.
              </p>
            )}
            {installing && <ConverterProgressBar />}
            {error && (
              <p className="update-error" role="alert">
                {error}
              </p>
            )}
            {basic && (
              <div className="basic-offer">
                <span className="setting-text">
                  <strong>Or use the basic conversion</strong>
                  <span>{basic.description}</span>
                </span>
                <button
                  className="secondary-button"
                  onClick={() => {
                    closeRequest();
                    basic.start();
                  }}
                >
                  Use basic
                </button>
              </div>
            )}
            <div className="modal-actions">
              <button className="secondary-button" onClick={closeRequest}>
                {installing ? "Continue in background" : "Not now"}
              </button>
              {downloadSize !== null && !installing && (
                <button className="primary-button compact" autoFocus onClick={() => void install()}>
                  {error ? "Try again" : "Install LibreOffice"}
                </button>
              )}
            </div>
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
