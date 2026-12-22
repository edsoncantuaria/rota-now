export type LabelSize = '100x150' | '100x50';

export type LabelElement =
  | { type: 'text'; x: number; y: number; h: number; width: number; text: string }
  | { type: 'line'; x: number; y: number; w: number; thickness: number }
  | { type: 'code128'; x: number; y: number; height: number; module: number; value: string }
  | { type: 'qr'; x: number; y: number; magnification: number; value: string }
  | { type: 'graphic'; x: number; y: number; width: number; height: number; gfa: string };

export interface Label {
  orderId: string;
  orderLabel: string;
  code: string;
  size: LabelSize;
  width: number;
  height: number;
  elements: LabelElement[];
  zpl: string;
}

export type LabelSelection = { orderIds: string[] } | { courierId: string };
