import {
  BotId,
  BotProfile,
  Move,
  MoveClassification,
  Piece,
  RankedOpponent,
  ScoredCandidateMove,
  Side,
} from '../types/game';
import {
  BOARD_SIZE,
  PIECE_VALUES,
  applyMove,
  findKale,
  formatMoveNotation,
  getAllLegalMoves,
  getMoveCapturedPieces,
  isKaleThreatened,
} from './rules';

export const BOT_PROFILES: Record<BotId, BotProfile> = {
  cirak: {
    id: 'cirak',
    name: 'Rookie Bot',
    title: 'Carefree Novice',
    elo: 450,
    description: 'Plays quickly and occasionally overlooks exposed pieces or Castle threats.',
    depth: 1,
    blunderRate: 0.42,
    thinkDelayMs: 420,
  },
  kalfa: {
    id: 'kalfa',
    name: 'Tactician Bot',
    title: 'Balanced Challenger',
    elo: 950,
    description: 'Spots direct Castle threats and evaluates simple material trades.',
    depth: 2,
    blunderRate: 0.16,
    thinkDelayMs: 550,
  },
  usta: {
    id: 'usta',
    name: 'Sharpshooter Bot',
    title: 'Tactical Sniper',
    elo: 1450,
    description: 'Sets up tactical traps, spots forks, and punishes careless moves.',
    depth: 3,
    blunderRate: 0.03,
    thinkDelayMs: 650,
  },
  buyukusta: {
    id: 'buyukusta',
    name: 'Grandmaster Castle',
    title: 'Relentless Strategist',
    elo: 1900,
    description: 'Calculates deeply, controls the center, and squeezes your Castle step by step.',
    depth: 4,
    blunderRate: 0,
    thinkDelayMs: 750,
  },
};

const RANKED_BOT_NAMES: Record<BotId, string[]> = {
  cirak: ['Pebble Bot', 'Squire Bot', 'Drift Bot'],
  kalfa: ['Vanguard Bot', 'Kestrel Bot', 'Sentinel Bot'],
  usta: ['Bastion Bot', 'Falcon Bot', 'Cipher Bot'],
  buyukusta: ['Monolith Bot', 'Apex Castle', 'Iron Crown'],
};

const CENTER_BONUS = [
  [0, 4, 8, 10, 8, 4, 0],
  [4, 10, 16, 20, 16, 10, 4],
  [8, 16, 24, 28, 24, 16, 8],
  [10, 20, 28, 34, 28, 20, 10],
  [8, 16, 24, 28, 24, 16, 8],
  [4, 10, 16, 20, 16, 10, 4],
  [0, 4, 8, 10, 8, 4, 0],
];

function randInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/**
 * Ranked Matchmaking Distribution:
 * - 86% chance: either playerElo - 10 or playerElo + 20 (50/50 split)
 * - 7% chance: playerElo + 50
 * - 7% chance: playerElo - 50
 */
export function rollRankedOpponent(playerElo: number): RankedOpponent {
  const roll = Math.random();
  let targetElo: number;

  if (roll < 0.86) {
    targetElo = Math.random() < 0.5 ? playerElo - 10 : playerElo + 20;
  } else if (roll < 0.93) {
    targetElo = playerElo + 50;
  } else {
    targetElo = playerElo - 50;
  }

  const clampedElo = Math.max(0, targetElo);
  const avatarId: BotId =
    clampedElo < 650
      ? 'cirak'
      : clampedElo < 1150
      ? 'kalfa'
      : clampedElo < 1600
      ? 'usta'
      : 'buyukusta';

  const pool = RANKED_BOT_NAMES[avatarId];
  const name = pool[Math.floor(Math.random() * pool.length)];

  return {
    name,
    elo: clampedElo,
    avatarId,
    deltaFromPlayer: clampedElo - playerElo,
  };
}

/**
 * Computes randomized Elo change scaled to opponent rating difference.
 * E.g. beating a higher-rated (+20) opponent yields +17..+24.
 */
export function computeRankedEloDelta(
  playerElo: number,
  opponentElo: number,
  outcome: 'win' | 'loss' | 'draw'
): number {
  const diff = opponentElo - playerElo;

  if (outcome === 'win') {
    if (diff >= 40) return randInt(22, 30);
    if (diff >= 10) return randInt(17, 24);
    if (diff <= -40) return randInt(8, 13);
    return randInt(12, 17);
  }

  if (outcome === 'loss') {
    if (diff >= 40) return -randInt(8, 13);
    if (diff >= 10) return -randInt(11, 16);
    if (diff <= -40) return -randInt(22, 30);
    return -randInt(16, 22);
  }

  // Draw
  if (diff >= 40) return randInt(4, 8);
  if (diff >= 10) return randInt(1, 4);
  if (diff <= -40) return -randInt(4, 8);
  return randInt(-2, 1);
}

