// Fetches a picture and unpacks it into plain bytes, the last row first (as the graphics card counts them), beside the page.
type Job = { id: number; url: string };
const work = self as unknown as { onmessage: (e: MessageEvent<Job>) => void; postMessage(m: unknown, t?: Transferable[]): void };
let paper: OffscreenCanvas | null = null, pen: OffscreenCanvasRenderingContext2D | null = null;
work.onmessage = async (e) => {
  const { id, url } = e.data; try {
    const r = await fetch(url); if (!r.ok) throw new Error(String(r.status)); const b = await createImageBitmap(await r.blob(), { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), w = b.width, h = b.height;
    if (!paper || !pen) { paper = new OffscreenCanvas(w, h); pen = paper.getContext('2d', { willReadFrequently: true, alpha: false }); if (!pen) throw new Error('no canvas'); } else if (paper.width !== w || paper.height !== h) { paper.width = w; paper.height = h; }
    pen.drawImage(b, 0, 0); b.close(); const d = pen.getImageData(0, 0, w, h).data; work.postMessage({ id, w, h, d }, [d.buffer]);
  } catch (x) { work.postMessage({ id, error: String(x) }); }
};
export {};
