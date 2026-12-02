import React from 'react';
import { AirlineCode } from '../types/airline';

interface LogoProps { airline: AirlineCode; size?: number; }
type MarkProps = { width: number; height: number };
export type TailFinSize = 'sm' | 'md' | 'lg';

export interface AirlineTailFinProps {
  code: AirlineCode;
  className?: string;
  style?: React.CSSProperties;
  size?: TailFinSize;
}

/** Compact official-style Vietnam Airlines six-petal lotus. */
const VietnamLotus: React.FC<MarkProps & { color?: string; cutoutColor?: string }> = ({ width, height, color = '#DBA111', cutoutColor = '#fff' }) => (
  <svg width={width} height={height} viewBox="0 0 100 76" fill="none" aria-label="Vietnam Airlines golden lotus" role="img">
    <g fill={color}>
      <path d="M49.9 6.2C42.4 16.8 36.8 28.6 36.8 43.7c0 13.1 5 22.5 13.1 27.7 8.1-5.2 13.2-14.6 13.2-27.7 0-15.1-5.8-26.9-13.2-37.5Z" />
      <path d="M33.6 7.1C29.2 19.8 25.4 32.4 25.4 43.7c0 14.9 8.7 25.2 22 30-10.3-8.5-13.8-18.7-13.8-31.7 0-13 3-24.5 0-34.9Z" />
      <path d="M66.4 7.1c-3 10.4 0 21.9 0 34.9 0 13-3.5 23.2-13.8 31.7 13.3-4.8 22-15.1 22-30 0-11.3-3.8-23.9-8.2-36.6Z" />
      <path d="M22.7 26.6c-10.2 0-17.4 2-20.6 4.7 11.7 8 16.6 19.6 24.7 28.6C35.1 69.2 46.6 74.8 58.5 76c-17.1-8.3-24.3-17.8-27.2-29.1-1.7-6.6-.9-13.7-8.6-20.3Z" />
      <path d="M77.3 26.6c10.2 0 17.4 2 20.6 4.7-11.7 8-16.6 19.6-24.7 28.6C64.9 69.2 53.4 74.8 41.5 76c17.1-8.3 24.3-17.8 27.2-29.1 1.7-6.6.9-13.7 8.6-20.3Z" />
      <path d="M16.6 53.8C8.3 58.2 2.2 64 0 69.9c13.1-1.2 23.7 5.7 37.6 6.1 14.8.5 26-3.6 33.1-9.7-17.8 2.8-29.7.9-40.7-4.5-6.4-3.1-7.1-10.6-13.4-8Z" />
      <path d="M83.4 53.8c8.3 4.4 14.4 10.2 16.6 16.1-13.1-1.2-23.7 5.7-37.6 6.1-14.8.5-26-3.6-33.1-9.7 17.8 2.8 29.7.9 40.7-4.5 6.4-3.1 7.1-10.6 13.4-8Z" />
    </g>
    <path d="M50 55.1c-6.1 0-10.8 3.4-10.8 7.5 0 4 4.7 7.4 10.8 7.4s10.8-3.4 10.8-7.4c0-4.1-4.7-7.5-10.8-7.5Z" fill={cutoutColor} />
  </svg>
);

const VietnamMini: React.FC<MarkProps> = ({ width, height }) => (
  <svg width={width} height={height} viewBox="0 0 48 48" fill="none" aria-label="Vietnam Airlines" role="img" shapeRendering="geometricPrecision">
    <rect width="48" height="48" rx="24" fill="#006885" />
    <g transform="translate(5 9) scale(.38)"><VietnamLotus width={100} height={76} cutoutColor="#006885" /></g>
  </svg>
);

const VietjetWordmark: React.FC<{ color: string }> = ({ color }) => (
  <g fill={color} fontFamily="Arial Narrow, Arial, sans-serif" fontStyle="italic" fontWeight="900" letterSpacing="-2">
    <text x="4" y="31" fontSize="35" transform="skewX(-10)">Vietjet</text>
    <text x="42" y="58" fontSize="26" transform="skewX(-10)">Air.com</text>
  </g>
);

