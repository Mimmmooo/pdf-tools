import { useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { Check, Monitor, Pencil, Plus } from "lucide-react";
import { applyPreferences } from "../../hooks/useTheme";
import { updateAppWindow } from "../../lib/appWindow";
import { logError } from "../../lib/log";
import { iconLocked, unlockIcon } from "../../lib/platform";
import { MAX_THEME_NAME } from "../../lib/preferences";
import {
  applyTheme,
  BUILT_IN_THEMES,
  isDarkColor,
  isHexColor,
  SYSTEM_THEME,
  themeVariables,
} from "../../lib/theme";
import type { Theme } from "../../lib/theme";
import ColorInput from "../ColorInput";
import { usePreferencesStore } from "../../store/preferencesStore";

/** A small drawing of the app in the theme's own colours. */
function ThemePreview({ theme }: { theme: Theme }) {
  return (
    <span className="theme-preview" style={themeVariables(theme) as CSSProperties} aria-hidden>
      <span className="theme-preview-bar" />
      <span className="theme-preview-page">
        <span />
        <span />
        <span />
      </span>
      <span className="theme-preview-button" />
    </span>
  );
}

/** Shown on a Mac where the app may not change its icon in Finder until the user allows it. */
function IconPermission() {
  const [locked, setLocked] = useState(false);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    iconLocked().then(setLocked, (reason: unknown) =>
      logError("Could not check the app icon:", reason),
    );
  }, []);
  if (!locked) return null;

  const allow = async () => {
    setAsking(true);
    setError("");
    try {
      await unlockIcon();
      setLocked(await iconLocked());
      applyPreferences();
    } catch (reason) {
      setError(String(reason));
    }
    setAsking(false);
  };
  return (
    <div className="setting-row">
      <span className="setting-text">
        <strong>App icon</strong>
        <span>
          Now it takes the theme’s colours only while PDF Studio is open. Allow it once to keep them
          in Finder, Launchpad and the Dock too.
        </span>
        {error && <span role="alert">{error}</span>}
      </span>
      <button className="secondary-button" disabled={asking} onClick={() => void allow()}>
        Allow…
      </button>
    </div>
  );
}

export default function ThemesPanel() {
  const { theme: selected, customThemes } = usePreferencesStore((state) => state.preferences);
  const selectTheme = usePreferencesStore((state) => state.selectTheme);
  const [draft, setDraft] = useState<Theme | null>(null);

  if (draft) return <ThemeEditor initial={draft} onDone={() => setDraft(null)} />;

  const card = (theme: Theme) => (
    <div key={theme.id} className="theme-cell">
      <button
        className="theme-card"
        aria-pressed={theme.id === selected}
        onClick={() => selectTheme(theme.id)}
      >
        <ThemePreview theme={theme} />
        <span className="theme-name">
          {theme.name}
          {theme.id === selected && <Check size={14} />}
        </span>
      </button>
      {customThemes.includes(theme) && (
        <button
          className="theme-edit"
          aria-label={`Edit ${theme.name}`}
          onClick={() => setDraft(theme)}
        >
          <Pencil size={13} />
        </button>
      )}
    </div>
  );

  const createTheme = () =>
    setDraft({
      id: `custom-${crypto.randomUUID()}`,
      name: `My theme ${customThemes.length + 1}`,
      background: "#1a1030",
      accent: "#c061ff",
      accent2: "#ff5fa8",
    });

  return (
    <>
      <button
        className="theme-system"
        aria-pressed={selected === SYSTEM_THEME}
        onClick={() => selectTheme(SYSTEM_THEME)}
      >
        <Monitor size={18} />
        <span>
          <strong>Match my computer</strong>
          <span>Daylight or Midnight, following the system’s appearance.</span>
        </span>
        {selected === SYSTEM_THEME && <Check size={16} />}
      </button>
      <IconPermission />

      <h3>Light</h3>
      <div className="theme-grid">
        {BUILT_IN_THEMES.filter((theme) => !isDarkColor(theme.background)).map(card)}
      </div>
      <h3>Dark</h3>
      <div className="theme-grid">
        {BUILT_IN_THEMES.filter((theme) => isDarkColor(theme.background)).map(card)}
      </div>
      <h3>Your themes</h3>
      <div className="theme-grid">
        {customThemes.map(card)}
        <button className="theme-card theme-new" onClick={createTheme}>
          <Plus size={20} />
          <span className="theme-name">New theme</span>
        </button>
      </div>
    </>
  );
}

