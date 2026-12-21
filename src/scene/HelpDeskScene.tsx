import { Canvas, type ThreeEvent } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import type { ThreadMessage } from "../data/case";
import type { ReplayState } from "../data/replay";
import { CHECKPOINTS, WORLD_OBJECTS, type DeskObjectId } from "../data/world";

type Vec3 = [number, number, number];

type SceneLabelProps = {
  position: Vec3;
  title: string;
  detail?: ReactNode;
  selected?: boolean;
  small?: boolean;
  style?: CSSProperties;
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
  position,
  title,
  detail,
  selected = false,
  small = false,
  style,
}: SceneLabelProps) {
  const className = [
    "scene-label",
    selected ? "scene-label--selected" : "",
    small ? "scene-label--small" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <Html
      position={position}
      center
      pointerEvents="none"
      style={{ pointerEvents: "none", ...style }}
      className={className}
    >
      <div className="scene-label__card">
        <span className="scene-label__title">{title}</span>
        {detail ? <div className="scene-label__detail">{detail}</div> : null}
      </div>
    </Html>
  );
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

function useOneShotProgress(reducedMotion: boolean, duration: number): number {
  const [progress, setProgress] = useState(reducedMotion ? 1 : 0);

  useEffect(() => {
    if (reducedMotion) {
      setProgress(1);
      return;
    }

    setProgress(0);
    const start = performance.now();
    let frame = 0;

    function tick(now: number) {
      const elapsed = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - elapsed, 3);
      setProgress(eased);
      if (elapsed < 1) {
        frame = requestAnimationFrame(tick);
      }
    }

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [reducedMotion, duration]);

  return reducedMotion ? 1 : progress;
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

function CaseWall({ thread, selected }: { thread: ThreadMessage[]; selected: boolean }) {
  return (
    <>
      <Block args={[0.16, 0.9, 0.16]} position={[-1.35, 0.45, 0]} color="#3b2a1f" />
      <Block args={[0.16, 0.9, 0.16]} position={[1.35, 0.45, 0]} color="#3b2a1f" />
      <Block args={[3.2, 2.2, 0.16]} position={[0, 1.9, 0]} color="#3b2a1f" />
      <Block args={[2.95, 1.95, 0.06]} position={[0, 1.9, 0.1]} color="#d8c8a8" />
      <SceneLabel
        position={[0, 3.25, 0.15]}
        title={objectLabel("case-wall")}
        selected={selected}
        detail={
          <ul className="case-notes">
            {thread.map((message, index) => (
              <li
                key={`${message.timestamp}-${index}`}
                className={`case-note case-note--${message.role}`}
              >
                {noteText(message)}
              </li>
            ))}
          </ul>
        }
      />
    </>
  );
}

function PrinterPaper({
  packetNumber,
  selected,
  reducedMotion,
}: {
  packetNumber: 1 | 2;
  selected: boolean;
  reducedMotion: boolean;
}) {
  const paperProgress = useOneShotProgress(reducedMotion, 520);

  return (
    <>
      <Block
        args={[0.62, 0.025, 0.72]}
        position={[
          0,
          1.44 + paperProgress * 0.24,
          0.44 + paperProgress * 0.14,
        ]}
        rotation={[-0.95 + paperProgress * 0.6, 0, 0]}
        color="#f3e8d0"
      />
      <SceneLabel
        position={[
          0,
          1.72 + paperProgress * 0.33,
          0.46 + paperProgress * 0.16,
        ]}
        title={`Packet #${packetNumber}`}
        small
        selected={selected}
        style={{ opacity: 0.25 + paperProgress * 0.75 }}
      />
    </>
  );
}

function PrinterBench({
  packet,
  selected,
  reducedMotion,
}: {
  packet: ReplayState["packet"];
  selected: boolean;
  reducedMotion: boolean;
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
        <PrinterPaper
          key={packet.number}
          packetNumber={packet.number}
          selected={selected}
          reducedMotion={reducedMotion}
        />
      ) : null}
      <SceneLabel
        position={[0, 2.8, 0]}
        title={objectLabel("printer")}
        detail={packet ? `Packet #${packet.number}` : "idle"}
        selected={selected}
      />
    </>
  );
}

function RepOccupant({
  rep,
  selected,
  reducedMotion,
}: {
  rep: NonNullable<ReplayState["rep"]>;
  selected: boolean;
  reducedMotion: boolean;
}) {
  const repProgress = useOneShotProgress(reducedMotion, 420);

  return (
    <group
      position={[0, 0.15 + (1 - repProgress) * 0.16, 0.15]}
      scale={[
        0.86 + repProgress * 0.14,
        0.86 + repProgress * 0.14,
        0.86 + repProgress * 0.14,
      ]}
    >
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
      <SceneLabel
        position={[0, 2.05 + repProgress * 0.15, 0.1]}
        title={rep.id}
        small
        selected={selected}
        style={{ opacity: 0.25 + repProgress * 0.75 }}
      />
    </group>
  );
}

function RepBooth({
  rep,
  selected,
  reducedMotion,
}: {
  rep: ReplayState["rep"];
  selected: boolean;
  reducedMotion: boolean;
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
        <RepOccupant
          key={rep.id}
          rep={rep}
          selected={selected}
          reducedMotion={reducedMotion}
        />
      ) : null}
      <SceneLabel
        position={[0, 3.2, 0]}
        title={objectLabel("rep-booth")}
        detail={rep ? "occupied" : "sealed · empty"}
        selected={selected}
      />
    </>
  );
}

