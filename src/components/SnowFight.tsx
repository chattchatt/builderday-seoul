"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Html, useAnimations, useGLTF } from "@react-three/drei";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { clone as skeletonClone } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import { FLOOR, MD, Room, Safe, Snowfall, TABLES, charUrl } from "@/components/Room3D";

// ---------- game rules (edit here) ----------
const SPAWN = { x: 0, z: 9.6, th: Math.PI }; // back of the room, facing the front screen
const SPEED = 4.2;
const TURN = 2.6;
const MY_HP = 3;
const BOT_HP = 3;
const THROW_GAP = 0.45;
const BOTS = [
  { name: "Frosty", char: "male-c" },
  { name: "Rudolph", char: "female-b" },
  { name: "Elf Kim", char: "male-e" },
  { name: "Jack Frost", char: "female-d" },
  { name: "Mrs. Claus", char: "male-g" },
];

// ---------- types ----------
type Bot = {
  name: string;
  url: string;
  pos: THREE.Vector3;
  th: number;
  target: { x: number; z: number };
  hp: number;
  frozenUntil: number;
  nextThrow: number;
  moving: boolean;
};
type Ball = { pos: THREE.Vector3; vel: THREE.Vector3; owner: string; by: string; born: number; alive: boolean };
type Peer = { name: string; url: string; pos: THREE.Vector3; tx: number; tz: number; th: number; score: number };

function blocked(x: number, z: number) {
  if (x < FLOOR.x0 + 0.5 || x > FLOOR.x1 - 0.5 || z < FLOOR.z0 + 0.5 || z > FLOOR.z1 - 0.5) return true;
  for (const t of TABLES) if (Math.abs(x - t.x) < t.w / 2 + 0.3 && Math.abs(z - t.z) < 0.68) return true;
  return false;
}
function randomFree() {
  for (let i = 0; i < 60; i++) {
    const x = FLOOR.x0 + 1 + Math.random() * (FLOOR.x1 - FLOOR.x0 - 2);
    const z = FLOOR.z0 + 1 + Math.random() * (FLOOR.z1 - FLOOR.z0 - 3);
    if (!blocked(x, z)) return { x, z };
  }
  return { x: 0, z: 10 };
}
const now = () => performance.now() / 1000;

// ---------- characters ----------
function Anim({ url, anim }: { url: string; anim: string }) {
  const { scene, animations } = useGLTF(url);
  const obj = useMemo(() => skeletonClone(scene), [scene]);
  const ref = useRef<THREE.Group>(null);
  const { actions } = useAnimations(animations, ref);
  useEffect(() => {
    const a = actions[anim] ?? actions["idle"];
    a?.reset().fadeIn(0.15).play();
    return () => {
      a?.fadeOut(0.15);
    };
  }, [actions, anim]);
  return (
    <group ref={ref}>
      <primitive object={obj} scale={2.6} />
    </group>
  );
}

function Body({ url, anim, color }: { url: string; anim: string; color: string }) {
  return (
    <Safe>
      <Suspense
        fallback={
          <mesh position={[0, 0.8, 0]}>
            <capsuleGeometry args={[0.3, 0.9, 4, 12]} />
            <meshStandardMaterial color={color} />
          </mesh>
        }
      >
        <Anim url={url} anim={anim} />
      </Suspense>
    </Safe>
  );
}

function Label({ text, sub, me }: { text: string; sub?: string; me?: boolean }) {
  return (
    <Html position={[0, 2.25, 0]} center zIndexRange={[20, 0]}>
      <div className="pointer-events-none flex flex-col items-center whitespace-nowrap">
        {sub && <div className="text-[11px] font-black text-[#bfe3ff] drop-shadow">{sub}</div>}
        <div className={`rounded px-1.5 py-0.5 text-[12px] font-bold ${me ? "bg-white text-black" : "bg-black/65 text-white"}`}>{text}</div>
      </div>
    </Html>
  );
}

type GameState = {
  started: boolean;
  me: { pos: THREE.Vector3; th: number; moving: boolean; alive: boolean };
  bots: Bot[];
  balls: Ball[];
  peers: Map<string, Peer>;
  input: { f: boolean; b: boolean; l: boolean; r: boolean; fire: boolean };
  lastThrow: number;
  lastTrack: number;
};

