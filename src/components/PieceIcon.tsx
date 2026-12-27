import React from 'react';
import { PieceType, Side } from '../types/game';

interface PieceIconProps {
  type: PieceType;
  side: Side;
  className?: string;
}

export const PieceIcon: React.FC<PieceIconProps> = ({ type, side, className = 'w-full h-full' }) => {
  const isLight = side === 'light';
  const fill = isLight ? '#F7F4EC' : '#262421';
  const stroke = isLight ? '#23201D' : '#141210';
  const detail = isLight ? '#3B3631' : '#DFDBD0';
  const highlight = isLight ? '#FFFFFF' : '#45413C';

  return (
    <svg
      viewBox="0 0 64 64"
      className={className}
      aria-label={`${side === 'light' ? 'Beyaz' : 'Siyah'} ${type}`}
      style={{
        filter: 'drop-shadow(0 2px 3px rgba(0, 0, 0, 0.36))',
      }}
    >
      {type === 'kale' && (
        <g>
          {/* Base pedestal */}
          <path
            d="M12 52 L52 52 L50 45 L14 45 Z"
            fill={fill}
            stroke={stroke}
            strokeWidth="2.6"
            strokeLinejoin="round"
          />
          {/* Main bastion walls */}
          <path
            d="M16 45 L18 22 L13 22 L13 13 L21 13 L21 18 L27 18 L27 11 L37 11 L37 18 L43 18 L43 13 L51 13 L51 22 L46 22 L48 45 Z"
            fill={fill}
            stroke={stroke}
            strokeWidth="2.6"
            strokeLinejoin="round"
          />
          {/* Top sheen */}
          <line x1="20" y1="22" x2="44" y2="22" stroke={highlight} strokeWidth="2" strokeLinecap="round" opacity="0.55" />
          {/* Central Citadel Diamond Core */}
          <polygon
            points="32,25 39,33 32,41 25,33"
            fill={detail}
          />
          <circle cx="32" cy="33" r="2.6" fill={isLight ? '#D97706' : '#F59E0B'} />
        </g>
      )}

      {type === 'topcu' && (
        <g>
          {/* Cannon Barrel angled slightly upward */}
          <path
            d="M13 33 L49 16 L54 24 L20 42 Z"
            fill={fill}
            stroke={stroke}
            strokeWidth="2.6"
            strokeLinejoin="round"
          />
          {/* Muzzle ring */}
          <line x1="47" y1="17" x2="52" y2="25" stroke={detail} strokeWidth="2.4" strokeLinecap="round" />
          {/* Carriage base */}
          <path
            d="M14 48 L48 48 L43 39 L19 39 Z"
            fill={fill}
            stroke={stroke}
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          {/* Wheel */}
          <circle cx="24" cy="43" r="8.5" fill={fill} stroke={stroke} strokeWidth="2.6" />
          <circle cx="24" cy="43" r="3.4" fill={detail} />
          {/* Breach knob */}
          <circle cx="14" cy="36" r="3.5" fill={fill} stroke={stroke} strokeWidth="2.2" />
        </g>
      )}

      {type === 'cekirge' && (
        <g>
          {/* Twin spring / leap legs base */}
          <path
            d="M14 50 L25 34 L32 42 L39 34 L50 50 L41 50 L32 39 L23 50 Z"
            fill={fill}
            stroke={stroke}
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          {/* Upper leaping chevron wings */}
          <path
            d="M12 31 L32 11 L52 31 L44 35 L32 22 L20 35 Z"
            fill={fill}
            stroke={stroke}
            strokeWidth="2.6"
            strokeLinejoin="round"
          />
          {/* Center energy core */}
          <circle cx="32" cy="29" r="4.2" fill={detail} />
          <path d="M26 20 L32 14 L38 20" fill="none" stroke={highlight} strokeWidth="1.8" strokeLinecap="round" opacity="0.6" />
        </g>
      )}

      {type === 'kama' && (
        <g>
          {/* X-crossed diagonal blades */}
          <path
            d="M14 14 L25 18 L32 27 L39 18 L50 14 L46 25 L37 32 L46 39 L50 50 L39 46 L32 37 L25 46 L14 50 L18 39 L27 32 L18 25 Z"
            fill={fill}
            stroke={stroke}
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          {/* Center diamond hilt */}
          <polygon
            points="32,24 40,32 32,40 24,32"
            fill={detail}
            stroke={stroke}
            strokeWidth="1.8"
          />
          <circle cx="32" cy="32" r="2.2" fill={fill} />
        </g>
      )}

      {type === 'muhafiz' && (
        <g>
          {/* Tower shield body */}
          <path
            d="M15 14 L49 14 L49 32 C49 43 39 50 32 53 C25 50 15 43 15 32 Z"
            fill={fill}
            stroke={stroke}
            strokeWidth="2.6"
            strokeLinejoin="round"
          />
          {/* Inner shield crest */}
          <path
            d="M32 18 L32 47 M21 26 L43 26"
            stroke={detail}
            strokeWidth="3"
            strokeLinecap="round"
          />
          {/* Top corner rivets */}
          <circle cx="21" cy="20" r="1.8" fill={detail} />
          <circle cx="43" cy="20" r="1.8" fill={detail} />
        </g>
      )}

      {type === 'oncu' && (
        <g>
          {/* Lateral wing base (shows left/right step) */}
          <path
            d="M13 48 L51 48 L47 38 L17 38 Z"
            fill={fill}
            stroke={stroke}
            strokeWidth="2.6"
            strokeLinejoin="round"
          />
          {/* Forward vanguard wedge */}
          <path
            d="M32 14 L47 36 L38 36 L38 42 L26 42 L26 36 L17 36 Z"
            fill={fill}
            stroke={stroke}
            strokeWidth="2.6"
            strokeLinejoin="round"
          />
          {/* Directional chevron stripe */}
          <path
            d="M26 31 L32 23 L38 31"
            fill="none"
            stroke={detail}
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      )}

      {type === 'sqoot' && (
        <g>
          {/* Royal pedestal base */}
          <path
            d="M15 53 L49 53 L46 47 L18 47 Z"
            fill={fill}
            stroke={stroke}
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          {/* 8-directional compass starburst showing orthogonal & diagonal 3-step power */}
          <path
            d="M32 7 L37 20 L50 14 L44 27 L57 32 L44 37 L49 48 L37 43 L32 49 L27 43 L15 48 L20 37 L7 32 L20 27 L14 14 L27 20 Z"
            fill={fill}
            stroke={stroke}
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          {/* Inner dark diamond crest */}
          <polygon
            points="32,20 44,32 32,44 20,32"
            fill={detail}
            stroke={stroke}
            strokeWidth="1.6"
          />
          {/* Promoted Scout chevron + crown gem */}
          <path
            d="M26 34 L32 25 L38 34"
            fill="none"
            stroke={fill}
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="32" cy="36.5" r="2.6" fill={isLight ? '#D97706' : '#F59E0B'} />
        </g>
      )}

      {type === 'guardian' && (
        <g>
          {/* Full-length orthogonal cross spears (vertical & horizontal sweep power) */}
          <path
            d="M32 6 L37 15 L34.5 15 L34.5 28 L49 28 L49 25.5 L58 32 L49 38.5 L49 36 L34.5 36 L34.5 49 L37 49 L32 58 L27 49 L29.5 49 L29.5 36 L15 36 L15 38.5 L6 32 L15 25.5 L15 28 L29.5 28 L29.5 15 L27 15 Z"
            fill={fill}
            stroke={stroke}
            strokeWidth="2.3"
            strokeLinejoin="round"
          />
          {/* Reinforced royal tower shield core */}
          <path
            d="M19 19 L45 19 L45 33 C45 42 37.5 47.5 32 50 C26.5 47.5 19 42 19 33 Z"
            fill={fill}
            stroke={stroke}
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          {/* Inner orthogonal shield cross */}
          <path
            d="M32 22 L32 45 M22.5 31.5 L41.5 31.5"
            stroke={detail}
            strokeWidth="3.2"
            strokeLinecap="round"
          />
          {/* Gold core emblem matching promoted 7-pt status */}
          <polygon
            points="32,26.5 36.8,31.5 32,36.5 27.2,31.5"
            fill={isLight ? '#D97706' : '#F59E0B'}
            stroke={stroke}
            strokeWidth="1.5"
          />
          {/* Top corner crown rivets */}
          <circle cx="23.5" cy="23.5" r="1.7" fill={detail} />
          <circle cx="40.5" cy="23.5" r="1.7" fill={detail} />
        </g>
      )}

      {type === 'frog' && (
        <g>
          {/* Royal pedestal base */}
          <path
            d="M14 53 L50 53 L47 47 L17 47 Z"
            fill={fill}
            stroke={stroke}
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          {/* Splayed leaping hind legs */}
          <path
            d="M11 46 C8 38 11 29 19 29 L22 36 C17 37 16 42 20 47 Z"
            fill={fill}
            stroke={stroke}
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          <path
            d="M53 46 C56 38 53 29 45 29 L42 36 C47 37 48 42 44 47 Z"
            fill={fill}
            stroke={stroke}
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          {/* Broad frog torso & head */}
          <path
            d="M18 47 C17 36 20 26 26 22 C28 15 36 15 38 22 C44 26 47 36 46 47 Z"
            fill={fill}
            stroke={stroke}
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          {/* Prominent raised frog eyes */}
          <circle cx="24" cy="20" r="6.2" fill={fill} stroke={stroke} strokeWidth="2.4" />
          <circle cx="40" cy="20" r="6.2" fill={fill} stroke={stroke} strokeWidth="2.4" />
          <circle cx="24" cy="20" r="2.7" fill={isLight ? '#D97706' : '#F59E0B'} />
          <circle cx="40" cy="20" r="2.7" fill={isLight ? '#D97706' : '#F59E0B'} />
          {/* Smile / jaw line */}
          <path
            d="M23 31 Q32 36 41 31"
            fill="none"
            stroke={detail}
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          {/* Diagonal leap chevron emblem linking back to Hopper */}
          <path
            d="M26 42 L32 35 L38 42"
            fill="none"
            stroke={detail}
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="32" cy="43.5" r="2.2" fill={isLight ? '#D97706' : '#F59E0B'} />
        </g>
      )}
    </svg>
  );
};
