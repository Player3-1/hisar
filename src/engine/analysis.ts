import {
  AnalyzedPly,
  CompactMove,
  MatchAnalysisSummary,
  Move,
  MoveClassification,
  MoveRecord,
  OpeningDefinition,
  Piece,
  PieceType,
  Side,
} from '../types/game';
import {
  analyzePositionForSide,
  evaluateBoardForLight,
  evaluateExchangeNet,
  getMinAttackerValue,
  isSquareAttackedBy,
  moveSignature,
} from './bot';
import { CURATED_STARTER_OPENINGS, getStepOptions } from './openings';
import {
  BOARD_SIZE,
  PIECE_VALUES,
  applyMove,
  createInitialBoard,
  findKale,
  formatMoveNotation,
  getAllLegalMoves,
  getMoveCapturedPieces,
  getMovesForPiece,
  getOpeningMatchDetails,
} from './rules';

const PIECE_NAME_TR: Record<Piece['type'], string> = {
  kale: 'Kale',
  guardian: 'Guardian',
  sqoot: 'Sqoot',
  frog: 'Frog',
  topcu: 'Topçu',
  kama: 'Kama',
  cekirge: 'Çekirge',
  muhafiz: 'Muhafız',
  oncu: 'Öncü',
};

const PIECE_NAME_EN: Record<Piece['type'], string> = {
  kale: 'Castle',
  guardian: 'Guardian',
  sqoot: 'Sqoot',
  frog: 'Frog',
  topcu: 'Gunner',
  kama: 'Kama',
  cekirge: 'Hopper',
  muhafiz: 'Guard',
  oncu: 'Scout',
};

function findMostValuableHangingPiece(board: (Piece | null)[][], side: Side): Piece | null {
  const oppSide: Side = side === 'light' ? 'dark' : 'light';
  let worst: Piece | null = null;
  let worstVal = 0;

  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const p = board[r][c];
      if (!p || p.side !== side || p.type === 'kale') continue;
      const minAtk = getMinAttackerValue(board, r, c, oppSide);
      if (minAtk === Infinity) continue;
      const defended = isSquareAttackedBy(board, r, c, side);
      const isEnPrise = !defended || minAtk < PIECE_VALUES[p.type];
      if (isEnPrise && PIECE_VALUES[p.type] > worstVal) {
        worst = p;
        worstVal = PIECE_VALUES[p.type];
      }
    }
  }
  return worst;
}

export function reconstructMatchHistory(compactMoves: CompactMove[]): MoveRecord[] {
  let board = createInitialBoard();
  let capturedByLight: Piece[] = [];
  let capturedByDark: Piece[] = [];
  const history: MoveRecord[] = [];

  for (const cm of compactMoves) {
    const legal = getMovesForPiece(board, cm.from, true, history);
    const matched = legal.find(
      (m) =>
        m.to.row === cm.to.row &&
        m.to.col === cm.to.col &&
        (!cm.promotion || m.promotion === cm.promotion)
    );
    if (!matched) break;

    const nextBoard = applyMove(board, matched);
    const caps = getMoveCapturedPieces(matched);
    if (caps.length > 0) {
      if (matched.piece.side === 'light') {
        capturedByLight = [...capturedByLight, ...caps].sort(
          (a, b) => PIECE_VALUES[b.type] - PIECE_VALUES[a.type]
        );
      } else {
        capturedByDark = [...capturedByDark, ...caps].sort(
          (a, b) => PIECE_VALUES[b.type] - PIECE_VALUES[a.type]
        );
      }
    }

    history.push({
      move: matched,
      notation: formatMoveNotation(matched),
      boardAfter: nextBoard,
      capturedByLight,
      capturedByDark,
    });
    board = nextBoard;
  }

  return history;
}

/**
 * Finds explicit opening book plies across custom Admin openings and starter openings.
 * Prefers custom openings first and longest matched sequences.
 */
export function classifyOpeningPlies(
  history: MoveRecord[],
  openings: OpeningDefinition[]
): {
  plyOpeningNames: (string | null)[];
  matchedOpeningName: string | null;
} {
  const combinedOpenings =
    openings.length > 0
      ? [
          ...openings,
          ...CURATED_STARTER_OPENINGS.filter((s) => !openings.some((o) => o.id === s.id)),
        ]
      : CURATED_STARTER_OPENINGS;

  const plyOpeningNames: (string | null)[] = Array(history.length).fill(null);

  for (let i = 0; i < history.length; i++) {
    const details = getOpeningMatchDetails(history.slice(0, i + 1), combinedOpenings);
    if (!details || !details.isBook) continue;
    const matchedStep = details.matchedLine?.[i];
    if (matchedStep && matchedStep.kind !== 'any' && getStepOptions(matchedStep).length > 0) {
      plyOpeningNames[i] = details.opening.name;
    }
  }

  const finalMatch = getOpeningMatchDetails(history, combinedOpenings);

  return {
    plyOpeningNames,
    matchedOpeningName: finalMatch?.opening.name ?? null,
  };
}

function createEmptyCounts(): Record<MoveClassification, number> {
  return {
    brilliant: 0,
    great: 0,
    best: 0,
    good: 0,
    book: 0,
    inaccuracy: 0,
    mistake: 0,
    miss: 0,
    blunder: 0,
  };
}

function computeAccuracy(losses: number[]): number {
  if (losses.length === 0) return 100;
  const avgLoss = losses.reduce((acc, v) => acc + Math.min(450, v), 0) / losses.length;
  return Math.max(12, Math.min(100, Math.round(100 * Math.exp(-0.0038 * avgLoss))));
}

function yieldFrame(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

function isCastleSafeAfterMove(
  boardBefore: (Piece | null)[][],
  move: Move,
  side: Side
): boolean {
  const oppSide: Side = side === 'light' ? 'dark' : 'light';
  const boardAfter = applyMove(boardBefore, move);
  const oppKale = findKale(boardAfter, oppSide);
  if (!oppKale) return true; // Captured opponent Castle immediately
  const ownKale = findKale(boardAfter, side);
  if (!ownKale) return false;
  return !isSquareAttackedBy(boardAfter, ownKale.row, ownKale.col, oppSide);
}

interface ForkDetectionResult {
  isFork: boolean;
  targets: Piece[];
  includesCastle: boolean;
  isDoubleAttack: boolean;
  forkerUncapturable: boolean;
  captureLosesCastle: boolean;
  captureLosesGame: boolean;
  guaranteedGainCp: number;
}

function getPieceThreatTargets(
  board: (Piece | null)[][],
  attackerSide: Side
): Map<string, { piece: Piece; minAttackerVal: number; defended: boolean; row: number; col: number }> {
  const oppSide: Side = attackerSide === 'light' ? 'dark' : 'light';
  const map = new Map<
    string,
    { piece: Piece; minAttackerVal: number; defended: boolean; row: number; col: number }
  >();

  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const p = board[r][c];
      if (!p || p.side !== oppSide) continue;
      const minAtk = getMinAttackerValue(board, r, c, attackerSide);
      if (minAtk === Infinity) continue;
      const defended = isSquareAttackedBy(board, r, c, oppSide);
      const qualifies =
        p.type === 'kale' || !defended || minAtk < PIECE_VALUES[p.type];
      if (qualifies) {
        map.set(`${r},${c}`, { piece: p, minAttackerVal: minAtk, defended, row: r, col: c });
      }
    }
  }
  return map;
}

/**
 * Detects genuine, HIGH-QUALITY Forks / Double Attacks where:
 * 1. The move creates a true double threat (either the moved piece directly attacks 2+
 *    qualifying targets, OR it reveals 2+ brand-new discovered threats — never pairing an
 *    already-existing threat with a random poke).
 * 2. The forking piece is either UNCAPTURABLE, OR every legal capture of the forking piece
 *    LOSES THE GAME for the opponent (drops their Castle or causes crushing decisive loss).
 * 3. It threatens meaningful material: Castle + valuable/undefended piece, OR 2+ pieces
 *    where even the SECOND-best target is worth at least 200 cp (Guard/Hopper/Kama/Gunner+).
 * 4. Even after the opponent's best legal defense/escape reply, we still win the Castle or
 *    clear decisive material (the opponent cannot cleanly save both targets).
 */
