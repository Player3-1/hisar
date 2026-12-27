import {
  BoardTheme,
  BoardThemeId,
  Coord,
  Move,
  MoveRecord,
  OpeningDefinition,
  Piece,
  PieceType,
  PromotionType,
  Side,
} from '../types/game';

export const BOARD_SIZE = 7;
export const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g'] as const;
export const RANKS = ['7', '6', '5', '4', '3', '2', '1'] as const;

export const PIECE_VALUES: Record<PieceType, number> = {
  kale: 100000,
  guardian: 700,
  sqoot: 700,
  frog: 600,
  topcu: 400,
  kama: 300,
  cekirge: 200,
  muhafiz: 200,
  oncu: 100,
};

export const PIECE_INFO: Record<
  PieceType,
  {
    name: string;
    shortCode: string;
    points: number | null;
    summary: string;
    moveRule: string;
    captureRule: string;
  }
> = {
  kale: {
    name: 'Castle',
    shortCode: 'C',
    points: null,
    summary: 'Core target piece. No check or checkmate — capturing it wins immediately.',
    moveRule: 'Moves exactly 1 square orthogonally (up, down, left, or right).',
    captureRule: 'Captures any enemy piece 1 square orthogonally.',
  },
  topcu: {
    name: 'Gunner',
    shortCode: 'Gn',
    points: 4,
    summary: 'Heavy straight-line attacker that sweeps through enemy pieces along open files.',
    moveRule: 'Slides 1 to 3 squares horizontally or vertically (blocked only by friendly pieces).',
    captureRule: 'Captures any enemy pieces it passes over or lands on during its 1–3 square advance.',
  },
  kama: {
    name: 'Kama',
    shortCode: 'K',
    points: 3,
    summary: 'Agile diagonal striker controlling sharp close-range lanes.',
    moveRule: 'Slides 1 or 2 squares diagonally without jumping over pieces.',
    captureRule: 'Captures the first enemy piece 1 or 2 squares diagonally.',
  },
  cekirge: {
    name: 'Hopper',
    shortCode: 'H',
    points: 2,
    summary: 'Compact support piece with flexible vertical and diagonal steps.',
    moveRule:
      'Moves 1 square straight forward, 1 square straight backward, or 1 square diagonally (no sideways step). On its first move from its starting square, it may jump 2 squares straight forward over the Scout directly in front of it.',
    captureRule:
      'Captures any enemy piece on its 1-square forward, backward, or diagonal targets, or on its initial 2-square jump square. Promotes into a Frog (6 pts) on the back rank.',
  },
  muhafiz: {
    name: 'Guard',
    shortCode: 'G',
    points: 2,
    summary: 'Dedicated bodyguard standing in front of the Castle.',
    moveRule: 'Moves strictly 1 square straight forward onto an empty square (no sideways or backward moves).',
    captureRule: 'Captures 1 square straight forward or 1 square forward-diagonally. Promotes into a Guardian (7 pts) on the back rank.',
  },
  oncu: {
    name: 'Scout',
    shortCode: 'S',
    points: 1,
    summary: 'Frontline vanguard that advances diagonally when capturing.',
    moveRule: 'Moves strictly 1 square straight forward onto an empty square (no sideways or backward moves).',
    captureRule: 'Captures 1 square forward-diagonally and advances onto the captured square. Promotes into a Sqoot (7 pts) on the back rank.',
  },
  sqoot: {
    name: 'Sqoot',
    shortCode: 'Sq',
    points: 7,
    summary: 'Promoted Scout commanding 3-square range in all 8 directions.',
    moveRule: 'Slides 1 to 3 squares horizontally, vertically, or diagonally without jumping over pieces.',
    captureRule: 'Captures the first enemy piece up to 3 squares away in any vertical, horizontal, or diagonal line.',
  },
  guardian: {
    name: 'Guardian',
    shortCode: 'Gu',
    points: 7,
    summary: 'Promoted Guard sweeping the full length of ranks and files, capturing every enemy it passes over.',
    moveRule: 'Slides 1 to 6 squares horizontally or vertically (blocked only by friendly pieces).',
    captureRule: 'Passes over and captures all enemy pieces along its horizontal or vertical path, including on its landing square.',
  },
  frog: {
    name: 'Frog',
    shortCode: 'Fr',
    points: 6,
    summary: 'Promoted Hopper leaping diagonally over pieces and stepping in every direction.',
    moveRule: 'Moves 1 square in any of the 8 directions, or leaps 2 squares diagonally jumping over any piece in between.',
    captureRule: 'Captures any enemy piece on its 1-square adjacent or 2-square diagonal leap target squares.',
  },
};

