import React from 'react';
import { motion } from 'framer-motion';
import { NexusLogo } from './NexusLogo';

interface BrandLoaderProps {
  label?: string;
  sublabel?: string;
  fullScreen?: boolean;
}

export const BrandLoader: React.FC<BrandLoaderProps> = ({
  label = 'Initializing Neural Vision Engine',
  sublabel = 'Connecting to YOLOv8 & OpenCV backend...',
  fullScreen = false,
}) => {
  return (
    <div
      className={`flex flex-col items-center justify-center gap-5 ${
        fullScreen ? 'fixed inset-0 z-[100] bg-[#07111F]' : 'py-16'
      }`}
    >
      <div className="relative flex items-center justify-center">
        <motion.div
          animate={{ rotate: 360 }}
          transition={{ duration: 4, repeat: Infinity, ease: 'linear' }}
          className="h-24 w-24 rounded-full border border-transparent border-t-[#00D9FF] border-r-[#806BFF]/70"
        />
        <motion.div
          animate={{ rotate: -360 }}
          transition={{ duration: 6, repeat: Infinity, ease: 'linear' }}
          className="absolute h-20 w-20 rounded-full border border-transparent border-b-[#287BFF] border-l-[#35E6A5]/60"
        />
        <div className="absolute">
          <NexusLogo size={46} showWordmark={false} animated />
        </div>
      </div>
      <div className="text-center">
        <p className="font-mono text-xs font-medium uppercase tracking-[0.2em] text-[#00D9FF]">
          {label}
        </p>
        <p className="mt-1.5 text-xs text-[var(--nx-text-secondary)]">{sublabel}</p>
      </div>
    </div>
  );
};
