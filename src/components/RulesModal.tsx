import React from 'react';
import { X } from 'lucide-react';
import { PIECE_INFO } from '../engine/rules';
import { PieceType } from '../types/game';
import { PieceGuide } from './PieceGuide';
import { PieceIcon } from './PieceIcon';

interface RulesModalProps {
  onClose: () => void;
}

const VALUE_SUMMARY: PieceType[] = ['oncu', 'muhafiz', 'cekirge', 'kama', 'topcu', 'frog', 'sqoot', 'guardian', 'kale'];

export const RulesModal: React.FC<RulesModalProps> = ({ onClose }) => {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-[2px] p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[85vh] bg-[#272522] border border-white/12 rounded-lg shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <h2 className="text-lg font-bold text-[#f1efe9]">How to Play — Hisar 7×7</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-[#9e9b93] hover:text-[#f1efe9] hover:bg-white/8 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto custom-scroll space-y-5">
          {/* Quick 3-step tutorial */}
          <div className="p-3.5 rounded-md bg-[#1f1e1b] border border-white/8 space-y-2.5 text-xs text-[#cfccc4] leading-relaxed">
            <p className="text-sm font-bold text-[#f1efe9]">Core Rules in 3 Steps</p>
            <p>
              <span className="font-semibold text-[#f1efe9]">1. Capture the Castle:</span> There
              is no check or checkmate. Capturing the opponent&apos;s Castle immediately wins the
              match — leaving your own Castle undefended is legal and risky!
            </p>
            <p>
              <span className="font-semibold text-[#f1efe9]">2. Click or Drag-and-Drop:</span>{' '}
              Selecting a piece highlights legal moves with dots and captures with rings. Right-click
              squares or drag with the right mouse button to draw tactical arrows.
            </p>
            <p>
              <span className="font-semibold text-[#f1efe9]">3. Material &amp; Promotion:</span>{' '}
              Trade up using point values. A Scout reaching the back rank automatically becomes a
              Sqoot (7 pts, moves 3 steps in all 8 directions). A Guard becomes a Guardian (7 pts,
              sweeps full rows and columns, capturing every enemy piece it passes over). A Hopper
              becomes a Frog (6 pts, steps 1 square in all 8 directions or leaps 2 squares
              diagonally over any piece).
            </p>
          </div>

          {/* Piece Point Values Strip */}
          <div>
            <p className="text-xs font-semibold text-[#b8b5ad] mb-2">Piece Point Values</p>
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
              {VALUE_SUMMARY.map((type) => {
                const info = PIECE_INFO[type];
                return (
                  <div
                    key={type}
                    className="p-2 rounded-md bg-[#1f1e1b] border border-white/8 flex flex-col items-center text-center gap-1"
                  >
                    <div className="w-8 h-8">
                      <PieceIcon type={type} side="light" />
                    </div>
                    <span className="text-[11px] font-bold text-[#f1efe9]">{info.name}</span>
                    <span className="text-[11px] font-mono text-[#81b64c] tabular-nums">
                      {info.points !== null ? `${info.points} pts` : 'Target'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <PieceGuide />
        </div>

        <div className="px-5 py-3.5 border-t border-white/10 bg-[#1f1e1b] flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="py-2 px-5 rounded-md bg-[#81b64c] hover:bg-[#8ec557] text-xs font-bold text-[#151811] transition-colors cursor-pointer"
          >
            Back to Board
          </button>
        </div>
      </div>
    </div>
  );
};
