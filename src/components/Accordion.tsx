import React from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';

// Chevron shown in an accordion title bar: down = folded (click to open), up = open.
export const AccChevron: React.FC<{ open: boolean }> = ({ open }) => (
  <span
    data-acc-chevron
    className={`p-1 rounded-md border transition-colors whitespace-nowrap shrink-0 ${open ? 'border-brand-border brand-bg-soft brand-text' : 'border-slate-300 bg-white text-slate-900'}`}
  >
    {open ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
  </span>
);

/** Options for the accordion head component. */
export interface AccordionHeadProps {
  /** Whether the accordion body is currently open */
  open: boolean;
  /** Callback called when the user clicks the header to toggle state */
  onToggle?: () => void;
  /** Optional label for accessibility (announced to screen readers) */
  label?: string;
}

/** Click handler for a title bar: folds/unfolds unless the click was on a control inside the bar. */
export function accHeadClick(
  e: React.MouseEvent<HTMLElement>,
  toggle: (() => void) | { onToggle: () => void } | undefined): void {
  if (!toggle) return;
  const toggleFn = typeof toggle === 'function' ? toggle : toggle?.onToggle;
  if (!toggleFn) return;
  const target = e.target as HTMLElement;
  if (target.closest('button, a, input, select, label') && !target.closest('[data-acc-chevron]')) return;
  toggleFn();
}

/** Renderer for an accordion title bar. */
export const AccordionHead: React.FC<AccordionHeadProps> = ({
  open,
  onToggle,
  label = 'Thêm/thêm chi tiết',
}) => (
  <div
    role="button"
    aria-expanded={open}
    onClick={(e) => accHeadClick(e, onToggle)}
    className="flex items-center justify-between cursor-pointer"
  >
    <div className="flex items-center gap-2">
      <span className="form-title">{label}</span>
    </div>
    <AccChevron open={open} />
  </div>
);
