import { useEffect, useRef, useState } from "react";
import { getObjectData } from "./data/objectData";
import {
  advanceReplay,
  createReplayState,
  isReplayComplete,
  type ReplayState,
} from "./data/replay";
import { WORLD_OBJECTS, type DeskObjectId } from "./data/world";
import { HelpDeskScene } from "./scene/HelpDeskScene";
import { ObjectList } from "./ui/ObjectList";
import { ProvenanceBadge } from "./ui/ProvenanceBadge";
import { ReplayControls } from "./ui/ReplayControls";
import { XRayPanel } from "./ui/XRayPanel";

function statusText(state: ReplayState): string {
  switch (state.phase) {
    case "idle":
      return "Desk idle · the sealed rep booth is empty. Press Run replay to print Packet #1.";
    case "turn1-print":
      return "Packet #1 printed for Rep #1 at the sealed booth.";
    case "turn1-request":
      return "Rep #1 requests the Workshop: bash ls -1.";
    case "turn1-result":
      return "Workshop pinned the bash result back to the case.";
    case "turn2-reprint":
      return "Packet #2 printed with the bash result for Rep #2.";
    case "turn2-reply":
      return "Rep #2 replies: The folder contains README.md, notes/, and ticket-1042.md.";
    case "idle-complete":
      return "Replay complete · desk idle with an empty rep booth.";
  }
}

export default function App() {
  const [selectedId, setSelectedId] = useState<DeskObjectId | null>(null);
  const [replay, setReplay] = useState<ReplayState>(() => createReplayState());
  const [running, setRunning] = useState(false);
  const timerRef = useRef<number | null>(null);
  const lastSelectedRef = useRef<DeskObjectId | null>(null);

  useEffect(() => {
    if (selectedId !== null) {
      lastSelectedRef.current = selectedId;
      return;
    }
    const previous = lastSelectedRef.current;
    if (previous === null) return;
    lastSelectedRef.current = null;
    document
      .querySelector<HTMLButtonElement>(`[data-object-id="${previous}"]`)
      ?.focus();
  }, [selectedId]);

  useEffect(() => {
    if (!running) return;
    if (isReplayComplete(replay)) {
      setRunning(false);
      return;
    }

    const timer = window.setTimeout(() => {
      timerRef.current = null;
      setReplay((current) =>
        isReplayComplete(current) ? current : advanceReplay(current),
      );
    }, 1100);
    timerRef.current = timer;

    return () => {
      window.clearTimeout(timer);
      if (timerRef.current === timer) {
        timerRef.current = null;
      }
    };
  }, [running, replay]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setSelectedId(null);
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  function handleSelect(id: DeskObjectId) {
    setSelectedId(id);
  }

  function handleClose() {
    setSelectedId(null);
  }

  function handleRun() {
    if (running) return;
    if (isReplayComplete(replay)) {
      setReplay(createReplayState());
    }
    setRunning(true);
  }

  function handleReset() {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setRunning(false);
    setReplay(createReplayState());
  }

  const selectedObject =
    selectedId === null
      ? null
      : (WORLD_OBJECTS.find((object) => object.id === selectedId) ?? null);

  return (
    <main className="app-shell">
      <header className="app-header">
        <div>
          <h1>Pi Harness Dissection</h1>
          <p className="app-subtitle">
            A help-desk dissection of the pi 1.10.0 harness.
          </p>
        </div>
        <ProvenanceBadge />
      </header>

      <section className="desk-stage" aria-label="Help desk scene">
        <HelpDeskScene
          state={replay}
          selectedId={selectedId}
          onSelect={handleSelect}
        />

        <div className="overlay overlay--left">
          <div className="overlay--map">
            <ObjectList
              objects={WORLD_OBJECTS}
              selectedId={selectedId}
              onSelect={handleSelect}
            />
          </div>

          {selectedObject ? (
            <div className="overlay--xray">
              <XRayPanel
                object={selectedObject}
                data={getObjectData(replay, selectedObject.id)}
                onClose={handleClose}
              />
            </div>
          ) : null}
        </div>

        <div className="overlay overlay--controls">
          <ReplayControls
            running={running}
            complete={isReplayComplete(replay)}
            onRun={handleRun}
            onReset={handleReset}
          />
        </div>

      </section>

      <p role="status" aria-live="polite" className="replay-status">
        {statusText(replay)}
      </p>
    </main>
  );
}
