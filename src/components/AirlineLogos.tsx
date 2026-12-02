import React from 'react';
import { AirlineCode } from '../types/airline';

interface LogoProps { airline: AirlineCode; }
type MarkProps = { width: number; height: number };

const VietnamLotus: React.FC<MarkProps> = ({ width, height }) => (
  <svg width={width} height={height} viewBox="0 0 48 48" fill="none" aria-label="Vietnam Airlines">
    <g fill="#E2B007">
      <path d="M24 3C19 12 19 21 24 31C29 21 29 12 24 3Z" /><path d="M16 7C14 17 17 26 23 33C21 23 19 14 16 7Z" /><path d="M32 7C34 17 31 26 25 33C27 23 29 14 32 7Z" />
      <path d="M9 14C10 24 16 31 23 35C18 27 13 20 9 14Z" /><path d="M39 14C38 24 32 31 25 35C30 27 35 20 39 14Z" /><path d="M4 23C10 31 17 35 23 37C16 32 9 27 4 23Z" />
      <path d="M44 23C38 31 31 35 25 37C32 32 39 27 44 23Z" /><path d="M6 33C13 38 19 40 24 40C18 38 11 35 6 33Z" /><path d="M42 33C35 38 29 40 24 40C30 38 37 35 42 33Z" />
      <path d="M14 42C20 46 28 46 34 42C28 43 20 43 14 42Z" />
    </g>
  </svg>
);

const VietjetMark: React.FC<MarkProps> = ({ width, height }) => (
  <svg width={width} height={height} viewBox="0 0 72 32" fill="none" aria-label="Vietjet Air">
    <path d="M4 26L20 5H30L17 26H4ZM18 26L34 5H44L31 26H18ZM32 26L48 5H58L45 26H32Z" fill="#E31C23" />
    <path d="M42 27C50 18 59 13 69 10C63 18 55 24 45 29Z" fill="#FFD100" />
  </svg>
);

const BambooMark: React.FC<MarkProps> = ({ width, height }) => (
  <svg width={width} height={height} viewBox="0 0 56 40" fill="none" aria-label="Bamboo Airways">
    <path d="M6 31C16 17 29 9 48 5C40 16 29 24 11 34C8 36 4 34 6 31Z" fill="#1F7A34" />
    <path d="M16 34C26 22 37 16 52 13C45 23 35 31 20 38C17 39 14 37 16 34Z" fill="#8DC63F" />
    <path d="M3 22C10 14 19 8 31 4C25 13 17 19 6 25C4 26 2 24 3 22Z" fill="#1F7A34" />
  </svg>
);

const VietravelMark: React.FC<MarkProps> = ({ width, height }) => (
  <svg width={width} height={height} viewBox="0 0 58 36" fill="none" aria-label="Vietravel Airlines">
    <path d="M3 6L28 32L55 4H44L28 20L14 6H3ZM15 6L28 19L42 5H35L28 12L22 6H15Z" fill="#C6A15B" />
  </svg>
);

const PacificMark: React.FC<MarkProps> = ({ width, height }) => (
  <svg width={width} height={height} viewBox="0 0 60 40" fill="none" aria-label="Pacific Airlines">
    <path d="M4 35L20 5H31L15 35H4ZM18 35L34 9H45L29 35H18ZM32 35L47 14H57L43 35H32Z" fill="#F15A22" />
  </svg>
);

const FullLogo: React.FC<{ name: string; color: string; mark: React.ReactNode }> = ({ name, color, mark }) => (
  <div className="flex items-center gap-2.5">
    <span className="flex shrink-0 items-center justify-center">{mark}</span>
    <span className="font-heading text-[16px] font-semibold leading-none" style={{ color, fontFamily: 'Be Vietnam Pro, sans-serif' }}>{name}</span>
  </div>
);

export const AirlineLogoMini: React.FC<LogoProps> = ({ airline }) => {
  switch (airline) {
    case 'VNA': return <VietnamLotus width={24} height={24} />;
    case 'VJ': return <VietjetMark width={28} height={18} />;
    case 'QH': return <BambooMark width={25} height={18} />;
    case 'VU': return <VietravelMark width={27} height={18} />;
    case 'BL': return <PacificMark width={27} height={18} />;
  }
};

export const AirlineLogoFull: React.FC<LogoProps> = ({ airline }) => {
  switch (airline) {
    case 'VNA': return <FullLogo name="Vietnam Airlines" color="#005F86" mark={<VietnamLotus width={40} height={40} />} />;
    case 'VJ': return <FullLogo name="Vietjet Air" color="#E31C23" mark={<VietjetMark width={46} height={26} />} />;
    case 'QH': return <FullLogo name="Bamboo Airways" color="#1F7A34" mark={<BambooMark width={42} height={30} />} />;
    case 'VU': return <FullLogo name="Vietravel Airlines" color="#0E2A4A" mark={<VietravelMark width={42} height={28} />} />;
    case 'BL': return <FullLogo name="Pacific Airlines" color="#0C2F6B" mark={<PacificMark width={42} height={28} />} />;
  }
};
