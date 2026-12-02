import React, { useState } from 'react';
import { AirlineCode } from '../types/airline';

interface LogoProps {
  airline: AirlineCode;
}

const VIETJET_LOGO_WORDMARK_SRC = '/assets/aistudio/VietJet_Air_logo_PNG__8__dc13163b.png';
const VNA_LOGO_LOCKUP_SRC = '/assets/aistudio/Vietnam_Airlines_logo_PNG__13__8f40630f.png';
const VNA_LOGO_ROUND_SRC = '/assets/aistudio/Vietnam_Airlines_logo_PNG__5__248f8ec8.png';

/**
 * Authentic airline emblems & official brand logos (100% local assets/vectors for 3x html2canvas PNG & PDF export).
 * - VNA: Official Vietnam Airlines Golden Lotus & Reach Further PNG lockup with SVG fallback
 * - VJ:  Official VietjetAir.com PNG wordmark with crisp white badge & SVG fallback
 * - QH:  Iconic Bamboo Airways 3-tone curved bamboo aircraft-tailfin emblem (Green + Sky Blue + White)
 * - VU:  Iconic Vietravel Airlines golden soaring swallow V-wing crest
 * - BL:  Iconic Pacific Airlines 3-blade dynamic sweeping tailfin wing (Orange + Amber + White)
 */
const VnaLotusSvg: React.FC<{ width: number; height: number }> = ({ width, height }) => (
  <svg
    width={width}
    height={height}
    viewBox="0 0 80 50"
    fill="none"
    aria-label="Vietnam Airlines Golden Lotus"
  >
    {/* Center tall lotus petal (1) */}
    <path
      d="M40 3C37.1 12.2 37.1 22.8 40 33.4C42.9 22.8 42.9 12.2 40 3Z"
      fill="#F5D360"
    />
    {/* Inner vertical pair (2-3) */}
    <path
      d="M32.4 6.2C31.2 15.8 33.6 25.4 38.4 33.8C36.6 24.4 34.8 14.8 32.4 6.2Z"
      fill="#E5B63B"
    />
    <path
      d="M47.6 6.2C48.8 15.8 46.4 25.4 41.6 33.8C43.4 24.4 45.2 14.8 47.6 6.2Z"
      fill="#E5B63B"
    />
    {/* Mid-inner cupped pair (4-5) */}
    <path
      d="M23.8 11.4C24.4 20.6 29.2 29 36.8 35.2C32.4 27.6 27.8 19.2 23.8 11.4Z"
      fill="#F2C94C"
    />
    <path
      d="M56.2 11.4C55.6 20.6 50.8 29 43.2 35.2C47.6 27.6 52.2 19.2 56.2 11.4Z"
      fill="#F2C94C"
    />
    {/* Mid-outer flaring pair (6-7) */}
    <path
      d="M15.2 18.2C18.4 26.2 25.6 32.6 35.2 36.4C28.8 30.8 21.4 24.2 15.2 18.2Z"
      fill="#DCA226"
    />
    <path
      d="M64.8 18.2C61.6 26.2 54.4 32.6 44.8 36.4C51.2 30.8 58.6 24.2 64.8 18.2Z"
      fill="#DCA226"
    />
    {/* Outer-upper sweeping pair (8-9) */}
    <path
      d="M8 26.2C13.8 32.6 23.2 36.8 34 38.2C25.8 34.4 16.2 30.4 8 26.2Z"
      fill="#F5D360"
    />
    <path
      d="M72 26.2C66.2 32.6 56.8 36.8 46 38.2C54.2 34.4 63.8 30.4 72 26.2Z"
      fill="#F5D360"
    />
    {/* Outer-lower base petals (10-11) */}
    <path
      d="M4.2 34.4C12.8 38.8 23.6 40.8 34.4 40.4C25 38.6 14 36.8 4.2 34.4Z"
      fill="#CFA024"
    />
    <path
      d="M75.8 34.4C67.2 38.8 56.4 40.8 45.6 40.4C55 38.6 66 36.8 75.8 34.4Z"
      fill="#CFA024"
    />
    {/* Lotus base chalice */}
    <path
      d="M22 43.2C32 46.8 48 46.8 58 43.2C47.5 44.2 32.5 44.2 22 43.2Z"
      fill="#F5D360"
    />
  </svg>
);

const VnaMiniLogo: React.FC = () => {
  const [imgError, setImgError] = useState(false);

  if (imgError) {
    return <VnaLotusSvg width={28} height={18} />;
  }

  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: '9999px',
        border: '1px solid rgba(245, 211, 96, 0.75)',
        overflow: 'hidden',
        backgroundColor: '#005B7F',
      }}
    >
      <img
        src={VNA_LOGO_ROUND_SRC}
        alt="Vietnam Airlines"
        referrerPolicy="no-referrer"
        onError={() => setImgError(true)}
        style={{
          width: '22px',
          height: '22px',
          objectFit: 'contain',
          display: 'block',
        }}
      />
    </span>
  );
};

