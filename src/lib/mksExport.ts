import { MATERIAL_SPECS } from '../data/presets';
import {
  CamSettings,
  MaterialId,
  PanelProject,
  PlateConfig,
  Polyline,
  SwitchElement,
  ToolpathSegment,
} from '../types/panel';
import {
  buildToolpaths,
  getAllEngravingPolylines,
  getPerimeterTabRanges,
  subdivideSegmentByTabs,
} from './camEngine';
import {
  circlePoints,
  getBreakerHole,
  getMountingHoles,
  getStockPlacement,
  getSwitchCutoutBounds,
  polylineLength,
  round3,
  roundedRectPoints,
} from './geometry';

const IDENTITY_MATRIX: readonly number[] = [
  1, 0, 0, 0,
  0, 1, 0, 0,
  0, 0, 1, 0,
  0, 0, 0, 1,
];

const UUID_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

const MAKERA_MATERIAL_NAMES: Record<MaterialId, string> = {
  'black-acrylic': 'Acrylic',
  'black-anodized': 'Aluminum',
  'gloss-black-anodized': 'Aluminum',
  'red-anodized': 'Aluminum',
  'blue-anodized': 'Aluminum',
  'brushed-aluminum': 'Aluminum',
  'carbon-fiber': 'Carbon Fiber',
  'white-hdpe': 'HDPE',
  'navy-laminate': 'Acrylic',
  'black-white-laminate': 'Acrylic',
  'brushed-brass': 'Brass',
  'teak-wood': 'Wood',
};

const utf8Encoder = new TextEncoder();

interface MksTexture {
  width: number;
  height: number;
  channels: number;
  data: Uint8Array;
}

interface MksMaterial {
  name: string;
  color: [number, number, number];
  color2: [number, number, number];
  texture?: MksTexture;
}

interface MksGeometry {
  mode: number;
  positions: Uint8Array;
  normals: Uint8Array;
  uvs: Uint8Array;
  colors: Uint8Array;
  indices: Uint8Array;
  className?: string;
  gcodeData?: Uint8Array;
  flag: boolean;
  extra: Uint8Array;
}

interface MksNode {
  name: string;
  uuid: string;
  matrix: readonly number[];
  type: number;
  visible: boolean;
  i520: number;
  b13: boolean;
  i360: number;
  i364: number;
  ints: number[];
  geometry?: MksGeometry;
  material?: MksMaterial;
  children: MksNode[];
  axisItems: MksNode[];
}

interface MksLayerSpec {
  id: 'engrave' | 'cutout' | 'mounting' | 'perimeter';
  name: string;
  colorHex: string;
  nodes: MksNode[];
}

interface ColoredLineSegment {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  r: number;
  g: number;
  b: number;
}

interface MksPrjTool {
  diameter: number;
  feedrate: number;
  halfAngle?: number;
  spindleSpeed: number;
  stepDown: number;
  tipDiameter?: number;
  toolName: string;
  toolNumber: number;
  toolType: number;
}

interface MksPrjToolpath {
  contourPosition: number;
  depth: {
    endDepth: number;
    startDepth: number;
  };
  emPathState: number;
  enablestartposition: boolean;
  gcodemeshuuidmap: Record<string, string[]>;
  id: number;
  nSelectObjCount: number;
  pathName: string;
  processingTime: number;
  safe: {
    safeZ: number;
    startX: number;
    startY: number;
    startZ: number;
  };
  selectedmeshes: string[];
  tools: MksPrjTool[];
  type: number;
}

interface ZipEntry {
  name: string;
  data: Uint8Array;
}

/** Little-endian binary buffer writer matching Makera Studio's scene_v3 serializer. */
class BinaryWriter {
  private chunks: Uint8Array[] = [];
  private totalLength = 0;

  private push(bytes: Uint8Array): void {
    if (bytes.byteLength === 0) return;
    this.chunks.push(bytes);
    this.totalLength += bytes.byteLength;
  }

  u32(value: number): void {
    const buf = new ArrayBuffer(4);
    new DataView(buf).setUint32(0, value >>> 0, true);
    this.push(new Uint8Array(buf));
  }

  i32(value: number): void {
    const buf = new ArrayBuffer(4);
    new DataView(buf).setInt32(0, value | 0, true);
    this.push(new Uint8Array(buf));
  }

  u8(value: number | boolean): void {
    this.push(new Uint8Array([value ? 1 : 0]));
  }

  floats(values: readonly number[]): void {
    const buf = new ArrayBuffer(values.length * 4);
    const view = new DataView(buf);
    for (let i = 0; i < values.length; i++) {
      view.setFloat32(i * 4, values[i], true);
    }
    this.push(new Uint8Array(buf));
  }

  blob(bytes: Uint8Array): void {
    this.u32(bytes.byteLength);
    this.push(bytes);
  }

  str(value: string): void {
    const encoded = utf8Encoder.encode(value);
    // Makera omits empty strings completely (no length prefix).
    if (encoded.byteLength > 0) {
      this.blob(encoded);
    }
  }

  toUint8Array(): Uint8Array {
    const out = new Uint8Array(this.totalLength);
    let offset = 0;
    for (const chunk of this.chunks) {
      out.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return out;
  }
}

function generateMakeraUuid(): string {
  const groups = [8, 4, 4, 4, 12];
  const randomValues = new Uint8Array(32);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(randomValues);
  } else {
    for (let i = 0; i < randomValues.length; i++) {
      randomValues[i] = Math.floor(Math.random() * 256);
    }
  }
  let idx = 0;
  return groups
    .map((len) => {
      let s = '';
      for (let i = 0; i < len; i++) {
        s += UUID_ALPHABET[randomValues[idx++] % UUID_ALPHABET.length];
      }
      return s;
    })
    .join('-');
}