export function getMinAttackerValue(
  board: (Piece | null)[][],
  targetRow: number,
  targetCol: number,
  attackerSide: Side
): number {
  const dirForward = attackerSide === 'light' ? -1 : 1;
  let minVal = Infinity;

  // 1. Orthogonal rays (Guardian full range sweeping over enemy pieces; Gunner/Sqoot up to 3 blocked by ANY piece; Castle/Guard/Hopper 1 square)
  const orthoDirs = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];
  for (const [dr, dc] of orthoDirs) {
    let blockedByEnemy = false;
    for (let step = 1; step < BOARD_SIZE; step++) {
      const nr = targetRow + dr * step;
      const nc = targetCol + dc * step;
      if (nr < 0 || nr >= BOARD_SIZE || nc < 0 || nc >= BOARD_SIZE) break;
      const p = board[nr][nc];
      if (!p) continue;
      if (p.side === attackerSide) {
        if (p.type === 'guardian') {
          if (PIECE_VALUES.guardian < minVal) minVal = PIECE_VALUES.guardian;
        } else if (!blockedByEnemy) {
          if (step <= 3 && p.type === 'topcu') {
            if (PIECE_VALUES.topcu < minVal) minVal = PIECE_VALUES.topcu;
          } else if (step <= 3 && p.type === 'sqoot') {
            if (PIECE_VALUES.sqoot < minVal) minVal = PIECE_VALUES.sqoot;
          } else if (step === 1 && p.type === 'kale') {
            if (PIECE_VALUES.kale < minVal) minVal = PIECE_VALUES.kale;
          } else if (step === 1 && p.type === 'muhafiz' && dr === -dirForward) {
            if (PIECE_VALUES.muhafiz < minVal) minVal = PIECE_VALUES.muhafiz;
          } else if (step === 1 && p.type === 'cekirge' && (dr === -dirForward || dr === dirForward)) {
            if (PIECE_VALUES.cekirge < minVal) minVal = PIECE_VALUES.cekirge;
          } else if (step === 1 && p.type === 'frog') {
            if (PIECE_VALUES.frog < minVal) minVal = PIECE_VALUES.frog;
          }
        }
        // Friendly pieces block every orthogonal attacker including Guardians
        break;
      }
      // Enemy piece blocks Gunner/Sqoot/etc., but an attacker-side Guardian can sweep over it
      blockedByEnemy = true;
    }
  }

  // 2. Diagonal rays (Sqoot up to 3 squares, Kama up to 2 squares, Hopper 1 square diag, Scout/Guard 1 square forward-diag)
  const diagDirs = [
    [-1, -1],
    [-1, 1],
    [1, -1],
    [1, 1],
  ];
  for (const [dr, dc] of diagDirs) {
    for (let step = 1; step <= 3; step++) {
      const nr = targetRow + dr * step;
      const nc = targetCol + dc * step;
      if (nr < 0 || nr >= BOARD_SIZE || nc < 0 || nc >= BOARD_SIZE) break;
      const p = board[nr][nc];
      if (!p) continue;
      if (p.side === attackerSide) {
        if (p.type === 'sqoot') {
          if (PIECE_VALUES.sqoot < minVal) minVal = PIECE_VALUES.sqoot;
        } else if (step <= 2 && p.type === 'kama') {
          if (PIECE_VALUES.kama < minVal) minVal = PIECE_VALUES.kama;
        } else if (step === 1 && p.type === 'cekirge') {
          if (PIECE_VALUES.cekirge < minVal) minVal = PIECE_VALUES.cekirge;
        } else if (step === 1 && p.type === 'frog') {
          if (PIECE_VALUES.frog < minVal) minVal = PIECE_VALUES.frog;
        } else if (step === 1 && p.type === 'oncu' && dr === -dirForward) {
          if (PIECE_VALUES.oncu < minVal) minVal = PIECE_VALUES.oncu;
        } else if (step === 1 && p.type === 'muhafiz' && dr === -dirForward) {
          if (PIECE_VALUES.muhafiz < minVal) minVal = PIECE_VALUES.muhafiz;
        }
      }
      break; // Any piece blocks diagonal slide
    }
  }

  // 3. Frog 2-square diagonal leap (jumps over any piece in between)
  if (PIECE_VALUES.frog < minVal) {
    for (const [dr, dc] of diagDirs) {
      const nr = targetRow + dr * 2;
      const nc = targetCol + dc * 2;
      if (nr < 0 || nr >= BOARD_SIZE || nc < 0 || nc >= BOARD_SIZE) continue;
      const p = board[nr][nc];
      if (p && p.side === attackerSide && p.type === 'frog') {
        minVal = PIECE_VALUES.frog;
        break;
      }
    }
  }

  // 4. Hopper initial 2-square forward jump over friendly Scout from starting square
  const hopperStartRow = attackerSide === 'light' ? 6 : 0;
  const hopperLandRow = attackerSide === 'light' ? 4 : 2;
  if (targetRow === hopperLandRow && (targetCol === 2 || targetCol === 4)) {
    const midRow = attackerSide === 'light' ? 5 : 1;
    const frontPiece = board[midRow][targetCol];
    const startPiece = board[hopperStartRow][targetCol];
    if (
      frontPiece?.type === 'oncu' &&
      frontPiece.side === attackerSide &&
      startPiece?.type === 'cekirge' &&
      startPiece.side === attackerSide &&
      PIECE_VALUES.cekirge < minVal
    ) {
      minVal = PIECE_VALUES.cekirge;
    }
  }

  return minVal;
}

export function isSquareAttackedBy(
  board: (Piece | null)[][],
  targetRow: number,
  targetCol: number,
  attackerSide: Side
): boolean {
  return getMinAttackerValue(board, targetRow, targetCol, attackerSide) < Infinity;
}

