import { useState } from "react";
import type { DragEvent } from "react";
import { FilePlus2, Upload } from "lucide-react";

interface HomeScreenProps {
  busy: boolean;
  onOpen: () => void;
  onConvert: () => void;
  onDropFiles: (files: FileList) => void;
}

export default function HomeScreen({ busy, onOpen, onConvert, onDropFiles }: HomeScreenProps) {
  const [isDragging, setIsDragging] = useState(false);

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(false);
    if (event.dataTransfer.files.length > 0) onDropFiles(event.dataTransfer.files);
  };

  return (
    <section className="home">
      <div className="symbol">
        <FilePlus2 size={30} />
      </div>
      <h1>Your PDFs, all in one place</h1>
      <p>Open a PDF to get started. Your files stay on your device.</p>

      <div
        className={`drop-zone${isDragging ? " is-dragging" : ""}`}
        onDragEnter={(event) => {
          event.preventDefault();
          setIsDragging(true);
        }}
        onDragOver={(event) => {
          event.preventDefault();
          event.dataTransfer.dropEffect = "copy";
        }}
        onDragLeave={(event) => {
          const nextTarget = event.relatedTarget;
          if (!(nextTarget instanceof Node) || !event.currentTarget.contains(nextTarget)) {
            setIsDragging(false);
          }
        }}
        onDrop={handleDrop}
      >
        <Upload size={25} />
        <strong>Drop PDFs here</strong>
        <span>or choose files from your device</span>
        <button className="primary-button" onClick={onOpen} disabled={busy}>
          {busy ? "Opening…" : "Open PDF"}
        </button>
      </div>
      <button className="link-button home-convert" onClick={onConvert}>
        Convert Word, PowerPoint, Excel or images to PDF
      </button>
    </section>
  );
}
