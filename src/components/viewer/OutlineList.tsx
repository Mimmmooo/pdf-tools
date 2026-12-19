import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import { flattenOutline, sectionOfPage, visibleEntry } from "../../lib/outline";
import type { OutlineEntry, PdfTarget } from "../../lib/outline";

interface OutlineListProps {
  /** Null while the list is being read. */
  outline: OutlineEntry[] | null;
  currentPage: number;
  onSelect: (target: PdfTarget) => void;
}

/** The PDF's own list of sections. A click goes to the section; the one being read is marked. */
export default function OutlineList({ outline, currentPage, onSelect }: OutlineListProps) {
  const flat = useMemo(() => flattenOutline(outline ?? []), [outline]);
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  useEffect(
    () => setFolded(new Set(flat.filter((entry) => entry.folded).map((entry) => entry.id))),
    [flat],
  );
  // Of several sections on one page, the one that was clicked stays marked.
  const [clicked, setClicked] = useState<OutlineEntry | null>(null);
  const section =
    clicked && flat.includes(clicked) && clicked.target?.page === currentPage
      ? clicked
      : sectionOfPage(flat, currentPage);
  const marked = section ? visibleEntry(section.id, folded) : null;

  const list = useRef<HTMLElement>(null);
  useEffect(() => {
    list.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" });
  }, [marked]);

  if (!outline) return <p className="outline-empty">Reading the contents…</p>;
  if (flat.length === 0) {
    return <p className="outline-empty">This PDF has no contents list. Use Pages or search.</p>;
  }

  const toggle = (id: string) =>
    setFolded((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const branch = (entries: OutlineEntry[]) => (
    <ul>
      {entries.map((entry) => {
        const open = !folded.has(entry.id);
        const { target } = entry;
        return (
          <li key={entry.id}>
            <div className={`outline-row${entry.id === marked ? " is-active" : ""}`}>
              {entry.children.length > 0 ? (
                <button
                  className="outline-fold"
                  aria-label={`${open ? "Fold" : "Unfold"} ${entry.title}`}
                  aria-expanded={open}
                  onClick={() => toggle(entry.id)}
                >
                  <ChevronRight size={14} />
                </button>
              ) : (
                <span className="outline-fold" />
              )}
              <button
                className="outline-title"
                aria-current={entry.id === marked ? "location" : undefined}
                disabled={!target && entry.children.length === 0}
                onClick={() => {
                  if (!target) {
                    toggle(entry.id);
                    return;
                  }
                  setClicked(entry);
                  onSelect(target);
                }}
              >
                <span>{entry.title}</span>
                {target && <span className="outline-page">{target.page}</span>}
              </button>
            </div>
            {open && entry.children.length > 0 && branch(entry.children)}
          </li>
        );
      })}
    </ul>
  );
  return (
    <nav className="outline-list" aria-label="Contents" ref={list}>
      {branch(outline)}
    </nav>
  );
}
