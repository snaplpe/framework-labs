// Works out the light in the rooms beside the page, so that it never holds up a picture.
import { createSolver, type Shades, type Solver, type Tubes } from './skywork.ts';
import type { Vec3 } from './math.ts';

const port = self as unknown as { onmessage: ((e: MessageEvent) => void) | null; postMessage(m: unknown, move?: Transferable[]): void };
const solvers: { fine?: Solver; rough?: Solver } = {}; let now: Solver | null = null, going = false;
function run() { going = false; if (!now) return; const t = performance.now(); while (!now.calm && performance.now() - t < 12) { const l = now.step(); if (l) port.postMessage(l, [l.data.buffer as ArrayBuffer]); } if (!now.calm) { going = true; setTimeout(run, 0); } }
port.onmessage = (e: MessageEvent) => { const m = e.data as { list: Shades; sun: Vec3; tubes?: Tubes; fine: boolean }; now = m.fine ? (solvers.fine ??= createSolver(true)) : (solvers.rough ??= createSolver(false)); now.set(m.list, m.sun, m.tubes); if (!going) { going = true; run(); } };