function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.startsWith('#') ? hex.slice(1) : hex;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return [r, g, b];
}

function createNodeBase(
  name: string,
  uuid: string,
  type: number,
  matrix: readonly number[] = IDENTITY_MATRIX
): MksNode {
  return {
    name,
    uuid,
    matrix,
    type,
    visible: true,
    i520: 0,
    b13: false,
    i360: 0,
    i364: -1,
    ints: [],
    children: [],
    axisItems: [],
  };
}

/**
 * Convert a 2D polyline in Makera workpiece coords (mm, origin bottom-left, Y up)
 * into a scene_v3 vector node (type 2, GL_LINES segment pairs).
 */
function createPolylineNode(
  points: ReadonlyArray<readonly [number, number]>,
  colorHex: string,
  closed: boolean,
  z = 0
): MksNode | null {
  if (points.length < 2) return null;

  const pts = points.slice();
  if (closed) {
    const first = pts[0];
    const last = pts[pts.length - 1];
    if (Math.hypot(first[0] - last[0], first[1] - last[1]) > 1e-6) {
      pts.push(first);
    }
  }

  const segCount = pts.length - 1;
  if (segCount <= 0) return null;

  const vertexCount = segCount * 2;
  const posBuf = new ArrayBuffer(vertexCount * 12);
  const posView = new DataView(posBuf);
  const nrmBuf = new ArrayBuffer(vertexCount * 12);
  const nrmView = new DataView(nrmBuf);
  const uvBuf = new ArrayBuffer(vertexCount * 8);
  const colBuf = new ArrayBuffer(vertexCount * 12);
  const colView = new DataView(colBuf);
  const idxBuf = new ArrayBuffer(vertexCount * 4);
  const idxView = new DataView(idxBuf);

  for (let s = 0; s < segCount; s++) {
    const a = pts[s];
    const b = pts[s + 1];
    const pair: [readonly [number, number], readonly [number, number]] = [a, b];
    for (let k = 0; k < 2; k++) {
      const vi = s * 2 + k;
      const p = pair[k];
      const vOff12 = vi * 12;
      posView.setFloat32(vOff12, p[0], true);
      posView.setFloat32(vOff12 + 4, p[1], true);
      posView.setFloat32(vOff12 + 8, z, true);

      nrmView.setFloat32(vOff12, 0, true);
      nrmView.setFloat32(vOff12 + 4, 1, true);
      nrmView.setFloat32(vOff12 + 8, 0, true);

      colView.setFloat32(vOff12, 1, true);
      colView.setFloat32(vOff12 + 4, 0, true);
      colView.setFloat32(vOff12 + 8, 0, true);

      idxView.setUint32(vi * 4, vi, true);
    }
  }

  const uuid = generateMakeraUuid();
  const rgb = hexToRgbTuple(colorHex);
  const node = createNodeBase(uuid, uuid, 2, IDENTITY_MATRIX);
  node.geometry = {
    mode: 1,
    positions: new Uint8Array(posBuf),
    normals: new Uint8Array(nrmBuf),
    uvs: new Uint8Array(uvBuf),
    colors: new Uint8Array(colBuf),
    indices: new Uint8Array(idxBuf),
    flag: false,
    extra: new Uint8Array(0),
  };
  node.material = {
    name: 'MeshInstanceLineMaterial',
    color: rgb,
    color2: rgb,
  };
  return node;
}

/**
 * Create a scene_v3 toolpath node (type 4, GCodeGeometry, GCodeMaterial) in axisItems.
 * Rapid moves use red vertices (r = 1), matching Makera Studio's convention.
 */
function createToolpathNode(
  segments: ColoredLineSegment[],
  materialColor: [number, number, number]
): MksNode | null {
  if (segments.length === 0) return null;

  const vertexCount = segments.length * 2;
  const posBuf = new ArrayBuffer(vertexCount * 12);
  const posView = new DataView(posBuf);
  const nrmBuf = new ArrayBuffer(vertexCount * 12);
  const nrmView = new DataView(nrmBuf);
  const uvBuf = new ArrayBuffer(vertexCount * 8);
  const colBuf = new ArrayBuffer(vertexCount * 12);
  const colView = new DataView(colBuf);
  const idxBuf = new ArrayBuffer(vertexCount * 4);
  const idxView = new DataView(idxBuf);
  const gcodeBuf = new ArrayBuffer(vertexCount * 4);
  const gcodeView = new DataView(gcodeBuf);

  for (let s = 0; s < segments.length; s++) {
    const seg = segments[s];
    const pts: Array<[number, number, number]> = [
      [seg.ax, seg.ay, seg.az],
      [seg.bx, seg.by, seg.bz],
    ];
    for (let k = 0; k < 2; k++) {
      const vi = s * 2 + k;
      const off12 = vi * 12;
      posView.setFloat32(off12, pts[k][0], true);
      posView.setFloat32(off12 + 4, pts[k][1], true);
      posView.setFloat32(off12 + 8, pts[k][2], true);

      nrmView.setFloat32(off12, 0, true);
      nrmView.setFloat32(off12 + 4, 1, true);
      nrmView.setFloat32(off12 + 8, 0, true);

      colView.setFloat32(off12, seg.r, true);
      colView.setFloat32(off12 + 4, seg.g, true);
      colView.setFloat32(off12 + 8, seg.b, true);

      idxView.setUint32(vi * 4, vi, true);
      // Observed Makera Studio layout: first vertex flag is 1, remaining are 0.
      gcodeView.setInt32(vi * 4, vi === 0 ? 1 : 0, true);
    }
  }

  const uuid = generateMakeraUuid();
  const node = createNodeBase('gcode_polyline', uuid, 4, IDENTITY_MATRIX);
  node.geometry = {
    mode: 1,
    positions: new Uint8Array(posBuf),
    normals: new Uint8Array(nrmBuf),
    uvs: new Uint8Array(uvBuf),
    colors: new Uint8Array(colBuf),
    indices: new Uint8Array(idxBuf),
    className: 'GCodeGeometry',
    gcodeData: new Uint8Array(gcodeBuf),
    flag: false,
    extra: new Uint8Array(0),
  };
  node.material = {
    name: 'GCodeMaterial',
    color: materialColor,
    color2: materialColor,
  };
  return node;
}

