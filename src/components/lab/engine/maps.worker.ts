// Fetches a picture and unpacks it into plain bytes, the last row first (as the graphics card counts them), with all its smaller copies behind it: everything that would hold up the page.
// (Asked to make the smaller copies itself, the driver on Windows does it there and then, forty milliseconds for a big one.)
import { shrink } from './mips';

type Job = { id: number; url: string; light: boolean };
const work = self as unknown as { onmessage: (e: MessageEvent<Job>) => void; postMessage(m: unknown, t?: Transferable[]): void };
let paper: OffscreenCanvas | null = null, pen: OffscreenCanvasRenderingContext2D | null = null;
work.onmessage = async (e) => {
  const { id, url, light } = e.data; try {
    const r = await fetch(url); if (!r.ok) throw new Error(String(r.status)); const b = await createImageBitmap(await r.blob(), { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), w = b.width, h = b.height;
    if (!paper || !pen) { paper = new OffscreenCanvas(w, h); pen = paper.getContext('2d', { willReadFrequently: true, alpha: false }); if (!pen) throw new Error('no canvas'); } else if (paper.width !== w || paper.height !== h) { paper.width = w; paper.height = h; }
    pen.drawImage(b, 0, 0); b.close(); const d = shrink(pen.getImageData(0, 0, w, h).data, w, h, light); work.postMessage({ id, w, h, d }, [d.buffer]);
  } catch (x) { work.postMessage({ id, error: String(x) }); }
};
export {};
