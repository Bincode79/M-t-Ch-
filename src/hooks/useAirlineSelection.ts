import { useCallback, useState } from "react";
import { AIRLINES, buildAirlineVerifyUrl } from "../data/airlines";
import { AirlineCode, AirlineConfig, FlightInfo, Passenger } from "../types/airline";
import { normalizeTicketNumber } from "../utils/formatters";

export interface UseAirlineSelectionResult {
  airlineCode: AirlineCode;
  setAirlineCode: (code: AirlineCode) => void;
  airline: AirlineConfig;
  selectedFareIdx: number;
  setSelectedFareIdx: (idx: number) => void;
  handleSelectAirline: (
    code: AirlineCode,
    applyDefaults: boolean,
    setFlight: (updater: (prev: FlightInfo) => FlightInfo) => void,
    setPassengers: (updater: (prev: Passenger[]) => Passenger[]) => void,
  ) => void;
}

export function useAirlineSelection(initialAirlineCode: AirlineCode = "VNA"): UseAirlineSelectionResult {
  const [airlineCode, setAirlineCode] = useState<AirlineCode>(initialAirlineCode);
  const [selectedFareIdx, setSelectedFareIdxState] = useState<number>(
    initialAirlineCode === "VNA" ? 1 : 0,
  );

  const airline = AIRLINES[airlineCode];

  const handleSelectAirline = useCallback(
    (
      code: AirlineCode,
      applyDefaults: boolean,
      setFlight: (updater: (prev: FlightInfo) => FlightInfo) => void,
      setPassengers: (updater: (prev: Passenger[]) => Passenger[]) => void,
    ) => {
      const prevVerifyPrefix = AIRLINES[airlineCode].verifyUrl;
      const cfg = AIRLINES[code];
      setAirlineCode(code);

      setPassengers((prev) =>
        prev.map((p, idx) => ({
          ...p,
          ticketNumber: normalizeTicketNumber(p.ticketNumber, cfg.ticketPrefix, idx),
        })),
      );

      setFlight((prev) => {
        const shouldSyncVerifyUrl =
          Boolean(prev.qrCustomData) && prev.qrCustomData.startsWith(prevVerifyPrefix);
        const nextQr = shouldSyncVerifyUrl
          ? buildAirlineVerifyUrl(code, prev.pnr)
          : prev.qrCustomData;

        if (!applyDefaults) {
          return nextQr === prev.qrCustomData ? prev : { ...prev, qrCustomData: nextQr };
        }

        const defaultFareIdx = code === "VNA" ? 1 : 0;
        const preset = cfg.fareClasses[defaultFareIdx];
        setSelectedFareIdxState(defaultFareIdx);

        const numMatch = prev.flightNo.trim().toUpperCase().match(/^(?:VN|VJ|QH|VU|BL)(\d+)$/);
        return {
          ...prev,
          flightNo: numMatch ? `${cfg.iata}${numMatch[1]}` : cfg.defaultFlight,
          aircraft: cfg.fleet[0],
          cabin: preset ? preset.cabin : prev.cabin,
          baggageChecked: preset ? preset.checked : prev.baggageChecked,
          baggageCarry: preset ? preset.carry : prev.baggageCarry,
          qrCustomData: nextQr,
        };
      });
    },
    [airlineCode],
  );

  return {
    airlineCode,
    setAirlineCode,
    airline,
    selectedFareIdx,
    setSelectedFareIdx: setSelectedFareIdxState,
    handleSelectAirline,
  };
}