function Records({ selected }: { selected: boolean }) {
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
      <SceneLabel
        position={[0, 3.0, 0]}
        title={objectLabel("records")}
        detail="read form · idle"
        selected={selected}
      />
    </>
  );
}

function Workshop({
  workshop,
  selected,
}: {
  workshop: ReplayState["workshop"];
  selected: boolean;
}) {
  return (
    <>
      <Block args={[2.4, 0.16, 1.3]} position={[0, 0.86, 0]} color="#4a3525" />
      <Block args={[0.16, 0.84, 0.16]} position={[-0.98, 0.42, 0]} color="#35261b" />
      <Block args={[0.16, 0.84, 0.16]} position={[0.98, 0.42, 0]} color="#35261b" />
      <Block args={[1.5, 0.85, 0.8]} position={[0, 1.38, -0.15]} color="#4b5563" />
      <Block args={[1.04, 0.59, 0.04]} position={[0, 1.55, 0.27]} color="#0b1220" />
      <SceneLabel
        position={[0, 2.65, 0]}
        title={objectLabel("workshop")}
        selected={selected}
        detail={
          <>
            <span>{`${workshop.command} · ${workshop.status}`}</span>
            {workshop.status === "done" && workshop.output ? (
              <pre className="scene-output">{workshop.output}</pre>
            ) : null}
          </>
        }
      />
    </>
  );
}

function ExtensionCheckpoints({ selected }: { selected: boolean }) {
  const socketHeights = [0.75, 1.15, 1.45, 1.15, 0.75];
  return (
    <>
      <Block args={[3.3, 0.08, 1.8]} position={[0, 0.04, 0]} color="#222b36" />
      <Block args={[3.0, 0.08, 0.4]} position={[0, 0.5, -0.5]} color="#29313c" />
      {CHECKPOINTS.map((name, index) => {
        const x = -1.3 + index * 0.65;
        const y = socketHeights[index];
        return (
          <group key={name} position={[x, y, 0.18]}>
            <Block args={[0.34, 0.38, 0.14]} position={[0, 0, 0]} color="#374151" />
            <Block args={[0.18, 0.16, 0.06]} position={[0, 0, 0.1]} color="#0b1220" />
            <SceneLabel
              position={[0, 0.42, 0.08]}
              title={name}
              small
              selected={selected}
            />
          </group>
        );
      })}
      <SceneLabel
        position={[0, 2.3, 0]}
        title={objectLabel("checkpoints")}
        detail="inert · not wired"
        selected={selected}
      />
    </>
  );
}

function PiBadge({ selected }: { selected: boolean }) {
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
      <SceneLabel
        position={[0, 2.05, 0]}
        title={objectLabel("pi-badge")}
        detail="pinned snapshot"
        selected={selected}
      />
    </>
  );
}

export function HelpDeskScene({ state, selectedId, onSelect }: {
  state: ReplayState;
  selectedId: DeskObjectId | null;
  onSelect: (id: DeskObjectId) => void;
}) {
  const reducedMotion = usePrefersReducedMotion();

  return (
    <div className="help-desk">
      <Canvas
        frameloop="demand"
        camera={{ position: [9.5, 7.5, 13.5], fov: 42, near: 0.1, far: 100 }}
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
          position={[-5.4, 0, -3.4]}
          selectedId={selectedId}
          onSelect={onSelect}
          ringRadius={1.9}
        >
          <CaseWall thread={state.thread} selected={selectedId === "case-wall"} />
        </Station>

        <Station
          id="printer"
          position={[-4.2, 0, 0.4]}
          selectedId={selectedId}
          onSelect={onSelect}
        >
          <PrinterBench
            packet={state.packet}
            selected={selectedId === "printer"}
            reducedMotion={reducedMotion}
          />
        </Station>

        <Station
          id="rep-booth"
          position={[0.4, 0, -3.2]}
          selectedId={selectedId}
          onSelect={onSelect}
          ringRadius={1.55}
        >
          <RepBooth
            rep={state.rep}
            selected={selectedId === "rep-booth"}
            reducedMotion={reducedMotion}
          />
        </Station>

        <Station
          id="records"
          position={[5, 0, -3.6]}
          selectedId={selectedId}
          onSelect={onSelect}
          ringRadius={1.5}
        >
          <Records selected={selectedId === "records"} />
        </Station>

        <Station
          id="workshop"
          position={[4.6, 0, 0.4]}
          selectedId={selectedId}
          onSelect={onSelect}
        >
          <Workshop workshop={state.workshop} selected={selectedId === "workshop"} />
        </Station>

        <Station
          id="checkpoints"
          position={[-1.5, 0, 3.05]}
          selectedId={selectedId}
          onSelect={onSelect}
          ringRadius={2.1}
        >
          <ExtensionCheckpoints selected={selectedId === "checkpoints"} />
        </Station>

        <Station
          id="pi-badge"
          position={[2.5, 0, 3.2]}
          selectedId={selectedId}
          onSelect={onSelect}
        >
          <PiBadge selected={selectedId === "pi-badge"} />
        </Station>
      </Canvas>
    </div>
  );
}
