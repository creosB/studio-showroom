import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Plus, RotateCcw, RotateCw, ShoppingBag, ZoomIn, ZoomOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import PieceCard from "./PieceCard";
import RoomNav from "./RoomNav";
import Stage from "./Stage";
import Wordmark from "./Wordmark";
import { PIECES, castAs, defaultsOf, picked, pieceById, piecesIn, roomById, toneOf } from "./show/catalog";

const START = "tote";

function Closer({ on, onToggle, labelled = false, className }) {
  const label = on ? "Step back" : "Look closer";
  return (
    <Button
      type="button"
      variant="secondary"
      aria-pressed={on}
      aria-label={label}
      onClick={onToggle}
      className={cn(
        "pointer-events-auto rounded-full bg-paper text-[14px] font-medium text-foreground shadow-[0_10px_30px_-12px] shadow-shade/50 transition-transform hover:bg-well active:scale-[0.97]",
        className,
      )}
    >
      {on ? <ZoomOut aria-hidden /> : <ZoomIn aria-hidden />}
      {labelled && label}
    </Button>
  );
}

function Turner({ onTurn, className }) {
  const round = "pointer-events-auto size-10 rounded-full bg-paper px-0 text-foreground shadow-[0_10px_30px_-12px] shadow-shade/50 transition-transform hover:bg-well active:scale-[0.94]";
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <Button type="button" variant="secondary" aria-label="Turn left" onClick={() => onTurn(-1)} className={round}>
        <RotateCcw aria-hidden />
      </Button>
      <Button type="button" variant="secondary" aria-label="Turn right" onClick={() => onTurn(1)} className={round}>
        <RotateCw aria-hidden />
      </Button>
    </div>
  );
}

function useInbox() {
  const [inbox, setInbox] = useState(null);
  useEffect(() => {
    const read = () =>
      fetch("/inbox")
        .then((answer) => (answer.ok && (answer.headers.get("content-type") ?? "").includes("json") ? answer.json() : null))
        .then((found) => setInbox(found && found.looks.filter((look) => !pieceById[look.id])))
        .catch(() => {});
    read();
    const again = () => document.visibilityState === "visible" && read();
    document.addEventListener("visibilitychange", again);
    return () => document.removeEventListener("visibilitychange", again);
  }, []);
  return inbox;
}

function NewLook() {
  return (
    <Button
      asChild
      variant="secondary"
      className="pointer-events-auto h-10 rounded-full bg-paper px-4 text-[14px] font-medium text-foreground shadow-[0_10px_30px_-12px] shadow-shade/50 transition-transform hover:bg-well active:scale-[0.97]"
    >
      <a href="/new-look">
        <Plus aria-hidden />
        New look
      </a>
    </Button>
  );
}

