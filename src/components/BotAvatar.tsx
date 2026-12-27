import React from 'react';
import { BotId } from '../types/game';

interface BotAvatarProps {
  id: BotId | 'human-1' | 'human-2';
  className?: string;
}

export const BotAvatar: React.FC<BotAvatarProps> = ({ id, className = 'w-10 h-10' }) => {
  if (id === 'human-1' || id === 'human-2') {
    const isOne = id === 'human-1';
    return (
      <div
        className={`${className} rounded-md flex items-center justify-center shrink-0 border border-white/10`}
        style={{ backgroundColor: isOne ? '#3B4232' : '#2E323A' }}
      >
        <svg viewBox="0 0 36 36" className="w-6 h-6">
          <circle cx="18" cy="13" r="5.5" fill={isOne ? '#F7F4EC' : '#A7B0C0'} />
          <path
            d="M8 29 C8 22.5 12.5 19.5 18 19.5 C23.5 19.5 28 22.5 28 29"
            fill={isOne ? '#F7F4EC' : '#A7B0C0'}
          />
        </svg>
      </div>
    );
  }

  const palettes: Record<BotId, { bg: string; fg: string; accent: string }> = {
    cirak: { bg: '#2C3A2B', fg: '#D9E8CE', accent: '#81B64C' },
    kalfa: { bg: '#2B3542', fg: '#DAE5F5', accent: '#60A5FA' },
    usta: { bg: '#422B29', fg: '#F8DCD8', accent: '#F87171' },
    buyukusta: { bg: '#3B2F1E', fg: '#F8E8C8', accent: '#F59E0B' },
  };

  const pal = palettes[id];

  return (
    <div
      className={`${className} rounded-md flex items-center justify-center shrink-0 border border-white/10`}
      style={{ backgroundColor: pal.bg }}
    >
      <svg viewBox="0 0 36 36" className="w-6 h-6">
        {id === 'cirak' && (
          <g>
            <rect x="8" y="10" width="20" height="17" rx="4" fill={pal.fg} />
            <circle cx="14" cy="18" r="2.2" fill={pal.bg} />
            <circle cx="22" cy="18" r="2.2" fill={pal.bg} />
            <path d="M18 5 L18 10" stroke={pal.accent} strokeWidth="2.5" strokeLinecap="round" />
            <circle cx="18" cy="5" r="2" fill={pal.accent} />
          </g>
        )}
        {id === 'kalfa' && (
          <g>
            <polygon points="18,6 29,14 25,28 11,28 7,14" fill={pal.fg} />
            <rect x="11" y="15" width="14" height="3.5" rx="1.5" fill={pal.bg} />
            <circle cx="14.5" cy="16.8" r="1.3" fill={pal.accent} />
            <circle cx="21.5" cy="16.8" r="1.3" fill={pal.accent} />
          </g>
        )}
        {id === 'usta' && (
          <g>
            <circle cx="18" cy="18" r="11" fill="none" stroke={pal.fg} strokeWidth="2.5" />
            <circle cx="18" cy="18" r="4.5" fill={pal.accent} />
            <line x1="18" y1="4" x2="18" y2="11" stroke={pal.fg} strokeWidth="2.5" strokeLinecap="round" />
            <line x1="18" y1="25" x2="18" y2="32" stroke={pal.fg} strokeWidth="2.5" strokeLinecap="round" />
            <line x1="4" y1="18" x2="11" y2="18" stroke={pal.fg} strokeWidth="2.5" strokeLinecap="round" />
            <line x1="25" y1="18" x2="32" y2="18" stroke={pal.fg} strokeWidth="2.5" strokeLinecap="round" />
          </g>
        )}
        {id === 'buyukusta' && (
          <g>
            <path d="M7 26 L9 12 L15 17 L18 9 L21 17 L27 12 L29 26 Z" fill={pal.accent} />
            <rect x="9" y="26" width="18" height="3.5" rx="1" fill={pal.fg} />
            <circle cx="18" cy="20" r="2.2" fill={pal.bg} />
          </g>
        )}
      </svg>
    </div>
  );
};
