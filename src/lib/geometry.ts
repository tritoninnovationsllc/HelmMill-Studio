import {
  MAKERA_Z1_SPECS,
  STANDARD_MOUNTING_HOLE_OPTIONS,
  STANDARD_MOUNTING_HOLE_OPTIONS_MM,
} from '../data/presets';
import {
  CamSettings,
  PlateConfig,
  Point2D,
  Polyline,
  SwitchElement,
  UnitMode,
} from '../types/panel';
import { textToPolylines } from './vectorFont';

export const MM_PER_IN = 25.4;

export function toDisplayUnit(mm: number, unit: UnitMode): number {
  return unit === 'in' ? mm / MM_PER_IN : mm;
}

export function fromDisplayUnit(val: number, unit: UnitMode): number {
  return unit === 'in' ? val * MM_PER_IN : val;
}

export function formatDim(mm: number, unit: UnitMode): string {
  if (unit === 'in') {
    return `${(mm / MM_PER_IN).toFixed(3)}"`;
  }
  return `${Number.isInteger(Math.round(mm * 10) / 10) ? mm.toFixed(1) : mm.toFixed(1)} mm`;
}

export function formatCoord(mm: number, unit: UnitMode): string {
  if (unit === 'in') {
    return `${(mm / MM_PER_IN).toFixed(3)}`;
  }
  return `${mm.toFixed(1)}`;
}

/** Round to 3 decimal places cleanly */
export function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/** Effective rendered width/height of a switch cutout taking rotation into account */
export function getSwitchCutoutBounds(sw: SwitchElement): {
  w: number;
  h: number;
  r: number;
} {
  if (sw.shape === 'circle') {
    return { w: sw.diameter, h: sw.diameter, r: sw.diameter / 2 };
  }
  const rotated = sw.rotation === 90;
  const w = rotated ? sw.height : sw.width;
  const h = rotated ? sw.width : sw.height;
  const maxR = Math.min(w, h) / 2;
  return { w, h, r: Math.min(sw.cornerRadius, maxR) };
}

/** Minimum clearance (mm) between an installed switch bezel/flange outer edge and engraved text */
export const MIN_BEZEL_TEXT_GAP = 2.0;

/**
 * Installed hardware bezel/flange overhang beyond the cutout edge (mm) for each switch preset.
 * Used as the single source of truth for both 3D hardware rendering and engraved text clearance.
 */
function getSwitchBaseOverhang(sw: SwitchElement): { side: number; end: number } {
  if (sw.shape === 'circle') {
    switch (sw.presetId) {
      case 'aux-28':
        // 12V socket / USB outlet outer trim bezel (~36.6 mm OD on 28.6 mm hole)
        return { side: 4.0, end: 4.0 };
      case 'toggle-12':
        // Hex nut / waterproof toggle boot flange (~16.8 mm OD on 12.2 mm hole)
        return { side: 2.3, end: 2.3 };
      case 'push-16':
      case 'push-19':
      case 'push-22':
      case 'custom-circle':
      default:
        // Stainless anti-vandal pushbutton flange (+3.4 mm OD)
        return { side: 1.7, end: 1.7 };
    }
  }

  // Rectangular rocker switches (unrotated orientation: vertical, guard ears on top/bottom ends)
  switch (sw.presetId) {
    case 'carling-contura':
      // Carling Contura II/III/V bezel (~24.3 × 48.2 mm on 21.1 × 36.8 mm cutout)
      return { side: 1.6, end: 5.7 };
    case 'heavy-rocker':
      // Wide heavy-duty dual-pole marine rocker bezel (~29.0 × 48.2 mm)
      return { side: 2.0, end: 5.5 };
    case 'mini-rocker':
      // Blue Sea compact mini rocker bezel (~17.0 × 24.4 mm)
      return { side: 1.6, end: 2.6 };
    case 'kcd1-rocker':
      // Standard KCD1 snap-in rocker flange (~16.0 × 23.6 mm)
      return { side: 1.5, end: 2.2 };
    case 'custom-rocker':
    default:
      // Conservative fallback overhang for custom rectangular switches
      return { side: 1.6, end: 4.5 };
  }
}