export const BOARD_THEMES: Record<BoardThemeId, BoardTheme> = {
  classic: {
    id: 'classic',
    name: 'Classic Green',
    lightSquare: '#EEEED2',
    darkSquare: '#769656',
    lightCoord: '#769656',
    darkCoord: '#EEEED2',
    lastMove: 'rgba(246, 246, 105, 0.48)',
    selected: 'rgba(246, 246, 105, 0.72)',
  },
  walnut: {
    id: 'walnut',
    name: 'Walnut Wood',
    lightSquare: '#F0D9B5',
    darkSquare: '#B58863',
    lightCoord: '#B58863',
    darkCoord: '#F0D9B5',
    lastMove: 'rgba(205, 210, 106, 0.54)',
    selected: 'rgba(235, 212, 95, 0.72)',
  },
  slate: {
    id: 'slate',
    name: 'Slate Blue',
    lightSquare: '#EAE9D2',
    darkSquare: '#4B7399',
    lightCoord: '#4B7399',
    darkCoord: '#EAE9D2',
    lastMove: 'rgba(250, 232, 110, 0.48)',
    selected: 'rgba(250, 232, 110, 0.7)',
  },
};

export function createInitialBoard(): (Piece | null)[][] {
  const board: (Piece | null)[][] = Array.from({ length: BOARD_SIZE }, () =>
    Array<Piece | null>(BOARD_SIZE).fill(null)
  );

  const backRank: PieceType[] = ['topcu', 'kama', 'cekirge', 'kale', 'cekirge', 'kama', 'topcu'];

  // Dark side (Top: row 0 = rank 7, row 1 = rank 6)
  backRank.forEach((type, col) => {
    board[0][col] = {
      id: `d-${type}-${col}`,
      type,
      side: 'dark',
    };
  });
  for (let col = 0; col < BOARD_SIZE; col++) {
    const frontType: PieceType = col === 3 ? 'muhafiz' : 'oncu';
    board[1][col] = {
      id: `d-${frontType}-${col}`,
      type: frontType,
      side: 'dark',
    };
  }

  // Light side (Bottom: row 6 = rank 1, row 5 = rank 2)
  backRank.forEach((type, col) => {
    board[6][col] = {
      id: `l-${type}-${col}`,
      type,
      side: 'light',
    };
  });
  for (let col = 0; col < BOARD_SIZE; col++) {
    const frontType: PieceType = col === 3 ? 'muhafiz' : 'oncu';
    board[5][col] = {
      id: `l-${frontType}-${col}`,
      type: frontType,
      side: 'light',
    };
  }

  return board;
}

export function cloneBoard(board: (Piece | null)[][]): (Piece | null)[][] {
  return board.map((row) => row.map((cell) => (cell ? { ...cell } : null)));
}

export function inBounds(row: number, col: number): boolean {
  return row >= 0 && row < BOARD_SIZE && col >= 0 && col < BOARD_SIZE;
}

export function isPromotionSquare(piece: Piece, row: number): boolean {
  if (piece.type !== 'oncu' && piece.type !== 'muhafiz' && piece.type !== 'cekirge') return false;
  return piece.side === 'light' ? row === 0 : row === BOARD_SIZE - 1;
}

