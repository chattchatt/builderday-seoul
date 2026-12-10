"use client";

import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";

// ---------- room (meters; stage is toward -z) ----------
const HALF_W = 14;
const HALF_D = 10;
const EYE = 1.25;
const ONLINE = { x0: 7, x1: 13, z0: 6, z1: 9 }; // "online corner" for people not at the venue
const SKY = new THREE.Vector3(0, 14, -6);

type Box = { x: number; z: number; w: number; d: number; h: number; color: string };
const FURNITURE: Box[] = [
  { x: 0, z: -8, w: 11, d: 3.4, h: 0.5, color: "#2a2f3a" }, // stage
  { x: -9.5, z: 7.5, w: 4, d: 1.3, h: 0.85, color: "#7a5a3a" }, // snack table
  { x: -6, z: -1, w: 3, d: 1.1, h: 0.75, color: "#d6d1c8" },
  { x: 0, z: -1, w: 3, d: 1.1, h: 0.75, color: "#d6d1c8" },
  { x: 6, z: -1, w: 3, d: 1.1, h: 0.75, color: "#d6d1c8" },
  { x: -6, z: 3, w: 3, d: 1.1, h: 0.75, color: "#d6d1c8" },
  { x: 0, z: 3, w: 3, d: 1.1, h: 0.75, color: "#d6d1c8" },
  { x: 6, z: 3, w: 3, d: 1.1, h: 0.75, color: "#d6d1c8" },
  { x: 12.2, z: 1, w: 1.2, d: 4, h: 0.55, color: "#4b5468" }, // sofa
];

const GIFTS = [
  { e: "🎁", name: "Surprise gift", msg: "Merry Christmas!" },
  { e: "☕", name: "Hot coffee", msg: "Coffee's on me. Keep building!" },
  { e: "🍪", name: "Gingerbread", msg: "Sugar boost incoming" },
  { e: "🧦", name: "Santa socks", msg: "Warm feet, hot code" },
  { e: "⭐", name: "Room MVP", msg: "You're the MVP of this room" },
  { e: "🔥", name: "Deploy charm", msg: "May your deploy pass first try" },
];

// ---------- types ----------
type Seat = { x: number; z: number } | null;
type Person = { id: string; name: string; color: string; seat: Seat };
type GiftMsg = {
  id: string;
  from: string; // "" for a secret Santa
  fromName: string | null;
  to: string;
  toName: string;
  e: string;
  name: string;
  msg: string;
  sx: number;
  sy: number;
  sz: number;
  tx: number;
  tz: number;
};
type GiftRow = { to_id: string; to_name: string };
type Phase = "intro" | "pick" | "seated";

function colorFor(id: string) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `hsl(${h % 360}, 75%, 62%)`;
}
const clampX = (v: number) => Math.max(-HALF_W + 0.8, Math.min(HALF_W - 0.8, v));
const clampZ = (v: number) => Math.max(-HALF_D + 0.8, Math.min(HALF_D - 0.8, v));

// ---------- device orientation (phone as a window into the room) ----------
const orient = { alpha: 0, beta: 90, gamma: 0, has: false, alpha0: null as number | null };
const _euler = new THREE.Euler();
const _q0 = new THREE.Quaternion();
const _q1 = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5));
const _zee = new THREE.Vector3(0, 0, 1);
function orientationQuat(out: THREE.Quaternion) {
  const d = THREE.MathUtils.DEG2RAD;
  const a = (orient.alpha - (orient.alpha0 ?? orient.alpha)) * d;
  const screenAngle = (typeof screen !== "undefined" && screen.orientation ? screen.orientation.angle : 0) * d;
  _euler.set(orient.beta * d, a, -orient.gamma * d, "YXZ");
  out.setFromEuler(_euler);
  out.multiply(_q1);
  out.multiply(_q0.setFromAxisAngle(_zee, -screenAngle));
  return out;
}
async function enableOrientation(): Promise<boolean> {
  const DOE = (typeof window !== "undefined" ? window.DeviceOrientationEvent : undefined) as
    | (typeof DeviceOrientationEvent & { requestPermission?: () => Promise<string> })
    | undefined;
  if (!DOE) return false;
  try {
    if (typeof DOE.requestPermission === "function") {
      const r = await DOE.requestPermission();
      if (r !== "granted") return false;
    }
  } catch {
    return false;
  }
  window.addEventListener("deviceorientation", (e) => {
    if (e.alpha == null || e.beta == null || e.gamma == null) return;
    orient.alpha = e.alpha;
    orient.beta = e.beta;
    orient.gamma = e.gamma;
    orient.has = true;
  });
  return true;
}

