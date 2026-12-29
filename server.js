// server.ts
import crypto from "node:crypto";
import dotenv from "dotenv";
import express from "express";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { WebSocket, WebSocketServer } from "ws";

// firebase-applet-config.json
var firebase_applet_config_default = {
  projectId: "artful-tracer-r8gvj",
  appId: "1:677142083215:web:7c341833e89d48511462fa",
  apiKey: "AIzaSyCcX3VLj64AsrsoPV5DomZ8fWwrp32QZ8Y",
  authDomain: "artful-tracer-r8gvj.firebaseapp.com",
  firestoreDatabaseId: "ai-studio-hisar77-e561625b-fcb3-492e-9369-2d19c7573637",
  storageBucket: "artful-tracer-r8gvj.firebasestorage.app",
  messagingSenderId: "677142083215",
  measurementId: "",
  oAuthClientId: "677142083215-l01ik3o13ht749807qnbigno2027hdaa.apps.googleusercontent.com",
  recaptchaSiteKey: ""
};

// src/engine/rules.ts
var BOARD_SIZE = 7;
var FILES = ["a", "b", "c", "d", "e", "f", "g"];
var RANKS = ["7", "6", "5", "4", "3", "2", "1"];
var PIECE_VALUES = {
  kale: 1e5,
  guardian: 700,
  sqoot: 700,
  frog: 600,
  topcu: 400,
  kama: 300,
  cekirge: 200,
  muhafiz: 200,
  oncu: 100
};
var PIECE_INFO = {
  kale: {
    name: "Castle",
    shortCode: "C",
    points: null,
    summary: "Core target piece. No check or checkmate \u2014 capturing it wins immediately.",
    moveRule: "Moves exactly 1 square orthogonally (up, down, left, or right).",
    captureRule: "Captures any enemy piece 1 square orthogonally."
  },
  topcu: {
    name: "Gunner",
    shortCode: "Gn",
    points: 4,
    summary: "Heavy straight-line attacker that sweeps through enemy pieces along open files.",
    moveRule: "Slides 1 to 3 squares horizontally or vertically (blocked only by friendly pieces).",
    captureRule: "Captures any enemy pieces it passes over or lands on during its 1\u20133 square advance."
  },
  kama: {
    name: "Kama",
    shortCode: "K",
    points: 3,
    summary: "Agile diagonal striker controlling sharp close-range lanes.",
    moveRule: "Slides 1 or 2 squares diagonally without jumping over pieces.",
    captureRule: "Captures the first enemy piece 1 or 2 squares diagonally."
  },
  cekirge: {
    name: "Hopper",
    shortCode: "H",
    points: 2,
    summary: "Compact support piece with flexible vertical and diagonal steps.",
    moveRule: "Moves 1 square straight forward, 1 square straight backward, or 1 square diagonally (no sideways step). On its first move from its starting square, it may jump 2 squares straight forward over the Scout directly in front of it.",
    captureRule: "Captures any enemy piece on its 1-square forward, backward, or diagonal targets, or on its initial 2-square jump square. Promotes into a Frog (6 pts) on the back rank."
  },
  muhafiz: {
    name: "Guard",
    shortCode: "G",
    points: 2,
    summary: "Dedicated bodyguard standing in front of the Castle.",
    moveRule: "Moves strictly 1 square straight forward onto an empty square (no sideways or backward moves).",
    captureRule: "Captures 1 square straight forward or 1 square forward-diagonally. Promotes into a Guardian (7 pts) on the back rank."
  },
  oncu: {
    name: "Scout",
    shortCode: "S",
    points: 1,
    summary: "Frontline vanguard that advances diagonally when capturing.",
    moveRule: "Moves strictly 1 square straight forward onto an empty square (no sideways or backward moves).",
    captureRule: "Captures 1 square forward-diagonally and advances onto the captured square. Promotes into a Sqoot (7 pts) on the back rank."
  },
  sqoot: {
    name: "Sqoot",
    shortCode: "Sq",
    points: 7,
    summary: "Promoted Scout commanding 3-square range in all 8 directions.",
    moveRule: "Slides 1 to 3 squares horizontally, vertically, or diagonally without jumping over pieces.",
    captureRule: "Captures the first enemy piece up to 3 squares away in any vertical, horizontal, or diagonal line."
  },
  guardian: {
    name: "Guardian",
    shortCode: "Gu",
    points: 7,
    summary: "Promoted Guard commanding unlimited range in all 8 directions without jumping.",
    moveRule: "Slides any number of squares horizontally, vertically, or diagonally (blocked by any piece).",
    captureRule: "Captures the first enemy piece along any horizontal, vertical, or diagonal line."
  },
  frog: {
    name: "Frog",
    shortCode: "Fr",
    points: 6,
    summary: "Promoted Hopper leaping diagonally over pieces and stepping in every direction.",
    moveRule: "Moves 1 square in any of the 8 directions, or leaps 2 squares diagonally jumping over any piece in between.",
    captureRule: "Captures any enemy piece on its 1-square adjacent or 2-square diagonal leap target squares."
  }
};
function createInitialBoard() {
  const board = Array.from(
    { length: BOARD_SIZE },
    () => Array(BOARD_SIZE).fill(null)
  );
  const backRank = ["topcu", "kama", "cekirge", "kale", "cekirge", "kama", "topcu"];
  backRank.forEach((type, col) => {
    board[0][col] = {
      id: `d-${type}-${col}`,
      type,
      side: "dark"
    };
  });
  for (let col = 0; col < BOARD_SIZE; col++) {
    const frontType = col === 3 ? "muhafiz" : "oncu";
    board[1][col] = {
      id: `d-${frontType}-${col}`,
      type: frontType,
      side: "dark"
    };
  }
  backRank.forEach((type, col) => {
    board[6][col] = {
      id: `l-${type}-${col}`,
      type,
      side: "light"
    };
  });
  for (let col = 0; col < BOARD_SIZE; col++) {
    const frontType = col === 3 ? "muhafiz" : "oncu";
    board[5][col] = {
      id: `l-${frontType}-${col}`,
      type: frontType,
      side: "light"
    };
  }
  return board;
}
function cloneBoard(board) {
  return board.map((row) => row.map((cell) => cell ? { ...cell } : null));
}
function inBounds(row, col) {
  return row >= 0 && row < BOARD_SIZE && col >= 0 && col < BOARD_SIZE;
}
function getMovesForPiece(board, from, includeAllPromotions = true, history = []) {
  const piece = board[from.row][from.col];
  if (!piece) return [];
  const moves = [];
  const { row, col } = from;
  if (piece.type === "kale") {
    const dirs = [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1]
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
          captured: target ?? void 0
        });
      }
    }
    const startRow = piece.side === "light" ? 6 : 0;
    if (row === startRow && col === 3) {
      const hasMoved = history.some(
        (m) => m.move.from.row === startRow && (m.move.from.col === 3 || m.move.from.col === 0 || m.move.from.col === 6)
      );
      if (!hasMoved) {
        const leftGunner = board[startRow][0];
        if (leftGunner && leftGunner.type === "topcu" && leftGunner.side === piece.side && board[startRow][1] === null && board[startRow][2] === null) {
          moves.push({
            from,
            to: { row: startRow, col: 1 },
            piece,
            isCastling: true,
            castlingSide: "queen"
          });
          moves.push({
            from,
            to: { row: startRow, col: 0 },
            piece,
            isCastling: true,
            castlingSide: "queen"
          });
        }
        const rightGunner = board[startRow][6];
        if (rightGunner && rightGunner.type === "topcu" && rightGunner.side === piece.side && board[startRow][4] === null && board[startRow][5] === null) {
          moves.push({
            from,
            to: { row: startRow, col: 5 },
            piece,
            isCastling: true,
            castlingSide: "king"
          });
          moves.push({
            from,
            to: { row: startRow, col: 6 },
            piece,
            isCastling: true,
            castlingSide: "king"
          });
        }
      }
    }
  } else if (piece.type === "topcu") {
    const dirs = [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1]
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
              captured: target
            });
          }
          break;
        } else {
          moves.push({
            from,
            to: { row: nr, col: nc },
            piece
          });
        }
      }
    }
  } else if (piece.type === "cekirge") {
    const promoRow = piece.side === "light" ? 0 : BOARD_SIZE - 1;
    const dirs = [
      [-1, 0],
      [1, 0],
      [-1, -1],
      [-1, 1],
      [1, -1],
      [1, 1]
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
          captured: target ?? void 0,
          promotion: nr === promoRow ? "frog" : void 0
        });
      }
    }
    const startRow = piece.side === "light" ? 6 : 0;
    const forward = piece.side === "light" ? -1 : 1;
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
          if (frontPiece && frontPiece.type === "oncu" && frontPiece.side === piece.side && (!landTarget || landTarget.side !== piece.side)) {
            moves.push({
              from,
              to: { row: landR, col },
              piece,
              captured: landTarget ?? void 0
            });
          }
        }
      }
    }
  } else if (piece.type === "kama") {
    const diags = [
      [-1, -1],
      [-1, 1],
      [1, -1],
      [1, 1]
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
            piece
          });
        } else {
          if (target.side !== piece.side) {
            moves.push({
              from,
              to: { row: nr, col: nc },
              piece,
              captured: target
            });
          }
          break;
        }
      }
    }
  } else if (piece.type === "muhafiz") {
    const forward = piece.side === "light" ? -1 : 1;
    const promoRow = piece.side === "light" ? 0 : BOARD_SIZE - 1;
    const pushMuhafizMove = (nr, nc, captured) => {
      if (nr === promoRow) {
        moves.push({
          from,
          to: { row: nr, col: nc },
          piece,
          captured,
          promotion: "guardian"
        });
      } else {
        moves.push({
          from,
          to: { row: nr, col: nc },
          piece,
          captured
        });
      }
    };
    const fwdR = row + forward;
    if (inBounds(fwdR, col)) {
      const fwdTarget = board[fwdR][col];
      if (!fwdTarget) {
        pushMuhafizMove(fwdR, col);
      } else if (fwdTarget.side !== piece.side) {
        pushMuhafizMove(fwdR, col, fwdTarget);
      }
    }
    for (const dc of [-1, 1]) {
      const nc = col + dc;
      if (!inBounds(fwdR, nc)) continue;
      const diagTarget = board[fwdR][nc];
      if (diagTarget && diagTarget.side !== piece.side) {
        pushMuhafizMove(fwdR, nc, diagTarget);
      }
    }
  } else if (piece.type === "oncu") {
    const forward = piece.side === "light" ? -1 : 1;
    const promoRow = piece.side === "light" ? 0 : BOARD_SIZE - 1;
    const pushOncuMove = (nr, nc, captured) => {
      if (nr === promoRow) {
        moves.push({
          from,
          to: { row: nr, col: nc },
          piece,
          captured,
          promotion: "sqoot"
        });
      } else {
        moves.push({
          from,
          to: { row: nr, col: nc },
          piece,
          captured
        });
      }
    };
    const fwdR = row + forward;
    if (inBounds(fwdR, col) && !board[fwdR][col]) {
      pushOncuMove(fwdR, col);
    }
    for (const dc of [-1, 1]) {
      const nc = col + dc;
      if (!inBounds(fwdR, nc)) continue;
      const diagTarget = board[fwdR][nc];
      if (diagTarget && diagTarget.side !== piece.side) {
        pushOncuMove(fwdR, nc, diagTarget);
      }
    }
  } else if (piece.type === "sqoot") {
    const dirs = [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
      [-1, -1],
      [-1, 1],
      [1, -1],
      [1, 1]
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
            piece
          });
        } else {
          if (target.side !== piece.side) {
            moves.push({
              from,
              to: { row: nr, col: nc },
              piece,
              captured: target
            });
          }
          break;
        }
      }
    }
  } else if (piece.type === "guardian") {
    const dirs = [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
      [-1, -1],
      [-1, 1],
      [1, -1],
      [1, 1]
    ];
    for (const [dr, dc] of dirs) {
      for (let step = 1; step < BOARD_SIZE; step++) {
        const nr = row + dr * step;
        const nc = col + dc * step;
        if (!inBounds(nr, nc)) break;
        const target = board[nr][nc];
        if (!target) {
          moves.push({
            from,
            to: { row: nr, col: nc },
            piece
          });
        } else {
          if (target.side !== piece.side) {
            moves.push({
              from,
              to: { row: nr, col: nc },
              piece,
              captured: target
            });
          }
          break;
        }
      }
    }
  } else if (piece.type === "frog") {
    const oneStepDirs = [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
      [-1, -1],
      [-1, 1],
      [1, -1],
      [1, 1]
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
          captured: target ?? void 0
        });
      }
    }
    const diagLeaps = [
      [-2, -2],
      [-2, 2],
      [2, -2],
      [2, 2]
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
          captured: target ?? void 0
        });
      }
    }
  }
  return moves;
}
function getAllLegalMoves(board, side, includeAllPromotions = true, history = []) {
  const allMoves = [];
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
function getMoveCapturedPieces(move) {
  if (move.capturedList && move.capturedList.length > 0) {
    return move.capturedList;
  }
  return move.captured ? [move.captured] : [];
}
function applyMove(board, move) {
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
    if (move.castlingSide === "queen") {
      next[row][1] = moving;
      const gunner = next[row][0];
      next[row][0] = null;
      if (gunner) next[row][2] = gunner;
    } else if (move.castlingSide === "king") {
      next[row][5] = moving;
      const gunner = next[row][6];
      next[row][6] = null;
      if (gunner) next[row][4] = gunner;
    }
    return next;
  }
  next[move.to.row][move.to.col] = move.promotion ? { ...moving, type: move.promotion } : moving;
  return next;
}
function findKale(board, side) {
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const p = board[r][c];
      if (p && p.side === side && p.type === "kale") {
        return { row: r, col: c };
      }
    }
  }
  return null;
}
function coordToNotation(coord) {
  return `${FILES[coord.col]}${RANKS[coord.row]}`;
}
function formatMoveNotation(move) {
  if (move.isCastling) {
    return move.castlingSide === "king" ? "0-0" : "0-0-0";
  }
  const code = PIECE_INFO[move.piece.type].shortCode;
  const fromStr = coordToNotation(move.from);
  const toStr = coordToNotation(move.to);
  const caps = getMoveCapturedPieces(move);
  const sep = caps.length > 0 ? "\xD7" : "-";
  const countSuffix = caps.length > 1 ? `(${caps.length})` : "";
  const promoStr = move.promotion ? `=${PIECE_INFO[move.promotion].shortCode}` : "";
  const kaleHit = caps.some((p) => p.type === "kale") ? "#" : "";
  return `${code}${fromStr}${sep}${toStr}${countSuffix}${promoStr}${kaleHit}`;
}