export function getMovesForPiece(
  board: (Piece | null)[][],
  from: Coord,
  includeAllPromotions = true,
  history: MoveRecord[] = []
): Move[] {
  const piece = board[from.row][from.col];
  if (!piece) return [];

  const moves: Move[] = [];
  const { row, col } = from;

  if (piece.type === 'kale') {
    const dirs = [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ];
    for (const [dr, dc] of dirs) {
      const nr = row + dr;
      const nc = col + dc;
      if (!inBounds(nr, nc)) continue;
      const target = board[nr][nc];
      if (!target || target.side !== piece.side) {
        moves.push({
          from,
          to: { row: nr, col: nc },
          piece,
          captured: target ?? undefined,
        });
      }
    }

    // Castling (Rock) between Castle and Gunner
    const startRow = piece.side === 'light' ? 6 : 0;
    if (row === startRow && col === 3) {
      const hasMoved = history.some(
        (m) =>
          m.move.from.row === startRow &&
          (m.move.from.col === 3 || m.move.from.col === 0 || m.move.from.col === 6)
      );
      if (!hasMoved) {
        // Queenside (Gunner at col 0)
        const leftGunner = board[startRow][0];
        if (
          leftGunner &&
          leftGunner.type === 'topcu' &&
          leftGunner.side === piece.side &&
          board[startRow][1] === null &&
          board[startRow][2] === null
        ) {
          moves.push({
            from,
            to: { row: startRow, col: 1 },
            piece,
            isCastling: true,
            castlingSide: 'queen',
          });
          moves.push({
            from,
            to: { row: startRow, col: 0 },
            piece,
            isCastling: true,
            castlingSide: 'queen',
          });
        }

        // Kingside (Gunner at col 6)
        const rightGunner = board[startRow][6];
        if (
          rightGunner &&
          rightGunner.type === 'topcu' &&
          rightGunner.side === piece.side &&
          board[startRow][4] === null &&
          board[startRow][5] === null
        ) {
          moves.push({
            from,
            to: { row: startRow, col: 5 },
            piece,
            isCastling: true,
            castlingSide: 'king',
          });
          moves.push({
            from,
            to: { row: startRow, col: 6 },
            piece,
            isCastling: true,
            castlingSide: 'king',
          });
        }
      }
    }
  } else if (piece.type === 'topcu') {
    const dirs = [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ];
    for (const [dr, dc] of dirs) {
      for (let step = 1; step <= 3; step++) {
        const nr = row + dr * step;
        const nc = col + dc * step;
        if (!inBounds(nr, nc)) break;
        const target = board[nr][nc];
        if (target) {
          if (target.side !== piece.side) {
            moves.push({
              from,
              to: { row: nr, col: nc },
              piece,
              captured: target,
            });
          }
          break; // blocked by any piece (friendly or enemy)
        } else {
          moves.push({
            from,
            to: { row: nr, col: nc },
            piece,
          });
        }
      }
    }
  } else if (piece.type === 'cekirge') {
    const promoRow = piece.side === 'light' ? 0 : BOARD_SIZE - 1;
    const dirs = [
      [-1, 0],
      [1, 0],
      [-1, -1],
      [-1, 1],
      [1, -1],
      [1, 1],
    ];
    for (const [dr, dc] of dirs) {
      const nr = row + dr;
      const nc = col + dc;
      if (!inBounds(nr, nc)) continue;
      const target = board[nr][nc];
      if (!target || target.side !== piece.side) {
        moves.push({
          from,
          to: { row: nr, col: nc },
          piece,
          captured: target ?? undefined,
          promotion: nr === promoRow ? 'frog' : undefined,
        });
      }
    }

    // First-move jump: Hopper on its starting square may jump 2 squares straight forward
    // over the Scout directly in front of it.
    const startRow = piece.side === 'light' ? 6 : 0;
    const forward = piece.side === 'light' ? -1 : 1;
    if (row === startRow && (col === 2 || col === 4)) {
      const hasMoved = history.some(
        (m) => m.move.from.row === startRow && m.move.from.col === col
      );
      if (!hasMoved) {
        const frontR = row + forward;
        const landR = row + forward * 2;
        if (inBounds(landR, col)) {
          const frontPiece = board[frontR][col];
          const landTarget = board[landR][col];
          if (
            frontPiece &&
            frontPiece.type === 'oncu' &&
            frontPiece.side === piece.side &&
            (!landTarget || landTarget.side !== piece.side)
          ) {
            moves.push({
              from,
              to: { row: landR, col },
              piece,
              captured: landTarget ?? undefined,
            });
          }
        }
      }
    }
  } else if (piece.type === 'kama') {
    const diags = [
      [-1, -1],
      [-1, 1],
      [1, -1],
      [1, 1],
    ];
    for (const [dr, dc] of diags) {
      for (let step = 1; step <= 2; step++) {
        const nr = row + dr * step;
        const nc = col + dc * step;
        if (!inBounds(nr, nc)) break;
        const target = board[nr][nc];
        if (!target) {
          moves.push({
            from,
            to: { row: nr, col: nc },
            piece,
          });
        } else {
          if (target.side !== piece.side) {
            moves.push({
              from,
              to: { row: nr, col: nc },
              piece,
              captured: target,
            });
          }
          break;
        }
      }
    }
  } else if (piece.type === 'muhafiz') {
    const forward = piece.side === 'light' ? -1 : 1;
    const promoRow = piece.side === 'light' ? 0 : BOARD_SIZE - 1;

    const pushMuhafizMove = (nr: number, nc: number, captured?: Piece) => {
      if (nr === promoRow) {
        moves.push({
          from,
          to: { row: nr, col: nc },
          piece,
          captured,
          promotion: 'guardian',
        });
      } else {
        moves.push({
          from,
          to: { row: nr, col: nc },
          piece,
          captured,
        });
      }
    };

    // 1 square straight forward: move OR capture
    const fwdR = row + forward;
    if (inBounds(fwdR, col)) {
      const fwdTarget = board[fwdR][col];
      if (!fwdTarget) {
        pushMuhafizMove(fwdR, col);
      } else if (fwdTarget.side !== piece.side) {
        pushMuhafizMove(fwdR, col, fwdTarget);
      }
    }

    // 1 square forward-diagonal: capture ONLY
    for (const dc of [-1, 1]) {
      const nc = col + dc;
      if (!inBounds(fwdR, nc)) continue;
      const diagTarget = board[fwdR][nc];
      if (diagTarget && diagTarget.side !== piece.side) {
        pushMuhafizMove(fwdR, nc, diagTarget);
      }
    }
  } else if (piece.type === 'oncu') {
    const forward = piece.side === 'light' ? -1 : 1;
    const promoRow = piece.side === 'light' ? 0 : BOARD_SIZE - 1;

    const pushOncuMove = (nr: number, nc: number, captured?: Piece) => {
      if (nr === promoRow) {
        moves.push({
          from,
          to: { row: nr, col: nc },
          piece,
          captured,
          promotion: 'sqoot',
        });
      } else {
        moves.push({
          from,
          to: { row: nr, col: nc },
          piece,
          captured,
        });
      }
    };

    // 1 square straight forward onto EMPTY square only
    const fwdR = row + forward;
    if (inBounds(fwdR, col) && !board[fwdR][col]) {
      pushOncuMove(fwdR, col);
    }

    // 1 square forward-diagonal capture ONLY, advancing onto the captured square
    for (const dc of [-1, 1]) {
      const nc = col + dc;
      if (!inBounds(fwdR, nc)) continue;
      const diagTarget = board[fwdR][nc];
      if (diagTarget && diagTarget.side !== piece.side) {
        pushOncuMove(fwdR, nc, diagTarget);
      }
    }
  } else if (piece.type === 'sqoot') {
    const dirs = [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
      [-1, -1],
      [-1, 1],
      [1, -1],
      [1, 1],
    ];
    for (const [dr, dc] of dirs) {
      for (let step = 1; step <= 3; step++) {
        const nr = row + dr * step;
        const nc = col + dc * step;
        if (!inBounds(nr, nc)) break;
        const target = board[nr][nc];
        if (!target) {
          moves.push({
            from,
            to: { row: nr, col: nc },
            piece,
          });
        } else {
          if (target.side !== piece.side) {
            moves.push({
              from,
              to: { row: nr, col: nc },
              piece,
              captured: target,
            });
          }
          break; // blocked by any piece (friendly or enemy)
        }
      }
    }
  } else if (piece.type === 'guardian') {
    const dirs = [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ];
    for (const [dr, dc] of dirs) {
      const enemiesPassed: { piece: Piece; coord: Coord }[] = [];
      for (let step = 1; step < BOARD_SIZE; step++) {
        const nr = row + dr * step;
        const nc = col + dc * step;
        if (!inBounds(nr, nc)) break;
        const target = board[nr][nc];
        if (target && target.side === piece.side) {
          break; // blocked only by friendly pieces
        }
        if (target && target.side !== piece.side) {
          enemiesPassed.push({ piece: target, coord: { row: nr, col: nc } });
        }
        if (enemiesPassed.length > 0) {
          const kaleHit = enemiesPassed.find((e) => e.piece.type === 'kale');
          moves.push({
            from,
            to: { row: nr, col: nc },
            piece,
            captured: kaleHit ? kaleHit.piece : enemiesPassed[enemiesPassed.length - 1].piece,
            capturedList: enemiesPassed.map((e) => e.piece),
            capturedCoords: enemiesPassed.map((e) => e.coord),
          });
        } else {
          moves.push({
            from,
            to: { row: nr, col: nc },
            piece,
          });
        }
      }
    }
  } else if (piece.type === 'frog') {
    const oneStepDirs = [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
      [-1, -1],
      [-1, 1],
      [1, -1],
      [1, 1],
    ];
    for (const [dr, dc] of oneStepDirs) {
      const nr = row + dr;
      const nc = col + dc;
      if (!inBounds(nr, nc)) continue;
      const target = board[nr][nc];
      if (!target || target.side !== piece.side) {
        moves.push({
          from,
          to: { row: nr, col: nc },
          piece,
          captured: target ?? undefined,
        });
      }
    }

    // 2 squares diagonally, jumping freely over any intervening piece (friendly or enemy)
    const diagLeaps = [
      [-2, -2],
      [-2, 2],
      [2, -2],
      [2, 2],
    ];
    for (const [dr, dc] of diagLeaps) {
      const nr = row + dr;
      const nc = col + dc;
      if (!inBounds(nr, nc)) continue;
      const target = board[nr][nc];
      if (!target || target.side !== piece.side) {
        moves.push({
          from,
          to: { row: nr, col: nc },
          piece,
          captured: target ?? undefined,
        });
      }
    }
  }

  return moves;
}