// ---------- 3D pieces ----------
function useScreenTexture() {
  return useMemo(() => {
    const c = document.createElement("canvas");
    c.width = 1024;
    c.height = 360;
    const g = c.getContext("2d")!;
    g.fillStyle = "#07130e";
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = "#3ecf8e";
    g.font = "bold 92px -apple-system, Helvetica, Arial, sans-serif";
    g.textAlign = "center";
    g.fillText("BUILDER DAY", 512, 150);
    g.fillStyle = "#ffffff";
    g.font = "bold 64px -apple-system, Helvetica, Arial, sans-serif";
    g.fillText("SEOUL · ROOM SANTA 🎅", 512, 260);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }, []);
}

function Tree({ x, z }: { x: number; z: number }) {
  const star = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    if (star.current) star.current.rotation.y = clock.getElapsedTime();
  });
  return (
    <group position={[x, 0, z]}>
      <mesh position={[0, 0.3, 0]}>
        <cylinderGeometry args={[0.18, 0.22, 0.6, 12]} />
        <meshStandardMaterial color="#6b4423" />
      </mesh>
      {[0, 1, 2].map((i) => (
        <mesh key={i} position={[0, 1 + i * 0.75, 0]}>
          <coneGeometry args={[1.3 - i * 0.35, 1.3, 16]} />
          <meshStandardMaterial color="#1f7a4d" />
        </mesh>
      ))}
      <mesh ref={star} position={[0, 3.05, 0]}>
        <octahedronGeometry args={[0.22]} />
        <meshStandardMaterial color="#ffd23f" emissive="#ffd23f" emissiveIntensity={1.5} />
      </mesh>
      <pointLight position={[0, 2, 0]} color="#ffcf7a" intensity={6} distance={6} />
    </group>
  );
}

function Room({ phase, onFloor }: { phase: Phase; onFloor: (x: number, z: number) => void }) {
  const screenTex = useScreenTexture();
  const down = (e: ThreeEvent<PointerEvent>) => {
    if (phase !== "pick") return;
    e.stopPropagation();
    onFloor(clampX(e.point.x), clampZ(e.point.z));
  };
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} onPointerDown={down}>
        <planeGeometry args={[HALF_W * 2, HALF_D * 2]} />
        <meshStandardMaterial color="#9e978d" />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[(ONLINE.x0 + ONLINE.x1) / 2, 0.01, (ONLINE.z0 + ONLINE.z1) / 2]}>
        <planeGeometry args={[ONLINE.x1 - ONLINE.x0, ONLINE.z1 - ONLINE.z0]} />
        <meshStandardMaterial color="#3b4a6b" />
      </mesh>
      <Html position={[(ONLINE.x0 + ONLINE.x1) / 2, 0.05, ONLINE.z1 - 0.3]} center zIndexRange={[1, 0]}>
        <div className="pointer-events-none whitespace-nowrap text-[10px] font-bold text-white/80">ONLINE CORNER</div>
      </Html>
      {/* walls */}
      <mesh position={[0, 2, -HALF_D]}>
        <boxGeometry args={[HALF_W * 2, 4, 0.3]} />
        <meshStandardMaterial color="#ece8e1" />
      </mesh>
      <mesh position={[0, 2, HALF_D]}>
        <boxGeometry args={[HALF_W * 2, 4, 0.3]} />
        <meshStandardMaterial color="#ece8e1" />
      </mesh>
      <mesh position={[-HALF_W, 2, 0]}>
        <boxGeometry args={[0.3, 4, HALF_D * 2]} />
        <meshStandardMaterial color="#dcd7cf" />
      </mesh>
      <mesh position={[HALF_W, 2, 0]}>
        <boxGeometry args={[0.3, 4, HALF_D * 2]} />
        <meshStandardMaterial color="#cfd6e3" />
      </mesh>
      {/* big screen */}
      <mesh position={[0, 2.5, -HALF_D + 0.18]}>
        <planeGeometry args={[8, 2.8]} />
        <meshBasicMaterial map={screenTex} toneMapped={false} />
      </mesh>
      {FURNITURE.map((b, i) => (
        <mesh key={i} position={[b.x, b.h / 2, b.z]} onPointerDown={down}>
          <boxGeometry args={[b.w, b.h, b.d]} />
          <meshStandardMaterial color={b.color} />
        </mesh>
      ))}
      <Tree x={-10.5} z={-7.5} />
      <Tree x={10.5} z={-7.5} />
    </group>
  );
}

