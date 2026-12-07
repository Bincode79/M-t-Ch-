import React from 'react';
import sunWordmark from '../assets/logos/sun-wordmark.svg';
import sunMark from '../assets/logos/sun-mark.svg';
import { AIRLINES } from '../data/airlines';
import { AirlineCode } from '../types/airline';
import vnBadge from '../assets/logos/vn-badge.png';
import vnWordmark from '../assets/logos/vn-wordmark.png';
import vnWordmarkTight from '../assets/logos/vn-wordmark-tight.png';
import vnLotus from '../assets/logos/vn-lotus.png';
import vnTail from '../assets/logos/vn-tail.png';
import vietravelWordmark from '../assets/logos/vietravel-wordmark.png';
import vietravelMark from '../assets/logos/vietravel-mark.png';
import pacificWordmark from '../assets/logos/pacific-wordmark.png';
import pacificMark from '../assets/logos/pacific-mark.png';

// Vietjet artwork is served from public/ so ticket captures never depend on a bundled asset URL.
const VJ_BADGE_SRC = '/logos/vj-badge.png';
const VJ_WORDMARK_SRC = '/logos/vj-wordmark.png';
const VJ_WORDMARK_TIGHT_SRC = '/logos/vj-wordmark-tight.png';
const VJ_AIRCRAFT_SRC = '/logos/vj-aircraft.png';

const AirlineCodeBadge: React.FC<{
  airline: AirlineCode;
  size?: number;
  className?: string;
  style?: React.CSSProperties;
}> = ({ airline, size = 28, className, style }) => {
  const cfg = AIRLINES[airline];
  return (
    <span
      className={`inline-flex items-center justify-center rounded-md font-bold text-white ${className ?? ''}`}
      style={{
        width: size,
        height: size,
        background: `linear-gradient(135deg, ${cfg.primary}, ${cfg.secondary})`,
        fontSize: Math.max(12, Math.round(size * 0.38)),
        letterSpacing: '0.02em',
        ...style,
      }}
      aria-label={cfg.name}
    >
      {cfg.iata}
    </span>
  );
};

const SafeLogoImage: React.FC<{
  src: string;
  alt: string;
  className?: string;
  style?: React.CSSProperties;
  width?: number;
  height?: number;
  fallback?: React.ReactNode;
}> = ({ src, alt, className, style, width, height, fallback }) => {
  const [failedSrc, setFailedSrc] = React.useState<string | null>(null);
  if (!src || failedSrc === src) return <>{fallback ?? null}</>;
  return (
    <img
      src={src}
      alt={alt}
      width={width}
      height={height}
      className={className}
      style={style}
      onError={() => setFailedSrc(src)}
    />
  );
};

interface LogoProps { airline: AirlineCode; size?: number; }
type MarkProps = { width: number; height: number };
export type TailFinSize = 'sm' | 'md' | 'lg';

export interface AirlineTailFinProps {
  code: AirlineCode;
  className?: string;
  style?: React.CSSProperties;
  size?: TailFinSize;
}

export interface AirlineLogoCompactProps {
  airline: AirlineCode;
  height?: number;
  className?: string;
}

/** Official full-colour wordmarks, trimmed to their artwork bounds. */
const WORDMARKS: Record<AirlineCode, { src: string; alt: string }> = {
  VNA: { src: vnWordmarkTight, alt: 'Vietnam Airlines' },
  VJ: { src: VJ_WORDMARK_TIGHT_SRC, alt: 'Vietjet Air' },
  QH: { src: '', alt: 'Sun PhuQuoc Airways' },
  VU: { src: vietravelWordmark, alt: 'Vietravel Airlines' },
  BL: { src: pacificWordmark, alt: 'Pacific Airlines' },
};

/** Official emblem/mark crops used where only a compact square is available. */
const MARKS: Partial<Record<AirlineCode, { src: string; alt: string }>> = {
  VU: { src: vietravelMark, alt: 'Vietravel Airlines' },
  BL: { src: pacificMark, alt: 'Pacific Airlines' },
};

const SunPhuQuocMark: React.FC<MarkProps> = ({ width, height }) => (
  <img src={sunMark} alt="Sun PhuQuoc Airways" width={width} height={height} style={{ width, height, objectFit: 'contain', flexShrink: 0 }} />
);

/**
 * Compact wordmark lockup for tight surfaces such as the ticket route bar and
 * footer, where the official brand mark must stay legible at a small size.
 */
export const AirlineLogoCompact: React.FC<AirlineLogoCompactProps> = ({
  airline,
  height = 22,
  className,
}) => {
  const wordmark = WORDMARKS[airline];

  if (airline === 'QH') return <span className={`inline-flex shrink-0 ${className ?? ''}`} style={{ backgroundColor: AIRLINES.QH.primary, padding: '6px 10px', borderRadius: 3 }}><img src={sunWordmark} alt={wordmark.alt} style={{ height, width: 'auto', maxWidth: '100%', objectFit: 'contain' }} /></span>;

  return (
    <SafeLogoImage
      src={wordmark.src}
      alt={wordmark.alt}
      className={`block w-auto max-w-full object-contain object-left ${className ?? ''}`}
      style={{ height }}
      fallback={<AirlineCodeBadge airline={airline} size={height} />}
    />
  );
};

