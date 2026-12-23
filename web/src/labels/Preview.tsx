import JsBarcode from 'jsbarcode';
import QRCode from 'qrcode';
import { gfaPath } from '../lib/zplLogo';
import type { Label, LabelElement } from './types';

/** Module pattern of Code 128 subset B, the subset the ZPL asks the printer for. */
function bars(value: string): string {
  const out: { encodings?: { data: string }[] } = {};
  JsBarcode(out, value, { format: 'CODE128B' });
  return (out.encodings ?? []).map((e) => e.data).join('');
}

/** Same geometry, in printer dots, as the ZPL that is sent to the printer. */
function Element({ element }: { element: LabelElement }) {
  switch (element.type) {
    case 'text':
      return (
        <text
          x={element.x}
          y={element.y + element.h * 0.8}
          fontSize={element.h}
          textLength={element.width || undefined}
          lengthAdjust="spacingAndGlyphs"
          fontFamily="'Roboto Condensed', 'Arial Narrow', Arial, sans-serif"
          fontWeight={700}
        >
          {element.text}
        </text>
      );
    case 'line':
      return <rect x={element.x} y={element.y} width={element.w} height={element.thickness} />;
    case 'code128':
      return (
        <g data-testid="label-barcode">
          {[...bars(element.value)].map((bit, i) =>
            bit === '1' ? (
              <rect
                key={i}
                x={element.x + i * element.module}
                y={element.y}
                width={element.module}
                height={element.height}
              />
            ) : null,
          )}
        </g>
      );
    case 'graphic':
      // The very dots of the `^GFA` field, so the screen and the paper print match the thermal one.
      return (
        <path
          data-testid="label-logo"
          transform={`translate(${element.x} ${element.y})`}
          d={gfaPath(element.gfa)}
        />
      );
    case 'qr': {
      const { modules } = QRCode.create(element.value, { errorCorrectionLevel: 'Q' });
      const size = element.magnification;
      return (
        <g data-testid="label-qr">
          {[...modules.data].map((dark, i) =>
            dark ? (
              <rect
                key={i}
                x={element.x + (i % modules.size) * size}
                y={element.y + Math.floor(i / modules.size) * size}
                width={size}
                height={size}
              />
            ) : null,
          )}
        </g>
      );
    }
  }
}

export function LabelElements({ elements }: { elements: LabelElement[] }) {
  return elements.map((element, index) => <Element key={index} element={element} />);
}

export function LabelPreview({ label, className }: { label: Label; className?: string }) {
  return (
    <svg
      viewBox={`0 0 ${label.width} ${label.height}`}
      className={className}
      role="img"
      aria-label={label.code}
      shapeRendering="crispEdges"
      style={{ background: '#fff', color: '#000' }}
      fill="#000"
    >
      <LabelElements elements={label.elements} />
    </svg>
  );
}
