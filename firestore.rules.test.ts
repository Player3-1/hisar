import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { sanitizeOpeningPayload } from './src/utils/openingValidation';
import { TACTICAL_PUZZLES, getPuzzleDifficulty } from './src/engine/puzzles';
import {
  PIECE_VALUES,
  applyMove,
  createInitialBoard,
  findKale,
  findMatchingOpening,
  formatMoveNotation,
  getAllLegalMoves,
  getMoveCapturedPieces,
  getMovesForPiece,
  getOpeningMatchDetails,
} from './src/engine/rules';
import {
  analyzePositionForSide,
  computeRankedEloDelta,
  evaluateExchangeNet,
  getMinAttackerValue,
  isSquareAttackedBy,
  rollRankedOpponent,
} from './src/engine/bot';
import { getStepOptions } from './src/engine/openings';
import { analyzeGameAsync, classifyOpeningPlies, reconstructMatchHistory } from './src/engine/analysis';
import { OpeningDefinition } from './src/types/game';
import { withPlayerProofLock } from './src/services/proofQueue';

// Phase 0 / Dirty Dozen Verification Suite
const rulesText = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');

// 1. Rules baseline & Opening invariants (including variants)
assert.ok(rulesText.includes("rules_version = '2';"), 'Must declare rules_version 2');
assert.ok(
  rulesText.includes('match /{document=**} {\n      allow read, write: if false;'),
  'Must start with global default-deny safety net'
);
assert.ok(
  rulesText.includes("request.auth.token.email.lower() == 'derinizlesin@gmail.com'") &&
    rulesText.includes("'email' in request.auth.token") &&
    rulesText.includes("'email_verified' in request.auth.token") &&
    rulesText.includes("wkEbc1WDn5PdYrRL07OvOUCO7A42") &&
    rulesText.includes('request.auth.token.email_verified == true'),
  'Bootstrapped admin must strictly check verified email or admin uid'
);
assert.ok(
  rulesText.includes('incoming().createdBy == request.auth.uid') &&
    rulesText.includes('incoming().createdAt == request.time'),
  'Create must enforce ownership and server timestamp'
);
assert.ok(
  rulesText.includes('incoming().createdBy == existing().createdBy') &&
    rulesText.includes('incoming().createdAt == existing().createdAt'),
  'Update must preserve immutable fields'
);
assert.ok(
  rulesText.includes('function isValidOpeningVariant(variant)') &&
    rulesText.includes("data.keys().hasOnly(['name', 'steps', 'variants', 'createdBy', 'createdAt'])"),
  'Openings rules must validate branched variants'
);
assert.ok(
  rulesText.includes('allow list: if false;') &&
    rulesText.includes('allow create, update, delete: if false;'),
  'Admins collection must block client writes and listing'
);

// 2. Player Accounts, Secrets, Verifiers, AFK Bans, Self Elo Reset & Elo Bounds
assert.ok(
  rulesText.includes('match /players/{usernameKey}') &&
    rulesText.includes('incoming().elo == 0') &&
    rulesText.includes('incoming().banned == false') &&
    rulesText.includes("incoming().banReason == ''") &&
    rulesText.includes('data.elo >= 0') &&
    rulesText.includes('incoming().elo >= existing().elo - 60') &&
    rulesText.includes('incoming().elo <= existing().elo + 60') &&
    rulesText.includes('incoming().wins == 0') &&
    rulesText.includes('incoming().banned == existing().banned') &&
    rulesText.includes("!('banned' in existing()) || existing().banned == false || incoming().banned == true") &&
    rulesText.includes('isVerifiedUser()\n            && isAdmin()'),
  'Players collection must start at Elo 0, allow self-reset to 0 via playerProofs, prevent self-unban, allow admin moderation, and cap Elo delta per match'
);
assert.ok(
  rulesText.includes('match /playerSecrets/{usernameKey}') &&
    rulesText.includes('allow read, update, delete: if false;'),
  'playerSecrets must deny all reads, updates, and deletes'
);
assert.ok(
  rulesText.includes('match /playerVerify/{token}') &&
    rulesText.includes("token.matches('^[a-z0-9_]{3,24}--[a-f0-9]{64}$')") &&
    rulesText.includes('allow list, write: if false;'),
  'playerVerify must allow strict single-token verification only'
);
assert.ok(
  rulesText.includes('match /playerProofs/{usernameKey}') &&
    rulesText.includes('getAfter(/databases/$(database)/documents/playerProofs/$(usernameKey))'),
  'Player updates must require atomic playerProofs verification'
);
assert.ok(
  rulesText.includes('match /matches/{matchId}') &&
    rulesText.includes('isValidMatch(incoming())') &&
    rulesText.includes('incoming().createdAt == request.time') &&
    rulesText.includes('getAfter(/databases/$(database)/documents/playerProofs/$(incoming().ownerKey))') &&
    rulesText.includes('allow update, delete: if false;'),
  'Matches collection must enforce schema, atomic playerProofs, server timestamp, and immutability'
);

// 3. Client defensive payload bounds (blueprint synchronization + variants)
assert.throws(
  () => sanitizeOpeningPayload('A', [{ kind: 'any' }]),
  /at least 2 characters/
);
assert.throws(
  () => sanitizeOpeningPayload('Castle Opening', []),
  /At least 1 move|Add at least 1/
);

const sanitized = sanitizeOpeningPayload(
  'X'.repeat(120),
  [
    {
      kind: 'move',
      notation: '  Sd2-d3  ',
      from: { row: -1, col: 3 },
      to: { row: 9, col: 3 },
      options: [{ notation: 'Sd2-d3', from: { row: 5, col: 3 }, to: { row: 4, col: 3 } }],
    },
    {
      kind: 'any',
    },
  ],
  [
    {
      steps: [
        {
          kind: 'move',
          notation: 'Gd2-d3',
          from: { row: 5, col: 3 },
          to: { row: 4, col: 3 },
          options: [{ notation: 'Gd2-d3', from: { row: 5, col: 3 }, to: { row: 4, col: 3 } }],
        },
        {
          kind: 'move',
          notation: 'Gd6-d5',
          from: { row: 1, col: 3 },
          to: { row: 2, col: 3 },
          options: [{ notation: 'Gd6-d5', from: { row: 1, col: 3 }, to: { row: 2, col: 3 } }],
        },
      ],
    },
  ]
);

assert.equal(sanitized.name.length, 80, 'Opening name must truncate to maxLength 80');
assert.equal(sanitized.steps.length, 2);
assert.equal('sampleNotation' in sanitized.steps[1], false, 'Must omit undefined optional keys');
assert.equal(sanitized.variants?.length, 1, 'Sanitized variants should be preserved');
assert.equal(sanitized.variants?.[0].steps.length, 2);

// 3b. Verify Scout diagonal capture advances onto the captured square & promotes on back rank
{
  const testBoard = Array.from({ length: 7 }, () => Array(7).fill(null));
  testBoard[3][3] = { type: 'oncu', side: 'light' };
  testBoard[2][4] = { type: 'kama', side: 'dark' };
  const diagCap = getMovesForPiece(testBoard, { row: 3, col: 3 }, true).find(
    (m) => m.to.row === 2 && m.to.col === 4
  );
  assert.ok(diagCap, 'Light Scout should be able to capture diagonally forward');
  const afterDiagCap = applyMove(testBoard, diagCap!);
  assert.equal(afterDiagCap[3][3], null, 'Scout origin square must be vacated after diagonal capture');
  assert.equal(afterDiagCap[2][4]?.type, 'oncu', 'Scout must advance onto the captured diagonal square');
  assert.equal(afterDiagCap[2][4]?.side, 'light');

  const promoBoard = Array.from({ length: 7 }, () => Array(7).fill(null));
  promoBoard[1][2] = { type: 'oncu', side: 'light' };
  promoBoard[0][3] = { type: 'topcu', side: 'dark' };
  const promoMoves = getMovesForPiece(promoBoard, { row: 1, col: 2 }, true).filter(
    (m) => m.to.row === 0 && m.to.col === 3
  );
  assert.equal(promoMoves.length, 1, 'Light Scout capturing onto back rank must promote exclusively to Sqoot');
  assert.equal(promoMoves[0].promotion, 'sqoot', 'Scout back-rank promotion must be sqoot');
  const afterPromoCap = applyMove(promoBoard, promoMoves[0]);
  assert.equal(afterPromoCap[1][2], null, 'Origin square must be vacated after diagonal promotion capture');
  assert.equal(afterPromoCap[0][3]?.type, 'sqoot', 'Scout must promote to Sqoot on back rank after diagonal capture');
}

