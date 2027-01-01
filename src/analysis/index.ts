// The Analysis engine: a structural solver, separate from the lab's physics. Start with CONVENTIONS.md.
export * from './model.ts';
export { solve, ENGINE, type SolveOptions } from './solve.ts';
export { stationAt, stationOf, forcesAt } from './results.ts';
