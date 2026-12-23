import { useMemo } from 'react';
import { buildQrMatrix } from '../utils/railLogic';

interface QrTicketProps {
  code: string;
  size?: number;
}

export function QrTicket({ code, size = 112 }: QrTicketProps) {
  const matrix = useMemo(() => buildQrMatrix(code, 15), [code]);
  const cells = matrix.length;
  const cellSize = 100 / cells;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      className="bg-white p-1.5 border border-[#E2E6EC] rounded"
      role="img"
      aria-label={`Digital boarding pass QR code for booking ${code}`}
    >
      {matrix.map((row, rIdx) =>
        row.map((filled, cIdx) =>
          filled ? (
            <rect
              key={`${rIdx}-${cIdx}`}
              x={cIdx * cellSize}
              y={rIdx * cellSize}
              width={cellSize + 0.1}
              height={cellSize + 0.1}
              fill="#0F2942"
            />
          ) : null
        )
      )}
    </svg>
  );
}