/**
 * Effective outer footprint (mm) of the installed switch bezel/flange on the plate face,
 * accounting for switch preset and 90° rotation.
 */
export function getSwitchInstalledBounds(sw: SwitchElement): {
  w: number;
  h: number;
  overhangX: number;
  overhangY: number;
  r: number;
} {
  const cutout = getSwitchCutoutBounds(sw);
  const base = getSwitchBaseOverhang(sw);
  if (sw.shape === 'circle') {
    const overhang = base.side;
    const d = cutout.w + overhang * 2;
    return { w: d, h: d, overhangX: overhang, overhangY: overhang, r: d / 2 };
  }
  const rotated = sw.rotation === 90;
  const overhangX = rotated ? base.end : base.side;
  const overhangY = rotated ? base.side : base.end;
  return {
    w: round3(cutout.w + overhangX * 2),
    h: round3(cutout.h + overhangY * 2),
    overhangX,
    overhangY,
    r: 2.2,
  };
}

/**
 * Minimum safe `labelOffset` (mm from cutout edge) so engraved text clears the
 * installed switch bezel/flange with a clean margin.
 */
export function getMinSafeLabelOffset(sw: SwitchElement): number {
  const installed = getSwitchInstalledBounds(sw);
  return round3(Math.ceil((installed.overhangY + MIN_BEZEL_TEXT_GAP) * 2) / 2);
}

/** Effective label offset (mm from cutout edge), honoring user customization above the bezel floor */
export function getEffectiveLabelOffset(sw: SwitchElement): number {
  return Math.max(sw.labelOffset, getMinSafeLabelOffset(sw));
}

/** Default mounting hole diameter (mm) for 3/8"-24 push-to-reset marine circuit breakers */
export const DEFAULT_BREAKER_HOLE_DIAMETER = 10.0;

/** Outer diameter (mm) of a standard waterproof silicone boot/cap over the breaker bushing */
export function getBreakerCapDiameter(holeDiameter: number): number {
  const d = Math.max(2, holeDiameter);
  return round3(Math.max(d + 6.5, 16.5));
}

/**
 * Minimum safe center-to-center downward offset (mm) from the switch cutout center
 * to the breaker hole center so the silicone cap clears the installed switch bezel
 * and any engraved text placed below the hole.
 */
export function getMinSafeBreakerOffset(sw: SwitchElement): number {
  const { h } = getSwitchCutoutBounds(sw);
  const installed = getSwitchInstalledBounds(sw);
  const dia = Math.max(2, sw.breakerDiameter ?? DEFAULT_BREAKER_HOLE_DIAMETER);
  const capRadius = getBreakerCapDiameter(dia) / 2;
  const clearance = 4.0;

  let lowestEdgeFromCenter = installed.h / 2;

  if (sw.labelPosition !== 'above') {
    const mainHeight = Math.max(1.8, sw.labelHeight);
    const subHeight = Math.max(1.6, mainHeight * 0.65);
    const effectiveOffset = getEffectiveLabelOffset(sw);
    const mainTopFromCenter = h / 2 + effectiveOffset;
    if (sw.label && sw.label.trim()) {
      lowestEdgeFromCenter = Math.max(lowestEdgeFromCenter, mainTopFromCenter + mainHeight);
    }
    if (sw.subLabel && sw.subLabel.trim()) {
      const subTopFromCenter = mainTopFromCenter + mainHeight + Math.max(1.6, mainHeight * 0.48);
      lowestEdgeFromCenter = Math.max(lowestEdgeFromCenter, subTopFromCenter + subHeight);
    }
    if (sw.showUnderline && sw.label && sw.label.trim()) {
      const ruleGap = effectiveOffset - installed.overhangY;
      lowestEdgeFromCenter = Math.max(
        lowestEdgeFromCenter,
        h / 2 + installed.overhangY + ruleGap * 0.52 + 0.5
      );
    }
  }

  return round3(Math.ceil((lowestEdgeFromCenter + capRadius + clearance) * 2) / 2);
}