export function getAllLegalMoves(
  board: (Piece | null)[][],
  side: Side,
  includeAllPromotions = true,
  history: MoveRecord[] = []
): Move[] {
  const allMoves: Move[] = [];
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const p = board[r][c];
      if (p && p.side === side) {
        allMoves.push(...getMovesForPiece(board, { row: r, col: c }, includeAllPromotions, history));
      }
    }
  }
  return allMoves;
}

export function getMoveCapturedPieces(move: Move): Piece[] {
  if (move.capturedList && move.capturedList.length > 0) {
    return move.capturedList;
  }
  return move.captured ? [move.captured] : [];
}

export function applyMove(board: (Piece | null)[][], move: Move): (Piece | null)[][] {
  const next = cloneBoard(board);
  const moving = next[move.from.row][move.from.col];
  if (!moving) return next;

  next[move.from.row][move.from.col] = null;

  if (move.capturedCoords) {
    for (const c of move.capturedCoords) {
      next[c.row][c.col] = null;
    }
  }

  if (move.isCastling) {
    const row = move.from.row;
    if (move.castlingSide === 'queen') {
      next[row][1] = moving;
      const gunner = next[row][0];
      next[row][0] = null;
      if (gunner) next[row][2] = gunner;
    } else if (move.castlingSide === 'king') {
      next[row][5] = moving;
      const gunner = next[row][6];
      next[row][6] = null;
      if (gunner) next[row][4] = gunner;
    }
    return next;
  }

  next[move.to.row][move.to.col] = move.promotion
    ? { ...moving, type: move.promotion }
    : moving;

  return next;
}

