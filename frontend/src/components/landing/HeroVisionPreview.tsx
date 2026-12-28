import React from 'react';
import { motion } from 'framer-motion';
import { Activity, Cpu, Radar, Scan } from 'lucide-react';

interface PreviewBox {
  id: string;
  label: string;
  score: string;
  color: string;
  left: string;
  top: string;
  width: string;
  height: string;
  delay: number;
}

const PREVIEW_BOXES: PreviewBox[] = [
  {
    id: 'person-1',
    label: 'PERSON',
    score: '0.94',
    color: '#00D9FF',
    left: '14%',
    top: '29%',
    width: '21%',
    height: '49%',
    delay: 0.35,
  },
  {
    id: 'car-1',
    label: 'CAR',
    score: '0.91',
    color: '#287BFF',
    left: '48%',
    top: '44%',
    width: '38%',
    height: '33%',
    delay: 0.55,
  },
  {
    id: 'dog-1',
    label: 'DOG',
    score: '0.88',
    color: '#35E6A5',
    left: '34%',
    top: '57%',
    width: '13%',
    height: '21%',
    delay: 0.75,
  },
  {
    id: 'node-1',
    label: 'SIGNAL',
    score: '0.86',
    color: '#806BFF',
    left: '74%',
    top: '18%',
    width: '14%',
    height: '22%',
    delay: 0.95,
  },
];

