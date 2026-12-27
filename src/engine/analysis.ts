import {
  AnalyzedPly,
  CompactMove,
  MatchAnalysisSummary,
  Move,
  MoveClassification,
  MoveRecord,
  OpeningDefinition,
  Piece,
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
  isCancelled?: () => boolean
): Promise<MatchAnalysisSummary | null> {
  const { plyOpeningNames, matchedOpeningName } = classifyOpeningPlies(history, openings);
  const plies: AnalyzedPly[] = [];
  const counts: Record<Side, Record<MoveClassification, number>> = {
    light: createEmptyCounts(),
    dark: createEmptyCounts(),
  };
  const lightLosses: number[] = [];
  const darkLosses: number[] = [];

  let boardBefore = createInitialBoard();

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

    // Genuine Sacrifice (!!) check:
    // Moved piece (>= 2 pts) lands on a square where the opponent can win material,
    // yet the engine proves it is essentially top-engine accurate (cpLoss <= 10) AND holds/wins a clear advantage (+140+).
    const wasSacrifice =
      !bookOpening &&
      !isOwnCastleThreatened &&
      !isRoutineRecapture &&
      record.move.piece.type !== 'kale' &&
      exchange.movedValue >= 200 &&
      exchange.opponentCanRecapture &&
      exchange.netCentipawns <= -100 &&
      cpLoss <= 10 &&
      playedScoreForMover >= 140 &&
      (onlyMoveGap >= 45 || isEnemyCastleThreatened || !!record.move.promotion) &&
      effectiveBestMove !== null;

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
      tacticalNote = `Brilliant (!!) sacrifice! Offering the ${PIECE_NAME_EN[record.move.piece.type]} (${movedPts}) opens decisive tactical play.`;
      tacticalNoteTr = `Mükemmel Feda (!!)! ${movedPts} puanlık ${PIECE_NAME_TR[record.move.piece.type]} fedasıyla rakibin savunmasını kıran keskin hamle.`;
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