function findCheapestAttackerCoord(
  board: (Piece | null)[][],
  targetRow: number,
  targetCol: number,
  attackerSide: Side
): { row: number; col: number; value: number } | null {
  const dirForward = attackerSide === 'light' ? -1 : 1;
  let best: { row: number; col: number; value: number } | null = null;

  const tryPick = (r: number, c: number, type: Piece['type']) => {
    const v = PIECE_VALUES[type];
    if (!best || v < best.value) {
      best = { row: r, col: c, value: v };
    }
  };

  const orthoDirs = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];
  for (const [dr, dc] of orthoDirs) {
    let blockedByEnemy = false;
    for (let step = 1; step < BOARD_SIZE; step++) {
      const nr = targetRow + dr * step;
      const nc = targetCol + dc * step;
      if (nr < 0 || nr >= BOARD_SIZE || nc < 0 || nc >= BOARD_SIZE) break;
      const p = board[nr][nc];
      if (!p) continue;
      if (p.side === attackerSide) {
        if (p.type === 'guardian') {
          tryPick(nr, nc, 'guardian');
        } else if (!blockedByEnemy) {
          if (step <= 3 && p.type === 'topcu') tryPick(nr, nc, 'topcu');
          else if (step <= 3 && p.type === 'sqoot') tryPick(nr, nc, 'sqoot');
          else if (step === 1 && p.type === 'kale') tryPick(nr, nc, 'kale');
          else if (step === 1 && p.type === 'muhafiz' && dr === -dirForward) tryPick(nr, nc, 'muhafiz');
          else if (step === 1 && p.type === 'cekirge' && (dr === -dirForward || dr === dirForward)) {
            tryPick(nr, nc, 'cekirge');
          } else if (step === 1 && p.type === 'frog') {
            tryPick(nr, nc, 'frog');
          }
        }
        break;
      }
      blockedByEnemy = true;
    }
  }

  const diagDirs = [
    [-1, -1],
    [-1, 1],
    [1, -1],
    [1, 1],
  ];
  for (const [dr, dc] of diagDirs) {
    for (let step = 1; step <= 3; step++) {
      const nr = targetRow + dr * step;
      const nc = targetCol + dc * step;
      if (nr < 0 || nr >= BOARD_SIZE || nc < 0 || nc >= BOARD_SIZE) break;
      const p = board[nr][nc];
      if (!p) continue;
      if (p.side === attackerSide) {
        if (p.type === 'sqoot') tryPick(nr, nc, 'sqoot');
        else if (step <= 2 && p.type === 'kama') tryPick(nr, nc, 'kama');
        else if (step === 1 && p.type === 'cekirge') tryPick(nr, nc, 'cekirge');
        else if (step === 1 && p.type === 'frog') tryPick(nr, nc, 'frog');
        else if (step === 1 && p.type === 'oncu' && dr === -dirForward) tryPick(nr, nc, 'oncu');
        else if (step === 1 && p.type === 'muhafiz' && dr === -dirForward) tryPick(nr, nc, 'muhafiz');
      }
      break;
    }
  }

  // 3. Frog 2-square diagonal leap (jumps over any piece in between)
  for (const [dr, dc] of diagDirs) {
    const nr = targetRow + dr * 2;
    const nc = targetCol + dc * 2;
    if (nr < 0 || nr >= BOARD_SIZE || nc < 0 || nc >= BOARD_SIZE) continue;
    const p = board[nr][nc];
    if (p && p.side === attackerSide && p.type === 'frog') {
      tryPick(nr, nc, 'frog');
    }
  }

  // 4. Hopper initial 2-square forward jump over friendly Scout from starting square
  const hopperStartRow = attackerSide === 'light' ? 6 : 0;
  const hopperLandRow = attackerSide === 'light' ? 4 : 2;
  if (targetRow === hopperLandRow && (targetCol === 2 || targetCol === 4)) {
    const midRow = attackerSide === 'light' ? 5 : 1;
    const frontPiece = board[midRow][targetCol];
    const startPiece = board[hopperStartRow][targetCol];
    if (
      frontPiece?.type === 'oncu' &&
      frontPiece.side === attackerSide &&
      startPiece?.type === 'cekirge' &&
      startPiece.side === attackerSide
    ) {
      tryPick(hopperStartRow, targetCol, 'cekirge');
    }
  }

  return best;
}

/**
 * Exact Static Exchange Evaluation (SEE) on the destination square of a capture/move.
 * Returns the net material gain/loss in centipawns (positive = good trade, 0 = equal trade, negative = losing trade).
 */
export function evaluateExchangeNet(
  boardBefore: (Piece | null)[][],
  move: Move
): {
  netCentipawns: number;
  opponentCanRecapture: boolean;
  capturedValue: number;
  movedValue: number;
} {
  const capturedPieces = getMoveCapturedPieces(move);
  const capturedValue = capturedPieces.reduce((sum, c) => sum + PIECE_VALUES[c.type], 0);
  const movedValue = move.promotion
    ? PIECE_VALUES[move.promotion]
    : PIECE_VALUES[move.piece.type];

  if (capturedPieces.some((c) => c.type === 'kale')) {
    return {
      netCentipawns: PIECE_VALUES.kale,
      opponentCanRecapture: false,
      capturedValue,
      movedValue,
    };
  }

  const simBoard = applyMove(boardBefore, move);
  const moverSide = move.piece.side;
  const oppSide: Side = moverSide === 'light' ? 'dark' : 'light';
  const targetRow = move.to.row;
  const targetCol = move.to.col;

  const firstReply = findCheapestAttackerCoord(simBoard, targetRow, targetCol, oppSide);
  if (!firstReply) {
    return {
      netCentipawns: capturedValue,
      opponentCanRecapture: false,
      capturedValue,
      movedValue,
    };
  }

  const gain: number[] = [capturedValue];
  let currentPieceValue = movedValue;
  let turnSide: Side = oppSide;
  let d = 1;

  while (d < 12) {
    const atk = findCheapestAttackerCoord(simBoard, targetRow, targetCol, turnSide);
    if (!atk) break;
    gain.push(currentPieceValue - gain[d - 1]);
    simBoard[atk.row][atk.col] = null;
    currentPieceValue = atk.value;
    if (currentPieceValue >= PIECE_VALUES.kale) {
      d++;
      break;
    }
    turnSide = turnSide === 'light' ? 'dark' : 'light';
    d++;
  }

  for (let i = gain.length - 1; i > 0; i--) {
    gain[i - 1] = -Math.max(-gain[i - 1], gain[i]);
  }

  return {
    netCentipawns: gain[0] === 0 ? 0 : gain[0],
    opponentCanRecapture: true,
    capturedValue,
    movedValue,
  };
}