/**
 * Convert ordered HelmMill ToolpathSegments into 3D multi-pass Makera toolpath
 * line segments (with red rapid moves at safeZ and holding tabs on the perimeter).
 */
function build3dToolpathLines(
  segs: ToolpathSegment[],
  plate: PlateConfig,
  cam: CamSettings,
  cutColor: [number, number, number]
): { lines: ColoredLineSegment[]; estimatedSeconds: number } {
  const lines: ColoredLineSegment[] = [];
  const safeZ = round3(Math.max(1, cam.safeZ));
  const rapidRate = 2400; // mm/min approximate Makera Z1 rapid travel
  let cutMinutes = 0;
  let rapidMinutes = 0;
  let curX = 0;
  let curY = 0;
  let curZ = safeZ;

  const pushRapid = (tx: number, ty: number, tz: number) => {
    const dist = Math.hypot(tx - curX, ty - curY, tz - curZ);
    if (dist < 1e-4) return;
    lines.push({
      ax: curX, ay: curY, az: curZ,
      bx: tx, by: ty, bz: tz,
      r: 1.0, g: 0.0, b: 0.0, // Red = rapid move in Makera GCodeGeometry
    });
    rapidMinutes += dist / rapidRate;
    curX = tx;
    curY = ty;
    curZ = tz;
  };

  const pushCut = (tx: number, ty: number, tz: number, rate: number) => {
    const dist = Math.hypot(tx - curX, ty - curY, tz - curZ);
    if (dist < 1e-4) return;
    lines.push({
      ax: curX, ay: curY, az: curZ,
      bx: tx, by: ty, bz: tz,
      r: cutColor[0], g: cutColor[1], b: cutColor[2],
    });
    cutMinutes += dist / Math.max(50, rate);
    curX = tx;
    curY = ty;
    curZ = tz;
  };

  const stock = getStockPlacement(plate, cam);
  for (const seg of segs) {
    if (seg.points.length === 0) continue;
    const isEngrave = seg.kind === 'engrave';
    const rawFeed = isEngrave ? cam.engraveFeed : cam.cutFeed;
    const rawPlunge = isEngrave ? cam.engravePlunge : cam.cutPlunge;
    const feed = Number.isFinite(rawFeed) && rawFeed > 0 ? Math.max(30, rawFeed) : isEngrave ? 500 : 600;
    const plunge = Number.isFinite(rawPlunge) && rawPlunge > 0 ? Math.max(30, rawPlunge) : 200;
    const totalDepth = round3(Math.max(0.05, Number.isFinite(seg.depth) ? seg.depth : 0.25));
    const stepdown = isEngrave ? totalDepth : Math.max(0.1, Number.isFinite(cam.cutStepdown) ? cam.cutStepdown : 1.0);
    const safeTabHeight =
      typeof cam.tabHeight === 'number' && Number.isFinite(cam.tabHeight) && cam.tabHeight >= 0
        ? cam.tabHeight
        : 0.8;
    const safeTabWidth =
      typeof cam.tabWidth === 'number' && Number.isFinite(cam.tabWidth) && cam.tabWidth > 0
        ? Math.max(1.0, cam.tabWidth)
        : 5.0;
    const plateThickness = Math.max(0.2, Number.isFinite(plate.thickness) ? plate.thickness : totalDepth);
    const tabZ = seg.hasTabs
      ? -round3(Math.max(0.2, Math.min(totalDepth - 0.1, plateThickness - safeTabHeight)))
      : -totalDepth;

    const toMks = (p: { x: number; y: number }) => ({
      x: round3(stock.offsetX + p.x),
      y: round3(stock.offsetY + (plate.height - p.y)),
    });

    const start = toMks(seg.points[0]);
    pushRapid(curX, curY, safeZ);
    pushRapid(start.x, start.y, safeZ);

    // Single-point plunge drill (hole <= tool diameter)
    if (seg.points.length === 1) {
      pushCut(start.x, start.y, -totalDepth, plunge);
      pushRapid(start.x, start.y, safeZ);
      continue;
    }

    const tabRanges =
      seg.hasTabs && cam.useTabs && seg.closed
        ? getPerimeterTabRanges(
            seg.points,
            safeTabWidth,
            Math.max(0.1, Number.isFinite(cam.cutToolDiameter) ? cam.cutToolDiameter : 3.175),
            cam.tabCount === 4 ? 4 : 6
          )
        : [];
    const passCount = Math.max(1, Math.ceil(totalDepth / stepdown));

    for (let pass = 1; pass <= passCount; pass++) {
      const targetZ = -round3(Math.min(totalDepth, pass * stepdown));
      const useTabsThisPass = tabRanges.length > 0 && targetZ < tabZ - 0.005;
      const startInTab = useTabsThisPass && tabRanges.some((r) => 0 >= r.start && 0 <= r.end);
      let currentZ = startInTab ? tabZ : targetZ;
      pushCut(start.x, start.y, currentZ, plunge);

      let cumDist = 0;
      let prevRaw = seg.points[0];

      const walkList = seg.closed ? [...seg.points.slice(1), seg.points[0]] : seg.points.slice(1);
      for (const rawPt of walkList) {
        const segDist = Math.hypot(rawPt.x - prevRaw.x, rawPt.y - prevRaw.y);
        const pieces = useTabsThisPass
          ? subdivideSegmentByTabs(prevRaw, rawPt, cumDist, tabRanges)
          : [{ a: prevRaw, b: rawPt, inTab: false, startDist: cumDist, endDist: cumDist + segDist }];

        for (const piece of pieces) {
          const desiredZ = piece.inTab ? tabZ : targetZ;
          if (Math.abs(desiredZ - currentZ) > 0.005) {
            pushCut(curX, curY, desiredZ, plunge);
            currentZ = desiredZ;
          }
          const mp = toMks(piece.b);
          pushCut(mp.x, mp.y, currentZ, feed);
        }
        cumDist += segDist;
        prevRaw = rawPt;
      }

      if (!seg.closed && pass < passCount) {
        pushRapid(curX, curY, safeZ);
        pushRapid(start.x, start.y, safeZ);
      }
    }

    pushRapid(curX, curY, safeZ);
  }

  return {
    lines,
    estimatedSeconds: Math.max(1, Math.round((cutMinutes + rapidMinutes) * 60)),
  };
}

