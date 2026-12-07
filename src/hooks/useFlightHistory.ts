import { useCallback, useRef, useState } from 'react';
import { FlightInfo } from '../types/airline';
import { reconcileFlight } from '../utils/segments';

const MAX_HISTORY = 5;
const COALESCE_WINDOW_MS = 750;

interface HistoryState {
  past: FlightInfo[];
  present: FlightInfo;
  future: FlightInfo[];
}

interface LastEditMeta {
  key: string | null;
  timestamp: number;
}

function areFlightsEqual(a: FlightInfo, b: FlightInfo): boolean {
  const keys = Object.keys(a) as (keyof FlightInfo)[];
  for (const key of keys) {
    if (a[key] !== b[key]) return false;
  }
  return true;
}

export function useFlightHistory(initialFlight: FlightInfo) {
  const [history, setHistory] = useState<HistoryState>({
    past: [],
    present: reconcileFlight(initialFlight),
    future: [],
  });

  const lastEditRef = useRef<LastEditMeta>({ key: null, timestamp: 0 });

  /**
   * Updates flight info while recording up to the last 5 edits in history.
   * Pass `coalesceKey` (e.g. a field name) to group rapid consecutive typing
   * in the same input into a single undoable edit step.
   */
  const updateFlight = useCallback(
    (
      updater: FlightInfo | ((prev: FlightInfo) => FlightInfo),
      coalesceKey?: string,
    ) => {
      const now = Date.now();
      setHistory((prev) => {
        const nextPresent = reconcileFlight(
          typeof updater === 'function' ? updater(prev.present) : updater, prev.present,
        );

        if (areFlightsEqual(prev.present, nextPresent)) {
          return prev;
        }

        const shouldCoalesce =
          Boolean(coalesceKey) &&
          lastEditRef.current.key === coalesceKey &&
          now - lastEditRef.current.timestamp < COALESCE_WINDOW_MS &&
          prev.past.length > 0;

        lastEditRef.current = {
          key: coalesceKey ?? null,
          timestamp: now,
        };

        if (shouldCoalesce) {
          return {
            past: prev.past,
            present: nextPresent,
            future: [],
          };
        }

        const nextPast = [...prev.past, prev.present].slice(-MAX_HISTORY);
        return {
          past: nextPast,
          present: nextPresent,
          future: [],
        };
      });
    },
    [],
  );

  const undo = useCallback(() => {
    lastEditRef.current = { key: null, timestamp: 0 };
    setHistory((prev) => {
      if (prev.past.length === 0) return prev;
      const previous = prev.past[prev.past.length - 1];
      const nextPast = prev.past.slice(0, -1);
      const nextFuture = [prev.present, ...prev.future].slice(0, MAX_HISTORY);
      return {
        past: nextPast,
        present: previous,
        future: nextFuture,
      };
    });
  }, []);

  const redo = useCallback(() => {
    lastEditRef.current = { key: null, timestamp: 0 };
    setHistory((prev) => {
      if (prev.future.length === 0) return prev;
      const next = prev.future[0];
      const nextFuture = prev.future.slice(1);
      const nextPast = [...prev.past, prev.present].slice(-MAX_HISTORY);
      return {
        past: nextPast,
        present: next,
        future: nextFuture,
      };
    });
  }, []);

  return {
    flight: history.present,
    updateFlight,
    undo,
    redo,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    undoCount: history.past.length,
    redoCount: history.future.length,
    maxHistory: MAX_HISTORY,
  };
}