function Avatar({
  p,
  count,
  isMe,
  onTap,
}: {
  p: { name: string; color: string; seat: Seat };
  count: number;
  isMe?: boolean;
  onTap?: () => void;
}) {
  if (!p.seat) return null;
  const click = (e: ThreeEvent<MouseEvent>) => {
    if (!onTap || e.delta > 10) return;
    e.stopPropagation();
    onTap();
  };
  return (
    <group position={[p.seat.x, 0, p.seat.z]}>
      <group onClick={click}>
        <mesh position={[0, 0.65, 0]}>
          <capsuleGeometry args={[0.32, 0.6, 4, 12]} />
          <meshStandardMaterial color={p.color} />
        </mesh>
        <mesh position={[0, 1.38, 0]}>
          <sphereGeometry args={[0.27, 16, 16]} />
          <meshStandardMaterial color="#f2d6bd" />
        </mesh>
        {/* santa hat */}
        <mesh position={[0, 1.7, 0]}>
          <coneGeometry args={[0.22, 0.42, 14]} />
          <meshStandardMaterial color="#e63946" />
        </mesh>
        <mesh position={[0, 1.93, 0]}>
          <sphereGeometry args={[0.07, 10, 10]} />
          <meshStandardMaterial color="#ffffff" />
        </mesh>
      </group>
      {!isMe && (
        <Html position={[0, 2.25, 0]} center zIndexRange={[20, 0]}>
          <div className="pointer-events-none flex flex-col items-center whitespace-nowrap">
            {count > 0 && <div className="rounded-full bg-[#e63946] px-1.5 text-[11px] font-black text-white">🎁 {count}</div>}
            <div className="rounded bg-black/65 px-1.5 py-0.5 text-[12px] font-bold text-white">{p.name}</div>
          </div>
        </Html>
      )}
    </group>
  );
}

function Reindeer({ g }: { g: GiftMsg }) {
  const ref = useRef<THREE.Group>(null);
  const born = useRef<number | null>(null);
  const a = useMemo(() => new THREE.Vector3(g.sx, g.sy, g.sz), [g]);
  const b = useMemo(() => new THREE.Vector3(g.tx, 1.6, g.tz), [g]);
  useFrame(({ clock }) => {
    if (born.current == null) born.current = clock.getElapsedTime();
    const t = Math.min(1, (clock.getElapsedTime() - born.current) / 1.8);
    const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    if (ref.current) {
      ref.current.position.lerpVectors(a, b, e);
      ref.current.position.y += Math.sin(Math.PI * e) * 3;
    }
  });
  return (
    <group ref={ref} position={[g.sx, g.sy, g.sz]}>
      <Html center zIndexRange={[40, 30]}>
        <div className="pointer-events-none whitespace-nowrap text-4xl drop-shadow-[0_0_12px_rgba(255,255,255,0.95)]">
          🦌<span className="text-2xl">{g.e}</span>
        </div>
      </Html>
    </group>
  );
}

