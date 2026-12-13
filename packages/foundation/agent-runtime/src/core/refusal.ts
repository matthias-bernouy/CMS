/** Only a trusted execution adapter may certify that a queued request never reached dispatch. */
export class TaskRequestNotStarted extends Error {}