function writeNode(w: BinaryWriter, node: MksNode): void {
  if (!node.name || !node.uuid) {
    throw new Error('Makera scene node name and uuid must not be empty.');
  }
  w.str(node.name);
  w.str(node.uuid);
  w.floats(node.matrix);
  w.u32(node.geometry ? 1 : 0);
  w.u32(node.children.length);
  w.u32(node.type);
  if (node.type === 8) {
    w.u32(node.axisItems.length);
  }
  w.u8(node.visible);
  w.i32(node.i520);
  w.u8(node.b13);
  w.i32(node.i360);
  w.i32(node.i364);
  w.u32(node.ints.length);
  for (const val of node.ints) {
    w.i32(val);
  }
  if (node.geometry) {
    const g = node.geometry;
    w.u32(g.mode);
    w.blob(g.positions);
    w.blob(g.normals);
    w.blob(g.uvs);
    w.blob(g.colors);
    w.blob(g.indices);
    if (node.type === 4) {
      w.str(g.className || 'PlaneGeometry');
      if (g.className === 'GCodeGeometry') {
        w.blob(g.gcodeData ?? new Uint8Array(0));
      }
    }
    w.u8(g.flag);
    w.blob(g.extra);

    const m: MksMaterial = node.material ?? {
      name: 'MeshBasicMaterial',
      color: [1, 1, 1],
      color2: [1, 1, 1],
    };
    w.str(m.name);
    w.floats(m.color);
    w.floats(m.color2);
    if (m.texture) {
      const t = m.texture;
      w.u32(1);
      w.u32(t.width);
      w.u32(t.height);
      w.u32(t.channels);
      w.blob(t.data);
    } else {
      w.u32(0);
    }
  }
  for (const child of node.children) {
    writeNode(w, child);
  }
  if (node.type === 8) {
    for (const item of node.axisItems) {
      writeNode(w, item);
    }
  }
}

function writeSceneV3(roots: MksNode[]): Uint8Array {
  const w = new BinaryWriter();
  w.str('scene_v3');
  w.u32(roots.length);
  for (const root of roots) {
    writeNode(w, root);
  }
  w.str('group');
  w.u32(0);
  return w.toUint8Array();
}

/**
 * Serialize JSON matching QJsonDocument::toJson(Indented):
 * UTF-8, CRLF line endings, 4-space indent, alphabetically sorted keys,
 * empty objects/arrays formatted across two lines, integral floats without `.0`.
 */
function dumpQtJson(value: unknown): Uint8Array {
  const encode = (v: unknown, indent: number): string => {
    const pad = ' '.repeat(indent);
    const pad2 = ' '.repeat(indent + 4);
    if (v === null || v === undefined) return 'null';
    if (typeof v === 'boolean') return v ? 'true' : 'false';
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) return '0';
      if (Number.isInteger(v) && Math.abs(v) < 1e15) {
        return Object.is(v, -0) ? '0' : String(v);
      }
      return String(v);
    }
    if (typeof v === 'string') return JSON.stringify(v);
    if (Array.isArray(v)) {
      if (v.length === 0) return '[\n' + pad + ']';
      return '[\n' + v.map((item) => pad2 + encode(item, indent + 4)).join(',\n') + '\n' + pad + ']';
    }
    if (typeof v === 'object') {
      const obj = v as Record<string, unknown>;
      const keys = Object.keys(obj).sort();
      if (keys.length === 0) return '{\n' + pad + '}';
      return (
        '{\n' +
        keys.map((k) => pad2 + JSON.stringify(k) + ': ' + encode(obj[k], indent + 4)).join(',\n') +
        '\n' +
        pad +
        '}'
      );
    }
    return JSON.stringify(v);
  };
  return utf8Encoder.encode((encode(value, 0) + '\n').replace(/\n/g, '\r\n'));
}

function getSaveDateInt(): number {
  const d = new Date();
  return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
}

function toMakeraPoints(
  pts: Polyline,
  plateHeight: number,
  offsetX: number,
  offsetY: number
): Array<[number, number]> {
  return pts.map((p) => [offsetX + p.x, offsetY + (plateHeight - p.y)]);
}

