import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { priceOf } from "./show/catalog";

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

function useCounted(target) {
  const [shown, setShown] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    const start = from.current;
    if (start === target) return undefined;
    const began = performance.now();
    let raf = requestAnimationFrame(function tick(now) {
      const t = Math.min(1, (now - began) / 320);
      const value = Math.round(start + (target - start) * (1 - (1 - t) ** 3));
      from.current = value;
      setShown(value);
      if (t < 1) raf = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(raf);
  }, [target]);
  return shown;
}

const isPair = (option) => option?.kind === "choice" && option.values.length === 2;

function rowsOf(options) {
  const rows = [];
  for (let i = 0; i < options.length; i += 1) {
    if (isPair(options[i]) && isPair(options[i + 1])) {
      rows.push([options[i], options[i + 1]]);
      i += 1;
    } else rows.push([options[i]]);
  }
  return rows;
}

function Option({ option, value, onChange }) {
  const current = option.values.find((v) => v.id === value);
  const swatch = option.kind === "swatch";
  return (
    <div>
      <p className="text-[14px] text-ink-soft">
        {option.label}
        {swatch && <span className="ml-2 font-medium text-foreground">{current?.name}</span>}
        {option.note && <span className="ml-2">· {option.note}</span>}
      </p>
      <ToggleGroup type="single" spacing={swatch ? 1 : 2} value={value} onValueChange={(next) => next && onChange(next)} aria-label={option.label} className="mt-2 flex-wrap">
        {option.values.map((v) =>
          swatch ? (
            <ToggleGroupItem
              key={v.id}
              value={v.id}
              aria-label={v.name}
              className="size-11 min-w-0 rounded-full p-1 transition-transform @4xl:size-10 hover:bg-transparent active:scale-90 data-[state=on]:bg-transparent data-[state=on]:ring-2 data-[state=on]:ring-foreground"
            >
              <span className="size-full rounded-full border border-rule" style={{ background: v.css }} />
            </ToggleGroupItem>
          ) : (
            <ToggleGroupItem
              key={v.id}
              value={v.id}
              className="h-11 rounded-full bg-well px-4 text-[14px] font-medium text-foreground @4xl:h-10 transition-[background-color,color,transform] hover:bg-rule hover:text-foreground active:scale-[0.97] data-[state=on]:bg-foreground data-[state=on]:text-paper"
            >
              {v.name}
            </ToggleGroupItem>
          ),
        )}
      </ToggleGroup>
    </div>
  );
}

function Fitting({ looks }) {
  return (
    <ul aria-label="Looks in fitting" className="-mt-3 flex flex-wrap gap-2">
      {looks.map((look) => (
        <li key={look.id} className="flex h-10 items-center gap-2 rounded-full bg-well pr-3.5 pl-1 text-[14px]">
          <img src={look.front} alt="" className="size-8 rounded-full object-cover object-top" />
          <span className="font-medium">{look.name}</span>
          <span className="text-ink-soft">In fitting</span>
        </li>
      ))}
    </ul>
  );
}

export default function PieceCard({ room, pieces, piece, state, fitting, onPiece, onChoose, onAdd }) {
  const price = useCounted(priceOf(piece, state));
  const [added, setAdded] = useState(false);
  useEffect(() => {
    if (!added) return undefined;
    const timer = setTimeout(() => setAdded(false), 1500);
    return () => clearTimeout(timer);
  }, [added]);
  useEffect(() => setAdded(false), [piece.id]);

  return (
    <section aria-label={piece.name} className="flex flex-col bg-paper @4xl:min-h-0">
      <div className="flex flex-col gap-6 p-6 pb-4 @4xl:min-h-0 @4xl:overflow-y-auto">
      <ToggleGroup type="single" spacing={0.5} value={piece.of ?? piece.id} onValueChange={(next) => next && onPiece(next)} aria-label={`${room.name} in this collection`} className="-mx-1 flex-wrap">
        {pieces.map((p) => (
          <ToggleGroupItem
            key={p.id}
            value={p.id}
            className="h-10 rounded-full px-2.5 text-[14px] font-medium text-ink-soft @4xl:h-9 transition-[background-color,color] hover:bg-well hover:text-foreground data-[state=on]:bg-well data-[state=on]:text-foreground"
          >
            {p.short}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>

      {fitting?.length > 0 && <Fitting looks={fitting} />}

      <header>
        <div className="flex items-start justify-between gap-4">
          <h1 className="font-display text-[34px] leading-[1.02] font-bold tracking-[-0.03em] text-balance">{piece.name}</h1>
          <p className="mt-1 shrink-0 rounded-full bg-price px-3 py-1.5 font-display text-[16px] leading-none font-semibold tabular-nums transition-colors duration-700">
            {money.format(price)}
          </p>
        </div>
        <p className="mt-3 text-[16px] leading-snug text-ink-soft">{piece.line}</p>
      </header>

      <div className="flex flex-col gap-4">
        {rowsOf(piece.options).map((row) => (
          <div key={row[0].key} className={row.length > 1 ? "grid grid-cols-2 gap-4" : undefined}>
            {row.map((option) => (
              <Option key={option.key} option={option} value={state[option.key]} onChange={(value) => onChoose(option.key, value)} />
            ))}
          </div>
        ))}
      </div>

      </div>

      <div className="px-6 pt-2 pb-6">
        <Button
          type="button"
          size="lg"
          className="h-12 w-full rounded-full text-[16px] font-semibold transition-transform active:scale-[0.98]"
          onClick={() => {
            setAdded(true);
            onAdd();
          }}
        >
          {added ? (
            <>
              <Check aria-hidden /> In your bag
            </>
          ) : (
            "Add to bag"
          )}
        </Button>
      </div>
    </section>
  );
}