export function findKale(board: (Piece | null)[][], side: Side): Coord | null {
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const p = board[r][c];
      if (p && p.side === side && p.type === 'kale') {
        return { row: r, col: c };
      }
    }
  }
  return null;
}

export function isKaleThreatened(board: (Piece | null)[][], side: Side): boolean {
  const kalePos = findKale(board, side);
  if (!kalePos) return true;
  const enemySide: Side = side === 'light' ? 'dark' : 'light';
  const enemyMoves = getAllLegalMoves(board, enemySide, false);
  return enemyMoves.some((m) => m.to.row === kalePos.row && m.to.col === kalePos.col);
}

export function coordToNotation(coord: Coord): string {
  return `${FILES[coord.col]}${RANKS[coord.row]}`;
}

export function formatMoveNotation(move: Move): string {
  if (move.isCastling) {
    return move.castlingSide === 'king' ? '0-0' : '0-0-0';
  }
  const code = PIECE_INFO[move.piece.type].shortCode;
  const fromStr = coordToNotation(move.from);
  const toStr = coordToNotation(move.to);
  const caps = getMoveCapturedPieces(move);
  const sep = caps.length > 0 ? '×' : '-';
  const countSuffix = caps.length > 1 ? `(${caps.length})` : '';
  const promoStr = move.promotion ? `=${PIECE_INFO[move.promotion].shortCode}` : '';
  const kaleHit = caps.some((p) => p.type === 'kale') ? '#' : '';
  return `${code}${fromStr}${sep}${toStr}${countSuffix}${promoStr}${kaleHit}`;
}

