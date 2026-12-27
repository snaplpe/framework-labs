// Fetches models and unpacks them beside the page (model.ts).
import { places, ready, unpack } from './model';

const work = self as unknown as { onmessage: (e: MessageEvent<{ id: number; url: string }>) => void; postMessage(m: unknown, t?: Transferable[]): void };
work.onmessage = async (e) => {
  const { id, url } = e.data; try {
    const r = await fetch(url); if (!r.ok) throw new Error(String(r.status)); const raw = await r.arrayBuffer(); await ready; const model = unpack(raw); model.flat = places(model);
    work.postMessage({ id, raw, model }, [raw, model.pos.buffer, model.nor.buffer, model.uv.buffer, model.tint.buffer, model.surf.buffer, model.idx.buffer, model.flat.buffer]);
  } catch (x) { work.postMessage({ id, error: String(x) }); }
};
export {};
