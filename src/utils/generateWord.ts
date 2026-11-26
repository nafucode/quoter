import {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell,
  AlignmentType, BorderStyle, WidthType, ShadingType, VerticalAlignTable,
  PageBreak, ImageRun,
} from 'docx';
import { getTranslations, Lang } from '@/data/translations';
import { PartListRow, isPlatformLift, platformText } from '@/data/partListDefaults';
import { platformFeatures } from '@/data/platformFeatures';
import { standardFeatures } from '@/data/standardFeatures';
import { translateStandardFeature } from '@/data/standardFeatureTranslations';
import { translateValueToZh } from '@/data/zhValueMap';
import { translateValueToEs } from '@/data/esValueMap';
import { translateValueToFr } from '@/data/frValueMap';
import { translateValueToVi } from '@/data/viValueMap';
import { translateValueToKm } from '@/data/kmValueMap';
import { translateValueToAr } from '@/data/arValueMap';
import { getCompanyShowcaseContent } from '@/data/companyShowcase';
import { optionalItemOwner } from '@/utils/optionalItemOwner';
import { quoteFreightLabel } from '@/utils/quoteFreightLabel';
import { isDumbwaiter } from '@/utils/isDumbwaiter';
import { dumbwaiterConfigurationRows, dumbwaiterConfigurationTitle } from '@/data/dumbwaiterConfiguration';

// ─── helpers ────────────────────────────────────────────────────────────────

const BORDER = { style: BorderStyle.SINGLE, size: 1, color: '999999' } as const;
const BORDERS = { top: BORDER, bottom: BORDER, left: BORDER, right: BORDER };
const NO_BORDER = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' } as const;
const NO_BORDERS = { top: NO_BORDER, bottom: NO_BORDER, left: NO_BORDER, right: NO_BORDER };

const translateValueForLang = (value: string, lang: Lang) => {
  if (lang === 'zh-en') {
    const zhValue = translateValueToZh(value);
    return zhValue === value ? value : `${value} / ${zhValue}`;
  }
  if (lang === 'zh') return translateValueToZh(value);
  if (lang === 'es') return translateValueToEs(value);
  if (lang === 'fr') return translateValueToFr(value);
  if (lang === 'vi') return translateValueToVi(value);
  if (lang === 'km') return translateValueToKm(value);
  if (lang === 'ar') return translateValueToAr(value);
  return value;
};

// ─── image helpers ───────────────────────────────────────────────────────────

type ImgData = { data: Uint8Array; type: string };

/** Fetch image data from a data-URL (base64) or a regular URL path. Returns null on failure. */
async function fetchImgData(url: string | undefined | null): Promise<ImgData | null> {
  if (!url) return null;
  try {
    if (url.startsWith('data:image/')) {
      // base64 data URL — decode synchronously
      const [header, b64] = url.split(',');
      const typeMatch = header.match(/data:image\/(\w+)/);
      const type = typeMatch?.[1] ?? 'png';
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return { data: bytes, type };
    }
    if (url.startsWith('/') || url.startsWith('http')) {
      // Relative public path or absolute URL — fetch from server
      const res = await fetch(url);
      if (!res.ok) return null;
      const buf = await res.arrayBuffer();
      const ct = res.headers.get('content-type') ?? 'image/png';
      // normalise common mime variants for docx compatibility
      let type = 'png';
      if (ct.includes('svg'))        type = 'svg';
      else if (ct.includes('jpeg') || ct.includes('jpg')) type = 'jpg';
      else if (ct.includes('gif'))   type = 'gif';
      else if (ct.includes('bmp'))   type = 'bmp';
      else if (ct.includes('png'))   type = 'png';
      return { data: new Uint8Array(buf), type };
    }
  } catch { /* ignore */ }
  return null;
}

/** Build a Paragraph with an embedded image, or a plain-text fallback. */
function imgDataToPara(img: ImgData | null, w: number, h: number, fallback = ''): Paragraph {
  if (img) {
    return new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 0 },
      children: [
        new ImageRun({
          type: img.type as any,
          data: img.data,
          transformation: { width: w, height: h },
          altText: { title: 'cabin', description: '', name: 'cabin' },
        }),
      ],
    });
  }
  return new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { after: 0 },
    children: [new TextRun({ text: fallback, size: 18, font: 'Arial', color: '999999' })],
  });
}

/** A cabin-effect table cell that may contain an image or text */
function effectCell(
  content: Paragraph,
  colW: number,
  opts: { bg?: string; bold?: boolean; colSpan?: number } = {},
): TableCell {
  return new TableCell({
    borders: BORDERS,
    width: { size: colW, type: WidthType.DXA },
    columnSpan: opts.colSpan,
    verticalAlign: VerticalAlignTable.CENTER,
    shading: opts.bg ? { fill: opts.bg, type: ShadingType.CLEAR } : undefined,
    margins: { top: 80, bottom: 80, left: 80, right: 80 },
    children: [content],
  });
}

// A4 content width in DXA with 1.5 cm margins: 11906 - 2 * 1701 = 8504
const PAGE_WIDTH = 11906;
const MARGIN = 1134; // ~2 cm
const CONTENT_W = PAGE_WIDTH - MARGIN * 2; // ≈ 9638 DXA

const bold = (text: string, size = 20) =>
  new TextRun({ text, bold: true, size, font: 'Arial' });
const plain = (text: string, size = 20) =>
  new TextRun({ text, size, font: 'Arial' });

const multilineRuns = (prefix: TextRun, text: string, size = 20) => {
  const [firstLine = '', ...restLines] = text.split(/\r?\n/);
  return [
    prefix,
    plain(` ${firstLine}`, size),
    ...restLines.map((line) => new TextRun({ text: line, size, font: 'Arial', break: 1 })),
  ];
};

const para = (
  children: TextRun[],
  opts: { align?: (typeof AlignmentType)[keyof typeof AlignmentType]; spacingAfter?: number; indentLeft?: number } = {},
) =>
  new Paragraph({
    children,
    alignment: opts.align,
    indent: opts.indentLeft ? { left: opts.indentLeft } : undefined,
    spacing: { after: opts.spacingAfter ?? 80 },
  });