export function getMaterialScore(board: (Piece | null)[][], side: Side): number {
  let score = 0;
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const p = board[r][c];
      if (p && p.side === side && p.type !== 'kale') {
        score += Math.round(PIECE_VALUES[p.type] / 100);
      }
    }
  }
  return score;
}

export function getAllOpeningLines(opening: OpeningDefinition): OpeningDefinition['steps'][] {
  const lines = [opening.steps];
  if (opening.variants && opening.variants.length > 0) {
    for (const v of opening.variants) {
      if (v.steps && v.steps.length > 0) {
        lines.push(v.steps);
      }
    }
  }
  return lines;
}

export interface OpeningMatchDetails {
  opening: OpeningDefinition;
  matchedPlies: number;
  totalPlies: number;
  isBook: boolean;
  matchedLine?: OpeningDefinition['steps'];
}

export function getOpeningMatchDetails(
  history: MoveRecord[],
  openings: OpeningDefinition[]
): OpeningMatchDetails | null {
  if (history.length === 0 || openings.length === 0) return null;

  let bestMatch: OpeningDefinition | null = null;
  let bestScore = -1;
  let bestMatchedPlies = 0;
  let bestTotalPlies = 0;
  let bestMatchedLine: OpeningDefinition['steps'] | undefined;

  for (const op of openings) {
    for (const steps of getAllOpeningLines(op)) {
      if (!steps || steps.length === 0) continue;

      let matchedPlies = 0;
      let explicitMatchedCount = 0;
      for (let i = 0; i < steps.length && i < history.length; i++) {
        const step = steps[i];
        if (step.kind === 'any') {
          matchedPlies++;
          continue;
        }

        const played = history[i].move;
        const candidates =
          step.options && step.options.length > 0
            ? step.options
            : step.from && step.to
            ? [{ from: step.from, to: step.to }]
            : [];

        if (candidates.length === 0) {
          matchedPlies++;
          continue;
        }

        const isMatch = candidates.some(
          (opt) =>
            played.from.row === opt.from.row &&
            played.from.col === opt.from.col &&
            played.to.row === opt.to.row &&
            played.to.col === opt.to.col
        );

        if (!isMatch) break;
        matchedPlies++;
        explicitMatchedCount++;
      }

      if (matchedPlies === 0) continue;

      const isCustom = !op.isBuiltIn;
      const isComplete = matchedPlies >= steps.length;
      // Priority:
      // 1. Most matched plies (longer continuation takes over once played past shorter opening)
      // 2. Complete match over incomplete longer line (shorter completed opening wins first)
      // 3. Shorter total line length (e.g. 2-move opening beats 4-move opening at ply 1 even across built-in/custom)
      // 4. Custom admin opening over built-in starter of equal length
      // 5. More explicit (non-wildcard) moves matched
      const score =
        matchedPlies * 10000000 +
        (isComplete ? 1000000 : 0) +
        Math.max(0, 100 - Math.min(steps.length, 100)) * 1000 +
        (isCustom ? 500 : 0) +
        Math.min(explicitMatchedCount, 99);

      if (score > bestScore) {
        bestScore = score;
        bestMatchedPlies = matchedPlies;
        bestTotalPlies = steps.length;
        bestMatch = op;
        bestMatchedLine = steps;
      }
    }
  }

  if (!bestMatch) return null;

  return {
    opening: bestMatch,
    matchedPlies: bestMatchedPlies,
    totalPlies: bestTotalPlies,
    isBook: history.length <= bestMatchedPlies,
    matchedLine: bestMatchedLine,
  };
}

export function findMatchingOpening(
  history: MoveRecord[],
  openings: OpeningDefinition[]
): OpeningDefinition | null {
  return getOpeningMatchDetails(history, openings)?.opening ?? null;
}

