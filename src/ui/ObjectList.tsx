import type { DeskObject, DeskObjectId } from "../data/world";

type ObjectListProps = {
  objects: readonly DeskObject[];
  selectedId: DeskObjectId | null;
  onSelect: (id: DeskObjectId) => void;
};

export function ObjectList({ objects, selectedId, onSelect }: ObjectListProps) {
  return (
    <nav aria-label="Desk map" className="object-list">
      <h2>Desk map</h2>
      <ul>
        {objects.map((object) => (
          <li key={object.id}>
            <button
              type="button"
              data-object-id={object.id}
              aria-pressed={selectedId === object.id}
              onClick={() => onSelect(object.id)}
            >
              {object.label}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
