import type { ReleaseNotes } from "../../lib/changelog";

/** What changed in each version. */
export default function ReleaseList({ releases }: { releases: ReleaseNotes[] }) {
  return (
    <div className="release-list">
      {releases.map((release) => (
        <section key={release.version}>
          <h3>
            Version {release.version}
            {release.date && <time>{release.date}</time>}
          </h3>
          <ul>
            {release.items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
