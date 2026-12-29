import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BOARD_SIZE, FILES, RANKS, getMovesForPiece } from '../engine/rules';
import { BoardArrow, BoardTheme, Coord, Move, MoveBadge, MoveRecord, Piece, Side } from '../types/game';
import { PieceIcon } from './PieceIcon';

interface GameBoardProps {
  board: (Piece | null)[][];
  theme: BoardTheme;
  flipped: boolean;
  turn: Side;
  canInteract: boolean;
  selected: Coord | null;
  legalMovesForSelected: Move[];
  lastMove: Move | null;
  history?: MoveRecord[];
  hintMove?: Move | null;
  moveBadge?: MoveBadge | null;
  onSelectSquare: (coord: Coord) => void;
  onExecuteMove: (move: Move) => void;
}

interface DragRenderState {
  piece: Piece;
  from: Coord;
  x: number;
  y: number;
  isDragging: boolean;
}

interface DragSession {
  piece: Piece;
  from: Coord;
  wasAlreadySelected: boolean;
  startX: number;
  startY: number;
  isDragging: boolean;
  moves: Move[];
}

interface RightDragState {
  from: Coord;
  to: Coord;
}

export const GameBoard: React.FC<GameBoardProps> = ({
  board,
  theme,
  flipped,
  turn,
  canInteract,
  selected,
  legalMovesForSelected,
  lastMove,
  history,
  hintMove = null,
  moveBadge = null,
  onSelectSquare,
  onExecuteMove,
}) => {
  const boardRef = useRef<HTMLDivElement>(null);
  const dragSessionRef = useRef<DragSession | null>(null);
  const skipGlideIdRef = useRef<string | null>(null);
  const rightDragRef = useRef<RightDragState | null>(null);

  const [isPointerActive, setIsPointerActive] = useState(false);
  const [dragRender, setDragRender] = useState<DragRenderState | null>(null);
  const [hoverSquare, setHoverSquare] = useState<Coord | null>(null);
  const [markedSquares, setMarkedSquares] = useState<Set<string>>(new Set());
  const [arrows, setArrows] = useState<BoardArrow[]>([]);
  const [rightDragPreview, setRightDragPreview] = useState<RightDragState | null>(null);

  const onExecuteMoveRef = useRef(onExecuteMove);
  const onSelectSquareRef = useRef(onSelectSquare);
  const flippedRef = useRef(flipped);
  onExecuteMoveRef.current = onExecuteMove;
  onSelectSquareRef.current = onSelectSquare;
  flippedRef.current = flipped;

  const toVisual = (row: number, col: number) => ({
    vRow: flipped ? BOARD_SIZE - 1 - row : row,
    vCol: flipped ? BOARD_SIZE - 1 - col : col,
  });

  const getCoordFromPoint = (clientX: number, clientY: number): Coord | null => {
    const el = boardRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (
      clientX < rect.left ||
      clientX > rect.right ||
      clientY < rect.top ||
      clientY > rect.bottom
    ) {
      return null;
    }
    const vCol = Math.min(
      BOARD_SIZE - 1,
      Math.max(0, Math.floor(((clientX - rect.left) / rect.width) * BOARD_SIZE))
    );
    const vRow = Math.min(
      BOARD_SIZE - 1,
      Math.max(0, Math.floor(((clientY - rect.top) / rect.height) * BOARD_SIZE))
    );
    const isFlipped = flippedRef.current;
    return {
      row: isFlipped ? BOARD_SIZE - 1 - vRow : vRow,
      col: isFlipped ? BOARD_SIZE - 1 - vCol : vCol,
    };
  };

  // Deduplicate target squares for display
  const targetMap = useMemo(() => {
    const map = new Map<string, Move>();
    for (const m of legalMovesForSelected) {
      const key = `${m.to.row},${m.to.col}`;
      if (!map.has(key)) {
        map.set(key, m);
      }
    }
    return map;
  }, [legalMovesForSelected]);

  // Flatten pieces with coordinates for GPU-gliding keyed layer
  const activePieces = useMemo(() => {
    const list: { piece: Piece; row: number; col: number }[] = [];
    for (let r = 0; r < BOARD_SIZE; r++) {
      for (let c = 0; c < BOARD_SIZE; c++) {
        const p = board[r][c];
        if (p) {
          list.push({ piece: p, row: r, col: c });
        }
      }
    }
    return list;
  }, [board]);

  // Clear skipGlide flag after the drop frame renders
  useEffect(() => {
    if (skipGlideIdRef.current) {
      const id = requestAnimationFrame(() => {
        skipGlideIdRef.current = null;
      });
      return () => cancelAnimationFrame(id);
    }
  }, [board]);

  // Single-mount window pointer listeners for left-drag piece move
  useEffect(() => {
    if (!isPointerActive) return;

    const handlePointerMove = (e: PointerEvent) => {
      const session = dragSessionRef.current;
      if (!session) return;

      const dist = Math.hypot(e.clientX - session.startX, e.clientY - session.startY);
      if (!session.isDragging && dist > 4) {
        session.isDragging = true;
      }

      setDragRender({
        piece: session.piece,
        from: session.from,
        x: e.clientX,
        y: e.clientY,
        isDragging: session.isDragging,
      });

      if (session.isDragging) {
        setHoverSquare(getCoordFromPoint(e.clientX, e.clientY));
      }
    };

    const finishDrag = (clientX: number, clientY: number) => {
      const session = dragSessionRef.current;
      dragSessionRef.current = null;
      setIsPointerActive(false);
      setDragRender(null);
      setHoverSquare(null);

      if (!session) return;

      if (session.isDragging) {
        const dropCoord = getCoordFromPoint(clientX, clientY);
        if (dropCoord) {
          const matchingMove = session.moves.find(
            (m) => m.to.row === dropCoord.row && m.to.col === dropCoord.col
          );
          if (matchingMove) {
            skipGlideIdRef.current = session.piece.id;
            onExecuteMoveRef.current(matchingMove);
          }
        }
      } else if (session.wasAlreadySelected) {
        onSelectSquareRef.current(session.from);
      }
    };

    const handlePointerUp = (e: PointerEvent) => finishDrag(e.clientX, e.clientY);
    const handlePointerCancel = () => {
      dragSessionRef.current = null;
      setIsPointerActive(false);
      setDragRender(null);
      setHoverSquare(null);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerCancel);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerCancel);
    };
  }, [isPointerActive]);

  // Right-click arrow & square highlight listeners
  useEffect(() => {
    if (!rightDragPreview) return;

    const handleRightMove = (e: PointerEvent) => {
      const current = rightDragRef.current;
      if (!current) return;
      const coord = getCoordFromPoint(e.clientX, e.clientY);
      if (coord && (coord.row !== current.to.row || coord.col !== current.to.col)) {
        const updated = { from: current.from, to: coord };
        rightDragRef.current = updated;
        setRightDragPreview(updated);
      }
    };

    const handleRightUp = (e: PointerEvent) => {
      const current = rightDragRef.current;
      rightDragRef.current = null;
      setRightDragPreview(null);
      if (!current) return;

      const dropCoord = getCoordFromPoint(e.clientX, e.clientY) ?? current.to;
      if (dropCoord.row === current.from.row && dropCoord.col === current.from.col) {
        // Right-click without drag -> toggle square highlight
        const key = `${dropCoord.row},${dropCoord.col}`;
        setMarkedSquares((prev) => {
          const next = new Set(prev);
          if (next.has(key)) next.delete(key);
          else next.add(key);
          return next;
        });
      } else {
        // Right-drag -> toggle arrow
        setArrows((prev) => {
          const exists = prev.some(
            (a) =>
              a.from.row === current.from.row &&
              a.from.col === current.from.col &&
              a.to.row === dropCoord.row &&
              a.to.col === dropCoord.col
          );
          if (exists) {
            return prev.filter(
              (a) =>
                !(
                  a.from.row === current.from.row &&
                  a.from.col === current.from.col &&
                  a.to.row === dropCoord.row &&
                  a.to.col === dropCoord.col
                )
            );
          }
          return [...prev, { from: current.from, to: dropCoord }];
        });
      }
    };

    window.addEventListener('pointermove', handleRightMove);
    window.addEventListener('pointerup', handleRightUp);
    window.addEventListener('pointercancel', handleRightUp);
    return () => {
      window.removeEventListener('pointermove', handleRightMove);
      window.removeEventListener('pointerup', handleRightUp);
      window.removeEventListener('pointercancel', handleRightUp);
    };
  }, [Boolean(rightDragPreview)]);

  const handleSquarePointerDown = (e: React.PointerEvent, row: number, col: number) => {
    if (e.button === 2) {
      e.preventDefault();
      const start = { from: { row, col }, to: { row, col } };
      rightDragRef.current = start;
      setRightDragPreview(start);
      return;
    }
    if (e.button !== 0) return;

    e.preventDefault();

    // Left click clears right-click arrows and highlights (Chess.com behavior)
    if (markedSquares.size > 0) {
      setMarkedSquares(new Set());
    }
    if (arrows.length > 0) {
      setArrows([]);
    }

    const clickedPiece = board[row][col];
    const targetMove = targetMap.get(`${row},${col}`);

    // Click-to-move to a legal square
    if (targetMove && selected && !(selected.row === row && selected.col === col)) {
      onExecuteMove(targetMove);
      return;
    }

    // Start selection & drag session on friendly piece
    if (canInteract && clickedPiece && clickedPiece.side === turn) {
      const isAlreadySelected = selected?.row === row && selected?.col === col;
      if (!isAlreadySelected) {
        onSelectSquare({ row, col });
      }
      const moves = getMovesForPiece(board, { row, col }, true, history);
      dragSessionRef.current = {
        piece: clickedPiece,
        from: { row, col },
        wasAlreadySelected: isAlreadySelected,
        startX: e.clientX,
        startY: e.clientY,
        isDragging: false,
        moves,
      };
      setDragRender({
        piece: clickedPiece,
        from: { row, col },
        x: e.clientX,
        y: e.clientY,
        isDragging: false,
      });
      setIsPointerActive(true);
    } else {
      onSelectSquare({ row, col });
    }
  };

  const boardSizePx = boardRef.current?.getBoundingClientRect().width ?? 560;
  const dragPieceSize = boardSizePx / BOARD_SIZE;

  const computeArrowGeom = (from: Coord, to: Coord) => {
    const fromV = toVisual(from.row, from.col);
    const toV = toVisual(to.row, to.col);
    const cell = 100 / BOARD_SIZE;
    const x1 = (fromV.vCol + 0.5) * cell;
    const y1 = (fromV.vRow + 0.5) * cell;
    const tx = (toV.vCol + 0.5) * cell;
    const ty = (toV.vRow + 0.5) * cell;
    const dx = tx - x1;
    const dy = ty - y1;
    const len = Math.hypot(dx, dy) || 1;
    const shorten = 2.4;
    return {
      x1,
      y1,
      x2: tx - (dx / len) * shorten,
      y2: ty - (dy / len) * shorten,
    };
  };

  const hintArrow = useMemo(() => {
    if (!hintMove) return null;
    return computeArrowGeom(hintMove.from, hintMove.to);
  }, [hintMove, flipped]);

  const renderedArrows = useMemo(() => {
    const list: { key: string; geom: ReturnType<typeof computeArrowGeom>; preview: boolean }[] =
      arrows.map((a, i) => ({
        key: `arrow-${a.from.row}-${a.from.col}-${a.to.row}-${a.to.col}-${i}`,
        geom: computeArrowGeom(a.from, a.to),
        preview: false,
      }));
    if (
      rightDragPreview &&
      (rightDragPreview.from.row !== rightDragPreview.to.row ||
        rightDragPreview.from.col !== rightDragPreview.to.col)
    ) {
      list.push({
        key: 'arrow-preview',
        geom: computeArrowGeom(rightDragPreview.from, rightDragPreview.to),
        preview: true,
      });
    }
    return list;
  }, [arrows, rightDragPreview, flipped]);

  return (
    <div
      className="relative w-full aspect-square select-none"
      onDragStart={(e) => e.preventDefault()}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div
        ref={boardRef}
        className="absolute inset-0 rounded-[6px] overflow-hidden shadow-[0_12px_36px_rgba(0,0,0,0.45)] ring-1 ring-black/40 touch-none"
      >
        {/* 7x7 Grid Squares */}
        <div className="grid grid-cols-7 grid-rows-7 w-full h-full">
          {Array.from({ length: BOARD_SIZE * BOARD_SIZE }).map((_, idx) => {
            const vRow = Math.floor(idx / BOARD_SIZE);
            const vCol = idx % BOARD_SIZE;
            const row = flipped ? BOARD_SIZE - 1 - vRow : vRow;
            const col = flipped ? BOARD_SIZE - 1 - vCol : vCol;

            const isLightSquare = (row + col) % 2 === 0;
            const bgColor = isLightSquare ? theme.lightSquare : theme.darkSquare;
            const coordColor = isLightSquare ? theme.lightCoord : theme.darkCoord;

            const isSelected = selected?.row === row && selected?.col === col;
            const isLastFrom = lastMove?.from.row === row && lastMove?.from.col === col;
            const isLastTo = lastMove?.to.row === row && lastMove?.to.col === col;
            const isHintFrom = hintMove?.from.row === row && hintMove?.from.col === col;
            const isHintTo = hintMove?.to.row === row && hintMove?.to.col === col;
            const isTarget = targetMap.has(`${row},${col}`);
            const pieceAtSquare = board[row][col];
            const isCaptureTarget = isTarget && pieceAtSquare !== null;
            const isHoveredDrag =
              dragRender?.isDragging &&
              hoverSquare?.row === row &&
              hoverSquare?.col === col;
            const isMarked = markedSquares.has(`${row},${col}`);

            const showRank = vCol === 0;
            const showFile = vRow === BOARD_SIZE - 1;
            const isMovableFriendly = canInteract && pieceAtSquare?.side === turn;

            return (
              <div
                key={`${row}-${col}`}
                onPointerDown={(e) => handleSquarePointerDown(e, row, col)}
                className={`relative w-full h-full flex items-center justify-center ${
                  isMovableFriendly
                    ? 'cursor-grab active:cursor-grabbing'
                    : isTarget
                    ? 'cursor-pointer'
                    : 'cursor-default'
                }`}
                style={{ backgroundColor: bgColor }}
              >
                {/* Last Move & Selection Highlights */}
                {(isLastFrom || isLastTo) && !isSelected && (
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={{ backgroundColor: theme.lastMove }}
                  />
                )}
                {isSelected && (
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={{ backgroundColor: theme.selected }}
                  />
                )}
                {(isHintFrom || isHintTo) && (
                  <div className="absolute inset-0 pointer-events-none ring-inset ring-[3px] ring-[#16a34a] bg-[#22c55e]/20" />
                )}
                {isMarked && (
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={{ backgroundColor: 'rgba(235, 97, 80, 0.72)' }}
                  />
                )}
                {isHoveredDrag && (
                  <div className="absolute inset-0 pointer-events-none ring-inset ring-[3px] ring-white/75" />
                )}

                {/* Rank Coordinate (1–7) */}
                {showRank && (
                  <span
                    className="absolute top-[3px] left-[4px] text-[11px] font-bold leading-none pointer-events-none"
                    style={{ color: coordColor }}
                  >
                    {RANKS[row]}
                  </span>
                )}

                {/* File Coordinate (a–g) */}
                {showFile && (
                  <span
                    className="absolute bottom-[3px] right-[4px] text-[11px] font-bold leading-none pointer-events-none"
                    style={{ color: coordColor }}
                  >
                    {FILES[col]}
                  </span>
                )}

                {/* Legal Move Indicators */}
                {isTarget && !isCaptureTarget && (
                  <div
                    className="w-[30%] h-[30%] rounded-full pointer-events-none z-20"
                    style={{ backgroundColor: 'rgba(0, 0, 0, 0.2)' }}
                  />
                )}
                {isCaptureTarget && (
                  <div
                    className="absolute inset-[6%] rounded-full pointer-events-none z-20 border-[5px] sm:border-[6px]"
                    style={{ borderColor: 'rgba(0, 0, 0, 0.24)' }}
                  />
                )}
              </div>
            );
          })}
        </div>

        {/* Right-Click Arrows & Tutorial Hint Arrow Overlay */}
        {(renderedArrows.length > 0 || hintArrow) && (
          <svg
            viewBox="0 0 100 100"
            className="absolute inset-0 w-full h-full pointer-events-none z-30"
          >
            <defs>
              <marker
                id="user-arrowhead"
                markerWidth="3.6"
                markerHeight="3.6"
                refX="2.2"
                refY="1.8"
                orient="auto"
              >
                <polygon points="0 0, 3.6 1.8, 0 3.6" fill="rgba(255, 170, 0, 0.86)" />
              </marker>
              <marker
                id="hint-arrowhead"
                markerWidth="3.6"
                markerHeight="3.6"
                refX="2.2"
                refY="1.8"
                orient="auto"
              >
                <polygon points="0 0, 3.6 1.8, 0 3.6" fill="rgba(22, 163, 74, 0.9)" />
              </marker>
            </defs>

            {renderedArrows.map(({ key, geom, preview }) => (
              <line
                key={key}
                x1={geom.x1}
                y1={geom.y1}
                x2={geom.x2}
                y2={geom.y2}
                stroke={preview ? 'rgba(255, 170, 0, 0.55)' : 'rgba(255, 170, 0, 0.82)'}
                strokeWidth="2.5"
                strokeLinecap="round"
                markerEnd="url(#user-arrowhead)"
              />
            ))}

            {hintArrow && (
              <line
                x1={hintArrow.x1}
                y1={hintArrow.y1}
                x2={hintArrow.x2}
                y2={hintArrow.y2}
                stroke="rgba(22, 163, 74, 0.85)"
                strokeWidth="2.5"
                strokeLinecap="round"
                markerEnd="url(#hint-arrowhead)"
              />
            )}
          </svg>
        )}

        {/* GPU-Composited Gliding Piece Layer */}
        <div className="absolute inset-0 pointer-events-none z-10">
          {activePieces.map(({ piece, row, col }) => {
            const { vRow, vCol } = toVisual(row, col);
            const isBeingDragged =
              dragRender?.isDragging &&
              dragRender.from.row === row &&
              dragRender.from.col === col;
            const skipGlide = skipGlideIdRef.current === piece.id;

            return (
              <div
                key={piece.id}
                className={`${skipGlide ? '' : 'piece-glide'} absolute top-0 left-0 flex items-center justify-center`}
                style={{
                  width: `${100 / BOARD_SIZE}%`,
                  height: `${100 / BOARD_SIZE}%`,
                  transform: `translate3d(${vCol * 100}%, ${vRow * 100}%, 0)`,
                  opacity: isBeingDragged ? 0 : 1,
                }}
              >
                <PieceIcon type={piece.type} side={piece.side} className="w-[84%] h-[84%]" />
              </div>
            );
          })}
        </div>

        {/* Chess.com-Style Move Classification Badge Overlay */}
        {moveBadge && (() => {
          const { vRow, vCol } = toVisual(moveBadge.coord.row, moveBadge.coord.col);
          const isDoubleAscii =
            moveBadge.glyph === '!!' ||
            moveBadge.glyph === '??' ||
            moveBadge.glyph === '?!';
          const safeCellSize = Math.max(52, dragPieceSize || 72);
          const badgeFontSize = isDoubleAscii
            ? Math.max(14, Math.min(18, Math.round(safeCellSize * 0.24)))
            : Math.max(17, Math.min(23, Math.round(safeCellSize * 0.3)));

          return (
            <div
              className="absolute top-0 left-0 pointer-events-none z-40"
              style={{
                width: `${100 / BOARD_SIZE}%`,
                height: `${100 / BOARD_SIZE}%`,
                transform: `translate3d(${vCol * 100}%, ${vRow * 100}%, 0)`,
              }}
            >
              <div
                title={moveBadge.label}
                className="absolute top-[1%] right-[1%] w-[42%] h-[42%] min-w-[24px] min-h-[24px] rounded-full flex items-center justify-center font-black leading-none shadow-[0_2px_6px_rgba(0,0,0,0.65)] ring-2 ring-[#1c1b19]"
                style={{
                  backgroundColor: moveBadge.bgColor,
                  color: moveBadge.textColor,
                  fontSize: `${badgeFontSize}px`,
                }}
              >
                <span className="leading-none select-none">{moveBadge.glyph}</span>
              </div>
            </div>
          );
        })()}
      </div>

      {/* Floating Dragged Piece */}
      {dragRender?.isDragging && (
        <div
          className="fixed pointer-events-none z-50"
          style={{
            width: dragPieceSize,
            height: dragPieceSize,
            left: dragRender.x - dragPieceSize / 2,
            top: dragRender.y - dragPieceSize / 2,
            transform: 'scale(1.12)',
          }}
        >
          <PieceIcon type={dragRender.piece.type} side={dragRender.piece.side} />
        </div>
      )}
    </div>
  );
};