function detectForkTactic(
  boardBefore: (Piece | null)[][],
  boardAfter: (Piece | null)[][],
  move: Move,
  side: Side,
  historyAfter: import('../types/game').MoveRecord[] = [],
  allowNestedReplyCheck = true
): ForkDetectionResult {
  const oppSide: Side = side === 'light' ? 'dark' : 'light';
  const sign = side === 'light' ? 1 : -1;
  const empty: ForkDetectionResult = {
    isFork: false,
    targets: [],
    includesCastle: false,
    isDoubleAttack: false,
    forkerUncapturable: false,
    captureLosesCastle: false,
    captureLosesGame: false,
    guaranteedGainCp: 0,
  };

  if (move.piece.type === 'kale') return empty;

  const ownKaleAfter = findKale(boardAfter, side);
  if (ownKaleAfter && isSquareAttackedBy(boardAfter, ownKaleAfter.row, ownKaleAfter.col, oppSide)) {
    return empty;
  }

  // Compute enemy targets specifically attacked by the moved piece from its new square
  const movedPieceMoves = getMovesForPiece(boardAfter, move.to, true);
  const directAttackKeys = new Set<string>();
  for (const m of movedPieceMoves) {
    const caps = getMoveCapturedPieces(m);
    if (caps.length === 0) continue;
    const capCoords =
      m.capturedCoords && m.capturedCoords.length > 0 ? m.capturedCoords : [m.to];
    for (const cc of capCoords) {
      const target = boardAfter[cc.row]?.[cc.col];
      if (target && target.side === oppSide) {
        directAttackKeys.add(`${cc.row},${cc.col}`);
      }
    }
  }

  const threatsBefore = getPieceThreatTargets(boardBefore, side);
  const threatsAfter = getPieceThreatTargets(boardAfter, side);

  // Separate direct threats from moved piece vs newly revealed discovered threats
  const directTargets: {
    piece: Piece;
    key: string;
    row: number;
    col: number;
    isNew: boolean;
    defended: boolean;
    minAttackerVal: number;
  }[] = [];
  const discoveredNewTargets: {
    piece: Piece;
    key: string;
    row: number;
    col: number;
    isNew: boolean;
    defended: boolean;
    minAttackerVal: number;
  }[] = [];

  for (const [key, info] of threatsAfter.entries()) {
    const isDirect = directAttackKeys.has(key);
    const isNew = !threatsBefore.has(key);
    const qualifies =
      info.piece.type === 'kale' ||
      !info.defended ||
      info.minAttackerVal < PIECE_VALUES[info.piece.type];
    if (!qualifies) continue;

    if (isDirect) {
      directTargets.push({ ...info, key, isNew });
    } else if (isNew) {
      discoveredNewTargets.push({ ...info, key, isNew });
    }
  }

  // Reject fake "forks" where an already-existing threat is combined with a random new poke
  let qualifyingTargets: typeof directTargets = [];
  let isDoubleAttack = false;
  if (directTargets.length >= 2) {
    qualifyingTargets = [...directTargets];
    // Include any genuinely new discovered threat too if present
    for (const dt of discoveredNewTargets) {
      if (!qualifyingTargets.some((q) => q.key === dt.key)) {
        qualifyingTargets.push(dt);
      }
    }
    isDoubleAttack = false;
  } else if (directTargets.length >= 1 && discoveredNewTargets.length >= 1) {
    // True discovered double attack: moved piece attacks one target AND uncovers a NEW threat
    qualifyingTargets = [...directTargets, ...discoveredNewTargets];
    isDoubleAttack = true;
  } else if (discoveredNewTargets.length >= 2) {
    qualifyingTargets = [...discoveredNewTargets];
    isDoubleAttack = true;
  } else {
    return empty;
  }

  // Must actually create at least one new threat
  if (!qualifyingTargets.some((t) => t.isNew)) return empty;

  // Sort by tactical importance: Castle first, then highest piece value
  qualifyingTargets.sort((a, b) => {
    if (a.piece.type === 'kale') return -1;
    if (b.piece.type === 'kale') return 1;
    return PIECE_VALUES[b.piece.type] - PIECE_VALUES[a.piece.type];
  });

  const includesCastle = qualifyingTargets.some((t) => t.piece.type === 'kale');
  const nonCastleTargets = qualifyingTargets.filter((t) => t.piece.type !== 'kale');

  // Filter out trivial forks:
  // - If Castle is forked, the OTHER target must be undefended or worth >= 200 (or attacking Castle + higher-value target)
  // - If Castle is NOT forked, the SECOND-highest target must be worth >= 200 (so Gunner+Scout doesn't count as a brilliant fork!)
  if (includesCastle) {
    if (nonCastleTargets.length === 0) return empty;
    const bestOther = nonCastleTargets[0];
    const otherVal = PIECE_VALUES[bestOther.piece.type];
    const otherRealGain = bestOther.defended
      ? otherVal - bestOther.minAttackerVal
      : otherVal;
    if (otherRealGain < 200) return empty;
  } else {
    if (nonCastleTargets.length < 2) return empty;
    const secondTarget = nonCastleTargets[1];
    const firstTarget = nonCastleTargets[0];
    const secondGain = secondTarget.defended
      ? PIECE_VALUES[secondTarget.piece.type] - secondTarget.minAttackerVal
      : PIECE_VALUES[secondTarget.piece.type];
    const firstGain = firstTarget.defended
      ? PIECE_VALUES[firstTarget.piece.type] - firstTarget.minAttackerVal
      : PIECE_VALUES[firstTarget.piece.type];
    if (secondGain < 200 || firstGain < 200) return empty;
  }

  // Only run heavy reply-tree verification at top level (prevents exponential recursion)
  if (!allowNestedReplyCheck) {
    return {
      isFork: true,
      targets: qualifyingTargets.slice(0, 3).map((t) => t.piece),
      includesCastle,
      isDoubleAttack,
      forkerUncapturable: true,
      captureLosesCastle: false,
      captureLosesGame: false,
      guaranteedGainCp: includesCastle
        ? PIECE_VALUES[nonCastleTargets[0].piece.type]
        : PIECE_VALUES[nonCastleTargets[1].piece.type],
    };
  }

  // --- MANDATORY CHECK 1: Can the opponent capture the forking piece? ---
  // In a brilliant fork, either NO enemy piece can take the forking piece,
  // OR capturing it loses them the game (Castle falls / crushing decisive loss).
  const movedValue = PIECE_VALUES[move.piece.type];
  const moveCapturedValue = getMoveCapturedPieces(move).reduce(
    (sum, p) => sum + PIECE_VALUES[p.type],
    0
  );
  const oppMoves = getAllLegalMoves(boardAfter, oppSide, false, historyAfter);
  const oppCapturesOnForker = oppMoves.filter((om) => {
    if (om.to.row === move.to.row && om.to.col === move.to.col) return true;
    return Boolean(
      om.capturedCoords?.some((cc) => cc.row === move.to.row && cc.col === move.to.col)
    );
  });

  // Also abort immediately if opponent can capture our own Castle right now
  for (const om of oppMoves) {
    if (getMoveCapturedPieces(om).some((c) => c.type === 'kale')) {
      return empty;
    }
  }

  const evalBeforeMover = evaluateBoardForLight(boardBefore) * sign;
  const forkerUncapturable = oppCapturesOnForker.length === 0;
  let captureLosesCastle = false;
  let captureLosesGame = false;

  if (!forkerUncapturable) {
    let allLoseCastle = true;
    let allCrushed = true;

    for (const oppCap of oppCapturesOnForker) {
      const boardIfCaptured = applyMove(boardAfter, oppCap);
      const ourReplies = getAllLegalMoves(boardIfCaptured, side, false);

      let winsCastle = false;
      let bestReplyNetAfterLoss = -Infinity;
      let bestReplyEval = -Infinity;

      for (const reply of ourReplies) {
        const caps = getMoveCapturedPieces(reply);
        if (caps.some((c) => c.type === 'kale')) {
          winsCastle = true;
          bestReplyNetAfterLoss = 100000;
          break;
        }
        const replyBoard = applyMove(boardIfCaptured, reply);
        const rOwnKale = findKale(replyBoard, side);
        if (rOwnKale && isSquareAttackedBy(replyBoard, rOwnKale.row, rOwnKale.col, oppSide)) {
          continue;
        }
        if (caps.length > 0) {
          const rEx = evaluateExchangeNet(boardIfCaptured, reply);
          const netAfterLoss = moveCapturedValue + rEx.netCentipawns - movedValue;
          if (netAfterLoss > bestReplyNetAfterLoss) bestReplyNetAfterLoss = netAfterLoss;
        }
        const rEval = evaluateBoardForLight(replyBoard) * sign;
        if (rEval > bestReplyEval) bestReplyEval = rEval;
      }

      if (!winsCastle) {
        allLoseCastle = false;
        // Simply trading evenly (netAfterLoss === 0) does NOT lose them the game!
        // Require crushing decisive material win (+200 net after losing the forker) OR huge winning swing.
        const crushed =
          bestReplyNetAfterLoss >= 200 ||
          bestReplyEval >= Math.max(450, evalBeforeMover + 300);
        if (!crushed) {
          allCrushed = false;
        }
      }
    }

    if (!allLoseCastle && !allCrushed) {
      // Opponent can capture the forking piece safely or for an equal/acceptable trade!
      return empty;
    }
    captureLosesCastle = allLoseCastle;
    captureLosesGame = allLoseCastle || allCrushed;
  }

  // --- MANDATORY CHECK 2: Verify opponent cannot cleanly save ALL forked targets ---
  const targetCoords = new Set(qualifyingTargets.map((t) => t.key));
  const oppNonCaptureDefenses = oppMoves.filter((om) => {
    const isCapForker =
      (om.to.row === move.to.row && om.to.col === move.to.col) ||
      Boolean(om.capturedCoords?.some((cc) => cc.row === move.to.row && cc.col === move.to.col));
    if (isCapForker) return false;
    // Check moves that move one of the threatened pieces, or threaten our Castle, or defend/interpose
    const movesTarget = targetCoords.has(`${om.from.row},${om.from.col}`);
    if (movesTarget) return true;
    // Any capture might counter-attack or clear a defender
    if (getMoveCapturedPieces(om).length > 0) return true;
    const afterOpp = applyMove(boardAfter, om);
    // Moves that threaten our Castle (zwischenzug!)
    if (ownKaleAfter && isSquareAttackedBy(afterOpp, ownKaleAfter.row, ownKaleAfter.col, oppSide)) {
      return true;
    }
    // Moves that cover or block a forked target
    return qualifyingTargets.some((t) => {
      const targetNow = afterOpp[t.row]?.[t.col];
      if (!targetNow || targetNow.side !== oppSide) return false;
      const beforeMinAtk = t.minAttackerVal;
      const afterMinAtk = getMinAttackerValue(afterOpp, t.row, t.col, side);
      const afterDefended = isSquareAttackedBy(afterOpp, t.row, t.col, oppSide);
      return afterMinAtk > beforeMinAtk || (!t.defended && afterDefended);
    });
  });

  // Track worst-case gain against opponent's best defense
  let minGuaranteedGainCp = Infinity;
  let opponentEscapesCleanly = false;

  for (const defMove of oppNonCaptureDefenses) {
    const boardAfterDef = applyMove(boardAfter, defMove);
    const ourReplies = getAllLegalMoves(boardAfterDef, side, false);

    let winsCastleAfterDef = false;
    let bestGainAfterDef = -Infinity;

    for (const reply of ourReplies) {
      const caps = getMoveCapturedPieces(reply);
      if (caps.some((c) => c.type === 'kale')) {
        winsCastleAfterDef = true;
        bestGainAfterDef = 100000;
        break;
      }
      const replyBoard = applyMove(boardAfterDef, reply);
      const rOwnKale = findKale(replyBoard, side);
      if (rOwnKale && isSquareAttackedBy(replyBoard, rOwnKale.row, rOwnKale.col, oppSide)) {
        continue;
      }
      if (caps.length > 0) {
        const rEx = evaluateExchangeNet(boardAfterDef, reply);
        if (rEx.netCentipawns > bestGainAfterDef) bestGainAfterDef = rEx.netCentipawns;
      }
    }

    if (winsCastleAfterDef) {
      continue;
    }
    if (bestGainAfterDef < minGuaranteedGainCp) {
      minGuaranteedGainCp = bestGainAfterDef;
    }
    // If opponent found a defense leaving us with < 200 cp material gain, they escaped the fork!
    if (bestGainAfterDef < 200) {
      opponentEscapesCleanly = true;
      break;
    }
  }

  if (opponentEscapesCleanly) {
    return empty;
  }

  const guaranteedGainCp =
    minGuaranteedGainCp === Infinity
      ? includesCastle
        ? PIECE_VALUES[nonCastleTargets[0].piece.type]
        : PIECE_VALUES[nonCastleTargets[1].piece.type]
      : minGuaranteedGainCp;

  return {
    isFork: true,
    targets: qualifyingTargets.slice(0, 3).map((t) => t.piece),
    includesCastle,
    isDoubleAttack,
    forkerUncapturable,
    captureLosesCastle,
    captureLosesGame,
    guaranteedGainCp,
  };
}

