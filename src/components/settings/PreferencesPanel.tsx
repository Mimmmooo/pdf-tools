import { useState } from "react";
import { isDesktop } from "../../lib/platform";
import { usePreferencesStore } from "../../store/preferencesStore";
import { Choice, SettingRow, Toggle } from "./controls";

export default function PreferencesPanel() {
  const preferences = usePreferencesStore((state) => state.preferences);
  const update = usePreferencesStore((state) => state.update);
  const reset = usePreferencesStore((state) => state.reset);
  const recentCount = usePreferencesStore((state) => state.recentFiles.length);
  const clearRecent = usePreferencesStore((state) => state.clearRecent);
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
            hint="Lists them on the start screen. Turning this off clears the list."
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
