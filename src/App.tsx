import { useEffect, useState } from "react";
import { FilePlus2, Moon, Sun } from "lucide-react";
import { getInitialDarkMode } from "./theme";

const THEME_STORAGE_KEY = "pdf-studio-theme";

export default function App() {
  const [dark, setDark] = useState(() =>
    getInitialDarkMode(
      window.localStorage.getItem(THEME_STORAGE_KEY),
      window.matchMedia("(prefers-color-scheme: dark)").matches,
    ),
  );

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    window.localStorage.setItem(THEME_STORAGE_KEY, dark ? "dark" : "light");
  }, [dark]);

  return (
    <main className="app">
      <header>
        <strong>▣ PDF Studio</strong>
        <button
          aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
          aria-pressed={dark}
          onClick={() => setDark((value) => !value)}
        >
          {dark ? <Sun /> : <Moon />}
        </button>
      </header>
      <section>
        <div className="symbol">
          <FilePlus2 size={30} />
        </div>
        <h1>Your PDFs, all in one place</h1>
        <p>Open PDFs to view and organize them. Your files stay on your device.</p>
        <div className="drop">Drop a PDF here to get started</div>
      </section>
      <footer>Offline-first · Private by design</footer>
    </main>
  );
}
