import { Canvas, type ThreeEvent } from "@react-three/fiber";
import { PerspectiveCamera, Vector3 } from "three";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { ThreadMessage } from "../data/case";
import type { ReplayState } from "../data/replay";
import { CHECKPOINTS, WORLD_OBJECTS, type DeskObjectId } from "../data/world";

type Vec3 = [number, number, number];

const CAMERA_POSITION: Vec3 = [9.5, 7.5, 13.5];
const CAMERA_FOV = 42;
const CAMERA_NEAR = 0.1;
const CAMERA_FAR = 100;

const CASE_WALL_POS: Vec3 = [-5.4, 0, -3.4];
const PRINTER_POS: Vec3 = [-4.2, 0, 0.4];
const REP_BOOTH_POS: Vec3 = [0.4, 0, -3.2];
const RECORDS_POS: Vec3 = [5, 0, -3.6];
const WORKSHOP_POS: Vec3 = [4.6, 0, 0.4];
const CHECKPOINTS_POS: Vec3 = [-1.5, 0, 3.05];
const PI_BADGE_POS: Vec3 = [2.5, 0, 3.2];
const SOCKET_HEIGHTS = [0.75, 1.15, 1.45, 1.15, 0.75];

type SceneLabelProps = {
  x: number;
  y: number;
  title: string;
  detail?: ReactNode;
  selected?: boolean;
  small?: boolean;
  opacity?: number;
};

type DeskLabel = {
  key: string;
  position: Vec3;
  title: string;
  detail?: ReactNode;
  selected?: boolean;
  small?: boolean;
  opacity?: number;
};

type StationProps = {
  id: DeskObjectId;
  position: Vec3;
  selectedId: DeskObjectId | null;
  onSelect: (id: DeskObjectId) => void;
  ringRadius?: number;
  children: ReactNode;
};

type BlockProps = {
  args: Vec3;
  position: Vec3;
  color: string;
  rotation?: Vec3;
};

function objectLabel(id: DeskObjectId): string {
  return WORLD_OBJECTS.find((object) => object.id === id)?.label ?? id;
}

function SceneLabel({
  x,
  y,
  title,
  detail,
  selected = false,
  small = false,
  opacity = 1,
}: SceneLabelProps) {
  const className = [
    "scene-label",
    selected ? "scene-label--selected" : "",
    small ? "scene-label--small" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={className} style={{ left: `${x}px`, top: `${y}px`, opacity }}>
      <div className="scene-label__card">
        <span className="scene-label__title">{title}</span>
        {detail ? <div className="scene-label__detail">{detail}</div> : null}
      </div>
    </div>
  );
}

function offset(base: Vec3, local: Vec3): Vec3 {
  return [base[0] + local[0], base[1] + local[1], base[2] + local[2]];
}

function Block({ args, position, color, rotation }: BlockProps) {
  return (
    <mesh position={position} rotation={rotation}>
      <boxGeometry args={args} />
      <meshStandardMaterial color={color} roughness={0.78} metalness={0.06} />
    </mesh>
  );
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return false;
    }
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  });

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  return reduced;
}

function useOneShotProgress(
  key: string | number | null,
  reducedMotion: boolean,
  duration: number,
): number {
  const [progress, setProgress] = useState(0);
  const [progressKey, setProgressKey] = useState<string | number | null>(null);
  const finishedKeyRef = useRef<string | number | null>(null);

  useEffect(() => {
    if (key === null) {
      finishedKeyRef.current = null;
      setProgressKey(key);
      setProgress(1);
      return;
    }

    if (reducedMotion || finishedKeyRef.current === key) {
      finishedKeyRef.current = key;
      setProgressKey(key);
      setProgress(1);
      return;
    }

    setProgressKey(key);
    setProgress(0);
    const start = performance.now();
    let frame = 0;

    function tick(now: number) {
      const elapsed = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - elapsed, 3);
      setProgress(eased);
      if (elapsed < 1) {
        frame = requestAnimationFrame(tick);
      } else {
        finishedKeyRef.current = key;
      }
    }

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [key, reducedMotion, duration]);

  if (reducedMotion || key === null) return 1;
  return progressKey === key ? progress : 0;
}

