import {
  CamSettings,
  ComputedJobStats,
  PanelProject,
  PlateConfig,
  Point2D,
  Polyline,
  SwitchElement,
  ToolpathSegment,
} from '../types/panel';
import {
  analyzeLayoutIssues,
  circlePoints,
  getBreakerHole,
  getMountingCountersinkSpec,
  getMountingHoles,
  getStockPlacement,
  getSwitchCutoutBounds,
  getSwitchEngravingPolylines,
  polylineLength,
  round3,
  roundedRectPoints,
} from './geometry';
import { textToPolylines } from './vectorFont';

function safeRate(val: number | undefined, fallback: number, min = 30): number {
  return typeof val === 'number' && Number.isFinite(val) && val > 0
    ? Math.max(min, Math.round(val))
    : Math.max(min, Math.round(fallback));
}

function safePositive(val: number | undefined, fallback: number, min = 0.05): number {
  return typeof val === 'number' && Number.isFinite(val) && val > 0
    ? Math.max(min, val)
    : Math.max(min, fallback);
}

function sanitizeComment(text: string): string {
  return text.replace(/[\r\n;]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function formatGcodeTimestamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())} UTC`;
}

function toCnc(pt: Point2D, plate: PlateConfig, cam: CamSettings): Point2D {
  const stock = getStockPlacement(plate, cam);
  // Stock bottom-left coordinates (mm, X right, Y up)
  const sx = stock.offsetX + pt.x;
  const sy = stock.offsetY + (plate.height - pt.y);
  if (cam.origin === 'center') {
    return {
      x: round3(sx - stock.stockWidth / 2),
      y: round3(sy - stock.stockHeight / 2),
    };
  }
  return {
    x: round3(sx),
    y: round3(sy),
  };
}

/** Collect all nominal plate engraving polylines (border, title, switch labels) */
export function getAllEngravingPolylines(
  plate: PlateConfig,
  switches: SwitchElement[]
): Array<{ label: string; polyline: Polyline }> {
  const result: Array<{ label: string; polyline: Polyline }> = [];

  if (plate.borderEnabled) {
    const inset = Math.max(1.5, Math.min(plate.borderInset, Math.min(plate.width, plate.height) / 4));
    const bw = plate.width - inset * 2;
    const bh = plate.height - inset * 2;
    const br = Math.max(1, plate.cornerRadius - inset * 0.5);
    const pts = roundedRectPoints(plate.width / 2, plate.height / 2, bw, bh, br, 8);
    result.push({ label: 'Plate Border', polyline: [...pts, pts[0]] });
  }

  if (plate.headerTitle.trim()) {
    const topY = plate.borderEnabled ? Math.max(5.5, plate.borderInset + 3.2) : 6.0;
    const headerRes = textToPolylines(
      plate.headerTitle,
      plate.width / 2,
      topY,
      Math.max(2.2, plate.headerHeight),
      0.3,
      plate.headerFont ?? 'block',
      Boolean(plate.headerBold)
    );
    headerRes.polylines.forEach((poly, i) => {
      result.push({ label: `Title ${i + 1}`, polyline: poly });
    });
  }

  switches.forEach((sw) => {
    const eng = getSwitchEngravingPolylines(sw);
    eng.polylines.forEach((poly) => {
      result.push({ label: sw.label || 'Label', polyline: poly });
    });
  });

  return result;
}

export const CHAMFER_TIP_ENGAGEMENT_MM = 0.3;

/** Compute real bevel width, tool-center offset, and Z plunge depth for the outer perimeter chamfer */
export function getChamferMetrics(plate: PlateConfig, cam: CamSettings) {
  const angle = Math.max(30, Math.min(120, cam.chamferAngle ?? 90));
  const halfRad = ((angle / 2) * Math.PI) / 180;
  const tanHalf = Math.tan(halfRad);
  const toolDia = Math.max(1.0, cam.chamferToolDiameter ?? 6.35);
  const tipDia = Math.max(0, Math.min(toolDia - 0.2, cam.chamferTipDiameter ?? 0.5));
  const depth = Math.max(0.1, cam.chamferDepth ?? 0.8);
  const bevelAngleDeg = angle / 2;
  const bevelWidthMm = round3(depth * tanHalf);
  // Extra axial offset lets the angled flank (not the flat tip edge) cleanly break the outer wall
  const tipOffset = tipDia > 0 ? CHAMFER_TIP_ENGAGEMENT_MM : 0.2;
  const toolCenterOffsetMm = round3(tipDia / 2 + tipOffset * tanHalf);
  const totalPlungeDepthMm = round3(depth + tipOffset);
  const maxFluteDepthMm = round3(((toolDia - tipDia) / 2) / tanHalf);
  const exceedsFlute = totalPlungeDepthMm > maxFluteDepthMm;
  const exceedsThickness = depth >= plate.thickness;
  return {
    angle,
    bevelAngleDeg,
    toolDia,
    tipDia,
    depth,
    bevelWidthMm,
    toolCenterOffsetMm,
    totalPlungeDepthMm,
    maxFluteDepthMm,
    exceedsFlute,
    exceedsThickness,
  };
}

/** Compute ordered, tool-compensated CNC toolpaths for preview & G-code export */
export function buildToolpaths(project: PanelProject): {
  segments: ToolpathSegment[];
  stats: ComputedJobStats;
} {
  const { plate, switches, cam } = project;
  const segments: ToolpathSegment[] = [];
  const toolRadius = Math.max(0.05, cam.cutToolDiameter / 2);
  const fullCutDepth = round3(plate.thickness + Math.max(0, cam.cutThroughExtra));
  const cutPasses = Math.max(1, Math.ceil(fullCutDepth / Math.max(0.1, cam.cutStepdown)));

  // 1. Engraving operations (single-stroke V-bit / engraving bit)
  const engravingItems = getAllEngravingPolylines(plate, switches);
  engravingItems.forEach((item, idx) => {
    if (item.polyline.length < 2) return;
    segments.push({
      id: `eng-${idx}`,
      kind: 'engrave',
      label: `Engrave: ${item.label}`,
      points: item.polyline,
      closed: false,
      passes: 1,
      depth: Math.max(0.05, cam.engraveDepth),
    });
  });

  // 1b. Outer perimeter chamfer bevel (run BEFORE cutting the panel free from stock)
  if (cam.chamferEnabled) {
    const cm = getChamferMetrics(plate, cam);
    const chamferPts = roundedRectPoints(
      plate.width / 2,
      plate.height / 2,
      plate.width + cm.toolCenterOffsetMm * 2,
      plate.height + cm.toolCenterOffsetMm * 2,
      plate.cornerRadius + cm.toolCenterOffsetMm,
      10
    );
    segments.push({
      id: 'chamfer-0',
      kind: 'chamfer',
      label: `Perimeter Chamfer (${cm.bevelAngleDeg.toFixed(0)}° · ${round3(cm.depth)} mm)`,
      points: chamferPts,
      closed: true,
      passes: 1,
      depth: cm.totalPlungeDepthMm,
    });
  }

  // 2. Switch cutout operations (inside offset)
  switches.forEach((sw, idx) => {
    if (sw.shape === 'circle') {
      const targetDia = sw.diameter - cam.cutToolDiameter;
      const pts =
        targetDia > 0.25
          ? circlePoints(sw.x, sw.y, targetDia, 48)
          : [{ x: sw.x, y: sw.y }];
      segments.push({
        id: `cut-${sw.id}`,
        kind: 'cutout',
        label: `Cutout ${idx + 1}: ${sw.label || 'Circle'}`,
        points: pts,
        closed: pts.length > 2,
        passes: cutPasses,
        depth: fullCutDepth,
      });
    } else {
      const { w, h, r } = getSwitchCutoutBounds(sw);
      const innerW = Math.max(0.5, w - cam.cutToolDiameter);
      const innerH = Math.max(0.5, h - cam.cutToolDiameter);
      const innerR = Math.max(0.05, r - toolRadius);
      const pts = roundedRectPoints(sw.x, sw.y, innerW, innerH, innerR, 8);
      segments.push({
        id: `cut-${sw.id}`,
        kind: 'cutout',
        label: `Cutout ${idx + 1}: ${sw.label || 'Rocker'}`,
        points: pts,
        closed: true,
        passes: cutPasses,
        depth: fullCutDepth,
      });
    }

    const breaker = getBreakerHole(sw);
    if (breaker) {
      const targetDia = breaker.diameter - cam.cutToolDiameter;
      const pts =
        targetDia > 0.25
          ? circlePoints(breaker.x, breaker.y, targetDia, 36)
          : [{ x: breaker.x, y: breaker.y }];
      segments.push({
        id: `cut-${sw.id}-breaker`,
        kind: 'cutout',
        label: `Breaker ${idx + 1}: ${sw.label || 'Push-to-Reset'}`,
        points: pts,
        closed: pts.length > 2,
        passes: cutPasses,
        depth: fullCutDepth,
      });
    }
  });

  // 3. Mounting holes (inside offset)
  const mountingHoles = getMountingHoles(plate);
  if (cam.cutMountingHoles && mountingHoles.length > 0) {
    mountingHoles.forEach((hole, idx) => {
      const targetDia = plate.mountingHoleDiameter - cam.cutToolDiameter;
      const pts =
        targetDia > 0.25
          ? circlePoints(hole.x, hole.y, targetDia, 28)
          : [{ x: hole.x, y: hole.y }];
      segments.push({
        id: `mnt-${idx}`,
        kind: 'mounting',
        label: `Mount Hole ${idx + 1}`,
        points: pts,
        closed: pts.length > 2,
        passes: cutPasses,
        depth: fullCutDepth,
      });
    });
  }

  // 4. Outer plate perimeter (outside offset)
  if (cam.cutPerimeter) {
    const outerPts = roundedRectPoints(
      plate.width / 2,
      plate.height / 2,
      plate.width + cam.cutToolDiameter,
      plate.height + cam.cutToolDiameter,
      plate.cornerRadius + toolRadius,
      10
    );
    segments.push({
      id: 'perim-0',
      kind: 'perimeter',
      label: 'Outer Plate Perimeter',
      points: outerPts,
      closed: true,
      passes: cutPasses,
      depth: fullCutDepth,
      hasTabs: cam.useTabs,
    });
  }

  const stock = getStockPlacement(plate, cam);
  const workZeroPlatePos: Point2D =
    cam.origin === 'center'
      ? { x: stock.svgX + stock.stockWidth / 2, y: stock.svgY + stock.stockHeight / 2 }
      : { x: stock.svgX, y: stock.svgY + stock.stockHeight };

  // Compute job time and fit stats
  let totalCutDistanceMm = 0;
  let totalRapidDistanceMm = 0;
  let cutTimeMinutes = 0;
  let rapidTimeMinutes = 0;
  let prevPos: Point2D = workZeroPlatePos;
  const rapidRate = 2400; // Approximate Makera Z1 rapid travel mm/min

  for (const seg of segments) {
    const len = polylineLength(seg.points, seg.closed);
    const start = seg.points[0];
    const rapidDist = Math.hypot(start.x - prevPos.x, start.y - prevPos.y);
    totalRapidDistanceMm += rapidDist;
    rapidTimeMinutes += rapidDist / rapidRate;

    const cutFeedSafe = safeRate(cam.cutFeed, 600);
    const cutPlungeSafe = safeRate(cam.cutPlunge, 200);
    const opFeed =
      seg.kind === 'engrave'
        ? safeRate(cam.engraveFeed, 500)
        : seg.kind === 'chamfer'
          ? safeRate(cam.chamferFeed, Math.round(cutFeedSafe * 0.9))
          : cutFeedSafe;
    const opPlunge =
      seg.kind === 'engrave'
        ? safeRate(cam.engravePlunge, 200)
        : seg.kind === 'chamfer'
          ? safeRate(cam.chamferPlunge, Math.round(cutPlungeSafe * 0.85))
          : cutPlungeSafe;
    const segCutDist = len * seg.passes;
    totalCutDistanceMm += segCutDist;
    cutTimeMinutes += segCutDist / Math.max(50, opFeed);
    cutTimeMinutes += (seg.depth + safePositive(cam.safeZ, 5, 1)) / Math.max(50, opPlunge);
    prevPos = seg.closed ? seg.points[0] : seg.points[seg.points.length - 1];
  }

  const issues = analyzeLayoutIssues(plate, switches);

  return {
    segments,
    stats: {
      totalCutDistanceMm: round3(totalCutDistanceMm),
      totalRapidDistanceMm: round3(totalRapidDistanceMm),
      estimatedMinutes: Math.max(0.2, Math.round((cutTimeMinutes + rapidTimeMinutes) * 10) / 10),
      engraveCount: engravingItems.length,
      cutoutCount: switches.length,
      mountingCount: cam.cutMountingHoles ? mountingHoles.length : 0,
      fitsMakeraZ1: stock.fitsZ1,
      exceedsX: stock.exceedsZ1X,
      exceedsY: stock.exceedsZ1Y,
      stockFitsPlate: stock.fitsPlate,
      stockWidthMm: stock.stockWidth,
      stockHeightMm: stock.stockHeight,
      minEdgeClearanceMm: round3(issues.minEdgeClearanceMm),
      overlappingCount: issues.overlappingIds.size,
      outOfBoundsCount: issues.outOfBoundsIds.size,
    },
  };
}

/** Check if a cumulative distance along a perimeter falls inside one of 4 holding tabs */
export function isInTab(dist: number, totalLen: number, tabWidth: number): boolean {
  if (totalLen < tabWidth * 8) return false;
  const fractions = [0.125, 0.375, 0.625, 0.875];
  const half = tabWidth / 2;
  return fractions.some((f) => {
    const center = f * totalLen;
    return Math.abs(dist - center) <= half;
  });
}

function appendSegmentGcode(
  lines: string[],
  seg: ToolpathSegment,
  plate: PlateConfig,
  cam: CamSettings
) {
  const isEngrave = seg.kind === 'engrave';
  const isChamfer = seg.kind === 'chamfer';
  const cutFeedSafe = safeRate(cam.cutFeed, 600);
  const cutPlungeSafe = safeRate(cam.cutPlunge, 200);
  const feed = isEngrave
    ? safeRate(cam.engraveFeed, 500)
    : isChamfer
      ? safeRate(cam.chamferFeed, Math.round(cutFeedSafe * 0.9))
      : cutFeedSafe;
  const plunge = isEngrave
    ? safeRate(cam.engravePlunge, 200)
    : isChamfer
      ? safeRate(cam.chamferPlunge, Math.round(cutPlungeSafe * 0.85))
      : cutPlungeSafe;
  const safeZ = round3(safePositive(cam.safeZ, 5, 1));
  const totalDepth = round3(safePositive(seg.depth, 0.25, 0.05));
  const stepdown =
    isEngrave || isChamfer ? totalDepth : safePositive(cam.cutStepdown, 1.0, 0.1);
  const safeTabHeight =
    typeof cam.tabHeight === 'number' && Number.isFinite(cam.tabHeight) && cam.tabHeight >= 0
      ? cam.tabHeight
      : 0.8;
  const safeTabWidth =
    typeof cam.tabWidth === 'number' && Number.isFinite(cam.tabWidth) && cam.tabWidth > 0
      ? Math.max(0.5, cam.tabWidth)
      : 3;
  const tabZ = seg.hasTabs ? -round3(Math.max(0.2, totalDepth - safeTabHeight)) : -totalDepth;

  lines.push(`; ${sanitizeComment(seg.label)}`);

  const pts = seg.points;
  if (pts.length === 0) return;

  // Single-point plunge drill (small hole <= tool diameter)
  if (pts.length === 1) {
    const p = toCnc(pts[0], plate, cam);
    lines.push(`G0 Z${safeZ}`);
    lines.push(`G0 X${p.x} Y${p.y}`);
    lines.push(`G1 Z${-totalDepth} F${plunge}`);
    lines.push(`G0 Z${safeZ}`);
    return;
  }

  const start = toCnc(pts[0], plate, cam);
  lines.push(`G0 Z${safeZ}`);
  lines.push(`G0 X${start.x} Y${start.y}`);

  const totalLen = polylineLength(pts, seg.closed);
  const passCount = Math.max(1, Math.ceil(totalDepth / stepdown));

  for (let pass = 1; pass <= passCount; pass++) {
    const targetZ = -round3(Math.min(totalDepth, pass * stepdown));
    const useTabsThisPass = Boolean(seg.hasTabs && cam.useTabs && targetZ < tabZ);

    lines.push(`G1 Z${targetZ} F${plunge}`);

    let cumDist = 0;
    let prevPt = pts[0];
    let currentZ = targetZ;

    const walkList = seg.closed ? [...pts.slice(1), pts[0]] : pts.slice(1);
    for (const rawPt of walkList) {
      const segDist = Math.hypot(rawPt.x - prevPt.x, rawPt.y - prevPt.y);
      const midDist = cumDist + segDist / 2;
      const desiredZ = useTabsThisPass && isInTab(midDist, totalLen, safeTabWidth) ? tabZ : targetZ;
      const cp = toCnc(rawPt, plate, cam);

      if (Math.abs(desiredZ - currentZ) > 0.005) {
        lines.push(`G1 Z${desiredZ} F${plunge}`);
        currentZ = desiredZ;
      }
      lines.push(`G1 X${cp.x} Y${cp.y} F${feed}`);
      cumDist += segDist;
      prevPt = rawPt;
    }

    if (!seg.closed && pass < passCount) {
      lines.push(`G0 Z${safeZ}`);
      lines.push(`G0 X${start.x} Y${start.y}`);
    }
  }

  lines.push(`G0 Z${safeZ}`);
}

export type GcodeExportMode = 'combined' | 'engrave' | 'chamfer' | 'cutouts';

/**
 * Generates clean, GRBL/Smoothieware-compatible G-code tailored for the Makera Z1 desktop CNC.
 */
export function generateGcode(project: PanelProject, mode: GcodeExportMode = 'combined'): string {
  const { plate, cam } = project;
  const { segments } = buildToolpaths(project);
  const engraveSegs = segments.filter((s) => s.kind === 'engrave');
  const chamferSegs = segments.filter((s) => s.kind === 'chamfer');
  const cutSegs = segments.filter((s) => s.kind !== 'engrave' && s.kind !== 'chamfer');

  const stock = getStockPlacement(plate, cam);
  const safeZ = round3(safePositive(cam.safeZ, 5, 1));
  const toolChangeZ = round3(Math.max(safeZ, 25));
  const endZ = round3(Math.max(safeZ, 15));
  const lines: string[] = [
    `; HelmMill Studio - Makera Z1 G-code`,
    `; Project: ${sanitizeComment(plate.name)}`,
    `; Mode: ${mode.toUpperCase()}`,
    `; Panel: ${round3(plate.width)} x ${round3(plate.height)} x ${round3(plate.thickness)} mm`,
    `; Stock: ${round3(stock.stockWidth)} x ${round3(stock.stockHeight)} x ${round3(plate.thickness)} mm`,
    `; Panel Offset from Stock Bottom-Left: X${round3(stock.offsetX)} Y${round3(stock.offsetY)} mm${stock.centered ? ' [Centered]' : ''}`,
    `; Work Origin: ${cam.origin === 'bottom-left' ? 'Bottom-Left Corner of Stock, Top Surface' : 'Center of Stock, Top Surface'}`,
    `; Z1 Bed Placement: ${stock.bedPlacement === 'anchor' ? `Stock X0,Y0 at Bed Anchor (X${stock.bedAnchorX} Y${stock.bedAnchorY} mm from Bed Bottom-Left)` : 'Centered on Bed'}`,
    `; Stock Bottom-Left on Z1 Bed: X${stock.stockBedLeft} Y${stock.stockBedBottom} mm`,
    ...(plate.mountingPattern !== 'none' && plate.mountingCountersink
      ? (() => {
          const cs = getMountingCountersinkSpec(plate);
          return [
            `; Mounting Countersink: ${cs.screwLabel ? cs.screwLabel + ' ' : ''}${cs.angleDeg} deg | Major Dia ${cs.diameterMm} mm | Depth ${cs.depthMm} mm [${cs.standardLabel}]`,
          ];
        })()
      : []),
    ...(mode === 'combined'
      ? [
          `; Tool Change Note: Uses M600 pause + M6 between tools; press Resume after swapping bits`,
        ]
      : []),
    `; Generated: ${formatGcodeTimestamp(new Date())}`,
    `G21 ; Millimeters`,
    `G90 ; Absolute positioning`,
    `G17 ; XY plane selection`,
    `G54 ; Work coordinate system`,
    `G94 ; Feed rate in mm/min`,
    `G0 Z${safeZ}`,
    ``,
  ];

  const emitEngrave = (mode === 'combined' || mode === 'engrave') && engraveSegs.length > 0;
  const emitChamfer = (mode === 'combined' || mode === 'chamfer') && chamferSegs.length > 0;
  const emitCut = (mode === 'combined' || mode === 'cutouts') && cutSegs.length > 0;

  let prevEmitted = false;
  let opNum = 1;
  const chamferToolNum = 2;
  const cutToolNum = cam.chamferEnabled ? 3 : 2;

  if (emitEngrave) {
    lines.push(`; === OPERATION ${opNum}: ENGRAVING ===`);
    lines.push(`; Tool: T1 - ${cam.engraveToolDiameter} mm V-bit / Engraving bit | Depth: ${cam.engraveDepth} mm`);
    lines.push(`M6 T1`);
    lines.push(`M3 S${safeRate(cam.engraveRpm, 10000, 1000)}`);
    lines.push(`G4 P1.5`);
    engraveSegs.forEach((s) => appendSegmentGcode(lines, s, plate, cam));
    lines.push(`M5`);
    lines.push(``);
    prevEmitted = true;
    opNum++;
  }

  if (emitChamfer) {
    const cm = getChamferMetrics(plate, cam);
    if (prevEmitted) {
      lines.push(`; === TOOL CHANGE FOR MAKERA Z1 ===`);
      lines.push(`M5 ; Ensure spindle is stopped`);
      lines.push(`G0 Z${toolChangeZ} ; Safe tool-change clearance`);
      lines.push(`G0 X0 Y0 ; Park near work origin for manual bit swap`);
      lines.push(`; Swap to T${chamferToolNum}: ${cm.toolDia} mm ${cm.angle} deg chamfer bit`);
      lines.push(`M600 ; Pause for manual tool change - press Resume after swapping bit`);
      lines.push(``);
    }
    lines.push(`; === OPERATION ${opNum}: OUTER PERIMETER CHAMFER ===`);
    lines.push(`; Tool: T${chamferToolNum} - ${cm.toolDia} mm ${cm.angle} deg chamfer bit`);
    lines.push(`; Bevel: ${cm.bevelAngleDeg} deg | Depth: ${cm.depth} mm | Top width: ${cm.bevelWidthMm} mm | Tool Z: -${cm.totalPlungeDepthMm} mm`);
    lines.push(`M6 T${chamferToolNum}`);
    lines.push(`M3 S${safeRate(cam.chamferRpm ?? cam.cutRpm, 10000, 1000)}`);
    lines.push(`G4 P1.5`);
    chamferSegs.forEach((s) => appendSegmentGcode(lines, s, plate, cam));
    lines.push(`M5`);
    lines.push(``);
    prevEmitted = true;
    opNum++;
  }

  if (emitCut) {
    if (prevEmitted) {
      lines.push(`; === TOOL CHANGE FOR MAKERA Z1 ===`);
      lines.push(`M5 ; Ensure spindle is stopped`);
      lines.push(`G0 Z${toolChangeZ} ; Safe tool-change clearance`);
      lines.push(`G0 X0 Y0 ; Park near work origin for manual bit swap`);
      lines.push(`; Swap to T${cutToolNum}: ${cam.cutToolDiameter} mm flat end mill`);
      lines.push(`M600 ; Pause for manual tool change - press Resume after swapping bit`);
      lines.push(``);
    }
    lines.push(`; === OPERATION ${opNum}: CUTOUTS & PROFILE ===`);
    lines.push(`; Tool: T${cutToolNum} - ${cam.cutToolDiameter} mm flat end mill | Stepdown: ${cam.cutStepdown} mm`);
    lines.push(`M6 T${cutToolNum}`);
    lines.push(`M3 S${safeRate(cam.cutRpm, 10000, 1000)}`);
    lines.push(`G4 P1.5`);
    cutSegs.forEach((s) => appendSegmentGcode(lines, s, plate, cam));
    lines.push(`M5`);
    lines.push(``);
  }

  lines.push(`G0 Z${endZ}`);
  lines.push(`G0 X0 Y0`);
  lines.push(`M30 ; End of program`);
  lines.push(``);

  return lines.join('\n');
}

/**
 * Generates a 1:1 millimeter-scaled vector SVG with color-coded CAM layers
 * ready for direct import into MakeraCAM, LightBurn, or Inkscape.
 */
export function generateSvgExport(project: PanelProject): string {
  const { plate, switches } = project;
  const eng = getAllEngravingPolylines(plate, switches);
  const mounting = getMountingHoles(plate);
  const plateOutline = roundedRectPoints(
    plate.width / 2,
    plate.height / 2,
    plate.width,
    plate.height,
    plate.cornerRadius,
    12
  );

  const toPath = (pts: Polyline, closed = false) =>
    pts
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${round3(p.x)} ${round3(p.y)}`)
      .join(' ') + (closed ? ' Z' : '');

  const cutoutPaths = switches.flatMap((sw) => {
    const out: string[] = [];
    if (sw.shape === 'circle') {
      out.push(`    <circle cx="${round3(sw.x)}" cy="${round3(sw.y)}" r="${round3(sw.diameter / 2)}" />`);
    } else {
      const { w, h, r } = getSwitchCutoutBounds(sw);
      out.push(`    <path d="${toPath(roundedRectPoints(sw.x, sw.y, w, h, r, 10), true)}" />`);
    }
    const breaker = getBreakerHole(sw);
    if (breaker) {
      out.push(`    <circle cx="${round3(breaker.x)}" cy="${round3(breaker.y)}" r="${round3(breaker.diameter / 2)}" />`);
    }
    return out;
  });

  const mountPaths = mounting.map(
    (m) => `    <circle cx="${round3(m.x)}" cy="${round3(m.y)}" r="${round3(plate.mountingHoleDiameter / 2)}" />`
  );
  const cskSpec = plate.mountingCountersink ? getMountingCountersinkSpec(plate) : null;
  const cskPaths =
    cskSpec && mounting.length > 0
      ? mounting.map(
          (m) => `    <circle cx="${round3(m.x)}" cy="${round3(m.y)}" r="${round3(cskSpec.diameterMm / 2)}" />`
        )
      : [];

  const engravePaths = eng.map((e) => `    <path d="${toPath(e.polyline, false)}" />`);

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<!-- HelmMill Studio 1:1 SVG Export for MakeraCAM / Z1 (${plate.name}) -->`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${round3(plate.width)}mm" height="${round3(plate.height)}mm" viewBox="0 0 ${round3(plate.width)} ${round3(plate.height)}">`,
    `  <g id="perimeter" fill="none" stroke="#dc2626" stroke-width="0.2">`,
    `    <path d="${toPath(plateOutline, true)}" />`,
    `  </g>`,
    `  <g id="mounting-holes" fill="none" stroke="#059669" stroke-width="0.2">`,
    ...mountPaths,
    `  </g>`,
    ...(cskPaths.length > 0
      ? [
          `  <g id="countersinks" fill="none" stroke="#0d9488" stroke-width="0.18" stroke-dasharray="0.8 0.6">`,
          ...cskPaths,
          `  </g>`,
        ]
      : []),
    `  <g id="cutouts" fill="none" stroke="#0284c7" stroke-width="0.2">`,
    ...cutoutPaths,
    `  </g>`,
    `  <g id="engraving" fill="none" stroke="#d97706" stroke-width="0.25" stroke-linecap="round" stroke-linejoin="round">`,
    ...engravePaths,
    `  </g>`,
    `</svg>`,
    ``,
  ].join('\n');
}