function CameraRig({
  phase,
  seat,
  gyro,
  drag,
}: {
  phase: Phase;
  seat: Seat;
  gyro: boolean;
  drag: React.MutableRefObject<{ yaw: number; pitch: number }>;
}) {
  const { camera } = useThree();
  const want = useMemo(() => new THREE.Vector3(), []);
  const q = useMemo(() => new THREE.Quaternion(), []);
  const e = useMemo(() => new THREE.Euler(0, 0, 0, "YXZ"), []);
  const m = useMemo(() => new THREE.Matrix4(), []);
  const up = useMemo(() => new THREE.Vector3(0, 1, 0), []);
  const center = useMemo(() => new THREE.Vector3(0, 0, 0), []);
  useFrame(({ clock }, dt) => {
    const k = 1 - Math.pow(0.02, dt);
    if (phase === "intro") {
      const t = clock.getElapsedTime() * 0.12;
      want.set(Math.sin(t) * 17, 11, Math.cos(t) * 17);
      camera.position.lerp(want, k);
      m.lookAt(camera.position, center, up);
      q.setFromRotationMatrix(m);
      camera.quaternion.slerp(q, k);
      return;
    }
    if (phase === "pick" || !seat) {
      want.set(0, 24, 9);
      camera.position.lerp(want, k);
      m.lookAt(camera.position, center, up);
      q.setFromRotationMatrix(m);
      camera.quaternion.slerp(q, k);
      return;
    }
    want.set(seat.x, EYE, seat.z);
    camera.position.lerp(want, k);
    if (gyro && orient.has) {
      if (orient.alpha0 == null) orient.alpha0 = orient.alpha;
      orientationQuat(q);
    } else {
      e.set(drag.current.pitch, drag.current.yaw, 0, "YXZ");
      q.setFromEuler(e);
    }
    camera.quaternion.slerp(q, Math.min(1, k * 1.6));
  });
  return null;
}

