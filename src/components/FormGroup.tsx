import React from 'react';
import { ChevronDown } from 'lucide-react';
import type { AppMode } from '../types/airline';

export type FormGroupId = 'quick' | 'flight' | 'booking' | 'pricing';

/** Groups shown on each document type: the form only asks for what that document prints. */
export const FORM_GROUPS_BY_MODE: Record<AppMode, FormGroupId[]> = {
  quote: ['quick', 'flight', 'pricing'],
  confirm: ['quick', 'flight', 'booking', 'pricing'],
  pnr: ['quick', 'flight', 'booking', 'pricing'],
  eticket: ['quick', 'flight', 'booking', 'pricing'],
  boarding: ['quick', 'flight', 'booking'],
  invoice: ['quick', 'flight', 'booking', 'pricing'],
};

/** Group opened when a tab is entered (or after quick fill has filled the form). */
export function defaultFormGroup(mode: AppMode, hasData: boolean): FormGroupId {
  if (mode === 'confirm' || mode === 'pnr' || mode === 'eticket') return 'booking';
  if (mode === 'invoice') return 'pricing';
  if (mode === 'boarding') return 'flight';
  return hasData ? 'flight' : 'quick';
}

interface FormGroupProps {
  icon: React.ReactNode;
  title: string;
  /** Short state of the group, shown on the title bar while it is folded. */
  summary?: string;
  open: boolean;
  onToggle: () => void;
  /** Keep the body mounted while folded (quick fill listens for Ctrl+V anywhere on the page). */
  keepMounted?: boolean;
  children: React.ReactNode;
}

// One of the four form groups; only one is open at a time (the parent owns which).
export const FormGroup: React.FC<FormGroupProps> = ({ icon, title, summary, open, onToggle, keepMounted = false, children }) => (
  <div className="form-group rounded-[6px] border border-[#E4DFD4] bg-white" data-open={open ? 'true' : 'false'}>
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      className="w-full min-h-[48px] px-3.5 py-2.5 flex items-center gap-2.5 text-left cursor-pointer rounded-[6px]"
    >
      <span className="shrink-0 brand-text" aria-hidden="true">{icon}</span>
      <span className="form-title shrink-0">{title}</span>
      {!open && summary ? (
        <span className="ml-auto min-w-0 truncate text-xs font-tabular" style={{ color: 'var(--ink-2)' }}>
          {summary}
        </span>
      ) : (
        <span className="ml-auto" />
      )}
      <ChevronDown
        className="w-4 h-4 shrink-0 transition-transform"
        style={{ transform: open ? 'rotate(180deg)' : undefined, color: 'var(--ink-2)' }}
        aria-hidden="true"
      />
    </button>
    {open || keepMounted ? (
      <div className={`form-group-body px-3.5 pb-3.5 pt-3 space-y-3 border-t border-[#E4DFD4] ${open ? '' : 'hidden'}`}>
        {children}
      </div>
    ) : null}
  </div>
);
