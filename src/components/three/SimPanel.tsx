'use client';

import { useEffect, useRef, useState } from 'react';

/** Live hazard demo for the login brand panel. Loads three.js only on the client. */
export default function SimPanel() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [phase, setPhase] = useState('');

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    let sim: { resize: () => void; dispose: () => void } | undefined;
    let obs: ResizeObserver | undefined;
    let dead = false;

    import('./houseSim')
      .then(({ HouseSim }) => {
        if (dead) return;
        sim = new HouseSim(canvas, setPhase);
        obs = new ResizeObserver(() => sim?.resize());
        obs.observe(canvas);
      })
      .catch(() => {
        /* WebGL unavailable: panel just stays empty */
      });

    return () => {
      dead = true;
      obs?.disconnect();
      sim?.dispose();
    };
  }, []);

  return (
    <div className="sim-panel">
      <canvas ref={canvasRef} className="sim-canvas" aria-label="Demo: a small house tested against flood, wind, earthquake and fire" />
      {phase && (
        <div className="sim-hud">
          <span className="sim-dot" />
          Testing: {phase}
        </div>
      )}
    </div>
  );
}