function evaluateBoard(board: (Piece | null)[][], perspective: Side, turn?: Side): number {
  const myKale = findKale(board, perspective);
  const oppSide: Side = perspective === 'light' ? 'dark' : 'light';
  const oppKale = findKale(board, oppSide);

  if (!oppKale) return 900000;
  if (!myKale) return -900000;

  let score = 0;

  // Count non-Castle heavy pieces to scale Castle safety between middlegame and endgame
  let lightHeavy = 0;
  let darkHeavy = 0;
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const p = board[r][c];
      if (!p || p.type === 'kale') continue;
      if (
        p.type === 'topcu' ||
        p.type === 'kama' ||
        p.type === 'sqoot' ||
        p.type === 'guardian' ||
        p.type === 'frog'
      ) {
        if (p.side === 'light') lightHeavy += PIECE_VALUES[p.type];
        else darkHeavy += PIECE_VALUES[p.type];
      }
    }
  }

  // Realistic Castle threat awareness
  const myKaleAttacked = isSquareAttackedBy(board, myKale.row, myKale.col, oppSide);
  const oppKaleAttacked = isSquareAttackedBy(board, oppKale.row, oppKale.col, perspective);
  if (myKaleAttacked) {
    score -= turn === oppSide ? 700000 : 38;
  }
  if (oppKaleAttacked) {
    score += turn === perspective ? 700000 : 38;
  }

  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const p = board[r][c];
      if (!p) continue;

      let val = PIECE_VALUES[p.type];
      const enemySide: Side = p.side === 'light' ? 'dark' : 'light';
      const fwd = p.side === 'light' ? -1 : 1;

      if (p.type === 'oncu') {
        const advancement = p.side === 'light' ? 6 - r : r;
        const isCentral = c >= 2 && c <= 4;
        const isInnerFlank = c === 1 || c === 5;
        if (advancement === 1) {
          val += isCentral ? 4 : isInnerFlank ? 2 : 0;
        } else if (advancement === 2) {
          val += isCentral ? 10 : isInnerFlank ? 5 : 1;
        } else if (advancement === 3) {
          val += isCentral ? 18 : 10;
        } else if (advancement === 4) {
          val += 30;
        } else if (advancement >= 5) {
          val += 65;
          const promoRow = p.side === 'light' ? 0 : BOARD_SIZE - 1;
          if (!board[promoRow][c] && !isSquareAttackedBy(board, promoRow, c, enemySide)) {
            val += 35;
          }
        }
      } else if (p.type === 'muhafiz') {
        const advancement = p.side === 'light' ? 6 - r : r;
        if (advancement === 1) val += 3;
        else if (advancement === 2) val += 9;
        else if (advancement === 3) val += 18;
        else if (advancement === 4) val += 32;
        else if (advancement >= 5) {
          val += 70;
          const promoRow = p.side === 'light' ? 0 : BOARD_SIZE - 1;
          if (!isSquareAttackedBy(board, promoRow, c, enemySide)) {
            val += 35;
          }
        }
        if (c >= 2 && c <= 4 && advancement >= 2) val += 5;
      } else if (p.type === 'kale') {
        const homeRow = p.side === 'light' ? 6 : 0;
        const backDist = p.side === 'light' ? 6 - r : r;
        const enemyHeavy = p.side === 'light' ? darkHeavy : lightHeavy;
        const safetyScale = Math.min(1, enemyHeavy / 700);
        val -= Math.round(backDist * (6 + 16 * safetyScale));

        // Friendly shield adjacent to Castle
        let shield = 0;
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (dr === 0 && dc === 0) continue;
            const nr = r + dr;
            const nc = c + dc;
            if (nr >= 0 && nr < BOARD_SIZE && nc >= 0 && nc < BOARD_SIZE) {
              const adj = board[nr][nc];
              if (adj && adj.side === p.side) shield++;
            }
          }
        }
        val += Math.round(shield * (4 + 8 * safetyScale));

        if (r === homeRow && (c <= 2 || c >= 4) && shield >= 2) {
          val += Math.round(16 * safetyScale);
        } else if (r === homeRow && c === 3 && enemyHeavy >= 400) {
          const frontPiece = board[r + fwd]?.[c];
          if (!frontPiece || frontPiece.side !== p.side) {
            val -= 16;
          }
        }
      } else if (p.type === 'topcu') {
        val += Math.round(CENTER_BONUS[r][c] * 0.5);
        let openSquares = 0;
        const enemyKaleTarget = p.side === 'light' ? oppKale : myKale;
        const dirs = [
          [-1, 0],
          [1, 0],
          [0, -1],
          [0, 1],
        ];
        for (const [dr, dc] of dirs) {
          for (let s = 1; s <= 3; s++) {
            const nr = r + dr * s;
            const nc = c + dc * s;
            if (nr < 0 || nr >= BOARD_SIZE || nc < 0 || nc >= BOARD_SIZE) break;
            const occ = board[nr][nc];
            if (occ && occ.side === p.side) break;
            openSquares++;
            if (occ && occ.side === enemySide) break;
          }
        }
        val += openSquares * 3;
        if (
          Math.abs(r - enemyKaleTarget.row) <= 3 &&
          (c === enemyKaleTarget.col || Math.abs(c - enemyKaleTarget.col) <= 1)
        ) {
          val += 8;
        }
      } else if (p.type === 'kama') {
        val += Math.round(CENTER_BONUS[r][c] * 0.55);
        const homeRow = p.side === 'light' ? 6 : 0;
        if (r === homeRow && (c === 1 || c === 5)) {
          val -= 8;
        }
        let diagOpen = 0;
        const diags = [
          [-1, -1],
          [-1, 1],
          [1, -1],
          [1, 1],
        ];
        for (const [dr, dc] of diags) {
          for (let s = 1; s <= 2; s++) {
            const nr = r + dr * s;
            const nc = c + dc * s;
            if (nr < 0 || nr >= BOARD_SIZE || nc < 0 || nc >= BOARD_SIZE) break;
            const occ = board[nr][nc];
            if (occ && occ.side === p.side) break;
            diagOpen++;
            if (occ) break;
          }
        }
        val += diagOpen * 2;
      } else if (p.type === 'sqoot') {
        val += Math.round(CENTER_BONUS[r][c] * 0.7);
        let openSquares = 0;
        const enemyKaleTarget = p.side === 'light' ? oppKale : myKale;
        const allDirs = [
          [-1, 0],
          [1, 0],
          [0, -1],
          [0, 1],
          [-1, -1],
          [-1, 1],
          [1, -1],
          [1, 1],
        ];
        for (const [dr, dc] of allDirs) {
          for (let s = 1; s <= 3; s++) {
            const nr = r + dr * s;
            const nc = c + dc * s;
            if (nr < 0 || nr >= BOARD_SIZE || nc < 0 || nc >= BOARD_SIZE) break;
            const occ = board[nr][nc];
            if (occ && occ.side === p.side) break;
            openSquares++;
            if (occ) break;
          }
        }
        val += openSquares * 2;
        if (
          Math.abs(r - enemyKaleTarget.row) <= 3 &&
          Math.abs(c - enemyKaleTarget.col) <= 3
        ) {
          val += 12;
        }
      } else if (p.type === 'guardian') {
        val += Math.round(CENTER_BONUS[r][c] * 0.5);
        let openSquares = 0;
        const enemyKaleTarget = p.side === 'light' ? oppKale : myKale;
        const dirs = [
          [-1, 0],
          [1, 0],
          [0, -1],
          [0, 1],
        ];
        for (const [dr, dc] of dirs) {
          for (let s = 1; s < BOARD_SIZE; s++) {
            const nr = r + dr * s;
            const nc = c + dc * s;
            if (nr < 0 || nr >= BOARD_SIZE || nc < 0 || nc >= BOARD_SIZE) break;
            const occ = board[nr][nc];
            if (occ && occ.side === p.side) break;
            openSquares++;
          }
        }
        val += openSquares * 2;
        if (r === enemyKaleTarget.row || c === enemyKaleTarget.col) {
          val += 24;
        }
      } else if (p.type === 'frog') {
        val += Math.round(CENTER_BONUS[r][c] * 0.65);
        const enemyKaleTarget = p.side === 'light' ? oppKale : myKale;
        let mobility = 0;
        const frogOffsets = [
          [-1, 0],
          [1, 0],
          [0, -1],
          [0, 1],
          [-1, -1],
          [-1, 1],
          [1, -1],
          [1, 1],
          [-2, -2],
          [-2, 2],
          [2, -2],
          [2, 2],
        ];
        for (const [dr, dc] of frogOffsets) {
          const nr = r + dr;
          const nc = c + dc;
          if (nr < 0 || nr >= BOARD_SIZE || nc < 0 || nc >= BOARD_SIZE) continue;
          const occ = board[nr][nc];
          if (!occ || occ.side !== p.side) mobility++;
        }
        val += mobility * 2;
        if (Math.abs(r - enemyKaleTarget.row) <= 2 && Math.abs(c - enemyKaleTarget.col) <= 2) {
          val += 14;
        }
      } else {
        // cekirge (Hopper)
        val += Math.round(CENTER_BONUS[r][c] * 0.45);
        const homeRow = p.side === 'light' ? 6 : 0;
        if (r === homeRow && (c === 2 || c === 4)) {
          val -= 6;
        }
        const advancement = p.side === 'light' ? 6 - r : r;
        if (advancement === 4) val += 14;
        else if (advancement >= 5) val += 42;
      }

      // Accurate threat / hanging piece evaluation using cheapest attacker
      if (p.type !== 'kale') {
        const minAtk = getMinAttackerValue(board, r, c, enemySide);
        if (minAtk < Infinity) {
          const defended = isSquareAttackedBy(board, r, c, p.side);
          if (!defended) {
            if (turn === enemySide) {
              val -= Math.round(PIECE_VALUES[p.type] * 0.55);
            } else {
              val -= Math.round(PIECE_VALUES[p.type] * 0.20);
            }
          } else if (minAtk < PIECE_VALUES[p.type]) {
            const loss = PIECE_VALUES[p.type] - minAtk;
            val -= turn === enemySide ? Math.round(loss * 0.65) : Math.round(loss * 0.25);
          }
        }
      }

      if (p.side === perspective) {
        score += val;
      } else {
        score -= val;
      }
    }
  }

  // Small tempo bonus for the side to move
  if (turn) {
    score += turn === perspective ? 8 : -8;
  }

  return score;
}

