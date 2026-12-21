/**
 * Local bilingual (ja/en) strings for the Othello game UI.
 *
 * Kept inside the component directory (per the revamp spec) rather than the
 * shared gameTranslations catalog, so this game can add copy without touching
 * files other games depend on. Consumed via `useGameLanguage()`.
 */

import type { GameLanguage } from '../constants/gameTranslations';
import type { Difficulty } from '../common/types';

export interface OthelloStrings {
  title: string;
  tagline: string;
  aiMatch: string;
  setupSinglePlayer: string;
  difficulty: string;
  chooseColor: string;
  black: string;
  white: string;
  moveFirst: string;
  moveSecond: string;
  startVsAi: string;
  howToPlay: string;
  yourTurn: string;
  aiTurn: string;
  opponentTurn: (name: string) => string;
  thinking: string;
  waitingFor: (name: string) => string;
  blackToPlay: string;
  whiteToPlay: string;
  blackMustPass: string;
  whiteMustPass: string;
  passed: (who: string, next: string) => string;
  aiPlayed: (move: string, next: string) => string;
  blackWins: (a: number, b: number) => string;
  whiteWins: (a: number, b: number) => string;
  draw: (a: number, b: number) => string;
  youAre: (color: string) => string;
  youAreVs: (color: string, name: string) => string;
  playAgain: string;
  backToLobby: string;
  newGame: string;
  moveHistory: string;
  noMoves: string;
  pass: string;
  discsLabel: string;
  undo: string;
  hint: string;
  hintThinking: string;
  hintResult: (move: string) => string;
  hintSuggested: string;
  // Info modal
  objectiveTitle: string;
  objectiveBody: string;
  rulesTitle: string;
  rules: string[];
  strategyTitle: string;
  strategies: string[];
  difficultyLabels: Record<Difficulty, { label: string; description: string }>;
  /** The online (two-player room) lobby. */
  lobby: {
    createRoom: string;
    joinRoom: string;
    yourName: string;
    roomPassword: string;
    roomCode: string;
    back: string;
    create: string;
    creating: string;
    join: string;
    joining: string;
    waitingRoom: string;
    roomCodeLabel: string;
    shareCode: string;
    players: string;
    youTag: string;
    blackFirst: string;
    whiteSecond: string;
    ready: string;
    notReady: string;
    cancelReady: string;
    waitingForPlayer: string;
    youPlayAs: string;
    leave: string;
    startGame: string;
    waitingForHost: string;
    creatingRoom: string;
    joiningRoom: string;
    chooseAction: string;
    /** The room's error messages, keyed by their English text: the lobby's own, and the fixed ones the room server returns. */
    errors: Record<string, string>;
    /** A room server reply that was not JSON, by its HTTP status. */
    httpError: (status: string) => string;
    /** The room server's refusal of a request it could not tie to a signed-in (or anonymous) player: "Unauthorized: …". */
    unauthorized: string;
  };
}