function BotView({ G, i }: { G: GameState; i: number }) {
  const ref = useRef<THREE.Group>(null);
  const [anim, setAnim] = useState("idle");
  const [hp, setHp] = useState(BOT_HP);
  const last = useRef("idle");
  useFrame(() => {
    const b = G.bots[i];
    if (!ref.current || !b) return;
    ref.current.position.copy(b.pos);
    ref.current.rotation.y = b.th;
    const a = b.frozenUntil > now() ? "die" : b.moving ? "walk" : "idle";
    if (a !== last.current) {
      last.current = a;
      setAnim(a);
    }
    if (b.hp !== hp) setHp(b.hp);
  });
  const b = G.bots[i];
  return (
    <group ref={ref}>
      <Body url={b.url} anim={anim} color="#9ad" />
      <Label text={`🤖 ${b.name}`} sub={anim === "die" ? "FROZEN ❄️" : "❤️".repeat(Math.max(0, hp))} />
    </group>
  );
}

function PeerView({ G, id }: { G: GameState; id: string }) {
  const ref = useRef<THREE.Group>(null);
  const [anim, setAnim] = useState("idle");
  const last = useRef("idle");
  useFrame((_, dt) => {
    const p = G.peers.get(id);
    if (!ref.current || !p) return;
    const dx = p.tx - p.pos.x;
    const dz = p.tz - p.pos.z;
    const d = Math.hypot(dx, dz);
    const step = Math.min(d, SPEED * 1.2 * dt);
    if (d > 0.02) p.pos.set(p.pos.x + (dx / d) * step, 0, p.pos.z + (dz / d) * step);
    ref.current.position.copy(p.pos);
    ref.current.rotation.y = p.th;
    const a = d > 0.05 ? "walk" : "idle";
    if (a !== last.current) {
      last.current = a;
      setAnim(a);
    }
  });
  const p = G.peers.get(id);
  if (!p) return null;
  return (
    <group ref={ref}>
      <Body url={p.url} anim={anim} color="#e63946" />
      <Label text={p.name} sub={p.score ? `❄️ ${p.score}` : undefined} />
    </group>
  );
}

function MeView({ G, url, name }: { G: GameState; url: string; name: string }) {
  const ref = useRef<THREE.Group>(null);
  const [anim, setAnim] = useState("idle");
  const last = useRef("idle");
  useFrame(() => {
    if (!ref.current) return;
    ref.current.position.copy(G.me.pos);
    ref.current.rotation.y = G.me.th;
    const a = !G.me.alive ? "die" : G.me.moving ? "walk" : "idle";
    if (a !== last.current) {
      last.current = a;
      setAnim(a);
    }
  });
  return (
    <group ref={ref}>
      <Body url={url} anim={anim} color="#ffd23f" />
      <Label text={`You · ${name}`} me />
    </group>
  );
}

