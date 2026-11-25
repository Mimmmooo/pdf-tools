export interface PdfTextMatch {
  page: number;
  snippet: string;
}

export function findTextMatches(
  text: string,
  query: string,
  page: number,
  maxResults = 5000,
): PdfTextMatch[] {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  if (!normalizedQuery || maxResults <= 0) return [];

  const normalizedText = text.replace(/\s+/g, " ").trim();
  const lowerText = normalizedText.toLocaleLowerCase();
  const matches: PdfTextMatch[] = [];
  let position = lowerText.indexOf(normalizedQuery);

  while (position !== -1 && matches.length < maxResults) {
    const start = Math.max(0, position - 65);
    const end = Math.min(
      normalizedText.length,
      position + normalizedQuery.length + 95,
    );
    matches.push({
      page,
      snippet: [
        start > 0 ? "…" : "",
        normalizedText.slice(start, end),
        end < normalizedText.length ? "…" : "",
      ].join(""),
    });
    position = lowerText.indexOf(
      normalizedQuery,
      position + normalizedQuery.length,
    );
  }

  return matches;
}