interface SacrificeDetectionResult {
  isSacrifice: boolean;
  kind:
    | 'none'
    | 'castle_sacrifice'
    | 'deflection'
    | 'promotion_sacrifice'
    | 'fork_sacrifice'
    | 'castle_attack_sacrifice'
    | 'positional_sacrifice';
  winTarget: Piece | null;
  acceptCount: number;
  reasonEn?: string;
  reasonTr?: string;
}

/**
 * Detects sound, motivated sacrifices (mantıklı ve iyi fedalar):
 * 1. castle_sacrifice: every capture loses the opponent's Castle immediately
 * 2. deflection: pulling a defender/blocker off its square wins another piece
 * 3. promotion_sacrifice: accepting clears a path to safely promote to Sqoot/Guardian/Frog
 * 4. fork_sacrifice: accepting allows a winning fork / double attack reply
 * 5. castle_attack_sacrifice: accepting exposes the enemy Castle to a strong direct attack
 * 6. positional_sacrifice: material offer backed by strong tactical/positional compensation
 */
function detectLogicalSacrifice(
  boardAfter: (Piece | null)[][],
  move: Move,
  side: Side,
  exchangeNetCp: number,
  evalBeforeMover: number,
  historyAfter: import('../types/game').MoveRecord[]
): SacrificeDetectionResult {
  const none: SacrificeDetectionResult = {
    isSacrifice: false,
    kind: 'none',
    winTarget: null,
    acceptCount: 0,
  };

  if (move.piece.type === 'kale') return none;
  const oppSide: Side = side === 'light' ? 'dark' : 'light';
  const sign = side === 'light' ? 1 : -1;
  const movedValue = PIECE_VALUES[move.piece.type];

  // Find every legal opponent move that captures our moved piece on move.to
  const oppMoves = getAllLegalMoves(boardAfter, oppSide, false, historyAfter);
  const oppCapturesOnDest = oppMoves.filter((om) => {
    if (om.to.row === move.to.row && om.to.col === move.to.col) return true;
    return Boolean(
      om.capturedCoords?.some((cc) => cc.row === move.to.row && cc.col === move.to.col)
    );
  });

  if (oppCapturesOnDest.length === 0) return none;

  const evalAfterSac = evaluateBoardForLight(boardAfter) * sign;

  // Track whether the sacrifice holds up across ALL legal opponent captures onto move.to
  let allWinCastle = true;
  let allHaveDeflection = true;
  let allWinPromotion = true;
  let allWinFork = true;
  let allAttackCastle = true;
  let allCrushMaterial = true;
  let primaryWinTarget: Piece | null = null;
  let promoType: PieceType | null = null;

  for (const oppCap of oppCapturesOnDest) {
    const boardIfAccepted = applyMove(boardAfter, oppCap);
    const ourReplies = getAllLegalMoves(boardIfAccepted, side, false);
    const oppOriginEmpty = boardIfAccepted[oppCap.from.row][oppCap.from.col] === null;

    let replyWinsCastle = false;
    let replyDeflects = false;
    let replyPromotes = false;
    let replyForks = false;
    let replyAttacksCastle = false;
    let bestReplyGain = -Infinity;
    let bestReplyTarget: Piece | null = null;
    let bestReplyEval = -Infinity;

    for (const reply of ourReplies) {
      const caps = getMoveCapturedPieces(reply);
      const isCastleWin = caps.some((c) => c.type === 'kale');
      if (isCastleWin) {
        replyWinsCastle = true;
        replyDeflects = true;
        bestReplyTarget = caps.find((c) => c.type === 'kale') ?? null;
        bestReplyGain = 100000;
        break;
      }

      const capSum = caps.reduce((s, c) => s + PIECE_VALUES[c.type], 0);
      const hitsDifferentSquare =
        reply.to.row !== move.to.row || reply.to.col !== move.to.col;
      const replyBoard = applyMove(boardIfAccepted, reply);

      // Promotion payoff: accepting opens a safe promotion to Sqoot/Guardian/Frog
      if (reply.promotion) {
        const promoEx = evaluateExchangeNet(boardIfAccepted, reply);
        if (promoEx.netCentipawns >= -100) {
          replyPromotes = true;
          if (!promoType) promoType = reply.promotion;
          if (!bestReplyTarget) {
            bestReplyTarget = { id: 'promo', type: reply.promotion, side };
          }
        }
      }

      // Direct Castle-attack payoff: reply exposes/attacks the enemy Castle safely
      if (reply.piece.type !== 'kale') {
        const oppKale = findKale(replyBoard, oppSide);
        const ownKale = findKale(replyBoard, side);
        if (
          oppKale &&
          ownKale &&
          !isSquareAttackedBy(replyBoard, ownKale.row, ownKale.col, oppSide) &&
          isSquareAttackedBy(replyBoard, oppKale.row, oppKale.col, side)
        ) {
          const attEx = evaluateExchangeNet(boardIfAccepted, reply);
          const oppCanCaptureAttacker = isSquareAttackedBy(
            replyBoard,
            reply.to.row,
            reply.to.col,
            oppSide
          );
          if (!oppCanCaptureAttacker || attEx.netCentipawns >= 0) {
            replyAttacksCastle = true;
            if (!bestReplyTarget) {
              bestReplyTarget = { id: 'castle-threat', type: 'kale', side: oppSide };
            }
          }
        }
      }

      // Fork payoff after accepting the sacrifice
      if (exchangeNetCp <= -100 && reply.piece.type !== 'kale') {
        const rFork = detectForkTactic(boardIfAccepted, replyBoard, reply, side, [], false);
        if (rFork.isFork && (rFork.includesCastle || rFork.targets.length >= 2)) {
          const rEx = evaluateExchangeNet(boardIfAccepted, reply);
          if (rEx.netCentipawns >= 0) {
            replyForks = true;
            if (!bestReplyTarget && rFork.targets.length > 0) {
              bestReplyTarget = rFork.targets[0];
            }
          }
        }
      }

      if (capSum > 0) {
        const replyEx = evaluateExchangeNet(boardIfAccepted, reply);
        const netAfterSac = replyEx.netCentipawns - movedValue;
        const materialEval = evaluateBoardForLight(replyBoard) * sign;

        if (
          hitsDifferentSquare &&
          oppOriginEmpty &&
          (replyEx.netCentipawns >= 200 || netAfterSac >= 100)
        ) {
          replyDeflects = true;
        }
        if (replyEx.netCentipawns > bestReplyGain) {
          bestReplyGain = replyEx.netCentipawns;
          bestReplyTarget = caps[0];
        }
        if (materialEval > bestReplyEval) {
          bestReplyEval = materialEval;
        }
      }
    }

    if (!replyWinsCastle) {
      allWinCastle = false;
      if (!replyDeflects) allHaveDeflection = false;
      if (!replyPromotes) allWinPromotion = false;
      if (!replyForks) allWinFork = false;
      if (!replyAttacksCastle) allAttackCastle = false;

      const crushed =
        bestReplyGain >= movedValue + 100 ||
        (replyDeflects && bestReplyGain >= movedValue) ||
        replyPromotes ||
        replyForks ||
        (exchangeNetCp <= -100 && bestReplyEval >= Math.max(150, evalBeforeMover + 80)) ||
        (exchangeNetCp <= -100 && bestReplyEval >= evalAfterSac + movedValue + 80);
      if (!crushed) {
        allCrushMaterial = false;
      }
    }

    if (!primaryWinTarget && bestReplyTarget) {
      primaryWinTarget = bestReplyTarget;
    }
  }

  if (allWinCastle) {
    return {
      isSacrifice: true,
      kind: 'castle_sacrifice',
      winTarget: primaryWinTarget,
      acceptCount: oppCapturesOnDest.length,
    };
  }

  if (allCrushMaterial && allHaveDeflection && primaryWinTarget) {
    return {
      isSacrifice: true,
      kind: 'deflection',
      winTarget: primaryWinTarget,
      acceptCount: oppCapturesOnDest.length,
    };
  }

  if (allWinPromotion && exchangeNetCp <= -100) {
    return {
      isSacrifice: true,
      kind: 'promotion_sacrifice',
      winTarget: promoType ? { id: 'promo', type: promoType, side } : primaryWinTarget,
      acceptCount: oppCapturesOnDest.length,
    };
  }

  if (allWinFork && exchangeNetCp <= -100) {
    return {
      isSacrifice: true,
      kind: 'fork_sacrifice',
      winTarget: primaryWinTarget,
      acceptCount: oppCapturesOnDest.length,
    };
  }

  if (allAttackCastle && exchangeNetCp <= -100) {
    return {
      isSacrifice: true,
      kind: 'castle_attack_sacrifice',
      winTarget: primaryWinTarget,
      acceptCount: oppCapturesOnDest.length,
    };
  }

  if (allCrushMaterial && exchangeNetCp <= -100 && primaryWinTarget) {
    return {
      isSacrifice: true,
      kind: 'positional_sacrifice',
      winTarget: primaryWinTarget,
      acceptCount: oppCapturesOnDest.length,
    };
  }

  return none;
}