function SelectionRing({ radius }: { radius: number }) {
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.025, 0]}>
      <torusGeometry args={[radius, 0.045, 8, 32]} />
      <meshStandardMaterial color="#f0b35a" emissive="#8a520f" />
    </mesh>
  );
}

function Station({
  id,
  position,
  selectedId,
  onSelect,
  ringRadius = 1.35,
  children,
}: StationProps) {
  const selected = selectedId === id;

  function handleClick(event: ThreeEvent<MouseEvent>) {
    event.stopPropagation();
    onSelect(id);
  }

  return (
    <group position={position} onClick={handleClick}>
      {children}
      {selected ? <SelectionRing radius={ringRadius} /> : null}
    </group>
  );
}

function noteText(message: ThreadMessage): string {
  switch (message.role) {
    case "user":
      return message.content;
    case "toolResult":
      return `${message.toolName} result: ${message.content.map((block) => block.text).join(" ")}`;
    case "assistant":
      return message.content
        .map((block) =>
          block.type === "text"
            ? block.text
            : `${block.name}(${JSON.stringify(block.arguments)})`,
        )
        .join(" ");
  }
}

function CaseWall() {
  return (
    <>
      <Block args={[0.16, 0.9, 0.16]} position={[-1.35, 0.45, 0]} color="#3b2a1f" />
      <Block args={[0.16, 0.9, 0.16]} position={[1.35, 0.45, 0]} color="#3b2a1f" />
      <Block args={[3.2, 2.2, 0.16]} position={[0, 1.9, 0]} color="#3b2a1f" />
      <Block args={[2.95, 1.95, 0.06]} position={[0, 1.9, 0.1]} color="#d8c8a8" />
    </>
  );
}

function PrinterPaper({ paperProgress }: { paperProgress: number }) {
  return (
    <Block
      args={[0.62, 0.025, 0.72]}
      position={[0, 1.44 + paperProgress * 0.24, 0.44 + paperProgress * 0.14]}
      rotation={[-0.95 + paperProgress * 0.6, 0, 0]}
      color="#f3e8d0"
    />
  );
}

function PrinterBench({
  packet,
  paperProgress,
}: {
  packet: ReplayState["packet"];
  paperProgress: number;
}) {
  return (
    <>
      <Block args={[2.2, 0.16, 1.1]} position={[0, 0.84, 0]} color="#4a3525" />
      <Block args={[0.16, 0.82, 0.16]} position={[-0.9, 0.41, 0]} color="#35261b" />
      <Block args={[0.16, 0.82, 0.16]} position={[0.9, 0.41, 0]} color="#35261b" />
      <Block args={[1.25, 0.75, 0.85]} position={[0, 1.3, 0]} color="#3a4656" />
      <Block args={[0.8, 0.08, 0.06]} position={[0, 1.42, 0.44]} color="#101720" />
      <Block args={[0.9, 0.05, 0.5]} position={[0, 0.96, 0.58]} color="#2a3440" />
      {packet ? (
        <PrinterPaper key={packet.number} paperProgress={paperProgress} />
      ) : null}
    </>
  );
}

function RepOccupant({
  rep,
  repProgress,
}: {
  rep: NonNullable<ReplayState["rep"]>;
  repProgress: number;
}) {
  const scale = 0.86 + repProgress * 0.14;

  return (
    <group position={[0, 0.15 + (1 - repProgress) * 0.16, 0.15]} scale={[scale, scale, scale]}>
      <mesh position={[0, 1.1, 0]}>
        <cylinderGeometry args={[0.38, 0.44, 0.95, 12]} />
        <meshStandardMaterial
          color={rep.id === "Rep #1" ? "#5b8def" : "#c084fc"}
          roughness={0.7}
        />
      </mesh>
      <mesh position={[0, 1.78, 0]}>
        <sphereGeometry args={[0.25, 16, 12]} />
        <meshStandardMaterial color="#e7c9a9" roughness={0.8} />
      </mesh>
    </group>
  );
}