// ---------- main ----------
export default function Room3D() {
  const [myId, setMyId] = useState<string | null>(null);
  const [me, setMe] = useState<{ id: string; name: string; color: string } | null>(null);
  const [phase, setPhase] = useState<Phase>("intro");
  const [nameInput, setNameInput] = useState("");
  const [seat, setSeat] = useState<Seat>(null);
  const [gyro, setGyro] = useState(false);
  const [people, setPeople] = useState<Person[]>([]);
  const [target, setTarget] = useState<Person | null>(null);
  const [custom, setCustom] = useState("");
  const [secret, setSecret] = useState(true);
  const [inbox, setInbox] = useState<GiftMsg[]>([]);
  const [opened, setOpened] = useState<GiftMsg | null>(null);
  const [flights, setFlights] = useState<GiftMsg[]>([]);
  const [rows, setRows] = useState<GiftRow[]>([]);
  const [toast, setToast] = useState<string | null>(null);

  const chRef = useRef<RealtimeChannel | null>(null);
  const meRef = useRef(me);
  meRef.current = me;
  const seatRef = useRef(seat);
  seatRef.current = seat;
  const lastSent = useRef(0);
  const drag = useRef({ yaw: 0, pitch: 0 });
  const dragFrom = useRef<{ x: number; y: number; yaw: number; pitch: number } | null>(null);

  useEffect(() => {
    const id = localStorage.getItem("rs-id") ?? crypto.randomUUID();
    localStorage.setItem("rs-id", id);
    setMyId(id);
    const name = localStorage.getItem("rs-name");
    if (name) setNameInput(name);
  }, []);

  const join = async (online: boolean) => {
    if (!myId) return;
    const id = myId;
    const name = nameInput.trim().slice(0, 10) || `Santa${Math.floor(Math.random() * 900 + 100)}`;
    localStorage.setItem("rs-name", name);
    setMe({ id, name, color: colorFor(id) });
    const ok = await enableOrientation(); // must run inside this tap for iOS
    setGyro(ok);
    if (online) {
      setSeat({
        x: ONLINE.x0 + Math.random() * (ONLINE.x1 - ONLINE.x0),
        z: ONLINE.z0 + Math.random() * (ONLINE.z1 - ONLINE.z0),
      });
      orient.alpha0 = null;
      setPhase("seated");
    } else {
      setPhase("pick");
    }
  };

  const addFlight = useCallback((g: GiftMsg) => {
    setFlights((prev) => [...prev, g]);
    setTimeout(() => setFlights((prev) => prev.filter((x) => x.id !== g.id)), 2000);
  }, []);

  // gift counts: Database (load) + Realtime (new rows)
  useEffect(() => {
    supabase
      .from("gifts")
      .select("to_id,to_name")
      .limit(5000)
      .then(({ data }) => {
        if (data) setRows(data as GiftRow[]);
      });
    const ch = supabase
      .channel("gift-rows")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "gifts" }, (payload) => {
        const r = payload.new as GiftRow;
        setRows((prev) => [...prev, { to_id: r.to_id, to_name: r.to_name }]);
      })
      .subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
  }, []);

  // everyone watching sees the room, even before joining
  useEffect(() => {
    if (!myId) return;
    const ch = supabase.channel("room-santa-3d", { config: { presence: { key: myId }, broadcast: { self: false } } });
    ch.on("presence", { event: "sync" }, () => {
      const state = ch.presenceState() as unknown as Record<string, Array<{ name: string; color: string; x: number | null; z: number | null }>>;
      const list: Person[] = [];
      for (const [k, metas] of Object.entries(state)) {
        const m = metas[metas.length - 1];
        if (!m || k === myId || m.x == null || m.z == null) continue;
        list.push({ id: k, name: m.name, color: m.color, seat: { x: m.x, z: m.z } });
      }
      setPeople(list);
    });
    ch.on("broadcast", { event: "gift" }, ({ payload }) => {
      const g = payload as GiftMsg;
      addFlight(g);
      if (meRef.current && g.to === meRef.current.id) setTimeout(() => setInbox((prev) => [...prev, g]), 1800);
    });
    ch.subscribe((s) => {
      if (s === "SUBSCRIBED" && meRef.current) {
        const st = seatRef.current;
        ch.track({ name: meRef.current.name, color: meRef.current.color, x: st?.x ?? null, z: st?.z ?? null });
      }
    });
    chRef.current = ch;
    return () => {
      chRef.current = null;
      supabase.removeChannel(ch);
    };
  }, [myId, addFlight]);

  useEffect(() => {
    if (!me || !chRef.current) return;
    chRef.current.track({ name: me.name, color: me.color, x: seat?.x ?? null, z: seat?.z ?? null });
  }, [seat, me]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2500);
    return () => clearTimeout(t);
  }, [toast]);

  const onFloor = (x: number, z: number) => {
    setSeat({ x, z });
    orient.alpha0 = null; // "forward" = the stage, measured when you sit down
    drag.current = { yaw: Math.atan2(x, z + 8), pitch: -0.05 }; // face the stage
    setPhase("seated");
  };

  const give = async (gift: (typeof GIFTS)[number]) => {
    const m = meRef.current;
    if (!m || !target || !target.seat || !seat) return;
    const now = Date.now();
    if (now - lastSent.current < 2000) {
      setToast("Rudolph needs 2 seconds to rest!");
      return;
    }
    lastSent.current = now;
    const start = secret ? SKY : new THREE.Vector3(seat.x, 1.6, seat.z);
    const g: GiftMsg = {
      id: crypto.randomUUID(),
      from: secret ? "" : m.id,
      fromName: secret ? null : m.name,
      to: target.id,
      toName: target.name,
      e: gift.e,
      name: gift.name,
      msg: (custom.trim() || gift.msg).slice(0, 40),
      sx: start.x,
      sy: start.y,
      sz: start.z,
      tx: target.seat.x,
      tz: target.seat.z,
    };
    chRef.current?.send({ type: "broadcast", event: "gift", payload: g });
    addFlight(g);
    setToast(`Rudolph is on the way to ${target.name}!`);
    setTarget(null);
    setCustom("");
    const { error } = await supabase
      .from("gifts")
      .insert({ to_id: g.to, to_name: g.toName.slice(0, 10), from_name: g.fromName, gift: g.e, message: g.msg });
    if (error) setToast("Couldn't save the gift record");
  };

  const counts = useMemo(() => {
    const c = new Map<string, { name: string; n: number }>();
    for (const r of rows) {
      const e = c.get(r.to_id) ?? { name: r.to_name, n: 0 };
      e.n += 1;
      e.name = r.to_name;
      c.set(r.to_id, e);
    }
    return c;
  }, [rows]);
  const top = useMemo(() => [...counts.values()].sort((a, b) => b.n - a.n).slice(0, 3), [counts]);
  const online = people.length + (me && seat ? 1 : 0);
  const current = inbox[0];
  const myCount = me ? counts.get(me.id)?.n ?? 0 : 0;

  // drag-to-look when the phone sensor is not in use
  const pDown = (e: React.PointerEvent) => {
    if (phase !== "seated") return;
    dragFrom.current = { x: e.clientX, y: e.clientY, yaw: drag.current.yaw, pitch: drag.current.pitch };
  };
  const pMove = (e: React.PointerEvent) => {
    const f = dragFrom.current;
    if (!f || (gyro && orient.has)) return;
    drag.current.yaw = f.yaw + (e.clientX - f.x) * 0.005;
    drag.current.pitch = Math.max(-1.1, Math.min(1.1, f.pitch + (e.clientY - f.y) * 0.004));
  };
  const pUp = () => {
    dragFrom.current = null;
  };

  return (
    <div className="fixed inset-0 select-none overflow-hidden bg-[#0e1626] text-white" style={{ touchAction: "none" }}>
      <div className="absolute inset-0" onPointerDown={pDown} onPointerMove={pMove} onPointerUp={pUp} onPointerLeave={pUp}>
        <Canvas camera={{ position: [0, 11, 17], fov: 60, near: 0.1, far: 200 }} dpr={[1, 2]}>
          <color attach="background" args={["#0e1626"]} />
          <fog attach="fog" args={["#0e1626", 25, 60]} />
          <ambientLight intensity={0.85} />
          <directionalLight position={[6, 14, 8]} intensity={1.4} />
          <hemisphereLight args={["#bcd4ff", "#3b2f22", 0.5]} />
          <Room phase={phase} onFloor={onFloor} />
          {people.map((p) => (
            <Avatar
              key={p.id}
              p={p}
              count={counts.get(p.id)?.n ?? 0}
              onTap={() => (seat ? setTarget(p) : setToast("Pick your seat first"))}
            />
          ))}
          {me && seat && phase !== "seated" && <Avatar p={{ ...me, seat }} count={myCount} isMe />}
          {flights.map((g) => (
            <Reindeer key={g.id} g={g} />
          ))}
          <CameraRig phase={phase} seat={seat} gyro={gyro} drag={drag} />
        </Canvas>
      </div>

      {/* header */}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 bg-gradient-to-b from-black/60 to-transparent px-3 pb-6 pt-3">
        <div>
          <div className="text-xl font-black leading-none">Room Santa 🎅</div>
          <div className="mt-1 text-xs text-white/80">Look around the room. Tap someone. Rudolph delivers.</div>
        </div>
        <div className="text-right text-[11px] leading-tight text-white/90">
          <div>
            <span className="text-[#3ecf8e]">●</span> {online} in the room
          </div>
          <div>🎁 {rows.length} delivered</div>
          {me && <div>You got 🎁 {myCount}</div>}
        </div>
      </div>
      {top.length > 0 && (
        <div className="pointer-events-none absolute left-3 top-16 rounded-lg bg-black/45 px-2 py-1 text-[11px]">
          Most gifted · {top.map((t, i) => `${i + 1}. ${t.name} 🎁${t.n}`).join("  ")}
        </div>
      )}

      {phase === "pick" && (
        <div className="pointer-events-none absolute inset-x-4 bottom-8 rounded-xl bg-black/70 p-3 text-center text-sm font-bold">
          Tap where you are sitting
          <div className="mt-1 text-xs font-normal text-white/75">Face the stage, then tap your spot on the floor</div>
        </div>
      )}

      {phase === "seated" && !target && !current && !opened && (
        <div className="absolute inset-x-0 bottom-3 flex items-center justify-center gap-2 px-3">
          <div className="pointer-events-none rounded-full bg-black/55 px-3 py-1.5 text-[11px] text-white/85">
            {gyro && orient.has ? "Move your phone to look around · tap a Santa to send a gift" : "Drag to look around · tap a Santa to send a gift"}
          </div>
          <button
            onClick={() => setPhase("pick")}
            className="rounded-full bg-white/15 px-3 py-1.5 text-[11px] font-bold"
          >
            Move seat
          </button>
        </div>
      )}

      {toast && (
        <div className="pointer-events-none absolute left-1/2 top-20 z-50 -translate-x-1/2 whitespace-nowrap rounded-full bg-white px-4 py-2 text-sm font-bold text-black shadow-lg">
          {toast}
        </div>
      )}

      {/* join */}
      {phase === "intro" && (
        <div className="absolute inset-x-0 bottom-0 z-40 flex justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl bg-[#17203a]/95 p-4 shadow-2xl">
            <div className="text-2xl font-black">Room Santa 🎅</div>
            <p className="mt-1 text-sm text-white/85">
              This is Builder Day Seoul in 3D. Sit where you really are, hold up your phone, and send gifts by reindeer to anyone in the room.
            </p>
            <input
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && join(false)}
              maxLength={10}
              placeholder="Nickname"
              className="mt-3 w-full rounded-lg bg-white px-3 py-2 text-base text-black outline-none"
            />
            <div className="mt-2 flex gap-2">
              <button onClick={() => join(false)} className="flex-1 rounded-lg bg-[#e63946] py-2 font-black">
                I&apos;m here
              </button>
              <button onClick={() => join(true)} className="flex-1 rounded-lg bg-white/15 py-2 font-bold">
                Joining online
              </button>
            </div>
          </div>
        </div>
      )}

      {/* give sheet */}
      {target && (
        <div className="absolute inset-0 z-40 flex items-end justify-center bg-black/40 p-4" onClick={() => setTarget(null)}>
          <div className="w-full max-w-sm rounded-2xl bg-white p-4 text-black shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="text-sm text-black/60">Pick a gift for Rudolph to deliver</div>
            <div className="text-lg font-black">To {target.name}</div>
            <div className="mt-3 grid grid-cols-3 gap-2">
              {GIFTS.map((g) => (
                <button key={g.name} onClick={() => give(g)} className="rounded-xl bg-black/5 p-2 text-center active:bg-black/15">
                  <div className="text-2xl">{g.e}</div>
                  <div className="text-[11px] font-semibold leading-tight">{g.name}</div>
                </button>
              ))}
            </div>
            <input
              value={custom}
              onChange={(e) => setCustom(e.target.value)}
              maxLength={40}
              placeholder="Add a card message (optional)"
              className="mt-3 w-full rounded-lg border border-black/20 px-3 py-2 text-base outline-none"
            />
            <label className="mt-2 flex items-center gap-2 text-sm">
              <input type="checkbox" checked={secret} onChange={(e) => setSecret(e.target.checked)} className="h-4 w-4" />
              Send as a secret Santa (hide my name)
            </label>
          </div>
        </div>
      )}

      {/* incoming */}
      {current && !opened && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/55 p-6">
          <div className="w-full max-w-xs rounded-3xl bg-white p-5 text-center text-black shadow-2xl">
            <div className="gift-shake text-5xl">🎁</div>
            <div className="mt-2 text-lg font-black">
              {current.fromName ? `${current.fromName} left you a gift` : "A secret Santa left you a gift"}
            </div>
            <button
              onClick={() => {
                setOpened(current);
                setInbox((q) => q.slice(1));
              }}
              className="mt-4 w-full rounded-xl bg-[#e63946] py-2 font-black text-white"
            >
              Open it
            </button>
          </div>
        </div>
      )}

      {opened && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/60 p-6" onClick={() => setOpened(null)}>
          <div className="w-full max-w-xs rounded-3xl bg-white p-6 text-center text-black shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="text-6xl">{opened.e}</div>
            <div className="mt-2 text-sm font-bold text-[#e63946]">{opened.name}</div>
            <div className="mt-1 text-xl font-black">“{opened.msg}”</div>
            <div className="mt-1 text-sm text-black/60">from {opened.fromName ?? "a secret Santa"}</div>
            <div className="mt-4 flex gap-2">
              <button onClick={() => setOpened(null)} className="flex-1 rounded-xl bg-black/10 py-2 font-bold">
                Close
              </button>
              {opened.from && (
                <button
                  onClick={() => {
                    const p = people.find((x) => x.id === opened.from);
                    setOpened(null);
                    if (p) setTarget(p);
                    else setToast("That Santa already left");
                  }}
                  className="flex-1 rounded-xl bg-black py-2 font-bold text-white"
                >
                  Send one back
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