/** Default center-to-center offset (mm) below a switch cutout for a breaker hole */
export function getDefaultBreakerOffset(sw: SwitchElement): number {
  return getMinSafeBreakerOffset(sw);
}

/** Return the active push-to-reset breaker hole geometry in plate SVG coordinates, or null if disabled */
export function getBreakerHole(
  sw: SwitchElement
): {
  x: number;
  y: number;
  diameter: number;
  capDiameter: number;
  offset: number;
  minSafeOffset: number;
} | null {
  if (!sw.breakerEnabled) return null;
  const diameter = Math.max(2, sw.breakerDiameter ?? DEFAULT_BREAKER_HOLE_DIAMETER);
  const capDiameter = getBreakerCapDiameter(diameter);
  const minSafeOffset = getMinSafeBreakerOffset(sw);
  const requestedOffset = sw.breakerOffset ?? minSafeOffset;
  const offset = Math.max(minSafeOffset, requestedOffset);
  return {
    x: sw.x,
    y: sw.y + offset,
    diameter,
    capDiameter,
    offset,
    minSafeOffset,
  };
}

/** Generate a closed polygon approximating a rounded rectangle centered at (cx, cy) */
export function roundedRectPoints(
  cx: number,
  cy: number,
  w: number,
  h: number,
  radius: number,
  arcSteps = 8
): Polyline {
  const halfW = w / 2;
  const halfH = h / 2;
  const r = Math.max(0, Math.min(radius, halfW, halfH));
  if (r <= 0.01) {
    return [
      { x: cx - halfW, y: cy - halfH },
      { x: cx + halfW, y: cy - halfH },
      { x: cx + halfW, y: cy + halfH },
      { x: cx - halfW, y: cy + halfH },
    ];
  }

  const pts: Polyline = [];
  const corners: Array<{ cx: number; cy: number; start: number; end: number }> = [
    { cx: cx + halfW - r, cy: cy - halfH + r, start: -Math.PI / 2, end: 0 },
    { cx: cx + halfW - r, cy: cy + halfH - r, start: 0, end: Math.PI / 2 },
    { cx: cx - halfW + r, cy: cy + halfH - r, start: Math.PI / 2, end: Math.PI },
    { cx: cx - halfW + r, cy: cy - halfH + r, start: Math.PI, end: (3 * Math.PI) / 2 },
  ];

  for (const c of corners) {
    for (let i = 0; i <= arcSteps; i++) {
      const t = i / arcSteps;
      const angle = c.start + (c.end - c.start) * t;
      pts.push({
        x: c.cx + Math.cos(angle) * r,
        y: c.cy + Math.sin(angle) * r,
      });
    }
  }
  return pts;
}

/** Generate a closed polygon approximating a circle centered at (cx, cy) */
export function circlePoints(
  cx: number,
  cy: number,
  diameter: number,
  segments = 48
): Polyline {
  const radius = Math.max(0.05, diameter / 2);
  const pts: Polyline = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.push({
      x: cx + Math.cos(a) * radius,
      y: cy + Math.sin(a) * radius,
    });
  }
  return pts;
}

/** Convert a polyline into an SVG path `d` attribute */
export function polylineToSvgPath(pts: Polyline, closed = false): string {
  if (pts.length === 0) return '';
  const head = `M ${round3(pts[0].x)} ${round3(pts[0].y)}`;
  const body = pts
    .slice(1)
    .map((p) => `L ${round3(p.x)} ${round3(p.y)}`)
    .join(' ');
  return closed ? `${head} ${body} Z` : `${head} ${body}`;
}

/** Mounting hole centers in SVG coordinates (origin top-left of plate) */
export function getMountingHoles(plate: PlateConfig): Point2D[] {
  if (plate.mountingPattern === 'none') return [];
  const d = Math.max(2, Math.min(plate.mountingInset, Math.min(plate.width, plate.height) / 3));
  const corners: Point2D[] = [
    { x: d, y: d },
    { x: plate.width - d, y: d },
    { x: plate.width - d, y: plate.height - d },
    { x: d, y: plate.height - d },
  ];
  if (plate.mountingPattern === '6-hole') {
    corners.push(
      { x: plate.width / 2, y: d },
      { x: plate.width / 2, y: plate.height - d }
    );
  }
  return corners;
}