const POOL = 48;
function World({
  G,
  onHitMe,
  onScore,
  sendThrow,
  sendTrack,
}: {
  G: GameState;
  onHitMe: (by: string) => void;
  onScore: () => void;
  sendThrow: (b: Ball) => void;
  sendTrack: () => void;
}) {
  const { camera } = useThree();
  const pool = useRef<(THREE.Mesh | null)[]>([]);
  const camWant = useMemo(() => new THREE.Vector3(), []);
  const look = useMemo(() => new THREE.Vector3(), []);
  const center = useMemo(() => new THREE.Vector3((FLOOR.x0 + FLOOR.x1) / 2, 0, 0), []);

  useFrame(({ clock }, rawDt) => {
    const dt = Math.min(rawDt, 0.05);
    const t = now();
    const me = G.me;

    // --- me ---
    if (G.started && me.alive) {
      const inp = G.input;
      if (inp.l) me.th += TURN * dt;
      if (inp.r) me.th -= TURN * dt;
      const dir = (inp.f ? 1 : 0) - (inp.b ? 0.6 : 0);
      me.moving = dir !== 0;
      if (dir) {
        const nx = me.pos.x + Math.sin(me.th) * SPEED * dir * dt;
        const nz = me.pos.z + Math.cos(me.th) * SPEED * dir * dt;
        if (!blocked(nx, me.pos.z)) me.pos.x = nx;
        if (!blocked(me.pos.x, nz)) me.pos.z = nz;
      }
      if (inp.fire && t - G.lastThrow > THROW_GAP) {
        G.lastThrow = t;
        const fx = Math.sin(me.th);
        const fz = Math.cos(me.th);
        const ball: Ball = {
          pos: new THREE.Vector3(me.pos.x + fx * 0.6, 1.6, me.pos.z + fz * 0.6),
          vel: new THREE.Vector3(fx * 14, 3.2, fz * 14),
          owner: "me",
          by: "You",
          born: t,
          alive: true,
        };
        G.balls.push(ball);
        sendThrow(ball);
      }
      if (t - G.lastTrack > (me.moving ? 0.25 : 2)) {
        G.lastTrack = t;
        sendTrack();
      }
    } else {
      me.moving = false;
    }

    // --- camera ---
    if (G.started) {
      const fx = Math.sin(me.th);
      const fz = Math.cos(me.th);
      // stay inside the walls so the room is always in view
      camWant.set(
        Math.max(FLOOR.x0 + 0.4, Math.min(FLOOR.x1 - 0.4, me.pos.x - fx * 4.2)),
        3.0,
        Math.max(FLOOR.z0 + 0.4, Math.min(FLOOR.z1 - 0.4, me.pos.z - fz * 4.2)),
      );
      camera.position.lerp(camWant, 1 - Math.pow(0.001, dt));
      look.set(me.pos.x + fx * 3, 1.1, me.pos.z + fz * 3);
      camera.lookAt(look);
    } else {
      const a = clock.getElapsedTime() * 0.12;
      camera.position.set(center.x + Math.sin(a) * 19, 12, Math.cos(a) * 19);
      camera.lookAt(center);
    }

    // --- bots ---
    for (let i = 0; i < G.bots.length; i++) {
      const b = G.bots[i];
      if (b.frozenUntil > t) {
        b.moving = false;
        continue;
      }
      if (b.hp <= 0) {
        const s = randomFree();
        b.pos.set(s.x, 0, s.z);
        b.hp = BOT_HP;
        b.target = randomFree();
      }
      const dx = b.target.x - b.pos.x;
      const dz = b.target.z - b.pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.4) {
        b.target = randomFree();
        b.moving = false;
      } else {
        const nx = b.pos.x + (dx / d) * 2.1 * dt;
        const nz = b.pos.z + (dz / d) * 2.1 * dt;
        let moved = false;
        if (!blocked(nx, b.pos.z)) {
          b.pos.x = nx;
          moved = true;
        }
        if (!blocked(b.pos.x, nz)) {
          b.pos.z = nz;
          moved = true;
        }
        if (!moved) b.target = randomFree();
        b.moving = moved;
        b.th = Math.atan2(dx, dz);
      }
      const tx = me.pos.x - b.pos.x;
      const tz = me.pos.z - b.pos.z;
      const md = Math.hypot(tx, tz);
      if (G.started && me.alive && md < 8 && t > b.nextThrow) {
        b.nextThrow = t + 2.6 + Math.random() * 2.4;
        b.th = Math.atan2(tx, tz);
        const flight = md / 12;
        const wob = () => (Math.random() - 0.5) * 2.6;
        G.balls.push({
          pos: new THREE.Vector3(b.pos.x, 1.6, b.pos.z),
          vel: new THREE.Vector3((tx + wob()) / flight, 0.5 * 9.8 * 0.6 * flight + (-0.4) / flight, (tz + wob()) / flight),
          owner: `bot:${i}`,
          by: b.name,
          born: t,
          alive: true,
        });
      }
    }

    // --- snowballs ---
    for (const ball of G.balls) {
      if (!ball.alive) continue;
      ball.vel.y -= 9.8 * 0.6 * dt;
      ball.pos.addScaledVector(ball.vel, dt);
      if (ball.pos.y < 0.05 || t - ball.born > 3 || (ball.pos.y < 0.8 && blocked(ball.pos.x, ball.pos.z))) {
        ball.alive = false;
        continue;
      }
      if (ball.owner !== "me" && G.started && me.alive) {
        if (Math.hypot(ball.pos.x - me.pos.x, ball.pos.z - me.pos.z) < 0.6 && ball.pos.y < 2.1) {
          ball.alive = false;
          onHitMe(ball.by);
          continue;
        }
      }
      if (ball.owner === "me") {
        for (const b of G.bots) {
          if (b.frozenUntil > t) continue;
          if (Math.hypot(ball.pos.x - b.pos.x, ball.pos.z - b.pos.z) < 0.65 && ball.pos.y < 2.1) {
            ball.alive = false;
            b.hp -= 1;
            if (b.hp <= 0) b.frozenUntil = t + 3;
            onScore();
            break;
          }
        }
        if (!ball.alive) continue;
        for (const p of G.peers.values()) {
          if (Math.hypot(ball.pos.x - p.pos.x, ball.pos.z - p.pos.z) < 0.65 && ball.pos.y < 2.1) {
            ball.alive = false;
            onScore();
            break;
          }
        }
      }
    }
    G.balls = G.balls.filter((b) => b.alive);
    for (let i = 0; i < POOL; i++) {
      const m = pool.current[i];
      if (!m) continue;
      const b = G.balls[i];
      m.visible = !!b;
      if (b) m.position.copy(b.pos);
    }
  });

  return (
    <group>
      {Array.from({ length: POOL }, (_, i) => (
        <mesh key={i} ref={(el) => {
            pool.current[i] = el;
          }} visible={false}>
          <sphereGeometry args={[0.17, 12, 12]} />
          <meshStandardMaterial color="#ffffff" emissive="#dfefff" emissiveIntensity={0.5} />
        </mesh>
      ))}
    </group>
  );
}