function buildPanelLayers(
  plate: PlateConfig,
  switches: SwitchElement[],
  offsetX: number,
  offsetY: number
): MksLayerSpec[] {
  const layers: MksLayerSpec[] = [];

  // 1. Engraving vectors (border, header title, switch labels & frames)
  const engravingItems = getAllEngravingPolylines(plate, switches);
  const engraveColor = '#d97706';
  const engraveNodes: MksNode[] = [];
  for (const item of engravingItems) {
    const node = createPolylineNode(
      toMakeraPoints(item.polyline, plate.height, offsetX, offsetY),
      engraveColor,
      false
    );
    if (node) engraveNodes.push(node);
  }
  if (engraveNodes.length > 0) {
    layers.push({ id: 'engrave', name: 'Engraving', colorHex: engraveColor, nodes: engraveNodes });
  }

  // 2. Switch cutouts (closed rocker rounded rects & circles)
  const cutoutColor = '#0284c7';
  const cutoutNodes: MksNode[] = [];
  for (const sw of switches) {
    const pts =
      sw.shape === 'circle'
        ? circlePoints(sw.x, sw.y, sw.diameter, 64)
        : (() => {
            const { w, h, r } = getSwitchCutoutBounds(sw);
            return roundedRectPoints(sw.x, sw.y, w, h, r, 10);
          })();
    const node = createPolylineNode(
      toMakeraPoints(pts, plate.height, offsetX, offsetY),
      cutoutColor,
      true
    );
    if (node) cutoutNodes.push(node);
    const breaker = getBreakerHole(sw);
    if (breaker) {
      const bPts = circlePoints(breaker.x, breaker.y, breaker.diameter, 48);
      const bNode = createPolylineNode(
        toMakeraPoints(bPts, plate.height, offsetX, offsetY),
        cutoutColor,
        true
      );
      if (bNode) cutoutNodes.push(bNode);
    }
  }
  if (cutoutNodes.length > 0) {
    layers.push({ id: 'cutout', name: 'Cutouts', colorHex: cutoutColor, nodes: cutoutNodes });
  }

  // 3. Mounting holes
  const mountingHoles = getMountingHoles(plate);
  const mountColor = '#059669';
  const mountNodes: MksNode[] = [];
  for (const hole of mountingHoles) {
    const pts = circlePoints(hole.x, hole.y, plate.mountingHoleDiameter, 40);
    const node = createPolylineNode(
      toMakeraPoints(pts, plate.height, offsetX, offsetY),
      mountColor,
      true
    );
    if (node) mountNodes.push(node);
  }
  if (mountNodes.length > 0) {
    layers.push({ id: 'mounting', name: 'Mounting Holes', colorHex: mountColor, nodes: mountNodes });
  }

  // 4. Outer plate perimeter
  const perimColor = '#dc2626';
  const outlinePts = roundedRectPoints(
    plate.width / 2,
    plate.height / 2,
    plate.width,
    plate.height,
    plate.cornerRadius,
    12
  );
  const perimNode = createPolylineNode(
    toMakeraPoints(outlinePts, plate.height, offsetX, offsetY),
    perimColor,
    true
  );
  if (perimNode) {
    layers.push({ id: 'perimeter', name: 'Perimeter', colorHex: perimColor, nodes: [perimNode] });
  }

  return layers;
}

/**
 * Build Makera Studio toolpath definitions (`lstCoordinate["0"].path[]`) AND their
 * 3D multi-pass `GCodeGeometry` nodes in `Coordinate0.axisItems`, keeping every UUID
 * link (`selectedmeshes` and `gcodemeshuuidmap`) strictly synchronized.
 */
