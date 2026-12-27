import React from 'react';
import { PIECE_INFO } from '../engine/rules';
import { PromotionType, Side } from '../types/game';
import { PieceIcon } from './PieceIcon';

interface PromotionModalProps {
  side: Side;
  onSelect: (type: PromotionType) => void;
  onCancel: () => void;
}

const OPTIONS: PromotionType[] = ['topcu', 'cekirge', 'kama'];

export const PromotionModal: React.FC<PromotionModalProps> = ({
  side,
  onSelect,
  onCancel,
}) => {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-[2px] p-4"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-sm bg-[#272522] border border-white/12 rounded-lg p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="text-base font-bold text-[#f1efe9]">Piece Promotion</h3>
        <p className="text-xs text-[#9e9b93] mt-1">
          Choose which piece to promote into on the back rank:
        </p>

        <div className="grid grid-cols-3 gap-3 mt-4">
          {OPTIONS.map((type) => (
            <button
              key={type}
              type="button"
              onClick={() => onSelect(type)}
              className="flex flex-col items-center gap-2 p-3 rounded-md bg-[#312e2a] hover:bg-[#3c3934] border border-white/10 hover:border-[#81b64c] transition-colors cursor-pointer"
            >
              <div className="w-12 h-12">
                <PieceIcon type={type} side={side} />
              </div>
              <span className="text-sm font-semibold text-[#f1efe9] whitespace-nowrap">
                {PIECE_INFO[type].name}
              </span>
              <span className="text-[11px] font-mono text-[#81b64c] tabular-nums">
                {PIECE_INFO[type].points} pts
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