export const AirlineLogoMini: React.FC<LogoProps> = ({ airline, size = 28 }) => {
  if (airline === 'QH') return <SunPhuQuocMark width={size} height={size} />;
  if (airline === 'VNA' || airline === 'VJ') {
    return (
      <SafeLogoImage
        src={airline === 'VNA' ? vnBadge : VJ_BADGE_SRC}
        alt={airline === 'VNA' ? 'Vietnam Airlines' : 'Vietjet Air'}
        width={size}
        height={size}
        className="block object-contain"
        style={{ width: size, height: size }}
        fallback={<AirlineCodeBadge airline={airline} size={size} />}
      />
    );
  }

  const mark = MARKS[airline];

  return (
    <span className="flex items-center justify-center" style={{ width: size, height: size }}>
      {mark ? (
        <img
          src={mark.src}
          alt={mark.alt}
          className="block max-h-full max-w-full object-contain"
        />
      ) : (
        <AirlineCodeBadge airline={airline} size={size} />
      )}
    </span>
  );
};

export const AirlineLogoFull: React.FC<LogoProps> = ({ airline }) => {
  const wordmark = WORDMARKS[airline];
  if (airline === 'QH') return <div className="max-w-full" style={{ backgroundColor: AIRLINES.QH.primary, padding: '10px 14px', borderRadius: 3 }}><img src={sunWordmark} alt={wordmark.alt} className="block h-[56px] @min-[520px]:h-[64px] max-w-full object-contain" /></div>;

  switch (airline) {
    case 'VNA':
      return (
        <img
          src={vnWordmark}
          alt={wordmark.alt}
          className="h-16 w-[280px] max-w-full object-contain object-left"
        />
      );
    case 'VJ':
      return (
        <span className="relative block h-16 w-[220px] max-w-full overflow-hidden" aria-label={wordmark.alt}>
          <SafeLogoImage
            src={VJ_WORDMARK_SRC}
            alt={wordmark.alt}
            className="absolute left-0 top-1/2 w-full -translate-y-1/2 object-contain"
            fallback={<AirlineCodeBadge airline="VJ" size={64} style={{ position: 'absolute', left: 0, top: '50%', transform: 'translateY(-50%)' }} />}
          />
        </span>
      );
    default:
      return (
        <img
          src={wordmark.src}
          alt={wordmark.alt}
          className="block h-16 w-auto max-w-full object-contain object-left"
        />
      );
  }
};

/** A compact route-strip accent that remains legible in ticket captures. */
export const AirlineRouteAccent: React.FC<{ code: AirlineCode }> = ({ code }) => {
  if (code === 'VNA') {
    return (
      <img
        src={vnLotus}
        alt="Vietnam Airlines golden lotus"
        className="block h-10 w-10 object-contain"
      />
    );
  }
  return <AirlineLogoMini airline={code} size={40} />;
};

/** Official mark used in the route strip. Vietravel and Pacific use their emblem, not a drawn tail. */
export const AirlineTailFin: React.FC<AirlineTailFinProps> = ({ code, className, style, size = 'md' }) => {
  const sizeVar = size === 'sm' ? 'var(--tail-fin-sm)' : size === 'lg' ? 'var(--tail-fin-lg)' : 'var(--tail-fin-md)';

  if (code === 'VNA') {
    return (
      <img
        src={vnTail}
        alt="Vietnam Airlines aircraft tail"
        className={`block object-contain ${className ?? ''}`}
        style={{
          width: sizeVar,
          height: size === 'sm' ? '28px' : size === 'lg' ? '48px' : '38px',
          objectPosition: 'right center',
          ...style,
        }}
      />
    );
  }

  if (code === 'VJ') {
    return (
      <SafeLogoImage
        src={VJ_AIRCRAFT_SRC}
        alt="Vietjet aircraft"
        className={`block object-contain ${className ?? ''}`}
        style={{
          width: sizeVar,
          height: size === 'sm' ? '28px' : size === 'lg' ? '48px' : '38px',
          objectPosition: 'center center',
          ...style,
        }}
        fallback={<AirlineCodeBadge airline="VJ" size={size === 'lg' ? 48 : size === 'sm' ? 28 : 38} />}
      />
    );
  }

  if (code === 'QH') {
    const box = size === 'lg' ? 48 : size === 'sm' ? 28 : 38;
    return (
      <span className={`inline-flex items-center justify-center ${className ?? ''}`} style={{ width: box, height: box, ...style }}>
        <SunPhuQuocMark width={box} height={box} />
      </span>
    );
  }

  const mark = MARKS[code];
  if (mark) {
    const box = size === 'lg' ? 48 : size === 'sm' ? 28 : 38;
    return (
      <img
        src={mark.src}
        alt={mark.alt}
        className={`block object-contain ${className ?? ''}`}
        style={{ width: box, height: box, ...style }}
      />
    );
  }

  return <AirlineCodeBadge airline={code} size={size === 'lg' ? 48 : size === 'sm' ? 28 : 38} className={className} style={style} />;
};