// src/engine/bot.ts
var RANKED_BOT_NAMES = {
  cirak: ["Pebble Bot", "Squire Bot", "Drift Bot"],
  kalfa: ["Vanguard Bot", "Kestrel Bot", "Sentinel Bot"],
  usta: ["Bastion Bot", "Falcon Bot", "Cipher Bot"],
  buyukusta: ["Monolith Bot", "Apex Castle", "Iron Crown"]
};
var CENTER_BONUS = [
  [0, 4, 8, 10, 8, 4, 0],
  [4, 10, 16, 20, 16, 10, 4],
  [8, 16, 24, 28, 24, 16, 8],
  [10, 20, 28, 34, 28, 20, 10],
  [8, 16, 24, 28, 24, 16, 8],
  [4, 10, 16, 20, 16, 10, 4],
  [0, 4, 8, 10, 8, 4, 0]
];
function randInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}
function rollRankedOpponent(playerElo) {
  const roll = Math.random();
  let targetElo;
  if (roll < 0.86) {
    targetElo = Math.random() < 0.5 ? playerElo - 10 : playerElo + 20;
  } else if (roll < 0.93) {
    targetElo = playerElo + 50;
  } else {
    targetElo = playerElo - 50;
  }
  const clampedElo = Math.max(0, targetElo);
  const avatarId = clampedElo < 650 ? "cirak" : clampedElo < 1150 ? "kalfa" : clampedElo < 1600 ? "usta" : "buyukusta";
  const pool = RANKED_BOT_NAMES[avatarId];
  const name = pool[Math.floor(Math.random() * pool.length)];
  return {
    name,
    elo: clampedElo,
    avatarId,
    deltaFromPlayer: clampedElo - playerElo
  };
}
function computeRankedEloDelta(playerElo, opponentElo, outcome) {
  const diff = opponentElo - playerElo;
  if (outcome === "win") {
    if (diff >= 40) return randInt(22, 30);
    if (diff >= 10) return randInt(17, 24);
    if (diff <= -40) return randInt(8, 13);
    return randInt(12, 17);
  }
  if (outcome === "loss") {
    if (diff >= 40) return -randInt(8, 13);
    if (diff >= 10) return -randInt(11, 16);
    if (diff <= -40) return -randInt(22, 30);
    return -randInt(16, 22);
  }
  if (diff >= 40) return randInt(4, 8);
  if (diff >= 10) return randInt(1, 4);
  if (diff <= -40) return -randInt(4, 8);
  return randInt(-2, 1);
}
function getMinAttackerValue(board, targetRow, targetCol, attackerSide) {
  const dirForward = attackerSide === "light" ? -1 : 1;
  let minVal = Infinity;
  const orthoDirs = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1]
  ];
  for (const [dr, dc] of orthoDirs) {
    for (let step = 1; step < BOARD_SIZE; step++) {
      const nr = targetRow + dr * step;
      const nc = targetCol + dc * step;
      if (nr < 0 || nr >= BOARD_SIZE || nc < 0 || nc >= BOARD_SIZE) break;
      const p = board[nr][nc];
      if (!p) continue;
      if (p.side === attackerSide) {
        if (p.type === "guardian") {
          if (PIECE_VALUES.guardian < minVal) minVal = PIECE_VALUES.guardian;
        } else if (step <= 3 && p.type === "topcu") {
          if (PIECE_VALUES.topcu < minVal) minVal = PIECE_VALUES.topcu;
        } else if (step <= 3 && p.type === "sqoot") {
          if (PIECE_VALUES.sqoot < minVal) minVal = PIECE_VALUES.sqoot;
        } else if (step === 1 && p.type === "kale") {
          if (PIECE_VALUES.kale < minVal) minVal = PIECE_VALUES.kale;
        } else if (step === 1 && p.type === "muhafiz" && dr === -dirForward) {
          if (PIECE_VALUES.muhafiz < minVal) minVal = PIECE_VALUES.muhafiz;
        } else if (step === 1 && p.type === "cekirge" && (dr === -dirForward || dr === dirForward)) {
          if (PIECE_VALUES.cekirge < minVal) minVal = PIECE_VALUES.cekirge;
        } else if (step === 1 && p.type === "frog") {
          if (PIECE_VALUES.frog < minVal) minVal = PIECE_VALUES.frog;
        }
      }
      break;
    }
  }
  const diagDirs = [
    [-1, -1],
    [-1, 1],
    [1, -1],
    [1, 1]
  ];
  for (const [dr, dc] of diagDirs) {
    for (let step = 1; step < BOARD_SIZE; step++) {
      const nr = targetRow + dr * step;
      const nc = targetCol + dc * step;
      if (nr < 0 || nr >= BOARD_SIZE || nc < 0 || nc >= BOARD_SIZE) break;
      const p = board[nr][nc];
      if (!p) continue;
      if (p.side === attackerSide) {
        if (p.type === "guardian") {
          if (PIECE_VALUES.guardian < minVal) minVal = PIECE_VALUES.guardian;
        } else if (step <= 3 && p.type === "sqoot") {
          if (PIECE_VALUES.sqoot < minVal) minVal = PIECE_VALUES.sqoot;
        } else if (step <= 2 && p.type === "kama") {
          if (PIECE_VALUES.kama < minVal) minVal = PIECE_VALUES.kama;
        } else if (step === 1 && p.type === "cekirge") {
          if (PIECE_VALUES.cekirge < minVal) minVal = PIECE_VALUES.cekirge;
        } else if (step === 1 && p.type === "frog") {
          if (PIECE_VALUES.frog < minVal) minVal = PIECE_VALUES.frog;
        } else if (step === 1 && p.type === "oncu" && dr === -dirForward) {
          if (PIECE_VALUES.oncu < minVal) minVal = PIECE_VALUES.oncu;
        } else if (step === 1 && p.type === "muhafiz" && dr === -dirForward) {
          if (PIECE_VALUES.muhafiz < minVal) minVal = PIECE_VALUES.muhafiz;
        }
      }
      break;
    }
  }
  if (PIECE_VALUES.frog < minVal) {
    for (const [dr, dc] of diagDirs) {
      const nr = targetRow + dr * 2;
      const nc = targetCol + dc * 2;
      if (nr < 0 || nr >= BOARD_SIZE || nc < 0 || nc >= BOARD_SIZE) continue;
      const p = board[nr][nc];
      if (p && p.side === attackerSide && p.type === "frog") {
        minVal = PIECE_VALUES.frog;
        break;
      }
    }
  }
  const hopperStartRow = attackerSide === "light" ? 6 : 0;
  const hopperLandRow = attackerSide === "light" ? 4 : 2;
  if (targetRow === hopperLandRow && (targetCol === 2 || targetCol === 4)) {
    const midRow = attackerSide === "light" ? 5 : 1;
    const frontPiece = board[midRow][targetCol];
    const startPiece = board[hopperStartRow][targetCol];
    if (frontPiece?.type === "oncu" && frontPiece.side === attackerSide && startPiece?.type === "cekirge" && startPiece.side === attackerSide && PIECE_VALUES.cekirge < minVal) {
      minVal = PIECE_VALUES.cekirge;
    }
  }
  return minVal;
}
function isSquareAttackedBy(board, targetRow, targetCol, attackerSide) {
  return getMinAttackerValue(board, targetRow, targetCol, attackerSide) < Infinity;
}
function evaluateBoard(board, perspective, turn) {
  const myKale = findKale(board, perspective);
  const oppSide = perspective === "light" ? "dark" : "light";
  const oppKale = findKale(board, oppSide);
  if (!oppKale) return 9e5;
  if (!myKale) return -9e5;
  let score = 0;
  let lightHeavy = 0;
  let darkHeavy = 0;
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const p = board[r][c];
      if (!p || p.type === "kale") continue;
      if (p.type === "topcu" || p.type === "kama" || p.type === "sqoot" || p.type === "guardian" || p.type === "frog") {
        if (p.side === "light") lightHeavy += PIECE_VALUES[p.type];
        else darkHeavy += PIECE_VALUES[p.type];
      }
    }
  }
  const myKaleAttacked = isSquareAttackedBy(board, myKale.row, myKale.col, oppSide);
  const oppKaleAttacked = isSquareAttackedBy(board, oppKale.row, oppKale.col, perspective);
  if (myKaleAttacked) {
    score -= turn === oppSide ? 7e5 : 38;
  }
  if (oppKaleAttacked) {
    score += turn === perspective ? 7e5 : 38;
  }
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const p = board[r][c];
      if (!p) continue;
      let val = PIECE_VALUES[p.type];
      const enemySide = p.side === "light" ? "dark" : "light";
      const fwd = p.side === "light" ? -1 : 1;
      if (p.type === "oncu") {
        const advancement = p.side === "light" ? 6 - r : r;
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
          const promoRow = p.side === "light" ? 0 : BOARD_SIZE - 1;
          if (!board[promoRow][c] && !isSquareAttackedBy(board, promoRow, c, enemySide)) {
            val += 35;
          }
        }
      } else if (p.type === "muhafiz") {
        const advancement = p.side === "light" ? 6 - r : r;
        if (advancement === 1) val += 3;
        else if (advancement === 2) val += 9;
        else if (advancement === 3) val += 18;
        else if (advancement === 4) val += 32;
        else if (advancement >= 5) {
          val += 70;
          const promoRow = p.side === "light" ? 0 : BOARD_SIZE - 1;
          if (!isSquareAttackedBy(board, promoRow, c, enemySide)) {
            val += 35;
          }
        }
        if (c >= 2 && c <= 4 && advancement >= 2) val += 5;
      } else if (p.type === "kale") {
        const homeRow = p.side === "light" ? 6 : 0;
        const backDist = p.side === "light" ? 6 - r : r;
        const enemyHeavy = p.side === "light" ? darkHeavy : lightHeavy;
        const safetyScale = Math.min(1, enemyHeavy / 700);
        val -= Math.round(backDist * (6 + 16 * safetyScale));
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
      } else if (p.type === "topcu") {
        val += Math.round(CENTER_BONUS[r][c] * 0.5);
        let openSquares = 0;
        const enemyKaleTarget = p.side === "light" ? oppKale : myKale;
        const dirs = [
          [-1, 0],
          [1, 0],
          [0, -1],
          [0, 1]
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
        if (Math.abs(r - enemyKaleTarget.row) <= 3 && (c === enemyKaleTarget.col || Math.abs(c - enemyKaleTarget.col) <= 1)) {
          val += 8;
        }
      } else if (p.type === "kama") {
        val += Math.round(CENTER_BONUS[r][c] * 0.55);
        const homeRow = p.side === "light" ? 6 : 0;
        if (r === homeRow && (c === 1 || c === 5)) {
          val -= 8;
        }
        let diagOpen = 0;
        const diags = [
          [-1, -1],
          [-1, 1],
          [1, -1],
          [1, 1]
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
      } else if (p.type === "sqoot") {
        val += Math.round(CENTER_BONUS[r][c] * 0.7);
        let openSquares = 0;
        const enemyKaleTarget = p.side === "light" ? oppKale : myKale;
        const allDirs = [
          [-1, 0],
          [1, 0],
          [0, -1],
          [0, 1],
          [-1, -1],
          [-1, 1],
          [1, -1],
          [1, 1]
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
        if (Math.abs(r - enemyKaleTarget.row) <= 3 && Math.abs(c - enemyKaleTarget.col) <= 3) {
          val += 12;
        }
      } else if (p.type === "guardian") {
        val += Math.round(CENTER_BONUS[r][c] * 0.5);
        let openSquares = 0;
        const enemyKaleTarget = p.side === "light" ? oppKale : myKale;
        const dirs = [
          [-1, 0],
          [1, 0],
          [0, -1],
          [0, 1]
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
      } else if (p.type === "frog") {
        val += Math.round(CENTER_BONUS[r][c] * 0.65);
        const enemyKaleTarget = p.side === "light" ? oppKale : myKale;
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
          [2, 2]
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
        val += Math.round(CENTER_BONUS[r][c] * 0.45);
        const homeRow = p.side === "light" ? 6 : 0;
        if (r === homeRow && (c === 2 || c === 4)) {
          val -= 6;
        }
        const advancement = p.side === "light" ? 6 - r : r;
        if (advancement === 4) val += 14;
        else if (advancement >= 5) val += 42;
      }
      if (p.type !== "kale") {
        const minAtk = getMinAttackerValue(board, r, c, enemySide);
        if (minAtk < Infinity) {
          const defended = isSquareAttackedBy(board, r, c, p.side);
          if (!defended) {
            if (turn === enemySide) {
              val -= Math.round(PIECE_VALUES[p.type] * 0.55);
            } else {
              val -= Math.round(PIECE_VALUES[p.type] * 0.2);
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
  if (turn) {
    score += turn === perspective ? 8 : -8;
  }
  return score;
}
function hashBoard(board, turn) {
  let key = turn === "light" ? "L:" : "D:";
  for (let r = 0; r < BOARD_SIZE; r++) {
    for (let c = 0; c < BOARD_SIZE; c++) {
      const p = board[r][c];
      if (!p) {
        key += ".";
      } else {
        const code = p.type === "kale" ? "k" : p.type === "guardian" ? "u" : p.type === "sqoot" ? "q" : p.type === "frog" ? "f" : p.type === "topcu" ? "t" : p.type === "kama" ? "d" : p.type === "cekirge" ? "h" : p.type === "muhafiz" ? "g" : "s";
        key += p.side === "light" ? code.toUpperCase() : code;
      }
    }
  }
  return key;
}
function getTacticalMoves(board, turn) {
  const all = getAllLegalMoves(board, turn, false);
  const tactical = [];
  for (const m of all) {
    if (m.captured || m.capturedList && m.capturedList.length > 0 || m.promotion) {
      tactical.push(m);
    }
  }
  return orderMoves(tactical);
}
function quiescence(board, alpha, beta, maximizing, turn, rootSide, qDepth, evasionsLeft, ctx) {
  if (ctx) ctx.nodes++;
  const lightKale = findKale(board, "light");
  const darkKale = findKale(board, "dark");
  if (!lightKale || !darkKale) {
    const evalScore = evaluateBoard(board, rootSide, turn);
    return evalScore > 0 ? evalScore + 1e3 : evalScore - 1e3;
  }
  const standPat = evaluateBoard(board, rootSide, turn);
  if (qDepth <= 0 || ctx && ctx.nodes >= ctx.maxNodes) {
    return standPat;
  }
  const oppSide = turn === "light" ? "dark" : "light";
  const turnKale = turn === "light" ? lightKale : darkKale;
  const inDanger = isSquareAttackedBy(board, turnKale.row, turnKale.col, oppSide);
  const nextTurn = oppSide;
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
      if (standPat + capGain + promoGain + 140 < alpha && !caps.some((c) => c.type === "kale")) {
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
      if (standPat - capGain - promoGain - 140 > beta && !caps.some((c) => c.type === "kale")) {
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
function scoreMoveOrder(move) {
  let s = 0;
  const caps = getMoveCapturedPieces(move);
  if (caps.length > 0) {
    if (caps.some((c) => c.type === "kale")) return 1e6;
    const capSum = caps.reduce((acc, c) => acc + PIECE_VALUES[c.type], 0);
    s += 1e4 + capSum * 10 - PIECE_VALUES[move.piece.type];
  }
  if (move.promotion) {
    s += 8e3 + PIECE_VALUES[move.promotion] * 5;
  }
  if (move.isCastling) s += 45;
  s += CENTER_BONUS[move.to.row][move.to.col];
  return s;
}
function orderMoves(moves, ttBestSig, killerPair) {
  return [...moves].sort((a, b) => {
    const aSig = moveSignature(a);
    const bSig = moveSignature(b);
    if (ttBestSig) {
      if (aSig === ttBestSig) return -1;
      if (bSig === ttBestSig) return 1;
    }
    const aKiller = killerPair ? aSig === killerPair[0] ? 2 : aSig === killerPair[1] ? 1 : 0 : 0;
    const bKiller = killerPair ? bSig === killerPair[0] ? 2 : bSig === killerPair[1] ? 1 : 0 : 0;
    if (aKiller !== bKiller) return bKiller - aKiller;
    return scoreMoveOrder(b) - scoreMoveOrder(a);
  });
}
function recordKiller(ctx, ply, sig) {
  const pair = ctx.killers.get(ply) ?? [null, null];
  if (pair[0] !== sig) {
    ctx.killers.set(ply, [sig, pair[0]]);
  }
}
function alphabeta(board, depth, ply, alpha, beta, maximizing, turn, rootSide, ctx, qDepthLimit = 3) {
  if (ctx) ctx.nodes++;
  const lightKale = findKale(board, "light");
  const darkKale = findKale(board, "dark");
  if (!lightKale || !darkKale) {
    const evalScore = evaluateBoard(board, rootSide, turn);
    return evalScore > 0 ? evalScore + depth * 1e3 : evalScore - depth * 1e3;
  }
  if (depth <= 0 || ctx && ctx.nodes >= ctx.maxNodes && ply >= 2) {
    return quiescence(board, alpha, beta, maximizing, turn, rootSide, qDepthLimit, 1, ctx);
  }
  const tt = ctx?.tt;
  const ttKey = tt ? hashBoard(board, turn) : "";
  const origAlpha = alpha;
  const origBeta = beta;
  let ttBestSig;
  if (tt) {
    const cached = tt.get(ttKey);
    if (cached) {
      ttBestSig = cached.bestMoveSig;
      if (cached.depth >= depth) {
        if (cached.flag === "exact") return cached.score;
        if (cached.flag === "lower" && cached.score > alpha) alpha = cached.score;
        else if (cached.flag === "upper" && cached.score < beta) beta = cached.score;
        if (alpha >= beta) return cached.score;
      }
    }
  }
  const killerPair = ctx?.killers.get(ply);
  const moves = orderMoves(getAllLegalMoves(board, turn, false), ttBestSig, killerPair);
  if (moves.length === 0) {
    return 0;
  }
  const nextTurn = turn === "light" ? "dark" : "light";
  let bestLocalSig;
  let value;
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
  if (tt && tt.size < 6e4) {
    let flag = "exact";
    if (value <= origAlpha) flag = "upper";
    else if (value >= origBeta) flag = "lower";
    tt.set(ttKey, { depth, score: value, flag, bestMoveSig: bestLocalSig });
  }
  return value;
}
function runBotSearch(board, botSide, depth, blunderRate, missImmediateKaleChance, jitterScale, history = []) {
  const allMoves = orderMoves(getAllLegalMoves(board, botSide, true, history));
  if (allMoves.length === 0) return null;
  const kaleCaptures = allMoves.filter(
    (m) => getMoveCapturedPieces(m).some((c) => c.type === "kale")
  );
  if (kaleCaptures.length > 0 && Math.random() >= missImmediateKaleChance) {
    return kaleCaptures[0];
  }
  if (blunderRate > 0 && Math.random() < blunderRate) {
    const poolSize = Math.min(allMoves.length, depth <= 1 ? allMoves.length : 5);
    const randomIdx = Math.floor(Math.random() * poolSize);
    return allMoves[randomIdx];
  }
  const ctx = {
    tt: /* @__PURE__ */ new Map(),
    killers: /* @__PURE__ */ new Map(),
    nodes: 0,
    maxNodes: 35e3
  };
  const oppSide = botSide === "light" ? "dark" : "light";
  const scored = [];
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
function chooseBotMoveForElo(board, botSide, targetElo) {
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
    blunderRate = Math.max(0.08, 0.24 - (targetElo - 650) / 500 * 0.16);
    jitter = 14;
  } else if (targetElo < 1600) {
    depth = 3;
    blunderRate = Math.max(0.01, 0.06 - (targetElo - 1150) / 450 * 0.05);
    jitter = 8;
  } else {
    depth = 4;
    blunderRate = 0;
    jitter = 4;
  }
  return runBotSearch(board, botSide, depth, blunderRate, missKale, jitter);
}
function moveSignature(move) {
  return `${move.from.row},${move.from.col}->${move.to.row},${move.to.col}${move.promotion ? `=${move.promotion}` : ""}`;
}

// server.ts
dotenv.config();
var PORT = Number(process.env.PORT) || 3e3;
var MATCH_CLOCK_MS = 5 * 60 * 1e3;
var AFK_TIMEOUT_MS = 5 * 60 * 1e3;
var BOT_FALLBACK_DELAY_MS = 6e3;
var DATA_DIR = path.resolve(process.cwd(), "data");
var STATE_FILE = path.join(DATA_DIR, "ranked-state.json");
function loadPersistedState() {
  try {
    if (fs.existsSync(STATE_FILE)) {
      const raw = fs.readFileSync(STATE_FILE, "utf8");
      const parsed = JSON.parse(raw);
      return {
        bans: parsed.bans && typeof parsed.bans === "object" ? parsed.bans : {},
        pendingSettlements: parsed.pendingSettlements && typeof parsed.pendingSettlements === "object" ? parsed.pendingSettlements : {}
      };
    }
  } catch {
  }
  return { bans: {}, pendingSettlements: {} };
}
var persistedState = loadPersistedState();
function savePersistedState() {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(STATE_FILE, JSON.stringify(persistedState, null, 2), "utf8");
  } catch (err) {
    console.error("Failed to save ranked state:", err);
  }
}
function isValidUsernameKey(val) {
  return typeof val === "string" && /^[a-z0-9_]{3,24}$/.test(val);
}
function isValidCoord(val) {
  if (!val || typeof val !== "object") return false;
  const c = val;
  return typeof c.row === "number" && Number.isInteger(c.row) && c.row >= 0 && c.row <= 6 && typeof c.col === "number" && Number.isInteger(c.col) && c.col >= 0 && c.col <= 6;
}
var cachedCerts = {};
var certsExpireAt = 0;
async function getFirebasePublicCerts() {
  if (Date.now() < certsExpireAt && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }
  const resp = await fetch(
    "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com"
  );
  if (!resp.ok) {
    throw new Error("Failed to fetch Firebase public certificates");
  }
  const cacheControl = resp.headers.get("cache-control") || "";
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  cachedCerts = await resp.json();
  certsExpireAt = Date.now() + maxAgeSec * 1e3;
  return cachedCerts;
}
async function verifyAdminBearer(authHeader) {
  if (!authHeader || !authHeader.startsWith("Bearer ")) return false;
  const token = authHeader.slice(7).trim();
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  try {
    const header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    if (header.alg !== "RS256" || !header.kid) return false;
    const certs = await getFirebasePublicCerts();
    const cert = certs[header.kid];
    if (!cert) return false;
    const verifier = crypto.createVerify("RSA-SHA256");
    verifier.update(`${parts[0]}.${parts[1]}`);
    const validSig = verifier.verify(cert, Buffer.from(parts[2], "base64url"));
    if (!validSig) return false;
    const nowSec = Math.floor(Date.now() / 1e3);
    if (typeof payload.exp !== "number" || payload.exp <= nowSec) return false;
    if (payload.aud !== firebase_applet_config_default.projectId) return false;
    if (payload.iss !== `https://securetoken.google.com/${firebase_applet_config_default.projectId}`) {
      return false;
    }
    return payload.email === "derinizlesin@gmail.com" && payload.email_verified === true;
  } catch {
    return false;
  }
}
var allSockets = /* @__PURE__ */ new Set();
var socketUserMap = /* @__PURE__ */ new Map();
var queue = [];
var activeRooms = /* @__PURE__ */ new Map();
var userRoomMap = /* @__PURE__ */ new Map();
function sendJson(ws, payload) {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  ws.send(JSON.stringify(payload));
}
function broadcastQueueStatus() {
  const payload = {
    type: "ranked:queue_status",
    queueCount: queue.length,
    activeMatchesCount: activeRooms.size
  };
  for (const client of allSockets) {
    sendJson(client, payload);
  }
}
function buildSyncPayload(room, side) {
  const opp = side === "light" ? room.dark : room.light;
  const self = side === "light" ? room.light : room.dark;
  return {
    type: "ranked:match_sync",
    matchId: room.matchId,
    yourSide: side,
    opponent: {
      usernameKey: opp.usernameKey,
      name: opp.username,
      elo: opp.elo,
      avatarId: opp.avatarId ?? (side === "light" ? "human-2" : "human-1"),
      deltaFromPlayer: opp.elo - self.elo,
      isBot: Boolean(opp.isBot)
    },
    board: room.board,
    history: room.history,
    turn: room.turn,
    lightTimeMs: room.lightTimeMs,
    darkTimeMs: room.darkTimeMs,
    turnStartedAt: room.turnStartedAt,
    afkDeadlineAt: room.afkDeadlineAt
  };
}
function finishRoom(room, winner, reason, message, afkUsernameKey) {
  if (room.status === "ended") return;
  room.status = "ended";
  if (room.botTimer) {
    clearTimeout(room.botTimer);
    room.botTimer = void 0;
  }
  const lightOutcome = winner === "draw" ? "draw" : winner === "light" ? "win" : "loss";
  const darkOutcome = winner === "draw" ? "draw" : winner === "dark" ? "win" : "loss";
  const lightDelta = computeRankedEloDelta(room.light.elo, room.dark.elo, lightOutcome);
  const darkDelta = computeRankedEloDelta(room.dark.elo, room.light.elo, darkOutcome);
  if (afkUsernameKey) {
    const afkPlayer = room.light.usernameKey === afkUsernameKey ? room.light : room.dark;
    if (!afkPlayer.isBot) {
      persistedState.bans[afkUsernameKey] = {
        usernameKey: afkUsernameKey,
        username: afkPlayer.username,
        reason: "Banned for 5 minutes of AFK inactivity in a Ranked match.",
        bannedAt: (/* @__PURE__ */ new Date()).toISOString()
      };
    }
  }
  if (!room.light.isBot) {
    persistedState.pendingSettlements[room.light.usernameKey] = [
      ...persistedState.pendingSettlements[room.light.usernameKey] ?? [],
      { outcome: lightOutcome, eloDelta: lightDelta }
    ];
  }
  if (!room.dark.isBot) {
    persistedState.pendingSettlements[room.dark.usernameKey] = [
      ...persistedState.pendingSettlements[room.dark.usernameKey] ?? [],
      { outcome: darkOutcome, eloDelta: darkDelta }
    ];
  }
  savePersistedState();
  const sendEnd = (player, outcome, eloDelta) => {
    if (player.isBot) return;
    sendJson(player.ws, {
      type: "ranked:match_ended",
      matchId: room.matchId,
      winner,
      reason,
      message,
      outcome,
      eloDelta,
      newElo: Math.max(0, player.elo + eloDelta),
      banned: afkUsernameKey === player.usernameKey,
      banReason: afkUsernameKey === player.usernameKey ? persistedState.bans[afkUsernameKey]?.reason ?? "" : "",
      history: room.history,
      board: room.board
    });
  };
  sendEnd(room.light, lightOutcome, lightDelta);
  sendEnd(room.dark, darkOutcome, darkDelta);
  if (!room.light.isBot) userRoomMap.delete(room.light.usernameKey);
  if (!room.dark.isBot) userRoomMap.delete(room.dark.usernameKey);
  activeRooms.delete(room.matchId);
  broadcastQueueStatus();
}
function commitServerMove(room, senderSide, legalMove) {
  if (room.status !== "active") return;
  const now = Date.now();
  const elapsed = Math.max(0, now - room.turnStartedAt);
  if (senderSide === "light") {
    room.lightTimeMs = Math.max(0, room.lightTimeMs - elapsed);
  } else {
    room.darkTimeMs = Math.max(0, room.darkTimeMs - elapsed);
  }
  const nextBoard = applyMove(room.board, legalMove);
  const capturedPieces = getMoveCapturedPieces(legalMove);
  if (capturedPieces.length > 0) {
    if (senderSide === "light") {
      room.capturedByLight = [...room.capturedByLight, ...capturedPieces].sort(
        (a, b) => PIECE_VALUES[b.type] - PIECE_VALUES[a.type]
      );
    } else {
      room.capturedByDark = [...room.capturedByDark, ...capturedPieces].sort(
        (a, b) => PIECE_VALUES[b.type] - PIECE_VALUES[a.type]
      );
    }
  }
  const record = {
    move: legalMove,
    notation: formatMoveNotation(legalMove),
    boardAfter: nextBoard,
    capturedByLight: room.capturedByLight,
    capturedByDark: room.capturedByDark
  };
  room.board = nextBoard;
  room.history = [...room.history, record];
  room.turnStartedAt = now;
  room.afkDeadlineAt = now + AFK_TIMEOUT_MS;
  if (capturedPieces.some((p) => p.type === "kale")) {
    const winnerName = senderSide === "light" ? room.light.username : room.dark.username;
    finishRoom(
      room,
      senderSide,
      "kale_yendi",
      `${winnerName} captured the opponent's Castle!`
    );
    return;
  }
  const nextTurn = senderSide === "light" ? "dark" : "light";
  const nextLegal = getAllLegalMoves(nextBoard, nextTurn, false, room.history);
  if (nextLegal.length === 0) {
    finishRoom(room, "draw", "berabere", "No legal moves remain. Match drawn.");
    return;
  }
  room.turn = nextTurn;
  const updatePayload = {
    type: "ranked:move_applied",
    matchId: room.matchId,
    moveCount: room.history.length,
    record,
    board: room.board,
    turn: room.turn,
    lightTimeMs: room.lightTimeMs,
    darkTimeMs: room.darkTimeMs,
    turnStartedAt: room.turnStartedAt,
    afkDeadlineAt: room.afkDeadlineAt
  };
  sendJson(room.light.ws, updatePayload);
  sendJson(room.dark.ws, updatePayload);
  if (room.isBotMatch && room.turn === room.botSide) {
    scheduleBotTurn(room);
  }
}
function scheduleBotTurn(room) {
  if (room.status !== "active" || !room.isBotMatch || !room.botSide) return;
  if (room.turn !== room.botSide) return;
  if (room.botTimer) {
    clearTimeout(room.botTimer);
  }
  const targetElo = room.botElo ?? 900;
  const delayMs = targetElo < 650 ? 450 : targetElo < 1150 ? 600 : targetElo < 1600 ? 750 : 900;
  room.botTimer = setTimeout(() => {
    room.botTimer = void 0;
    if (room.status !== "active" || !room.botSide || room.turn !== room.botSide) return;
    const botMove = chooseBotMoveForElo(room.board, room.botSide, targetElo);
    if (!botMove) {
      finishRoom(room, "draw", "berabere", "No legal moves remain. Match drawn.");
      return;
    }
    commitServerMove(room, room.botSide, botMove);
  }, delayMs);
}
function startBotRankedMatch(entry) {
  const botOpp = rollRankedOpponent(entry.elo);
  const humanSide = Math.random() < 0.5 ? "light" : "dark";
  const botSide = humanSide === "light" ? "dark" : "light";
  const matchId = `rm-${crypto.randomUUID()}`;
  const now = Date.now();
  const humanPlayer = {
    usernameKey: entry.usernameKey,
    username: entry.username,
    elo: entry.elo,
    ws: entry.ws,
    isBot: false,
    avatarId: "human-1"
  };
  const botPlayer = {
    usernameKey: `bot_${botOpp.avatarId}_${matchId.slice(-6)}`,
    username: botOpp.name,
    elo: botOpp.elo,
    ws: null,
    isBot: true,
    avatarId: botOpp.avatarId
  };
  const room = {
    matchId,
    light: humanSide === "light" ? humanPlayer : botPlayer,
    dark: humanSide === "dark" ? humanPlayer : botPlayer,
    board: createInitialBoard(),
    history: [],
    capturedByLight: [],
    capturedByDark: [],
    turn: "light",
    lightTimeMs: MATCH_CLOCK_MS,
    darkTimeMs: MATCH_CLOCK_MS,
    turnStartedAt: now,
    afkDeadlineAt: now + AFK_TIMEOUT_MS,
    isBotMatch: true,
    botSide,
    botElo: botOpp.elo,
    status: "active"
  };
  activeRooms.set(matchId, room);
  userRoomMap.set(entry.usernameKey, matchId);
  sendJson(entry.ws, buildSyncPayload(room, humanSide));
  if (room.turn === botSide) {
    scheduleBotTurn(room);
  }
  broadcastQueueStatus();
}
function tryPairQueue() {
  while (queue.length >= 2) {
    const p1 = queue.shift();
    const p2Idx = queue.findIndex((q) => q.usernameKey !== p1.usernameKey);
    if (p2Idx === -1) {
      queue.unshift(p1);
      break;
    }
    const [p2] = queue.splice(p2Idx, 1);
    const lightIsP1 = Math.random() < 0.5;
    const lightEntry = lightIsP1 ? p1 : p2;
    const darkEntry = lightIsP1 ? p2 : p1;
    const now = Date.now();
    const matchId = `rm-${crypto.randomUUID()}`;
    const room = {
      matchId,
      light: {
        usernameKey: lightEntry.usernameKey,
        username: lightEntry.username,
        elo: lightEntry.elo,
        ws: lightEntry.ws,
        isBot: false,
        avatarId: "human-1"
      },
      dark: {
        usernameKey: darkEntry.usernameKey,
        username: darkEntry.username,
        elo: darkEntry.elo,
        ws: darkEntry.ws,
        isBot: false,
        avatarId: "human-2"
      },
      board: createInitialBoard(),
      history: [],
      capturedByLight: [],
      capturedByDark: [],
      turn: "light",
      lightTimeMs: MATCH_CLOCK_MS,
      darkTimeMs: MATCH_CLOCK_MS,
      turnStartedAt: now,
      afkDeadlineAt: now + AFK_TIMEOUT_MS,
      isBotMatch: false,
      status: "active"
    };
    activeRooms.set(matchId, room);
    userRoomMap.set(room.light.usernameKey, matchId);
    userRoomMap.set(room.dark.usernameKey, matchId);
    sendJson(room.light.ws, buildSyncPayload(room, "light"));
    sendJson(room.dark.ws, buildSyncPayload(room, "dark"));
  }
  broadcastQueueStatus();
}
setInterval(() => {
  const now = Date.now();
  if (queue.length > 0) {
    const readyForBot = [];
    queue = queue.filter((entry) => {
      if (entry.allowBots && entry.botFallbackAt !== null && now >= entry.botFallbackAt) {
        readyForBot.push(entry);
        return false;
      }
      return true;
    });
    for (const entry of readyForBot) {
      startBotRankedMatch(entry);
    }
  }
  for (const room of activeRooms.values()) {
    if (room.status !== "active") continue;
    const activeSide = room.turn;
    const activePlayer = activeSide === "light" ? room.light : room.dark;
    const winnerSide = activeSide === "light" ? "dark" : "light";
    const winnerPlayer = winnerSide === "light" ? room.light : room.dark;
    const baseTimeMs = activeSide === "light" ? room.lightTimeMs : room.darkTimeMs;
    const remainingMs = baseTimeMs - (now - room.turnStartedAt);
    if (remainingMs <= 0) {
      finishRoom(
        room,
        winnerSide,
        "sure_doldu",
        `${activePlayer.username}'s 5-minute clock ran out. ${winnerPlayer.username} wins!`
      );
    }
  }
}, 1e3);
async function startServer() {
  const app = express();
  app.use(express.json());
  app.get("/api/ranked/player-state", (req, res) => {
    const usernameKey = req.query.usernameKey;
    if (!isValidUsernameKey(usernameKey)) {
      res.status(400).json({ error: "Invalid usernameKey" });
      return;
    }
    const ban = persistedState.bans[usernameKey];
    const pendingSettlements = persistedState.pendingSettlements[usernameKey] ?? [];
    res.json({
      banned: Boolean(ban),
      banReason: ban?.reason ?? "",
      pendingSettlements
    });
  });
  app.post("/api/ranked/ack-pending", (req, res) => {
    const { usernameKey } = req.body;
    if (!isValidUsernameKey(usernameKey)) {
      res.status(400).json({ error: "Invalid usernameKey" });
      return;
    }
    delete persistedState.pendingSettlements[usernameKey];
    savePersistedState();
    res.json({ ok: true });
  });
  app.post("/api/ranked/unban", async (req, res) => {
    const ok = await verifyAdminBearer(req.headers.authorization);
    if (!ok) {
      res.status(403).json({ error: "Admin authorization required" });
      return;
    }
    const { usernameKey } = req.body;
    if (!isValidUsernameKey(usernameKey)) {
      res.status(400).json({ error: "Invalid usernameKey" });
      return;
    }
    delete persistedState.bans[usernameKey];
    savePersistedState();
    res.json({ ok: true });
  });
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.resolve(distDir, "index.html"));
    });
  }
  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });
  httpServer.on("upgrade", (req, socket, head) => {
    const reqUrl = req.url || "";
    if (reqUrl.startsWith("/ws/ranked")) {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit("connection", ws, req);
      });
    } else {
      socket.destroy();
    }
  });
  wss.on("connection", (ws) => {
    allSockets.add(ws);
    sendJson(ws, {
      type: "ranked:queue_status",
      queueCount: queue.length,
      activeMatchesCount: activeRooms.size
    });
    ws.on("message", (raw) => {
      let msg;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }
      const type = msg.type;
      if (type === "ranked:identify") {
        const usernameKey = msg.usernameKey;
        if (!isValidUsernameKey(usernameKey)) return;
        socketUserMap.set(ws, usernameKey);
        const existingMatchId = userRoomMap.get(usernameKey);
        if (existingMatchId) {
          const room = activeRooms.get(existingMatchId);
          if (room && room.status === "active") {
            if (room.light.usernameKey === usernameKey) {
              room.light.ws = ws;
              sendJson(ws, buildSyncPayload(room, "light"));
            } else if (room.dark.usernameKey === usernameKey) {
              room.dark.ws = ws;
              sendJson(ws, buildSyncPayload(room, "dark"));
            }
          }
        }
        return;
      }
      if (type === "ranked:join_queue") {
        const usernameKey = msg.usernameKey;
        const username = typeof msg.username === "string" ? msg.username.trim().slice(0, 24) : "";
        const elo = typeof msg.elo === "number" && Number.isFinite(msg.elo) ? Math.max(0, Math.min(4e3, Math.trunc(msg.elo))) : 0;
        const allowBots = msg.allowBots !== false;
        const immediateBot = msg.immediateBot === true;
        if (!isValidUsernameKey(usernameKey) || username.length < 3) {
          sendJson(ws, { type: "ranked:error", message: "Sign in with a valid account first." });
          return;
        }
        socketUserMap.set(ws, usernameKey);
        const ban = persistedState.bans[usernameKey];
        if (ban) {
          sendJson(ws, {
            type: "ranked:banned",
            reason: ban.reason
          });
          return;
        }
        const existingMatchId = userRoomMap.get(usernameKey);
        if (existingMatchId) {
          const room = activeRooms.get(existingMatchId);
          if (room && room.status === "active") {
            if (room.light.usernameKey === usernameKey) {
              room.light.ws = ws;
              sendJson(ws, buildSyncPayload(room, "light"));
            } else {
              room.dark.ws = ws;
              sendJson(ws, buildSyncPayload(room, "dark"));
            }
            return;
          }
        }
        queue = queue.filter((q) => q.usernameKey !== usernameKey);
        const now = Date.now();
        const entry = {
          usernameKey,
          username,
          elo,
          ws,
          joinedAt: now,
          allowBots,
          botFallbackAt: allowBots ? now + BOT_FALLBACK_DELAY_MS : null
        };
        if (immediateBot) {
          startBotRankedMatch(entry);
          return;
        }
        queue.push(entry);
        sendJson(ws, {
          type: "ranked:queued",
          queueCount: queue.length,
          botFallbackAt: entry.botFallbackAt
        });
        tryPairQueue();
        return;
      }
      if (type === "ranked:leave_queue") {
        const usernameKey = socketUserMap.get(ws);
        if (usernameKey) {
          queue = queue.filter((q) => q.usernameKey !== usernameKey && q.ws !== ws);
          broadcastQueueStatus();
        }
        return;
      }
      if (type === "ranked:move") {
        const matchId = typeof msg.matchId === "string" ? msg.matchId : "";
        const room = activeRooms.get(matchId);
        if (!room || room.status !== "active") return;
        const usernameKey = socketUserMap.get(ws);
        if (!usernameKey) return;
        const senderSide = room.light.usernameKey === usernameKey ? "light" : room.dark.usernameKey === usernameKey ? "dark" : null;
        if (!senderSide || senderSide !== room.turn) return;
        if (!isValidCoord(msg.from) || !isValidCoord(msg.to)) return;
        const fromCoord = msg.from;
        const toCoord = msg.to;
        const promo = msg.promotion === "topcu" || msg.promotion === "kama" || msg.promotion === "cekirge" || msg.promotion === "sqoot" || msg.promotion === "guardian" || msg.promotion === "frog" ? msg.promotion : void 0;
        const legalMoves = getMovesForPiece(room.board, fromCoord, true, room.history);
        const candidates = legalMoves.filter(
          (m) => m.to.row === toCoord.row && m.to.col === toCoord.col
        );
        const legalMove = candidates.find((m) => !m.promotion || (promo ? m.promotion === promo : false)) ?? (candidates.length === 1 ? candidates[0] : candidates.find((m) => m.promotion === "topcu"));
        if (!legalMove) {
          sendJson(ws, { type: "ranked:error", message: "Illegal move." });
          return;
        }
        commitServerMove(room, senderSide, legalMove);
        return;
      }
      if (type === "ranked:resign") {
        const matchId = typeof msg.matchId === "string" ? msg.matchId : "";
        const room = activeRooms.get(matchId);
        if (!room || room.status !== "active") return;
        const usernameKey = socketUserMap.get(ws);
        if (!usernameKey) return;
        const loserSide = room.light.usernameKey === usernameKey ? "light" : room.dark.usernameKey === usernameKey ? "dark" : null;
        if (!loserSide) return;
        const winnerSide = loserSide === "light" ? "dark" : "light";
        const loserName = loserSide === "light" ? room.light.username : room.dark.username;
        const winnerName = winnerSide === "light" ? room.light.username : room.dark.username;
        finishRoom(
          room,
          winnerSide,
          "pes_etti",
          `${loserName} resigned. ${winnerName} wins!`
        );
      }
    });
    ws.on("close", () => {
      allSockets.delete(ws);
      const usernameKey = socketUserMap.get(ws);
      socketUserMap.delete(ws);
      if (usernameKey) {
        const prevLen = queue.length;
        queue = queue.filter((q) => q.ws !== ws);
        if (queue.length !== prevLen) {
          broadcastQueueStatus();
        }
        const matchId = userRoomMap.get(usernameKey);
        if (matchId) {
          const room = activeRooms.get(matchId);
          if (room && room.status === "active") {
            if (room.light.usernameKey === usernameKey && room.light.ws === ws) {
              room.light.ws = null;
            }
            if (room.dark.usernameKey === usernameKey && room.dark.ws === ws) {
              room.dark.ws = null;
            }
          }
        }
      }
    });
  });
  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Hisar 7x7 server listening on http://0.0.0.0:${PORT}`);
  });
}
startServer();
