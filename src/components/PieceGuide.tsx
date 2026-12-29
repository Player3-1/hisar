import React from 'react';
import { PIECE_INFO } from '../engine/rules';
import { PieceType } from '../types/game';
import { PieceIcon } from './PieceIcon';

const PIECE_ORDER: PieceType[] = ['kale', 'guardian', 'sqoot', 'frog', 'topcu', 'kama', 'cekirge', 'muhafiz', 'oncu'];

// 7x7 mini diagram centered at (3,3) so all ranges fit cleanly
function getDiagramCells(type: PieceType): {
  dots: Set<string>;
  captures: Set<string>;
} {
  const dots = new Set<string>();
  const captures = new Set<string>();

  if (type === 'kale') {
    ['2,3', '4,3', '3,2', '3,4'].forEach((k) => dots.add(k));
  } else if (type === 'topcu') {
    ['2,3', '1,3', '4,3', '5,3', '6,3', '3,1', '3,2', '3,5', '3,6'].forEach((k) =>
      dots.add(k)
    );
    captures.add('3,4');
    captures.add('0,3');
  } else if (type === 'kama') {
    ['1,1', '2,2', '2,4', '4,2', '5,1', '4,4', '5,5'].forEach((k) => dots.add(k));
    captures.add('1,5');
  } else if (type === 'cekirge') {
    ['2,3', '4,3', '2,2', '4,2', '4,4'].forEach((k) => dots.add(k));
    captures.add('2,4');
  } else if (type === 'muhafiz') {
    dots.add('2,3');
    captures.add('2,2');
    captures.add('2,4');
  } else if (type === 'oncu') {
    dots.add('2,3');
    captures.add('2,2');
    captures.add('2,4');
  } else if (type === 'sqoot') {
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
      for (let s = 1; s <= 3; s++) {
        const nr = 3 + dr * s;
        const nc = 3 + dc * s;
        if (nr >= 0 && nr < 7 && nc >= 0 && nc < 7) {
          dots.add(`${nr},${nc}`);
        }
      }
    }
    dots.delete('0,6');
    captures.add('0,6');
    dots.delete('3,6');
    captures.add('3,6');
  } else if (type === 'guardian') {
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
      for (let s = 1; s < 7; s++) {
        const nr = 3 + dr * s;
        const nc = 3 + dc * s;
        if (nr >= 0 && nr < 7 && nc >= 0 && nc < 7) {
          dots.add(`${nr},${nc}`);
        }
      }
    }
    ['0,3', '3,6', '0,0'].forEach((k) => {
      dots.delete(k);
      captures.add(k);
    });
  } else if (type === 'frog') {
    ['2,3', '4,3', '3,2', '3,4', '2,2', '2,4', '4,2', '4,4', '1,1', '5,1', '5,5'].forEach((k) =>
      dots.add(k)
    );
    captures.add('1,5');
  }

  return { dots, captures };
}

export const PieceGuide: React.FC = () => {
  return (
    <div className="space-y-4">
      <div className="p-3 rounded-md bg-[#1f1e1b] border border-white/8 text-xs text-[#cfccc4] leading-relaxed space-y-1.5">
        <p className="font-semibold text-[#f1efe9]">Piece Values & Core Concept</p>
        <p>
          Each piece carries a tactical point value. Win favorable exchanges to build an
          advantage, or strike directly at the enemy{' '}
          <span className="text-[#f1efe9] font-semibold">Castle</span> to end the game on the spot.
        </p>
      </div>

      <div className="space-y-3">
        {PIECE_ORDER.map((type) => {
          const info = PIECE_INFO[type];
          const diagram = getDiagramCells(type);

          return (
            <div
              key={type}
              className="p-3 rounded-md bg-[#1f1e1b] border border-white/8 flex items-start gap-3"
            >
              {/* 7x7 Mini Movement Diagram */}
              <div className="grid grid-cols-7 grid-rows-7 w-[98px] h-[98px] shrink-0 rounded-[4px] overflow-hidden ring-1 ring-black/40">
                {Array.from({ length: 49 }).map((_, idx) => {
                  const r = Math.floor(idx / 7);
                  const c = idx % 7;
                  const key = `${r},${c}`;
                  const isLight = (r + c) % 2 === 0;
                  const isCenter = r === 3 && c === 3;
                  const isDot = diagram.dots.has(key);
                  const isCapture = diagram.captures.has(key);

                  return (
                    <div
                      key={key}
                      className="relative flex items-center justify-center"
                      style={{
                        backgroundColor: isLight ? '#EEEED2' : '#769656',
                      }}
                    >
                      {isCenter && (
                        <div className="w-[88%] h-[88%]">
                          <PieceIcon type={type} side="light" />
                        </div>
                      )}
                      {isDot && (
                        <div className="w-[38%] h-[38%] rounded-full bg-black/30" />
                      )}
                      {isCapture && (
                        <div className="w-[86%] h-[86%] flex items-center justify-center relative">
                          <PieceIcon type="oncu" side="dark" />
                          <div className="absolute inset-0 rounded-full border-2 border-[#dc2626]" />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-sm font-bold text-[#f1efe9]">{info.name}</span>
                    <span className="text-xs font-mono font-semibold text-[#81b64c] tabular-nums">
                      {info.points !== null ? `${info.points} pts` : 'Target'}
                    </span>
                  </div>
                  <span className="text-[11px] font-mono text-[#9e9b93] shrink-0">
                    {info.shortCode}
                  </span>
                </div>
                <p className="text-xs text-[#cfccc4] mt-1 leading-relaxed">{info.moveRule}</p>
                <p className="text-[11px] text-[#9e9b93] mt-1 leading-relaxed">{info.captureRule}</p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