/**
 * Generates an AutoCAD R12 ASCII DXF with separate layers for MakeraCAM, Fusion 360, and VCarve.
 */
export function generateDxfExport(project: PanelProject): string {
  const { plate, switches } = project;
  const eng = getAllEngravingPolylines(plate, switches);
  const mounting = getMountingHoles(plate);
  const plateOutline = roundedRectPoints(
    plate.width / 2,
    plate.height / 2,
    plate.width,
    plate.height,
    plate.cornerRadius,
    12
  );

  const lines: string[] = [
    '0', 'SECTION',
    '2', 'HEADER',
    '9', '$INSUNITS',
    '70', '4', // Millimeters
    '0', 'ENDSEC',
    '0', 'SECTION',
    '2', 'ENTITIES',
  ];

  const addLineSegments = (pts: Polyline, layer: string, closed: boolean) => {
    const count = closed ? pts.length : pts.length - 1;
    for (let i = 0; i < count; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      lines.push(
        '0', 'LINE',
        '8', layer,
        '10', String(round3(a.x)),
        '20', String(round3(plate.height - a.y)),
        '30', '0',
        '11', String(round3(b.x)),
        '21', String(round3(plate.height - b.y)),
        '31', '0'
      );
    }
  };

  const addCircle = (cx: number, cy: number, diameter: number, layer: string) => {
    lines.push(
      '0', 'CIRCLE',
      '8', layer,
      '10', String(round3(cx)),
      '20', String(round3(plate.height - cy)),
      '30', '0',
      '40', String(round3(diameter / 2))
    );
  };

  addLineSegments(plateOutline, 'OUTLINE', true);

  mounting.forEach((m) => {
    addCircle(m.x, m.y, plate.mountingHoleDiameter, 'MOUNT_HOLES');
  });

  if (plate.mountingCountersink && mounting.length > 0) {
    const cskSpec = getMountingCountersinkSpec(plate);
    mounting.forEach((m) => {
      addCircle(m.x, m.y, cskSpec.diameterMm, 'COUNTERSINKS');
    });
  }

  switches.forEach((sw) => {
    if (sw.shape === 'circle') {
      addCircle(sw.x, sw.y, sw.diameter, 'CUTOUTS');
    } else {
      const { w, h, r } = getSwitchCutoutBounds(sw);
      addLineSegments(roundedRectPoints(sw.x, sw.y, w, h, r, 10), 'CUTOUTS', true);
    }
    const breaker = getBreakerHole(sw);
    if (breaker) {
      addCircle(breaker.x, breaker.y, breaker.diameter, 'CUTOUTS');
    }
  });

  eng.forEach((e) => {
    addLineSegments(e.polyline, 'ENGRAVE', false);
  });

  lines.push('0', 'ENDSEC', '0', 'EOF', '');
  return lines.join('\n');
}

export function downloadTextFile(filename: string, content: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function sanitizeFileSlug(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'boat-switch-panel';
}