function RepBooth({
  rep,
  repProgress,
}: {
  rep: ReplayState["rep"];
  repProgress: number;
}) {
  return (
    <>
      <Block args={[2.6, 0.14, 1.9]} position={[0, 0.07, 0]} color="#2f3a46" />
      <Block args={[2.4, 2.5, 0.12]} position={[0, 1.3, -0.78]} color="#34414f" />
      <Block args={[0.12, 2.5, 1.8]} position={[-1.14, 1.3, 0]} color="#34414f" />
      <Block args={[0.12, 2.5, 1.8]} position={[1.14, 1.3, 0]} color="#34414f" />
      <Block args={[2.5, 0.12, 1.9]} position={[0, 2.6, 0]} color="#2a3541" />
      <mesh position={[0, 1.35, 0.82]}>
        <boxGeometry args={[2.15, 2.15, 0.05]} />
        <meshStandardMaterial
          color="#6fb1d8"
          transparent
          opacity={0.18}
          roughness={0.15}
          metalness={0.1}
        />
      </mesh>
      {rep ? (
        <RepOccupant key={rep.id} rep={rep} repProgress={repProgress} />
      ) : null}
    </>
  );
}

function Records() {
  return (
    <>
      <Block args={[2.2, 0.9, 1.2]} position={[0, 0.45, 0]} color="#3b4654" />
      <Block args={[2.4, 1.7, 0.12]} position={[0, 1.65, -0.55]} color="#29313c" />
      <Block args={[0.12, 1.9, 0.12]} position={[-1.14, 1.55, 0.4]} color="#29313c" />
      <Block args={[0.12, 1.9, 0.12]} position={[1.14, 1.55, 0.4]} color="#29313c" />
      <Block args={[2.6, 0.18, 0.5]} position={[0, 2.6, 0.1]} color="#2a3440" />
      <Block
        args={[0.72, 0.025, 0.55]}
        position={[0, 0.93, 0.2]}
        rotation={[-0.12, 0, 0]}
        color="#f1e4c6"
      />
      <Block args={[0.46, 0.015, 0.025]} position={[0, 0.955, 0.1]} color="#6b7280" />
      <Block args={[0.36, 0.015, 0.025]} position={[-0.05, 0.955, 0.22]} color="#6b7280" />
      <Block args={[0.3, 0.015, 0.025]} position={[-0.08, 0.955, 0.34]} color="#6b7280" />
    </>
  );
}

function Workshop() {
  return (
    <>
      <Block args={[2.4, 0.16, 1.3]} position={[0, 0.86, 0]} color="#4a3525" />
      <Block args={[0.16, 0.84, 0.16]} position={[-0.98, 0.42, 0]} color="#35261b" />
      <Block args={[0.16, 0.84, 0.16]} position={[0.98, 0.42, 0]} color="#35261b" />
      <Block args={[1.5, 0.85, 0.8]} position={[0, 1.38, -0.15]} color="#4b5563" />
      <Block args={[1.04, 0.59, 0.04]} position={[0, 1.55, 0.27]} color="#0b1220" />
    </>
  );
}

function ExtensionCheckpoints() {
  return (
    <>
      <Block args={[3.3, 0.08, 1.8]} position={[0, 0.04, 0]} color="#222b36" />
      <Block args={[3.0, 0.08, 0.4]} position={[0, 0.5, -0.5]} color="#29313c" />
      {CHECKPOINTS.map((name, index) => {
        const x = -1.3 + index * 0.65;
        const y = SOCKET_HEIGHTS[index];
        return (
          <group key={name} position={[x, y, 0.18]}>
            <Block args={[0.34, 0.38, 0.14]} position={[0, 0, 0]} color="#374151" />
            <Block args={[0.18, 0.16, 0.06]} position={[0, 0, 0.1]} color="#0b1220" />
          </group>
        );
      })}
    </>
  );
}

