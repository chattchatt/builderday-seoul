"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";

// ---------- map (edit here) ----------
// Map units: W x H. The room is y 0..ROOM_H, the online strip sits below it.
const W = 60;
const H = 100;
const ROOM_H = 84;
const NEAR = 16; // map units counted as "near you"

type Zone = { x: number; y: number; w: number; h: number; label: string; fill: string; text?: string };
const ZONES: Zone[] = [
  { x: 14, y: 1, w: 32, h: 1.6, label: "", fill: "#3ecf8e" }, // big screen
  { x: 10, y: 3.5, w: 40, h: 9, label: "무대", fill: "#2a2f3a" },
  { x: 8, y: 22, w: 12, h: 5, label: "", fill: "#3a3f4b" },
  { x: 24, y: 22, w: 12, h: 5, label: "", fill: "#3a3f4b" },
  { x: 40, y: 22, w: 12, h: 5, label: "", fill: "#3a3f4b" },
  { x: 8, y: 36, w: 12, h: 5, label: "", fill: "#3a3f4b" },
  { x: 24, y: 36, w: 12, h: 5, label: "", fill: "#3a3f4b" },
  { x: 40, y: 36, w: 12, h: 5, label: "", fill: "#3a3f4b" },
  { x: 8, y: 50, w: 12, h: 5, label: "", fill: "#3a3f4b" },
  { x: 24, y: 50, w: 12, h: 5, label: "", fill: "#3a3f4b" },
  { x: 40, y: 50, w: 12, h: 5, label: "", fill: "#3a3f4b" },
  { x: 3, y: 68, w: 16, h: 6, label: "간식", fill: "#5a4632" },
  { x: 40, y: 66, w: 17, h: 10, label: "라운지", fill: "#343a46" },
  { x: 24, y: 80, w: 12, h: 4, label: "입구", fill: "#23262d" },
];

const DROPS = [
  { e: "🔥", t: "배포 성공 기원" },
  { e: "🍕", t: "피자 아직 남았어요?" },
  { e: "👀", t: "뭐 만들고 있어요?" },
  { e: "🫡", t: "커밋 했어요?" },
  { e: "💚", t: "Supabase 최고" },
  { e: "🏆", t: "결승에서 만나요" },
];

// ---------- types ----------
type Seat = { x: number; y: number } | null;
type Person = { id: string; name: string; color: string; seat: Seat };
type DropMsg = { id: string; from: string; fromName: string; to: string; e: string; t: string; x1: number; y1: number; x2: number; y2: number };
type Flight = DropMsg & { born: number };

function colorFor(id: string) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `hsl(${h % 360}, 80%, 60%)`;
}
const pct = (v: number, total: number) => `${(v / total) * 100}%`;
const dist = (a: Seat, b: Seat) => (a && b ? Math.hypot(a.x - b.x, a.y - b.y) : Infinity);

function FlightDot({ f }: { f: Flight }) {
  const [go, setGo] = useState(false);
  useEffect(() => {
    const r = requestAnimationFrame(() => requestAnimationFrame(() => setGo(true)));
    return () => cancelAnimationFrame(r);
  }, []);
  return (
    <div
      className="pointer-events-none absolute z-30 -translate-x-1/2 -translate-y-1/2 text-2xl drop-shadow-[0_0_8px_rgba(255,255,255,0.8)]"
      style={{
        left: pct(go ? f.x2 : f.x1, W),
        top: pct(go ? f.y2 : f.y1, H),
        transition: "left 900ms cubic-bezier(.3,.7,.4,1), top 900ms cubic-bezier(.3,.7,.4,1), transform 900ms",
        transform: `translate(-50%, -50%) scale(${go ? 1.4 : 0.6})`,
      }}
    >
      {f.e}
    </div>
  );
}

