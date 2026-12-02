import React from 'react';
import { AirlineConfig } from '../types/airline';
import { parseBaggageAllowance } from '../utils/baggage';

interface BaggageIconProps {
  color: string;
  size?: number;
  excluded?: boolean;
}

export const CheckedLuggageSvg: React.FC<BaggageIconProps> = ({
  color,
  size = 20,
  excluded = false,
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
    style={{ display: 'block', flexShrink: 0 }}
  >
    {/* Suitcase handle */}
    <path
      d="M9 6V4.5C9 3.67 9.67 3 10.5 3H13.5C14.33 3 15 3.67 15 4.5V6"
      stroke={excluded ? '#94A3B8' : color}
      strokeWidth="1.8"
      strokeLinecap="round"
    />
    {/* Suitcase body */}
    <rect
      x="5.5"
      y="6.5"
      width="13"
      height="13.5"
      rx="2.2"
      stroke={excluded ? '#94A3B8' : color}
      strokeWidth="1.8"
      fill={excluded ? '#F1F5F9' : 'none'}
    />
    {/* Vertical ribs */}
    <path
      d="M9.5 10V16.5M14.5 10V16.5"
      stroke={excluded ? '#CBD5E1' : color}
      strokeWidth="1.5"
      strokeLinecap="round"
    />
    {/* Wheels */}
    <circle cx="8.5" cy="21" r="1.1" fill={excluded ? '#94A3B8' : color} />
    <circle cx="15.5" cy="21" r="1.1" fill={excluded ? '#94A3B8' : color} />
    {/* Diagonal slash when not included in fare */}
    {excluded && (
      <path
        d="M4 20L20 4"
        stroke="#DC2626"
        strokeWidth="2"
        strokeLinecap="round"
      />
    )}
  </svg>
);

export const CarryOnBagSvg: React.FC<BaggageIconProps> = ({
  color,
  size = 20,
  excluded = false,
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
    style={{ display: 'block', flexShrink: 0 }}
  >
    {/* Cabin bag top handle */}
    <path
      d="M9.5 7.5V6C9.5 4.9 10.4 4 11.5 4H12.5C13.6 4 14.5 4.9 14.5 6V7.5"
      stroke={excluded ? '#94A3B8' : color}
      strokeWidth="1.8"
      strokeLinecap="round"
    />
    {/* Cabin bag / backpack body */}
    <rect
      x="5"
      y="7.5"
      width="14"
      height="12.5"
      rx="3"
      stroke={excluded ? '#94A3B8' : color}
      strokeWidth="1.8"
      fill={excluded ? '#F1F5F9' : 'none'}
    />
    {/* Front pocket line */}
    <path
      d="M8.5 12.5H15.5"
      stroke={excluded ? '#CBD5E1' : color}
      strokeWidth="1.6"
      strokeLinecap="round"
    />
    <path
      d="M9 16H15"
      stroke={excluded ? '#CBD5E1' : color}
      strokeWidth="1.4"
      strokeLinecap="round"
    />
    {excluded && (
      <path
        d="M4 20L20 4"
        stroke="#DC2626"
        strokeWidth="2"
        strokeLinecap="round"
      />
    )}
  </svg>
);

interface BaggageAllowanceStripProps {
  airline: AirlineConfig;
  fareLabel: string;
  baggageChecked: string;
  baggageCarry: string;
}

export const BaggageAllowanceStrip: React.FC<BaggageAllowanceStripProps> = ({
  airline,
  fareLabel,
  baggageChecked,
  baggageCarry,
}) => {
  const checked = parseBaggageAllowance(baggageChecked);
  const carry = parseBaggageAllowance(baggageCarry);

  return (
    <div
      className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 mt-1.5 border-t"
      style={{ borderColor: '#E2E8F0' }}
    >
      {/* Checked baggage indicator */}
      <div
        className="flex items-center gap-2.5 p-2.5 rounded-lg border"
        style={{
          backgroundColor: checked.included ? airline.soft : '#FFFFFF',
          borderColor: checked.included ? airline.border : '#E2E8F0',
        }}
      >
        <div className="flex items-center -space-x-1 shrink-0">
          {checked.included ? (
            Array.from({ length: checked.pieces }).map((_, idx) => (
              <CheckedLuggageSvg key={idx} color={airline.primary} size={22} />
            ))
          ) : (
            <CheckedLuggageSvg color={airline.primary} size={22} excluded />
          )}
        </div>
        <div className="min-w-0 leading-tight">
          <div className="flex items-center gap-1.5 text-[11px] text-slate-600">
            <span className="font-semibold">Ký gửi</span>
            <span aria-hidden="true">·</span>
            <span className={checked.included ? 'font-bold text-slate-900' : 'font-semibold text-red-700'}>
              {checked.included
                ? `${checked.pieces} kiện${checked.weightKg ? ` (${checked.weightKg}kg)` : ''}`
                : 'Chưa bao gồm'}
            </span>
          </div>
          <div className="text-xs font-tabular font-bold text-slate-900 truncate mt-0.5">
            {checked.raw}
          </div>
        </div>
      </div>

      {/* Carry-on baggage indicator */}
      <div
        className="flex items-center gap-2.5 p-2.5 rounded-lg border"
        style={{
          backgroundColor: carry.included ? airline.soft : '#FFFFFF',
          borderColor: carry.included ? airline.border : '#E2E8F0',
        }}
      >
        <div className="flex items-center -space-x-1 shrink-0">
          {carry.included ? (
            Array.from({ length: carry.pieces }).map((_, idx) => (
              <CarryOnBagSvg key={idx} color={airline.primary} size={22} />
            ))
          ) : (
            <CarryOnBagSvg color={airline.primary} size={22} excluded />
          )}
        </div>
        <div className="min-w-0 leading-tight">
          <div className="flex items-center gap-1.5 text-[11px] text-slate-600">
            <span className="font-semibold">Xách tay</span>
            <span aria-hidden="true">·</span>
            <span className="font-bold text-slate-900 truncate">
              {carry.included
                ? `${carry.pieces} kiện${carry.weightKg ? ` (${carry.weightKg}kg)` : ''}`
                : 'Chưa bao gồm'}
            </span>
          </div>
          <div className="text-xs font-tabular font-bold text-slate-900 truncate mt-0.5">
            {carry.raw}
          </div>
        </div>
      </div>

      <div className="sm:col-span-2 text-[11px] text-slate-600 flex items-center justify-between gap-2">
        <span>
          Tiêu chuẩn hành lý hạng <span className="font-bold text-slate-900">{fareLabel}</span> ·{' '}
          <span className="font-semibold" style={{ color: airline.primary }}>
            {airline.name}
          </span>
        </span>
      </div>
    </div>
  );
};
