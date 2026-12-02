export interface ParsedBaggage {
  included: boolean;
  pieces: number;
  weightKg: number | null;
  raw: string;
}

export function parseBaggageAllowance(rawText: string): ParsedBaggage {
  const raw = (rawText || '').trim();
  const upper = raw.toUpperCase();

  if (!raw) {
    return { included: false, pieces: 0, weightKg: null, raw: 'Chưa cập nhật' };
  }

  const weightMatch = upper.match(/(\d+)\s*KG/);
  const weightKg = weightMatch ? parseInt(weightMatch[1], 10) : null;

  const pieceMatch = upper.match(/(\d+)\s*(?:KIỆN|KIEN|PC|PCS|BAG)/);
  const explicitPieces = pieceMatch ? parseInt(pieceMatch[1], 10) : null;

  const hasZeroIndicator =
    /\b0\s*(?:KG|KIỆN|KIEN|PC)\b/.test(upper) ||
    upper.includes('MUA THÊM') ||
    upper.includes('KHÔNG') ||
    upper.includes('CHƯA');

  if (hasZeroIndicator && (weightKg === null || weightKg === 0) && (explicitPieces === null || explicitPieces === 0)) {
    return {
      included: false,
      pieces: 0,
      weightKg: 0,
      raw,
    };
  }

  const pieces = explicitPieces !== null ? Math.max(1, Math.min(3, explicitPieces)) : 1;

  return {
    included: true,
    pieces,
    weightKg,
    raw,
  };
}