export interface CountersinkSpec {
  diameterMm: number;
  angleDeg: 82 | 90;
  depthMm: number;
  screwLabel: string | null;
  standardLabel: string;
  isCustom: boolean;
  exceedsThickness: boolean;
}

/**
 * Resolve the standard countersink major diameter, included angle, and theoretical
 * vertical depth for the plate's selected mounting screw clearance hole.
 */
export function getMountingCountersinkSpec(
  plate: PlateConfig,
  unit?: UnitMode
): CountersinkSpec {
  const holeDia = Math.max(1, plate.mountingHoleDiameter);
  const imperialMatch = STANDARD_MOUNTING_HOLE_OPTIONS.find(
    (opt) => Math.abs(holeDia - opt.mm) < 0.025
  );
  const metricMatch = STANDARD_MOUNTING_HOLE_OPTIONS_MM.find(
    (opt) => Math.abs(holeDia - opt.mm) < 0.025
  );

  // Prefer the active display unit's standard when a hole matches both (e.g. #8 vs M4 ≈ 4.5 mm)
  const preferredPreset =
    unit === 'in'
      ? imperialMatch ?? metricMatch
      : unit === 'mm'
        ? metricMatch ?? imperialMatch
        : plate.mountingCountersinkAngle === 82
          ? imperialMatch ?? metricMatch
          : plate.mountingCountersinkAngle === 90
            ? metricMatch ?? imperialMatch
            : metricMatch ?? imperialMatch;

  let diameterMm: number;
  let angleDeg: 82 | 90;
  let screwLabel: string | null = null;
  let standardLabel: string;
  let isCustom = false;

  if (preferredPreset) {
    diameterMm = round3(preferredPreset.countersinkMm);
    angleDeg = preferredPreset.countersinkAngle;
    screwLabel = preferredPreset.label;
    standardLabel = angleDeg === 82 ? 'ASME B18.6.3' : 'ISO 7046';
  } else {
    isCustom = true;
    angleDeg = unit === 'in' ? 82 : 90;
    diameterMm = round3(holeDia * 1.85);
    standardLabel = angleDeg === 82 ? 'Est. 82°' : 'Est. 90°';
  }

  // Use an explicit stored countersink diameter only for non-standard custom hole sizes
  if (!preferredPreset && plate.mountingCountersinkDiameter && plate.mountingCountersinkDiameter > holeDia) {
    diameterMm = round3(plate.mountingCountersinkDiameter);
    if (plate.mountingCountersinkAngle === 82 || plate.mountingCountersinkAngle === 90) {
      angleDeg = plate.mountingCountersinkAngle;
    }
  }

  const halfRad = ((angleDeg / 2) * Math.PI) / 180;
  const depthMm = round3(Math.max(0, (diameterMm - holeDia) / 2 / Math.tan(halfRad)));
  const exceedsThickness = depthMm >= plate.thickness;

  return {
    diameterMm,
    angleDeg,
    depthMm,
    screwLabel,
    standardLabel,
    isCustom,
    exceedsThickness,
  };
}

