import * as Dialog from "@radix-ui/react-dialog";
import { Sparkles } from "lucide-react";
import { formatMegabytes } from "../lib/updates";
import { useUpdateStore } from "../store/updateStore";
import ReleaseList from "./settings/ReleaseList";

export function DownloadBar({
  progress,
}: {
  progress: { received: number; total: number | null } | null;
}) {
  const total = progress?.total ?? null;
  return (
    <div className="download">
      <progress
        aria-label="Download progress"
        max={total ?? undefined}
        value={total ? progress?.received : undefined}
      />
      <span>
        {progress
          ? `${formatMegabytes(progress.received)}${total ? ` of ${formatMegabytes(total)}` : ""}`
          : "Starting the download…"}
      </span>
    </div>
  );
}

/** Pop-up for a new version: what's new, and whether to get it now, later or never. */
export default function UpdateDialog({ onInstall }: { onInstall: () => void }) {
  const { status, version, notes, progress, error, download, skip, closePrompt } = useUpdateStore();
  if (!version) return null;
  const downloading = status === "downloading";
  const ready = status === "ready";

  return (
    <Dialog.Root open onOpenChange={(open) => !open && closePrompt()}>
      <Dialog.Portal>
        <Dialog.Overlay className="modal-backdrop">
          <Dialog.Content
            className="modal update-dialog"
            aria-describedby={undefined}
            onKeyDown={(event) => event.stopPropagation()}
            // A stray click beside the pop-up should not dismiss it.
            onInteractOutside={(event) => event.preventDefault()}
          >
            <div className="update-heading">
              <span className="tool-icon">
                <Sparkles size={20} />
              </span>
              <div>
                <Dialog.Title>
                  PDF Studio {version} is {ready ? "ready to install" : "available"}
                </Dialog.Title>
                <p>
                  {ready
                    ? "PDF Studio will restart. You’ll be asked about changes you haven’t exported first."
                    : `You have version ${__APP_VERSION__}.`}
                </p>
              </div>
            </div>
            {notes.length > 0 && <ReleaseList releases={notes} />}
            {downloading && <DownloadBar progress={progress} />}
            {error && (
              <p className="update-error" role="alert">
                {error}
              </p>
            )}
            <div className="modal-actions">
              {!downloading && (
                <button className="link-button" onClick={skip}>
                  Skip this version
                </button>
              )}
              <span className="modal-spacer" />
              <button className="secondary-button" onClick={closePrompt}>
                {downloading ? "Continue in background" : "Later"}
              </button>
              {ready && (
                <button className="primary-button compact" autoFocus onClick={onInstall}>
                  Restart and install
                </button>
              )}
              {status === "available" && (
                <button
                  className="primary-button compact"
                  autoFocus
                  onClick={() => void download()}
                >
                  {error ? "Try again" : "Download update"}
                </button>
              )}
            </div>
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
