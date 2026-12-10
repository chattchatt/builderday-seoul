"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";

// ---------- map (edit here) ----------
// Map units: W x H. The room is y 0..ROOM_H, the online strip sits below it.
const W = 60;
const H = 100;
const ROOM_H = 84;
const SKY = { x: W / 2, y: -6 }; // where a secret Santa's reindeer comes from

type Zone = { x: number; y: number; w: number; h: number; label: string; fill: string };
const ZONES: Zone[] = [
  { x: 14, y: 1, w: 32, h: 1.6, label: "", fill: "#3ecf8e" }, // big screen
  { x: 10, y: 3.5, w: 40, h: 9, label: "Stage", fill: "#2a2f3a" },
  { x: 8, y: 22, w: 12, h: 5, label: "", fill: "#3a3f4b" },
  { x: 24, y: 22, w: 12, h: 5, label: "", fill: "#3a3f4b" },
  { x: 40, y: 22, w: 12, h: 5, label: "", fill: "#3a3f4b" },
  { x: 8, y: 36, w: 12, h: 5, label: "", fill: "#3a3f4b" },
  { x: 24, y: 36, w: 12, h: 5, label: "", fill: "#3a3f4b" },
  { x: 40, y: 36, w: 12, h: 5, label: "", fill: "#3a3f4b" },
  { x: 8, y: 50, w: 12, h: 5, label: "", fill: "#3a3f4b" },
  { x: 24, y: 50, w: 12, h: 5, label: "", fill: "#3a3f4b" },
  { x: 40, y: 50, w: 12, h: 5, label: "", fill: "#3a3f4b" },
  { x: 3, y: 68, w: 16, h: 6, label: "Snacks", fill: "#5a4632" },
  { x: 40, y: 66, w: 17, h: 10, label: "Lounge", fill: "#343a46" },
  { x: 24, y: 80, w: 12, h: 4, label: "Entrance", fill: "#23262d" },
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
type Seat = { x: number; y: number } | null;
type Person = { id: string; name: string; color: string; seat: Seat };
type GiftMsg = {
  id: string;
  from: string; // sender id, used only for "Send one back"
  fromName: string | null; // null = secret Santa
  to: string;
  toName: string;
  e: string;
  name: string;
  msg: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
};
type GiftRow = { to_id: string; to_name: string };

function colorFor(id: string) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `hsl(${h % 360}, 75%, 62%)`;
}
const pct = (v: number, total: number) => `${(v / total) * 100}%`;

function Reindeer({ g }: { g: GiftMsg }) {
  const [go, setGo] = useState(false);
  useEffect(() => {
    const r = requestAnimationFrame(() => requestAnimationFrame(() => setGo(true)));
    return () => cancelAnimationFrame(r);
  }, []);
  const flip = g.x2 < g.x1 ? -1 : 1;
  return (
    <div
      className="pointer-events-none absolute z-30 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap text-2xl drop-shadow-[0_0_10px_rgba(255,255,255,0.9)]"
      style={{
        left: pct(go ? g.x2 : g.x1, W),
        top: pct(go ? g.y2 : g.y1, H),
        transition: "left 1400ms cubic-bezier(.35,.6,.35,1), top 1400ms cubic-bezier(.35,.6,.35,1)",
      }}
    >
      <span className="inline-block" style={{ transform: `scaleX(${-flip})` }}>
        🦌
      </span>
      <span className="text-lg">{g.e}</span>
    </div>
  );
}

