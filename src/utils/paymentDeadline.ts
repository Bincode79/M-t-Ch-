/** Parses a payment deadline from gateway expiry (yyyyMMddHHmmss) or Vietnamese date text. */
export function parsePaymentDeadline(candidates: Array<string | undefined>): number | null {
  for (const raw of candidates) {
    const value = raw?.trim();
    if (!value) continue;
    if (/^\d{14}$/.test(value)) {
      const stamp = new Date(
        Number(value.slice(0, 4)),
        Number(value.slice(4, 6)) - 1,
        Number(value.slice(6, 8)),
        Number(value.slice(8, 10)),
        Number(value.slice(10, 12)),
        Number(value.slice(12, 14)),
      );
      if (!Number.isNaN(stamp.getTime())) return stamp.getTime();
    }
    const dated = value.match(/(\d{1,2})[/.](\d{1,2})[/.](\d{4})/);
    if (!dated) continue;
    const clock = value.match(/(\d{1,2}):(\d{2})/);
    const stamp = new Date(
      Number(dated[3]),
      Number(dated[2]) - 1,
      Number(dated[1]),
      clock ? Number(clock[1]) : 23,
      clock ? Number(clock[2]) : 59,
      clock ? 0 : 59,
    );
    if (!Number.isNaN(stamp.getTime())) return stamp.getTime();
  }
  return null;
}

export function formatPaymentCountdown(remainingMs: number): string {
  if (remainingMs <= 0) return 'Đã hết hạn thanh toán';
  const total = Math.floor(remainingMs / 1000);
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const parts: string[] = [];
  const clock = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  return days > 0 ? `${days} ngày ${clock}` : clock;
}