/** Compute the engraving polylines for a single switch (label, sub-label, optional underline/frame) */
export function getSwitchEngravingPolylines(sw: SwitchElement): {
  polylines: Polyline[];
  labelTopY: number;
  labelWidth: number;
  subLabelTopY: number;
  totalBounds: { minX: number; minY: number; maxX: number; maxY: number };
} {
  const { w, h } = getSwitchCutoutBounds(sw);
  const installed = getSwitchInstalledBounds(sw);
  const effectiveOffset = getEffectiveLabelOffset(sw);
  const polylines: Polyline[] = [];

  const isBelow = sw.labelPosition !== 'above';
  const mainHeight = Math.max(1.8, sw.labelHeight);
  const subHeight = Math.max(1.6, mainHeight * 0.65);

  const labelTopY = isBelow
    ? sw.y + h / 2 + effectiveOffset
    : sw.y - h / 2 - effectiveOffset - mainHeight;

  const fontId = sw.labelFont ?? 'block';
  const isBold = Boolean(sw.labelBold);
  const mainRes = textToPolylines(sw.label, sw.x, labelTopY, mainHeight, sw.letterSpacing, fontId, isBold);
  polylines.push(...mainRes.polylines);

  let subLabelTopY = isBelow
    ? labelTopY + mainHeight + Math.max(1.6, mainHeight * 0.48)
    : labelTopY - Math.max(1.6, mainHeight * 0.48) - subHeight;

  let subWidth = 0;
  if (sw.subLabel.trim()) {
    const subRes = textToPolylines(sw.subLabel, sw.x, subLabelTopY, subHeight, sw.letterSpacing * 0.8, fontId, isBold);
    polylines.push(...subRes.polylines);
    subWidth = subRes.width;
  }

  let ruleY: number | null = null;
  if (sw.showUnderline && sw.label.trim()) {
    const ruleW = Math.max(installed.w * 0.9, mainRes.width + 2);
    const ruleGap = effectiveOffset - installed.overhangY;
    const ruleOffset = installed.overhangY + ruleGap * 0.52;
    ruleY = isBelow
      ? sw.y + h / 2 + ruleOffset
      : sw.y - h / 2 - ruleOffset;
    polylines.push([
      { x: sw.x - ruleW / 2, y: ruleY },
      { x: sw.x + ruleW / 2, y: ruleY },
    ]);
  }

  const contentW = Math.max(w, installed.w, mainRes.width, subWidth);
  const topEdge = Math.min(
    sw.y - installed.h / 2,
    sw.label.trim() ? labelTopY : sw.y - installed.h / 2,
    sw.subLabel.trim() ? subLabelTopY : sw.y - installed.h / 2,
    ruleY !== null ? ruleY : sw.y - installed.h / 2
  );
  const bottomEdge = Math.max(
    sw.y + installed.h / 2,
    sw.label.trim() ? labelTopY + mainHeight : sw.y + installed.h / 2,
    sw.subLabel.trim() ? subLabelTopY + subHeight : sw.y + installed.h / 2,
    ruleY !== null ? ruleY : sw.y + installed.h / 2
  );

  if (sw.showFrame) {
    const padX = 3.2;
    const padY = 2.8;
    const frameW = contentW + padX * 2;
    const frameH = bottomEdge - topEdge + padY * 2;
    const framePts = roundedRectPoints(
      sw.x,
      (topEdge + bottomEdge) / 2,
      frameW,
      frameH,
      Math.min(2.2, sw.shape === 'circle' ? 3.0 : 1.8),
      6
    );
    polylines.push([...framePts, framePts[0]]);
  }

  return {
    polylines,
    labelTopY,
    labelWidth: mainRes.width,
    subLabelTopY,
    totalBounds: {
      minX: sw.x - contentW / 2,
      maxX: sw.x + contentW / 2,
      minY: topEdge,
      maxY: bottomEdge,
    },
  };
}

/**
 * Automatically cluster switches into horizontal rows and distribute them with
 * equidistant horizontal and vertical gaps, centered on the plate while accounting
 * for installed switch bezels, engraved labels, header titles, and optional breakers.
 */