// ---------- main ----------
export default function SnowFight() {
  const [myId, setMyId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [started, setStarted] = useState(false);
  const [hp, setHp] = useState(MY_HP);
  const [score, setScore] = useState(0);
  const [frozen, setFrozen] = useState(false);
  const [splat, setSplat] = useState<{ at: number; by: string } | null>(null);
  const [peerIds, setPeerIds] = useState<string[]>([]);
  const [board, setBoard] = useState<{ name: string; score: number }[]>([]);

  const chRef = useRef<RealtimeChannel | null>(null);
  const scoreRef = useRef(0);
  const nameRef = useRef("");

  const G = useRef<GameState>({
    started: false,
    me: { pos: new THREE.Vector3(SPAWN.x, 0, SPAWN.z), th: SPAWN.th, moving: false, alive: true },
    bots: BOTS.map((b) => {
      const s = randomFree();
      return {
        name: b.name,
        url: `${MD}/characters/character-${b.char}.glb`,
        pos: new THREE.Vector3(s.x, 0, Math.min(s.z, 6)),
        th: 0,
        target: randomFree(),
        hp: BOT_HP,
        frozenUntil: 0,
        nextThrow: 3 + Math.random() * 3,
        moving: false,
      };
    }),
    balls: [],
    peers: new Map(),
    input: { f: false, b: false, l: false, r: false, fire: false },
    lastThrow: 0,
    lastTrack: 0,
  }).current;

  useEffect(() => {
    const id = localStorage.getItem("sf-id") ?? crypto.randomUUID();
    localStorage.setItem("sf-id", id);
    setMyId(id);
    setName(localStorage.getItem("sf-name") ?? "");
  }, []);

  // keyboard
  useEffect(() => {
    const map: Record<string, keyof GameState["input"]> = {
      ArrowUp: "f",
      w: "f",
      ArrowDown: "b",
      s: "b",
      ArrowLeft: "l",
      a: "l",
      ArrowRight: "r",
      d: "r",
      " ": "fire",
    };
    const set = (e: KeyboardEvent, v: boolean) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT") return;
      const k = map[e.key.length === 1 ? e.key.toLowerCase() : e.key];
      if (!k) return;
      e.preventDefault();
      G.input[k] = v;
    };
    const dn = (e: KeyboardEvent) => set(e, true);
    const up = (e: KeyboardEvent) => set(e, false);
    window.addEventListener("keydown", dn);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", dn);
      window.removeEventListener("keyup", up);
    };
  }, [G]);

  // realtime: presence = who is playing and where, broadcast = snowballs
  useEffect(() => {
    if (!myId) return;
    const ch = supabase.channel("snow-fight", { config: { presence: { key: myId }, broadcast: { self: false } } });
    ch.on("presence", { event: "sync" }, () => {
      const st = ch.presenceState() as unknown as Record<string, Array<{ name: string; x: number; z: number; th: number; score: number }>>;
      const ids: string[] = [];
      const rows: { name: string; score: number }[] = [];
      for (const [k, metas] of Object.entries(st)) {
        const m = metas[metas.length - 1];
        if (!m) continue;
        rows.push({ name: m.name, score: m.score ?? 0 });
        if (k === myId) continue;
        ids.push(k);
        const p = G.peers.get(k);
        if (p) {
          p.tx = m.x;
          p.tz = m.z;
          p.th = m.th;
          p.score = m.score ?? 0;
          p.name = m.name;
        } else {
          G.peers.set(k, { name: m.name, url: charUrl(k), pos: new THREE.Vector3(m.x, 0, m.z), tx: m.x, tz: m.z, th: m.th, score: m.score ?? 0 });
        }
      }
      for (const k of [...G.peers.keys()]) if (!ids.includes(k)) G.peers.delete(k);
      setPeerIds(ids);
      setBoard(rows.sort((a, b) => b.score - a.score).slice(0, 3));
    });
    ch.on("broadcast", { event: "throw" }, ({ payload }) => {
      const p = payload as { from: string; by: string; px: number; py: number; pz: number; vx: number; vy: number; vz: number };
      G.balls.push({
        pos: new THREE.Vector3(p.px, p.py, p.pz),
        vel: new THREE.Vector3(p.vx, p.vy, p.vz),
        owner: `peer:${p.from}`,
        by: p.by,
        born: now(),
        alive: true,
      });
    });
    ch.subscribe();
    chRef.current = ch;
    return () => {
      chRef.current = null;
      supabase.removeChannel(ch);
    };
  }, [myId, G]);

  const sendTrack = () => {
    if (!chRef.current || !G.started) return;
    chRef.current.track({ name: nameRef.current, x: G.me.pos.x, z: G.me.pos.z, th: G.me.th, score: scoreRef.current });
  };
  const sendThrow = (b: Ball) => {
    chRef.current?.send({
      type: "broadcast",
      event: "throw",
      payload: { from: myId, by: nameRef.current, px: b.pos.x, py: b.pos.y, pz: b.pos.z, vx: b.vel.x, vy: b.vel.y, vz: b.vel.z },
    });
  };
  const onScore = () => {
    scoreRef.current += 1;
    setScore(scoreRef.current);
    G.lastTrack = 0;
  };
  const onHitMe = (by: string) => {
    setSplat({ at: Date.now(), by });
    setHp((h) => {
      const n = h - 1;
      if (n <= 0) {
        G.me.alive = false;
        setFrozen(true);
        setTimeout(() => {
          G.me.pos.set(SPAWN.x, 0, SPAWN.z);
          G.me.th = SPAWN.th;
          G.me.alive = true;
          setFrozen(false);
          setHp(MY_HP);
          G.lastTrack = 0;
        }, 2500);
      }
      return Math.max(0, n);
    });
  };

  useEffect(() => {
    if (!splat) return;
    const t = setTimeout(() => setSplat(null), 1600);
    return () => clearTimeout(t);
  }, [splat]);

  const start = () => {
    const n = name.trim().slice(0, 10) || `Snow${Math.floor(Math.random() * 900 + 100)}`;
    localStorage.setItem("sf-name", n);
    nameRef.current = n;
    setName(n);
    G.started = true;
    setStarted(true);
    G.lastTrack = 0;
  };

  const hold = (k: keyof GameState["input"]) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      G.input[k] = true;
    },
    onPointerUp: () => (G.input[k] = false),
    onPointerLeave: () => (G.input[k] = false),
    onPointerCancel: () => (G.input[k] = false),
  });

  return (
    <div className="fixed inset-0 select-none overflow-hidden bg-[#0e1626] text-white" style={{ touchAction: "none" }}>
      <Canvas camera={{ position: [3, 12, 19], fov: 60, near: 0.1, far: 200 }} dpr={[1, 2]}>
        <color attach="background" args={["#0e1626"]} />
        <fog attach="fog" args={["#0e1626", 22, 55]} />
        <ambientLight intensity={0.9} />
        <directionalLight position={[6, 14, 8]} intensity={1.4} />
        <hemisphereLight args={["#bcd4ff", "#3b2f22", 0.5]} />
        <Room phase="intro" onFloor={() => {}} />
        <Snowfall boost={1} />
        {G.bots.map((_, i) => (
          <BotView key={i} G={G} i={i} />
        ))}
        {peerIds.map((id) => (
          <PeerView key={id} G={G} id={id} />
        ))}
        {started && myId && <MeView G={G} url={charUrl(myId)} name={name} />}
        <World G={G} onHitMe={onHitMe} onScore={onScore} sendThrow={sendThrow} sendTrack={sendTrack} />
      </Canvas>

      {/* HUD */}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 bg-gradient-to-b from-black/60 to-transparent px-3 pb-6 pt-3">
        <div>
          <div className="text-xl font-black leading-none">You Wanna Fight? 🎄</div>
          <div className="mt-1 text-xs text-white/80">This room, in 3D. Walk around and snowball everyone.</div>
        </div>
        <div className="text-right text-[12px] leading-tight">
          {started && (
            <>
              <div className="font-black">❄️ Hits {score}</div>
              <div>{"❤️".repeat(hp)}{"🤍".repeat(MY_HP - hp)}</div>
            </>
          )}
          <div className="text-white/80">
            <span className="text-[#3ecf8e]">●</span> {peerIds.length + (started ? 1 : 0)} playing
          </div>
        </div>
      </div>
      {board.length > 0 && board[0].score > 0 && (
        <div className="pointer-events-none absolute left-3 top-16 rounded-lg bg-black/45 px-2 py-1 text-[11px]">
          Top throwers · {board.filter((b) => b.score > 0).map((b, i) => `${i + 1}. ${b.name} ❄️${b.score}`).join("  ")}
        </div>
      )}

      {frozen && (
        <div className="pointer-events-none absolute inset-x-0 top-1/3 text-center text-3xl font-black text-[#bfe3ff] drop-shadow-[0_0_10px_#000]">
          FROZEN! Respawning…
        </div>
      )}

      {splat && (
        <div className="pointer-events-none absolute inset-0 z-[45] animate-[fadeout_1.6s_ease-in_forwards]">
          {[
            [20, 35, 140],
            [65, 25, 110],
            [45, 60, 170],
          ].map(([x, y, r], i) => (
            <div
              key={i}
              className="absolute rounded-full"
              style={{
                left: `${x}%`,
                top: `${y}%`,
                width: r,
                height: r * 0.85,
                transform: "translate(-50%, -50%)",
                background: "radial-gradient(circle at 40% 35%, #ffffff 0%, #f4f9ff 55%, rgba(230,242,255,0.6) 75%, transparent 78%)",
              }}
            />
          ))}
          <div className="absolute inset-x-0 top-[42%] text-center text-xl font-black text-[#0e1626] drop-shadow-[0_0_8px_white]">
            {splat.by} got you! ❄️
          </div>
        </div>
      )}

      {/* controls */}
      {started && (
        <>
          <div className="absolute bottom-5 left-4 grid grid-cols-3 grid-rows-2 gap-1.5">
            <div />
            <button {...hold("f")} className="h-14 w-14 rounded-xl bg-white/20 text-2xl font-black active:bg-white/40">▲</button>
            <div />
            <button {...hold("l")} className="h-14 w-14 rounded-xl bg-white/20 text-2xl font-black active:bg-white/40">◀</button>
            <button {...hold("b")} className="h-14 w-14 rounded-xl bg-white/20 text-2xl font-black active:bg-white/40">▼</button>
            <button {...hold("r")} className="h-14 w-14 rounded-xl bg-white/20 text-2xl font-black active:bg-white/40">▶</button>
          </div>
          <button
            {...hold("fire")}
            className="absolute bottom-6 right-5 h-24 w-24 rounded-full bg-[#dff0ff] text-4xl font-black text-[#0e1626] shadow-xl active:scale-95"
          >
            ❄️
          </button>
          <div className="pointer-events-none absolute bottom-1 left-1/2 hidden -translate-x-1/2 text-[11px] text-white/60 md:block">
            Arrow keys / WASD to move · Space to throw
          </div>
        </>
      )}

      {!started && (
        <div className="absolute inset-x-0 bottom-0 z-40 flex justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-[#17203a]/95 p-4 shadow-2xl">
            <div className="text-2xl font-black">You Wanna Fight? 🎄</div>
            <p className="mt-1 text-sm text-white/85">
              The Builder Day Seoul room, rebuilt in 3D, and it is snowing. Spawn at the back, walk around, and snowball the bots and everyone else who is online.
            </p>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && start()}
              maxLength={10}
              placeholder="Nickname"
              className="mt-3 w-full rounded-lg bg-white px-3 py-2 text-base text-black outline-none"
            />
            <button onClick={start} className="mt-2 w-full rounded-lg bg-[#3ecf8e] py-2.5 text-lg font-black text-black">
              Spawn & play
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