function hashBoard(board: (Piece | null)[][], turn: Side): string {
  let key = turn === 'light' ? 'L:' : 'D:';
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const p = board[r][c];
      if (!p) {
        key += '.';
      } else {
        const code =
          p.type === 'kale'
            ? 'k'
            : p.type === 'guardian'
            ? 'u'
            : p.type === 'sqoot'
            ? 'q'
            : p.type === 'frog'
            ? 'f'
            : p.type === 'topcu'
            ? 't'
            : p.type === 'kama'
            ? 'd'
            : p.type === 'cekirge'
            ? 'h'
            : p.type === 'muhafiz'
            ? 'g'
            : 's';
        key += p.side === 'light' ? code.toUpperCase() : code;
      }
    }
  }
  return key;
}

interface TTEntry {
  depth: number;
  score: number;
  flag: 'exact' | 'lower' | 'upper';
  bestMoveSig?: string;
}

interface SearchContext {
  tt: Map<string, TTEntry>;
  killers: Map<number, [string | null, string | null]>;
  nodes: number;
  maxNodes: number;
}

function getTacticalMoves(board: (Piece | null)[][], turn: Side): Move[] {
  const all = getAllLegalMoves(board, turn, false);
  const tactical: Move[] = [];

  for (const m of all) {
    if (m.captured || (m.capturedList && m.capturedList.length > 0) || m.promotion) {
      tactical.push(m);
    }
  }

  return orderMoves(tactical);
}

function quiescence(
  board: (Piece | null)[][],
  alpha: number,
  beta: number,
  maximizing: boolean,
  turn: Side,
  rootSide: Side,
  qDepth: number,
  evasionsLeft: number,
  ctx?: SearchContext
): number {
  if (ctx) ctx.nodes++;
  const lightKale = findKale(board, 'light');
  const darkKale = findKale(board, 'dark');
  if (!lightKale || !darkKale) {
    const evalScore = evaluateBoard(board, rootSide, turn);
    return evalScore > 0 ? evalScore + 1000 : evalScore - 1000;
  }

  const standPat = evaluateBoard(board, rootSide, turn);
  if (qDepth <= 0 || (ctx && ctx.nodes >= ctx.maxNodes)) {
    return standPat;
  }

  const oppSide: Side = turn === 'light' ? 'dark' : 'light';
  const turnKale = turn === 'light' ? lightKale : darkKale;
  const inDanger = isSquareAttackedBy(board, turnKale.row, turnKale.col, oppSide);
  const nextTurn: Side = oppSide;

  if (inDanger && evasionsLeft > 0) {
    const allResponses = orderMoves(getAllLegalMoves(board, turn, false));
    if (maximizing) {
      let best = -Infinity;
      for (const move of allResponses) {
        const nextBoard = applyMove(board, move);
        const score = quiescence(
          nextBoard,
          alpha,
          beta,
          false,
          nextTurn,
          rootSide,
          qDepth - 1,
          evasionsLeft - 1,
          ctx
        );
        if (score > best) best = score;
        if (score > alpha) alpha = score;
        if (alpha >= beta) break;
      }
      return best === -Infinity ? standPat : best;
    } else {
      let best = Infinity;
      for (const move of allResponses) {
        const nextBoard = applyMove(board, move);
        const score = quiescence(
          nextBoard,
          alpha,
          beta,
          true,
          nextTurn,
          rootSide,
          qDepth - 1,
          evasionsLeft - 1,
          ctx
        );
        if (score < best) best = score;
        if (score < beta) beta = score;
        if (alpha >= beta) break;
      }
      return best === Infinity ? standPat : best;
    }
  }

  if (maximizing) {
    if (standPat >= beta) return beta;
    if (standPat > alpha) alpha = standPat;

    const tacticalMoves = getTacticalMoves(board, turn);
    for (const move of tacticalMoves) {
      const caps = getMoveCapturedPieces(move);
      const capGain = caps.reduce((sum, c) => sum + PIECE_VALUES[c.type], 0);
      const promoGain = move.promotion ? PIECE_VALUES[move.promotion] : 0;
      if (standPat + capGain + promoGain + 140 < alpha && !caps.some((c) => c.type === 'kale')) {
        continue;
      }
      const nextBoard = applyMove(board, move);
      const score = quiescence(
        nextBoard,
        alpha,
        beta,
        false,
        nextTurn,
        rootSide,
        qDepth - 1,
        evasionsLeft,
        ctx
      );
      if (score > alpha) alpha = score;
      if (alpha >= beta) break;
    }
    return alpha;
  } else {
    if (standPat <= alpha) return alpha;
    if (standPat < beta) beta = standPat;

    const tacticalMoves = getTacticalMoves(board, turn);
    for (const move of tacticalMoves) {
      const caps = getMoveCapturedPieces(move);
      const capGain = caps.reduce((sum, c) => sum + PIECE_VALUES[c.type], 0);
      const promoGain = move.promotion ? PIECE_VALUES[move.promotion] : 0;
      if (standPat - capGain - promoGain - 140 > beta && !caps.some((c) => c.type === 'kale')) {
        continue;
      }
      const nextBoard = applyMove(board, move);
      const score = quiescence(
        nextBoard,
        alpha,
        beta,
        true,
        nextTurn,
        rootSide,
        qDepth - 1,
        evasionsLeft,
        ctx
      );
      if (score < beta) beta = score;
      if (alpha >= beta) break;
    }
    return beta;
  }
}