const cell = (
  content: string | TextRun[],
  opts: {
    bold?: boolean;
    bg?: string;
    align?: (typeof AlignmentType)[keyof typeof AlignmentType];
    width?: number;
    colSpan?: number;
    rowSpan?: number;
    verticalAlign?: (typeof VerticalAlignTable)[keyof typeof VerticalAlignTable];
  } = {},
) => {
  const textRuns =
    typeof content === 'string'
      ? [new TextRun({ text: content, bold: opts.bold, size: 18, font: 'Arial' })]
      : content;

  return new TableCell({
    borders: BORDERS,
    width: opts.width ? { size: opts.width, type: WidthType.DXA } : undefined,
    columnSpan: opts.colSpan,
    rowSpan: opts.rowSpan,
    verticalAlign: opts.verticalAlign ?? VerticalAlignTable.CENTER,
    shading: opts.bg ? { fill: opts.bg, type: ShadingType.CLEAR } : undefined,
    margins: { top: 60, bottom: 60, left: 100, right: 100 },
    children: [
      new Paragraph({
        children: textRuns,
        alignment: opts.align ?? AlignmentType.LEFT,
        spacing: { after: 0 },
      }),
    ],
  });
};

const headerRow = (cells: { text: string; width: number }[]) =>
  new TableRow({
    tableHeader: true,
    children: cells.map((c) =>
      cell(c.text, { bold: true, bg: 'D9D9D9', width: c.width, align: AlignmentType.CENTER }),
    ),
  });

const EXW_PICKUP_DESTINATION = 'Pickup from factory arranged by the customer. 客户安排工厂自提。';
const formatFreightText = (dest: string, freight: (dest: string) => string) => {
  const normalized = dest.trim().toLowerCase();
  if (normalized.startsWith('from factory')) return `${dest} :`;
  if (normalized.startsWith('to ')) return `Local fee and Freight from factory ${dest} :`;
  return freight(dest);
};
const localizedFreightDestination = (dest: string, language: Lang) =>
  (language === 'zh' || language === 'zh-en') && dest === 'SHANGHAI PORT' ? '上海港' : dest;
const isCargoElevator = (elevator: any) =>
  /freight|cargo/i.test(String(elevator?.description ?? '')) || /^THJW?/i.test(String(elevator?.type ?? ''));
const cargoAdjustedFeatureText = (text: string, hasCargoElevator: boolean) =>
  hasCargoElevator ? text.replace('Leveling when power failure (ARD) included', 'Leveling when power failure (ARD)') : text;

// ─── main export ────────────────────────────────────────────────────────────

