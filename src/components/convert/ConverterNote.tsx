import { selectConverterMissing, useConverterStore } from "../../store/converterStore";
import { ConverterProgressBar } from "../ConverterDialog";

/**
 * Shown where something needs LibreOffice and it is not there: says so, with a button to
 * install it, or the progress while it is being installed.
 */
export default function ConverterNote({ task, children }: { task: string; children: string }) {
  const missing = useConverterStore(selectConverterMissing);
  const installing = useConverterStore((state) => state.installing);
  const ask = useConverterStore((state) => state.ask);
  if (!missing) return null;
  return (
    <div className="converter-note">
      {installing ? (
        <ConverterProgressBar />
      ) : (
        <>
          <span>{children}</span>
          <button className="link-button" onClick={() => ask({ task })}>
            Get LibreOffice
          </button>
        </>
      )}
    </div>
  );
}
