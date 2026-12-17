import type { UpdateFrequency, UpdateMode } from "../../lib/preferences";
import { isDesktop } from "../../lib/platform";
import { formatLastCheck } from "../../lib/updates";
import { usePreferencesStore } from "../../store/preferencesStore";
import { useUpdateStore } from "../../store/updateStore";
import { DownloadBar } from "../UpdateDialog";
import { Choice, SettingRow } from "./controls";
import ReleaseList from "./ReleaseList";

const MODES: Array<{ id: UpdateMode; title: string; hint: string }> = [
  { id: "notify", title: "Tell me", hint: "Show what’s new and let me decide." },
  {
    id: "download",
    title: "Download in the background",
    hint: "Then ask me before installing.",
  },
  {
    id: "install",
    title: "Install automatically",
    hint: "Download in the background and install when I quit.",
  },
  { id: "off", title: "Off", hint: "Never check. Use the button above instead." },
];

const FREQUENCIES: ReadonlyArray<readonly [UpdateFrequency, string]> = [
  ["launch", "Every time I open the app"],
  ["daily", "Once a day"],
  ["weekly", "Once a week"],
];

export default function UpdatesPanel({ onInstall }: { onInstall: () => void }) {
  const { updateMode, updateFrequency, lastUpdateCheck } = usePreferencesStore(
    (state) => state.preferences,
  );
  const update = usePreferencesStore((state) => state.update);
  const { status, version, notes, progress, error, check, download } = useUpdateStore();

  if (!isDesktop()) return <p>Updates work in the PDF Studio desktop app.</p>;

  const busy = status === "checking" || status === "downloading" || status === "installing";
  const headline =
    status === "checking"
      ? "Checking…"
      : version
        ? `PDF Studio ${version} is ${status === "ready" ? "ready to install" : "available"}`
        : status === "current"
          ? "PDF Studio is up to date"
          : `PDF Studio ${__APP_VERSION__}`;

  return (
    <>
      <div className="update-status" aria-live="polite">
        <span className="setting-text">
          <strong>{headline}</strong>
          <span>
            You have version {__APP_VERSION__}. {formatLastCheck(lastUpdateCheck, Date.now())}.
          </span>
        </span>
        {status === "available" && (
          <button className="primary-button compact" onClick={() => void download()}>
            Download
          </button>
        )}
        {status === "ready" && (
          <button className="primary-button compact" onClick={onInstall}>
            Restart and install
          </button>
        )}
        {!version && (
          <button className="secondary-button" disabled={busy} onClick={() => void check(false)}>
            Check now
          </button>
        )}
      </div>
      {status === "downloading" && <DownloadBar progress={progress} />}
      {error && (
        <p className="update-error" role="alert">
          {error}
        </p>
      )}
      {notes.length > 0 && <ReleaseList releases={notes} />}

      <h3>When a new version is out</h3>
      <div className="option-list" role="radiogroup" aria-label="When a new version is out">
        {MODES.map((mode) => (
          <label key={mode.id} className="option">
            <input
              type="radio"
              name="update-mode"
              checked={updateMode === mode.id}
              onChange={() => update({ updateMode: mode.id })}
            />
            <span className="setting-text">
              <strong>{mode.title}</strong>
              <span>{mode.hint}</span>
            </span>
          </label>
        ))}
      </div>
      {updateMode !== "off" && (
        <SettingRow title="Check for updates">
          <Choice
            value={updateFrequency}
            options={FREQUENCIES}
            onChange={(value) => update({ updateFrequency: value })}
          />
        </SettingRow>
      )}
      <p className="settings-note">
        Checking contacts GitHub, where PDF Studio is published. Nothing about you or your files is
        sent. Every update is verified before it is installed.
      </p>
    </>
  );
}