const ERROR_RANK: Record<MoveClassification, number> = {
  book: 0,
  brilliant: 0,
  great: 0,
  best: 0,
  good: 1,
  inaccuracy: 2,
  miss: 3,
  mistake: 3,
  blunder: 4,
};

function enforceAtLeastErrorTier(
  current: MoveClassification,
  minTier: 'inaccuracy' | 'mistake' | 'blunder'
): MoveClassification {
  return ERROR_RANK[current] >= ERROR_RANK[minTier] ? current : minTier;
}

export async function analyzeGameAsync(
  history: MoveRecord[],
  openings: OpeningDefinition[],
  onProgress?: (completed: number, total: number) => void,
  isCancelled?: () => boolean,
  initialBoardOverride?: (Piece | null)[][]
): Promise<MatchAnalysisSummary | null> {
  const { plyOpeningNames, matchedOpeningName } = classifyOpeningPlies(history, openings);
  const plies: AnalyzedPly[] = [];
  const counts: Record<Side, Record<MoveClassification, number>> = {
    light: createEmptyCounts(),
    dark: createEmptyCounts(),
  };
  const lightLosses: number[] = [];
  const darkLosses: number[] = [];

  let boardBefore = initialBoardOverride
    ? initialBoardOverride.map((r) => r.map((c) => (c ? { ...c } : null)))
    : createInitialBoard();

  for (let i = 0; i < history.length; i++) {
    if (isCancelled?.()) return null;

    const record = history[i];
    const side = record.move.piece.side;
    const oppSide: Side = side === 'light' ? 'dark' : 'light';
    const sign = side === 'light' ? 1 : -1;

    // Multi-stage iterative-deepening scan of all logical candidate moves + played move
    const analysis = analyzePositionForSide(
      boardBefore,
      side,
      4,
      record.move,
      history.slice(0, i)
    );
    const bestScoreForMover = analysis.bestScoreForMover;
    const secondBestScoreForMover = analysis.secondBestScoreForMover;
    const playedKey = moveSignature(record.move);
    const playedScoreForMover =
      analysis.scoresByMoveKey.get(playedKey) ??
      evaluateBoardForLight(record.boardAfter) * sign;

    // Normalize mate/Castle scores cleanly so centipawn loss stays bounded for accuracy math
    const clampEval = (v: number) => Math.max(-2500, Math.min(2500, v));
    const cpLoss = Math.max(0, clampEval(bestScoreForMover) - clampEval(playedScoreForMover));
    const onlyMoveGap = clampEval(bestScoreForMover) - clampEval(secondBestScoreForMover);

    const bookOpening = plyOpeningNames[i];

    // Check tactical & Castle-safety dynamics
    const capturedPieces = getMoveCapturedPieces(record.move);
    const capturedPiece = record.move.captured ?? capturedPieces[0];
    const hasCapture = capturedPieces.length > 0;
    const winsByCapturingEnemyCastle = capturedPieces.some((c) => c.type === 'kale');

    const ownKaleBefore = findKale(boardBefore, side);
    const ownKaleAfter = findKale(record.boardAfter, side);
    const oppKaleAfter = findKale(record.boardAfter, oppSide);
    const wasOwnCastleThreatenedBefore = ownKaleBefore
      ? isSquareAttackedBy(boardBefore, ownKaleBefore.row, ownKaleBefore.col, oppSide)
      : false;
    const isOwnCastleThreatened = ownKaleAfter
      ? isSquareAttackedBy(record.boardAfter, ownKaleAfter.row, ownKaleAfter.col, oppSide)
      : true;
    const isEnemyCastleThreatened = oppKaleAfter
      ? isSquareAttackedBy(record.boardAfter, oppKaleAfter.row, oppKaleAfter.col, side)
      : true;

    const safeCastleMoves =
      !winsByCapturingEnemyCastle && (wasOwnCastleThreatenedBefore || isOwnCastleThreatened)
        ? getAllLegalMoves(boardBefore, side, false, history.slice(0, i)).filter((m) =>
            isCastleSafeAfterMove(boardBefore, m, side)
          )
        : [];

    // Ensure bestMove never recommends leaving the Castle attacked when a legal defense exists
    let effectiveBestMove = analysis.bestMove;
    if (
      effectiveBestMove &&
      !isCastleSafeAfterMove(boardBefore, effectiveBestMove, side) &&
      safeCastleMoves.length > 0
    ) {
      let bestSafe: Move | null = null;
      let bestSafeScore = -Infinity;
      for (const sm of safeCastleMoves) {
        const sc =
          analysis.scoresByMoveKey.get(moveSignature(sm)) ??
          evaluateBoardForLight(applyMove(boardBefore, sm)) * sign;
        if (sc > bestSafeScore) {
          bestSafeScore = sc;
          bestSafe = sm;
        }
      }
      if (bestSafe) {
        effectiveBestMove = bestSafe;
      }
    }

    const isBestMove =
      effectiveBestMove !== null && moveSignature(effectiveBestMove) === playedKey;

    // Static Exchange Evaluation (SEE) based on exact piece values:
    // Scout=1, Guard=2, Hopper=2, Kama=3, Gunner=4
    const exchange = evaluateExchangeNet(boardBefore, record.move);
    const isLosingCaptureTrade =
      hasCapture &&
      !winsByCapturingEnemyCastle &&
      exchange.opponentCanRecapture &&
      exchange.netCentipawns <= -100;
    const isLosingQuietPlacement =
      !hasCapture &&
      record.move.piece.type !== 'kale' &&
      exchange.opponentCanRecapture &&
      exchange.netCentipawns <= -100;

    const prevMove = i > 0 ? history[i - 1].move : null;
    const isRoutineRecapture = Boolean(
      hasCapture &&
        prevMove &&
        prevMove.to.row === record.move.to.row &&
        prevMove.to.col === record.move.to.col &&
        getMoveCapturedPieces(prevMove).length > 0
    );

    const movedPts = Math.round(exchange.movedValue / 100);
    const capturedPts = Math.round(exchange.capturedValue / 100);
    const netTradePts = Math.round(exchange.netCentipawns / 100);

    const evalBeforeLightApprox = evaluateBoardForLight(boardBefore) * sign;

    // Concrete Tactical Detectors for Brilliant (!!) moves:
    // 1. Strict verified Fork / Double Attack: uncapturable forker (or capturing it loses them the game)
    //    AND opponent cannot cleanly save both targets.
    const forkInfo =
      !bookOpening && !isOwnCastleThreatened && !winsByCapturingEnemyCastle
        ? detectForkTactic(
            boardBefore,
            record.boardAfter,
            record.move,
            side,
            history.slice(0, i + 1),
            true
          )
        : {
            isFork: false,
            targets: [] as Piece[],
            includesCastle: false,
            isDoubleAttack: false,
            forkerUncapturable: false,
            captureLosesCastle: false,
            captureLosesGame: false,
            guaranteedGainCp: 0,
          };

    // 2. Logical Deflection / Clearance / Decoy Sacrifice (including offering a piece to deflect a defender)
    const sacInfo =
      !bookOpening && !isOwnCastleThreatened && !winsByCapturingEnemyCastle && !isRoutineRecapture
        ? detectLogicalSacrifice(
            record.boardAfter,
            record.move,
            side,
            exchange.netCentipawns,
            evalBeforeLightApprox,
            history.slice(0, i + 1)
          )
        : { isSacrifice: false, kind: 'none' as const, winTarget: null, acceptCount: 0 };

    // Engine-verified general sacrifice fallback:
    // Any sound material offer (including Scouts) that stays strong (low cpLoss & non-losing eval)
    // AND has a clear tactical/positional reason behind it (promotion, Castle pressure, fork, or standout engine choice).
    const hasEngineSacReason =
      onlyMoveGap >= 25 ||
      isEnemyCastleThreatened ||
      !!record.move.promotion ||
      forkInfo.isFork ||
      playedScoreForMover >= evalBeforeLightApprox + 60;

    const isEngineVerifiedSacrifice =
      !bookOpening &&
      !isOwnCastleThreatened &&
      !isRoutineRecapture &&
      !winsByCapturingEnemyCastle &&
      record.move.piece.type !== 'kale' &&
      exchange.movedValue >= 100 &&
      exchange.opponentCanRecapture &&
      exchange.netCentipawns <= -100 &&
      cpLoss <= 55 &&
      playedScoreForMover >= 50 &&
      hasEngineSacReason &&
      effectiveBestMove !== null;

    // Only mark genuinely GOOD forks as Brilliant (!!):
    // - Must pass strict uncapturable / game-losing-capture + no-escape verification in detectForkTactic
    // - Must actually be one of the strongest moves (cpLoss <= 25, or <= 45 for Castle forks)
    // - Must leave the mover clearly winning/improving (playedScoreForMover >= 150, or big turnaround)
    const isWinningFork =
      forkInfo.isFork &&
      !isRoutineRecapture &&
      (forkInfo.forkerUncapturable || forkInfo.captureLosesGame) &&
      ((forkInfo.includesCastle &&
        cpLoss <= 45 &&
        (playedScoreForMover >= 100 || playedScoreForMover >= evalBeforeLightApprox + 150)) ||
        (cpLoss <= 25 &&
          (playedScoreForMover >= 150 || playedScoreForMover >= evalBeforeLightApprox + 150)));

    const isGoodLogicalSacrifice =
      sacInfo.isSacrifice &&
      ((sacInfo.kind === 'castle_sacrifice' &&
        playedScoreForMover >= -40 &&
        cpLoss <= 120) ||
        (cpLoss <= 65 &&
          (playedScoreForMover >= 40 ||
            playedScoreForMover >= evalBeforeLightApprox - 40)));

    const isBrilliantSacrifice = isGoodLogicalSacrifice || isEngineVerifiedSacrifice;

    const wasSacrifice = isBrilliantSacrifice || isWinningFork;

    // Great (!): critical "only move" far stronger than 2nd-best, or a sharp non-trivial Castle rescue
    const isOnlyMove =
      !bookOpening &&
      !isOwnCastleThreatened &&
      !isRoutineRecapture &&
      !isLosingCaptureTrade &&
      cpLoss <= 12 &&
      bestScoreForMover >= -80 &&
      (onlyMoveGap >= 115 ||
        (wasOwnCastleThreatenedBefore &&
          !isOwnCastleThreatened &&
          safeCastleMoves.length === 1 &&
          onlyMoveGap >= 60));

    let classification: MoveClassification;
    if (isOwnCastleThreatened && !winsByCapturingEnemyCastle) {
      // Leaving own Castle attacked can NEVER be book/brilliant/great/best/good
      if (safeCastleMoves.length > 0) {
        classification = 'blunder';
      } else {
        classification = cpLoss > 240 ? 'blunder' : 'mistake';
      }
    } else if (bookOpening && cpLoss <= 110 && !isLosingCaptureTrade) {
      classification = 'book';
    } else if (wasSacrifice) {
      classification = 'brilliant';
    } else if (isOnlyMove) {
      classification = 'great';
    } else if ((isBestMove || cpLoss <= 15) && !isLosingCaptureTrade) {
      classification = 'best';
    } else if (cpLoss <= 55 && !isLosingCaptureTrade) {
      classification = 'good';
    } else if (cpLoss <= 130) {
      classification = 'inaccuracy';
    } else if (bestScoreForMover >= 260 && playedScoreForMover >= -60 && cpLoss >= 180) {
      classification = 'miss';
    } else if (cpLoss <= 240) {
      classification = 'mistake';
    } else {
      classification = 'blunder';
    }

    // Enforce piece-value trade accountability when a move loses material in an exchange
    if (!wasSacrifice && !winsByCapturingEnemyCastle && !(isOwnCastleThreatened && safeCastleMoves.length === 0)) {
      if (isLosingCaptureTrade) {
        if (exchange.netCentipawns <= -300) {
          classification = enforceAtLeastErrorTier(classification, 'blunder');
        } else if (exchange.netCentipawns <= -200) {
          classification = enforceAtLeastErrorTier(classification, 'mistake');
        } else {
          classification = enforceAtLeastErrorTier(classification, 'inaccuracy');
        }
      } else if (isLosingQuietPlacement && (cpLoss > 15 || playedScoreForMover < 80)) {
        if (exchange.netCentipawns <= -300) {
          classification = enforceAtLeastErrorTier(classification, 'blunder');
        } else if (exchange.netCentipawns <= -200) {
          classification = enforceAtLeastErrorTier(classification, 'mistake');
        } else {
          classification = enforceAtLeastErrorTier(classification, 'inaccuracy');
        }
      }
    }

    // Inspect concrete tactical causes for contextual coach notes
    const bestMove = effectiveBestMove;
    const bestNotation = bestMove ? formatMoveNotation(bestMove) : null;
    const hangingPieceAfter = findMostValuableHangingPiece(record.boardAfter, side);
    const bestCaptures = bestMove ? getMoveCapturedPieces(bestMove) : [];
    const bestGivesCastleThreat = bestMove
      ? (() => {
          const bBest = applyMove(boardBefore, bestMove);
          const ek = findKale(bBest, oppSide);
          return !ek || isSquareAttackedBy(bBest, ek.row, ek.col, side);
        })()
      : false;

    const describeBestEn = () => {
      if (!bestMove || !bestNotation) return '';
      if (bestCaptures.some((c) => c.type === 'kale')) {
        return `${bestNotation} captured the enemy Castle immediately.`;
      }
      if (bestCaptures.length > 0) {
        const bestEx = evaluateExchangeNet(boardBefore, bestMove);
        if (bestEx.netCentipawns >= 100) {
          return `${bestNotation} won material (+${Math.round(bestEx.netCentipawns / 100)} pts).`;
        }
        return `${bestNotation} captured the ${PIECE_NAME_EN[bestCaptures[0].type]}.`;
      }
      if (bestMove.promotion) {
        return `${bestNotation} promoted to a ${PIECE_NAME_EN[bestMove.promotion]}.`;
      }
      if (bestMove.isCastling) {
        return `${bestNotation} tucked the Castle safely away.`;
      }
      if (bestGivesCastleThreat) {
        return `${bestNotation} created strong pressure against the enemy Castle.`;
      }
      return `${bestNotation} kept stronger piece coordination.`;
    };

    const describeBestTr = () => {
      if (!bestMove || !bestNotation) return '';
      if (bestCaptures.some((c) => c.type === 'kale')) {
        return `${bestNotation} ile rakip Kale hemen düşürülebilirdi.`;
      }
      if (bestCaptures.length > 0) {
        const bestEx = evaluateExchangeNet(boardBefore, bestMove);
        if (bestEx.netCentipawns >= 100) {
          return `${bestNotation} ile +${Math.round(bestEx.netCentipawns / 100)} puan taş kazancı vardı.`;
        }
        return `${bestNotation} ile ${PIECE_NAME_TR[bestCaptures[0].type]} alınabilirdi.`;
      }
      if (bestMove.promotion) {
        return `${bestNotation} ile ${PIECE_NAME_TR[bestMove.promotion]} terfisi alınıyordu.`;
      }
      if (bestMove.isCastling) {
        return `${bestNotation} ile rok atılıp Kale güvene alınabilirdi.`;
      }
      if (bestGivesCastleThreat) {
        return `${bestNotation} ile rakip Kaleye güçlü baskı kurulabilirdi.`;
      }
      return `${bestNotation} taş uyumu ve merkez kontrolü açısından daha güçlüydü.`;
    };

    // Generate rich contextual explanations
    let tacticalNote = '';
    let tacticalNoteTr = '';

    if (classification === 'brilliant') {
      const targetNamesEn = forkInfo.targets.map((t) => PIECE_NAME_EN[t.type]).join(' & ');
      const targetNamesTr = forkInfo.targets.map((t) => PIECE_NAME_TR[t.type]).join(' ve ');
      const winNameEn = sacInfo.winTarget ? PIECE_NAME_EN[sacInfo.winTarget.type] : 'material';
      const winNameTr = sacInfo.winTarget ? PIECE_NAME_TR[sacInfo.winTarget.type] : 'materyal';

      const forkSafetyEn = forkInfo.captureLosesCastle
        ? 'If the opponent captures the forking piece, their Castle falls immediately.'
        : forkInfo.captureLosesGame
          ? 'Capturing the forking piece loses the game decisively.'
          : 'The forking piece cannot be captured.';
      const forkSafetyTr = forkInfo.captureLosesCastle
        ? 'Rakip çatal atan taşı alırsa Kalesi anında düşer.'
        : forkInfo.captureLosesGame
          ? 'Rakip çatal atan taşı alırsa büyük kayıpla maçı kaybeder.'
          : 'Çatal atan taş alınamaz durumda.';

      if (isWinningFork && isBrilliantSacrifice) {
        tacticalNote = `Brilliant (!!) sacrifice & fork! Threatens ${targetNamesEn} simultaneously. ${forkSafetyEn}`;
        tacticalNoteTr = `Mükemmel Feda ve Çatal (!!)! Aynı anda ${targetNamesTr} taşlarını tehdit ediyor. ${forkSafetyTr}`;
      } else if (isWinningFork) {
        tacticalNote = forkInfo.isDoubleAttack
          ? `Brilliant (!!) double attack! Threatens ${targetNamesEn} at the same time — the opponent cannot save both. ${forkSafetyEn}`
          : `Brilliant (!!) fork! The ${PIECE_NAME_EN[record.move.piece.type]} threatens ${targetNamesEn} simultaneously. ${forkSafetyEn}`;
        tacticalNoteTr = forkInfo.isDoubleAttack
          ? `Mükemmel Çifte Tehdit (!!)! Aynı anda ${targetNamesTr} taşlarını hedef aldı — rakip ikisini birden kurtaramaz. ${forkSafetyTr}`
          : `Mükemmel Çatal (!!)! ${PIECE_NAME_TR[record.move.piece.type]} aynı anda ${targetNamesTr} taşlarını tehdit ediyor. ${forkSafetyTr}`;
      } else if (sacInfo.kind === 'castle_sacrifice') {
        tacticalNote = `Brilliant (!!) deflection sacrifice! If the opponent captures the ${PIECE_NAME_EN[record.move.piece.type]}, their Castle falls immediately.`;
        tacticalNoteTr = `Mükemmel Saptırma Fedası (!!)! Rakip ${PIECE_NAME_TR[record.move.piece.type]} taşını alırsa Kalesi anında düşer, almazsa savunması çöker.`;
      } else if (sacInfo.kind === 'deflection') {
        tacticalNote = `Brilliant (!!) deflection sacrifice! Luring the defender away by offering the ${PIECE_NAME_EN[record.move.piece.type]} wins the ${winNameEn}.`;
        tacticalNoteTr = `Mükemmel Saptırma Fedası (!!)! ${PIECE_NAME_TR[record.move.piece.type]} taşıyla rakip savunmacıyı uzaklaştırıp ${winNameTr} taşını düşüren keskin hamle.`;
      } else if (sacInfo.kind === 'promotion_sacrifice') {
        tacticalNote = `Brilliant (!!) promotion sacrifice! Offering the ${PIECE_NAME_EN[record.move.piece.type]} opens a winning promotion into a ${winNameEn}.`;
        tacticalNoteTr = `Mükemmel Terfi Fedası (!!)! ${PIECE_NAME_TR[record.move.piece.type]} fedasıyla ${winNameTr} terfisinin önünü açan mantıklı hamle.`;
      } else if (sacInfo.kind === 'fork_sacrifice') {
        tacticalNote = `Brilliant (!!) sacrifice setup! If the opponent captures the ${PIECE_NAME_EN[record.move.piece.type]}, you strike back with a winning fork.`;
        tacticalNoteTr = `Mükemmel Çatal Fedası (!!)! Rakip ${PIECE_NAME_TR[record.move.piece.type]} taşını alırsa kazançlı bir çatalla karşılık veriliyor.`;
      } else if (sacInfo.kind === 'castle_attack_sacrifice') {
        tacticalNote = `Brilliant (!!) attacking sacrifice! Offering the ${PIECE_NAME_EN[record.move.piece.type]} breaks open the enemy Castle's defenses.`;
        tacticalNoteTr = `Mükemmel Kale Baskısı Fedası (!!)! ${PIECE_NAME_TR[record.move.piece.type]} fedasıyla rakip Kalenin savunmasını açıp doğrudan tehdit kuruyor.`;
      } else if (record.move.promotion && exchange.netCentipawns <= -100) {
        tacticalNote = `Brilliant (!!) promotion sacrifice! Giving up the ${PIECE_NAME_EN[record.move.piece.type]} secures a decisive ${PIECE_NAME_EN[record.move.promotion]} promotion.`;
        tacticalNoteTr = `Mükemmel Terfi Fedası (!!)! ${PIECE_NAME_TR[record.move.promotion]} terfisi uğruna yapılan mantıklı ve kazançlı feda.`;
      } else {
        tacticalNote = `Brilliant (!!) sacrifice! Offering the ${PIECE_NAME_EN[record.move.piece.type]} (${movedPts}) creates decisive tactical compensation.`;
        tacticalNoteTr = `Mükemmel Feda (!!)! ${movedPts} puanlık ${PIECE_NAME_TR[record.move.piece.type]} fedasının arkasında güçlü taktik ve pozisyonel kazanç var.`;
      }
    } else if (classification === 'great') {
      if (wasOwnCastleThreatenedBefore && !isOwnCastleThreatened) {
        tacticalNote = 'Great move (!)! The only defense that neutralizes the Castle threat.';
        tacticalNoteTr = 'Harika Hamle (!)! Kale tehdidini savuşturan tek doğru savunmayı buldu.';
      } else {
        tacticalNote = 'Great move (!)! The only continuation that maintains full control.';
        tacticalNoteTr = 'Harika Hamle (!)! Pozisyondaki tek güçlü devam yolunu buldu.';
      }
    } else if (classification === 'book') {
      tacticalNote = `Opening book line: ${bookOpening || 'Standard theory'}.`;
      tacticalNoteTr = `Kitap Hamlesi (📖): ${bookOpening || 'Teorik açılış devam yolu'}.`;
    } else if (classification === 'best') {
      if (winsByCapturingEnemyCastle) {
        tacticalNote = 'Decisive strike (⭐)! Captured the enemy Castle.';
        tacticalNoteTr = 'Belirleyici vuruş (⭐)! Rakip Kaleyi düşürdü.';
      } else if (wasOwnCastleThreatenedBefore && !isOwnCastleThreatened) {
        tacticalNote = 'Best defense (⭐): rescues the Castle from attack cleanly.';
        tacticalNoteTr = 'En İyi Savunma (⭐): Kaleyi saldırı altından başarıyla kurtardı.';
      } else if (capturedPiece && exchange.opponentCanRecapture && exchange.netCentipawns === 0) {
        tacticalNote = `Equal trade (⭐): trades ${PIECE_NAME_EN[record.move.piece.type]} (${movedPts}) for ${PIECE_NAME_EN[capturedPiece.type]} (${capturedPts}).`;
        tacticalNoteTr = `Eşit Takas (⭐): ${movedPts} puanlık ${PIECE_NAME_TR[record.move.piece.type]} ile ${capturedPts} puanlık ${PIECE_NAME_TR[capturedPiece.type]} değişimi.`;
      } else if (capturedPiece && exchange.netCentipawns >= 100) {
        tacticalNote = exchange.opponentCanRecapture
          ? `Winning trade (⭐, +${netTradePts} pts): ${PIECE_NAME_EN[record.move.piece.type]} (${movedPts}) wins ${PIECE_NAME_EN[capturedPiece.type]} (${capturedPts}).`
          : `Clean capture (⭐, +${capturedPts} pts): wins the undefended ${PIECE_NAME_EN[capturedPiece.type]}.`;
        tacticalNoteTr = exchange.opponentCanRecapture
          ? `Kazançlı Takas (⭐, +${netTradePts} puan): ${movedPts} puanlık ${PIECE_NAME_TR[record.move.piece.type]} ile ${capturedPts} puanlık ${PIECE_NAME_TR[capturedPiece.type]} aldı.`
          : `Temiz Kazanç (⭐, +${capturedPts} puan): Korumasız ${PIECE_NAME_TR[capturedPiece.type]} taşını aldı.`;
      } else if (capturedPiece) {
        tacticalNote = `Best move (⭐): captures ${PIECE_NAME_EN[capturedPiece.type]} cleanly.`;
        tacticalNoteTr = `En İyi Hamle (⭐): ${PIECE_NAME_TR[capturedPiece.type]} taşını en verimli şekilde aldı.`;
      } else if (record.move.promotion) {
        tacticalNote = `Best move (⭐): promotes to ${PIECE_NAME_EN[record.move.promotion]}.`;
        tacticalNoteTr = `En İyi Hamle (⭐): ${PIECE_NAME_TR[record.move.promotion]} terfisi ile büyük güç kazandı.`;
      } else if (record.move.isCastling) {
        tacticalNote = 'Best move (⭐): castles to shield the Castle and activate the Gunner.';
        tacticalNoteTr = 'En İyi Hamle (⭐): Rok ile Kaleyi güvene alıp Topçuyu oyuna soktu.';
      } else if (isEnemyCastleThreatened) {
        tacticalNote = 'Best move (⭐): pressures the enemy Castle directly.';
        tacticalNoteTr = 'En İyi Hamle (⭐): Rakip Kaleye doğrudan baskı kurdu.';
      } else {
        tacticalNote = 'Best engine move (⭐): improves piece activity and board control.';
        tacticalNoteTr = 'En İyi Hamle (⭐): Taş etkinliğini ve tahta kontrolünü en iyi şekilde artırdı.';
      }
    } else if (classification === 'good') {
      if (capturedPiece && exchange.opponentCanRecapture && exchange.netCentipawns === 0) {
        tacticalNote = `Equal trade (👍): ${PIECE_NAME_EN[record.move.piece.type]} (${movedPts}) for ${PIECE_NAME_EN[capturedPiece.type]} (${capturedPts}).`;
        tacticalNoteTr = `Eşit Takas (👍): ${movedPts} puanlık ${PIECE_NAME_TR[record.move.piece.type]} ile ${capturedPts} puanlık ${PIECE_NAME_TR[capturedPiece.type]} değişimi.`;
      } else if (capturedPiece && exchange.netCentipawns >= 100) {
        tacticalNote = `Winning trade (👍, +${netTradePts} pts): gains material with ${PIECE_NAME_EN[capturedPiece.type]}.`;
        tacticalNoteTr = `Kazançlı Takas (👍, +${netTradePts} puan): ${PIECE_NAME_TR[capturedPiece.type]} alarak materyal öne geçti.`;
      } else {
        tacticalNote = `Good move (👍) (${(cpLoss / 100).toFixed(1)} Scout diff). Solid continuation.`;
        tacticalNoteTr = `İyi Hamle (👍): Sağlam devam yolu (${(cpLoss / 100).toFixed(1)} Piyon farkı).`;
      }
    } else if (classification === 'inaccuracy') {
      if (isLosingCaptureTrade && capturedPiece) {
        tacticalNote = `Losing trade (?!): ${PIECE_NAME_EN[record.move.piece.type]} (${movedPts}) took defended ${PIECE_NAME_EN[capturedPiece.type]} (${capturedPts}) (${netTradePts} pts). ${describeBestEn()}`;
        tacticalNoteTr = `Kötü Takas (?!): ${movedPts} puanlık ${PIECE_NAME_TR[record.move.piece.type]} ile korumalı ${capturedPts} puanlık ${PIECE_NAME_TR[capturedPiece.type]} aldı (${netTradePts} puan). ${describeBestTr()}`;
      } else {
        tacticalNote = `Inaccuracy (?!) (-${(cpLoss / 100).toFixed(1)}). ${describeBestEn()}`;
        tacticalNoteTr = `Küçük Hata (?!) (-${(cpLoss / 100).toFixed(1)}). ${describeBestTr()}`;
      }
    } else if (classification === 'miss') {
      tacticalNote = `Missed win (×)! ${describeBestEn()}`;
      tacticalNoteTr = `Kaçırılan Fırsat (×)! ${describeBestTr()}`;
    } else if (classification === 'mistake') {
      if (isOwnCastleThreatened && safeCastleMoves.length === 0) {
        tacticalNote = 'Castle trapped (?): no move prevents the opponent from capturing the Castle.';
        tacticalNoteTr = 'Kale sıkıştı (?): Rakibin Kaleyi almasını engelleyecek savunma kalmadı.';
      } else if (isLosingCaptureTrade && capturedPiece) {
        tacticalNote = `Bad trade (?): ${PIECE_NAME_EN[record.move.piece.type]} (${movedPts}) took defended ${PIECE_NAME_EN[capturedPiece.type]} (${capturedPts}) (${netTradePts} pts). ${describeBestEn()}`;
        tacticalNoteTr = `Kötü Takas (?): ${movedPts} puanlık ${PIECE_NAME_TR[record.move.piece.type]} ile korumalı ${capturedPts} puanlık ${PIECE_NAME_TR[capturedPiece.type]} aldı (${netTradePts} puan kayıp). ${describeBestTr()}`;
      } else if (hangingPieceAfter) {
        tacticalNote = `Mistake (?) (-${(cpLoss / 100).toFixed(1)}): leaves the ${PIECE_NAME_EN[hangingPieceAfter.type]} exposed. ${describeBestEn()}`;
        tacticalNoteTr = `Hata (?) (-${(cpLoss / 100).toFixed(1)}): ${PIECE_NAME_TR[hangingPieceAfter.type]} taşını tehlike altında bıraktı. ${describeBestTr()}`;
      } else {
        tacticalNote = `Mistake (?) (-${(cpLoss / 100).toFixed(1)}). ${describeBestEn()}`;
        tacticalNoteTr = `Hata (?) (-${(cpLoss / 100).toFixed(1)}). ${describeBestTr()}`;
      }
    } else {
      // Blunder
      if (isOwnCastleThreatened) {
        tacticalNote = wasOwnCastleThreatenedBefore
          ? `Blunder (??)! Failed to save the Castle while it was under attack. ${describeBestEn()}`
          : `Blunder (??)! Left own Castle vulnerable to attack. ${describeBestEn()}`;
        tacticalNoteTr = wasOwnCastleThreatenedBefore
          ? `Büyük Hata (??)! Kale saldırı altındayken kurtarmadı! ${describeBestTr()}`
          : `Büyük Hata (??)! Kendi Kalesini saldırıya açık bıraktı! ${describeBestTr()}`;
      } else if (isLosingCaptureTrade && capturedPiece) {
        tacticalNote = `Terrible trade (??)! ${PIECE_NAME_EN[record.move.piece.type]} (${movedPts}) took defended ${PIECE_NAME_EN[capturedPiece.type]} (${capturedPts}) (${netTradePts} pts). ${describeBestEn()}`;
        tacticalNoteTr = `Çok Kötü Takas (??)! ${movedPts} puanlık ${PIECE_NAME_TR[record.move.piece.type]} ile korumalı ${capturedPts} puanlık ${PIECE_NAME_TR[capturedPiece.type]} aldı (${netTradePts} puan kayıp). ${describeBestTr()}`;
      } else if (hangingPieceAfter) {
        tacticalNote = `Blunder (??) (-${(cpLoss / 100).toFixed(1)}): hangs the ${PIECE_NAME_EN[hangingPieceAfter.type]}. ${describeBestEn()}`;
        tacticalNoteTr = `Büyük Hata (??) (-${(cpLoss / 100).toFixed(1)}): ${PIECE_NAME_TR[hangingPieceAfter.type]} taşını boşta bıraktı! ${describeBestTr()}`;
      } else {
        tacticalNote = `Blunder (??) (-${(cpLoss / 100).toFixed(1)}). ${describeBestEn()}`;
        tacticalNoteTr = `Büyük Hata (??) (-${(cpLoss / 100).toFixed(1)}). ${describeBestTr()}`;
      }
    }

    counts[side][classification] += 1;
    if (classification !== 'book') {
      if (side === 'light') lightLosses.push(cpLoss);
      else darkLosses.push(cpLoss);
    } else {
      if (side === 'light') lightLosses.push(0);
      else darkLosses.push(0);
    }

    const topCandidates = analysis.topCandidates.map((cand) => {
      if (moveSignature(cand.move) === playedKey) {
        return { ...cand, classification };
      }
      return cand;
    });

    const evalBeforeLight = clampEval(bestScoreForMover * sign);
    const evalAfterLight = clampEval(playedScoreForMover * sign);

    plies.push({
      plyIndex: i,
      side,
      move: record.move,
      notation: record.notation,
      boardBefore,
      boardAfter: record.boardAfter,
      capturedByLight: record.capturedByLight,
      capturedByDark: record.capturedByDark,
      evalBeforeLight,
      evalAfterLight,
      cpLoss,
      bestMove: effectiveBestMove,
      bestMoveNotation: bestNotation,
      classification,
      openingName: bookOpening,
      tacticalNote,
      tacticalNoteTr,
      topCandidates,
    });

    boardBefore = record.boardAfter;
    onProgress?.(i + 1, history.length);

    if (i % 2 === 1) {
      await yieldFrame();
    }
  }

  return {
    plies,
    openingName: matchedOpeningName,
    whiteAccuracy: computeAccuracy(lightLosses),
    blackAccuracy: computeAccuracy(darkLosses),
    counts,
  };
}
