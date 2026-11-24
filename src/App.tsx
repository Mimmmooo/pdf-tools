import { useEffect, useState } from "react";
import { FilePlus2, Moon, Sun } from "lucide-react";

export default function App() {
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const [dark, setDark] = useState(prefersDark);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  return (
    <main className="app">
      <header>
        <strong>▣ PDF Studio</strong>
        <button
          aria-label="Toggle theme"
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
