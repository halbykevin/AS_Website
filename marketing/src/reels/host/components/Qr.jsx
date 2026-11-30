// A real QR code, drawn module by module in SVG (as ticketPdf.js draws the
// ticket's), and revealed corner to corner. It encodes the hub's address: a
// viewer who points a phone at the screen gets AS Ticketing.

import React, { useMemo } from 'react';
import QRCode from 'qrcode';
import { hubUrl } from '../look';

export default function Qr({ x, y, size, reveal = 1, color, text = hubUrl }) {
  const cells = useMemo(() => {
    const { modules } = QRCode.create(text, { errorCorrectionLevel: 'M' });
    const out = [];
    for (let r = 0; r < modules.size; r++) {
      for (let c = 0; c < modules.size; c++) if (modules.get(r, c)) out.push([r, c]);
    }
    return { n: modules.size, out };
  }, [text]);

  const cell = size / cells.n;
  const span = 2 * (cells.n - 1);
  return (
    <g>
      {cells.out.map(([r, c]) => {
        // A diagonal sweep with a soft edge: each module fades in as the front passes it.
        const t = Math.min(1, Math.max(0, (reveal * 1.25 - (r + c) / span) / 0.25));
        if (t <= 0) return null;
        const inset = (1 - t) * cell * 0.5;
        return (
          <rect
            key={`${r}-${c}`}
            x={x + c * cell + inset}
            y={y + r * cell + inset}
            width={cell * 1.02 - 2 * inset}
            height={cell * 1.02 - 2 * inset}
            fill={color}
          />
        );
      })}
    </g>
  );
}
