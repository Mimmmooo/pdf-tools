import { useEffect, useState } from "react";
import { currentSystem } from "../../lib/changelog";
import { logError } from "../../lib/log";
import { canUninstall, isDesktop } from "../../lib/platform";
import { formatMegabytes } from "../../lib/updates";
import { deleteFinishedWorks, finishedWorks } from "../../lib/work/keeper";
import { useDocumentStore } from "../../store/documentStore";
import { useWorkStore } from "../../store/workStore";
import { useConverterStore } from "../../store/converterStore";
import { usePreferencesStore } from "../../store/preferencesStore";
import { ConverterProgressBar } from "../ConverterDialog";
import { Choice, SettingRow, Toggle } from "./controls";

const CONVERTER_SOURCES = {
  included: "Installed with PDF Studio.",
  downloaded: "Added to PDF Studio on this computer.",
  system: "Using the LibreOffice installed on this computer.",
};

/** Whether LibreOffice is there, with a way to add it or take it away again. */
function ConverterSetting() {
  const { source, downloadSize, installing, error, install, remove } = useConverterStore();
  return (
    <>
      <h3>Document converter</h3>
      <div className="setting-row">
        <span className="setting-text">
          <strong>LibreOffice</strong>
          <span>
            {source === "checking"
              ? "Checking…"
              : source
                ? CONVERTER_SOURCES[source]
                : "Not installed. Needed for full Word, PowerPoint and Excel conversion."}
          </span>
        </span>
        {source === null && downloadSize !== null && !installing && (
          <button className="secondary-button" onClick={() => void install()}>
            Install ({formatMegabytes(downloadSize)})
          </button>
        )}
        {source === "downloaded" && !installing && (
          <button className="secondary-button danger" onClick={() => void remove()}>
            Remove
          </button>
        )}
      </div>
      {installing && <ConverterProgressBar />}
      {error && (
        <p className="update-error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}

export default function PreferencesPanel({ onUninstall }: { onUninstall: () => void }) {
  const [uninstallable, setUninstallable] = useState(false);
  useEffect(() => {
    canUninstall().then(setUninstallable, (error: unknown) =>
      logError("Could not look for the uninstaller:", error),
    );
  }, []);
  const preferences = usePreferencesStore((state) => state.preferences);
  const update = usePreferencesStore((state) => state.update);
  const reset = usePreferencesStore((state) => state.reset);
  const recentCount = usePreferencesStore((state) => state.recentFiles.length);
  const clearRecent = usePreferencesStore((state) => state.clearRecent);
  const works = useWorkStore((state) => state.works);
  const documents = useDocumentStore((state) => state.documents);
  const finished = finishedWorks(
    works,
    documents.map((doc) => doc.id),
  ).length;
  const [confirming, setConfirming] = useState(false);

  return (
    <>
      <h3>Reading</h3>
      <SettingRow title="Open PDFs at" hint="Applies to PDFs you open from now on.">
        <Choice
          value={preferences.defaultZoom}
          options={[
            ["actual", "100%"],
            ["fit-width", "Fit to width"],
          ]}
          onChange={(defaultZoom) => update({ defaultZoom })}
        />
      </SettingRow>
      <SettingRow title="Show page thumbnails" hint="The sidebar when a PDF opens.">
        <Toggle
          checked={preferences.showThumbnails}
          onChange={(showThumbnails) => update({ showThumbnails })}
        />
      </SettingRow>
      <SettingRow
        title="Text in pictures"
        hint="Reads the text in pictures and scanned pages, on this computer, so you can select, copy and search it."
      >
        <Toggle
          checked={preferences.readPictures}
          onChange={(readPictures) => update({ readPictures })}
        />
      </SettingRow>

      <h3>Window</h3>
      <SettingRow title="Reduce motion" hint="Turn off animations and transitions.">
        <Toggle
          checked={preferences.reduceMotion}
          onChange={(reduceMotion) => update({ reduceMotion })}
        />
      </SettingRow>

      {isDesktop() && (
        <>
          <h3>Privacy</h3>
          <SettingRow
            title="Remember recent files"
            hint="Lists them on the start screen and opens each PDF at the page you left. Turning this off forgets both."
          >
            <Toggle
              checked={preferences.rememberRecent}
              onChange={(rememberRecent) => update({ rememberRecent })}
            />
          </SettingRow>
          {recentCount > 0 && (
            <button className="secondary-button" onClick={clearRecent}>
              Clear recent files
            </button>
          )}
          <SettingRow
            title="Edit history"
            hint="Your changes are kept on this computer, so a crash loses nothing. The history of exported PDFs is deleted after 30 days."
          >
            <button
              className="secondary-button"
              disabled={finished === 0}
              onClick={deleteFinishedWorks}
            >
              {finished === 0 ? "Empty" : `Clear (${finished})`}
            </button>
          </SettingRow>
          <ConverterSetting />
        </>
      )}

      {uninstallable && (
        <>
          <h3>Uninstall</h3>
          <div className="setting-row">
            <span className="setting-text">
              <strong>
                Remove PDF Studio from this {currentSystem() === "macOS" ? "Mac" : "computer"}
              </strong>
              <span>You choose whether to keep your settings. Your PDFs are not touched.</span>
            </span>
            <button className="secondary-button danger" onClick={onUninstall}>
              Uninstall…
            </button>
          </div>
        </>
      )}

      <div className="settings-reset">
        {confirming ? (
          <>
            <span>Reset theme, preferences and update settings? Your own themes are kept.</span>
            <button className="secondary-button" onClick={() => setConfirming(false)}>
              Cancel
            </button>
            <button
              className="secondary-button danger"
              onClick={() => {
                reset();
                setConfirming(false);
              }}
            >
              Reset
            </button>
          </>
        ) : (
          <button className="link-button" onClick={() => setConfirming(true)}>
            Reset to defaults
          </button>
        )}
      </div>
    </>
  );
}
