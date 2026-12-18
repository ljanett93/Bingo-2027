function MistletoeCorner({ mirrored = false }: { mirrored?: boolean }) {
  return (
    <svg
      viewBox="0 0 180 120"
      fill="none"
      aria-hidden="true"
      className={`w-28 sm:w-40 md:w-48 h-auto text-gold opacity-75 ${
        mirrored ? '-scale-x-100' : ''
      }`}
    >
      {/* Graceful arching stems */}
      <path
        d="M-6 12 C28 18, 66 28, 118 22"
        stroke="#4f7c6a"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <path
        d="M20 20 C42 42, 68 62, 102 74"
        stroke="#4f7c6a"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      <path
        d="M8 30 C16 58, 22 82, 34 104"
        stroke="#3f6958"
        strokeWidth="1.3"
        strokeLinecap="round"
      />

      {/* Mistletoe leaves */}
      <path
        d="M42 22 C52 4, 76 4, 84 18 C72 28, 54 28, 42 22 Z"
        fill="#244a3d"
        stroke="#5f917c"
        strokeWidth="1"
      />
      <path
        d="M82 22 C96 8, 120 10, 128 24 C114 34, 96 32, 82 22 Z"
        fill="#1e3f34"
        stroke="#568572"
        strokeWidth="1"
      />
      <path
        d="M114 22 C132 14, 152 20, 160 32 C144 40, 126 34, 114 22 Z"
        fill="#1c3930"
        stroke="#4d7866"
        strokeWidth="0.9"
      />
      <path
        d="M44 38 C64 34, 82 44, 86 58 C68 62, 52 54, 44 38 Z"
        fill="#224539"
        stroke="#5b8b77"
        strokeWidth="1"
      />
      <path
        d="M74 58 C94 56, 110 68, 114 84 C96 86, 80 74, 74 58 Z"
        fill="#1c3b31"
        stroke="#4f7c6a"
        strokeWidth="0.9"
      />
      <path
        d="M18 48 C34 52, 46 68, 44 86 C28 82, 18 66, 18 48 Z"
        fill="#204236"
        stroke="#568572"
        strokeWidth="1"
      />
      <path
        d="M12 72 C24 78, 30 94, 24 110 C12 102, 8 86, 12 72 Z"
        fill="#1b372e"
        stroke="#4b7564"
        strokeWidth="0.9"
      />

      {/* Champagne-gold ribbon bow at the corner knot */}
      <path
        d="M18 20 C4 6, -4 18, 10 26 C14 28, 18 24, 18 20 Z"
        stroke="#e4bd62"
        strokeWidth="1.3"
        fill="#2a2212"
        fillOpacity="0.6"
      />
      <path
        d="M20 20 C34 4, 44 16, 30 26 C26 28, 22 24, 20 20 Z"
        stroke="#e4bd62"
        strokeWidth="1.3"
        fill="#2a2212"
        fillOpacity="0.6"
      />
      <path
        d="M19 24 C16 36, 12 48, 8 58"
        stroke="#e4bd62"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
      <path
        d="M22 24 C28 36, 34 44, 44 50"
        stroke="#e4bd62"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
      <circle cx="19" cy="21" r="2.8" fill="#e4bd62" />

      {/* Pearlescent cream mistletoe berries */}
      <circle cx="62" cy="30" r="3" fill="#fbf6ea" />
      <circle cx="69" cy="27" r="2.6" fill="#f2e6cb" />
      <circle cx="66" cy="35" r="2.5" fill="#fbf6ea" />

      <circle cx="96" cy="40" r="2.5" fill="#fbf6ea" />
      <circle cx="102" cy="44" r="2.1" fill="#e8dbc0" />

      <circle cx="34" cy="66" r="2.6" fill="#fbf6ea" />
      <circle cx="29" cy="72" r="2.2" fill="#efe2c4" />

      <circle cx="88" cy="70" r="2.2" fill="#fbf6ea" />
      <circle cx="136" cy="30" r="2" fill="#f5e9ce" />

      {/* Tiny hanging golden bell accent */}
      <line x1="56" y1="30" x2="56" y2="42" stroke="#c99f45" strokeWidth="0.9" />
      <path
        d="M50 51 C50 45, 52.5 42, 56 42 C59.5 42, 62 45, 62 51 L63.5 53.5 L48.5 53.5 Z"
        fill="#282112"
        stroke="#e4bd62"
        strokeWidth="1.15"
        strokeLinejoin="round"
      />
      <circle cx="56" cy="55" r="1.5" fill="#f5d88e" />
    </svg>
  );
}

