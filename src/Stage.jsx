import { useEffect, useRef, useState } from "react";
import { createStage } from "./show/engine";

export default function Stage({ piece, state, closer, wide, clear }) {
  const host = useRef(null);
  const canvas = useRef(null);
  const stage = useRef(null);
  const latest = useRef({ pieceId: piece.id, state, closer, wide, clear });
  latest.current = { pieceId: piece.id, state, closer, wide, clear };
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let made = null;
    try {
      made = createStage(canvas.current, { onLost: () => setAttempt((n) => n + 1) });
    } catch (error) {
      canvas.current.stageError = String(error);
      made = null;
    }
    if (!made) {
      setFailed(true);
      return undefined;
    }
    stage.current = made;
    canvas.current.stage = made;
    const fit = () => {
      const box = host.current.getBoundingClientRect();
      const now = latest.current;
      made.resize(box.width, box.height, window.devicePixelRatio || 1);
      const fx = now.wide ? Math.min(0.5, Math.max(0.27, (box.width - now.clear) / 2 / box.width)) : 0.5;
      made.frame({ fx, fy: now.wide ? 0.66 : 0.6, top: now.wide ? 0.14 : 0.17 });
    };
    made.fit = fit;
    const observer = new ResizeObserver(fit);
    observer.observe(host.current);
    fit();
    made.closer(latest.current.closer);
    made.show(latest.current.pieceId, latest.current.state);
    return () => {
      observer.disconnect();
      made.destroy();
      stage.current = null;
    };
  }, [attempt]);

  useEffect(() => stage.current?.fit(), [wide, clear]);
  useEffect(() => stage.current?.show(piece.id, state), [piece.id, state]);
  useEffect(() => stage.current?.closer(closer), [closer]);

  return (
    <div ref={host} className="absolute inset-0 overflow-hidden bg-tone transition-[background-color] duration-700">
      <canvas key={attempt} ref={canvas} aria-label={`${piece.name} on the studio set`} role="img" className="block size-full" />
      {failed && (
        <p className="absolute inset-x-6 top-1/2 mx-auto max-w-[32ch] -translate-y-1/2 rounded-2xl bg-paper p-4 text-center text-[16px]">
          The showroom needs WebGL 2. Turn on hardware acceleration, then reload.
        </p>
      )}
    </div>
  );
}