const VietjetFull: React.FC<MarkProps> = ({ width, height }) => (
  <svg width={width} height={height} viewBox="0 0 146 64" fill="none" aria-label="Vietjet Air" role="img">
    <VietjetWordmark color="#E31E24" />
  </svg>
);

const VietjetMini: React.FC<MarkProps> = ({ width, height }) => (
  <svg width={width} height={height} viewBox="0 0 56 56" fill="none" aria-label="Vietjet Air" role="img" shapeRendering="geometricPrecision">
    <rect width="56" height="56" rx="14" fill="#E31E24" />
    <path d="M16 56H42c7.7 0 14-6.3 14-14V19C48.5 37.1 34.8 49.2 16 56Z" fill="#FCD116" />
    <path d="M28 56h14c7.7 0 14-6.3 14-14V28.5C49 42.6 40.3 51.2 28 56Z" fill="#F9B200" />
    <g transform="translate(6 9) scale(.31)"><VietjetWordmark color="#fff" /></g>
  </svg>
);

const BambooMark: React.FC<MarkProps> = ({ width, height }) => (
  <svg width={width} height={height} viewBox="0 0 56 40" fill="none" aria-label="Bamboo Airways" role="img" shapeRendering="geometricPrecision">
    <path d="M6 31C16 17 29 9 48 5C40 16 29 24 11 34C8 36 4 34 6 31Z" fill="#1F7A34" />
    <path d="M16 34C26 22 37 16 52 13C45 23 35 31 20 38C17 39 14 37 16 34Z" fill="#8DC63F" />
    <path d="M3 22C10 14 19 8 31 4C25 13 17 19 6 25C4 26 2 24 3 22Z" fill="#1F7A34" />
  </svg>
);

const VietravelMark: React.FC<MarkProps> = ({ width, height }) => (
  <svg width={width} height={height} viewBox="0 0 58 36" fill="none" aria-label="Vietravel Airlines" role="img" shapeRendering="geometricPrecision">
    <path d="M3 6L28 32L55 4H44L28 20L14 6H3ZM15 6L28 19L42 5H35L28 12L22 6H15Z" fill="#C6A15B" />
  </svg>
);

const PacificMark: React.FC<MarkProps> = ({ width, height }) => (
  <svg width={width} height={height} viewBox="0 0 60 40" fill="none" aria-label="Pacific Airlines" role="img" shapeRendering="geometricPrecision">
    <path d="M4 35L20 5H31L15 35H4ZM18 35L34 9H45L29 35H18ZM32 35L47 14H57L43 35H32Z" fill="#F15A22" />
  </svg>
);

const FullLogo: React.FC<{ name: string; color: string; mark: React.ReactNode }> = ({ name, color, mark }) => (
  <div className="flex items-center gap-2.5">
    <span className="flex shrink-0 items-center justify-center" style={{ shapeRendering: 'geometricPrecision' }}>{mark}</span>
    <span className="font-heading text-[16px] font-semibold leading-none" style={{ color, fontFamily: 'Be Vietnam Pro, sans-serif' }}>{name}</span>
  </div>
);

export const AirlineLogoMini: React.FC<LogoProps> = ({ airline, size = 28 }) => {
  const logo = (
    <>
      {airline === 'VNA' && <VietnamMini width={size} height={size} />}
      {airline === 'VJ' && <VietjetMini width={size} height={size} />}
      {airline === 'QH' && <BambooMark width={Math.round(size * .9)} height={Math.round(size * .64)} />}
      {airline === 'VU' && <VietravelMark width={Math.round(size * .96)} height={Math.round(size * .64)} />}
      {airline === 'BL' && <PacificMark width={Math.round(size * .96)} height={Math.round(size * .64)} />}
    </>
  );

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 48 48"
      style={{
        filter: 'drop-shadow(0 1px 2px rgba(0, 0, 0, 0.08)) drop-shadow(0 4px 8px rgba(0, 0, 0, 0.04))',
      }}
      shapeRendering="geometricPrecision"
    >
      {logo}
    </svg>
  );
};