export function autoSpaceAndCenterSwitches(
  plate: PlateConfig,
  switches: SwitchElement[]
): SwitchElement[] {
  if (switches.length === 0) return switches;

  const sortedByY = [...switches].sort((a, b) => a.y - b.y);
  const rows: SwitchElement[][] = [];
  const rowTol = 18;
  for (const sw of sortedByY) {
    let placed = false;
    for (const row of rows) {
      const avgY = row.reduce((acc, s) => acc + s.y, 0) / row.length;
      if (Math.abs(sw.y - avgY) <= rowTol) {
        row.push(sw);
        placed = true;
        break;
      }
    }
    if (!placed) rows.push([sw]);
  }
  rows.sort(
    (ra, rb) =>
      ra.reduce((a, s) => a + s.y, 0) / ra.length -
      rb.reduce((a, s) => a + s.y, 0) / rb.length
  );

  const headerReserve = plate.headerTitle.trim()
    ? (plate.borderEnabled ? Math.max(5.5, plate.borderInset + 3.2) : 6.0) +
      Math.max(2.2, plate.headerHeight) +
      2
    : plate.borderEnabled
      ? plate.borderInset
      : 0;
  const botReserve = plate.borderEnabled ? plate.borderInset : 0;
  const availH = Math.max(10, plate.height - headerReserve - botReserve);

  const rowMetrics = rows.map((row) => {
    row.sort((a, b) => a.x - b.x);
    let topExt = 0;
    let botExt = 0;
    row.forEach((sw) => {
      const inst = getSwitchInstalledBounds(sw);
      const eng = getSwitchEngravingPolylines(sw);
      const br = getBreakerHole(sw);
      const topY = Math.min(
        sw.y - inst.h / 2,
        eng.totalBounds.minY,
        br ? br.y - br.capDiameter / 2 : Infinity
      );
      const botY = Math.max(
        sw.y + inst.h / 2,
        eng.totalBounds.maxY,
        br ? br.y + br.capDiameter / 2 : -Infinity
      );
      topExt = Math.max(topExt, sw.y - topY);
      botExt = Math.max(botExt, botY - sw.y);
    });
    return { row, topExt, botExt, height: topExt + botExt };
  });

  const totalRowH = rowMetrics.reduce((acc, r) => acc + r.height, 0);
  const gapY = (availH - totalRowH) / (rowMetrics.length + 1);
  const nextPos = new Map<string, { x: number; y: number }>();

  let cursorY = headerReserve + gapY;
  for (const rm of rowMetrics) {
    const targetY = round3(cursorY + rm.topExt);
    const widths = rm.row.map((sw) => getSwitchInstalledBounds(sw).w);
    const totalW = widths.reduce((a, b) => a + b, 0);
    const gapX = (plate.width - totalW) / (rm.row.length + 1);
    let cursorX = gapX;
    rm.row.forEach((sw, i) => {
      nextPos.set(sw.id, {
        x: round3(cursorX + widths[i] / 2),
        y: targetY,
      });
      cursorX += widths[i] + gapX;
    });
    cursorY += rm.height + gapY;
  }

  return switches.map((sw) => {
    const pos = nextPos.get(sw.id);
    return pos ? { ...sw, x: pos.x, y: pos.y } : sw;
  });
}

/**
 * Resolve stock dimensions and finished panel placement relative to the stock.
 * Offset X is from stock left edge to panel left edge (mm).
 * Offset Y is from stock bottom/front edge to panel bottom edge (mm).
 */
