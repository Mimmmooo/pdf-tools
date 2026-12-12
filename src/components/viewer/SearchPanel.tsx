import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Search } from "lucide-react";
import type { PDFDocumentProxy } from "../../lib/pdfjs";
import { findTextMatches } from "../../pdfSearch";
import type { PdfTextMatch } from "../../pdfSearch";

const MAX_RESULTS = 500;

interface SearchPanelProps {
  pdf: PDFDocumentProxy;
  onSelectPage: (pageNumber: number) => void;
}

async function pageText(pdf: PDFDocumentProxy, pageNumber: number): Promise<string> {
  const page = await pdf.getPage(pageNumber);
  const content = await page.getTextContent();
  return content.items.map((item) => ("str" in item ? item.str : "")).join(" ");
}

/** Full-document text search; results link to their pages. */
export default function SearchPanel({ pdf, onSelectPage }: SearchPanelProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PdfTextMatch[] | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const searchId = useRef(0);

  // Cancel a running search when the document changes or the panel closes.
  useEffect(() => {
    return () => {
      searchId.current += 1;
    };
  }, [pdf]);

  const runSearch = async (event: FormEvent) => {
    event.preventDefault();
    const id = ++searchId.current;
    if (!query.trim()) {
      setResults(null);
      return;
    }

    const found: PdfTextMatch[] = [];
    setResults([]);
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      if (searchId.current !== id) return;
      setProgress(pageNumber);
      try {
        const remaining = MAX_RESULTS - found.length;
        found.push(
          ...findTextMatches(await pageText(pdf, pageNumber), query, pageNumber, remaining),
        );
      } catch {
        // Skip pages whose text cannot be extracted.
      }
      if (found.length >= MAX_RESULTS) break;
      if (pageNumber % 10 === 0) setResults([...found]);
    }
    if (searchId.current !== id) return;
    setResults(found);
    setProgress(null);
  };

  return (
    <div className="search-panel">
      <form className="search-form" onSubmit={(event) => void runSearch(event)}>
        <Search size={15} />
        <input
          type="search"
          value={query}
          placeholder="Search this PDF"
          aria-label="Search text in this PDF"
          onChange={(event) => setQuery(event.target.value)}
        />
      </form>

      {progress !== null && (
        <p className="search-status">
          Searching page {progress} of {pdf.numPages}…
        </p>
      )}
      {results !== null && progress === null && (
        <p className="search-status">
          {results.length === 0
            ? "No matches found. Scanned PDFs have no searchable text."
            : `${results.length}${results.length >= MAX_RESULTS ? "+" : ""} ${results.length === 1 ? "match" : "matches"}`}
        </p>
      )}

      <ol className="search-results">
        {results?.map((result, index) => (
          <li key={`${result.page}-${index}`}>
            <button onClick={() => onSelectPage(result.page)}>
              <strong>Page {result.page}</strong>
              <span>{result.snippet}</span>
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}
