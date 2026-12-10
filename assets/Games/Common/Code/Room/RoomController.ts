export interface RoomExitState { cardsDealt?: boolean; phase?: unknown; legacyState?: unknown }

export type CommonRoomManualExitStatus = 'waiting' | 'active' | 'finished' | 'spectator' | 'unknown';

/** Only a confirmed waiting room, a terminal match, or a spectator may use Back. */
export function roomManualExitStatus(phase: unknown, context: Readonly<{
    started?: boolean;
    finished?: boolean;
    spectator?: boolean;
}> = {}): CommonRoomManualExitStatus {
    if (context.spectator) return 'spectator';
    if (context.finished) return 'finished';
    if (context.started) return 'active';
    const normalized = typeof phase === 'string' ? phase.trim().toUpperCase() : '';
    if (!normalized) return 'unknown';
    if (normalized === 'WAITING' || normalized === 'LOBBY' || normalized === 'NOT_STARTED') return 'waiting';
    // A round settlement or a dealer-selection stage is not a terminal match.
    return 'active';
}

/** Ready and other pre-deal choices never prevent leaving; only an active dealt round does. */
export function canLeaveRoom(state: RoomExitState): boolean {
  if (typeof state.cardsDealt === 'boolean') return !state.cardsDealt;
  const phase = String(state.phase ?? '').trim().toUpperCase();
  if (phase) return !['PLAYING', 'RESPONDING'].includes(phase);
  return Number(state.legacyState ?? 0) !== 1;
}
