import { PROVENANCE } from "../snapshot/snapshot";

export function ProvenanceBadge() {
  return (
    <div className="provenance-badge" aria-label="Snapshot provenance">
      <span>{`pi ${PROVENANCE.version}`}</span>
      <span>{PROVENANCE.license}</span>
      <span>{PROVENANCE.extractedAt}</span>
    </div>
  );
}