export function getStockPlacement(
  plate: PlateConfig,
  cam: CamSettings
): {
  stockWidth: number;
  stockHeight: number;
  centered: boolean;
  offsetX: number;
  offsetY: number;
  /** Stock rectangle left/top coordinates in plate-local SVG space (origin top-left of plate) */
  svgX: number;
  svgY: number;
  marginRight: number;
  marginTop: number;
  fitsPlate: boolean;
  /** Bed placement mode on the Makera Z1 200 × 200 mm bed */
  bedPlacement: 'centered' | 'anchor';
  /** Global X coordinate (mm) of the bed anchor from bed bottom-left (0, 0) */
  bedAnchorX: number;
  /** Global Y coordinate (mm) of the bed anchor from bed bottom-left (0, 0) */
  bedAnchorY: number;
  /** True when the bed anchor is at the global bottom-left corner (0, 0) */
  isGlobalAnchorZero: boolean;
  /** Actual X coordinate (mm) of stock left edge on the Z1 bed (relative to bed bottom-left 0, 0) */
  stockBedLeft: number;
  /** Actual Y coordinate (mm) of stock bottom edge on the Z1 bed (relative to bed bottom-left 0, 0) */
  stockBedBottom: number;
  /** Top-left of the Z1 bed rectangle in plate-local SVG coordinates */
  bedSvgX: number;
  bedSvgY: number;
  /** Global bed bottom-left origin (0, 0) in plate-local SVG coordinates */
  bedOriginSvgX: number;
  bedOriginSvgY: number;
  /** Bed anchor point in plate-local SVG coordinates */
  anchorSvgX: number;
  anchorSvgY: number;
  exceedsZ1X: boolean;
  exceedsZ1Y: boolean;
  fitsZ1: boolean;
} {
  const stockWidth = round3(Math.max(1, cam.stockWidth ?? plate.width));
  const stockHeight = round3(Math.max(1, cam.stockHeight ?? plate.height));
  const centered = cam.stockCentered ?? true;
  const offsetX = centered
    ? round3((stockWidth - plate.width) / 2)
    : round3(cam.stockOffsetX ?? 0);
  const offsetY = centered
    ? round3((stockHeight - plate.height) / 2)
    : round3(cam.stockOffsetY ?? 0);

  const marginRight = round3(stockWidth - offsetX - plate.width);
  const marginTop = round3(stockHeight - offsetY - plate.height);
  const svgX = round3(-offsetX);
  const svgY = round3(offsetY + plate.height - stockHeight);
  const fitsPlate =
    offsetX >= -0.001 &&
    offsetY >= -0.001 &&
    marginRight >= -0.001 &&
    marginTop >= -0.001;

  const bedPlacement: 'centered' | 'anchor' =
    cam.bedPlacement === 'anchor' ? 'anchor' : 'centered';
  const bedAnchorX = round3(cam.bedAnchorX ?? 0);
  const bedAnchorY = round3(cam.bedAnchorY ?? 0);
  const isGlobalAnchorZero = Math.abs(bedAnchorX) < 0.001 && Math.abs(bedAnchorY) < 0.001;

  // Position stock relative to Makera Z1 global bed bottom-left (0, 0)
  const stockBedLeft =
    bedPlacement === 'anchor'
      ? round3(cam.origin === 'center' ? bedAnchorX - stockWidth / 2 : bedAnchorX)
      : round3((MAKERA_Z1_SPECS.workX - stockWidth) / 2);
  const stockBedBottom =
    bedPlacement === 'anchor'
      ? round3(cam.origin === 'center' ? bedAnchorY - stockHeight / 2 : bedAnchorY)
      : round3((MAKERA_Z1_SPECS.workY - stockHeight) / 2);

  // Convert Z1 bed origin (0, 0 bottom-left) and bed box top-left into plate-local SVG space
  const bedOriginSvgX = round3(svgX - stockBedLeft);
  const bedOriginSvgY = round3(svgY + stockHeight + stockBedBottom);
  const bedSvgX = bedOriginSvgX;
  const bedSvgY = round3(bedOriginSvgY - MAKERA_Z1_SPECS.workY);

  // Convert global bed anchor point (X right, Y up from bed bottom-left) into SVG space
  const anchorSvgX = round3(bedOriginSvgX + bedAnchorX);
  const anchorSvgY = round3(bedOriginSvgY - bedAnchorY);

  const eps = 0.01;
  const plateBedLeft = stockBedLeft + offsetX;
  const plateBedRight = plateBedLeft + plate.width;
  const plateBedBottom = stockBedBottom + offsetY;
  const plateBedTop = plateBedBottom + plate.height;

  const exceedsZ1X =
    bedPlacement === 'anchor'
      ? Math.min(stockBedLeft, plateBedLeft) < -eps ||
        Math.max(stockBedLeft + stockWidth, plateBedRight) > MAKERA_Z1_SPECS.workX + eps
      : Math.max(stockWidth, plate.width) > MAKERA_Z1_SPECS.workX + eps;
  const exceedsZ1Y =
    bedPlacement === 'anchor'
      ? Math.min(stockBedBottom, plateBedBottom) < -eps ||
        Math.max(stockBedBottom + stockHeight, plateBedTop) > MAKERA_Z1_SPECS.workY + eps
      : Math.max(stockHeight, plate.height) > MAKERA_Z1_SPECS.workY + eps;

  return {
    stockWidth,
    stockHeight,
    centered,
    offsetX,
    offsetY,
    svgX,
    svgY,
    marginRight,
    marginTop,
    fitsPlate,
    bedPlacement,
    bedAnchorX,
    bedAnchorY,
    isGlobalAnchorZero,
    stockBedLeft,
    stockBedBottom,
    bedSvgX,
    bedSvgY,
    bedOriginSvgX,
    bedOriginSvgY,
    anchorSvgX,
    anchorSvgY,
    exceedsZ1X,
    exceedsZ1Y,
    fitsZ1: !exceedsZ1X && !exceedsZ1Y,
  };
}