function ColorField({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const [typed, setTyped] = useState(value);
  useEffect(() => setTyped(value), [value]);
  return (
    <div className="setting-row">
      <span className="setting-text">
        <strong>{label}</strong>
        <span>{hint}</span>
      </span>
      <ColorInput
        live
        className="theme-color"
        label={`${label} colour`}
        value={value}
        onChange={onChange}
      />
      <input
        className="text-input theme-hex"
        aria-label={`${label} colour code`}
        value={typed}
        maxLength={7}
        spellCheck={false}
        onChange={(event) => {
          setTyped(event.target.value);
          if (isHexColor(event.target.value)) onChange(event.target.value.toLowerCase());
        }}
        onBlur={() => setTyped(value)}
      />
    </div>
  );
}

/** Make or change a theme; the whole window previews it while colours are picked. */
function ThemeEditor({ initial, onDone }: { initial: Theme; onDone: () => void }) {
  const saveCustomTheme = usePreferencesStore((state) => state.saveCustomTheme);
  const deleteCustomTheme = usePreferencesStore((state) => state.deleteCustomTheme);
  const exists = usePreferencesStore((state) =>
    state.preferences.customThemes.some((theme) => theme.id === initial.id),
  );
  const [theme, setTheme] = useState(initial);
  const change = (changes: Partial<Theme>) => setTheme((current) => ({ ...current, ...changes }));

  useEffect(() => {
    applyTheme(theme);
    updateAppWindow(theme);
  }, [theme]);
  // However the editor closes, go back to the theme that is selected.
  useEffect(() => applyPreferences, []);

  const name = theme.name.trim();
  return (
    <form
      className="theme-editor"
      onSubmit={(event) => {
        event.preventDefault();
        if (!name) return;
        saveCustomTheme({ ...theme, name });
        onDone();
      }}
    >
      <p>The window shows your theme as you choose. Text colours adjust to stay readable.</p>
      <label className="setting-row">
        <span className="setting-text">
          <strong>Name</strong>
        </span>
        <input
          className="text-input"
          value={theme.name}
          maxLength={MAX_THEME_NAME}
          autoFocus
          onChange={(event) => change({ name: event.target.value })}
        />
      </label>
      <label className="setting-row">
        <span className="setting-text">
          <strong>Start from</strong>
          <span>Copy the colours of another theme.</span>
        </span>
        <select
          className="text-input"
          value=""
          onChange={(event) => {
            const base = BUILT_IN_THEMES.find((entry) => entry.id === event.target.value);
            if (base) {
              const { background, accent, accent2 } = base;
              change({ background, accent, accent2 });
            }
          }}
        >
          <option value="" disabled>
            Choose…
          </option>
          {BUILT_IN_THEMES.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.name}
            </option>
          ))}
        </select>
      </label>
      <ColorField
        label="Background"
        hint="A dark colour makes a dark theme."
        value={theme.background}
        onChange={(background) => change({ background })}
      />
      <ColorField
        label="Accent"
        hint="Buttons, links and selections."
        value={theme.accent}
        onChange={(accent) => change({ accent })}
      />
      <ColorField
        label="Second accent"
        hint="Blends with the accent in gradients."
        value={theme.accent2}
        onChange={(accent2) => change({ accent2 })}
      />
      <div className="modal-actions">
        {exists && (
          <button
            type="button"
            className="secondary-button danger"
            onClick={() => {
              deleteCustomTheme(theme.id);
              onDone();
            }}
          >
            Delete theme
          </button>
        )}
        <span className="modal-spacer" />
        <button type="button" className="secondary-button" onClick={onDone}>
          Cancel
        </button>
        <button className="primary-button compact" disabled={!name}>
          Save theme
        </button>
      </div>
    </form>
  );
}
