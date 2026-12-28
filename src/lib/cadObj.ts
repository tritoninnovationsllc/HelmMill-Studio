import { DEFAULT_CAM_SETTINGS, MATERIAL_SPECS } from '../data/presets';
import {
  getAllEngravingPolylines,
} from './camEngine';
import {
  circlePoints,
  getBreakerHole,
  getMountingHoles,
  getSwitchCutoutBounds,
  round3,
  roundedRectPoints,
} from './geometry';
import { PanelProject, PlateConfig, Point2D, SwitchElement } from '../types/panel';

export interface CustomerOrderInfo {
  name?: string;
  email?: string;
  boatModel?: string;
  notes?: string;
  submittedAt?: string;
}

export interface HelmmillCadPayload {
  version: 1;
  plate: PlateConfig;
  switches: SwitchElement[];
  customer?: CustomerOrderInfo;
}

export const HELMMILL_META_PREFIX = '# HELMMILL_DATA:';

/**
 * Signed polygon area in Y-down or Y-up space.
 * Positive if CCW in Y-up (standard math).
 */
function polygonArea(poly: Point2D[]): number {
  let area = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    area += a.x * b.y - b.x * a.y;
  }
  return area / 2;
}

function ensureCcw(poly: Point2D[]): Point2D[] {
  return polygonArea(poly) < 0 ? [...poly].reverse() : [...poly];
}

function ensureCw(poly: Point2D[]): Point2D[] {
  return polygonArea(poly) > 0 ? [...poly].reverse() : [...poly];
}

function pointInTriangle(p: Point2D, a: Point2D, b: Point2D, c: Point2D): boolean {
  const cross = (o: Point2D, u: Point2D, v: Point2D) =>
    (u.x - o.x) * (v.y - o.y) - (u.y - o.y) * (v.x - o.x);
  const c1 = cross(a, b, p);
  const c2 = cross(b, c, p);
  const c3 = cross(c, a, p);
  return c1 >= -1e-6 && c2 >= -1e-6 && c3 >= -1e-6;
}

