/** Explicitly public tool diagnostics; arbitrary host errors never cross the worker boundary. */
export class WorkspaceBridgeRefusal extends Error {}