function buildMakeraToolpaths(
  project: PanelProject,
  layerSpecs: MksLayerSpec[]
): { prjPaths: MksPrjToolpath[]; axisItems: MksNode[] } {
  const { plate, cam } = project;
  const { segments } = buildToolpaths(project);
  const layerMap = new Map(layerSpecs.map((l) => [l.id, l]));
  const fullCutDepth = round3(plate.thickness + Math.max(0, cam.cutThroughExtra));
  const safeZ = round3(Math.max(1, cam.safeZ));
  const retractZ = round3(Math.min(3, safeZ));

  const safeEngFeed = Number.isFinite(cam.engraveFeed) && cam.engraveFeed > 0 ? Math.max(30, Math.round(cam.engraveFeed)) : 500;
  const safeEngRpm = Number.isFinite(cam.engraveRpm) && cam.engraveRpm > 0 ? Math.max(1000, Math.round(cam.engraveRpm)) : 10000;
  const safeCutFeed = Number.isFinite(cam.cutFeed) && cam.cutFeed > 0 ? Math.max(30, Math.round(cam.cutFeed)) : 600;
  const safeCutRpm = Number.isFinite(cam.cutRpm) && cam.cutRpm > 0 ? Math.max(1000, Math.round(cam.cutRpm)) : 10000;
  const safeStepdown = Number.isFinite(cam.cutStepdown) && cam.cutStepdown > 0 ? Math.max(0.1, cam.cutStepdown) : 1.0;

  const engraveTool: MksPrjTool = {
    diameter: round3(Math.max(0.1, cam.engraveToolDiameter || 0.2)),
    feedrate: safeEngFeed,
    halfAngle: 15,
    spindleSpeed: safeEngRpm,
    stepDown: round3(Math.max(0.05, cam.engraveDepth || 0.25)),
    tipDiameter: round3(Math.max(0.05, cam.engraveToolDiameter || 0.2)),
    toolName: `${round3(Math.max(0.1, cam.engraveToolDiameter || 0.2))}mm V-Bit`,
    toolNumber: 1,
    toolType: 0,
  };

  const cutTool: MksPrjTool = {
    diameter: round3(Math.max(0.5, cam.cutToolDiameter || 3.175)),
    feedrate: safeCutFeed,
    spindleSpeed: safeCutRpm,
    stepDown: round3(safeStepdown),
    toolName: `${round3(Math.max(0.5, cam.cutToolDiameter || 3.175))}mm Flat End`,
    toolNumber: 2,
    toolType: 1,
  };

  // Cutting RGB colors keep r <= 0.5 so Makera/tools treat only r = 1 vertices as rapid moves.
  const specs: Array<{
    kind: MksLayerSpec['id'];
    pathName: string;
    contourPosition: number;
    endDepth: number;
    tool: MksPrjTool;
    cutColor: [number, number, number];
  }> = [
    {
      kind: 'engrave',
      pathName: 'Engraving',
      contourPosition: 2, // on line
      endDepth: round3(Math.max(0.05, cam.engraveDepth)),
      tool: engraveTool,
      cutColor: [0.32, 0.78, 0.24],
    },
    {
      kind: 'cutout',
      pathName: 'Switch Cutouts',
      contourPosition: 1, // inside
      endDepth: fullCutDepth,
      tool: cutTool,
      cutColor: [0.05, 0.56, 0.96],
    },
    {
      kind: 'mounting',
      pathName: 'Mounting Holes',
      contourPosition: 1, // inside
      endDepth: fullCutDepth,
      tool: cutTool,
      cutColor: [0.04, 0.68, 0.46],
    },
    {
      kind: 'perimeter',
      pathName: 'Plate Perimeter',
      contourPosition: 0, // outside
      endDepth: fullCutDepth,
      tool: cutTool,
      cutColor: [0.19, 0.44, 1.0],
    },
  ];

  const prjPaths: MksPrjToolpath[] = [];
  const axisItems: MksNode[] = [];

  for (const spec of specs) {
    const layer = layerMap.get(spec.kind);
    const kindSegs = segments.filter((s) => s.kind === spec.kind);
    if (!layer || layer.nodes.length === 0 || kindSegs.length === 0) continue;

    const { lines, estimatedSeconds } = build3dToolpathLines(kindSegs, plate, cam, spec.cutColor);
    const tpNode = createToolpathNode(lines, spec.cutColor);
    const gcodeMap: Record<string, string[]> = {};
    if (tpNode) {
      axisItems.push(tpNode);
      gcodeMap['0'] = [tpNode.uuid];
    }

    const selectedMeshes = layer.nodes.map((n) => n.uuid);
    prjPaths.push({
      contourPosition: spec.contourPosition,
      depth: {
        endDepth: spec.endDepth,
        startDepth: 0,
      },
      emPathState: 0,
      enablestartposition: false,
      gcodemeshuuidmap: gcodeMap,
      id: prjPaths.length,
      nSelectObjCount: selectedMeshes.length,
      pathName: spec.pathName,
      processingTime: estimatedSeconds,
      safe: {
        safeZ,
        startX: 10,
        startY: 10,
        startZ: retractZ,
      },
      selectedmeshes: selectedMeshes,
      tools: [spec.tool],
      type: 1, // 2D contour
    });
  }

  return { prjPaths, axisItems };
}

