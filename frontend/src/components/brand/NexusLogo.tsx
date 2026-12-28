import React from 'react';
import { motion } from 'framer-motion';

interface NexusLogoProps {
  size?: number;
  showWordmark?: boolean;
  animated?: boolean;
  className?: string;
}

export const NexusLogo: React.FC<NexusLogoProps> = ({
  size = 36,
  showWordmark = true,
  animated = false,
  className = '',
}) => {
  return (
    <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        {animated && (
          <span
            aria-hidden="true"
            className="nx-pulse-ring absolute inset-0 rounded-xl border border-[#00D9FF]/50"
          />
        )}
        <svg
          width={size}
          height={size}
          viewBox="0 0 64 64"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          role="img"
          aria-label="NEXUS VISION AI logo"
          className="relative z-10 drop-shadow-[0_0_14px_rgba(0,217,255,0.32)]"
        >
          <defs>
            <linearGradient id="nexusBrandGrad" x1="6" y1="6" x2="58" y2="58" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#00D9FF" />
              <stop offset="52%" stopColor="#287BFF" />
              <stop offset="100%" stopColor="#806BFF" />
            </linearGradient>
            <radialGradient id="nexusBrandGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#00D9FF" stopOpacity="0.4" />
              <stop offset="100%" stopColor="#07111F" stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect width="64" height="64" rx="16" fill="#07111F" />
          <rect
            x="2"
            y="2"
            width="60"
            height="60"
            rx="14"
            stroke="url(#nexusBrandGrad)"
            strokeOpacity="0.55"
            strokeWidth="1.5"
          />
          <circle cx="32" cy="32" r="24" fill="url(#nexusBrandGlow)" />
          <path
            d="M16 24V18a2 2 0 0 1 2-2h6M40 16h6a2 2 0 0 1 2 2v6M48 40v6a2 2 0 0 1-2 2h-6M24 48h-6a2 2 0 0 1-2-2v-6"
            stroke="url(#nexusBrandGrad)"
            strokeWidth="3.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {animated ? (
            <motion.polygon
              points="32,19 44,32 32,45 20,32"
              stroke="#00D9FF"
              strokeWidth="2"
              fill="#0B1728"
              fillOpacity="0.65"
              animate={{ rotate: [0, 360] }}
              transition={{ duration: 16, repeat: Infinity, ease: 'linear' }}
              style={{ originX: '32px', originY: '32px' }}
            />
          ) : (
            <polygon
              points="32,19 44,32 32,45 20,32"
              stroke="#00D9FF"
              strokeWidth="2"
              fill="#0B1728"
              fillOpacity="0.65"
            />
          )}
          <circle cx="32" cy="32" r="5.2" fill="url(#nexusBrandGrad)" />
          <circle cx="32" cy="32" r="2" fill="#F5F8FF" />
        </svg>
      </div>

      {showWordmark && (
        <div className="flex flex-col leading-none">
          <span
            className="font-semibold tracking-[0.12em] text-[var(--nx-text)]"
            style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: size * 0.42 }}
          >
            NEXUS
          </span>
          <span
            className="mt-0.5 font-mono font-medium tracking-[0.22em] text-[#00D9FF]"
            style={{ fontSize: Math.max(8, size * 0.23) }}
          >
            VISION AI
          </span>
        </div>
      )}
    </div>
  );
};