/** Check panel fit against Makera Z1 work envelope (200 x 200 mm) */
export function checkMakeraZ1Fit(plate: PlateConfig): {
  fits: boolean;
  exceedsX: boolean;
  exceedsY: boolean;
} {
  const exceedsX = plate.width > MAKERA_Z1_SPECS.workX;
  const exceedsY = plate.height > MAKERA_Z1_SPECS.workY;
  return {
    fits: !exceedsX && !exceedsY,
    exceedsX,
    exceedsY,
  };
}

/** Detect cutouts overlapping or extending outside plate boundaries */
export function analyzeLayoutIssues(
  plate: PlateConfig,
  switches: SwitchElement[]
): {
  outOfBoundsIds: Set<string>;
  overlappingIds: Set<string>;
  minEdgeClearanceMm: number;
} {
  const outOfBoundsIds = new Set<string>();
  const overlappingIds = new Set<string>();
  let minEdgeClearanceMm = Infinity;
  const minSafeMargin = 3.0;

  for (const sw of switches) {
    const { w, h } = getSwitchCutoutBounds(sw);
    const left = sw.x - w / 2;
    const right = plate.width - (sw.x + w / 2);
    const top = sw.y - h / 2;
    const bottom = plate.height - (sw.y + h / 2);
    const edge = Math.min(left, right, top, bottom);
    minEdgeClearanceMm = Math.min(minEdgeClearanceMm, edge);
    if (edge < minSafeMargin) {
      outOfBoundsIds.add(sw.id);
    }
    const breaker = getBreakerHole(sw);
    if (breaker) {
      const br = breaker.diameter / 2;
      const bEdge = Math.min(
        breaker.x - br,
        plate.width - (breaker.x + br),
        breaker.y - br,
        plate.height - (breaker.y + br)
      );
      minEdgeClearanceMm = Math.min(minEdgeClearanceMm, bEdge);
      if (bEdge < minSafeMargin) {
        outOfBoundsIds.add(sw.id);
      }
    }
  }

  for (let i = 0; i < switches.length; i++) {
    const a = switches[i];
    const ab = getSwitchCutoutBounds(a);
    for (let j = i + 1; j < switches.length; j++) {
      const b = switches[j];
      const bb = getSwitchCutoutBounds(b);
      const dx = Math.abs(a.x - b.x);
      const dy = Math.abs(a.y - b.y);
      const pad = 2.0; // Minimum 2 mm material web between cutouts
      if (dx < (ab.w + bb.w) / 2 + pad && dy < (ab.h + bb.h) / 2 + pad) {
        overlappingIds.add(a.id);
        overlappingIds.add(b.id);
      }
    }
  }

  return {
    outOfBoundsIds,
    overlappingIds,
    minEdgeClearanceMm: Number.isFinite(minEdgeClearanceMm) ? Math.max(0, minEdgeClearanceMm) : 0,
  };
}

export function polylineLength(pts: Polyline, closed = false): number {
  let len = 0;
  for (let i = 1; i < pts.length; i++) {
    len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  }
  if (closed && pts.length > 2) {
    len += Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y);
  }
  return len;
}
