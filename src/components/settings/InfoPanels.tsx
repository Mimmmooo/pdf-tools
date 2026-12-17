import changelog from "../../../CHANGELOG.md?raw";
import { parseChangelog } from "../../lib/changelog";
import { shortcutLabel } from "../../lib/hoverTips";
import Logo from "../Logo";
import ReleaseList from "./ReleaseList";

const RELEASES = parseChangelog(changelog);

export function WhatsNewPanel() {
  return <ReleaseList releases={RELEASES} />;
}

const SHORTCUTS: Array<{ group: string; keys: Array<[string, string]> }> = [
  {
    group: "Everywhere",
    keys: [
      ["Mod+S", "Save a copy"],
      ["Mod+Z", "Undo"],
      ["Mod+Shift+Z", "Redo"],
      ["Mod+,", "Open preferences"],
    ],
  },
  {
    group: "Reading",
    keys: [
      ["Mod+F", "Search"],
      ["Enter", "Next match"],
      ["Shift+Enter", "Previous match"],
      ["Mod++", "Zoom in"],
      ["Mod+-", "Zoom out"],
      ["Mod+0", "Zoom to 100%"],
    ],
  },
  {
    group: "Editing",
    keys: [
      ["Mod+B", "Bold"],
      ["Mod+I", "Italic"],
      ["Mod+U", "Underline"],
      ["Mod+Enter", "Finish a text box or note"],
      ["Delete", "Delete the selected mark"],
      ["Esc", "Cancel typing, or deselect"],
    ],
  },
];

export function ShortcutsPanel() {
  return (
    <>
      {SHORTCUTS.map(({ group, keys }) => (
        <section key={group}>
          <h3>{group}</h3>
          <dl className="shortcut-list">
            {keys.map(([keys, action]) => (
              <div key={keys}>
                <dt>{action}</dt>
                <dd>
                  <kbd>{shortcutLabel(keys)}</kbd>
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </>
  );
}

export function AboutPanel() {
  return (
    <div className="about">
      <Logo size={72} />
      <strong>PDF Studio</strong>
      <span>Version {__APP_VERSION__}</span>
      <p>
        A free, open-source PDF app. Your files never leave this computer: PDF Studio only goes
        online to look for updates, and you can turn that off.
      </p>
      <p>
        Released under the MIT License. Built with LibreOffice, pdf.js, pdf-lib, Tauri, React and
        other open-source projects.
      </p>
      <span className="about-link">github.com/Mimmmooo/pdf-tools</span>
    </div>
  );
}