// 3c. Verify Gunner non-jumping orthogonal movement (1-3 steps) & capture on land
{
  const testBoard = Array.from({ length: 7 }, () => Array(7).fill(null));
  testBoard[4][3] = { type: 'topcu', side: 'light', id: 'l-topcu' };
  testBoard[2][3] = { type: 'oncu', side: 'dark', id: 'd-oncu' }; // Enemy at (2,3) blocking up
  testBoard[4][5] = { type: 'muhafiz', side: 'light', id: 'l-guard' }; // Friendly at (4,5)

  const gMoves = getMovesForPiece(testBoard, { row: 4, col: 3 }, true);
  assert.ok(gMoves.some((m) => m.to.row === 3 && m.to.col === 3));
  const capMove = gMoves.find((m) => m.to.row === 2 && m.to.col === 3);
  assert.ok(capMove, 'Gunner should capture enemy piece at (2,3)');
  assert.equal(capMove!.captured?.type, 'oncu');
  assert.equal(
    gMoves.some((m) => m.to.row <= 1 && m.to.col === 3),
    false,
    'Gunner must not jump over pieces along its path'
  );

  const afterCap = applyMove(testBoard, capMove!);
  assert.equal(afterCap[2][3]?.type, 'topcu');
  assert.equal(afterCap[4][3], null);
}

// 3d. Verify Castle-Gunner Castling (Rock)
{
  const castlingBoard = createInitialBoard();
  castlingBoard[6][4] = null;
  castlingBoard[6][5] = null;

  const castleMoves = getMovesForPiece(castlingBoard, { row: 6, col: 3 }, true, []);
  const kingsideCastling = castleMoves.find((m) => m.isCastling && m.castlingSide === 'king');
  assert.ok(kingsideCastling, 'Castle should be able to kingside castle with Gunner');

  const afterCastling = applyMove(castlingBoard, kingsideCastling!);
  assert.equal(afterCastling[6][5]?.type, 'kale', 'Castle must move to col 5');
  assert.equal(afterCastling[6][4]?.type, 'topcu', 'Gunner must move to col 4');
  assert.equal(afterCastling[6][3], null, 'Castle start square must be empty');
  assert.equal(afterCastling[6][6], null, 'Gunner start square must be empty');
}

// 4. Verify all 40 Tactical Puzzles are 100% legal, strictly forced, and end with opponent Castle captured
assert.equal(TACTICAL_PUZZLES.length, 40, 'Expected 40 tactical puzzles');
const diffCounts = { easy: 0, medium: 0, hard: 0, master: 0 };
const deflectionTrapIds = new Set(['pz-26-kama-deflection-shield', 'pz-29-black-kama-deflection']);
const winIn1Moves = (b: (typeof TACTICAL_PUZZLES)[number]['board'], s: 'light' | 'dark') =>
  getAllLegalMoves(b, s, false).filter((m) =>
    (m.captured?.type === 'kale') || (m.capturedCoords && m.capturedCoords.some((c) => b[c.row]?.[c.col]?.type === 'kale'))
  );

for (const pz of TACTICAL_PUZZLES) {
  diffCounts[getPuzzleDifficulty(pz)]++;
  let board = pz.board.map((r) => r.map((c) => (c ? { ...c } : null)));
  const oppSide = pz.playerSide === 'light' ? 'dark' : 'light';

  for (let i = 0; i < pz.solution.length; i++) {
    const step = pz.solution[i];
    const isFinal = i === pz.solution.length - 1;
    if (!isFinal) {
      assert.equal(
        winIn1Moves(board, pz.playerSide).length,
        0,
        `Puzzle ${pz.id} step ${i + 1} must NOT skip an immediate Castle-in-1 win`
      );
    }

    const legalMoves = getMovesForPiece(board, step.from, true);
    const matchingMove = legalMoves.find(
      (m) =>
        m.to.row === step.to.row &&
        m.to.col === step.to.col &&
        (!step.promotion || m.promotion === step.promotion)
    );
    assert.ok(
      matchingMove,
      `Puzzle ${pz.id} step ${i + 1} (${step.from.row},${step.from.col} -> ${step.to.row},${step.to.col}) must be legal`
    );

    board = applyMove(board, matchingMove);

    if (!isFinal) {
      assert.equal(
        winIn1Moves(board, oppSide).length,
        0,
        `Puzzle ${pz.id} step ${i + 1} must NOT allow opponent to capture player Castle`
      );
    }

    if (step.reply) {
      const oppAll = getAllLegalMoves(board, oppSide, false);
      const matchingReply = oppAll.find(
        (m) =>
          m.from.row === step.reply!.from.row &&
          m.from.col === step.reply!.from.col &&
          m.to.row === step.reply!.to.row &&
          m.to.col === step.reply!.to.col
      );
      assert.ok(
        matchingReply,
        `Puzzle ${pz.id} reply ${i + 1} (${step.reply.from.row},${step.reply.from.col} -> ${step.reply.to.row},${step.reply.to.col}) must be legal`
      );

      if (!deflectionTrapIds.has(pz.id)) {
        const rem = pz.solution.length - 1 - i;
        if (rem === 1) {
          const escapes = oppAll.filter((om) => winIn1Moves(applyMove(board, om), pz.playerSide).length === 0);
          assert.equal(
            escapes.length,
            0,
            `Puzzle ${pz.id} step ${i + 1} allows ${escapes.length} escape(s) from Castle-in-1`
          );
        } else if (rem === 2) {
          const escapes = oppAll.filter((om) => {
            const ao = applyMove(board, om);
            if (winIn1Moves(ao, pz.playerSide).length > 0) return false;
            return !getAllLegalMoves(ao, pz.playerSide, false).some((pm2) => {
              const ap2 = applyMove(ao, pm2);
              if (winIn1Moves(ap2, oppSide).length > 0) return false;
              const or2 = getAllLegalMoves(ap2, oppSide, false);
              return or2.length > 0 && or2.every((o2) => winIn1Moves(applyMove(ap2, o2), pz.playerSide).length > 0);
            });
          });
          assert.equal(
            escapes.length,
            0,
            `Puzzle ${pz.id} step ${i + 1} allows ${escapes.length} escape(s) from forced Castle-in-2`
          );
        }
      }

      board = applyMove(board, matchingReply);
    }
  }

  assert.equal(
    findKale(board, oppSide),
    null,
    `Puzzle ${pz.id} must capture the opponent Castle upon completion`
  );
}

// 5. Verify Ranked Matchmaking Odds (86% -10/+20, 7% +50, 7% -50) & Elo Rewards
const baseElo = 1000;
let nearCount = 0;
let plus50Count = 0;
let minus50Count = 0;
const trials = 6000;
for (let i = 0; i < trials; i++) {
  const opp = rollRankedOpponent(baseElo);
  const diff = opp.elo - baseElo;
  if (diff === -10 || diff === 20) nearCount++;
  else if (diff === 50) plus50Count++;
  else if (diff === -50) minus50Count++;
  else assert.fail(`Unexpected Ranked Elo diff: ${diff}`);
}
assert.ok(nearCount / trials > 0.82 && nearCount / trials < 0.90, 'Expected ~86% for -10/+20');
assert.ok(plus50Count / trials > 0.045 && plus50Count / trials < 0.095, 'Expected ~7% for +50');
assert.ok(minus50Count / trials > 0.045 && minus50Count / trials < 0.095, 'Expected ~7% for -50');

for (let i = 0; i < 100; i++) {
  const zeroOpp = rollRankedOpponent(0);
  assert.ok([0, 20, 50].includes(zeroOpp.elo), `0-Elo opponent must clamp cleanly, got ${zeroOpp.elo}`);
  const gain = computeRankedEloDelta(1000, 1020, 'win');
  assert.ok(gain >= 17 && gain <= 24, `Expected +17..+24 vs +20 opponent, got ${gain}`);
}

// 6. Verify Admin Opening Branches (Main Line + Variant Lines) & Match Review Classification
const adminOpeningWithBranches: OpeningDefinition = {
  id: 'admin-branched-test',
  name: 'Admin Branched System',
  createdAt: '2026-01-01T00:00:00.000Z',
  steps: [
    {
      kind: 'move',
      notation: 'Gd2-d3',
      from: { row: 5, col: 3 },
      to: { row: 4, col: 3 },
      options: [
        { notation: 'Gd2-d3', from: { row: 5, col: 3 }, to: { row: 4, col: 3 } },
        { notation: 'Sc2-c3', from: { row: 5, col: 2 }, to: { row: 4, col: 2 } },
      ],
    },
    {
      kind: 'move',
      notation: 'Gd6-d5',
      from: { row: 1, col: 3 },
      to: { row: 2, col: 3 },
      options: [{ notation: 'Gd6-d5', from: { row: 1, col: 3 }, to: { row: 2, col: 3 } }],
    },
  ],
  variants: [
    {
      steps: [
        {
          kind: 'move',
          notation: 'Sc2-c3',
          from: { row: 5, col: 2 },
          to: { row: 4, col: 2 },
          options: [{ notation: 'Sc2-c3', from: { row: 5, col: 2 }, to: { row: 4, col: 2 } }],
        },
        {
          kind: 'any',
        },
        {
          kind: 'move',
          notation: 'Kb1-d3',
          from: { row: 6, col: 1 },
          to: { row: 4, col: 3 },
          options: [{ notation: 'Kb1-d3', from: { row: 6, col: 1 }, to: { row: 4, col: 3 } }],
        },
      ],
    },
  ],
};

