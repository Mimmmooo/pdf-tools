import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { SECTIONS } from "./sections";
import type { SettingsSection } from "./sections";
import { AboutPanel, ShortcutsPanel, WhatsNewPanel } from "./InfoPanels";
import PreferencesPanel from "./PreferencesPanel";
import ThemesPanel from "./ThemesPanel";
import UpdatesPanel from "./UpdatesPanel";

interface SettingsDialogProps {
  section: SettingsSection;
  onSectionChange: (section: SettingsSection) => void;
  onClose: () => void;
  onInstallUpdate: () => void;
  onUninstall: () => void;
}

/** Themes, preferences, updates and help in one window, opened from the question-mark menu. */
export default function SettingsDialog({
  section,
  onSectionChange,
  onClose,
  onInstallUpdate,
  onUninstall,
}: SettingsDialogProps) {
  const title = SECTIONS.find((entry) => entry.id === section)?.title;
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="modal-backdrop">
          <Dialog.Content
            className="modal settings"
            aria-describedby={undefined}
            // Keys pressed here must not reach the viewer's shortcuts (Delete, zoom, undo…).
            onKeyDown={(event) => event.stopPropagation()}
          >
            <nav className="settings-nav" aria-label="Settings sections">
              {SECTIONS.map(({ id, title: name, icon: Icon }) => (
                <button
                  key={id}
                  aria-current={id === section ? "page" : undefined}
                  onClick={() => onSectionChange(id)}
                >
                  <Icon size={16} /> {name}
                </button>
              ))}
            </nav>
            <div className="settings-main">
              <header className="settings-heading">
                <Dialog.Title>{title}</Dialog.Title>
                <Dialog.Close className="tool-button" aria-label="Close settings">
                  <X size={17} />
                </Dialog.Close>
              </header>
              <div className="settings-body" key={section}>
                {section === "themes" && <ThemesPanel />}
                {section === "preferences" && <PreferencesPanel onUninstall={onUninstall} />}
                {section === "updates" && <UpdatesPanel onInstall={onInstallUpdate} />}
                {section === "whats-new" && <WhatsNewPanel />}
                {section === "shortcuts" && <ShortcutsPanel />}
                {section === "about" && <AboutPanel />}
              </div>
            </div>
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