const en: OthelloStrings = {
  title: 'Othello',
  tagline: 'Pick a match type, color, and AI strength before the board opens.',
  aiMatch: 'AI match',
  setupSinglePlayer: 'Set up single player',
  difficulty: 'Select difficulty',
  chooseColor: 'Choose your color',
  black: 'Black',
  white: 'White',
  moveFirst: 'Moves first',
  moveSecond: 'Moves second',
  startVsAi: 'Start vs AI',
  howToPlay: 'How to Play',
  yourTurn: 'Your turn',
  aiTurn: 'AI turn',
  opponentTurn: (name) => `${name}'s turn`,
  thinking: 'AI is thinking…',
  waitingFor: (name) => `Waiting for ${name}…`,
  blackToPlay: 'Black to play',
  whiteToPlay: 'White to play',
  blackMustPass: 'Black must pass',
  whiteMustPass: 'White must pass',
  passed: (who, next) => `${who} passed. ${next} to play`,
  aiPlayed: (move, next) => `AI played ${move}. ${next} to play`,
  blackWins: (a, b) => `Black wins ${a}–${b}!`,
  whiteWins: (a, b) => `White wins ${a}–${b}!`,
  draw: (a, b) => `Draw ${a}–${b}`,
  youAre: (color) => `You are playing as ${color}`,
  youAreVs: (color, name) => `You are ${color} vs ${name}`,
  playAgain: 'Play Again',
  backToLobby: 'Back to Lobby',
  newGame: 'New Game',
  moveHistory: 'Move history',
  noMoves: 'No moves yet',
  pass: 'Pass',
  discsLabel: 'discs',
  undo: 'Undo',
  hint: 'Hint',
  hintThinking: 'Finding a move…',
  hintResult: (move) => `Hint: ${move}`,
  hintSuggested: 'suggested move',
  objectiveTitle: 'Objective',
  objectiveBody: 'Have more discs than your opponent when the game ends.',
  rulesTitle: 'Rules',
  rules: [
    'Black moves first',
    'Place a disc to flip your opponent’s discs',
    'A move must flip at least one disc',
    'Discs flip in all 8 directions at once',
    'If you can’t move, you must pass',
    'The game ends when neither player can move',
  ],
  strategyTitle: 'Strategy',
  strategies: [
    'Corners are gold — they can never be flipped',
    'Avoid the squares next to empty corners (X-squares)',
    'Control edges to build stable discs',
    'Fewer discs mid-game is often stronger (mobility)',
  ],
  difficultyLabels: {
    easy: { label: 'Easy', description: 'Depth 2 — quick, casual' },
    medium: { label: 'Medium', description: 'Depth 4 — a solid club opponent' },
    hard: { label: 'Hard', description: 'Depth 6 + exact endgame' },
    expert: { label: 'Expert', description: '~1s/move, deepens adaptively' },
    master: { label: 'Master', description: '~2.5s/move, strongest search' },
  },
  lobby: {
    createRoom: 'Create Room',
    joinRoom: 'Join Room',
    yourName: 'Your Name',
    roomPassword: 'Room Password',
    roomCode: 'Room Code',
    back: 'Back',
    create: 'Create',
    creating: 'Creating...',
    join: 'Join',
    joining: 'Joining...',
    waitingRoom: 'Waiting Room',
    roomCodeLabel: 'Room Code:',
    shareCode: 'Share this code with your friend',
    players: 'Players',
    youTag: '(You)',
    blackFirst: 'Black (first)',
    whiteSecond: 'White (second)',
    ready: 'Ready',
    notReady: 'Not Ready',
    cancelReady: 'Not Ready',
    waitingForPlayer: 'Waiting for another player...',
    youPlayAs: 'You will play as:',
    leave: 'Leave',
    startGame: 'Start Game',
    waitingForHost: 'Waiting for host to start...',
    creatingRoom: 'Creating room...',
    joiningRoom: 'Joining room...',
    chooseAction: 'Choose a multiplayer action above.',
    errors: {
      'Room not found': 'No room has that code.',
      'Incorrect password': "That password doesn't match the room.",
      'Game already in progress': 'That game has already started.',
      'Room is full': 'That room is full.',
      'Missing required fields': 'Fill in every field first.',
    },
    httpError: (status) => `The server replied with an error (HTTP ${status}).`,
    unauthorized: "The server couldn't confirm who you are. Reload the page and try again.",
  },
};