function segmentsIntersect(a: Point2D, b: Point2D, c: Point2D, d: Point2D): boolean {
  const orient = (p: Point2D, q: Point2D, r: Point2D) =>
    (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  return o1 * o2 < -1e-9 && o3 * o4 < -1e-9;
}

/**
 * Bridge a single CW hole into a CCW outer contour via a mutually visible vertex pair.
 */
function bridgeHole(outer: Point2D[], hole: Point2D[]): Point2D[] {
  let maxXIdx = 0;
  for (let i = 1; i < hole.length; i++) {
    if (hole[i].x > hole[maxXIdx].x) maxXIdx = i;
  }
  const m = hole[maxXIdx];

  // Cast ray right (+X) from m to find closest intersection with outer edges
  let bestX = Infinity;
  let bestEdgeIdx = -1;
  let pPoint: Point2D = { x: m.x, y: m.y };

  for (let i = 0; i < outer.length; i++) {
    const a = outer[i];
    const b = outer[(i + 1) % outer.length];
    if ((a.y <= m.y && b.y >= m.y) || (b.y <= m.y && a.y >= m.y)) {
      if (Math.abs(a.y - b.y) < 1e-9) {
        if (Math.max(a.x, b.x) >= m.x && Math.min(a.x, b.x) < bestX) {
          const hitX = Math.max(m.x, Math.min(a.x, b.x));
          if (hitX < bestX) {
            bestX = hitX;
            bestEdgeIdx = i;
            pPoint = { x: hitX, y: m.y };
          }
        }
        continue;
      }
      const t = (m.y - a.y) / (b.y - a.y);
      const ix = a.x + t * (b.x - a.x);
      if (ix >= m.x - 1e-6 && ix < bestX) {
        bestX = ix;
        bestEdgeIdx = i;
        pPoint = { x: ix, y: m.y };
      }
    }
  }

  if (bestEdgeIdx === -1) return outer;

  const ea = outer[bestEdgeIdx];
  const eb = outer[(bestEdgeIdx + 1) % outer.length];
  let candidateIdx = ea.x >= eb.x ? bestEdgeIdx : (bestEdgeIdx + 1) % outer.length;
  let candidate = outer[candidateIdx];

  // Verify no reflex outer vertex lies strictly inside triangle (m, pPoint, candidate)
  let minAngle = Infinity;
  for (let i = 0; i < outer.length; i++) {
    const v = outer[i];
    if (v.x < m.x - 1e-6) continue;
    const isHitVertex = i === candidateIdx;
    if (!isHitVertex && pointInTriangle(v, m, pPoint, candidate)) {
      const ang = Math.abs(Math.atan2(v.y - m.y, v.x - m.x));
      let blocked = false;
      for (let j = 0; j < outer.length; j++) {
        const s1 = outer[j];
        const s2 = outer[(j + 1) % outer.length];
        if (s1 === v || s2 === v) continue;
        if (segmentsIntersect(m, v, s1, s2)) {
          blocked = true;
          break;
        }
      }
      if (!blocked && ang < minAngle) {
        minAngle = ang;
        candidateIdx = i;
        candidate = v;
      }
    }
  }

  const merged: Point2D[] = [];
  for (let i = 0; i <= candidateIdx; i++) merged.push(outer[i]);
  for (let k = 0; k <= hole.length; k++) {
    merged.push(hole[(maxXIdx + k) % hole.length]);
  }
  merged.push(outer[candidateIdx]);
  for (let i = candidateIdx + 1; i < outer.length; i++) merged.push(outer[i]);
  return merged;
}

/** Ear-clipping triangulation of a simple CCW polygon */
function earClip(poly: Point2D[]): Array<[Point2D, Point2D, Point2D]> {
  const pts = [...poly];
  const tris: Array<[Point2D, Point2D, Point2D]> = [];
  let guard = pts.length * pts.length + 50;

  while (pts.length > 3 && guard-- > 0) {
    let clipped = false;
    for (let i = 0; i < pts.length; i++) {
      const prev = pts[(i + pts.length - 1) % pts.length];
      const curr = pts[i];
      const next = pts[(i + 1) % pts.length];

      const cross =
        (curr.x - prev.x) * (next.y - prev.y) - (curr.y - prev.y) * (next.x - prev.x);
      if (cross <= 1e-7) continue;

      let hasInside = false;
      for (let j = 0; j < pts.length; j++) {
        const p = pts[j];
        if (p === prev || p === curr || p === next) continue;
        // Skip duplicate bridge seam coordinates
        if (
          (Math.abs(p.x - prev.x) < 1e-6 && Math.abs(p.y - prev.y) < 1e-6) ||
          (Math.abs(p.x - curr.x) < 1e-6 && Math.abs(p.y - curr.y) < 1e-6) ||
          (Math.abs(p.x - next.x) < 1e-6 && Math.abs(p.y - next.y) < 1e-6)
        ) {
          continue;
        }
        if (pointInTriangle(p, prev, curr, next)) {
          hasInside = true;
          break;
        }
      }

      if (!hasInside) {
        tris.push([prev, curr, next]);
        pts.splice(i, 1);
        clipped = true;
        break;
      }
    }
    if (!clipped) break;
  }

  if (pts.length === 3) {
    tris.push([pts[0], pts[1], pts[2]]);
  }
  return tris;
}

/**
 * Generates a real 3D Wavefront .OBJ CAD mesh (millimeters, Y-up, Z-thickness)
 * with embedded parametric HelmMill metadata so HelmMill Studio can re-import it losslessly.
 */
export function generateCadObj(
  plate: PlateConfig,
  switches: SwitchElement[],
  customer?: CustomerOrderInfo
): string {
  const payload: HelmmillCadPayload = {
    version: 1,
    plate,
    switches,
    ...(customer ? { customer } : {}),
  };

  // Convert SVG Y-down coordinates into CNC/CAD Y-up coordinates
  const flipY = (pts: Point2D[]): Point2D[] =>
    pts.map((p) => ({ x: round3(p.x), y: round3(plate.height - p.y) }));

  const outerCcw = ensureCcw(
    flipY(
      roundedRectPoints(plate.width / 2, plate.height / 2, plate.width, plate.height, plate.cornerRadius, 6)
    )
  );

  const holesCw: Point2D[][] = [];
  for (const sw of switches) {
    const pts =
      sw.shape === 'circle'
        ? circlePoints(sw.x, sw.y, sw.diameter, 24)
        : (() => {
            const { w, h, r } = getSwitchCutoutBounds(sw);
            return roundedRectPoints(sw.x, sw.y, w, h, r, 4);
          })();
    holesCw.push(ensureCw(flipY(pts)));
    const breaker = getBreakerHole(sw);
    if (breaker) {
      holesCw.push(ensureCw(flipY(circlePoints(breaker.x, breaker.y, breaker.diameter, 20))));
    }
  }

  const mounts = getMountingHoles(plate);
  for (const m of mounts) {
    holesCw.push(ensureCw(flipY(circlePoints(m.x, m.y, plate.mountingHoleDiameter, 16))));
  }

  // Sort holes from rightmost vertex to leftmost for deterministic bridging
  const sortedHoles = [...holesCw].sort((a, b) => {
    const maxA = Math.max(...a.map((p) => p.x));
    const maxB = Math.max(...b.map((p) => p.x));
    return maxB - maxA;
  });

  let mergedPoly = outerCcw;
  for (const h of sortedHoles) {
    mergedPoly = bridgeHole(mergedPoly, h);
  }
  const faceTris = earClip(mergedPoly);

  const vertices: string[] = [];
  const faces: string[] = [];
  const addV = (x: number, y: number, z: number) => {
    vertices.push(`v ${round3(x)} ${round3(y)} ${round3(z)}`);
    return vertices.length;
  };

  const zBot = 0;
  const zTop = round3(plate.thickness);

  // Plate top & bottom faces
  faces.push('o SwitchPanelPlate');
  for (const [a, b, c] of faceTris) {
    const t1 = addV(a.x, a.y, zTop);
    const t2 = addV(b.x, b.y, zTop);
    const t3 = addV(c.x, c.y, zTop);
    faces.push(`f ${t1} ${t2} ${t3}`);

    const b1 = addV(a.x, a.y, zBot);
    const b2 = addV(c.x, c.y, zBot);
    const b3 = addV(b.x, b.y, zBot);
    faces.push(`f ${b1} ${b2} ${b3}`);
  }

  // Extruded walls (outer CCW + inner CW)
  const addWalls = (loop: Point2D[]) => {
    const topIds = loop.map((p) => addV(p.x, p.y, zTop));
    const botIds = loop.map((p) => addV(p.x, p.y, zBot));
    for (let i = 0; i < loop.length; i++) {
      const n = (i + 1) % loop.length;
      faces.push(`f ${botIds[i]} ${botIds[n]} ${topIds[n]} ${topIds[i]}`);
    }
  };
  addWalls(outerCcw);
  for (const h of holesCw) addWalls(h);

  // Engraved vector strokes as thin 3D surface ribbons on top face
  const eng = getAllEngravingPolylines(plate, switches);
  if (eng.length > 0) {
    faces.push('o EngravedLabels');
    const halfW = 0.18;
    const zEng = round3(zTop + 0.08);
    for (const item of eng) {
      const pts = flipY(item.polyline);
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.hypot(dx, dy);
        if (len < 0.02) continue;
        const nx = (-dy / len) * halfW;
        const ny = (dx / len) * halfW;
        const v1 = addV(a.x + nx, a.y + ny, zEng);
        const v2 = addV(b.x + nx, b.y + ny, zEng);
        const v3 = addV(b.x - nx, b.y - ny, zEng);
        const v4 = addV(a.x - nx, a.y - ny, zEng);
        faces.push(`f ${v1} ${v2} ${v3} ${v4}`);
      }
    }
  }

  return [
    `# HelmMill 3D CAD Switch Panel Export (Wavefront OBJ, millimeters)`,
    `# Panel: ${plate.name} (${round3(plate.width)} x ${round3(plate.height)} x ${round3(plate.thickness)} mm)`,
    customer?.name ? `# Customer: ${customer.name}${customer.email ? ` <${customer.email}>` : ''}` : null,
    customer?.boatModel ? `# Boat: ${customer.boatModel}` : null,
    `${HELMMILL_META_PREFIX}${JSON.stringify(payload)}`,
    ``,
    ...vertices,
    ``,
    ...faces,
    ``,
  ]
    .filter((line): line is string => line !== null)
    .join('\n');
}