{
  // Play out the variant branch (Sc2-c3 -> bot reply -> Kb1-d3) and confirm recognition
  let board = createInitialBoard();
  const branchLine = adminOpeningWithBranches.variants![0].steps;
  const compactBranch = [];
  for (let i = 0; i < branchLine.length; i++) {
    const step = branchLine[i];
    const side = i % 2 === 0 ? 'light' : 'dark';
    if (step.kind === 'move') {
      const opt = getStepOptions(step)[0];
      const chosen = getMovesForPiece(board, opt.from, true).find(
        (m) => m.to.row === opt.to.row && m.to.col === opt.to.col
      )!;
      assert.ok(chosen, `Variant step ${i + 1} must be legal`);
      compactBranch.push({ from: chosen.from, to: chosen.to });
      board = applyMove(board, chosen);
    } else {
      const fallback = analyzePositionForSide(board, side, 2).bestMove!;
      assert.ok(fallback);
      compactBranch.push({ from: fallback.from, to: fallback.to });
      board = applyMove(board, fallback);
    }
  }
  const reconstructed = reconstructMatchHistory(compactBranch);
  assert.equal(reconstructed.length, 3);

  // 1. Progressive prefix matching from move 1 (ply 1)
  const ply1Match = findMatchingOpening(reconstructed.slice(0, 1), [adminOpeningWithBranches]);
  assert.equal(ply1Match?.id, 'admin-branched-test', 'Must recognize opening on move 1');

  // 2. Full branch line match
  assert.equal(
    findMatchingOpening(reconstructed, [adminOpeningWithBranches])?.id,
    'admin-branched-test',
    'findMatchingOpening must recognize opening variant branches'
  );

  // 3. Opening classification
  const classified = classifyOpeningPlies(reconstructed, [adminOpeningWithBranches]);
  assert.equal(classified.matchedOpeningName, 'Admin Branched System');
  assert.ok(classified.plyOpeningNames.filter(Boolean).length >= 2);

  // 4. Async Match Review analysis engine test + multi-candidate move scanning
  const posAnalysis = analyzePositionForSide(createInitialBoard(), 'light', 3);
  assert.ok(posAnalysis.topCandidates && posAnalysis.topCandidates.length >= 3, 'analyzePositionForSide must return topCandidates');
  assert.equal(typeof posAnalysis.secondBestScoreForMover, 'number', 'analyzePositionForSide must return secondBestScoreForMover');

  const analysisSummary = await analyzeGameAsync(reconstructed, [adminOpeningWithBranches]);
  assert.ok(analysisSummary, 'analyzeGameAsync must produce summary');
  assert.equal(analysisSummary.plies.length, 3);
  assert.ok(analysisSummary.whiteAccuracy >= 50, 'Accuracy math must generate valid score');
  assert.ok(analysisSummary.plies[0].tacticalNote, 'Analyzed plies must contain tactical notes');
  assert.ok(
    analysisSummary.plies[0].topCandidates && analysisSummary.plies[0].topCandidates.length >= 1,
    'Analyzed plies must populate topCandidates'
  );
  assert.equal(typeof analysisSummary.counts.light.great, 'number', 'Counts must include great moves');
  assert.equal(typeof analysisSummary.counts.light.miss, 'number', 'Counts must include missed wins');
  assert.equal(typeof analysisSummary.counts.dark.great, 'number', 'Counts must include dark great moves');
  assert.equal(typeof analysisSummary.counts.dark.miss, 'number', 'Counts must include dark missed wins');

  // 5. Verify Gunner does NOT attack through blocking pieces in evaluation/attack detection
  const blockBoard = Array.from({ length: 7 }, () => Array(7).fill(null));
  blockBoard[0][3] = { type: 'topcu', side: 'dark', id: 'd-topcu' };
  blockBoard[2][3] = { type: 'oncu', side: 'light', id: 'l-oncu-shield' };
  blockBoard[3][3] = { type: 'kale', side: 'light', id: 'l-kale' };
  assert.equal(
    isSquareAttackedBy(blockBoard, 3, 3, 'dark'),
    false,
    'Gunner must NOT attack through an intervening blocking piece'
  );
  assert.equal(
    isSquareAttackedBy(blockBoard, 2, 3, 'dark'),
    true,
    'Gunner must attack the first blocking enemy piece directly'
  );

  // 6. Verify depth-4 opening evaluation is balanced (no phantom +320 bias on start board)
  const startEval = analyzePositionForSide(createInitialBoard(), 'light', 4);
  assert.ok(
    Math.abs(startEval.bestScoreForMover) < 120,
    `Starting position evaluation must be realistic and balanced, got ${startEval.bestScoreForMover}`
  );

  // 7. Verify piece-value SEE trade evaluation & Castle-threatened classification guards
  {
    const seeBoard = Array.from({ length: 7 }, () => Array(7).fill(null));
    seeBoard[6][3] = { type: 'kale', side: 'light', id: 'lk' };
    seeBoard[0][3] = { type: 'kale', side: 'dark', id: 'dk' };
    seeBoard[4][3] = { type: 'cekirge', side: 'light', id: 'lh' }; // 200 pts
    seeBoard[3][2] = { type: 'oncu', side: 'dark', id: 'do' }; // 100 pts, defended by dark Scout at (2,1)
    seeBoard[2][1] = { type: 'oncu', side: 'dark', id: 'do-def' };

    const losingHopperCap = getMovesForPiece(seeBoard, { row: 4, col: 3 }, true).find(
      (m) => m.to.row === 3 && m.to.col === 2
    );
    assert.ok(losingHopperCap, 'Hopper should legally capture diagonal Scout');
    const badSee = evaluateExchangeNet(seeBoard, losingHopperCap!);
    assert.equal(badSee.opponentCanRecapture, true);
    assert.equal(badSee.netCentipawns, -100, 'Hopper (2) x defended Scout (1) must yield -100 SEE');

    // Equal trade: Guard (200) x defended Guard (200)
    seeBoard[4][5] = { type: 'muhafiz', side: 'light', id: 'lg' };
    seeBoard[3][5] = { type: 'muhafiz', side: 'dark', id: 'dg' };
    seeBoard[2][4] = { type: 'oncu', side: 'dark', id: 'do-def2' };
    const equalCap = getMovesForPiece(seeBoard, { row: 4, col: 5 }, true).find(
      (m) => m.to.row === 3 && m.to.col === 5
    );
    assert.ok(equalCap);
    assert.equal(evaluateExchangeNet(seeBoard, equalCap!).netCentipawns, 0, '2v2 trade must yield 0 SEE');

    // Winning trade: Scout (100) x defended Gunner (400)
    seeBoard[4][1] = { type: 'oncu', side: 'light', id: 'lo-win' };
    seeBoard[3][0] = { type: 'topcu', side: 'dark', id: 'dt' };
    seeBoard[2][0] = { type: 'muhafiz', side: 'dark', id: 'dg-def' };
    const winningCap = getMovesForPiece(seeBoard, { row: 4, col: 1 }, true).find(
      (m) => m.to.row === 3 && m.to.col === 0
    );
    assert.ok(winningCap);
    assert.equal(evaluateExchangeNet(seeBoard, winningCap!).netCentipawns, 300, 'Scout (1) x defended Gunner (4) must yield +300 SEE');
  }

  // 7b. Verify losing trade in match review is classified as an error (never 'best' or 'good')
  {
    const badTradeHistory = reconstructMatchHistory([
      { from: { row: 5, col: 2 }, to: { row: 4, col: 2 } }, // 1. Sc2-c3
      { from: { row: 1, col: 2 }, to: { row: 2, col: 2 } }, // 1... Sc6-c5
      { from: { row: 6, col: 1 }, to: { row: 4, col: 3 } }, // 2. Kb1-d3
      { from: { row: 1, col: 3 }, to: { row: 2, col: 3 } }, // 2... Sd6-d5
      { from: { row: 5, col: 0 }, to: { row: 4, col: 0 } }, // 3. Sa2-a3
      { from: { row: 2, col: 2 }, to: { row: 3, col: 2 } }, // 3... Sc5-c4 (defended by d5)
      { from: { row: 4, col: 3 }, to: { row: 3, col: 2 } }, // 4. Kd3xc4 (Kama 3 takes defended Scout 1 -> -2 pts)
    ]);
    assert.equal(badTradeHistory.length, 7);
    const badTradeAnalysis = await analyzeGameAsync(badTradeHistory, []);
    assert.ok(badTradeAnalysis);
    const lastPly = badTradeAnalysis.plies[6];
    assert.ok(
      lastPly.classification === 'inaccuracy' ||
        lastPly.classification === 'mistake' ||
        lastPly.classification === 'blunder',
      `Losing Kama x defended Scout trade must be inaccuracy/mistake/blunder, got ${lastPly.classification}`
    );
    assert.ok(
      lastPly.tacticalNoteTr?.includes('Takas'),
      `Expected trade explanation in Turkish note, got: ${lastPly.tacticalNoteTr}`
    );
  }

  // 7c. Verify moving while own Castle stays attacked is NEVER classified as 'best' (⭐)
  {
    const castleIgnoreHistory = reconstructMatchHistory([
      { from: { row: 5, col: 2 }, to: { row: 4, col: 2 } }, // 1. Sc2-c3
      { from: { row: 1, col: 4 }, to: { row: 2, col: 4 } }, // 1... Se6-e5
      { from: { row: 5, col: 0 }, to: { row: 4, col: 0 } }, // 2. Sa2-a3
      { from: { row: 0, col: 5 }, to: { row: 2, col: 3 } }, // 2... Kf7-d5
      { from: { row: 4, col: 0 }, to: { row: 3, col: 0 } }, // 3. Sa3-a4
      { from: { row: 2, col: 3 }, to: { row: 4, col: 1 } }, // 3... Kd5-b3 (attacks Light Castle at d1)
      { from: { row: 3, col: 0 }, to: { row: 2, col: 0 } }, // 4. Sa4-a5 (ignores Castle threat!)
    ]);
    assert.equal(castleIgnoreHistory.length, 7);
    const castleAnalysis = await analyzeGameAsync(castleIgnoreHistory, []);
    assert.ok(castleAnalysis);
    const ignoredPly = castleAnalysis.plies[6];
    assert.equal(
      ignoredPly.classification,
      'blunder',
      `Ignoring threatened Castle when legal defense exists must be blunder, got ${ignoredPly.classification}`
    );
  }

  // 8. Verify Hopper can jump over the Scout directly in front of it on its first move only
  {
    const init = createInitialBoard();
    const c1Moves = getMovesForPiece(init, { row: 6, col: 2 }, true, []);
    const c1Jump = c1Moves.find((m) => m.to.row === 4 && m.to.col === 2);
    assert.ok(c1Jump, 'Light Hopper at c1 (6,2) must be able to jump over Scout at c2 (5,2) to c3 (4,2)');

    const e1Moves = getMovesForPiece(init, { row: 6, col: 4 }, true, []);
    const e1Jump = e1Moves.find((m) => m.to.row === 4 && m.to.col === 4);
    assert.ok(e1Jump, 'Light Hopper at e1 (6,4) must be able to jump over Scout at e2 (5,4) to e3 (4,4)');

    const darkC7Moves = getMovesForPiece(init, { row: 0, col: 2 }, true, []);
    assert.ok(
      darkC7Moves.some((m) => m.to.row === 2 && m.to.col === 2),
      'Dark Hopper at c7 (0,2) must be able to jump over Scout at c6 (1,2) to c5 (2,2)'
    );

    assert.equal(
      isSquareAttackedBy(init, 4, 2, 'light'),
      true,
      'isSquareAttackedBy must recognize Light Hopper initial jump threat on c3 (4,2)'
    );

    // Without Scout in front, Hopper cannot jump 2 squares straight forward
    const noScoutBoard = createInitialBoard();
    noScoutBoard[5][2] = null;
    const c1MovesWithoutScout = getMovesForPiece(noScoutBoard, { row: 6, col: 2 }, true, []);
    assert.equal(
      c1MovesWithoutScout.some((m) => m.to.row === 4 && m.to.col === 2),
      false,
      'Hopper must NOT jump 2 squares when there is no Scout in front of it'
    );

    // After Hopper has moved once, it cannot perform the 2-square jump again even if it returns to c1
    const afterJumpHistory = reconstructMatchHistory([
      { from: { row: 6, col: 2 }, to: { row: 4, col: 2 } }, // Hc1-c3
      { from: { row: 1, col: 0 }, to: { row: 2, col: 0 } }, // Sa6-a5
      { from: { row: 5, col: 1 }, to: { row: 4, col: 1 } }, // Sb2-b3 (clears b2)
      { from: { row: 2, col: 0 }, to: { row: 3, col: 0 } }, // Sa5-a4
      { from: { row: 4, col: 2 }, to: { row: 5, col: 1 } }, // Hc3-b2
      { from: { row: 3, col: 0 }, to: { row: 4, col: 0 } }, // Sa4-a3
      { from: { row: 5, col: 1 }, to: { row: 6, col: 2 } }, // Hb2-c1 (returns to c1)
    ]);
    assert.equal(afterJumpHistory.length, 7);
    const returnedBoard = afterJumpHistory[6].boardAfter;
    const movesAfterReturn = getMovesForPiece(returnedBoard, { row: 6, col: 2 }, true, afterJumpHistory);
    assert.equal(
      movesAfterReturn.some((m) => m.to.row === 4 && m.to.col === 2),
      false,
      'Hopper must NOT jump over Scout again after it has already moved once'
    );
  }

  // 9. Verify Sqoot piece value (7 pts), 8-direction 3-step movement, blocking, attacks, and rules sync
  {
    assert.equal(PIECE_VALUES.sqoot, 700, 'Sqoot value must be 7 points (700 centipawns)');
    assert.ok(
      rulesText.includes("m.promotion in ['topcu', 'kama', 'cekirge', 'sqoot', 'guardian', 'frog']"),
      'firestore.rules must allow sqoot, guardian, and frog promotions'
    );

    const sqBoard = Array.from({ length: 7 }, () => Array(7).fill(null));
    sqBoard[3][3] = { type: 'sqoot', side: 'light', id: 'l-sqoot' };
    sqBoard[0][3] = { type: 'oncu', side: 'dark', id: 'd-top' }; // 3 up (enemy, capturable)
    sqBoard[3][5] = { type: 'muhafiz', side: 'light', id: 'l-block' }; // 2 right (friendly, blocks step 2 & 3)
    sqBoard[1][1] = { type: 'kama', side: 'dark', id: 'd-diag' }; // 2 up-left (enemy, blocks step 3)

    const sqMoves = getMovesForPiece(sqBoard, { row: 3, col: 3 }, true);
    // Vertical 3 steps
    assert.ok(sqMoves.some((m) => m.to.row === 0 && m.to.col === 3 && m.captured?.type === 'oncu'), 'Sqoot must capture 3 steps up');
    assert.ok(sqMoves.some((m) => m.to.row === 6 && m.to.col === 3), 'Sqoot must move 3 steps down');
    // Horizontal 3 steps left, blocked right by friendly at (3,5)
    assert.ok(sqMoves.some((m) => m.to.row === 3 && m.to.col === 0), 'Sqoot must move 3 steps left');
    assert.ok(sqMoves.some((m) => m.to.row === 3 && m.to.col === 4), 'Sqoot must move 1 step right');
    assert.equal(sqMoves.some((m) => m.to.row === 3 && m.to.col >= 5), false, 'Sqoot must not jump or capture friendly piece');
    // Diagonal 3 steps
    assert.ok(sqMoves.some((m) => m.to.row === 0 && m.to.col === 6), 'Sqoot must move 3 steps up-right');
    assert.ok(sqMoves.some((m) => m.to.row === 6 && m.to.col === 0), 'Sqoot must move 3 steps down-left');
    assert.ok(sqMoves.some((m) => m.to.row === 6 && m.to.col === 6), 'Sqoot must move 3 steps down-right');
    assert.ok(sqMoves.some((m) => m.to.row === 1 && m.to.col === 1 && m.captured?.type === 'kama'), 'Sqoot must capture 2 steps up-left');
    assert.equal(sqMoves.some((m) => m.to.row === 0 && m.to.col === 0), false, 'Sqoot must not jump over enemy piece');

    // Attack detection at distance 3 orthogonally & diagonally
    assert.equal(isSquareAttackedBy(sqBoard, 0, 3, 'light'), true, 'Sqoot must attack 3 steps orthogonally');
    assert.equal(isSquareAttackedBy(sqBoard, 0, 6, 'light'), true, 'Sqoot must attack 3 steps diagonally');
    assert.equal(getMinAttackerValue(sqBoard, 0, 6, 'light'), 700, 'getMinAttackerValue must return 700 for Sqoot');
    assert.equal(isSquareAttackedBy(sqBoard, 3, 6, 'light'), false, 'Sqoot must not attack through friendly blocker');

    // Ensure Kama still does NOT attack 3 steps diagonally
    const kamaBoard = Array.from({ length: 7 }, () => Array(7).fill(null));
    kamaBoard[3][3] = { type: 'kama', side: 'light', id: 'l-kama' };
    assert.equal(isSquareAttackedBy(kamaBoard, 0, 6, 'light'), false, 'Kama must remain limited to 2 diagonal steps');

    // Quiet Scout push onto back rank promotes to Sqoot
    const quietPromoBoard = Array.from({ length: 7 }, () => Array(7).fill(null));
    quietPromoBoard[1][0] = { type: 'oncu', side: 'light', id: 'l-s' };
    const quietPromoMoves = getMovesForPiece(quietPromoBoard, { row: 1, col: 0 }, true);
    assert.equal(quietPromoMoves.length, 1);
    assert.equal(quietPromoMoves[0].promotion, 'sqoot');

    // Dark Scout push onto row 6 promotes to Sqoot
    const darkPromoBoard = Array.from({ length: 7 }, () => Array(7).fill(null));
    darkPromoBoard[5][6] = { type: 'oncu', side: 'dark', id: 'd-s' };
    const darkPromoMoves = getMovesForPiece(darkPromoBoard, { row: 5, col: 6 }, true);
    assert.equal(darkPromoMoves.length, 1);
    assert.equal(darkPromoMoves[0].promotion, 'sqoot');

    // Guard now promotes exclusively to Guardian
    const guardPromoBoard = Array.from({ length: 7 }, () => Array(7).fill(null));
    guardPromoBoard[1][3] = { type: 'muhafiz', side: 'light', id: 'l-g' };
    const guardPromoChoices = getMovesForPiece(guardPromoBoard, { row: 1, col: 3 }, true).map((m) => m.promotion);
    assert.deepEqual(guardPromoChoices, ['guardian']);
  }

  // 10. Verify Guardian piece value (7 pts), exclusive Guard->Guardian promotion, unlimited 8-direction sliding WITHOUT jumping
  {
    assert.equal(PIECE_VALUES.guardian, 700, 'Guardian value must be 7 points (700 centipawns)');

    // Dark Guard promotes exclusively to Guardian on row 6
    const darkGuardPromo = Array.from({ length: 7 }, () => Array(7).fill(null));
    darkGuardPromo[5][2] = { type: 'muhafiz', side: 'dark', id: 'd-g' };
    const darkGuardMoves = getMovesForPiece(darkGuardPromo, { row: 5, col: 2 }, true);
    assert.equal(darkGuardMoves.length, 1);
    assert.equal(darkGuardMoves[0].promotion, 'guardian');
    const afterGuardPromo = applyMove(darkGuardPromo, darkGuardMoves[0]);
    assert.equal(afterGuardPromo[6][2]?.type, 'guardian');

    // Full 8-direction range (1..6), STOPS on first enemy or friendly piece (no jumping/sweeping!)
    const gBoard = Array.from({ length: 7 }, () => Array(7).fill(null));
    gBoard[6][0] = { type: 'guardian', side: 'light', id: 'l-gu' };
    gBoard[4][0] = { type: 'oncu', side: 'dark', id: 'd-e1' }; // enemy 2 up (stops here!)
    gBoard[2][0] = { type: 'kama', side: 'dark', id: 'd-e2' }; // behind d-e1 (unreachable!)
    gBoard[6][4] = { type: 'muhafiz', side: 'light', id: 'l-block' }; // friendly 4 right (blocks col 4..6)

    const gMoves = getMovesForPiece(gBoard, { row: 6, col: 0 }, true);
    // Vertical: captures (4,0) and MUST NOT pass over it
    const capFirst = gMoves.find((m) => m.to.row === 4 && m.to.col === 0);
    assert.ok(capFirst, 'Guardian must capture first enemy vertically');
    assert.equal(capFirst!.captured?.type, 'oncu');
    assert.equal(capFirst!.capturedList, undefined, 'Guardian must not sweep-capture multiple pieces');
    assert.equal(
      gMoves.some((m) => m.to.row < 4 && m.to.col === 0),
      false,
      'Guardian must NOT jump over enemy piece vertically'
    );

    // Diagonal: unlimited range from (6,0) all the way to (0,6) (distance 6!)
    const diagFar = gMoves.find((m) => m.to.row === 0 && m.to.col === 6);
    assert.ok(diagFar, 'Guardian must reach full diagonal distance of 6 squares');

    // Horizontal: blocked by friendly piece at (6,4)
    assert.equal(
      gMoves.some((m) => m.to.row === 6 && m.to.col >= 4),
      false,
      'Guardian must be blocked by friendly piece horizontally'
    );

    // Attack detection: blocked by ANY piece (enemy or friendly), full range diagonally & orthogonally
    const attackBoard = Array.from({ length: 7 }, () => Array(7).fill(null));
    attackBoard[6][0] = { type: 'guardian', side: 'light', id: 'l-gu2' };
    attackBoard[3][3] = { type: 'oncu', side: 'dark', id: 'd-diag-block' };
    attackBoard[1][5] = { type: 'kale', side: 'dark', id: 'd-kale' };
    assert.equal(isSquareAttackedBy(attackBoard, 3, 3, 'light'), true, 'Guardian attacks first enemy diagonally');
    assert.equal(getMinAttackerValue(attackBoard, 3, 3, 'light'), 700, 'getMinAttackerValue returns 700 for Guardian');
    assert.equal(isSquareAttackedBy(attackBoard, 1, 5, 'light'), false, 'Guardian MUST NOT attack through enemy blocker diagonally');
    assert.equal(isSquareAttackedBy(gBoard, 2, 0, 'light'), false, 'Guardian MUST NOT attack through enemy blocker orthogonally');
    assert.equal(isSquareAttackedBy(gBoard, 6, 5, 'light'), false, 'Guardian must not attack through friendly blocker');

    // Clear diagonal attack at distance 6
    attackBoard[3][3] = null;
    attackBoard[1][5] = null;
    assert.equal(isSquareAttackedBy(attackBoard, 0, 6, 'light'), true, 'Guardian attacks full diagonal distance 6 when unblocked');
    assert.equal(getMinAttackerValue(attackBoard, 0, 6, 'light'), 700);
  }

  // 11. Verify Frog piece value (6 pts), Hopper->Frog promotion, 1-step all 8 directions, 2-step diagonal jump & attack detection
  {
    assert.equal(PIECE_VALUES.frog, 600, 'Frog value must be 6 points (600 centipawns)');

    // Light Hopper reaches row 0 (straight & diagonal) -> promotes to Frog
    const hPromoLight = Array.from({ length: 7 }, () => Array(7).fill(null));
    hPromoLight[1][3] = { type: 'cekirge', side: 'light', id: 'l-h' };
    hPromoLight[0][4] = { type: 'oncu', side: 'dark', id: 'd-cap' };
    const hPromoMoves = getMovesForPiece(hPromoLight, { row: 1, col: 3 }, true);
    const straightPromo = hPromoMoves.find((m) => m.to.row === 0 && m.to.col === 3);
    const diagPromo = hPromoMoves.find((m) => m.to.row === 0 && m.to.col === 4);
    assert.equal(straightPromo?.promotion, 'frog', 'Light Hopper straight push to row 0 must promote to Frog');
    assert.equal(diagPromo?.promotion, 'frog', 'Light Hopper diagonal capture to row 0 must promote to Frog');
    assert.equal(applyMove(hPromoLight, diagPromo!)[0][4]?.type, 'frog');

    // Dark Hopper reaches row 6 -> promotes to Frog; moving backward to own row 0 does NOT promote
    const hPromoDark = Array.from({ length: 7 }, () => Array(7).fill(null));
    hPromoDark[5][2] = { type: 'cekirge', side: 'dark', id: 'd-h' };
    const dBackPromo = getMovesForPiece(hPromoDark, { row: 5, col: 2 }, true).find((m) => m.to.row === 6 && m.to.col === 2);
    assert.equal(dBackPromo?.promotion, 'frog', 'Dark Hopper reaching row 6 must promote to Frog');
    const hHomeBack = Array.from({ length: 7 }, () => Array(7).fill(null));
    hHomeBack[1][2] = { type: 'cekirge', side: 'dark', id: 'd-h-home' };
    const homeBackMove = getMovesForPiece(hHomeBack, { row: 1, col: 2 }, true).find((m) => m.to.row === 0 && m.to.col === 2);
    assert.equal(homeBackMove?.promotion, undefined, 'Hopper retreating to its own home row must NOT promote');

    // Frog moves 1 square in ALL 8 directions + leaps 2 squares diagonally jumping over ANY piece
    const fBoard = Array.from({ length: 7 }, () => Array(7).fill(null));
    fBoard[3][3] = { type: 'frog', side: 'light', id: 'l-fr' };
    fBoard[2][2] = { type: 'muhafiz', side: 'light', id: 'l-mid1' }; // friendly blocker on up-left diagonal
    fBoard[2][4] = { type: 'oncu', side: 'dark', id: 'd-mid2' }; // enemy blocker on up-right diagonal
    fBoard[1][5] = { type: 'kama', side: 'dark', id: 'd-land' }; // enemy landing square 2 up-right
    fBoard[3][4] = { type: 'oncu', side: 'dark', id: 'd-side' }; // enemy 1 step right (sideways!)
    const fMoves = getMovesForPiece(fBoard, { row: 3, col: 3 }, true);

    // 8 adjacent squares (7 valid because (2,2) holds a friendly Guard)
    assert.ok(fMoves.some((m) => m.to.row === 2 && m.to.col === 3), 'Frog must move 1 step up');
    assert.ok(fMoves.some((m) => m.to.row === 4 && m.to.col === 3), 'Frog must move 1 step down');
    assert.ok(fMoves.some((m) => m.to.row === 3 && m.to.col === 2), 'Frog must move 1 step left');
    assert.ok(fMoves.some((m) => m.to.row === 3 && m.to.col === 4 && m.captured?.type === 'oncu'), 'Frog must capture 1 step right');
    assert.ok(fMoves.some((m) => m.to.row === 2 && m.to.col === 4 && m.captured?.type === 'oncu'), 'Frog must capture 1 step up-right');
    assert.ok(fMoves.some((m) => m.to.row === 4 && m.to.col === 2), 'Frog must move 1 step down-left');
    assert.ok(fMoves.some((m) => m.to.row === 4 && m.to.col === 4), 'Frog must move 1 step down-right');
    assert.equal(fMoves.some((m) => m.to.row === 2 && m.to.col === 2), false, 'Frog must not land on friendly piece');

    // 4 diagonal 2-step jumps over friendly & enemy blockers
    assert.ok(fMoves.some((m) => m.to.row === 1 && m.to.col === 1), 'Frog must leap 2 up-left over friendly piece');
    const leapCap = fMoves.find((m) => m.to.row === 1 && m.to.col === 5);
    assert.ok(leapCap && leapCap.captured?.type === 'kama', 'Frog must leap 2 up-right over enemy piece and capture landing enemy');
    assert.equal(leapCap!.capturedList, undefined, 'Frog must NOT sweep-capture the jumped-over piece');
    const afterLeapCap = applyMove(fBoard, leapCap!);
    assert.equal(afterLeapCap[2][4]?.type, 'oncu', 'Jumped-over enemy piece must remain on board');
    assert.equal(afterLeapCap[1][5]?.type, 'frog', 'Frog must land on destination square');
    assert.ok(fMoves.some((m) => m.to.row === 5 && m.to.col === 1), 'Frog must leap 2 down-left');
    assert.ok(fMoves.some((m) => m.to.row === 5 && m.to.col === 5), 'Frog must leap 2 down-right');

    // Ensure Frog does NOT leap 2 squares orthogonally
    assert.equal(fMoves.some((m) => m.to.row === 1 && m.to.col === 3), false, 'Frog must not leap 2 squares straight up');
    assert.equal(fMoves.some((m) => m.to.row === 3 && m.to.col === 5), false, 'Frog must not leap 2 squares straight right');

    // Attack detection & getMinAttackerValue over intervening blockers
    assert.equal(isSquareAttackedBy(fBoard, 1, 1, 'light'), true, 'Frog must attack 2 up-left over friendly blocker');
    assert.equal(isSquareAttackedBy(fBoard, 1, 5, 'light'), true, 'Frog must attack 2 up-right over enemy blocker');
    assert.equal(getMinAttackerValue(fBoard, 1, 5, 'light'), 600, 'getMinAttackerValue must return 600 for Frog');
    assert.equal(isSquareAttackedBy(fBoard, 3, 2, 'light'), true, 'Frog must attack 1 square sideways');
    assert.equal(isSquareAttackedBy(fBoard, 3, 5, 'light'), false, 'Frog must NOT attack 2 squares sideways');
  }
  // 12. Verify nested/prefix opening detection: shorter opening matches first, longer variant takes over on continuation
  {
    const shortOp: OpeningDefinition = {
      id: 'short-prefix-op',
      name: 'Short 2-Ply Opening',
      isBuiltIn: true,
      createdAt: '2026-01-01T00:00:00.000Z',
      steps: [
        {
          kind: 'move',
          notation: 'Sd2-d3',
          from: { row: 5, col: 3 },
          to: { row: 4, col: 3 },
          options: [{ notation: 'Sd2-d3', from: { row: 5, col: 3 }, to: { row: 4, col: 3 } }],
        },
        {
          kind: 'move',
          notation: 'Sd6-d5',
          from: { row: 1, col: 3 },
          to: { row: 2, col: 3 },
          options: [{ notation: 'Sd6-d5', from: { row: 1, col: 3 }, to: { row: 2, col: 3 } }],
        },
      ],
    };

    const longOp: OpeningDefinition = {
      id: 'long-variant-op',
      name: 'Long 4-Ply Variant',
      isBuiltIn: false,
      createdAt: '2026-01-01T00:00:00.000Z',
      steps: [
        ...shortOp.steps,
        {
          kind: 'move',
          notation: 'Sc2-c3',
          from: { row: 5, col: 2 },
          to: { row: 4, col: 2 },
          options: [{ notation: 'Sc2-c3', from: { row: 5, col: 2 }, to: { row: 4, col: 2 } }],
        },
        {
          kind: 'move',
          notation: 'Sc6-c5',
          from: { row: 1, col: 2 },
          to: { row: 2, col: 2 },
          options: [{ notation: 'Sc6-c5', from: { row: 1, col: 2 }, to: { row: 2, col: 2 } }],
        },
      ],
    };

    // Intentionally place longOp BEFORE shortOp to verify array order does not affect priority
    const openingsList = [longOp, shortOp];

    const fourPlyHistory = reconstructMatchHistory([
      { from: { row: 5, col: 3 }, to: { row: 4, col: 3 } }, // 1. Sd2-d3
      { from: { row: 1, col: 3 }, to: { row: 2, col: 3 } }, // 1... Sd6-d5
      { from: { row: 5, col: 2 }, to: { row: 4, col: 2 } }, // 2. Sc2-c3
      { from: { row: 1, col: 2 }, to: { row: 2, col: 2 } }, // 2... Sc6-c5
    ]);
    assert.equal(fourPlyHistory.length, 4);

    // Ply 1: shortOp matches first even though longOp is custom and listed first
    const d1 = getOpeningMatchDetails(fourPlyHistory.slice(0, 1), openingsList);
    assert.equal(d1?.opening.id, 'short-prefix-op', 'Ply 1 must prefer shorter opening');
    assert.equal(d1?.isBook, true);

    // Ply 2: shortOp is complete and must win over incomplete custom longOp
    const d2 = getOpeningMatchDetails(fourPlyHistory.slice(0, 2), openingsList);
    assert.equal(d2?.opening.id, 'short-prefix-op', 'Ply 2 must credit completed shorter opening');
    assert.equal(d2?.isBook, true);

    // Ply 3: continuation into longOp must switch to longOp
    const d3 = getOpeningMatchDetails(fourPlyHistory.slice(0, 3), openingsList);
    assert.equal(d3?.opening.id, 'long-variant-op', 'Ply 3 must switch to longer continuation');
    assert.equal(d3?.matchedPlies, 3);
    assert.equal(d3?.isBook, true);

    // Ply 4: full longOp match
    const d4 = getOpeningMatchDetails(fourPlyHistory, openingsList);
    assert.equal(d4?.opening.id, 'long-variant-op', 'Ply 4 must match full longer variant');
    assert.equal(d4?.matchedPlies, 4);
    assert.equal(d4?.isBook, true);

    // Divergence at ply 3: stays credited to completed shortOp (no longer book)
    const divergedHistory = reconstructMatchHistory([
      { from: { row: 5, col: 3 }, to: { row: 4, col: 3 } }, // 1. Sd2-d3
      { from: { row: 1, col: 3 }, to: { row: 2, col: 3 } }, // 1... Sd6-d5
      { from: { row: 5, col: 0 }, to: { row: 4, col: 0 } }, // 2. Sa2-a3 (deviates from longOp)
    ]);
    assert.equal(divergedHistory.length, 3);
    const divMatch = getOpeningMatchDetails(divergedHistory, openingsList);
    assert.equal(divMatch?.opening.id, 'short-prefix-op', 'Diverging at ply 3 must keep shorter opening');
    assert.equal(divMatch?.matchedPlies, 2);
    assert.equal(divMatch?.isBook, false);

    // Per-ply classification in Match Review must show shortOp on plies 1-2, then longOp on plies 3-4
    const classifiedNested = classifyOpeningPlies(fourPlyHistory, openingsList);
    assert.deepEqual(
      classifiedNested.plyOpeningNames,
      [shortOp.name, shortOp.name, longOp.name, longOp.name],
      'classifyOpeningPlies must credit short opening first and switch to long variant on continuation'
    );
    assert.equal(classifiedNested.matchedOpeningName, longOp.name);

    // Also verify custom opening beats identical-length built-in starter
    const customSameLen: OpeningDefinition = {
      ...shortOp,
      id: 'custom-same-len',
      name: 'Custom Same-Length',
      isBuiltIn: false,
    };
    const tieMatch = getOpeningMatchDetails(fourPlyHistory.slice(0, 2), [shortOp, customSameLen]);
    assert.equal(tieMatch?.opening.id, 'custom-same-len', 'Custom opening must beat identical-length built-in');
  }

  // 13. Verify cross-instance Firestore ranked multiplayer rules, blueprint, and production server script
  {
    assert.ok(
      rulesText.includes('function hasPlayerProof(usernameKey)') &&
        rulesText.includes('existsAfter(/databases/$(database)/documents/playerProofs/$(usernameKey))'),
      'hasPlayerProof must guard getAfter with existsAfter to avoid missing-doc errors'
    );
    assert.ok(
      rulesText.includes('match /rankedQueue/{usernameKey}') &&
        rulesText.includes('function isValidRankedQueue(data)') &&
        rulesText.includes('match /rankedRooms/{roomId}') &&
        rulesText.includes('function isValidRankedRoom(data)'),
      'firestore.rules must define validated rankedQueue and rankedRooms rules'
    );
    assert.ok(
      rulesText.includes("incoming().diff(existing()).affectedKeys().hasOnly(['activeRoomId', 'updatedAt'])") &&
        rulesText.includes('incoming().moves.size() <= existing().moves.size() + 1'),
      'rankedQueue pairing and rankedRooms moves must be strictly constrained'
    );

    const blueprint = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'firebase-blueprint.json'), 'utf8')
    ) as { entities: Record<string, unknown>; firestore: Record<string, unknown> };
    assert.ok(blueprint.entities.RankedQueueEntry, 'Blueprint must define RankedQueueEntry');
    assert.ok(blueprint.entities.RankedRoom, 'Blueprint must define RankedRoom');
    assert.ok(blueprint.firestore['/rankedQueue/{usernameKey}'], 'Blueprint must map /rankedQueue/{usernameKey}');
    assert.ok(blueprint.firestore['/rankedRooms/{roomId}'], 'Blueprint must map /rankedRooms/{roomId}');

    const pkg = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8')
    ) as { scripts: Record<string, string> };
    assert.ok(
      pkg.scripts.build.includes('esbuild server.ts') && pkg.scripts.start === 'node server.js',
      'Production build must bundle server.ts to server.js and start with node server.js'
    );
  }

  // 14. Verify withPlayerProofLock serializes concurrent updates per player and recovers after errors
  {
    const events: string[] = [];
    const t1 = withPlayerProofLock('alice', async () => {
      events.push('t1-start');
      await new Promise((r) => setTimeout(r, 25));
      events.push('t1-end');
      throw new Error('simulated failure');
    });
    const t2 = withPlayerProofLock('alice', async () => {
      events.push('t2-start');
      await new Promise((r) => setTimeout(r, 10));
      events.push('t2-end');
      return 'ok';
    });
    const t3 = withPlayerProofLock('bob', async () => {
      events.push('bob-start');
      return 'bob-ok';
    });

    const [r1, r2, r3] = await Promise.allSettled([t1, t2, t3]);
    assert.equal(r1.status, 'rejected', 't1 should reject with its original error');
    assert.equal(r2.status, 'fulfilled', 't2 must run cleanly after t1 fails');
    assert.equal((r2 as PromiseFulfilledResult<string>).value, 'ok');
    assert.equal(r3.status, 'fulfilled', 'Different player key must not be blocked');
    assert.equal((r3 as PromiseFulfilledResult<string>).value, 'bob-ok');
    assert.ok(
      events.indexOf('t1-end') < events.indexOf('t2-start'),
      `Expected t1-end before t2-start, got ${events.join(', ')}`
    );
  }

  // 15. Verify difficulty tier coverage & Brilliant (!!) detection for Fork & Kama Deflection Sacrifice
  {
    assert.ok(diffCounts.easy > 0 && diffCounts.medium > 0 && diffCounts.hard > 0 && diffCounts.master > 0,
      `Expected all 4 difficulty tiers populated, got ${JSON.stringify(diffCounts)}`);

    // 15a. User's exact Kama deflection sacrifice scenario (pz-26-kama-deflection-shield)
    const kamaPz = TACTICAL_PUZZLES.find((p) => p.id === 'pz-26-kama-deflection-shield');
    assert.ok(kamaPz, 'pz-26-kama-deflection-shield must exist');
    const step0 = kamaPz!.solution[0];
    const kamaBoard = kamaPz!.board.map((r) => r.map((c) => (c ? { ...c } : null)));
    const legalKamaMoves = getMovesForPiece(kamaBoard, step0.from, true);
    const deflectMove = legalKamaMoves.find(
      (m) => m.to.row === step0.to.row && m.to.col === step0.to.col
    );
    assert.ok(deflectMove, 'Kama deflection sacrifice move must be legal');
    const afterDeflect = applyMove(kamaBoard, deflectMove!);
    const deflectAnalysis = await analyzeGameAsync(
      [
        {
          move: deflectMove!,
          notation: formatMoveNotation(deflectMove!),
          boardAfter: afterDeflect,
          capturedByLight: [],
          capturedByDark: [],
        },
      ],
      [],
      undefined,
      undefined,
      kamaBoard
    );
    assert.ok(deflectAnalysis && deflectAnalysis.plies.length === 1);
    const deflectPly = deflectAnalysis!.plies[0];
    assert.equal(
      deflectPly.classification,
      'brilliant',
      `Expected Kama deflection sacrifice to be brilliant (!!), got ${deflectPly.classification}: ${deflectPly.tacticalNote}`
    );

    // 15b. Clean winning Fork (Kama slides diagonally 4,2 -> 2,4 forking Dark Castle 0,2 and undefended Gunner 0,6)
    const emptyForkBoard = Array.from({ length: 7 }, () => Array(7).fill(null)) as (
      | { id: string; type: 'kale' | 'kama' | 'topcu' | 'oncu'; side: 'light' | 'dark' }
      | null
    )[][];
    emptyForkBoard[0][2] = { id: 'fk-dk', type: 'kale', side: 'dark' };
    emptyForkBoard[0][6] = { id: 'fk-dt', type: 'topcu', side: 'dark' };
    emptyForkBoard[4][2] = { id: 'fk-lk', type: 'kama', side: 'light' };
    emptyForkBoard[6][0] = { id: 'fk-lka', type: 'kale', side: 'light' };
    const forkCandidates = getMovesForPiece(emptyForkBoard, { row: 4, col: 2 }, true);
    const forkMove = forkCandidates.find((m) => m.to.row === 2 && m.to.col === 4);
    assert.ok(forkMove, 'Kama diagonal fork move (4,2 -> 2,4) must be legal');
    const afterFork = applyMove(emptyForkBoard, forkMove!);
    const forkAnalysis = await analyzeGameAsync(
      [
        {
          move: forkMove!,
          notation: formatMoveNotation(forkMove!),
          boardAfter: afterFork,
          capturedByLight: [],
          capturedByDark: [],
        },
      ],
      [],
      undefined,
      undefined,
      emptyForkBoard
    );
    assert.ok(forkAnalysis && forkAnalysis.plies.length === 1);
    const forkPly = forkAnalysis!.plies[0];
    assert.equal(
      forkPly.classification,
      'brilliant',
      `Expected Kama fork to be brilliant (!!), got ${forkPly.classification}: ${forkPly.tacticalNote}`
    );

    // 15c. Pointless sacrifice (hanging a Kama with zero tactical reason) must NOT be brilliant (!!)
    const hangBoard = Array.from({ length: 7 }, () => Array(7).fill(null)) as (
      | { id: string; type: 'kale' | 'kama' | 'topcu' | 'oncu'; side: 'light' | 'dark' }
      | null
    )[][];
    hangBoard[0][3] = { id: 'h-dk', type: 'kale', side: 'dark' };
    hangBoard[1][1] = { id: 'h-dt', type: 'topcu', side: 'dark' };
    hangBoard[5][3] = { id: 'h-lk', type: 'kama', side: 'light' };
    hangBoard[6][3] = { id: 'h-lka', type: 'kale', side: 'light' };
    const hangMove = getMovesForPiece(hangBoard, { row: 5, col: 3 }, true).find(
      (m) => m.to.row === 3 && m.to.col === 1
    );
    assert.ok(hangMove, 'Hanging move (5,3 -> 3,1) must be legal');
    const afterHang = applyMove(hangBoard, hangMove!);
    const hangAnalysis = await analyzeGameAsync(
      [
        {
          move: hangMove!,
          notation: formatMoveNotation(hangMove!),
          boardAfter: afterHang,
          capturedByLight: [],
          capturedByDark: [],
        },
      ],
      [],
      undefined,
      undefined,
      hangBoard
    );
    assert.ok(hangAnalysis && hangAnalysis.plies.length === 1);
    assert.notEqual(
      hangAnalysis!.plies[0].classification,
      'brilliant',
      'Pointless hanging Kama with no tactical payoff must NOT be classified as brilliant (!!)'
    );

    // 15d. Genuine promotion-clearance sacrifice:
    // Dark Gunner (0,3) guards b7 (0,1) stopping White Scout (1,1) from promoting safely.
    // White Kama (4,5) -> (2,3) offers itself to deflect the Dark Gunner off the 7th rank so (1,1)->(0,1)=Sq is unguarded!
    const promoSacBoard = Array.from({ length: 7 }, () => Array(7).fill(null)) as (
      | { id: string; type: 'kale' | 'kama' | 'topcu' | 'oncu'; side: 'light' | 'dark' }
      | null
    )[][];
    promoSacBoard[0][6] = { id: 'ps-dk', type: 'kale', side: 'dark' };
    promoSacBoard[0][3] = { id: 'ps-dt', type: 'topcu', side: 'dark' };
    promoSacBoard[1][1] = { id: 'ps-lo', type: 'oncu', side: 'light' };
    promoSacBoard[4][5] = { id: 'ps-lk', type: 'kama', side: 'light' };
    promoSacBoard[6][0] = { id: 'ps-lka', type: 'kale', side: 'light' };
    const promoSacMove = getMovesForPiece(promoSacBoard, { row: 4, col: 5 }, true).find(
      (m) => m.to.row === 2 && m.to.col === 3
    );
    assert.ok(promoSacMove, 'Promotion decoy move (4,5 -> 2,3) must be legal');
    const afterPromoSac = applyMove(promoSacBoard, promoSacMove!);
    const promoSacAnalysis = await analyzeGameAsync(
      [
        {
          move: promoSacMove!,
          notation: formatMoveNotation(promoSacMove!),
          boardAfter: afterPromoSac,
          capturedByLight: [],
          capturedByDark: [],
        },
      ],
      [],
      undefined,
      undefined,
      promoSacBoard
    );
    assert.ok(promoSacAnalysis && promoSacAnalysis.plies.length === 1);
    assert.equal(
      promoSacAnalysis!.plies[0].classification,
      'brilliant',
      `Expected sound promotion sacrifice to be brilliant (!!), got ${promoSacAnalysis!.plies[0].classification}: ${promoSacAnalysis!.plies[0].tacticalNote}`
    );

    // 15e. Capturable fork (Dark Scout at (1,3) can safely take the forking Kama at (2,4)) must NOT be brilliant (!!)
    const capForkBoard = Array.from({ length: 7 }, () => Array(7).fill(null)) as (
      | { id: string; type: 'kale' | 'kama' | 'topcu' | 'oncu'; side: 'light' | 'dark' }
      | null
    )[][];
    capForkBoard[0][2] = { id: 'cf-dk', type: 'kale', side: 'dark' };
    capForkBoard[0][6] = { id: 'cf-dt', type: 'topcu', side: 'dark' };
    capForkBoard[1][3] = { id: 'cf-do', type: 'oncu', side: 'dark' }; // safely captures (2,4)!
    capForkBoard[4][2] = { id: 'cf-lk', type: 'kama', side: 'light' };
    capForkBoard[6][0] = { id: 'cf-lka', type: 'kale', side: 'light' };
    const capForkMove = getMovesForPiece(capForkBoard, { row: 4, col: 2 }, true).find(
      (m) => m.to.row === 2 && m.to.col === 4
    );
    assert.ok(capForkMove, 'Capturable fork move (4,2 -> 2,4) must be legal');
    const afterCapFork = applyMove(capForkBoard, capForkMove!);
    const capForkAnalysis = await analyzeGameAsync(
      [
        {
          move: capForkMove!,
          notation: formatMoveNotation(capForkMove!),
          boardAfter: afterCapFork,
          capturedByLight: [],
          capturedByDark: [],
        },
      ],
      [],
      undefined,
      undefined,
      capForkBoard
    );
    assert.ok(capForkAnalysis && capForkAnalysis.plies.length === 1);
    assert.notEqual(
      capForkAnalysis!.plies[0].classification,
      'brilliant',
      `Capturable fork where opponent safely takes the forker must NOT be brilliant (!!), got ${capForkAnalysis!.plies[0].tacticalNote}`
    );

    // 15f. Trivial fork (Gunner + Scout; second target < 200 cp) must NOT be brilliant (!!)
    const trivialForkBoard = Array.from({ length: 7 }, () => Array(7).fill(null)) as (
      | { id: string; type: 'kale' | 'kama' | 'topcu' | 'oncu'; side: 'light' | 'dark' }
      | null
    )[][];
    trivialForkBoard[0][0] = { id: 'tf-dk', type: 'kale', side: 'dark' };
    trivialForkBoard[0][6] = { id: 'tf-dt', type: 'topcu', side: 'dark' }; // 400 cp
    trivialForkBoard[4][6] = { id: 'tf-do', type: 'oncu', side: 'dark' }; // 100 cp (< 200!)
    trivialForkBoard[4][2] = { id: 'tf-lk', type: 'kama', side: 'light' };
    trivialForkBoard[6][0] = { id: 'tf-lka', type: 'kale', side: 'light' };
    const trivialForkMove = getMovesForPiece(trivialForkBoard, { row: 4, col: 2 }, true).find(
      (m) => m.to.row === 2 && m.to.col === 4
    );
    assert.ok(trivialForkMove, 'Trivial fork move (4,2 -> 2,4) must be legal');
    const afterTrivialFork = applyMove(trivialForkBoard, trivialForkMove!);
    const trivialForkAnalysis = await analyzeGameAsync(
      [
        {
          move: trivialForkMove!,
          notation: formatMoveNotation(trivialForkMove!),
          boardAfter: afterTrivialFork,
          capturedByLight: [],
          capturedByDark: [],
        },
      ],
      [],
      undefined,
      undefined,
      trivialForkBoard
    );
    assert.ok(trivialForkAnalysis && trivialForkAnalysis.plies.length === 1);
    assert.notEqual(
      trivialForkAnalysis!.plies[0].classification,
      'brilliant',
      `Trivial Gunner+Scout fork must NOT be brilliant (!!), got ${trivialForkAnalysis!.plies[0].tacticalNote}`
    );

    // 15g. Capturable-but-game-losing fork:
    // Light Kama (4,2 -> 2,4) forks Dark Castle (0,2) and undefended Dark Gunner (0,6) while opening the c-file pin.
    // Dark Sqoot (2,2, range 3) CAN capture (2,4) horizontally, and CANNOT reach Light Guardian (6,2, distance 4).
    // Taking (2,4) immediately exposes Dark Castle (0,2) to Light Guardian (6,2, unlimited range)!
    const pinnedForkBoard = Array.from({ length: 7 }, () => Array(7).fill(null)) as (
      | { id: string; type: 'kale' | 'kama' | 'topcu' | 'oncu' | 'sqoot' | 'guardian'; side: 'light' | 'dark' }
      | null
    )[][];
    pinnedForkBoard[0][2] = { id: 'pf-dk', type: 'kale', side: 'dark' };
    pinnedForkBoard[0][6] = { id: 'pf-dt', type: 'topcu', side: 'dark' }; // 400 cp, undefended
    pinnedForkBoard[2][2] = { id: 'pf-dsq', type: 'sqoot', side: 'dark' }; // pinned on c-file; range 3 reaches (2,4), not (6,2)
    pinnedForkBoard[4][2] = { id: 'pf-lk', type: 'kama', side: 'light' };
    pinnedForkBoard[6][2] = { id: 'pf-lgu', type: 'guardian', side: 'light' }; // unlimited range pins (2,2) against Castle (0,2)
    pinnedForkBoard[6][0] = { id: 'pf-lka', type: 'kale', side: 'light' };
    const pinnedForkMove = getMovesForPiece(pinnedForkBoard, { row: 4, col: 2 }, true).find(
      (m) => m.to.row === 2 && m.to.col === 4
    );
    assert.ok(pinnedForkMove, 'Pinned-defender fork move (4,2 -> 2,4) must be legal');
    const afterPinnedFork = applyMove(pinnedForkBoard, pinnedForkMove!);
    const pinnedForkAnalysis = await analyzeGameAsync(
      [
        {
          move: pinnedForkMove!,
          notation: formatMoveNotation(pinnedForkMove!),
          boardAfter: afterPinnedFork,
          capturedByLight: [],
          capturedByDark: [],
        },
      ],
      [],
      undefined,
      undefined,
      pinnedForkBoard
    );
    assert.ok(pinnedForkAnalysis && pinnedForkAnalysis.plies.length === 1);
    assert.equal(
      pinnedForkAnalysis!.plies[0].classification,
      'brilliant',
      `Expected fork where taking the forker loses the Castle to be brilliant (!!), got ${pinnedForkAnalysis!.plies[0].classification}: ${pinnedForkAnalysis!.plies[0].tacticalNote}`
    );
    assert.ok(
      pinnedForkAnalysis!.plies[0].tacticalNoteTr?.includes('Kalesi anında düşer'),
      `Expected TR note to mention Castle falls immediately, got: ${pinnedForkAnalysis!.plies[0].tacticalNoteTr}`
    );
  }

  // 16. Verify friendships security rules & blueprint sync
  {
    assert.ok(rulesText.includes('function isValidFriendship('), 'firestore.rules must define isValidFriendship');
    assert.ok(rulesText.includes('match /friendships/{pairId}'), 'firestore.rules must match /friendships/{pairId}');
    assert.ok(rulesText.includes('data.userA < data.userB'), 'friendships must enforce sorted userA < userB');
    assert.ok(rulesText.includes("pairId == incoming().userA + '__' + incoming().userB"), 'friendships must enforce deterministic pairId');
    assert.ok(rulesText.includes("existing().status == 'pending'") && rulesText.includes("incoming().status == 'accepted'"), 'friendships update must only transition pending -> accepted');
    assert.ok(rulesText.includes('hasPlayerProof(existing().userB)') && rulesText.includes('hasPlayerProof(existing().userA)'), 'friendships update must require recipient proof');
    const friendshipsBlock = rulesText.slice(rulesText.indexOf('match /friendships/{pairId}'));
    const listClause = friendshipsBlock.slice(
      friendshipsBlock.indexOf('allow list:'),
      friendshipsBlock.indexOf('allow create:')
    );
    assert.ok(listClause.includes('request.query.limit <= 50'), 'friendships list must enforce limit <= 50');
    assert.ok(
      !listClause.includes('resource.data.users.size()'),
      'friendships list must not require unprovable resource.data.users.size() on array-contains queries'
    );

    const blueprint = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'firebase-blueprint.json'), 'utf8')
    ) as { entities: Record<string, unknown>; firestore: Record<string, unknown> };
    assert.ok(blueprint.entities.Friendship, 'Blueprint must define Friendship entity');
    assert.ok(blueprint.firestore['/friendships/{pairId}'], 'Blueprint must map /friendships/{pairId}');
  }
}

console.log('All firestore.rules, 40 tactical puzzles, brilliant (!!) fork/deflection, friendships rules, and Dirty Dozen checks passed.');