const ja: OthelloStrings = {
  title: 'オセロ',
  tagline: '対戦モード・手番・AIの強さを選んで対局を始めましょう。',
  aiMatch: 'AI対戦',
  setupSinglePlayer: 'ひとりで遊ぶ設定',
  difficulty: '難易度を選択',
  chooseColor: '手番を選択',
  black: '黒',
  white: '白',
  moveFirst: '先手',
  moveSecond: '後手',
  startVsAi: 'AIと対戦',
  howToPlay: '遊び方',
  yourTurn: 'あなたの番',
  aiTurn: 'AIの番',
  opponentTurn: (name) => `${name}の番`,
  thinking: 'AIが考えています…',
  waitingFor: (name) => `${name}を待っています…`,
  blackToPlay: '黒の番',
  whiteToPlay: '白の番',
  blackMustPass: '黒はパスです',
  whiteMustPass: '白はパスです',
  passed: (who, next) => `${who}がパスしました。${next}の番`,
  aiPlayed: (move, next) => `AIが${move}に着手。${next}の番`,
  blackWins: (a, b) => `黒の勝ち ${a}–${b}！`,
  whiteWins: (a, b) => `白の勝ち ${a}–${b}！`,
  draw: (a, b) => `引き分け ${a}–${b}`,
  youAre: (color) => `あなたは${color}です`,
  youAreVs: (color, name) => `あなたは${color}（対 ${name}）`,
  playAgain: 'もう一度',
  backToLobby: 'ロビーへ戻る',
  newGame: '新しい対局',
  moveHistory: '棋譜',
  noMoves: 'まだ着手はありません',
  pass: 'パス',
  discsLabel: '枚',
  undo: '待った',
  hint: 'ヒント',
  hintThinking: '候補手を探しています…',
  hintResult: (move) => `ヒント: ${move}`,
  hintSuggested: 'おすすめの手',
  objectiveTitle: '目的',
  objectiveBody: '対局終了時に相手より多くの石を並べましょう。',
  rulesTitle: 'ルール',
  rules: [
    '黒が先手です',
    '石を置いて相手の石を挟んで裏返します',
    '最低1枚は裏返せる場所にしか置けません',
    '8方向すべてを同時に裏返します',
    '置ける場所がなければパスします',
    'どちらも置けなくなると終局です',
  ],
  strategyTitle: '戦略',
  strategies: [
    '隅は最強 — 裏返されることがありません',
    '空いた隅の隣（X打ち）は避けましょう',
    '辺を押さえて安定石を作りましょう',
    '中盤は石数が少ない方が有利なことも（着手可能数）',
  ],
  difficultyLabels: {
    easy: { label: '初級', description: '深さ2 — 気軽に対局' },
    medium: { label: '中級', description: '深さ4 — 手応えのある相手' },
    hard: { label: '上級', description: '深さ6＋終盤完全読み' },
    expert: { label: 'エキスパート', description: '約1秒/手・可変深さ' },
    master: { label: 'マスター', description: '約2.5秒/手・最強探索' },
  },
  lobby: {
    createRoom: 'ルームを作る',
    joinRoom: 'ルームに参加',
    yourName: 'あなたの名前',
    roomPassword: 'ルームのパスワード',
    roomCode: 'ルームコード',
    back: '戻る',
    create: '作成',
    creating: '作成中…',
    join: '参加',
    joining: '参加中…',
    waitingRoom: '待機ルーム',
    roomCodeLabel: 'ルームコード:',
    shareCode: 'このコードを友だちに伝えてください',
    players: 'プレイヤー',
    youTag: '（あなた）',
    blackFirst: '黒（先手）',
    whiteSecond: '白（後手）',
    ready: '準備OK',
    notReady: '準備中',
    cancelReady: '準備を取り消す',
    waitingForPlayer: 'もう1人の参加を待っています…',
    youPlayAs: 'あなたの石:',
    leave: '退出',
    startGame: 'ゲーム開始',
    waitingForHost: 'ホストの開始を待っています…',
    creatingRoom: 'ルームを作成中…',
    joiningRoom: 'ルームに参加中…',
    chooseAction: '上のボタンからオンライン対戦を選んでください。',
    errors: {
      'Room was closed': 'ルームが閉じられました',
      'Failed to create room': 'ルームを作成できませんでした',
      'Failed to join room': 'ルームに参加できませんでした',
      'Network error': '通信エラーが発生しました',
      'Room not found': 'このコードのルームは見つかりません',
      'Incorrect password': 'パスワードが違います',
      'Game already in progress': 'このルームではもうゲームが始まっています',
      'Room is full': 'このルームは満員です',
      'Missing required fields': 'すべての項目を入力してください',
    },
    httpError: (status) => `サーバーでエラーが発生しました（HTTP ${status}）`,
    unauthorized: 'サーバーで本人確認ができませんでした。ページを再読み込みしてもう一度お試しください',
  },
};

export function getOthelloStrings(language: GameLanguage): OthelloStrings {
  return language === 'ja' ? ja : en;
}

/**
 * A room error as the lobby shows it, in the page's language. The room server's replies are a fixed set of English
 * messages (`src/lib/gameRoom.ts`, the room API routes, the `gameAction` function's "Unauthorized: …" refusal, and
 * `gameActionClient`'s `HTTP <status>` for a reply that was not JSON); the ones the lobby knows are translated, and
 * anything else is shown as the server wrote it.
 */
export function othelloLobbyError(lobby: OthelloStrings['lobby'], message: string): string {
  if (Object.prototype.hasOwnProperty.call(lobby.errors, message)) return lobby.errors[message];
  const http = /^HTTP (\d{3})$/.exec(message);
  if (http) return lobby.httpError(http[1]);
  if (/^Unauthorized\b/.test(message)) return lobby.unauthorized;
  return message;
}
