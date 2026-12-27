// Cuts broken pieces out of models beside the page (cut.ts). The models are sent once, and kept.
import { createCutter, type Broken, type Whole4 } from './cut';

const work = self as unknown as { onmessage: (e: MessageEvent) => void; postMessage(m: unknown, t?: Transferable[]): void }, cutter = createCutter(), models = new Map<string, Whole4>();
work.onmessage = (e) => {
  const m = e.data as { forget?: boolean; id?: number; key: string; base?: Whole4; whole: Set<number>; broken: Broken[] }; if (m.forget) { models.clear(); return; } if (m.base) { models.set(m.key, m.base); return; }
  const base = models.get(m.key); let cut = null; try { cut = base ? cutter.cutUp(base, m.whole, m.broken) : null; } catch { /* (the light one stays) */ }
  work.postMessage({ id: m.id, cut }, cut ? [cut.pos.buffer, cut.nor.buffer, cut.uv.buffer, cut.tint.buffer, cut.surf.buffer, cut.idx.buffer, ...(cut.on ? [cut.on.buffer] : [])] : []);
};
export {};