function scoreMoveOrder(move: Move): number {
  let s = 0;
  const caps = getMoveCapturedPieces(move);
  if (caps.length > 0) {
    if (caps.some((c) => c.type === 'kale')) return 1000000;
    const capSum = caps.reduce((acc, c) => acc + PIECE_VALUES[c.type], 0);
    s += 10000 + capSum * 10 - PIECE_VALUES[move.piece.type];
  }
  if (move.promotion) {
    s += 8000 + PIECE_VALUES[move.promotion] * 5;
  }
  if (move.isCastling) s += 45;
  s += CENTER_BONUS[move.to.row][move.to.col];
  return s;
}

function orderMoves(
  moves: Move[],
  ttBestSig?: string,
  killerPair?: [string | null, string | null]
): Move[] {
  return [...moves].sort((a, b) => {
    const aSig = moveSignature(a);
    const bSig = moveSignature(b);
    if (ttBestSig) {
      if (aSig === ttBestSig) return -1;
      if (bSig === ttBestSig) return 1;
    }
    const aKiller = killerPair ? (aSig === killerPair[0] ? 2 : aSig === killerPair[1] ? 1 : 0) : 0;
    const bKiller = killerPair ? (bSig === killerPair[0] ? 2 : bSig === killerPair[1] ? 1 : 0) : 0;
    if (aKiller !== bKiller) return bKiller - aKiller;
    return scoreMoveOrder(b) - scoreMoveOrder(a);
  });
}

function recordKiller(ctx: SearchContext, ply: number, sig: string) {
  const pair = ctx.killers.get(ply) ?? [null, null];
  if (pair[0] !== sig) {
    ctx.killers.set(ply, [sig, pair[0]]);
  }
}

function alphabeta(
  board: (Piece | null)[][],
  depth: number,
  ply: number,
  alpha: number,
  beta: number,
  maximizing: boolean,
  turn: Side,
  rootSide: Side,
  ctx?: SearchContext,
  qDepthLimit = 3
): number {
  if (ctx) ctx.nodes++;
  const lightKale = findKale(board, 'light');
  const darkKale = findKale(board, 'dark');

  if (!lightKale || !darkKale) {
    const evalScore = evaluateBoard(board, rootSide, turn);
    return evalScore > 0 ? evalScore + depth * 1000 : evalScore - depth * 1000;
  }

  if (depth <= 0 || (ctx && ctx.nodes >= ctx.maxNodes && ply >= 2)) {
    return quiescence(board, alpha, beta, maximizing, turn, rootSide, qDepthLimit, 1, ctx);
  }

  const tt = ctx?.tt;
  const ttKey = tt ? hashBoard(board, turn) : '';
  const origAlpha = alpha;
  const origBeta = beta;
  let ttBestSig: string | undefined;

  if (tt) {
    const cached = tt.get(ttKey);
    if (cached) {
      ttBestSig = cached.bestMoveSig;
      if (cached.depth >= depth) {
        if (cached.flag === 'exact') return cached.score;
        if (cached.flag === 'lower' && cached.score > alpha) alpha = cached.score;
        else if (cached.flag === 'upper' && cached.score < beta) beta = cached.score;
        if (alpha >= beta) return cached.score;
      }
    }
  }

  const killerPair = ctx?.killers.get(ply);
  const moves = orderMoves(getAllLegalMoves(board, turn, false), ttBestSig, killerPair);
  if (moves.length === 0) {
    return 0;
  }

  const nextTurn: Side = turn === 'light' ? 'dark' : 'light';
  let bestLocalSig: string | undefined;
  let value: number;

  if (maximizing) {
    value = -Infinity;
    for (const move of moves) {
      const nextBoard = applyMove(board, move);
      const childVal = alphabeta(
        nextBoard,
        depth - 1,
        ply + 1,
        alpha,
        beta,
        false,
        nextTurn,
        rootSide,
        ctx,
        qDepthLimit
      );
      if (childVal > value) {
        value = childVal;
        bestLocalSig = moveSignature(move);
      }
      if (value > alpha) alpha = value;
      if (alpha >= beta) {
        if (ctx && !move.captured && !move.promotion) {
          recordKiller(ctx, ply, moveSignature(move));
        }
        break;
      }
    }
  } else {
    value = Infinity;
    for (const move of moves) {
      const nextBoard = applyMove(board, move);
      const childVal = alphabeta(
        nextBoard,
        depth - 1,
        ply + 1,
        alpha,
        beta,
        true,
        nextTurn,
        rootSide,
        ctx,
        qDepthLimit
      );
      if (childVal < value) {
        value = childVal;
        bestLocalSig = moveSignature(move);
      }
      if (value < beta) beta = value;
      if (alpha >= beta) {
        if (ctx && !move.captured && !move.promotion) {
          recordKiller(ctx, ply, moveSignature(move));
        }
        break;
      }
    }
  }

  if (tt && tt.size < 60000) {
    let flag: TTEntry['flag'] = 'exact';
    if (value <= origAlpha) flag = 'upper';
    else if (value >= origBeta) flag = 'lower';
    tt.set(ttKey, { depth, score: value, flag, bestMoveSig: bestLocalSig });
  }

  return value;
}

