export type Side = 'light' | 'dark';

export type PieceType = 'kale' | 'topcu' | 'cekirge' | 'kama' | 'muhafiz' | 'oncu' | 'sqoot' | 'guardian' | 'frog';

export type PromotionType = 'topcu' | 'cekirge' | 'kama' | 'sqoot' | 'guardian' | 'frog';

export interface Piece {
  id: string;
  type: PieceType;
  side: Side;
}

export interface Coord {
  row: number;
  col: number;
}

export interface Move {
  from: Coord;
  to: Coord;
  piece: Piece;
  captured?: Piece;
  capturedList?: Piece[];
  capturedCoords?: Coord[];
  promotion?: PromotionType;
  isCastling?: boolean;
  castlingSide?: 'queen' | 'king';
}

export interface MoveRecord {
  move: Move;
  notation: string;
  boardAfter: (Piece | null)[][];
  capturedByLight: Piece[];
  capturedByDark: Piece[];
  elapsedMs?: number;
}

export type BotId = 'cirak' | 'kalfa' | 'usta' | 'buyukusta';

export type GameMode = 'bot' | 'ranked' | 'local';

export type WorkspaceView = 'play' | 'ranked' | 'openings' | 'puzzles' | 'review' | 'social' | 'spectate';

export type BoardThemeId = 'classic' | 'walnut' | 'slate';

export interface BoardTheme {
  id: BoardThemeId;
  name: string;
  lightSquare: string;
  darkSquare: string;
  lightCoord: string;
  darkCoord: string;
  lastMove: string;
  selected: string;
}

export interface BotProfile {
  id: BotId;
  name: string;
  title: string;
  elo: number;
  description: string;
  depth: number;
  /** Probability [0..1] of making a careless move or overlooking a threat */
  blunderRate: number;
  thinkDelayMs: number;
}

export interface RankedOpponent {
  usernameKey?: string;
  name: string;
  elo: number;
  avatarId: BotId | 'human-1' | 'human-2';
  deltaFromPlayer: number;
  isBot?: boolean;
}

export interface RankedQueueState {
  inQueue: boolean;
  queueCount: number;
  activeMatchesCount: number;
  botFallbackAt?: number | null;
}

export type TimeControlSeconds = 0 | 180 | 300 | 600;

export type GameEndReason =
  | 'kale_yendi'
  | 'sure_doldu'
  | 'pes_etti'
  | 'berabere'
  | 'afk_ban'
  | 'rakip_cikti';

export interface GameResult {
  winner: Side | 'draw';
  reason: GameEndReason;
  message: string;
  eloDelta?: number;
  newElo?: number;
}

export interface OpeningMoveOption {
  notation: string;
  from: Coord;
  to: Coord;
}

export interface OpeningStep {
  kind: 'move' | 'any';
  notation?: string;
  from?: Coord;
  to?: Coord;
  options?: OpeningMoveOption[];
  sampleNotation?: string;
}

export interface OpeningVariant {
  steps: OpeningStep[];
}

export interface OpeningDefinition {
  id: string;
  name: string;
  steps: OpeningStep[];
  variants?: OpeningVariant[];
  createdAt: string;
  isBuiltIn?: boolean;
  description?: string;
}

export interface BoardArrow {
  from: Coord;
  to: Coord;
}

export interface PlayerProfile {
  usernameKey: string;
  username: string;
  elo: number;
  wins: number;
  losses: number;
  draws: number;
  solvedPuzzles: string[];
  banned: boolean;
  banReason: string;
  createdAt: string;
  updatedAt: string;
}

export interface PlayerSession {
  profile: PlayerProfile;
  passHash: string;
}

export interface PuzzleStep {
  from: Coord;
  to: Coord;
  promotion?: PromotionType;
  reply?: {
    from: Coord;
    to: Coord;
    promotion?: PromotionType;
  };
}

export type PuzzleDifficulty = 'easy' | 'medium' | 'hard' | 'master';

export interface PuzzleDefinition {
  id: string;
  title: string;
  rating: number;
  difficulty?: PuzzleDifficulty;
  theme: string;
  description: string;
  playerSide: Side;
  board: (Piece | null)[][];
  solution: PuzzleStep[];
}

export interface FriendshipDoc {
  id: string;
  userA: string;
  userB: string;
  users: string[];
  requesterKey: string;
  status: 'pending' | 'accepted';
  userAName: string;
  userBName: string;
  createdAt: string;
  updatedAt: string;
}

export interface CompactMove {
  from: Coord;
  to: Coord;
  promotion?: PromotionType;
}

export interface SavedMatch {
  id: string;
  ownerKey: string;
  gameMode: GameMode;
  playerSide: Side;
  whiteName: string;
  blackName: string;
  whiteElo: number;
  blackElo: number;
  winner: Side | 'draw';
  reason: GameEndReason;
  openingName: string;
  moves: CompactMove[];
  createdAt: string;
  source: 'cloud' | 'local';
}

export type MoveClassification =
  | 'brilliant'
  | 'great'
  | 'best'
  | 'good'
  | 'book'
  | 'inaccuracy'
  | 'mistake'
  | 'miss'
  | 'blunder';

export interface ScoredCandidateMove {
  move: Move;
  notation: string;
  scoreForMover: number;
  evalCentipawns: number;
  rank: number;
  classification: MoveClassification;
}

export interface MoveBadge {
  coord: Coord;
  glyph: string;
  bgColor: string;
  textColor: string;
  label: string;
  classification: MoveClassification;
}

export interface AnalyzedPly {
  plyIndex: number;
  side: Side;
  move: Move;
  notation: string;
  boardBefore: (Piece | null)[][];
  boardAfter: (Piece | null)[][];
  capturedByLight: Piece[];
  capturedByDark: Piece[];
  evalBeforeLight: number;
  evalAfterLight: number;
  cpLoss: number;
  bestMove: Move | null;
  bestMoveNotation: string | null;
  classification: MoveClassification;
  openingName: string | null;
  tacticalNote?: string;
  tacticalNoteTr?: string;
  topCandidates?: ScoredCandidateMove[];
}

export interface MatchAnalysisSummary {
  plies: AnalyzedPly[];
  openingName: string | null;
  whiteAccuracy: number;
  blackAccuracy: number;
  counts: Record<Side, Record<MoveClassification, number>>;
}