export default function App() {
  const [pieceId, setPieceId] = useState(START);
  const [choices, setChoices] = useState(() => Object.fromEntries(PIECES.map((p) => [p.id, defaultsOf(p)])));
  const [lastIn, setLastIn] = useState({});
  const [bag, setBag] = useState(0);
  const [closer, setCloser] = useState(false);
  const [wide, setWide] = useState(true);
  const [clear, setClear] = useState(0);

  const root = useRef(null);
  const probe = useRef(null);
  const card = useRef(null);
  const bagCount = useRef(null);
  const stage = useRef(null);
  const inbox = useInbox();

  const piece = pieceById[pieceId];
  const room = roomById[piece.room];
  const siblings = useMemo(() => piecesIn(piece.room), [piece.room]);
  const state = choices[pieceId];
  const tone = toneOf(piece, state).css;

  useLayoutEffect(() => {
    const measure = () => {
      const isWide = getComputedStyle(probe.current).display !== "none";
      setWide(isWide);
      setClear(isWide ? root.current.getBoundingClientRect().right - card.current.getBoundingClientRect().left : 0);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(root.current);
    measure();
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (bag === 0) return;
    bagCount.current?.animate([{ transform: "scale(1)" }, { transform: "scale(1.5)" }, { transform: "scale(1)" }], { duration: 420, easing: "cubic-bezier(0.2, 0.7, 0.2, 1)" });
  }, [bag]);

  const openPiece = (id) => {
    setLastIn((seen) => ({ ...seen, [pieceById[id].room]: id }));
    setPieceId(id);
  };
  const openRoom = (roomId) => openPiece(lastIn[roomId] || piecesIn(roomId)[0].id);
  const choose = (key, value) => {
    const next = picked(piece, state, key, value);
    setChoices((all) => ({ ...all, [next.id]: next.state }));
    if (next.id !== pieceId) openPiece(next.id);
  };

  return (
    <div
      ref={root}
      style={{ "--color-tone": tone.wall, "--color-price": tone.price }}
      className="@container relative flex min-h-dvh flex-col overflow-x-clip bg-background font-sans text-foreground @4xl:block @4xl:h-dvh @4xl:overflow-hidden"
    >
      <span ref={probe} aria-hidden className="pointer-events-none absolute hidden size-0 @4xl:block" />

      <div className="sticky top-0 z-20 h-[54dvh] min-h-80 shrink-0 @4xl:absolute @4xl:inset-0 @4xl:h-auto">
        <Stage piece={piece} state={state} closer={closer} wide={wide} clear={clear} turns={Boolean(room.turns)} api={stage} />

        <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between gap-2 p-3 @4xl:p-6">
          <div className="pointer-events-auto flex h-12 items-center rounded-full bg-paper px-4 shadow-[0_10px_30px_-12px] shadow-shade/50">
            <Wordmark />
          </div>
          <div className="pointer-events-auto hidden @4xl:block">
            <RoomNav roomId={room.id} onRoom={openRoom} className="rounded-full bg-paper p-1 shadow-[0_10px_30px_-12px] shadow-shade/40" />
          </div>
          <div className="pointer-events-auto flex items-center gap-2">
            <Closer on={closer} onToggle={() => setCloser((on) => !on)} className="size-12 px-0 @4xl:hidden" />
            <div className="flex h-12 items-center gap-2 rounded-full bg-paper px-4 text-[14px] font-medium shadow-[0_10px_30px_-12px] shadow-shade/50" aria-live="polite">
              <ShoppingBag aria-hidden className="size-4" />
              <span className="sr-only">Bag:</span>
              <span ref={bagCount} className="font-display text-[16px] font-semibold tabular-nums">
                {bag}
              </span>
            </div>
          </div>
        </div>

        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center gap-2 p-3 @4xl:p-6">
          <Closer on={closer} onToggle={() => setCloser((on) => !on)} labelled className="hidden h-10 px-4 @4xl:inline-flex" />
          {room.turns && <Turner onTurn={(steps) => stage.current?.turn(steps)} />}
          {room.turns && inbox && <NewLook />}
        </div>
      </div>

      <div
        ref={card}
        className="relative z-10 @4xl:pointer-events-none @4xl:absolute @4xl:top-24 @4xl:right-6 @4xl:bottom-6 @4xl:z-30 @4xl:flex @4xl:w-[416px] @4xl:items-center"
      >
        <div className="flex w-full flex-col @4xl:pointer-events-auto @4xl:max-h-full @4xl:overflow-hidden @4xl:rounded-[28px] @4xl:shadow-[0_30px_70px_-30px] @4xl:shadow-shade/60">
          <div className="bg-paper px-5 pt-5 @4xl:hidden">
            <RoomNav roomId={room.id} onRoom={openRoom} className="flex-wrap" />
          </div>
          <PieceCard room={room} pieces={siblings} piece={piece} state={state} fitting={room.turns ? inbox : null} onPiece={(id) => openPiece(castAs(id, state.model))} onChoose={choose} onAdd={() => setBag((n) => n + 1)} />
        </div>
      </div>
    </div>
  );
}