function runBotSearch(
  board: (Piece | null)[][],
  botSide: Side,
  depth: number,
  blunderRate: number,
  missImmediateKaleChance: number,
  jitterScale: number,
  history: import('../types/game').MoveRecord[] = []
): Move | null {
  const allMoves = orderMoves(getAllLegalMoves(board, botSide, true, history));
  if (allMoves.length === 0) return null;

  const kaleCaptures = allMoves.filter((m) =>
    getMoveCapturedPieces(m).some((c) => c.type === 'kale')
  );
  if (kaleCaptures.length > 0 && Math.random() >= missImmediateKaleChance) {
    return kaleCaptures[0];
  }

  if (blunderRate > 0 && Math.random() < blunderRate) {
    const poolSize = Math.min(allMoves.length, depth <= 1 ? allMoves.length : 5);
    const randomIdx = Math.floor(Math.random() * poolSize);
    return allMoves[randomIdx];
  }

  const ctx: SearchContext = {
    tt: new Map<string, TTEntry>(),
    killers: new Map<number, [string | null, string | null]>(),
    nodes: 0,
    maxNodes: 35000,
  };
  const oppSide: Side = botSide === 'light' ? 'dark' : 'light';
  const scored: { move: Move; score: number }[] = [];

  for (const move of allMoves) {
    const nextBoard = applyMove(board, move);
    const score = alphabeta(
      nextBoard,
      depth - 1,
      1,
      -Infinity,
      Infinity,
      false,
      oppSide,
      botSide,
      ctx,
      3
    );
    const jitter = (Math.random() - 0.5) * jitterScale;
    scored.push({ move, score: score + jitter });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.move ?? allMoves[0];
}

export function chooseBotMove(
  board: (Piece | null)[][],
  botSide: Side,
  botId: BotId,
  history: import('../types/game').MoveRecord[] = []
): Move | null {
  const profile = BOT_PROFILES[botId];
  return runBotSearch(
    board,
    botSide,
    profile.depth,
    profile.blunderRate,
    botId === 'cirak' ? 0.35 : 0,
    botId === 'buyukusta' ? 4 : 16,
    history
  );
}

export function chooseBotMoveForElo(
  board: (Piece | null)[][],
  botSide: Side,
  targetElo: number
): Move | null {
  let depth = 2;
  let blunderRate = 0.16;
  let missKale = 0;
  let jitter = 14;

  if (targetElo < 650) {
    depth = 1;
    blunderRate = 0.4;
    missKale = 0.3;
    jitter = 20;
  } else if (targetElo < 1150) {
    depth = 2;
    blunderRate = Math.max(0.08, 0.24 - ((targetElo - 650) / 500) * 0.16);
    jitter = 14;
  } else if (targetElo < 1600) {
    depth = 3;
    blunderRate = Math.max(0.01, 0.06 - ((targetElo - 1150) / 450) * 0.05);
    jitter = 8;
  } else {
    depth = 4;
    blunderRate = 0;
    jitter = 4;
  }

  return runBotSearch(board, botSide, depth, blunderRate, missKale, jitter);
}

export function evaluateBoardForLight(board: (Piece | null)[][]): number {
  return evaluateBoard(board, 'light');
}

export function moveSignature(move: {
  from: { row: number; col: number };
  to: { row: number; col: number };
  promotion?: string;
}): string {
  return `${move.from.row},${move.from.col}->${move.to.row},${move.to.col}${
    move.promotion ? `=${move.promotion}` : ''
  }`;
}

export interface PositionAnalysisResult {
  bestMove: Move | null;
  bestScoreForMover: number;
  secondBestScoreForMover: number;
  scoresByMoveKey: Map<string, number>;
  topCandidates: ScoredCandidateMove[];
}

/**
 * Multi-stage iterative-deepening candidate move scanner for Match Review:
 * - Stage 1 scans EVERY legal move at depth 2 (+ quiescence) quickly so all quiet, defensive, and tactical moves get an initial score.
 * - Stage 2 progressively deepens (depth 3 -> depth 4) across the top logical candidates, all captures/promotions/castles,
 *   all Castle-saving defenses when threatened, and `playedMove`, guaranteeing fair comparison without premature node starvation.
 */
export function analyzePositionForSide(
  board: (Piece | null)[][],
  sideToMove: Side,
  requestedDepth = 4,
  playedMove?: Move | null,
  history: import('../types/game').MoveRecord[] = []
): PositionAnalysisResult {
  const allMoves = orderMoves(getAllLegalMoves(board, sideToMove, true, history));
  const scoresByMoveKey = new Map<string, number>();

  if (allMoves.length === 0) {
    return {
      bestMove: null,
      bestScoreForMover: 0,
      secondBestScoreForMover: 0,
      scoresByMoveKey,
      topCandidates: [],
    };
  }

  const oppSide: Side = sideToMove === 'light' ? 'dark' : 'light';
  const myKaleBefore = findKale(board, sideToMove);
  const oppKale = findKale(board, oppSide);
  const ownCastleThreatened = myKaleBefore
    ? isSquareAttackedBy(board, myKaleBefore.row, myKaleBefore.col, oppSide)
    : false;
  const playedKey = playedMove ? moveSignature(playedMove) : null;

  const sharedTT = new Map<string, TTEntry>();
  const sharedKillers = new Map<number, [string | null, string | null]>();

  // Stage 1: Fast depth-2 scan over ALL legal moves (tight qDepth=2 so all moves finish cleanly)
  const stage1Ctx: SearchContext = {
    tt: sharedTT,
    killers: sharedKillers,
    nodes: 0,
    maxNodes: 25000,
  };
  const stage1Scored: { move: Move; score: number; givesThreat: boolean; savesCastle: boolean }[] = [];

  for (const move of allMoves) {
    let score: number;
    let givesThreat = false;
    let savesCastle = false;

    if (move.captured?.type === 'kale') {
      score = 900000 + requestedDepth * 1000;
      givesThreat = true;
      savesCastle = true;
    } else {
      const nextBoard = applyMove(board, move);
      if (oppKale && isSquareAttackedBy(nextBoard, oppKale.row, oppKale.col, sideToMove)) {
        givesThreat = true;
      }
      if (ownCastleThreatened) {
        const myKaleAfter = findKale(nextBoard, sideToMove);
        if (myKaleAfter && !isSquareAttackedBy(nextBoard, myKaleAfter.row, myKaleAfter.col, oppSide)) {
          savesCastle = true;
        }
      }
      score = alphabeta(nextBoard, 1, 1, -Infinity, Infinity, false, oppSide, sideToMove, stage1Ctx, 2);
    }
    scoresByMoveKey.set(moveSignature(move), score);
    stage1Scored.push({ move, score, givesThreat, savesCastle });
  }

  stage1Scored.sort((a, b) => b.score - a.score);

  // Build wide logical candidate pool: top 16 + all Castle-defending moves + captures, promotions, castling, & playedMove
  const candidatePool: Move[] = [];
  const addedKeys = new Set<string>();
  const addCandidate = (m: Move) => {
    const key = moveSignature(m);
    if (!addedKeys.has(key)) {
      addedKeys.add(key);
      candidatePool.push(m);
    }
  };

  for (const sm of stage1Scored.slice(0, 16)) {
    addCandidate(sm.move);
  }
  for (const sm of stage1Scored) {
    const key = moveSignature(sm.move);
    if (
      key === playedKey ||
      sm.savesCastle ||
      sm.move.captured ||
      (sm.move.capturedList && sm.move.capturedList.length > 0) ||
      sm.move.promotion ||
      sm.move.isCastling ||
      sm.givesThreat
    ) {
      addCandidate(sm.move);
    }
    if (candidatePool.length >= 26 && (!playedKey || addedKeys.has(playedKey))) break;
  }

  const targetDepth = Math.max(2, requestedDepth);
  const deepScoredMap = new Map<string, { move: Move; score: number }>();

  // Stage 2: Depth 3 refinement with fresh per-stage node budget
  if (targetDepth >= 3) {
    const d3Ctx: SearchContext = {
      tt: sharedTT,
      killers: sharedKillers,
      nodes: 0,
      maxNodes: 26000,
    };
    const d3Candidates: { move: Move; score: number }[] = [];
    for (const move of candidatePool) {
      const key = moveSignature(move);
      if (d3Ctx.nodes >= d3Ctx.maxNodes && key !== playedKey) continue;
      let score: number;
      if (move.captured?.type === 'kale') {
        score = 900000 + targetDepth * 1000;
      } else {
        const nextBoard = applyMove(board, move);
        score = alphabeta(nextBoard, 2, 1, -Infinity, Infinity, false, oppSide, sideToMove, d3Ctx, 3);
      }
      scoresByMoveKey.set(key, score);
      deepScoredMap.set(key, { move, score });
      d3Candidates.push({ move, score });
    }
    d3Candidates.sort((a, b) => b.score - a.score);

    // Stage 3: Even-depth (Depth 4) search over top 12 candidates + playedMove with dedicated budget
    if (targetDepth >= 4) {
      const d4Ctx: SearchContext = {
        tt: sharedTT,
        killers: sharedKillers,
        nodes: 0,
        maxNodes: 30000,
      };
      const d4Pool: Move[] = [];
      const d4Keys = new Set<string>();
      for (const item of d3Candidates.slice(0, 12)) {
        const k = moveSignature(item.move);
        if (!d4Keys.has(k)) {
          d4Keys.add(k);
          d4Pool.push(item.move);
        }
      }
      if (playedMove && playedKey && !d4Keys.has(playedKey)) {
        d4Keys.add(playedKey);
        d4Pool.push(playedMove);
      }

      for (let idx = 0; idx < d4Pool.length; idx++) {
        const move = d4Pool[idx];
        const key = moveSignature(move);
        if (d4Ctx.nodes >= d4Ctx.maxNodes && key !== playedKey && idx >= 4) break;
        let score: number;
        if (move.captured?.type === 'kale') {
          score = 900000 + targetDepth * 1000;
        } else {
          const nextBoard = applyMove(board, move);
          score = alphabeta(nextBoard, 3, 1, -Infinity, Infinity, false, oppSide, sideToMove, d4Ctx, 3);
        }
        scoresByMoveKey.set(key, score);
        deepScoredMap.set(key, { move, score });
      }
    }
  }

  // Combine deep-evaluated candidates with remaining Stage 1 moves
  const finalScored: { move: Move; score: number }[] = allMoves.map((m) => {
    const key = moveSignature(m);
    return deepScoredMap.get(key) ?? { move: m, score: scoresByMoveKey.get(key) ?? 0 };
  });

  finalScored.sort((a, b) => b.score - a.score);
  const bestMove = finalScored[0]?.move ?? allMoves[0];
  const bestScoreForMover = finalScored[0]?.score ?? 0;
  const secondBestScoreForMover = finalScored[1]?.score ?? bestScoreForMover;

  // Build top 5 logical candidate moves for Match Review display
  const topCandidates: ScoredCandidateMove[] = finalScored.slice(0, 5).map((sm, idx) => {
    const diff = Math.max(0, bestScoreForMover - sm.score);
    let cls: MoveClassification = 'best';
    if (idx === 0 || diff <= 15) cls = 'best';
    else if (diff <= 55) cls = 'good';
    else if (diff <= 130) cls = 'inaccuracy';
    else if (diff <= 240) cls = 'mistake';
    else cls = 'blunder';

    return {
      move: sm.move,
      notation: formatMoveNotation(sm.move),
      scoreForMover: sm.score,
      evalCentipawns: sm.score,
      rank: idx + 1,
      classification: cls,
    };
  });

  return {
    bestMove,
    bestScoreForMover,
    secondBestScoreForMover,
    scoresByMoveKey,
    topCandidates,
  };
}