export default function RoomDrop() {
  const [me, setMe] = useState<{ id: string; name: string; color: string } | null>(null);
  const [nameInput, setNameInput] = useState("");
  const [seat, setSeat] = useState<Seat>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [target, setTarget] = useState<Person | null>(null);
  const [custom, setCustom] = useState("");
  const [inbox, setInbox] = useState<DropMsg[]>([]);
  const [opened, setOpened] = useState<DropMsg | null>(null);
  const [flights, setFlights] = useState<Flight[]>([]);
  const [dropCount, setDropCount] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [status, setStatus] = useState("연결 중…");

  const chRef = useRef<RealtimeChannel | null>(null);
  const meRef = useRef(me);
  meRef.current = me;
  const seatRef = useRef(seat);
  seatRef.current = seat;
  const lastSent = useRef(0);
  const mapRef = useRef<HTMLDivElement>(null);

  // identity from this browser
  useEffect(() => {
    const id = localStorage.getItem("rd-id") ?? crypto.randomUUID();
    localStorage.setItem("rd-id", id);
    const name = localStorage.getItem("rd-name");
    if (name) setMe({ id, name, color: colorFor(id) });
  }, []);

  const join = (online: boolean) => {
    const id = localStorage.getItem("rd-id") ?? crypto.randomUUID();
    localStorage.setItem("rd-id", id);
    const name = nameInput.trim().slice(0, 10) || `빌더${Math.floor(Math.random() * 900 + 100)}`;
    localStorage.setItem("rd-name", name);
    setMe({ id, name, color: colorFor(id) });
    if (online) setSeat({ x: 4 + Math.random() * (W - 8), y: ROOM_H + 5 + Math.random() * 8 });
  };

  const addFlight = useCallback((d: DropMsg) => {
    const f = { ...d, born: Date.now() };
    setFlights((prev) => [...prev, f]);
    setDropCount((n) => n + 1);
    setTimeout(() => setFlights((prev) => prev.filter((x) => x.id !== f.id)), 1300);
  }, []);

  // one realtime channel: presence = who sits where, broadcast = drops
  useEffect(() => {
    if (!me) return;
    const ch = supabase.channel("room-drop", { config: { presence: { key: me.id }, broadcast: { self: false } } });
    ch.on("presence", { event: "sync" }, () => {
      const state = ch.presenceState() as unknown as Record<string, Array<{ name: string; color: string; x: number | null; y: number | null }>>;
      const list: Person[] = [];
      for (const [key, metas] of Object.entries(state)) {
        const m = metas[metas.length - 1];
        if (!m || key === me.id) continue;
        list.push({ id: key, name: m.name, color: m.color, seat: m.x == null || m.y == null ? null : { x: m.x, y: m.y } });
      }
      setPeople(list);
    });
    ch.on("broadcast", { event: "drop" }, ({ payload }) => {
      const d = payload as DropMsg;
      addFlight(d);
      if (d.to === me.id) setInbox((prev) => [...prev, d]);
    });
    ch.subscribe((s) => {
      if (s === "SUBSCRIBED") {
        setStatus("");
        const st = seatRef.current;
        ch.track({ name: me.name, color: me.color, x: st?.x ?? null, y: st?.y ?? null });
      } else if (s === "CHANNEL_ERROR" || s === "TIMED_OUT") {
        setStatus("연결이 끊겼어요. 새로고침해 주세요.");
      }
    });
    chRef.current = ch;
    return () => {
      chRef.current = null;
      supabase.removeChannel(ch);
    };
  }, [me, addFlight]);

  // tell everyone where I sit
  useEffect(() => {
    if (!me || !chRef.current) return;
    chRef.current.track({ name: me.name, color: me.color, x: seat?.x ?? null, y: seat?.y ?? null });
  }, [seat, me]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2500);
    return () => clearTimeout(t);
  }, [toast]);

  const onMapTap = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!me || !mapRef.current) return;
    const r = mapRef.current.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    const y = ((e.clientY - r.top) / r.height) * H;
    if (y > ROOM_H) {
      setSeat({ x: Math.max(2, Math.min(W - 2, x)), y: Math.max(ROOM_H + 3, Math.min(H - 3, y)) });
      return;
    }
    setSeat({ x: Math.max(1.5, Math.min(W - 1.5, x)), y: Math.max(1.5, Math.min(ROOM_H - 1.5, y)) });
  };

  const send = (e: string, t: string) => {
    const m = meRef.current;
    if (!m || !target || !target.seat || !seat) return;
    const now = Date.now();
    if (now - lastSent.current < 2000) {
      setToast("2초에 한 번만 보낼 수 있어요");
      return;
    }
    lastSent.current = now;
    const d: DropMsg = {
      id: crypto.randomUUID(),
      from: m.id,
      fromName: m.name,
      to: target.id,
      e,
      t: t.slice(0, 40),
      x1: seat.x,
      y1: seat.y,
      x2: target.seat.x,
      y2: target.seat.y,
    };
    chRef.current?.send({ type: "broadcast", event: "drop", payload: d });
    addFlight(d);
    setToast(`${target.name} 님에게 보냈어요`);
    setTarget(null);
    setCustom("");
  };

  const seated = people.filter((p) => p.seat);
  const nearIds = useMemo(() => new Set(seated.filter((p) => dist(p.seat, seat) < NEAR).map((p) => p.id)), [seated, seat]);
  const total = seated.length + (seat ? 1 : 0);
  const current = inbox[0];

  return (
    <div className="fixed inset-0 flex select-none flex-col bg-[#14161a] text-white">
      {/* header */}
      <div className="flex items-end justify-between gap-2 px-3 pb-2 pt-3">
        <div>
          <div className="text-xl font-black leading-none">룸드롭</div>
          <div className="mt-1 text-xs text-white/70">이 방 아무에게나 짤 날리기 · 아이폰·안드로이드 모두</div>
        </div>
        <div className="text-right text-[11px] leading-tight text-white/80">
          <div>
            <span className="text-[#3ecf8e]">●</span> {total}명 앉음
          </div>
          <div>드롭 {dropCount}번 오감</div>
        </div>
      </div>

      {/* map */}
      <div className="flex flex-1 items-start justify-center overflow-hidden px-2">
        <div
          ref={mapRef}
          onPointerDown={onMapTap}
          className="relative rounded-xl bg-[#9b968f]"
          style={{ width: "min(calc(100vw - 16px), calc((100dvh - 8.5rem) * 0.6))", aspectRatio: `${W} / ${H}`, touchAction: "manipulation" }}
        >
          <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 h-full w-full" preserveAspectRatio="none">
            <rect x={0} y={ROOM_H} width={W} height={H - ROOM_H} fill="#1f2229" />
            <text x={W / 2} y={ROOM_H + 3.2} fontSize={2.2} fill="#8b93a3" textAnchor="middle">
              온라인석 · 현장 밖에서 들어온 사람
            </text>
            {ZONES.map((z, i) => (
              <g key={i}>
                <rect x={z.x} y={z.y} width={z.w} height={z.h} rx={0.8} fill={z.fill} />
                {z.label && (
                  <text x={z.x + z.w / 2} y={z.y + z.h / 2 + 1} fontSize={2.6} fontWeight={700} fill="#e5e7eb" textAnchor="middle">
                    {z.label}
                  </text>
                )}
              </g>
            ))}
            {seat && <circle cx={seat.x} cy={seat.y} r={NEAR} fill="#3ecf8e" opacity={0.08} />}
          </svg>

          {seated.map((p) => (
            <button
              key={p.id}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => (seat ? setTarget(p) : setToast("먼저 내 자리를 눌러 주세요"))}
              className="absolute z-20 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center"
              style={{ left: pct(p.seat!.x, W), top: pct(p.seat!.y, H), opacity: !seat || nearIds.has(p.id) ? 1 : 0.6 }}
            >
              <span className="block h-7 w-7 rounded-full border-2 border-black/40 shadow" style={{ background: p.color }} />
              <span className="mt-0.5 max-w-[72px] truncate rounded bg-black/60 px-1 text-[10px] font-bold">{p.name}</span>
            </button>
          ))}

          {me && seat && (
            <div
              className="pointer-events-none absolute z-20 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center"
              style={{ left: pct(seat.x, W), top: pct(seat.y, H) }}
            >
              <span className="block h-8 w-8 rounded-full border-[3px] border-white shadow-lg" style={{ background: me.color }} />
              <span className="mt-0.5 rounded bg-white px-1 text-[10px] font-black text-black">나 · {me.name}</span>
            </div>
          )}

          {flights.map((f) => (
            <FlightDot key={f.id} f={f} />
          ))}

          {me && !seat && (
            <div className="pointer-events-none absolute inset-x-2 top-1/3 rounded-xl bg-black/75 p-3 text-center text-sm font-bold">
              지금 앉아 있는 자리를 지도에서 눌러 주세요
              <div className="mt-1 text-xs font-normal text-white/70">현장 밖이라면 맨 아래 온라인석을 누르세요</div>
            </div>
          )}
        </div>
      </div>

      <div className="px-3 pb-3 pt-2 text-center text-[11px] text-white/60">
        {status || (seat ? "사람을 누르면 드롭 · 다른 자리를 누르면 자리 옮기기" : "")}
      </div>

      {toast && (
        <div className="pointer-events-none absolute left-1/2 top-16 z-50 -translate-x-1/2 rounded-full bg-white px-4 py-2 text-sm font-bold text-black shadow-lg">
          {toast}
        </div>
      )}

      {/* join */}
      {!me && (
        <div className="absolute inset-0 z-40 flex items-end justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-[#1d2027] p-4 shadow-2xl">
            <div className="text-2xl font-black">룸드롭</div>
            <p className="mt-1 text-sm text-white/80">
              Builder Day 서울, AB180 20층 지도예요. 내 자리를 찍고, 이 방 아무에게나 짤을 드롭하세요.
            </p>
            <input
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && join(false)}
              maxLength={10}
              placeholder="닉네임"
              className="mt-3 w-full rounded-lg bg-white px-3 py-2 text-base text-black outline-none"
            />
            <div className="mt-2 flex gap-2">
              <button onClick={() => join(false)} className="flex-1 rounded-lg bg-[#3ecf8e] py-2 font-black text-black">
                현장에 있어요
              </button>
              <button onClick={() => join(true)} className="flex-1 rounded-lg bg-white/15 py-2 font-bold">
                온라인으로 볼게요
              </button>
            </div>
          </div>
        </div>
      )}

      {/* send sheet */}
      {target && (
        <div className="absolute inset-0 z-40 flex items-end justify-center bg-black/40 p-4" onClick={() => setTarget(null)}>
          <div className="w-full max-w-sm rounded-2xl bg-white p-4 text-black shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="text-sm text-black/60">드롭 보내기</div>
            <div className="text-lg font-black">{target.name} 님에게</div>
            <div className="mt-3 grid grid-cols-3 gap-2">
              {DROPS.map((d) => (
                <button key={d.t} onClick={() => send(d.e, d.t)} className="rounded-xl bg-black/5 p-2 text-center active:bg-black/15">
                  <div className="text-2xl">{d.e}</div>
                  <div className="text-[11px] font-semibold leading-tight">{d.t}</div>
                </button>
              ))}
            </div>
            <div className="mt-3 flex gap-2">
              <input
                value={custom}
                onChange={(e) => setCustom(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && custom.trim() && send("💬", custom.trim())}
                maxLength={40}
                placeholder="직접 한 줄 쓰기"
                className="min-w-0 flex-1 rounded-lg border border-black/20 px-3 py-2 text-base outline-none"
              />
              <button
                onClick={() => custom.trim() && send("💬", custom.trim())}
                disabled={!custom.trim()}
                className="rounded-lg bg-black px-3 py-2 font-bold text-white disabled:opacity-30"
              >
                보내기
              </button>
            </div>
          </div>
        </div>
      )}

      {/* incoming */}
      {current && !opened && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/50 p-6">
          <div className="w-full max-w-xs rounded-3xl bg-white p-5 text-center text-black shadow-2xl">
            <div className="text-4xl">📲</div>
            <div className="mt-2 text-lg font-black">{current.fromName} 님이 드롭을 보냈어요</div>
            <div className="mt-4 flex gap-2">
              <button onClick={() => setInbox((q) => q.slice(1))} className="flex-1 rounded-xl bg-black/10 py-2 font-bold">
                거절
              </button>
              <button
                onClick={() => {
                  setOpened(current);
                  setInbox((q) => q.slice(1));
                }}
                className="flex-1 rounded-xl bg-[#3ecf8e] py-2 font-black"
              >
                받기
              </button>
            </div>
          </div>
        </div>
      )}

      {opened && (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/60 p-6" onClick={() => setOpened(null)}>
          <div className="w-full max-w-xs rounded-3xl bg-white p-6 text-center text-black shadow-2xl">
            <div className="text-6xl">{opened.e}</div>
            <div className="mt-3 text-xl font-black">{opened.t}</div>
            <div className="mt-1 text-sm text-black/60">from {opened.fromName}</div>
            <button
              onClick={(e) => {
                e.stopPropagation();
                const p = seated.find((x) => x.id === opened.from);
                setOpened(null);
                if (p) setTarget(p);
                else setToast("보낸 사람이 자리를 떠났어요");
              }}
              className="mt-4 w-full rounded-xl bg-black py-2 font-bold text-white"
            >
              답장 드롭
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