function FireworkBurst({
  className,
  stroke = '#e4bd62',
}: {
  className: string;
  stroke?: string;
}) {
  return (
    <svg
      viewBox="0 0 120 120"
      fill="none"
      aria-hidden="true"
      className={`absolute animate-firework ${className}`}
    >
      <g stroke={stroke} strokeLinecap="round">
        <line x1="60" y1="10" x2="60" y2="30" strokeWidth="1.4" />
        <line x1="60" y1="90" x2="60" y2="110" strokeWidth="1.4" />
        <line x1="10" y1="60" x2="30" y2="60" strokeWidth="1.4" />
        <line x1="90" y1="60" x2="110" y2="60" strokeWidth="1.4" />

        <line x1="25" y1="25" x2="39" y2="39" strokeWidth="1.3" />
        <line x1="81" y1="81" x2="95" y2="95" strokeWidth="1.3" />
        <line x1="95" y1="25" x2="81" y2="39" strokeWidth="1.3" />
        <line x1="39" y1="81" x2="25" y2="95" strokeWidth="1.3" />

        <line x1="41" y1="14" x2="48" y2="31" strokeWidth="0.9" opacity="0.7" />
        <line x1="79" y1="14" x2="72" y2="31" strokeWidth="0.9" opacity="0.7" />
        <line x1="106" y1="41" x2="89" y2="48" strokeWidth="0.9" opacity="0.7" />
        <line x1="106" y1="79" x2="89" y2="72" strokeWidth="0.9" opacity="0.7" />
        <line x1="79" y1="106" x2="72" y2="89" strokeWidth="0.9" opacity="0.7" />
        <line x1="41" y1="106" x2="48" y2="89" strokeWidth="0.9" opacity="0.7" />
        <line x1="14" y1="79" x2="31" y2="72" strokeWidth="0.9" opacity="0.7" />
        <line x1="14" y1="41" x2="31" y2="48" strokeWidth="0.9" opacity="0.7" />
      </g>
      <circle cx="60" cy="6" r="1.4" fill="#fbf6ea" opacity="0.85" />
      <circle cx="60" cy="114" r="1.4" fill="#fbf6ea" opacity="0.85" />
      <circle cx="6" cy="60" r="1.4" fill="#fbf6ea" opacity="0.85" />
      <circle cx="114" cy="60" r="1.4" fill="#fbf6ea" opacity="0.85" />
      <circle cx="21" cy="21" r="1.2" fill={stroke} opacity="0.85" />
      <circle cx="99" cy="21" r="1.2" fill={stroke} opacity="0.85" />
      <circle cx="21" cy="99" r="1.2" fill={stroke} opacity="0.85" />
      <circle cx="99" cy="99" r="1.2" fill={stroke} opacity="0.85" />
    </svg>
  );
}

function FourPointStar({ className }: { className: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="currentColor"
      aria-hidden="true"
      className={`absolute animate-twinkle ${className}`}
    >
      <path d="M8 0 L9.6 6.4 L16 8 L9.6 9.6 L8 16 L6.4 9.6 L0 8 L6.4 6.4 Z" />
    </svg>
  );
}

export function GoldenBellsEmblem({ className = 'w-16 h-12' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 88 64"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      {/* Left bell */}
      <g transform="rotate(-14 34 20)" className="animate-bell-sway">
        <path
          d="M21 44 C21 28, 26 20, 34 20 C42 20, 47 28, 47 44 L51 49 L17 49 Z"
          fill="#221c10"
          stroke="#e4bd62"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <path d="M21 44 H47" stroke="#f5d88e" strokeWidth="1" opacity="0.7" />
        <path d="M28 28 C27 33, 27 38, 26.5 41" stroke="#f5d88e" strokeWidth="1" strokeLinecap="round" opacity="0.6" />
        <circle cx="34" cy="52.5" r="3.2" fill="#e4bd62" />
      </g>

      {/* Right bell */}
      <g transform="rotate(14 54 20)">
        <path
          d="M41 44 C41 28, 46 20, 54 20 C62 20, 67 28, 67 44 L71 49 L37 49 Z"
          fill="#261f12"
          stroke="#f1ce7a"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <path d="M41 44 H67" stroke="#f5d88e" strokeWidth="1" opacity="0.75" />
        <path d="M60 28 C61 33, 61 38, 61.5 41" stroke="#fbf6ea" strokeWidth="1" strokeLinecap="round" opacity="0.55" />
        <circle cx="54" cy="52.5" r="3.2" fill="#f1ce7a" />
      </g>

      {/* Small mistletoe leaves behind bow */}
      <path d="M44 16 C34 8, 24 10, 22 18 C30 22, 38 20, 44 16 Z" fill="#23473b" stroke="#5b8b77" strokeWidth="1" />
      <path d="M44 16 C54 8, 64 10, 66 18 C58 22, 50 20, 44 16 Z" fill="#23473b" stroke="#5b8b77" strokeWidth="1" />

      {/* Ribbon bow */}
      <path
        d="M44 15 C36 4, 26 9, 32 17 C36 21, 41 19, 44 15 Z"
        fill="#2e2412"
        stroke="#e4bd62"
        strokeWidth="1.4"
      />
      <path
        d="M44 15 C52 4, 62 9, 56 17 C52 21, 47 19, 44 15 Z"
        fill="#2e2412"
        stroke="#e4bd62"
        strokeWidth="1.4"
      />
      <circle cx="44" cy="15.5" r="3.2" fill="#f5d88e" />

      {/* Subtle chime sparkle ticks */}
      <circle cx="11" cy="36" r="1.4" fill="#f5d88e" opacity="0.8" />
      <circle cx="77" cy="36" r="1.4" fill="#f5d88e" opacity="0.8" />
      <path d="M44 3 L45 6.5 L48.5 7.5 L45 8.5 L44 12 L43 8.5 L39.5 7.5 L43 6.5 Z" fill="#fbf6ea" opacity="0.85" />
    </svg>
  );
}

