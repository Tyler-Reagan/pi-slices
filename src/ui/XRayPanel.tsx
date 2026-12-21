import type { DeskObject } from "../data/world";
import { getExcerpt } from "../snapshot/snapshot";

type XRayPanelProps = {
  object: DeskObject;
  data: unknown;
  onClose: () => void;
};

function numberedExcerpt(file: string, start: number, end: number): string {
  return getExcerpt(file, start, end)
    .split("\n")
    .map((line, index) => `${String(start + index).padStart(4, " ")}  ${line}`)
    .join("\n");
}

export function XRayPanel({ object, data, onClose }: XRayPanelProps) {
  return (
    <aside aria-label={`${object.label} x-ray`} className="xray-panel">
      <header className="xray-header">
        <h2>{object.label}</h2>
        <button type="button" onClick={onClose}>
          Close
        </button>
      </header>
      <p className="xray-role">{object.role}</p>
      <div className="xray-sources">
        {object.sources.map((source, index) => (
          <section
            key={`${source.file}:${source.start}-${source.end}-${index}`}
            className="xray-source"
          >
            <div className="xray-source-meta">
              {`${source.file}:${source.start}-${source.end}`}
            </div>
            <pre className="xray-excerpt">
              {numberedExcerpt(source.file, source.start, source.end)}
            </pre>
          </section>
        ))}
      </div>
      <pre data-testid="xray-data">{JSON.stringify(data, null, 2) ?? "null"}</pre>
    </aside>
  );
}
