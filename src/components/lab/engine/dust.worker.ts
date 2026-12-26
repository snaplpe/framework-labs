// The air of the dust, worked out away from the page (see aircore.ts): the picture is only ever handed back, so a slow step here never holds up a frame there.
import { createAir } from './aircore';

const air = createAir();
interface Ask { t: 'init' | 'step'; id: number; dt?: number; pull?: number; sink?: number; fade?: number; wind?: Float32Array; min?: number[]; puffs?: Float32Array; movers?: Float32Array }
self.onmessage = (e: MessageEvent<Ask>) => {
  const m = e.data;
  if (m.t === 'init') { air.init(); (self as unknown as Worker).postMessage({ id: m.id, ready: true }); return; }
  const r = air.step(m.dt!, m.pull!, m.sink!, m.fade!, m.wind!, m.min!, m.puffs!, m.movers!);
  (self as unknown as Worker).postMessage({ id: m.id, amount: r.amount, out: r.out }, [r.out.buffer]);
};