export async function generateWordBlob(state: {
  documentMode?: 'quotation' | 'proposal';
  showProposalCommercial?: boolean;
  showCompanyShowcase?: boolean;
  companyName: string;
  country?: string;
  ruc?: string;
  quotationNo: string;
  projectName: string;
  quotationType: string;
  cifPriceDisplay?: 'total' | 'fob-breakdown';
  fobShanghaiLocalCost?: number;
  cifFreightInsurance?: number;
  quotationDate: string;
  elevators: any[];
  freightDestination: string;
  fobFreightLabel?: string;
  freightCost: number;
  exchangeRate: number;
  targetCurrency: string;
  deliveryDays: number;
  paymentTerm: string;
  warrantyMonths: number;
  warrantyText?: string;
  priceValidityDays: number;
  quoteRemarks?: string;
  certificationStandard?: string;
  showCertificationStandard?: boolean;
  shaftFrame: { enabled: boolean; text: string; qty?: number; price: number; elevatorId?: number };
  temperedGlass: { enabled: boolean; text: string; qty?: number; price: number; elevatorId?: number };
  installationFee?: { enabled: boolean; text: string; qty?: number; price: number; elevatorId?: number };
  firstYearMaintenance?: { enabled: boolean; text: string; qty?: number; price: number; elevatorId?: number };
  showPartList?: boolean;
  showFunctionList?: boolean;
  partListTemplate?: string;
  partList: PartListRow[];
  language: Lang;
}): Promise<Blob> {
  const t = getTranslations(state.language);
  const isProposal = state.documentMode === 'proposal';
  const showCommercialContent = !isProposal || Boolean(state.showProposalCommercial);
  const showPartList = state.showPartList ?? true;
  const showFunctionList = state.showFunctionList ?? true;
  const showCompanyShowcase = Boolean(state.showCompanyShowcase);
  const companyShowcaseContent = getCompanyShowcaseContent(state.language);
  const isNoneText = (value: unknown) => String(value ?? '').trim().toLowerCase() === 'none';
  const shouldShowHandrailInQuote = (elev: any) =>
    !isNoneText(elev?.carHandrail) || elev?.showNoneHandrailInQuote !== false;

  // ── pre-fetch banner + all cabin effect images ───────────────────────────
  // Use pre-converted PNG (SVG type is not supported by docx 9.x)
  const bannerImg = await fetchImgData('/xinfuji-banner-quote.png');

  const showcaseImages = showCompanyShowcase
    ? await Promise.all(
        companyShowcaseContent.sections.flatMap((section) => section.images.map(([src]) => src)).map(fetchImgData),
      )
    : [];

  const elevatorImgCache = await Promise.all(
    state.elevators.map(async (elev) => {
      const ce = elev.cabinEffect;
      if (!ce) return null;
      const [cabinImage, cabinImage2, cabinImage3, copImage, lopImage, ceiling, button, floor, landingDoor, handrail, copLogo] =
        await Promise.all([
          fetchImgData(ce.cabinImage),
          fetchImgData(ce.cabinImage2),
          fetchImgData(ce.cabinImage3),
          fetchImgData(ce.copImage),
          fetchImgData(ce.lopImage),
          fetchImgData(ce.ceiling?.type === 'image' ? ce.ceiling.value : null),
          fetchImgData(ce.button?.type === 'image' ? ce.button.value : null),
          fetchImgData(ce.floor?.type === 'image' ? ce.floor.value : null),
          fetchImgData(ce.landingDoor?.type === 'image' ? ce.landingDoor.value : null),
          fetchImgData(ce.handrail?.type === 'image' ? ce.handrail.value : null),
          fetchImgData(ce.copLogo?.type === 'image' ? ce.copLogo.value : null),
        ]);
      return { cabinImage, cabinImage2, cabinImage3, copImage, lopImage, ceiling, button, floor, landingDoor, handrail, copLogo };
    }),
  );

  // ── computed totals ──────────────────────────────────────────────────────
  const elevatorsTotal = state.elevators.reduce(
    (s, e) => s + (Number(e.unitPrice) || 0) * (Number(e.qty) || 0),
    0,
  );
  const optionals =
    (state.shaftFrame.enabled ? (Number(state.shaftFrame.price) || 0) * (Number(state.shaftFrame.qty) || 0) : 0) +
    (state.temperedGlass.enabled ? (Number(state.temperedGlass.price) || 0) * (Number(state.temperedGlass.qty) || 0) : 0) +
    [state.installationFee, state.firstYearMaintenance].reduce((sum, item) => sum + (item?.enabled ? (Number(item.price) || 0) * Number(item.qty ?? 1) : 0), 0);
  const isExw = state.quotationType === 'EXW';
  const isDefaultExwNoChargeDestination =
    !state.freightDestination ||
    state.freightDestination === EXW_PICKUP_DESTINATION ||
    state.freightDestination === 'e.g., Port of Shanghai' ||
    state.freightDestination === 'SHANGHAI PORT';
  const shouldChargeFreight = !isExw || !isDefaultExwNoChargeDestination;
  const usesCifBreakdown = state.quotationType === 'CIF' && state.cifPriceDisplay === 'fob-breakdown';
  const goodsAndServicesTotal = elevatorsTotal + optionals;
  const fobShanghaiTotal = goodsAndServicesTotal + Number(state.fobShanghaiLocalCost || 0);
  const grandTotal = usesCifBreakdown
    ? fobShanghaiTotal + Number(state.cifFreightInsurance || 0)
    : goodsAndServicesTotal + (shouldChargeFreight ? Number(state.freightCost) : 0);
  const validUntil = (() => {
    try {
      const d = new Date(state.quotationDate);
      if (isNaN(d.getTime())) return '';
      d.setDate(d.getDate() + Number(state.priceValidityDays));
      return d.toLocaleDateString('en-CA');
    } catch {
      return '';
    }
  })();

  // ── sections ─────────────────────────────────────────────────────────────
  const children: (Paragraph | Table)[] = [];

  // === BANNER (company header image) ===
  // Banner SVG is 1200×150 — scale to full content width
  // CONTENT_W DXA → pixels at 96dpi: 9638/1440 * 96 ≈ 643px; height = 643 * 150/1200 ≈ 80px
  if (bannerImg) {
    children.push(
      new Paragraph({
        spacing: { before: 0, after: 160 },
        children: [
          new ImageRun({
            type: bannerImg.type as any,
            data: bannerImg.data,
            transformation: { width: 643, height: 80 },
            altText: { title: 'XINFUJI Header', description: '', name: 'header' },
          }),
        ],
      }),
    );
  }

  // === QUOTATION TITLE ===
  children.push(
    para([bold(isProposal ? (state.language === 'zh' ? '参数方案' : state.language === 'zh-en' ? 'Technical Proposal / 参数方案' : 'Technical Proposal') : `${t.quotation}`, 32)], { align: AlignmentType.CENTER, spacingAfter: 120 }),
  );

  // Info table (2-col)
  const infoColW = Math.floor(CONTENT_W / 2);
  const shouldShowRuc = state.country === 'Peru' && Boolean(state.ruc?.trim());
  children.push(
    new Table({
      width: { size: CONTENT_W, type: WidthType.DXA },
      columnWidths: [infoColW, CONTENT_W - infoColW],
      borders: NO_BORDERS,
      rows: [
        new TableRow({
          children: [
            cell([bold(`${t.company}: `, 20), plain(state.companyName, 20)], {
              width: infoColW,
            }),
            cell([bold(`${isProposal ? (state.language === 'zh' ? '方案编号' : state.language === 'zh-en' ? 'Proposal No / 方案编号' : 'Proposal No') : t.quotationNo}: `, 20), plain(state.quotationNo, 20)], {
              width: CONTENT_W - infoColW,
            }),
          ],
        }),
        ...(shouldShowRuc
          ? [
              new TableRow({
                children: [
                  cell([bold('RUC: ', 20), plain(state.ruc || '', 20)], {
                    width: infoColW,
                  }),
                  cell('', {
                    width: CONTENT_W - infoColW,
                  }),
                ],
              }),
            ]
          : []),
        new TableRow({
          children: [
            cell([bold(`${t.projectName}: `, 20), plain(state.projectName, 20)], {
              width: infoColW,
            }),
            cell(showCommercialContent ? [bold(`${t.quotationType}: `, 20), plain(state.quotationType, 20)] : '', {
              width: CONTENT_W - infoColW,
            }),
          ],
        }),
      ],
    }),
  );
  children.push(para([], { spacingAfter: 200 }));

  // === PRICE TABLE ===
  if (showCommercialContent) {
  children.push(para([bold(t.priceTitle, 22)], { spacingAfter: 80 }));

  // col widths: description, specs, qty, unit price, total price
  const priceCols = [3200, 2600, 800, 1400, 1638];
  const priceHeaderCells = [
    { text: t.colDescription, width: priceCols[0] },
    { text: t.colSpecs, width: priceCols[1] },
    { text: t.colQty, width: priceCols[2] },
    { text: t.colUnitPrice, width: priceCols[3] },
    { text: t.colTotalPrice, width: priceCols[4] },
  ];

  const priceRows: TableRow[] = [headerRow(priceHeaderCells)];

  // Elevator rows
  state.elevators.forEach((elev) => {
    const specLines = [
      `${elev.capacity}KG / ${elev.speed}M/S`,
      `${elev.floorsStops}`,
      `${elev.machineRoom || ''}`,
      `${elev.doorOpeningSize || ''}`,
    ]
      .filter(Boolean)
      .join(', ');

    const unitP = Number(elev.unitPrice) || 0;
    const qty = Number(elev.qty) || 1;
    priceRows.push(
      new TableRow({
        children: [
          cell(elev.description || 'Passenger Lift', { width: priceCols[0] }),
          cell(specLines, { width: priceCols[1] }),
          cell(String(qty), { width: priceCols[2], align: AlignmentType.CENTER }),
          cell(`USD ${unitP.toLocaleString()}`, { width: priceCols[3], align: AlignmentType.RIGHT }),
          cell(`USD ${(unitP * qty).toLocaleString()}`, {
            width: priceCols[4],
            align: AlignmentType.RIGHT,
          }),
        ],
      }),
    );
  // Optional rows follow their selected elevator.
  if (state.shaftFrame.enabled && optionalItemOwner(state.shaftFrame, state.elevators) === elev.id) {
    const shaftFrameQty = Number(state.shaftFrame.qty) || 1;
    const shaftFrameUnitPrice = Number(state.shaftFrame.price) || 0;
    priceRows.push(
      new TableRow({
        children: [
          cell(state.shaftFrame.text, { width: priceCols[0] + priceCols[1], colSpan: 2 }),
          cell(String(shaftFrameQty), { width: priceCols[2], align: AlignmentType.CENTER }),
          cell(`USD ${shaftFrameUnitPrice.toLocaleString()}`, {
            width: priceCols[3],
            align: AlignmentType.RIGHT,
          }),
          cell(`USD ${(shaftFrameUnitPrice * shaftFrameQty).toLocaleString()}`, {
            width: priceCols[4],
            align: AlignmentType.RIGHT,
          }),
        ],
      }),
    );
  }
  if (state.temperedGlass.enabled && optionalItemOwner(state.temperedGlass, state.elevators) === elev.id) {
    const temperedGlassQty = Number(state.temperedGlass.qty) || 1;
    const temperedGlassUnitPrice = Number(state.temperedGlass.price) || 0;
    priceRows.push(
      new TableRow({
        children: [
          cell(state.temperedGlass.text, { width: priceCols[0] + priceCols[1], colSpan: 2 }),
          cell(String(temperedGlassQty), { width: priceCols[2], align: AlignmentType.CENTER }),
          cell(`USD ${temperedGlassUnitPrice.toLocaleString()}`, {
            width: priceCols[3],
            align: AlignmentType.RIGHT,
          }),
          cell(`USD ${(temperedGlassUnitPrice * temperedGlassQty).toLocaleString()}`, {
            width: priceCols[4],
            align: AlignmentType.RIGHT,
          }),
        ],
      }),
    );
  }

  [state.installationFee, state.firstYearMaintenance].forEach(item => {
    if (!item?.enabled || optionalItemOwner(item, state.elevators) !== elev.id) return;
    const qty = Number(item.qty ?? 1);
    const price = Number(item.price) || 0;
    priceRows.push(new TableRow({ children: [
      cell(item.text, { width: priceCols[0] + priceCols[1], colSpan: 2 }),
      cell(String(qty), { width: priceCols[2], align: AlignmentType.CENTER }),
      cell(`USD ${price.toLocaleString()}`, { width: priceCols[3], align: AlignmentType.RIGHT }),
      cell(`USD ${(price * qty).toLocaleString()}`, { width: priceCols[4], align: AlignmentType.RIGHT }),
    ] }));
  });
  });

  // Freight / EXW pickup row
  if (!shouldChargeFreight) {
    priceRows.push(new TableRow({ children: [cell(t.exwPickup, {
      width: priceCols.reduce((sum, col) => sum + col, 0),
      colSpan: 5,
    })] }));
  } else if (usesCifBreakdown) {
    const fobLabel = state.language === 'zh'
      ? 'FOB 上海港'
      : state.language === 'zh-en' ? 'FOB SHANGHAI PORT / FOB 上海港' : 'FOB SHANGHAI PORT';
    const oceanLabel = state.language === 'zh'
      ? `海运费和保险费至 ${localizedFreightDestination(state.freightDestination, state.language)}`
      : state.language === 'zh-en'
        ? `Ocean Freight & Insurance to ${state.freightDestination} / 海运费和保险费`
        : `Ocean Freight & Insurance to ${state.freightDestination}`;
    priceRows.push(
      new TableRow({ children: [
        cell(`${fobLabel}:`, { width: priceCols[0] + priceCols[1] + priceCols[2] + priceCols[3], colSpan: 4 }),
        cell(`USD ${fobShanghaiTotal.toLocaleString()}`, { width: priceCols[4], align: AlignmentType.RIGHT }),
      ] }),
      new TableRow({ children: [
        cell(`${oceanLabel}:`, { width: priceCols[0] + priceCols[1] + priceCols[2] + priceCols[3], colSpan: 4 }),
        cell(`USD ${Number(state.cifFreightInsurance || 0).toLocaleString()}`, { width: priceCols[4], align: AlignmentType.RIGHT }),
      ] }),
    );
  } else {
    priceRows.push(new TableRow({ children: [
      cell(quoteFreightLabel(state.quotationType, state.fobFreightLabel, formatFreightText(localizedFreightDestination(state.freightDestination, state.language), t.freight)), {
        width: priceCols[0] + priceCols[1] + priceCols[2] + priceCols[3],
        colSpan: 4,
      }),
      cell(`USD ${Number(state.freightCost).toLocaleString()}`, {
        width: priceCols[4],
        align: AlignmentType.RIGHT,
      }),
    ] }));
  }

  // Total row
  priceRows.push(
    new TableRow({
      children: [
        cell(usesCifBreakdown ? `TOTAL CIF ${state.freightDestination}` : t.totalAmount, {
          width: priceCols[0] + priceCols[1] + priceCols[2] + priceCols[3],
          colSpan: 4,
          bold: true,
          bg: 'FFF2CC',
        }),
        cell(`USD ${grandTotal.toLocaleString()}`, {
          width: priceCols[4],
          align: AlignmentType.RIGHT,
          bold: true,
          bg: 'FFF2CC',
        }),
      ],
    }),
  );

  children.push(
    new Table({
      width: { size: CONTENT_W, type: WidthType.DXA },
      columnWidths: priceCols,
      rows: priceRows,
    }),
  );

  children.push(para([], { spacingAfter: 200 }));

  // === TERMS ===
  if (state.language === 'zh-en') {
    const zhEnDeliveryText = `${state.deliveryDays} days after receive down payment and confirmed drawing. / ${state.deliveryDays} 个工作日（收到定金及确认图纸后起算）。`;
    const zhEnPriceValidityText = `${state.priceValidityDays} days / ${state.priceValidityDays} 天${validUntil ? ` (until / 至 ${validUntil})` : ''}`;
    children.push(para([bold('I. Delivery/交货期:')], {}));
    children.push(para([plain(zhEnDeliveryText)], { indentLeft: 420 }));
    children.push(para([bold('II. Payment term / 付款方式:')], {}));
    children.push(para([plain(state.paymentTerm)], { indentLeft: 420 }));
    children.push(para([bold('III. Warranty/质保:')], {}));
    children.push(para([plain(state.warrantyText || `${state.warrantyMonths} months from the date the goods depart from the port of shipment.`)], { indentLeft: 420 }));
    children.push(para([bold('IV. Price validity / 报价有效期:')], {}));
    children.push(para([plain(zhEnPriceValidityText)], { indentLeft: 420 }));
    if (state.quoteRemarks?.trim()) {
      children.push(para([bold('Remarks / 备注:')], {}));
      children.push(para([plain(state.quoteRemarks)], { indentLeft: 420 }));
    }
    if (state.showCertificationStandard ?? false) {
      children.push(para([bold('V. Compliance standard / 符合标准:'), plain(` ${state.certificationStandard || 'CE Certification'}`)], {}));
    }
  } else {
    children.push(para([bold(t.delivery), plain(` ${state.deliveryDays} ${t.deliverySuffix}`)], {}));
    children.push(para(multilineRuns(bold(t.paymentTerm), state.paymentTerm), {}));
    children.push(
      para([bold(t.warranty), plain(` ${state.warrantyText || `${state.warrantyMonths} ${t.warrantySuffix}`}`)], {}),
    );
    children.push(
      para(
        [
          bold(t.priceValidity),
          plain(
            ` ${state.priceValidityDays} ${t.days}${validUntil ? ` (${t.until} ${validUntil})` : ''}`,
          ),
        ],
        {},
      ),
    );
    if (state.quoteRemarks?.trim()) {
      children.push(
        para([bold(t.remarks), plain(` ${state.quoteRemarks}`)], {}),
      );
    }
    if (state.showCertificationStandard ?? false) {
      children.push(
        para([bold(t.complianceStandard), plain(` ${state.certificationStandard || 'CE Certification'}`)], {}),
      );
    }
  }
  children.push(para([], { spacingAfter: 200 }));
  }

  // === SPECIFICATIONS (one per elevator) ===
  children.push(
    para([bold(t.specificationsTitle, 24)], {
      align: AlignmentType.CENTER,
      spacingAfter: 120,
    }),
  );

  const specCols = [Math.floor(CONTENT_W / 2), CONTENT_W - Math.floor(CONTENT_W / 2)];

  state.elevators.forEach((elev, idx) => {
    const showHandrail = shouldShowHandrailInQuote(elev);
    if (idx > 0) {
      // page break before each subsequent elevator
      children.push(new Paragraph({ children: [new PageBreak()], spacing: { after: 0 } }));
    }
    children.push(
      para([bold(elev.title || t.elevatorHeader(elev.id ?? idx + 1), 22)], {
        align: AlignmentType.CENTER,
        spacingAfter: 80,
      }),
    );

    const specSection = (title: string, rows: [string, string][]) => {
      const tableRows: TableRow[] = [
        new TableRow({
          children: [
            cell(title, { bold: true, bg: 'BDD7EE', colSpan: 2, width: CONTENT_W }),
          ],
        }),
        ...rows.map(
          ([label, value]) =>
            new TableRow({
              children: [
                cell(label, { width: specCols[0], bg: 'F5F5F5' }),
                cell(translateValueForLang(String(value), state.language), { width: specCols[1] }),
              ],
            }),
        ),
      ];
      children.push(
        new Table({
          width: { size: CONTENT_W, type: WidthType.DXA },
          columnWidths: specCols,
          rows: tableRows,
        }),
      );
      children.push(para([], { spacingAfter: 100 }));
    };

    // I. Basic
    specSection(t.secBasic, [
      [t.specDescription, elev.description ?? ''],
      [t.specType, elev.type ?? ''],
      [t.specCapacity, String(elev.capacity ?? '')],
      [t.specSpeed, String(elev.speed ?? '')],
      [t.specFloors, elev.floorsStops ?? ''],
      [t.specControl, elev.controlSystem ?? ''],
      [t.specServing, elev.servingFloors ?? ''],
      [t.specEntrances, elev.entrances ?? ''],
      [t.specPower, elev.powerVoltage ?? ''],
      [t.specLighting, elev.lightingVoltage ?? ''],
      [t.specFrequency, elev.frequency ?? ''],
      [t.specDrive, elev.driveSystem ?? ''],
    ]);

    // II. Hoistway
    const hoistwaySpecRows: [string, string][] = [
      [t.specTravel, String(elev.travel ?? '')],
      [t.specHeadroom, String(elev.headroom ?? '')],
      [t.specPit, String(elev.pitDepth ?? '')],
      [t.specShaftSize, elev.shaftSize ?? ''],
      [t.specShaftConst, elev.shaftConstruction ?? ''],
    ];
    if (elev.machineRoom === 'MR') {
      hoistwaySpecRows.splice(4, 0, [t.specMachineRoom, elev.machineRoomSize ?? '']);
    }
    specSection(t.secHoistway, hoistwaySpecRows);

    // III. Car
    const carSpecRows: [string, string][] = [
      [t.specCopPlate, elev.copPlate ?? ''],
      [t.specCarDim, elev.carNetDimension ?? ''],
      [t.specCeiling, elev.carCeiling ?? ''],
      [t.specCarFloor, elev.carFloor ?? ''],
      [t.specWallLeft, elev.carWall?.left ?? ''],
      [t.specWallRight, elev.carWall?.right ?? ''],
      [t.specWallRear, elev.carWall?.rear ?? ''],
    ];
    if (showHandrail) {
      carSpecRows.splice(4, 0, [t.specHandrail, elev.carHandrail ?? '']);
    }
    specSection(t.secCar, carSpecRows);

    // IV. Door
    specSection(t.secDoor, [
      [t.specDoorType, elev.doorOpeningType ?? ''],
      [t.specDoorSize, elev.doorOpeningSize ?? ''],
      [t.specDoorHeader, elev.doorHeaderType ?? ''],
      ['Door Sill', elev.doorSill ?? 'Aluminum Alloy'],
      ...(elev.fireRatedDoors ? [['Landing Door Fire Rating', elev.doorFireRating ?? 'E30'] as [string, string]] : []),
      [t.specDoor1st, elev.firstFloorDoor ?? ''],
      [t.specDoorOther, elev.otherFloorsDoor ?? ''],
      [t.specDoorJambBase, elev.baseFloorJamb ?? 'Standard Narrow Jamb'],
      [t.specDoorJambOther, elev.otherFloorsJamb ?? 'Standard Narrow Jamb'],
    ]);

    // V. Function
    const functionsList = (elev.otherFunctions ?? [])
      .filter((f: any) => f.checked)
      .map((f: any) => f.name)
      .join(', ');
    specSection(t.secFunction, [
      [isDumbwaiter(elev) ? t.lop : t.specCopLop, elev.copLop ?? ''],
      [t.specIncluded, functionsList],
    ]);

    // === DECORATION EFFECT (only when at least one image was fetched) ===
    const imgs = elevatorImgCache[idx];
    const ce = elev.cabinEffect;
    const hideCop = isDumbwaiter(elev);
    const proposalCabinCount = Math.min(3, Math.max(1, Number(elev.proposalCabinCount) || (elev.showThreeCabinsInProposal ? 3 : 1)));
    const hasAnyImage =
      imgs &&
      (imgs.cabinImage || imgs.cabinImage2 || imgs.cabinImage3 || imgs.copImage || imgs.lopImage ||
        imgs.ceiling || imgs.button || imgs.floor ||
        imgs.landingDoor || (showHandrail && imgs.handrail) || imgs.copLogo);

    if (ce && imgs && hasAnyImage) {
      children.push(new Paragraph({ children: [new PageBreak()], spacing: { after: 0 } }));
      children.push(
        para([bold(t.decorationTitle, 22)], { align: AlignmentType.CENTER, spacingAfter: 40 }),
      );
      children.push(
        para(
          [new TextRun({ text: t.decorationNote, italics: true, size: 16, font: 'Arial', color: '888888' })],
          { align: AlignmentType.CENTER, spacingAfter: 100 },
        ),
      );

      const effColW = Math.floor(CONTENT_W / 3);
      const effCols = [effColW, effColW, CONTENT_W - effColW * 2];

      const hdrCell = (text: string, colW: number) =>
        effectCell(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 0 },
            children: [new TextRun({ text, bold: true, size: 18, font: 'Arial' })],
          }),
          colW,
          { bg: 'F0F0F0' },
        );

      // value cell: use pre-fetched image data, fall back to text value
      const valCell = (
        imgData: ImgData | null,
        effectItem: { type: string; value: string } | undefined,
        imgW: number,
        imgH: number,
        colW: number,
      ) => {
        const textVal = effectItem?.type === 'text' ? (effectItem.value ?? '') : '';
        return effectCell(imgDataToPara(imgData, imgW, imgH, textVal), colW);
      };

      children.push(
        new Table({
          width: { size: CONTENT_W, type: WidthType.DXA },
          columnWidths: effCols,
          rows: [
            // Row 1 header: CABIN / COP / LOP
            new TableRow({
              children: isProposal && proposalCabinCount === 1
                ? [effectCell(new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: t.cabin, bold: true, size: 18, font: 'Arial' })] }), CONTENT_W, { bg: 'F0F0F0', colSpan: 3 })]
                : isProposal && proposalCabinCount === 2
                  ? [hdrCell(`${t.cabin} 1`, effCols[0]), effectCell(new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: `${t.cabin} 2`, bold: true, size: 18, font: 'Arial' })] }), effCols[1] + effCols[2], { bg: 'F0F0F0', colSpan: 2 })]
                : isProposal
                  ? [hdrCell(`${t.cabin} 1`, effCols[0]), hdrCell(`${t.cabin} 2`, effCols[1]), hdrCell(`${t.cabin} 3`, effCols[2])]
                  : hideCop
                    ? [effectCell(new Paragraph({ alignment: AlignmentType.CENTER, children: [bold(t.cabin, 18)] }), effCols[0] + effCols[1], { bg: 'F0F0F0', colSpan: 2 }), hdrCell(t.lop, effCols[2])]
                    : [hdrCell(t.cabin, effCols[0]), hdrCell(t.cop, effCols[1]), hdrCell(t.lop, effCols[2])],
            }),
            // Row 2: main images — large height to fill ~40% of page
            new TableRow({
              height: { value: 4500, rule: 'atLeast' },
              children: isProposal && proposalCabinCount === 1
                ? [effectCell(imgDataToPara(imgs.cabinImage, 260, 330), CONTENT_W, { colSpan: 3 })]
                : isProposal && proposalCabinCount === 2
                  ? [effectCell(imgDataToPara(imgs.cabinImage, 188, 330), effCols[0]), effectCell(imgDataToPara(imgs.cabinImage2, 260, 330), effCols[1] + effCols[2], { colSpan: 2 })]
                : !isProposal && hideCop
                  ? [effectCell(imgDataToPara(imgs.cabinImage, 300, 330), effCols[0] + effCols[1], { colSpan: 2 }), effectCell(imgDataToPara(imgs.lopImage, 140, 330), effCols[2])]
                : [
                    effectCell(imgDataToPara(imgs.cabinImage, 188, 330), effCols[0]),
                    effectCell(imgDataToPara(isProposal ? imgs.cabinImage2 : imgs.copImage, isProposal ? 188 : 110, 330), effCols[1]),
                    effectCell(imgDataToPara(isProposal ? imgs.cabinImage3 : imgs.lopImage, isProposal ? 188 : 140, 330), effCols[2]),
                  ],
            }),
            ...(isProposal ? [
              new TableRow({
                children: hideCop
                  ? [effectCell(new Paragraph({ alignment: AlignmentType.CENTER, children: [bold(t.lop, 18)] }), CONTENT_W, { bg: 'F0F0F0', colSpan: 3 })]
                  : [hdrCell(t.cop, effCols[0]), hdrCell(t.lop, effCols[1]), hdrCell(t.copLogo, effCols[2])],
              }),
              new TableRow({
                height: { value: 3000, rule: 'atLeast' as const },
                children: hideCop
                  ? [effectCell(imgDataToPara(imgs.lopImage, 140, 240), CONTENT_W, { colSpan: 3 })]
                  : [
                  effectCell(imgDataToPara(imgs.copImage, 110, 240), effCols[0]),
                  effectCell(imgDataToPara(imgs.lopImage, 140, 240), effCols[1]),
                  valCell(imgs.copLogo, ce.copLogo, 150, 176, effCols[2]),
                ],
              }),
            ] : []),
            // Row 3 header: CEILING / BUTTON / FLOOR
            new TableRow({
              children: [hdrCell(t.cellCeiling, effCols[0]), hdrCell(t.cellButton, effCols[1]), hdrCell(t.cellFloor, effCols[2])],
            }),
            // Row 4: ceiling / button / floor values
            new TableRow({
              height: { value: 2200, rule: 'atLeast' },
              children: [
                valCell(imgs.ceiling, ce.ceiling, 188, 200, effCols[0]),
                valCell(imgs.button, ce.button, 120, 200, effCols[1]),
                valCell(imgs.floor, ce.floor, 188, 200, effCols[2]),
              ],
            }),
            // Row 5 header: LANDING DOOR / HANDRAIL / COP LOGO
            new TableRow({
              children: isProposal || hideCop
                ? showHandrail
                  ? [effectCell(new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: t.landingDoor, bold: true, size: 18, font: 'Arial' })] }), effCols[0] + effCols[1], { bg: 'F0F0F0', colSpan: 2 }), hdrCell(t.handrail, effCols[2])]
                  : [effectCell(new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: t.landingDoor, bold: true, size: 18, font: 'Arial' })] }), CONTENT_W, { bg: 'F0F0F0', colSpan: 3 })]
                : showHandrail
                ? [hdrCell(t.landingDoor, effCols[0]), hdrCell(t.handrail, effCols[1]), hdrCell(t.copLogo, effCols[2])]
                : [
                    effectCell(
                      new Paragraph({
                        alignment: AlignmentType.CENTER,
                        spacing: { after: 0 },
                        children: [new TextRun({ text: t.landingDoor, bold: true, size: 18, font: 'Arial' })],
                      }),
                      effCols[0] + effCols[1],
                      { bg: 'F0F0F0', colSpan: 2 },
                    ),
                    hdrCell(t.copLogo, effCols[2]),
                  ],
            }),
            // Row 6: landing door / handrail / cop logo — large height
            new TableRow({
              height: { value: 3800, rule: 'atLeast' },
              children: isProposal || hideCop
                ? showHandrail
                  ? [effectCell(imgDataToPara(imgs.landingDoor, 260, 300, ce.landingDoor?.type === 'text' ? ce.landingDoor.value ?? '' : ''), effCols[0] + effCols[1], { colSpan: 2 }), valCell(imgs.handrail, ce.handrail, 188, 220, effCols[2])]
                  : [effectCell(imgDataToPara(imgs.landingDoor, 260, 300, ce.landingDoor?.type === 'text' ? ce.landingDoor.value ?? '' : ''), CONTENT_W, { colSpan: 3 })]
                : showHandrail
                ? [
                    valCell(imgs.landingDoor, ce.landingDoor, 188, 300, effCols[0]),
                    valCell(imgs.handrail,   ce.handrail,    188, 220, effCols[1]),
                    valCell(imgs.copLogo,    ce.copLogo,     150, 176, effCols[2]),
                  ]
                : [
                    effectCell(imgDataToPara(imgs.landingDoor, 188, 300, ce.landingDoor?.type === 'text' ? ce.landingDoor.value ?? '' : ''), effCols[0] + effCols[1], { colSpan: 2 }),
                    valCell(imgs.copLogo, ce.copLogo, 150, 176, effCols[2]),
                  ],
            }),
          ],
        }),
      );
    }
  });

  if (showPartList || showFunctionList) {
    children.push(new Paragraph({ children: [new PageBreak()], spacing: { after: 0 } }));
  }

  const hasDumbwaiter = state.elevators.some(isDumbwaiter);
  const hasOtherLift = state.elevators.some(elevator => !isDumbwaiter(elevator));
  const hasPlatformLift = state.elevators.some(isPlatformLift);
  const hasStandardLift = state.elevators.some(elevator => !isDumbwaiter(elevator) && !isPlatformLift(elevator));
  if (hasDumbwaiter && (showPartList || showFunctionList)) {
    children.push(para([bold(dumbwaiterConfigurationTitle, 24)], { spacingAfter: 120 }));
    const widths = [600, 2700, CONTENT_W - 3300];
    const rows = dumbwaiterConfigurationRows(showPartList, showFunctionList);
    children.push(new Table({
      width: { size: CONTENT_W, type: WidthType.DXA }, columnWidths: widths,
      rows: [headerRow(['No.', 'Component / Function', 'Specification / Description'].map((text, i) => ({ text, width: widths[i] }))),
        ...rows.flatMap((row, index) => [
          ...(index === 0 || rows[index - 1].section !== row.section
            ? [new TableRow({ children: [cell(row.section, { width: CONTENT_W, colSpan: 3 })] })] : []),
          new TableRow({ cantSplit: true, children: [cell(String(row.number), { width: widths[0] }), cell(row.name, { width: widths[1] }), cell(row.details, { width: widths[2] })] }),
        ]),
      ],
    }));
    if (hasOtherLift) children.push(new Paragraph({ children: [new PageBreak()] }));
  }

  if (showPartList && hasOtherLift) {
    children.push(
      para([bold(t.partListTitle, 24)], { align: AlignmentType.CENTER, spacingAfter: 120 }),
    );

    const partListGroups = [
      ...(state.partListTemplate !== 'platform'
        ? [{ title: 'Standard Elevator', isPlatform: false, rows: state.partList.filter((row) => !row.id.startsWith('platform-')) }]
        : []),
      ...(state.partListTemplate !== 'standard'
        ? [{ title: 'Platform Lift', isPlatform: true, rows: state.partList.filter((row) => row.id.startsWith('platform-')) }]
        : []),
    ];

    partListGroups.forEach((group, groupIndex) => {
      if (state.partListTemplate === 'both' || group.isPlatform) {
        if (groupIndex) children.push(para([], { spacingAfter: 80 }));
        children.push(para([bold(group.title, 20)], { spacingAfter: 80 }));
      }
      const partCols = group.isPlatform
        ? [
            Math.floor(CONTENT_W * 0.08),
            Math.floor(CONTENT_W * 0.28),
            Math.floor(CONTENT_W * 0.42),
            CONTENT_W - Math.floor(CONTENT_W * 0.08) - Math.floor(CONTENT_W * 0.28) - Math.floor(CONTENT_W * 0.42),
          ]
        : [Math.floor(CONTENT_W * 0.5), Math.floor(CONTENT_W * 0.25), CONTENT_W - Math.floor(CONTENT_W * 0.5) - Math.floor(CONTENT_W * 0.25)];
      const partRows: TableRow[] = [
        group.isPlatform
          ? headerRow([
              { text: 'No.', width: partCols[0] },
              { text: platformText('Category 类别', state.language), width: partCols[1] },
              { text: platformText('Component 名称', state.language), width: partCols[2] },
              { text: platformText('Brand 品牌', state.language), width: partCols[3] },
            ])
          : headerRow([
              { text: t.partListColPart, width: partCols[0] },
              { text: t.partListColBrand, width: partCols[1] },
              { text: t.partListColOrigin, width: partCols[2] },
            ]),
      ];

      group.rows.forEach((row) => {
        if (row.type === 'section') {
          partRows.push(new TableRow({
            children: [cell(row.label, { bold: true, bg: 'D9D9D9', colSpan: group.isPlatform ? 4 : 3, width: CONTENT_W })],
          }));
        } else if (group.isPlatform) {
          partRows.push(new TableRow({ children: [
            cell(row.no || '', { width: partCols[0] }),
            cell(platformText(row.category || '', state.language), { width: partCols[1] }),
            cell(platformText(row.label, state.language), { width: partCols[2] }),
            cell(row.brand, { width: partCols[3] }),
          ] }));
        } else {
          partRows.push(new TableRow({ children: [
            cell(row.label, { width: partCols[0] }),
            cell(row.brand, { width: partCols[1] }),
            cell(row.origin, { width: partCols[2] }),
          ] }));
        }
      });

      children.push(new Table({
        width: { size: CONTENT_W, type: WidthType.DXA },
        columnWidths: partCols,
        rows: partRows,
      }));
    });

    children.push(para([], { spacingAfter: 100 }));
    children.push(
      para([new TextRun({ text: t.partListNote, italics: true, size: 16, font: 'Arial', color: '666666' })], {}),
    );
  }

  if (showFunctionList && hasStandardLift) {
    if (showPartList) {
      children.push(new Paragraph({ children: [new PageBreak()], spacing: { after: 0 } }));
    }
    children.push(
      para([bold(t.standardFeaturesTitle, 24)], { spacingAfter: 120 }),
    );

    const featureCols = [Math.floor(CONTENT_W * 0.23), Math.floor(CONTENT_W * 0.385), CONTENT_W - Math.floor(CONTENT_W * 0.23) - Math.floor(CONTENT_W * 0.385)];
    const featureRows: TableRow[] = [];
    const hasCargoElevator = state.elevators.some(isCargoElevator);

    standardFeatures.forEach((group) => {
      group.rows.forEach((featureRow, rowIndex) => {
        const rowCells = [
          ...(rowIndex === 0
            ? [
                cell(translateStandardFeature(group.category, state.language), {
                  width: featureCols[0],
                  rowSpan: group.rows.length,
                  verticalAlign: VerticalAlignTable.CENTER,
                }),
              ]
            : []),
          cell(translateStandardFeature(cargoAdjustedFeatureText(featureRow[0], hasCargoElevator), state.language), { width: featureCols[1] }),
          cell(translateStandardFeature(cargoAdjustedFeatureText(featureRow[1], hasCargoElevator), state.language), { width: featureCols[2] }),
        ];

        featureRows.push(
          new TableRow({
            children: rowCells,
          }),
        );
      });
    });

    children.push(
      new Table({
        width: { size: CONTENT_W, type: WidthType.DXA },
        columnWidths: featureCols,
        rows: featureRows,
      }),
    );
  }

  if (showFunctionList && hasPlatformLift) {
    if (showPartList || hasStandardLift) children.push(new Paragraph({ children: [new PageBreak()] }));
    children.push(para([bold(platformText('Platform Lift Functions 平台梯功能表', state.language), 24)], { spacingAfter: 120 }));
    const widths = [600, 5300, CONTENT_W - 5900];
    children.push(new Table({
      width: { size: CONTENT_W, type: WidthType.DXA }, columnWidths: widths,
      rows: [headerRow(['No. 序号', 'Function 功能', 'Remarks 备注'].map((text, i) => ({ text: platformText(text, state.language), width: widths[i] }))),
        ...platformFeatures.map(feature => new TableRow({ cantSplit: true, children: [
          cell(String(feature.no), { width: widths[0] }),
          cell(platformText(feature.name, state.language), { width: widths[1] }),
          cell(platformText(feature.remark || '', state.language), { width: widths[2] }),
        ] })),
      ],
    }));
  }

  if (showCompanyShowcase) {
    const showcaseCell = (
      img: ImgData | null,
      caption: string,
      cellWidth = Math.floor(CONTENT_W / 3),
      imageWidth = 188,
    ) =>
      new TableCell({
        borders: NO_BORDERS,
        width: { size: cellWidth, type: WidthType.DXA },
        margins: { top: 10, bottom: 10, left: 30, right: 30 },
        children: [
          imgDataToPara(img, imageWidth, 82),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 5, after: 0 },
            children: [new TextRun({ text: caption, bold: true, size: 12, font: 'Arial', color: '475569' })],
          }),
        ],
      });
    let showcaseStart = 0;
    const showcaseSections = companyShowcaseContent.sections.map((section) => {
      const start = showcaseStart;
      showcaseStart += section.images.length;
      return {
        number: section.number,
        title: section.title,
        start,
        captions: section.images.map(([, caption]) => caption),
      };
    });

    children.push(para([], { spacingAfter: 200 }));
    children.push(
      para([bold(`${t.quotationDate}: `), plain(state.quotationDate)], { align: AlignmentType.RIGHT }),
    );
    children.push(new Paragraph({ children: [new PageBreak()], spacing: { after: 0 } }));
    children.push(para([bold('XINFUJI ELEVATOR & ESCALATOR', 15)], { spacingAfter: 20 }));
    children.push(new Paragraph({
      spacing: { after: 25 },
      children: [new TextRun({ text: companyShowcaseContent.heading, bold: true, size: 26, font: 'Arial', color: '173F75' })],
    }));

    showcaseSections.forEach((section) => {
      children.push(new Paragraph({
        spacing: { before: 25, after: 10 },
        children: [
          new TextRun({ text: `${section.number}  `, bold: true, size: 17, font: 'Arial', color: 'B58A42' }),
          new TextRun({ text: section.title, bold: true, size: 16, font: 'Arial', color: '173F75' }),
        ],
      }));
      const completeRowCount = Math.floor(section.captions.length / 3);
      if (completeRowCount > 0) {
        children.push(new Table({
          borders: NO_BORDERS,
          width: { size: CONTENT_W, type: WidthType.DXA },
          columnWidths: [Math.floor(CONTENT_W / 3), Math.floor(CONTENT_W / 3), CONTENT_W - Math.floor(CONTENT_W / 3) * 2],
          rows: Array.from({ length: completeRowCount }, (_, rowIndex) => {
            const offset = rowIndex * 3;
            return new TableRow({
              cantSplit: true,
              children: [0, 1, 2].map((columnIndex) => {
                const caption = section.captions[offset + columnIndex];
                return showcaseCell(showcaseImages[section.start + offset + columnIndex], caption);
              }),
            });
          }),
        }));
      }

      const remainderStart = completeRowCount * 3;
      const remainingCaptions = section.captions.slice(remainderStart);
      if (remainingCaptions.length > 0) {
        const cellWidth = Math.floor(CONTENT_W / remainingCaptions.length);
        const imageWidth = remainingCaptions.length === 2 ? 285 : 570;
        children.push(new Table({
          borders: NO_BORDERS,
          width: { size: CONTENT_W, type: WidthType.DXA },
          columnWidths: remainingCaptions.map((_, index) =>
            index === remainingCaptions.length - 1
              ? CONTENT_W - cellWidth * (remainingCaptions.length - 1)
              : cellWidth,
          ),
          rows: [new TableRow({
            cantSplit: true,
            children: remainingCaptions.map((caption, index) =>
              showcaseCell(showcaseImages[section.start + remainderStart + index], caption, cellWidth, imageWidth),
            ),
          })],
        }));
      }
    });
  }

  // Footer: quotation date
  if (!showCompanyShowcase) {
    children.push(para([], { spacingAfter: 200 }));
    children.push(
      para([bold(`${t.quotationDate}: `), plain(state.quotationDate)], {
        align: AlignmentType.RIGHT,
      }),
    );
  }

  // ── build document ────────────────────────────────────────────────────────
  const doc = new Document({
    styles: {
      default: {
        document: { run: { font: 'Arial', size: 20 } },
      },
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: PAGE_WIDTH, height: 16838 }, // A4
            margin: { top: MARGIN, right: MARGIN, bottom: MARGIN, left: MARGIN },
          },
        },
        children,
      },
    ],
  });

  return Packer.toBlob(doc);
}