export const AirlineLogoFull: React.FC<LogoProps> = ({ airline }) => {
  switch (airline) {
    case 'VNA': return <FullLogo name="Vietnam Airlines" color="#006885" mark={<VietnamLotus width={44} height={34} />} />;
    case 'VJ': return <VietjetFull width={82} height={38} />;
    case 'QH': return <FullLogo name="Bamboo Airways" color="#1F7A34" mark={<BambooMark width={42} height={30} />} />;
    case 'VU': return <FullLogo name="Vietravel Airlines" color="#0E2A4A" mark={<VietravelMark width={42} height={28} />} />;
    case 'BL': return <FullLogo name="Pacific Airlines" color="#0C2F6B" mark={<PacificMark width={42} height={28} />} />;
  }
};

/**
 * A small, export-safe aircraft tail mark.  The shared silhouette is deliberately
 * simple: it stays sharp when html-to-image rasterises a ticket at a small size.
 */
export const AirlineTailFin: React.FC<AirlineTailFinProps> = ({ code, className, style, size = 'md' }) => {
  const sizeVar = size === 'sm' ? 'var(--tail-fin-sm)' : size === 'lg' ? 'var(--tail-fin-lg)' : 'var(--tail-fin-md)';

  const common = {
    className,
    style: { display: 'block', width: sizeVar, height: 'auto', ...style },
    viewBox: '0 0 72 92',
    fill: 'none',
    role: 'img' as const,
    'aria-label': `${code} aircraft tail fin`,
  };

  const fin = 'M11 88H56L71 4C72 1 69 0 66 2L8 72C4 76 6 88 11 88Z';

  switch (code) {
    case 'VNA':
      return (
        <svg {...common} shapeRendering="geometricPrecision">
          <path d={fin} fill="#006885" />
          <path d="M11 88H56L59 72C43 74 26 81 8 72C4 76 6 88 11 88Z" fill="#00536B" opacity=".55" />
          <g transform="translate(18 28) scale(.36)">
            <VietnamLotus width={100} height={76} cutoutColor="#006885" />
          </g>
        </svg>
      );
    case 'VJ':
      return (
        <svg {...common} shapeRendering="geometricPrecision">
          <path d={fin} fill="#E31E24" />
          <path d="M8 72C26 77 45 69 60 54L56 76C42 85 27 89 11 88C6 88 4 76 8 72Z" fill="#FCD116" />
          <path d="M13 38L56 12" stroke="#FFFFFF" strokeWidth="5.5" strokeLinecap="square" />
          <path d="M18 47L51 27" stroke="#FFFFFF" strokeWidth="2" opacity=".88" />
        </svg>
      );
    case 'QH':
      return (
        <svg {...common} shapeRendering="geometricPrecision">
          <path d={fin} fill="#0B6E4F" />
          <path d="M14 68C26 51 41 38 62 25C53 42 39 57 18 76" stroke="#8BC34A" strokeWidth="7" strokeLinecap="round" />
          <path d="M20 76C30 62 42 52 55 45" stroke="#C6E66B" strokeWidth="3" strokeLinecap="round" />
        </svg>
      );
    case 'VU':
      return (
        <svg {...common} shapeRendering="geometricPrecision">
          <path d={fin} fill="#1A2B4C" />
          <path d="M13 69C29 60 43 45 63 20L56 52C40 68 26 79 11 85Z" fill="#F2A900" />
          <path d="M16 76C31 64 42 55 54 40" stroke="#FFE08A" strokeWidth="2" opacity=".8" />
        </svg>
      );
    case 'BL':
      return (
        <svg {...common} shapeRendering="geometricPrecision">
          <path d={fin} fill="#103A7E" />
          <path d="M10 68L60 30L57 43L10 79Z" fill="#F05A28" />
          <path d="M15 80L56 52L53 64L12 88Z" fill="#FF7A45" />
        </svg>
      );
  }
};
