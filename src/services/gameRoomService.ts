/**
 * Game Room Service
 * Shared types and helpers for multiplayer game rooms. Rooms themselves are
 * created and changed only through the `gameAction` Cloud Function
 * (gameActionClient.ts), which checks the caller's ID token.
 */

// Types
export interface MultiplayerPlayer {
  id: string;
  name: string;
  ready: boolean;
  lastUpdate: number;
}

export interface GameRoom<TGameState = unknown> {
  id: string;
  hostId: string;
  gameType: string;
  status: 'waiting' | 'playing' | 'finished';
  players: { [key: string]: MultiplayerPlayer };
  createdAt: number;
  gameState?: TGameState;
  winnerId?: string | null;
  currentTurn?: string;
}

export type LobbyState = 'idle' | 'creating' | 'joining' | 'waiting' | 'ready' | 'playing' | 'finished';

export interface MultiplayerContext {
  roomId: string | null;
  playerId: string;
  playerName: string;
  isHost: boolean;
  room: GameRoom | null;
  lobbyState: LobbyState;
  error: string | null;
}

export interface CreateRoomResponse {
  success: boolean;
  roomId?: string;
  room?: GameRoom;
  error?: string;
}

export interface JoinRoomResponse {
  success: boolean;
  room?: GameRoom;
  error?: string;
}

export interface GenericResponse {
  success: boolean;
  error?: string;
}

export interface ReadyResponse {
  success: boolean;
  allReady: boolean;
  error?: string;
}

// Constants
export const PLAYER_COLORS = {
  player1: '#22c55e',
  player2: '#3b82f6',
};

// Utilities
export function generatePlayerId(): string {
  return 'player_' + Math.random().toString(36).substring(2, 15);
}
