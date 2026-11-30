// The printed ticket, as the customer gets it: server/src/ticketPdf.js redrawn
// as SVG in the same millimetres (viewBox 200 x 80, text on its baseline, as
// pdfkit places it), so what the advert shows is what a buyer receives.
//
// Two differences, both because this is a picture of a ticket and not one:
// the cut-outs at the perforation are real holes (the PDF paints them white,
// for paper), and the QR code opens the ticketing hub instead of carrying a
// ticket's AST1 code, so a viewer who scans the screen lands somewhere useful
// and a door scanner would answer "not valid".

import React from 'react';
import { Img, staticFile } from 'remotion';
import { CAIRO, OUTFIT, hubHost, look, sampleTicket } from '../look';
import Qr from './Qr';

const W = 200;
const H = 80;
const STUB_X = 148;
const L = 59;
const R = 141;
const QR_MM = 31;
const PT = 0.3528; // mm per point

function Text({ x, y, size, children, color = look.ticketDark, align = 'left', bold, arabic, fit }) {
  let fontSize = size * PT;
  // The PDF sets a line too long for its box smaller rather than let it run over.
  if (fit) fontSize = Math.min(fontSize, fit / (String(children).length * 0.56));
  return (
    <text
      x={x}
      y={y}
      fill={color}
      fontSize={fontSize}
      fontFamily={arabic ? CAIRO : OUTFIT}
      fontWeight={bold || arabic ? 700 : 400}
      // No direction='rtl': SVG would then anchor 'end' on the left. The bidi
      // algorithm already shapes and orders an Arabic run on its own.
      textAnchor={align === 'right' ? 'end' : align === 'center' ? 'middle' : 'start'}
    >
      {children}
    </text>
  );
}

