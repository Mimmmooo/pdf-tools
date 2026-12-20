import changelog from "../../../CHANGELOG.md?raw";
import { currentSystem, parseChangelog, releasesFor } from "../../lib/changelog";
import { Mail, Star } from "lucide-react";
import { shortcutLabel } from "../../lib/hoverTips";
import { openLink, SUGGESTION_EMAIL } from "../../lib/links";
import type { LinkName } from "../../lib/links";
import Logo from "../Logo";
import ReleaseList from "./ReleaseList";

const RELEASES = releasesFor(parseChangelog(changelog), currentSystem());

export function WhatsNewPanel() {
  return <ReleaseList releases={RELEASES} />;
}

const SHORTCUTS: Array<{ group: string; keys: Array<[string, string]> }> = [
  {
    group: "Everywhere",
    keys: [
      ["Mod+S", "Export as PDF"],
      ["Mod+P", "Print"],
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
      ["Alt+←", "Back to the page before a jump"],
      ["Mod+Shift+F", "Full screen"],
      ["Esc", "Leave full screen"],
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

/** Other projects of the two authors that people can try. */
const OTHER_APPS: Array<{ link: LinkName; name: string; hint: string }> = [
  { link: "section-planner", name: "Section Planner", hint: "Class routines for UIU students" },
  { link: "fee-calculator", name: "UIU Installment Calculator", hint: "Fees and their deadlines" },
  { link: "study-rag", name: "StudyRAG", hint: "Ask questions about your notes" },
  { link: "travel-partner", name: "Travel Partner", hint: "Share a ride in Dhaka" },
  { link: "download-manager", name: "Download Manager", hint: "For Ubuntu, early preview" },
  { link: "earbud-manager", name: "Earbud Manager", hint: "CMF Buds on Ubuntu" },
];

export function AboutPanel() {
  return (
    <div className="about">
      <Logo size={72} />
      <strong>PDF Studio</strong>
      <span>Version {__APP_VERSION__}</span>
      <p>
        Made by{" "}
        <button className="link-button" onClick={() => openLink("mim")}>
          Selina Akter Mim
        </button>{" "}
        &amp;{" "}
        <button className="link-button" onClick={() => openLink("ayon")}>
          Hasibur Rahman Ayon
        </button>
      </p>
      <p>
        A free, open-source PDF app. Your files never leave this computer: PDF Studio only goes
        online to look for updates, which you can turn off, and to download LibreOffice or a font if
        you ask for it.
      </p>
      <div className="about-card">
        <Star size={18} />
        <span className="setting-text">
          <strong>Enjoying PDF Studio?</strong>
          <span>A star on GitHub helps other people find it.</span>
        </span>
        <button className="secondary-button" onClick={() => openLink("repository")}>
          Star on GitHub
        </button>
      </div>
      <div className="about-card">
        <Mail size={18} />
        <span className="setting-text">
          <strong>Have a suggestion?</strong>
          <span className="about-email">{SUGGESTION_EMAIL}</span>
        </span>
        <button className="secondary-button" onClick={() => openLink("suggestion")}>
          Send an email
        </button>
      </div>
      <p className="about-apps">
        <span>Also by us:</span>
        {OTHER_APPS.map(({ link, name, hint }) => (
          <button key={link} className="link-button" data-tip={hint} onClick={() => openLink(link)}>
            {name}
          </button>
        ))}
      </p>
      <p>
        Released under the MIT License. Built with LibreOffice, pdf.js, pdf-lib, Tauri, React and
        other open-source projects.
      </p>
    </div>
  );
}