/** Render a crisp 480x360 PNG preview thumbnail for Makera Studio's project browser. */
async function renderThumbnailPng(
  plate: PlateConfig,
  switches: SwitchElement[],
  cam: CamSettings
): Promise<Uint8Array | null> {
  if (typeof document === 'undefined') return null;
  try {
    const stock = getStockPlacement(plate, cam);
    const canvasW = 480;
    const canvasH = 360;
    const pad = 28;
    const canvas = document.createElement('canvas');
    canvas.width = canvasW;
    canvas.height = canvasH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.fillStyle = '#eef2f6';
    ctx.fillRect(0, 0, canvasW, canvasH);

    const minX = Math.min(0, stock.svgX);
    const minY = Math.min(0, stock.svgY);
    const maxX = Math.max(plate.width, stock.svgX + stock.stockWidth);
    const maxY = Math.max(plate.height, stock.svgY + stock.stockHeight);
    const spanW = Math.max(1, maxX - minX);
    const spanH = Math.max(1, maxY - minY);

    const scale = Math.min(
      (canvasW - pad * 2) / spanW,
      (canvasH - pad * 2) / spanH
    );
    const ox = (canvasW - spanW * scale) / 2 - minX * scale;
    const oy = (canvasH - spanH * scale) / 2 - minY * scale;
    const tx = (x: number) => ox + x * scale;
    const ty = (y: number) => oy + y * scale;

    // Show dashed stock outline behind the plate when stock differs from panel
    if (
      Math.abs(stock.stockWidth - plate.width) > 0.05 ||
      Math.abs(stock.stockHeight - plate.height) > 0.05 ||
      Math.abs(stock.offsetX) > 0.05 ||
      Math.abs(stock.offsetY) > 0.05
    ) {
      ctx.save();
      ctx.fillStyle = 'rgba(203, 213, 225, 0.35)';
      ctx.fillRect(tx(stock.svgX), ty(stock.svgY), stock.stockWidth * scale, stock.stockHeight * scale);
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 1.25;
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(tx(stock.svgX), ty(stock.svgY), stock.stockWidth * scale, stock.stockHeight * scale);
      ctx.restore();
    }

    const spec = MATERIAL_SPECS[plate.materialId] ?? MATERIAL_SPECS['black-acrylic'];

    const drawPoly = (pts: Polyline, closed: boolean) => {
      if (pts.length === 0) return;
      ctx.beginPath();
      ctx.moveTo(tx(pts[0].x), ty(pts[0].y));
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(tx(pts[i].x), ty(pts[i].y));
      }
      if (closed) ctx.closePath();
    };

    // Plate shadow + surface
    const outline = roundedRectPoints(
      plate.width / 2,
      plate.height / 2,
      plate.width,
      plate.height,
      plate.cornerRadius,
      10
    );
    ctx.save();
    ctx.shadowColor = 'rgba(15, 23, 42, 0.22)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetY = 6;
    drawPoly(outline, true);
    ctx.fillStyle = spec.surface;
    ctx.fill();
    ctx.restore();

    drawPoly(outline, true);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = spec.stroke;
    ctx.stroke();

    // Mounting holes
    for (const hole of getMountingHoles(plate)) {
      ctx.beginPath();
      ctx.arc(tx(hole.x), ty(hole.y), Math.max(1.2, (plate.mountingHoleDiameter / 2) * scale), 0, Math.PI * 2);
      ctx.fillStyle = '#eef2f6';
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = spec.cutoutEdge;
      ctx.stroke();
    }

    // Switch cutouts
    for (const sw of switches) {
      if (sw.shape === 'circle') {
        ctx.beginPath();
        ctx.arc(tx(sw.x), ty(sw.y), Math.max(1.5, (sw.diameter / 2) * scale), 0, Math.PI * 2);
      } else {
        const { w, h, r } = getSwitchCutoutBounds(sw);
        drawPoly(roundedRectPoints(sw.x, sw.y, w, h, r, 8), true);
      }
      ctx.fillStyle = '#eef2f6';
      ctx.fill();
      ctx.lineWidth = 1.25;
      ctx.strokeStyle = spec.cutoutEdge;
      ctx.stroke();

      const breaker = getBreakerHole(sw);
      if (breaker) {
        ctx.beginPath();
        ctx.arc(tx(breaker.x), ty(breaker.y), Math.max(1.2, (breaker.diameter / 2) * scale), 0, Math.PI * 2);
        ctx.fillStyle = '#eef2f6';
        ctx.fill();
        ctx.lineWidth = 1.1;
        ctx.strokeStyle = spec.cutoutEdge;
        ctx.stroke();
      }
    }

    // Engraving polylines
    ctx.strokeStyle = spec.engraveColor;
    ctx.lineWidth = Math.max(0.8, 0.42 * scale);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const item of getAllEngravingPolylines(plate, switches)) {
      if (item.polyline.length < 2) continue;
      drawPoly(item.polyline, false);
      ctx.stroke();
    }

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/png')
    );
    if (!blob) return null;
    return new Uint8Array(await blob.arrayBuffer());
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- ZIP container writer

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.byteLength; i++) {
    crc = CRC32_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

async function deflateRaw(data: Uint8Array): Promise<{ method: number; compressed: Uint8Array }> {
  if (data.byteLength === 0 || typeof CompressionStream === 'undefined') {
    return { method: 0, compressed: data };
  }
  try {
    const cs = new CompressionStream('deflate-raw');
    const writer = cs.writable.getWriter();
    const copy = new Uint8Array(data.byteLength);
    copy.set(data);
    writer.write(copy);
    writer.close();
    const chunks: Uint8Array[] = [];
    let total = 0;
    const reader = cs.readable.getReader();
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.byteLength;
    }
    const out = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return { method: 8, compressed: out };
  } catch {
    return { method: 0, compressed: data };
  }
}

async function createZipArchive(entries: ZipEntry[]): Promise<Uint8Array> {
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = utf8Encoder.encode(entry.name);
    const uncompressedSize = entry.data.byteLength;
    const checksum = crc32(entry.data);
    const { method, compressed } = await deflateRaw(entry.data);
    const compressedSize = compressed.byteLength;

    // Local file header (30 bytes + filename)
    const lfh = new Uint8Array(30 + nameBytes.byteLength);
    const lv = new DataView(lfh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true); // version needed to extract
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, method, true);
    lv.setUint16(10, 0, true); // mod time
    lv.setUint16(12, 0x5421, true); // mod date
    lv.setUint32(14, checksum, true);
    lv.setUint32(18, compressedSize, true);
    lv.setUint32(22, uncompressedSize, true);
    lv.setUint16(26, nameBytes.byteLength, true);
    lv.setUint16(28, 0, true); // extra length
    lfh.set(nameBytes, 30);

    localParts.push(lfh, compressed);

    // Central directory header (46 bytes + filename)
    const cdh = new Uint8Array(46 + nameBytes.byteLength);
    const cv = new DataView(cdh.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true); // version made by
    cv.setUint16(6, 20, true); // version needed
    cv.setUint16(8, 0x0800, true); // UTF-8 flag
    cv.setUint16(10, method, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5421, true);
    cv.setUint32(16, checksum, true);
    cv.setUint32(20, compressedSize, true);
    cv.setUint32(24, uncompressedSize, true);
    cv.setUint16(28, nameBytes.byteLength, true);
    cv.setUint16(30, 0, true); // extra length
    cv.setUint16(32, 0, true); // comment length
    cv.setUint16(34, 0, true); // disk number
    cv.setUint16(36, 0, true); // internal file attrs
    cv.setUint32(38, 0, true); // external file attrs
    cv.setUint32(42, offset, true); // relative offset of local header
    cdh.set(nameBytes, 46);

    centralParts.push(cdh);
    offset += lfh.byteLength + compressed.byteLength;
  }

  let cdSize = 0;
  for (const part of centralParts) cdSize += part.byteLength;

  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalSize = offset + cdSize + eocd.byteLength;
  const archive = new Uint8Array(totalSize);
  let pos = 0;
  for (const part of localParts) {
    archive.set(part, pos);
    pos += part.byteLength;
  }
  for (const part of centralParts) {
    archive.set(part, pos);
    pos += part.byteLength;
  }
  archive.set(eocd, pos);
  return archive;
}

