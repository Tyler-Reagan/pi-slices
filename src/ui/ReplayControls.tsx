type ReplayControlsProps = {
  running: boolean;
  complete: boolean;
  onRun: () => void;
  onReset: () => void;
};

export function ReplayControls({
  running,
  complete,
  onRun,
  onReset,
}: ReplayControlsProps) {
  return (
    <div className="replay-controls" role="group" aria-label="Replay controls">
      <button
        type="button"
        onClick={onRun}
        aria-disabled={running}
        title={complete ? "Replay complete" : undefined}
      >
        Run replay
      </button>
      <button type="button" onClick={onReset}>
        Reset
      </button>
    </div>
  );
}