export interface ImportedPanelResult {
  project: PanelProject;
  customer?: CustomerOrderInfo;
  sourceFormat: 'obj' | 'json';
}

/**
 * Parses either a customer-exported HelmMill 3D CAD (.obj) file OR a saved .panel.json file.
 */
export function parseImportedPanelFile(filename: string, rawContent: string): ImportedPanelResult | null {
  const trimmed = rawContent.trim();
  const isObj = filename.toLowerCase().endsWith('.obj') || trimmed.includes(HELMMILL_META_PREFIX);

  if (isObj) {
    const metaLine = rawContent
      .split(/\r?\n/)
      .find((line) => line.startsWith(HELMMILL_META_PREFIX));
    if (!metaLine) return null;
    try {
      const jsonStr = metaLine.slice(HELMMILL_META_PREFIX.length).trim();
      const parsed = JSON.parse(jsonStr) as HelmmillCadPayload;
      if (!parsed?.plate || !Array.isArray(parsed?.switches)) return null;
      const mat = MATERIAL_SPECS[parsed.plate.materialId] ?? MATERIAL_SPECS['black-acrylic'];
      const project: PanelProject = {
        id: `imp-${Date.now()}`,
        updatedAt: new Date().toISOString(),
        plate: parsed.plate,
        switches: parsed.switches,
        cam: {
          ...DEFAULT_CAM_SETTINGS,
          engraveDepth: mat.defaultEngraveDepth,
          engraveFeed: mat.defaultEngraveFeed,
          engravePlunge: mat.defaultEngravePlunge,
          engraveRpm: mat.defaultEngraveRpm,
          cutFeed: mat.defaultCutFeed,
          cutPlunge: mat.defaultCutPlunge,
          cutStepdown: mat.defaultCutStepdown,
          cutRpm: mat.defaultCutRpm,
        },
      };
      return {
        project,
        customer: parsed.customer,
        sourceFormat: 'obj',
      };
    } catch {
      return null;
    }
  }

  try {
    const parsed = JSON.parse(trimmed) as PanelProject;
    if (parsed?.plate && Array.isArray(parsed?.switches)) {
      const mat = MATERIAL_SPECS[parsed.plate.materialId] ?? MATERIAL_SPECS['black-acrylic'];
      const defaultCam = {
        ...DEFAULT_CAM_SETTINGS,
        engraveDepth: mat.defaultEngraveDepth,
        engraveFeed: mat.defaultEngraveFeed,
        engravePlunge: mat.defaultEngravePlunge,
        engraveRpm: mat.defaultEngraveRpm,
        cutFeed: mat.defaultCutFeed,
        cutPlunge: mat.defaultCutPlunge,
        cutStepdown: mat.defaultCutStepdown,
        cutRpm: mat.defaultCutRpm,
      };
      return {
        project: {
          ...parsed,
          cam: parsed.cam ? { ...defaultCam, ...parsed.cam } : defaultCam,
          id: `imp-${Date.now()}`,
          updatedAt: new Date().toISOString(),
        },
        customer: parsed.customer,
        sourceFormat: 'json',
      };
    }
  } catch {
    return null;
  }

  return null;
}