function PiBadge() {
  return (
    <>
      <mesh position={[0, 0.15, 0]}>
        <cylinderGeometry args={[0.65, 0.8, 0.3, 24]} />
        <meshStandardMaterial color="#2c3745" roughness={0.8} />
      </mesh>
      <mesh position={[0, 0.6, 0]}>
        <cylinderGeometry args={[0.18, 0.18, 0.5, 12]} />
        <meshStandardMaterial color="#3b4654" roughness={0.7} />
      </mesh>
      <mesh position={[0, 1.15, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.55, 0.55, 0.12, 32]} />
        <meshStandardMaterial color="#f0b35a" roughness={0.55} metalness={0.2} />
      </mesh>
      <mesh position={[0, 1.15, 0.01]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.36, 0.36, 0.14, 24]} />
        <meshStandardMaterial color="#1b2028" roughness={0.75} />
      </mesh>
    </>
  );
}

function buildDeskLabels(
  state: ReplayState,
  selectedId: DeskObjectId | null,
  paperProgress: number,
  repProgress: number,
): DeskLabel[] {
  const labels: DeskLabel[] = [
    {
      key: "case-wall",
      position: offset(CASE_WALL_POS, [0, 3.85, 0.15]),
      title: objectLabel("case-wall"),
      selected: selectedId === "case-wall",
      detail: (
        <ul className="case-notes">
          {state.thread.map((message, index) => (
            <li
              key={`${message.timestamp}-${index}`}
              className={`case-note case-note--${message.role}`}
            >
              {noteText(message)}
            </li>
          ))}
        </ul>
      ),
    },
    {
      key: "printer",
      position: offset(PRINTER_POS, [0, 2.8, 0]),
      title: objectLabel("printer"),
      detail: state.packet ? `Packet #${state.packet.number}` : "idle",
      selected: selectedId === "printer",
    },
  ];

  if (state.packet) {
    labels.push({
      key: "packet",
      position: offset(PRINTER_POS, [
        0,
        1.72 + paperProgress * 0.33,
        0.46 + paperProgress * 0.16,
      ]),
      title: `Packet #${state.packet.number}`,
      small: true,
      selected: selectedId === "printer",
      opacity: 0.25 + paperProgress * 0.75,
    });
  }

  labels.push(
    {
      key: "rep-booth",
      position: offset(REP_BOOTH_POS, [0, 3.2, 0]),
      title: objectLabel("rep-booth"),
      detail: state.rep ? "occupied" : "sealed · empty",
      selected: selectedId === "rep-booth",
    },
    {
      key: "records",
      position: offset(RECORDS_POS, [0, 3.0, 0]),
      title: objectLabel("records"),
      detail: "read form · idle",
      selected: selectedId === "records",
    },
    {
      key: "workshop",
      position: offset(WORKSHOP_POS, [0, 2.65, 0]),
      title: objectLabel("workshop"),
      selected: selectedId === "workshop",
      detail: (
        <>
          <span>{`${state.workshop.command} · ${state.workshop.status}`}</span>
          {state.workshop.status === "done" && state.workshop.output ? (
            <pre className="scene-output">{state.workshop.output}</pre>
          ) : null}
        </>
      ),
    },
    {
      key: "checkpoints",
      position: offset(CHECKPOINTS_POS, [1.9, 2.78, 0]),
      title: objectLabel("checkpoints"),
      selected: selectedId === "checkpoints",
      detail: (
        <>
          <span>inert · not wired</span>
          <ul className="checkpoint-list">
            {CHECKPOINTS.map((name) => (
              <li key={name}>{name}</li>
            ))}
          </ul>
        </>
      ),
    },
  );

  if (state.rep) {
    labels.push({
      key: "rep",
      position: offset(REP_BOOTH_POS, [0, 2.05 + repProgress * 0.15, 0.1]),
      title: state.rep.id,
      small: true,
      selected: selectedId === "rep-booth",
      opacity: 0.25 + repProgress * 0.75,
    });
  }

  labels.push({
    key: "pi-badge",
    position: offset(PI_BADGE_POS, [0, 2.05, 0]),
    title: objectLabel("pi-badge"),
    detail: "pinned snapshot",
    selected: selectedId === "pi-badge",
  });

  return labels;
}