export function FestiveBackdrop({
  showTopCorners = true,
  belowHeader = false,
}: {
  showTopCorners?: boolean;
  belowHeader?: boolean;
}) {
  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-0 overflow-hidden pointer-events-none select-none"
    >
      {/* Top corner mistletoe sprigs with tiny golden bells */}
      {showTopCorners && (
        <>
          <div className={`absolute left-0 ${belowHeader ? 'top-14 opacity-55' : 'top-0'}`}>
            <MistletoeCorner />
          </div>
          <div className={`absolute right-0 ${belowHeader ? 'top-14 opacity-55' : 'top-0'}`}>
            <MistletoeCorner mirrored />
          </div>
        </>
      )}

      {/* Soft staggered background firework bursts in outer upper sky */}
      <FireworkBurst
        className="w-28 h-28 sm:w-40 sm:h-40 left-[4%] top-[14%] [animation-duration:10s] [animation-delay:0.8s]"
        stroke="#e4bd62"
      />
      <FireworkBurst
        className="w-24 h-24 sm:w-36 sm:h-36 right-[5%] top-[12%] [animation-duration:12.5s] [animation-delay:4.2s]"
        stroke="#f5d88e"
      />
      <FireworkBurst
        className="hidden sm:block w-32 h-32 left-[14%] top-[56%] [animation-duration:14.5s] [animation-delay:7.6s]"
        stroke="#f2a3b0"
      />
      <FireworkBurst
        className="hidden sm:block w-32 h-32 right-[12%] top-[52%] [animation-duration:13s] [animation-delay:1.9s]"
        stroke="#8cd4be"
      />

      {/* Twinkling 4-point champagne stars */}
      <FourPointStar className="w-3 h-3 text-gold-bright left-[12%] top-[22%] [animation-duration:4.2s] [animation-delay:0.2s]" />
      <FourPointStar className="w-2.5 h-2.5 text-ink left-[24%] top-[11%] [animation-duration:5.1s] [animation-delay:1.4s]" />
      <FourPointStar className="w-3 h-3 text-gold right-[18%] top-[18%] [animation-duration:4.8s] [animation-delay:0.9s]" />
      <FourPointStar className="w-2 h-2 text-ink right-[28%] top-[9%] [animation-duration:3.9s] [animation-delay:2.2s]" />
      <FourPointStar className="w-2.5 h-2.5 text-gold-bright left-[8%] top-[48%] [animation-duration:5.6s] [animation-delay:1.7s]" />
      <FourPointStar className="w-2.5 h-2.5 text-gold right-[9%] top-[44%] [animation-duration:4.5s] [animation-delay:2.9s]" />
      <FourPointStar className="hidden sm:block w-2 h-2 text-ink left-[20%] top-[78%] [animation-duration:5.4s] [animation-delay:0.6s]" />
      <FourPointStar className="hidden sm:block w-3 h-3 text-gold-bright right-[18%] top-[74%] [animation-duration:4.9s] [animation-delay:2.1s]" />

      {/* Delicate floating confetti specks along outer margins */}
      <span className="absolute w-1.5 h-1.5 rounded-full bg-gold/60 left-[18%] top-[34%] animate-twinkle [animation-duration:6s] [animation-delay:1.1s]" />
      <span className="absolute w-1 h-2.5 rounded-xs rotate-45 bg-gold-bright/50 right-[22%] top-[30%] animate-twinkle [animation-duration:5.5s] [animation-delay:0.4s]" />
      <span className="absolute w-1.5 h-1.5 rounded-full bg-ink/45 left-[34%] top-[19%] animate-twinkle [animation-duration:6.4s] [animation-delay:2.6s]" />
      <span className="absolute w-1 h-2 rounded-xs -rotate-12 bg-rose-accent/45 right-[33%] top-[21%] animate-twinkle [animation-duration:5.8s] [animation-delay:3.1s]" />
      <span className="absolute w-1.5 h-1.5 rounded-full bg-pine-ink/40 left-[6%] top-[68%] animate-twinkle [animation-duration:6.2s] [animation-delay:1.8s]" />
      <span className="absolute w-1.5 h-1.5 rounded-full bg-gold/50 right-[7%] top-[66%] animate-twinkle [animation-duration:5.2s] [animation-delay:0.7s]" />
      <span className="hidden md:block w-1 h-2.5 rounded-xs rotate-12 bg-gold/45 absolute left-[28%] top-[62%] animate-twinkle [animation-duration:6.6s] [animation-delay:2.4s]" />
      <span className="hidden md:block w-1.5 h-1.5 rounded-full bg-ink/40 absolute right-[26%] top-[60%] animate-twinkle [animation-duration:5.9s] [animation-delay:3.4s]" />
    </div>
  );
}
