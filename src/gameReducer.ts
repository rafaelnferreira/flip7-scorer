import { displayPlayerLabel } from './player';

export type GamePhase = 'setup' | 'playing' | 'gameOver';

export interface Player {
  id: string;
  name: string;
  total: number;
}

export interface Winner {
  players: Player[];
  score: number;
}

export interface GameState {
  phase: GamePhase;
  players: Player[];
  round: number;
  roundScores: Record<string, string>;
  winner: Winner | null;
  victoriesRecorded: boolean;
}

export type GameAction =
  | { type: 'START_GAME'; players: Array<{ id?: string; name: string }> }
  | { type: 'SET_ROUND_SCORE'; playerId: string; value: string }
  | { type: 'FINISH_ROUND' }
  | { type: 'NEW_GAME' }
  | { type: 'PLAY_AGAIN' }
  | { type: 'MARK_VICTORIES_RECORDED' }
  | { type: 'RESTORE'; state: GameState };

export const WINNING_SCORE = 200;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 10;
const STORAGE_KEY = 'flip7-scorer-state';

export const initialState: GameState = {
  phase: 'setup',
  players: [],
  round: 1,
  roundScores: {},
  winner: null,
  victoriesRecorded: false,
};

function createPlayerId(index: number): string {
  return `player-${index}-${crypto.randomUUID()}`;
}

export function sanitizeRoundScore(value: string): {
  value: string;
  rejectedNegative: boolean;
} {
  if (!value) {
    return { value: '', rejectedNegative: false };
  }
  if (value.includes('-')) {
    return { value: '', rejectedNegative: true };
  }
  return { value: value.replace(/\D/g, ''), rejectedNegative: false };
}

/** Keep negatives visible in the field so typing - then 5 cannot become +5. */
export function applyRoundScoreInput(raw: string): {
  displayed: string;
  stored: string;
  rejectedNegative: boolean;
} {
  const sanitized = sanitizeRoundScore(raw);
  if (sanitized.rejectedNegative) {
    return { displayed: raw, stored: '', rejectedNegative: true };
  }
  return {
    displayed: sanitized.value,
    stored: sanitized.value,
    rejectedNegative: false,
  };
}

/** Digits-only draft for the player count field; count is set only when in range. */
export function parsePlayerCountInput(raw: string): {
  displayed: string;
  count: number | null;
} {
  const displayed = raw.replace(/\D/g, '');
  if (!displayed) {
    return { displayed: '', count: null };
  }
  const parsed = Number.parseInt(displayed, 10);
  if (!Number.isFinite(parsed) || parsed < MIN_PLAYERS || parsed > MAX_PLAYERS) {
    return { displayed, count: null };
  }
  return { displayed, count: parsed };
}

/** Clamp a draft player count to [MIN_PLAYERS, MAX_PLAYERS] for blur/commit. */
export function clampPlayerCount(raw: string | number): number {
  const parsed =
    typeof raw === 'number' ? raw : Number.parseInt(String(raw).replace(/\D/g, ''), 10);
  if (!Number.isFinite(parsed) || Number.isNaN(parsed)) {
    return MIN_PLAYERS;
  }
  return Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, parsed));
}

function parseScore(value: string): number {
  if (!value) {
    return 0;
  }
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return 0;
  }
  return parsed;
}

function emptyRoundScores(players: Player[]): Record<string, string> {
  return Object.fromEntries(players.map((player) => [player.id, '']));
}

function findWinner(players: Player[]): Winner | null {
  const contenders = players.filter((player) => player.total >= WINNING_SCORE);
  if (contenders.length === 0) {
    return null;
  }

  const topScore = Math.max(...contenders.map((player) => player.total));
  const winners = contenders.filter((player) => player.total === topScore);

  return { players: winners, score: topScore };
}

export function gameReducer(state: GameState, action: GameAction): GameState {
  switch (action.type) {
    case 'START_GAME': {
      const players: Player[] = action.players.map((player, index) => ({
        id: player.id?.trim() || createPlayerId(index),
        name: player.name.trim() || `Player ${index + 1}`,
        total: 0,
      }));

      return {
        phase: 'playing',
        players,
        round: 1,
        roundScores: emptyRoundScores(players),
        winner: null,
        victoriesRecorded: false,
      };
    }

    case 'SET_ROUND_SCORE': {
      const sanitized = sanitizeRoundScore(action.value);
      if (sanitized.rejectedNegative) {
        return state;
      }
      return {
        ...state,
        roundScores: {
          ...state.roundScores,
          [action.playerId]: sanitized.value,
        },
      };
    }

    case 'FINISH_ROUND': {
      const updatedPlayers = state.players.map((player) => ({
        ...player,
        total: player.total + parseScore(state.roundScores[player.id] ?? ''),
      }));

      const winner = findWinner(updatedPlayers);
      if (winner) {
        return {
          ...state,
          phase: 'gameOver',
          players: updatedPlayers,
          roundScores: emptyRoundScores(updatedPlayers),
          winner,
          victoriesRecorded: false,
        };
      }

      return {
        ...state,
        players: updatedPlayers,
        round: state.round + 1,
        roundScores: emptyRoundScores(updatedPlayers),
      };
    }

    case 'NEW_GAME':
      return { ...initialState };

    case 'PLAY_AGAIN': {
      const resetPlayers = state.players.map((player) => ({
        ...player,
        total: 0,
      }));

      return {
        phase: 'playing',
        players: resetPlayers,
        round: 1,
        roundScores: emptyRoundScores(resetPlayers),
        winner: null,
        victoriesRecorded: false,
      };
    }

    case 'MARK_VICTORIES_RECORDED':
      return {
        ...state,
        victoriesRecorded: true,
      };

    case 'RESTORE':
      return action.state;

    default:
      return state;
  }
}

export function loadSavedState(): GameState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as GameState;
    if (!parsed.phase || !Array.isArray(parsed.players)) {
      return null;
    }
    return {
      ...parsed,
      victoriesRecorded: parsed.victoriesRecorded ?? false,
    };
  } catch {
    return null;
  }
}

export function saveState(state: GameState): void {
  if (state.phase === 'setup') {
    localStorage.removeItem(STORAGE_KEY);
    return;
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

export function formatWinnerMessage(
  winner: Winner,
  allPlayers: Array<{ id: string; name: string }> = winner.players,
): string {
  const names = winner.players.map((player) => displayPlayerLabel(player, allPlayers));
  if (names.length === 1) {
    return `${names[0]} wins with ${winner.score} points!`;
  }
  if (names.length === 2) {
    return `${names[0]} and ${names[1]} tie with ${winner.score} points!`;
  }
  const last = names.pop();
  return `${names.join(', ')}, and ${last} tie with ${winner.score} points!`;
}