function LabelOverlay({ labels }: { labels: DeskLabel[] }) {
  const layerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    const update = () => setSize({ width: layer.clientWidth, height: layer.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(layer);
    return () => observer.disconnect();
  }, []);

  const projections: Array<{ x: number; y: number; visible: boolean } | null> = [];
  if (size.width > 0 && size.height > 0) {
    const camera = new PerspectiveCamera(
      CAMERA_FOV,
      size.width / size.height,
      CAMERA_NEAR,
      CAMERA_FAR,
    );
    camera.position.set(...CAMERA_POSITION);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
    const vector = new Vector3();
    for (const label of labels) {
      vector.set(...label.position).project(camera);
      projections.push({
        x: ((vector.x + 1) / 2) * size.width,
        y: ((1 - vector.y) / 2) * size.height,
        visible: vector.z >= -1 && vector.z <= 1,
      });
    }
  }

  return (
    <div ref={layerRef} className="scene-label-layer">
      {labels.map((label, index) => {
        const projection = projections[index];
        if (!projection || !projection.visible) return null;
        return (
          <SceneLabel
            key={label.key}
            x={projection.x}
            y={projection.y}
            title={label.title}
            detail={label.detail}
            selected={label.selected}
            small={label.small}
            opacity={label.opacity}
          />
        );
      })}
    </div>
  );
}

export function HelpDeskScene({ state, selectedId, onSelect }: {
  state: ReplayState;
  selectedId: DeskObjectId | null;
  onSelect: (id: DeskObjectId) => void;
}) {
  const reducedMotion = usePrefersReducedMotion();
  const paperProgress = useOneShotProgress(
    state.packet?.number ?? null,
    reducedMotion,
    520,
  );
  const repProgress = useOneShotProgress(
    state.rep?.id ?? null,
    reducedMotion,
    420,
  );
  const labels = buildDeskLabels(state, selectedId, paperProgress, repProgress);

  return (
    <div className="help-desk">
      <Canvas
        frameloop="demand"
        camera={{ position: CAMERA_POSITION, fov: CAMERA_FOV, near: CAMERA_NEAR, far: CAMERA_FAR }}
        dpr={[1, 2]}
        gl={{ antialias: true }}
      >
        <color attach="background" args={["#0e141b"]} />
        <fog attach="fog" args={["#0e141b", 18, 32]} />
        <ambientLight intensity={1.15} />
        <directionalLight position={[6, 10, 8]} intensity={1.8} />
        <directionalLight position={[-6, 6, -4]} intensity={0.7} color="#9fc7ff" />
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[20, 16]} />
          <meshStandardMaterial color="#18212c" roughness={0.95} />
        </mesh>
        <gridHelper args={[20, 20, "#334155", "#1f2a37"]} position={[0, 0.004, 0]} />

        <Station
          id="case-wall"
          position={CASE_WALL_POS}
          selectedId={selectedId}
          onSelect={onSelect}
          ringRadius={1.9}
        >
          <CaseWall />
        </Station>

        <Station
          id="printer"
          position={PRINTER_POS}
          selectedId={selectedId}
          onSelect={onSelect}
        >
          <PrinterBench packet={state.packet} paperProgress={paperProgress} />
        </Station>

        <Station
          id="rep-booth"
          position={REP_BOOTH_POS}
          selectedId={selectedId}
          onSelect={onSelect}
          ringRadius={1.55}
        >
          <RepBooth rep={state.rep} repProgress={repProgress} />
        </Station>

        <Station
          id="records"
          position={RECORDS_POS}
          selectedId={selectedId}
          onSelect={onSelect}
          ringRadius={1.5}
        >
          <Records />
        </Station>

        <Station
          id="workshop"
          position={WORKSHOP_POS}
          selectedId={selectedId}
          onSelect={onSelect}
        >
          <Workshop />
        </Station>

        <Station
          id="checkpoints"
          position={CHECKPOINTS_POS}
          selectedId={selectedId}
          onSelect={onSelect}
          ringRadius={2.1}
        >
          <ExtensionCheckpoints />
        </Station>

        <Station
          id="pi-badge"
          position={PI_BADGE_POS}
          selectedId={selectedId}
          onSelect={onSelect}
        >
          <PiBadge />
        </Station>
      </Canvas>
      <LabelOverlay labels={labels} />
    </div>
  );
}