export const HeroVisionPreview: React.FC = () => {
  return (
    <motion.div
      initial={{ opacity: 0, y: 24, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
      className="relative mx-auto w-full max-w-[600px]"
    >
      {/* Ambient orbital glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-6 rounded-[32px] bg-[radial-gradient(circle_at_30%_30%,rgba(0,217,255,0.22),transparent_55%),radial-gradient(circle_at_75%_70%,rgba(128,107,255,0.24),transparent_55%)] blur-2xl"
      />

      {/* Main viewport card */}
      <div className="nx-glow-border relative overflow-hidden bg-[#07111F]">
        {/* Window chrome */}
        <div className="flex items-center justify-between border-b border-white/10 bg-[#0B1728]/90 px-4 py-2.5">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-[#FF5D73]/80" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#FFBE55]/80" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#35E6A5]/80" />
            <span className="ml-2 font-mono text-[11px] tracking-wider text-[#A4B3C8]">
              NEXUS // VISION_PIPELINE
            </span>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#00D9FF]/30 bg-[#00D9FF]/10 px-2.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-[#00D9FF]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#00D9FF]" />
            Visual Preview
          </span>
        </div>

        {/* Simulated futuristic CV scene */}
        <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#07111F]">
          {/* Perspective grid floor + horizon */}
          <svg
            viewBox="0 0 800 500"
            className="h-full w-full"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="skyGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#07111F" />
                <stop offset="55%" stopColor="#0C1E35" />
                <stop offset="100%" stopColor="#07111F" />
              </linearGradient>
              <radialGradient id="corePulse" cx="50%" cy="42%" r="48%">
                <stop offset="0%" stopColor="#00D9FF" stopOpacity="0.24" />
                <stop offset="50%" stopColor="#287BFF" stopOpacity="0.08" />
                <stop offset="100%" stopColor="#07111F" stopOpacity="0" />
              </radialGradient>
              <linearGradient id="roadGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#0E223D" stopOpacity="0.2" />
                <stop offset="100%" stopColor="#06101E" stopOpacity="0.95" />
              </linearGradient>
            </defs>

            <rect width="800" height="500" fill="url(#skyGrad)" />
            <rect width="800" height="500" fill="url(#corePulse)" />

            {/* Subtle skyline silhouettes */}
            <g fill="#0D1D33" stroke="#1E3A5F" strokeOpacity="0.45" strokeWidth="1">
              <rect x="20" y="130" width="68" height="190" rx="2" />
              <rect x="98" y="95" width="52" height="225" rx="2" />
              <rect x="160" y="155" width="84" height="165" rx="2" />
              <rect x="258" y="110" width="64" height="210" rx="2" />
              <rect x="334" y="140" width="76" height="180" rx="2" />
              <rect x="424" y="88" width="90" height="232" rx="2" />
              <rect x="526" y="130" width="62" height="190" rx="2" />
              <rect x="602" y="100" width="88" height="220" rx="2" />
              <rect x="704" y="145" width="76" height="175" rx="2" />
            </g>

            {/* Perspective grid ground */}
            <path d="M0 320 L800 320 L800 500 L0 500 Z" fill="url(#roadGrad)" />
            <g stroke="#00D9FF" strokeOpacity="0.16" strokeWidth="1">
              <line x1="0" y1="320" x2="800" y2="320" />
              <line x1="0" y1="350" x2="800" y2="350" />
              <line x1="0" y1="388" x2="800" y2="388" />
              <line x1="0" y1="436" x2="800" y2="436" />
              <line x1="400" y1="320" x2="-120" y2="500" />
              <line x1="400" y1="320" x2="100" y2="500" />
              <line x1="400" y1="320" x2="290" y2="500" />
              <line x1="400" y1="320" x2="510" y2="500" />
              <line x1="400" y1="320" x2="700" y2="500" />
              <line x1="400" y1="320" x2="920" y2="500" />
            </g>

            {/* Stylized wireframe objects inside scene */}
            {/* Person silhouette */}
            <g fill="#00D9FF" fillOpacity="0.18" stroke="#00D9FF" strokeOpacity="0.7" strokeWidth="1.6">
              <circle cx="195" cy="186" r="22" />
              <path d="M164 222 C164 208 226 208 226 222 L236 300 L212 300 L208 380 L184 380 L178 300 L154 300 Z" />
            </g>

            {/* Dog silhouette */}
            <g fill="#35E6A5" fillOpacity="0.16" stroke="#35E6A5" strokeOpacity="0.72" strokeWidth="1.5">
              <ellipse cx="322" cy="336" rx="28" ry="18" />
              <circle cx="348" cy="316" r="12" />
              <rect x="299" y="348" width="8" height="28" rx="3" />
              <rect x="334" y="348" width="8" height="28" rx="3" />
              <path d="M296 328 Q282 315 288 304" fill="none" />
            </g>

            {/* Autonomous vehicle wireframe */}
            <g fill="#287BFF" fillOpacity="0.15" stroke="#287BFF" strokeOpacity="0.8" strokeWidth="1.8">
              <path d="M412 300 L452 252 Q462 242 478 242 L608 242 Q628 242 642 258 L674 298 L674 348 L412 348 Z" />
              <path d="M460 256 L432 292 L538 292 L538 256 Z" fill="#00D9FF" fillOpacity="0.12" />
              <path d="M550 256 L550 292 L652 292 L620 256 Z" fill="#00D9FF" fillOpacity="0.12" />
              <circle cx="468" cy="348" r="24" fill="#07111F" stroke="#00D9FF" />
              <circle cx="622" cy="348" r="24" fill="#07111F" stroke="#00D9FF" />
            </g>

            {/* Traffic signal / beacon */}
            <g fill="#806BFF" fillOpacity="0.16" stroke="#806BFF" strokeOpacity="0.75" strokeWidth="1.6">
              <rect x="618" y="108" width="54" height="88" rx="10" />
              <circle cx="645" cy="130" r="9" fill="#FF5D73" fillOpacity="0.55" />
              <circle cx="645" cy="154" r="9" fill="#FFBE55" fillOpacity="0.55" />
              <circle cx="645" cy="178" r="9" fill="#35E6A5" fillOpacity="0.75" />
              <line x1="645" y1="196" x2="645" y2="245" strokeOpacity="0.45" />
            </g>

            {/* Scanning radar ring */}
            <circle
              cx="400"
              cy="250"
              r="145"
              fill="none"
              stroke="#00D9FF"
              strokeOpacity="0.14"
              strokeDasharray="6 8"
            />
            <circle
              cx="400"
              cy="250"
              r="95"
              fill="none"
              stroke="#806BFF"
              strokeOpacity="0.18"
              strokeDasharray="3 6"
            />
          </svg>

          {/* Animated bounding boxes */}
          {PREVIEW_BOXES.map((box) => (
            <motion.div
              key={box.id}
              initial={{ opacity: 0, scale: 0.88 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: box.delay, duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
              style={{
                left: box.left,
                top: box.top,
                width: box.width,
                height: box.height,
                borderColor: box.color,
                boxShadow: `0 0 18px ${box.color}2a`,
              }}
              className="absolute rounded-[4px] border"
            >
              {/* Corner brackets */}
              <span
                style={{ borderColor: box.color }}
                className="absolute -left-[1px] -top-[1px] h-3 w-3 border-l-2 border-t-2"
              />
              <span
                style={{ borderColor: box.color }}
                className="absolute -right-[1px] -top-[1px] h-3 w-3 border-r-2 border-t-2"
              />
              <span
                style={{ borderColor: box.color }}
                className="absolute -bottom-[1px] -left-[1px] h-3 w-3 border-b-2 border-l-2"
              />
              <span
                style={{ borderColor: box.color }}
                className="absolute -bottom-[1px] -right-[1px] h-3 w-3 border-b-2 border-r-2"
              />
              {/* Label pill */}
              <div
                style={{ borderColor: box.color }}
                className="absolute -top-5 left-0 inline-flex items-center gap-1 whitespace-nowrap rounded border bg-[#07111F]/90 px-1.5 py-0.5 font-mono text-[9px] font-semibold tracking-wider text-[#F5F8FF]"
              >
                <span
                  style={{ backgroundColor: box.color }}
                  className="h-1.5 w-1.5 rounded-full"
                />
                {box.label} <span style={{ color: box.color }}>{box.score}</span>
              </div>
            </motion.div>
          ))}

          {/* Animated laser scan line */}
          <div className="nx-scan-line" />

          {/* Corner HUD reticle */}
          <div className="pointer-events-none absolute left-3 top-3 flex items-center gap-1.5 rounded-md bg-[#07111F]/70 px-2 py-1 font-mono text-[10px] text-[#A4B3C8] ring-1 ring-white/10">
            <Scan className="h-3 w-3 text-[#00D9FF]" />
            YOLOv8n · 80 COCO CLASSES
          </div>
          <div className="pointer-events-none absolute bottom-3 right-3 flex items-center gap-1.5 rounded-md bg-[#07111F]/70 px-2 py-1 font-mono text-[10px] text-[#35E6A5] ring-1 ring-white/10">
            <Radar className="h-3 w-3" />
            REAL-TIME ENGINE
          </div>
        </div>
      </div>

      {/* Floating decorative architecture badges */}
      <motion.div
        animate={{ y: [0, -7, 0] }}
        transition={{ duration: 4.8, repeat: Infinity, ease: 'easeInOut' }}
        className="nx-glass hidden sm:flex absolute -left-6 -bottom-5 items-center gap-2.5 rounded-xl border border-[#00D9FF]/30 px-3.5 py-2.5 shadow-2xl"
      >
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#00D9FF]/15 text-[#00D9FF]">
          <Cpu className="h-4 w-4" />
        </div>
        <div>
          <p className="font-mono text-[10px] uppercase tracking-wider text-[#A4B3C8]">Engine</p>
          <p className="text-xs font-semibold text-[#F5F8FF]">YOLOv8n + OpenCV</p>
        </div>
      </motion.div>

      <motion.div
        animate={{ y: [0, 7, 0] }}
        transition={{ duration: 5.4, repeat: Infinity, ease: 'easeInOut', delay: 0.6 }}
        className="nx-glass hidden sm:flex absolute -right-4 -bottom-5 items-center gap-2.5 rounded-xl border border-[#806BFF]/35 px-3.5 py-2.5 shadow-2xl"
      >
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#806BFF]/18 text-[#C4B8FF]">
          <Activity className="h-4 w-4" />
        </div>
        <div>
          <p className="font-mono text-[10px] uppercase tracking-wider text-[#A4B3C8]">Pipeline</p>
          <p className="text-xs font-semibold text-[#F5F8FF]">Live · Image · Video</p>
        </div>
      </motion.div>
    </motion.div>
  );
};