/** `width` in px; `qr` 0..1 draws the code in; `shine` 0..1 sweeps a highlight across. */
export default function Ticket({ width, qr = 1, shine = -1, ticket = sampleTicket, seat = ticket.seats[0], section = 'Zone A' }) {
  const id = 'host-ticket';
  const sc = (STUB_X + W) / 2;
  const qx = sc - QR_MM / 2;
  const qy = 11;
  const pad = 2.6;
  const base = qy + QR_MM + pad;
  const boxes = [
    { en: 'SECTION', ar: 'القسم', value: section },
    { en: 'ROW', ar: 'الصف', value: ticket.row },
    { en: 'SEAT', ar: 'المقعد', value: seat }
  ];

  return (
    <div style={{ position: 'relative', width, height: (width * H) / W }}>
      <svg viewBox={`0 0 ${W} ${H}`} width={width} height={(width * H) / W} style={{ display: 'block', overflow: 'visible' }}>
        <defs>
          <mask id={`${id}-cut`}>
            <rect x="0" y="0" width={W} height={H} rx="3" fill="#fff" />
            <circle cx={STUB_X} cy="0" r="3.6" fill="#000" />
            <circle cx={STUB_X} cy={H} r="3.6" fill="#000" />
          </mask>
          <linearGradient id={`${id}-shine`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#fff" stopOpacity="0" />
            <stop offset="0.5" stopColor="#fff" stopOpacity="0.55" />
            <stop offset="1" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
        </defs>

        <g mask={`url(#${id}-cut)`}>
          <rect x="0" y="0" width={W} height={H} fill="#fff" />

          {/* The poster panel. With no picture the PDF prints the event's name on dark. */}
          <rect x="0" y="0" width="51" height={H} fill={look.ticketDark} />
          <Text x={25.5} y={41.5} size={13} color="#fff" align="center" bold>
            {ticket.title}
          </Text>

          <rect x={STUB_X} y="0" width={W - STUB_X} height={H} fill={look.ticketRed} />

          {/* The details panel. */}
          <Text x={R} y={11} size={8} align="right" bold>ADMIT ONE</Text>
          <Text x={R} y={15.2} size={8} color={look.ticketGray} align="right" arabic>تذكرة دخول</Text>
          <line x1={L} y1="20" x2={R} y2="20" stroke={look.ticketLine} strokeWidth="0.3" />

          <Text x={L} y={25} size={6} color={look.ticketGray}>DATE</Text>
          <Text x={96} y={25} size={7} color={look.ticketGray} align="right" arabic>التاريخ</Text>
          <Text x={103} y={25} size={6} color={look.ticketGray}>TIME</Text>
          <Text x={R} y={25} size={7} color={look.ticketGray} align="right" arabic>الوقت</Text>
          <Text x={L} y={31.8} size={15} bold fit={96 - L}>{ticket.date}</Text>
          <Text x={103} y={31.8} size={15} bold fit={R - 103}>{ticket.time}</Text>

          <Text x={L} y={41} size={6} color={look.ticketGray}>VENUE</Text>
          <Text x={R} y={41} size={7} color={look.ticketGray} align="right" arabic>المكان</Text>
          <Text x={L} y={46.6} size={9.5} bold>{ticket.venue}</Text>
          <Text x={L} y={50.4} size={6.5} color={look.ticketGray}>{ticket.city}</Text>

          {boxes.map((b, i) => {
            const x0 = L + i * 28;
            const cx = x0 + 13;
            return (
              <g key={b.en}>
                <rect x={x0} y="53.5" width="26" height="15" rx="2" fill="none" stroke={look.ticketRed} strokeWidth="0.45" />
                <Text x={cx} y={56.8} size={5.5} color={look.ticketGray} align="center">{b.en}</Text>
                <Text x={cx} y={59.8} size={7} color={look.ticketGray} align="center" arabic>{b.ar}</Text>
                <Text x={cx} y={66.2} size={19} color={look.ticketRed} align="center" bold fit={23}>{b.value}</Text>
              </g>
            );
          })}

          <Text x={L} y={72} size={6} color={look.ticketGray}>TICKET HOLDER</Text>
          <Text x={L + 17.5} y={72} size={7} color={look.ticketGray} arabic>اسم الحامل</Text>
          <Text x={R} y={72} size={6} color={look.ticketGray} align="right">TICKET NO.</Text>
          <Text x={R} y={76.4} size={8.5} align="right" bold>{ticket.serial}</Text>
          <Text x={L} y={76.4} size={8.5} bold>{ticket.holder}</Text>

          {/* The stub. */}
          <Text x={sc} y={6.2} size={8} color="#fff" align="center" bold>ADMIT ONE</Text>
          <rect x={qx - pad} y={qy - pad} width={QR_MM + 2 * pad} height={QR_MM + 2 * pad} rx="2.5" fill="#fff" />
          <Qr x={qx} y={qy} size={QR_MM} reveal={qr} color={look.ticketDark} />
          <Text x={sc} y={base + 5.2} size={6} color="#fff" align="center" bold>SCAN AT THE ENTRANCE</Text>
          <Text x={sc} y={base + 9.2} size={7.5} color="#fff" align="center" arabic>امسح الرمز عند المدخل</Text>
          <Text x={sc} y={base + 15.2} size={7.5} color="#fff" align="center" bold fit={W - STUB_X - 4}>
            {`SEC ${section}  ·  ROW ${ticket.row}  ·  SEAT ${seat}`}
          </Text>
          <Text x={sc} y={H - 3.2} size={5.8} color="#fff" align="center" fit={W - STUB_X - 4}>
            {`${ticket.serial}   |   ${hubHost}`}
          </Text>

          {/* Perforation. */}
          {Array.from({ length: Math.floor((H - 6) / 2.4) }, (_, k) => (
            <line key={k} x1={STUB_X + 1.2} y1={3 + k * 2.4} x2={STUB_X + 1.2} y2={4.2 + k * 2.4} stroke="#fff" strokeWidth="0.35" />
          ))}

          {shine >= 0 && shine <= 1 ? (
            <rect x={-60 + shine * (W + 120)} y={-10} width="40" height={H + 20} fill={`url(#${id}-shine)`} transform={`skewX(-18)`} />
          ) : null}
        </g>
      </svg>
      {/* The logo is the hub's mark, as in the PDF: 27 mm wide at (59, 5). */}
      <Img
        src={staticFile('host/brand/ticketing-mark.png')}
        style={{ position: 'absolute', left: `${(L / W) * 100}%`, top: `${(5 / H) * 100}%`, width: `${(27 / W) * 100}%` }}
      />
    </div>
  );
}