/**
 * Generate a Makera Studio `.mks` project container (scene_v3 + Qt-style makera.prj + prjImg.png)
 * containing stock setup, Makera Z1 machine profile, color-coded vector layers
 * (Engraving, Cutouts, Mounting Holes, Perimeter), AND matching 2D contour toolpath definitions
 * linked to 3D multi-pass `GCodeGeometry` nodes in `Coordinate0.axisItems`.
 */
export async function generateMakeraMks(
  project: PanelProject,
  options?: { includeThumbnail?: boolean }
): Promise<Uint8Array> {
  const { plate, switches, cam } = project;
  const stock = getStockPlacement(plate, cam);
  const L = stock.stockWidth;
  const W = stock.stockHeight;
  const H = plate.thickness;

  const coordMatrix: readonly number[] = [
    1, 0, 0, 0,
    0, 1, 0, 0,
    0, 0, 1, 0,
    -L / 2, -W / 2, H / 2, 1,
  ];
  const coordNode = createNodeBase('Coordinate0', generateMakeraUuid(), 8, coordMatrix);

  const layerSpecs = buildPanelLayers(plate, switches, stock.offsetX, stock.offsetY);
  const prjImages = layerSpecs.map((spec, idx) => {
    const layerNode = createNodeBase(spec.name, generateMakeraUuid(), 256, IDENTITY_MATRIX);
    layerNode.children = spec.nodes;
    coordNode.children.push(layerNode);
    return {
      activeState: idx === 0,
      color: spec.colorHex,
      id: idx,
      list_meshes_uuids: [layerNode.uuid],
      name: spec.name,
      showState: true,
      type: 1,
    };
  });

  const { prjPaths, axisItems } = buildMakeraToolpaths(project, layerSpecs);
  coordNode.axisItems = axisItems;

  const materialName = MAKERA_MATERIAL_NAMES[plate.materialId] ?? 'Acrylic';

  const prjDoc = {
    project: {
      SchemeInfo: {
        SchemeInfo2DCNC: {},
        SchemeInfo2DLaser: {},
        SchemeInfo3DCNC: {},
        SchemeInfo3DRelief: {},
        SchemeInfo4DRelief: {},
      },
      arrPrjImage: null,
      b4DType: false,
      bCurSchemeWidget: false,
      bEnableArcFit: false,
      bEnableTailTop: true,
      bShow3DModels: true,
      dClampLength: 0,
      em3DBasePosition: 0,
      em4DBasePosition: 0,
      emCurMachiningAngle: 0,
      emMachineType: 2,
      emOriginPoint: 0,
      emSchemeType: 30,
      emUnit: 0,
      lst3DModels: [],
      lstClamDiameter: [3.175],
      lstCoordinate: {
        '0': {
          active: true,
          fileName: '',
          graphicsshow: true,
          id: 0,
          images: prjImages,
          name: 'TOP',
          originPoint: 0,
          path: prjPaths,
          pathsshow: true,
          uuid: coordNode.uuid,
        },
      },
      machine: {
        ATC_Number: 0,
        company: 'Makera',
        description: '',
        g_ID: 'Z1',
        id: '019c04c6-9e06-7655-a2ae-5654503300da',
        isATC: true,
        lastUpdateDate: '',
        maxFeedRate: 1200,
        maxRPM: 13000,
        model: 'Makera Z1',
        range_A_Diameter: 80,
        range_A_Length: 150,
        range_x: 200,
        range_y: 200,
        range_z: 100,
      },
      nGraphihcessMaxNum: prjImages.length,
      nSaveDate: getSaveDateInt(),
      nSchemePageIndex: 1,
      nToolPathesMaxNum: prjPaths.length,
      stModelInfo: {
        modelHeight: 0,
        modelLength: 0,
        modelWidth: 0,
        requiredCutDepth: 0,
      },
      stStockInfo: {
        StockShape: 1,
        bUsingMaterialSize: false,
        diameter: 50,
        height: H,
        length: L,
        material: {
          id: '019bfadc-e599-776d-b16b-b8b7e5a7b4ad',
          lastUpdateDate: '',
          metalDuty: 1,
          name: materialName,
        },
        width: W,
      },
      strProjectName: plate.name.trim() || 'HelmMill Panel',
      strSchemeName: '',
      vecClamDiameter: [1],
    },
  };

  const sceneBytes = writeSceneV3([coordNode]);
  const prjBytes = dumpQtJson(prjDoc);

  // Entry order matches Makera Studio exactly.
  const entries: ZipEntry[] = [
    { name: 'makera', data: new Uint8Array(0) },
    { name: 'makera.bin', data: sceneBytes },
    { name: 'makera.prj', data: prjBytes },
  ];

  if (options?.includeThumbnail !== false) {
    const thumb = await renderThumbnailPng(plate, switches, cam);
    if (thumb && thumb.byteLength > 0) {
      entries.push({ name: 'prjImg.png', data: thumb });
    }
  }

  return createZipArchive(entries);
}

export function downloadBinaryFile(
  filename: string,
  bytes: Uint8Array,
  mime = 'application/octet-stream'
): void {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