const VnaFullLogo: React.FC = () => {
  const [imgError, setImgError] = useState(false);

  if (imgError) {
    return (
      <div className="flex items-center gap-2.5">
        <VnaLotusSvg width={46} height={30} />
        <div className="leading-none">
          <div
            className="font-heading font-bold text-[17px] tracking-tight"
            style={{ color: '#FFFFFF' }}
          >
            Vietnam Airlines
          </div>
          <div
            className="text-[9px] tracking-[0.2em] font-bold uppercase mt-1"
            style={{ color: '#F5D360' }}
          >
            Reach Further
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2.5">
      <div
        style={{
          backgroundColor: '#FFFFFF',
          borderRadius: '8px',
          padding: '5px 9px',
          borderBottom: '2px solid #DAA520',
          boxShadow: '0 2px 6px rgba(0, 0, 0, 0.14)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        }}
      >
        <img
          src={VNA_LOGO_LOCKUP_SRC}
          alt="Vietnam Airlines"
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          style={{
            width: '112px',
            height: '32px',
            objectFit: 'contain',
            display: 'block',
          }}
        />
      </div>
      <div className="leading-none">
        <div
          className="font-heading font-bold text-[11px] tracking-wide uppercase"
          style={{ color: '#FFFFFF' }}
        >
          National Flag Carrier
        </div>
        <div
          className="text-[9px] tracking-[0.14em] font-bold uppercase mt-1"
          style={{ color: '#F5D360' }}
        >
          SkyTeam Member
        </div>
      </div>
    </div>
  );
};

const VietjetEmblemSvg: React.FC<{ width: number; height: number }> = ({ width, height }) => (
  <svg
    width={width}
    height={height}
    viewBox="0 0 68 44"
    fill="none"
    aria-label="Vietjet Air Emblem"
  >
    {/* Sweeping yellow speed wing */}
    <path
      d="M5 12.5C18 8 38 7 58 9.5L49 17.5C33 15.8 18 16.6 8.5 19.5L5 12.5Z"
      fill="#FFF200"
    />
    {/* Crisp white dynamic counter-ribbon */}
    <path
      d="M11 23.5C24 20 42 19.5 63 22.5L55 30.5C38 28.2 24 28.5 15 31L11 23.5Z"
      fill="#FFFFFF"
    />
    {/* Slanted bold V-wing flash */}
    <path d="M19 6L30.5 36.5H23.2L11.5 6H19Z" fill="#FFF200" />
    {/* Iconic golden-yellow star accent */}
    <path
      d="M57.5 5.5L59 9L62.8 9.3L59.8 11.7L60.8 15.4L57.5 13.4L54.2 15.4L55.2 11.7L52.2 9.3L56 9L57.5 5.5Z"
      fill="#FFF200"
    />
  </svg>
);

const VietjetMiniLogo: React.FC = () => {
  const [imgError, setImgError] = useState(false);

  if (imgError) {
    return <VietjetEmblemSvg width={26} height={18} />;
  }

  return (
    <span
      style={{
        backgroundColor: '#FFFFFF',
        borderRadius: '4px',
        padding: '2px 4px',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        borderBottom: '1.5px solid #FFF200',
      }}
    >
      <img
        src={VIETJET_LOGO_WORDMARK_SRC}
        alt="Vietjet Air"
        referrerPolicy="no-referrer"
        onError={() => setImgError(true)}
        style={{
          width: '26px',
          height: '11px',
          objectFit: 'contain',
          display: 'block',
        }}
      />
    </span>
  );
};

const VietjetFullLogo: React.FC = () => {
  const [imgError, setImgError] = useState(false);

  return (
    <div className="flex items-center gap-2.5">
      {!imgError ? (
        <div
          style={{
            backgroundColor: '#FFFFFF',
            borderRadius: '8px',
            padding: '5px 9px',
            borderBottom: '2px solid #FFF200',
            boxShadow: '0 2px 6px rgba(0, 0, 0, 0.14)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <img
            src={VIETJET_LOGO_WORDMARK_SRC}
            alt="Vietjet Air"
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            style={{
              width: '68px',
              height: '28px',
              objectFit: 'contain',
              display: 'block',
            }}
          />
        </div>
      ) : (
        <VietjetEmblemSvg width={40} height={26} />
      )}
      <div className="leading-none">
        <div
          className="font-heading font-bold text-[13px] tracking-wide uppercase"
          style={{ color: '#FFFFFF' }}
        >
          Vietjet Air
        </div>
        <div
          className="text-[9px] tracking-[0.12em] font-bold uppercase mt-1"
          style={{ color: '#FFF200' }}
        >
          Bay là thích ngay!
        </div>
      </div>
    </div>
  );
};

const BambooTailfinSvg: React.FC<{ width: number; height: number }> = ({ width, height }) => (
  <svg
    width={width}
    height={height}
    viewBox="0 0 56 46"
    fill="none"
    aria-label="Bamboo Airways Tailfin Emblem"
  >
    {/* Upper bamboo-leaf tailfin sweep (Sky Cyan Blue) */}
    <path
      d="M14 21C22 12 34 6.5 49 4C43.5 13.5 34 20.5 18.5 24.5C15.6 25.2 12.4 22.8 14 21Z"
      fill="#00AEEF"
    />
    {/* Middle iconic Bamboo Green sweeping blade */}
    <path
      d="M10 30C20 21.5 32.5 16.5 48 14.5C41.8 23.5 31.5 29.8 14.5 33.8C11.5 34.4 8.2 31.6 10 30Z"
      fill="#65B32E"
    />
    {/* Lower luminous light-green & white bamboo accent */}
    <path
      d="M15.5 38C24.5 32.2 35 28.5 46.5 27C41 34 32 38.8 19.5 41.2C16.8 41.6 13.8 39.2 15.5 38Z"
      fill="#95E05A"
    />
    {/* Stylized vertical bamboo joint nodes on left */}
    <rect x="4.5" y="10" width="4.2" height="11" rx="2.1" fill="#65B32E" />
    <rect x="4.5" y="23.5" width="4.2" height="14.5" rx="2.1" fill="#FFFFFF" />
  </svg>
);

const VietravelWingSvg: React.FC<{ width: number; height: number }> = ({ width, height }) => (
  <svg
    width={width}
    height={height}
    viewBox="0 0 60 44"
    fill="none"
    aria-label="Vietravel Airlines Golden Wing"
  >
    {/* Outer sculpted golden swallow V-wing */}
    <path
      d="M4 9.5L27.5 38L56 7.5H45.2L27.5 26.8L13.5 9.5H4Z"
      fill="#E0A326"
    />
    {/* Inner bright gold arrow feather */}
    <path
      d="M15.5 9.5L27.5 24.2L42.5 8.5H35.5L27.5 17.2L21.5 9.5H15.5Z"
      fill="#F7CE68"
    />
    {/* Soaring wingtip highlight */}
    <path d="M22.5 6L28 13L34.5 6H22.5Z" fill="#FFFFFF" />
  </svg>
);

const PacificTailfinSvg: React.FC<{ width: number; height: number }> = ({ width, height }) => (
  <svg
    width={width}
    height={height}
    viewBox="0 0 58 44"
    fill="none"
    aria-label="Pacific Airlines Tailfin Wing"
  >
    {/* Primary Pacific Orange blade */}
    <path d="M5 36L20.5 7H32.5L17 36H5Z" fill="#F36F21" />
    {/* Middle warm amber-coral dynamic blade */}
    <path d="M18.5 36L31 12.5H40.5L28 36H18.5Z" fill="#FF9E1B" />
    {/* Crisp white sweeping trailing fin */}
    <path d="M30 36L40.5 16.5H51.5L41 36H30Z" fill="#FFFFFF" />
  </svg>
);

export const AirlineLogoMini: React.FC<LogoProps> = ({ airline }) => {
  switch (airline) {
    case 'VNA':
      return <VnaMiniLogo />;
    case 'VJ':
      return <VietjetMiniLogo />;
    case 'QH':
      return <BambooTailfinSvg width={24} height={20} />;
    case 'VU':
      return <VietravelWingSvg width={25} height={18} />;
    case 'BL':
      return <PacificTailfinSvg width={25} height={18} />;
  }
};

export const AirlineLogoFull: React.FC<LogoProps> = ({ airline }) => {
  switch (airline) {
    case 'VNA':
      return <VnaFullLogo />;

    case 'VJ':
      return <VietjetFullLogo />;

    case 'QH':
      return (
        <div className="flex items-center gap-2.5">
          <BambooTailfinSvg width={38} height={30} />
          <div className="leading-none">
            <div
              className="font-heading font-extrabold text-[16px] tracking-wider"
              style={{ color: '#FFFFFF' }}
            >
              BAMBOO
            </div>
            <div
              className="text-[10px] tracking-[0.24em] font-bold uppercase mt-1"
              style={{ color: '#8EE052' }}
            >
              AIRWAYS
            </div>
          </div>
        </div>
      );

    case 'VU':
      return (
        <div className="flex items-center gap-2.5">
          <VietravelWingSvg width={38} height={28} />
          <div className="leading-none">
            <div
              className="font-heading font-bold text-[16px] tracking-tight"
              style={{ color: '#FFFFFF' }}
            >
              Vietravel <span style={{ color: '#F7CE68' }}>Airlines</span>
            </div>
            <div
              className="text-[9px] tracking-[0.16em] font-bold uppercase mt-1"
              style={{ color: '#F7CE68' }}
            >
              Fly with Pride
            </div>
          </div>
        </div>
      );

    case 'BL':
      return (
        <div className="flex items-center gap-2.5">
          <PacificTailfinSvg width={38} height={28} />
          <div className="leading-none">
            <div
              className="font-heading font-bold text-[16px] tracking-tight"
              style={{ color: '#FFFFFF' }}
            >
              Pacific <span style={{ color: '#FF9E1B' }}>Airlines</span>
            </div>
            <div
              className="text-[9px] tracking-[0.14em] font-bold uppercase mt-1"
              style={{ color: 'rgba(255,255,255,0.9)' }}
            >
              Vietnam Airlines Group
            </div>
          </div>
        </div>
      );
  }
};
