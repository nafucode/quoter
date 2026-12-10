import {
  AlignmentType, Document, HeadingLevel, ImageRun, Packer, Paragraph,
  Table, TableCell, TableRow, TextRun, WidthType,
} from 'docx';

type Field = [label: string, value: string];

export interface PiWordData {
  sellerTel: string;
  headerFields: Field[];
  currency: string;
  columns: string[];
  widths: number[];
  items: string[][];
  freight?: Field;
  total: string;
  alternateTotal?: Field;
  terms: Field[];
  bankFields: Field[];
  additionalRequirements: string;
}

const SELLER = 'Suzhou Xinfuji Electromechanical Co., Ltd.';
const ADDRESS = 'Dade Industrial Zone, Taoyuan Town, Wujiang District, Suzhou City, Jiangsu Province, China.';
const BODY_WIDTH = 9720;

function line(text: string, options: { bold?: boolean; center?: boolean; size?: number } = {}) {
  return new Paragraph({
    alignment: options.center ? AlignmentType.CENTER : undefined,
    children: [new TextRun({ text, bold: options.bold, size: options.size })],
  });
}

function field([label, value]: Field) {
  return new Paragraph({
    children: [
      new TextRun({ text: `${label}: `, bold: true }),
      ...value.split(/\r?\n/).map((text, index) => new TextRun({ text, break: index ? 1 : undefined })),
    ],
  });
}

export function buildPiWordDocument(data: PiWordData, banner?: Uint8Array) {
  const widths = data.widths.map((percentage) => Math.round(BODY_WIDTH * percentage / 100));
  const span = widths.length - 2;
  const cell = (value: string, width: number, options: { bold?: boolean; header?: boolean; right?: boolean; span?: number } = {}) =>
    new TableCell({
      width: { size: width, type: WidthType.DXA },
      columnSpan: options.span,
      shading: options.header ? { fill: 'F1F5F9' } : undefined,
      margins: { top: 90, bottom: 90, left: 95, right: 95 },
      children: [new Paragraph({
        alignment: options.right ? AlignmentType.RIGHT : AlignmentType.LEFT,
        children: value.split(/\r?\n/).map((text, i) => new TextRun({ text, bold: options.bold, break: i ? 1 : undefined })),
      })],
    });
  const summary = (label: string, amount: string, bold: boolean) =>
    new TableRow({ cantSplit: true, children: [
      cell(label, widths.slice(0, -2).reduce((a, b) => a + b, 0), { span, bold }),
      cell(amount, widths.slice(-2).reduce((a, b) => a + b, 0), { span: 2, bold, right: true }),
    ] });
  const pricing = new Table({
    width: { size: BODY_WIDTH, type: WidthType.DXA },
    columnWidths: widths,
    rows: [
      new TableRow({ tableHeader: true, cantSplit: true, children: data.columns.map((label, i) =>
        cell(label, widths[i], { bold: true, header: true, right: i >= span })) }),
      ...data.items.map((row) => new TableRow({ cantSplit: true, children: row.map((value, i) =>
        cell(value, widths[i], { right: i >= span })) })),
      ...(data.freight ? [summary(...data.freight, false)] : []),
      summary('Total amount', data.total, true),
      ...(data.alternateTotal ? [summary(...data.alternateTotal, true)] : []),
    ],
  });
  const heading = (text: string) => new Paragraph({ text, heading: HeadingLevel.HEADING_2, keepNext: true });
  const signature = new Table({
    borders: Object.fromEntries(['top', 'bottom', 'left', 'right', 'insideHorizontal', 'insideVertical'].map((key) => [key, { style: 'none' }])),
    width: { size: BODY_WIDTH, type: WidthType.DXA },
    columnWidths: [BODY_WIDTH / 2, BODY_WIDTH / 2],
    rows: [new TableRow({ cantSplit: true, children: ['Buyer (stamp & sign)', 'Seller (stamp & sign)'].map((text) =>
      new TableCell({ children: [line(text, { center: true, bold: true })] })) })],
  });
  return new Document({
    title: 'Proforma Invoice',
    styles: { default: { document: { run: { font: 'Arial', size: 20 }, paragraph: { spacing: { after: 75 } } } } },
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 820, bottom: 850, left: 1093, right: 1093 } } },
      children: [
        ...(banner ? [new Paragraph({
          alignment: AlignmentType.CENTER,
          children: [new ImageRun({ type: 'png', data: banner, transformation: { width: 648, height: 81 } })],
        })] : []),
        line(SELLER, { center: true, bold: true, size: 26 }),
        line(ADDRESS, { center: true }),
        line([data.sellerTel && `Tel: ${data.sellerTel}`, 'Website: www.xinfuji.com', 'E-mail: info@xinfuji.com'].filter(Boolean).join('   '), { center: true }),
        new Paragraph({
          heading: HeadingLevel.TITLE, alignment: AlignmentType.CENTER,
          children: [new TextRun({ text: 'PROFORMA INVOICE', bold: true, size: 38 })],
        }),
        ...data.headerFields.map(field),
        heading(`Price - Currency: ${data.currency}`),
        pricing,
        heading('Commercial Terms'),
        ...data.terms.map(field),
        heading('Bank Information'),
        ...data.bankFields.map(field),
        ...(data.additionalRequirements.trim() ? [heading('Additional Requirements'),
          ...data.additionalRequirements.split(/\r?\n/).map((text) => line(text))] : []),
        new Paragraph({ spacing: { before: 320 } }),
        signature,
      ],
    }],
  });
}

export async function generatePiWordBlob(data: PiWordData) {
  let banner: Uint8Array | undefined;
  try {
    const response = await fetch('/xinfuji-banner-quote.png');
    if (response.ok) banner = new Uint8Array(await response.arrayBuffer());
  } catch {
    // The company text header remains available if the banner cannot load.
  }
  return Packer.toBlob(buildPiWordDocument(data, banner));
}