function Snow() {
  const flakes = useMemo(
    () =>
      Array.from({ length: 28 }, (_, i) => ({
        left: (i * 37) % 100,
        delay: (i * 0.7) % 9,
        dur: 7 + ((i * 13) % 7),
        size: 6 + ((i * 5) % 7),
      })),
    [],
  );
  return (
    <div className="pointer-events-none fixed inset-0 z-10 overflow-hidden">
      {flakes.map((f, i) => (
        <span
          key={i}
          className="snowflake absolute -top-4 rounded-full bg-white/80"
          style={{ left: `${f.left}%`, width: f.size, height: f.size, animationDelay: `${f.delay}s`, animationDuration: `${f.dur}s` }}
        />
      ))}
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
  const [secret, setSecret] = useState(true);
  const [inbox, setInbox] = useState<GiftMsg[]>([]);
  const [opened, setOpened] = useState<GiftMsg | null>(null);
  const [flights, setFlights] = useState<GiftMsg[]>([]);
  const [rows, setRows] = useState<GiftRow[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [status, setStatus] = useState("Connecting…");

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
    const name = nameInput.trim().slice(0, 10) || `Santa${Math.floor(Math.random() * 900 + 100)}`;
    localStorage.setItem("rd-name", name);
    setMe({ id, name, color: colorFor(id) });
    if (online) setSeat({ x: 4 + Math.random() * (W - 8), y: ROOM_H + 5 + Math.random() * 8 });
  };

  const addFlight = useCallback((g: GiftMsg) => {
    setFlights((prev) => [...prev, g]);
    setTimeout(() => setFlights((prev) => prev.filter((x) => x.id !== g.id)), 1700);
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

  // live room: presence = who is online and where they sit, broadcast = reindeer deliveries
  useEffect(() => {
    if (!me) return;
    const ch = supabase.channel("room-santa", { config: { presence: { key: me.id }, broadcast: { self: false } } });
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
    ch.on("broadcast", { event: "gift" }, ({ payload }) => {
      const g = payload as GiftMsg;
      addFlight(g);
      if (g.to === me.id) setTimeout(() => setInbox((prev) => [...prev, g]), 1400);
    });
    ch.subscribe((s) => {
      if (s === "SUBSCRIBED") {
        setStatus("");
        const st = seatRef.current;
        ch.track({ name: me.name, color: me.color, x: st?.x ?? null, y: st?.y ?? null });
      } else if (s === "CHANNEL_ERROR" || s === "TIMED_OUT") {
        setStatus("Disconnected. Please refresh.");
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

  const give = async (gift: (typeof GIFTS)[number]) => {
    const m = meRef.current;
    if (!m || !target || !target.seat || !seat) return;
    const now = Date.now();
    if (now - lastSent.current < 2000) {
      setToast("Rudolph needs 2 seconds to rest!");
      return;
    }
    lastSent.current = now;
    const msg = (custom.trim() || gift.msg).slice(0, 40);
    const from = secret ? SKY : seat;
    const g: GiftMsg = {
      id: crypto.randomUUID(),
      from: secret ? "" : m.id,
      fromName: secret ? null : m.name,
      to: target.id,
      toName: target.name,
      e: gift.e,
      name: gift.name,
      msg,
      x1: from.x,
      y1: from.y,
      x2: target.seat.x,
      y2: target.seat.y,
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

  const seated = people.filter((p) => p.seat);
  const online = seated.length + (seat ? 1 : 0);
  const current = inbox[0];
  const myCount = me ? counts.get(me.id)?.n ?? 0 : 0;

  return (
    <div className="fixed inset-0 flex select-none flex-col bg-[#0e1626] text-white">
      <Snow />
      {/* header */}
      <div className="relative z-20 flex items-end justify-between gap-2 px-3 pb-2 pt-3">
        <div>
          <div className="text-xl font-black leading-none">Room Santa 🎅</div>
          <div className="mt-1 text-xs text-white/75">Send gifts by reindeer to anyone online here</div>
        </div>
        <div className="text-right text-[11px] leading-tight text-white/85">
          <div>
            <span className="text-[#3ecf8e]">●</span> {online} online
          </div>
          <div>🎁 {rows.length} delivered</div>
        </div>
      </div>

      {top.length > 0 && (
        <div className="relative z-20 mx-3 mb-1 truncate rounded-lg bg-white/10 px-2 py-1 text-[11px]">
          Most gifted {top.map((t, i) => `${i + 1}. ${t.name} 🎁${t.n}`).join("  ")}
        </div>
      )}

      {/* map */}
      <div className="relative z-20 flex flex-1 items-start justify-center overflow-hidden px-2">
        <div
          ref={mapRef}
          onPointerDown={onMapTap}
          className="relative rounded-xl bg-[#a39d94]"
          style={{ width: "min(calc(100vw - 16px), calc((100dvh - 10rem) * 0.6))", aspectRatio: `${W} / ${H}`, touchAction: "manipulation" }}
        >
          <svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 h-full w-full" preserveAspectRatio="none">
            <rect x={0} y={ROOM_H} width={W} height={H - ROOM_H} fill="#1b2335" />
            <text x={W / 2} y={ROOM_H + 3.2} fontSize={2.2} fill="#8b93a3" textAnchor="middle">
              Online seats · joining from outside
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
          </svg>

          {seated.map((p) => {
            const n = counts.get(p.id)?.n ?? 0;
            return (
              <button
                key={p.id}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => (seat ? setTarget(p) : setToast("Tap your seat first"))}
                className="absolute z-20 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center"
                style={{ left: pct(p.seat!.x, W), top: pct(p.seat!.y, H) }}
              >
                <span className="relative block h-7 w-7 rounded-full border-2 border-black/40 shadow" style={{ background: p.color }}>
                  {n > 0 && (
                    <span className="absolute -right-2 -top-2 rounded-full bg-[#e63946] px-1 text-[9px] font-black leading-4">🎁{n}</span>
                  )}
                </span>
                <span className="mt-0.5 max-w-[72px] truncate rounded bg-black/60 px-1 text-[10px] font-bold">{p.name}</span>
              </button>
            );
          })}

          {me && seat && (
            <div
              className="pointer-events-none absolute z-20 flex -translate-x-1/2 -translate-y-1/2 flex-col items-center"
              style={{ left: pct(seat.x, W), top: pct(seat.y, H) }}
            >
              <span className="relative block h-8 w-8 rounded-full border-[3px] border-white shadow-lg" style={{ background: me.color }}>
                {myCount > 0 && (
                  <span className="absolute -right-2 -top-2 rounded-full bg-[#e63946] px-1 text-[9px] font-black leading-4">🎁{myCount}</span>
                )}
              </span>
              <span className="mt-0.5 rounded bg-white px-1 text-[10px] font-black text-black">You · {me.name}</span>
            </div>
          )}

          {flights.map((g) => (
            <Reindeer key={g.id} g={g} />
          ))}

          {me && !seat && (
            <div className="pointer-events-none absolute inset-x-2 top-1/3 z-30 rounded-xl bg-black/75 p-3 text-center text-sm font-bold">
              Tap where you're sitting on the map
              <div className="mt-1 text-xs font-normal text-white/70">Not at the venue? Tap the online seats at the bottom</div>
            </div>
          )}
        </div>
      </div>

      <div className="relative z-20 px-3 pb-3 pt-2 text-center text-[11px] text-white/65">
        {status || (seat ? "Tap a person to send a gift · tap elsewhere to move" : "")}
      </div>

      {toast && (
        <div className="pointer-events-none absolute left-1/2 top-16 z-50 -translate-x-1/2 whitespace-nowrap rounded-full bg-white px-4 py-2 text-sm font-bold text-black shadow-lg">
          {toast}
        </div>
      )}

      {/* join */}
      {!me && (
        <div className="absolute inset-0 z-40 flex items-end justify-center bg-black/35 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-[#17203a] p-4 shadow-2xl">
            <div className="text-2xl font-black">Room Santa 🎅</div>
            <p className="mt-1 text-sm text-white/80">
              This is Builder Day Seoul at AB180, 20F. Tap your seat, then send gifts by reindeer to anyone online right now.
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
                I'm here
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
                  const p = seated.find((x) => x.id === opened.from);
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
