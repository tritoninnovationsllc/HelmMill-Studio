import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Box, Lightbulb, Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import { MATERIAL_SPECS } from '../data/presets';
import { getAllEngravingPolylines, getChamferMetrics } from '../lib/camEngine';
import {
  circlePoints,
  formatDim,
  getBreakerHole,
  getMountingCountersinkSpec,
  getMountingHoles,
  getSwitchCutoutBounds,
  getSwitchInstalledBounds,
  roundedRectPoints,
} from '../lib/geometry';
import {
  CamSettings,
  PlateConfig,
  Point2D,
  SwitchElement,
  UnitMode,
} from '../types/panel';

interface RenderingViewProps {
  plate: PlateConfig;
  switches: SwitchElement[];
  cam: CamSettings;
  selectedId: string | null;
  unit: UnitMode;
  onSelectSwitch: (id: string | null) => void;
}

interface Cam3D {
  rotX: number;
  rotZ: number;
  zoom: number;
}

const FRONT_VIEW: Cam3D = { rotX: 0, rotZ: 0, zoom: 1.0 };
const ISO_VIEW: Cam3D = { rotX: 0.56, rotZ: -0.4, zoom: 0.96 };

export function RenderingView({
  plate,
  switches,
  cam,
  selectedId,
  unit,
  onSelectSwitch,
}: RenderingViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [cam3d, setCam3d] = useState<Cam3D>(ISO_VIEW);
  const [backlit, setBacklit] = useState(true);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const dragRef = useRef<{
    x: number;
    y: number;
    rx: number;
    rz: number;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setSize({ w: rect.width, h: rect.height });
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const drawScene = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = size.w;
    const H = size.h;
    const dpr = window.devicePixelRatio || 1;
    const targetW = Math.round(W * dpr);
    const targetH = Math.round(H * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Studio backdrop (subtle dim helm mood when backlit is on for realistic LED contrast)
    const bg = ctx.createRadialGradient(
      W / 2,
      H * 0.44,
      40,
      W / 2,
      H / 2,
      Math.max(W, H) * 0.78
    );
    if (backlit) {
      bg.addColorStop(0, '#eef3f8');
      bg.addColorStop(1, '#cfd9e6');
    } else {
      bg.addColorStop(0, '#f8fafc');
      bg.addColorStop(1, '#dce4ee');
    }
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    const scale =
      Math.min(
        (W * 0.76) / Math.max(110, plate.width),
        (H * 0.72) / Math.max(70, plate.height)
      ) *
      1.12 *
      cam3d.zoom;

    const mat = MATERIAL_SPECS[plate.materialId];
    const thick = Math.max(2.2, plate.thickness * 1.45);
    const cosZ = Math.cos(cam3d.rotZ);
    const sinZ = Math.sin(cam3d.rotZ);
    const cosX = Math.cos(cam3d.rotX);
    const sinX = Math.sin(cam3d.rotX);

    const project = (x: number, y: number, z: number) => {
      const cx = x - plate.width / 2;
      const cy = -(y - plate.height / 2);
      const cz = z - plate.thickness / 2;
      const rx = cx * cosZ - cy * sinZ;
      const ry = cx * sinZ + cy * cosZ;
      const py = ry * cosX - cz * sinX;
      const pz = ry * sinX + cz * cosX;
      const persp = 680 / (680 + pz * 0.4 + 160);
      return {
        x: W / 2 + rx * scale * persp,
        y: H / 2 - py * scale * persp,
        z: pz,
        persp,
      };
    };

    const tracePoly = (pts: Point2D[], z: number, close = true) => {
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const q = project(pts[i].x, pts[i].y, z);
        if (i === 0) ctx.moveTo(q.x, q.y);
        else ctx.lineTo(q.x, q.y);
      }
      if (close) ctx.closePath();
    };

    const outer = roundedRectPoints(
      plate.width / 2,
      plate.height / 2,
      plate.width,
      plate.height,
      plate.cornerRadius,
      10
    );

    // 1. Soft studio drop shadow beneath plate
    ctx.save();
    ctx.beginPath();
    outer.forEach((p, i) => {
      const q = project(p.x, p.y, -thick * 1.5);
      if (i === 0) ctx.moveTo(q.x, q.y + 14);
      else ctx.lineTo(q.x, q.y + 14);
    });
    ctx.closePath();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
    ctx.filter = 'blur(10px)';
    ctx.fill();
    ctx.restore();

    // 2. Extruded plate side walls
    const wallQuads = outer.map((a, i) => {
      const b = outer[(i + 1) % outer.length];
      const p1 = project(a.x, a.y, thick);
      const p2 = project(b.x, b.y, thick);
      const p3 = project(b.x, b.y, 0);
      const p4 = project(a.x, a.y, 0);
      const shade = 0.65 + 0.35 * Math.sin(Math.atan2(b.y - a.y, b.x - a.x) - cam3d.rotZ);
      return { pts: [p1, p2, p3, p4], depth: (p1.z + p2.z + p3.z + p4.z) / 4, shade };
    });
    wallQuads.sort((u, v) => v.depth - u.depth);
    for (const q of wallQuads) {
      ctx.beginPath();
      ctx.moveTo(q.pts[0].x, q.pts[0].y);
      ctx.lineTo(q.pts[1].x, q.pts[1].y);
      ctx.lineTo(q.pts[2].x, q.pts[2].y);
      ctx.lineTo(q.pts[3].x, q.pts[3].y);
      ctx.closePath();
      ctx.fillStyle = mat.cutoutEdge;
      ctx.fill();
      ctx.fillStyle = `rgba(0,0,0,${(0.28 * (1 - q.shade)).toFixed(3)})`;
      ctx.fill();
    }

    // 3. Plate top surface with realistic material texture
    tracePoly(outer, thick, true);
    const tl = project(0, 0, thick);
    const br = project(plate.width, plate.height, thick);
    const topGrad = ctx.createLinearGradient(tl.x, tl.y, br.x, br.y);
    topGrad.addColorStop(0, mat.surfaceSecondary);
    topGrad.addColorStop(1, mat.surface);
    ctx.fillStyle = topGrad;
    ctx.fill();

    // Procedural surface texture clipped to outer plate
    ctx.save();
    tracePoly(outer, thick, true);
    ctx.clip();

    if (mat.id === 'carbon-fiber') {
      const step = 4.2;
      ctx.lineWidth = Math.max(0.8, 1.5 * scale * 0.45);
      for (let d = -plate.height; d < plate.width + plate.height; d += step) {
        const a = project(d, 0, thick + 0.01);
        const b = project(d + plate.height, plate.height, thick + 0.01);
        ctx.strokeStyle = 'rgba(255,255,255,0.045)';
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();

        const c = project(d + plate.height, 0, thick + 0.01);
        const e = project(d, plate.height, thick + 0.01);
        ctx.strokeStyle = 'rgba(0,0,0,0.16)';
        ctx.beginPath();
        ctx.moveTo(c.x, c.y);
        ctx.lineTo(e.x, e.y);
        ctx.stroke();
      }
    } else if (mat.id === 'teak-wood') {
      for (let y = 1.5; y < plate.height; y += 3.8) {
        const a = project(0, y, thick + 0.01);
        const b = project(plate.width, y, thick + 0.01);
        ctx.strokeStyle =
          Math.floor(y) % 2 === 0
            ? 'rgba(59, 32, 12, 0.24)'
            : 'rgba(216, 162, 106, 0.16)';
        ctx.lineWidth = Math.max(0.7, 1.15 * scale * 0.35);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    } else if (
      mat.id === 'brushed-aluminum' ||
      mat.id === 'brushed-brass' ||
      mat.id === 'black-anodized' ||
      mat.id === 'red-anodized' ||
      mat.id === 'blue-anodized'
    ) {
      for (let y = 1; y < plate.height; y += 2.6) {
        const a = project(0, y, thick + 0.01);
        const b = project(plate.width, y, thick + 0.01);
        ctx.strokeStyle =
          mat.id === 'black-anodized'
            ? 'rgba(255,255,255,0.035)'
            : mat.id === 'red-anodized' || mat.id === 'blue-anodized'
              ? 'rgba(255,255,255,0.08)'
              : 'rgba(255,255,255,0.14)';
        ctx.lineWidth = 0.7;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    }

    // Specular sheen across plate (sharper reflective band for gloss black anodized)
    const sheen = ctx.createLinearGradient(tl.x, tl.y, br.x, br.y);
    if (mat.id === 'gloss-black-anodized') {
      sheen.addColorStop(0, 'rgba(255,255,255,0.22)');
      sheen.addColorStop(0.28, 'rgba(255,255,255,0.02)');
      sheen.addColorStop(0.46, 'rgba(255,255,255,0.28)');
      sheen.addColorStop(0.54, 'rgba(255,255,255,0.03)');
      sheen.addColorStop(1, 'rgba(0,0,0,0.18)');
    } else {
      sheen.addColorStop(0, 'rgba(255,255,255,0.14)');
      sheen.addColorStop(0.45, 'rgba(255,255,255,0.0)');
      sheen.addColorStop(1, 'rgba(0,0,0,0.08)');
    }
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();

    // Chamfered plate edge highlight (enhanced when outer bevel chamfer pass is active)
    if (cam.chamferEnabled) {
      const cm = getChamferMetrics(plate, cam);
      const bw = Math.min(cm.bevelWidthMm, Math.min(plate.width, plate.height) / 6);
      if (bw > 0.05) {
        const innerOuter = roundedRectPoints(
          plate.width / 2,
          plate.height / 2,
          plate.width - bw * 2,
          plate.height - bw * 2,
          Math.max(0.5, plate.cornerRadius - bw),
          14
        );
        // Subtle light-catching bevel band between inner top ridge and dropped outer edge
        const bevelZ = Math.max(0, thick - Math.min(thick - 0.1, cm.depth));
        ctx.save();
        for (let i = 0; i < outer.length; i++) {
          const j = (i + 1) % outer.length;
          const a = project(innerOuter[i].x, innerOuter[i].y, thick + 0.02);
          const b = project(innerOuter[j].x, innerOuter[j].y, thick + 0.02);
          const c = project(outer[j].x, outer[j].y, bevelZ);
          const d = project(outer[i].x, outer[i].y, bevelZ);
          const nx = outer[j].y - outer[i].y;
          const ny = -(outer[j].x - outer[i].x);
          const nLen = Math.hypot(nx, ny) || 1;
          const lightDot = (-nx * 0.65 - ny * 0.75) / nLen;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.lineTo(c.x, c.y);
          ctx.lineTo(d.x, d.y);
          ctx.closePath();
          ctx.fillStyle =
            mat.id === 'black-anodized' ||
            mat.id === 'gloss-black-anodized' ||
            mat.id === 'red-anodized' ||
            mat.id === 'blue-anodized'
              ? lightDot > 0
                ? 'rgba(226, 232, 240, 0.85)'
                : 'rgba(148, 163, 184, 0.62)'
              : lightDot > 0
                ? 'rgba(255, 255, 255, 0.45)'
                : 'rgba(15, 23, 42, 0.28)';
          ctx.fill();
        }
        tracePoly(innerOuter, thick + 0.03, true);
        ctx.strokeStyle = 'rgba(255,255,255,0.45)';
        ctx.lineWidth = 0.8;
        ctx.stroke();
        ctx.restore();
      }
    }
    tracePoly(outer, thick, true);
    ctx.strokeStyle = mat.stroke;
    ctx.lineWidth = 1.25;
    ctx.stroke();

    // 4. Engraved border, title & switch labels on plate top face
    const engraveItems = getAllEngravingPolylines(plate, switches);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const baseEngWidth = Math.max(0.95, Math.min(2.6, scale * Math.max(0.32, cam.engraveToolDiameter * 0.78)));
    for (const item of engraveItems) {
      if (item.polyline.length < 2) continue;
      // Subtle recessed shadow line
      ctx.beginPath();
      item.polyline.forEach((p, i) => {
        const q = project(p.x, p.y, thick + 0.04);
        if (i === 0) ctx.moveTo(q.x + 0.4, q.y + 0.5);
        else ctx.lineTo(q.x + 0.4, q.y + 0.5);
      });
      ctx.strokeStyle = 'rgba(0,0,0,0.22)';
      ctx.lineWidth = baseEngWidth * 1.1;
      ctx.stroke();

      // Filled engraved pigment
      ctx.beginPath();
      item.polyline.forEach((p, i) => {
        const q = project(p.x, p.y, thick + 0.08);
        if (i === 0) ctx.moveTo(q.x, q.y);
        else ctx.lineTo(q.x, q.y);
      });
      ctx.strokeStyle = mat.engraveColor;
      ctx.lineWidth = baseEngWidth;
      ctx.stroke();
    }

    // 5. Draw realistic extruded prism helper for installed hardware
    const drawPrism = (
      pts: Point2D[],
      zBot: number,
      zTop: number,
      topFill: string | CanvasGradient,
      sideFill: string,
      topStroke?: string,
      strokeW = 0.8
    ) => {
      const quads = pts.map((a, i) => {
        const b = pts[(i + 1) % pts.length];
        const p1 = project(a.x, a.y, zTop);
        const p2 = project(b.x, b.y, zTop);
        const p3 = project(b.x, b.y, zBot);
        const p4 = project(a.x, a.y, zBot);
        const shade = 0.55 + 0.45 * Math.sin(Math.atan2(b.y - a.y, b.x - a.x) - cam3d.rotZ);
        return { pts: [p1, p2, p3, p4], z: (p1.z + p2.z + p3.z + p4.z) / 4, shade };
      });
      quads.sort((u, v) => v.z - u.z);
      for (const q of quads) {
        ctx.beginPath();
        ctx.moveTo(q.pts[0].x, q.pts[0].y);
        ctx.lineTo(q.pts[1].x, q.pts[1].y);
        ctx.lineTo(q.pts[2].x, q.pts[2].y);
        ctx.lineTo(q.pts[3].x, q.pts[3].y);
        ctx.closePath();
        ctx.fillStyle = sideFill;
        ctx.fill();
        ctx.fillStyle = `rgba(0,0,0,${(0.32 * (1 - q.shade)).toFixed(3)})`;
        ctx.fill();
      }
      tracePoly(pts, zTop, true);
      ctx.fillStyle = topFill;
      ctx.fill();
      if (topStroke) {
        ctx.strokeStyle = topStroke;
        ctx.lineWidth = strokeW;
        ctx.stroke();
      }
    };

    // Collect installed hardware & sort back-to-front by center depth
    type HardwareItem = { depth: number; draw: () => void };
    const hardware: HardwareItem[] = [];

    // 5a. Stainless 316 mounting screws (flush countersunk when enabled, raised pan head when off)
    const cskSpec = getMountingCountersinkSpec(plate, unit);
    const hasCsk = Boolean(plate.mountingCountersink);
    for (const m of getMountingHoles(plate)) {
      const zCenter = project(m.x, m.y, thick).z;
      hardware.push({
        depth: zCenter,
        draw: () => {
          const headDia = hasCsk
            ? cskSpec.diameterMm
            : plate.mountingHoleDiameter * 1.72;
          const screwHeight = hasCsk ? 0.14 : 1.35;
          const headPts = circlePoints(m.x, m.y, headDia, 28);
          const pC = project(m.x, m.y, thick + screwHeight);
          const pL = project(m.x - headDia / 2, m.y - headDia / 2, thick + screwHeight);
          const pR = project(m.x + headDia / 2, m.y + headDia / 2, thick + screwHeight);

          if (hasCsk) {
            // Subtle chamfered countersink pocket rim around flush screw head
            tracePoly(circlePoints(m.x, m.y, headDia * 1.07, 28), thick + 0.01, true);
            ctx.fillStyle = 'rgba(0,0,0,0.42)';
            ctx.fill();
            ctx.strokeStyle = 'rgba(255,255,255,0.22)';
            ctx.lineWidth = 0.65;
            ctx.stroke();
          } else {
            // Subtle contact shadow for raised pan-head screw
            tracePoly(circlePoints(m.x + 0.55, m.y + 0.75, headDia * 1.06, 24), thick + 0.02, true);
            ctx.fillStyle = 'rgba(0,0,0,0.36)';
            ctx.fill();
          }

          const grad = ctx.createLinearGradient(pL.x, pL.y, pR.x, pR.y);
          grad.addColorStop(0, '#f8fafc');
          grad.addColorStop(0.32, '#cbd5e1');
          grad.addColorStop(0.55, '#e2e8f0');
          grad.addColorStop(0.82, '#64748b');
          grad.addColorStop(1, '#94a3b8');

          drawPrism(headPts, thick, thick + screwHeight, grad, '#64748b', '#475569', 0.7);

          // Brushed concentric ring
          tracePoly(circlePoints(m.x, m.y, headDia * (hasCsk ? 0.8 : 0.72), 24), thick + screwHeight + 0.03, true);
          ctx.strokeStyle = 'rgba(255,255,255,0.45)';
          ctx.lineWidth = 0.6;
          ctx.stroke();

          // Phillips cross drive slot
          const arm = headDia * 0.3;
          const slotW = Math.max(1.2, headDia * 0.13 * scale * 0.62);
          ctx.strokeStyle = '#1e293b';
          ctx.lineWidth = slotW;
          ctx.lineCap = 'round';
          const hA = project(m.x - arm, m.y, thick + screwHeight + 0.05);
          const hB = project(m.x + arm, m.y, thick + screwHeight + 0.05);
          ctx.beginPath();
          ctx.moveTo(hA.x, hA.y);
          ctx.lineTo(hB.x, hB.y);
          ctx.stroke();

          const vA = project(m.x, m.y - arm, thick + screwHeight + 0.05);
          const vB = project(m.x, m.y + arm, thick + screwHeight + 0.05);
          ctx.beginPath();
          ctx.moveTo(vA.x, vA.y);
          ctx.lineTo(vB.x, vB.y);
          ctx.stroke();

          // Center recess dot
          ctx.beginPath();
          ctx.arc(pC.x, pC.y, slotW * 0.55, 0, Math.PI * 2);
          ctx.fillStyle = '#0f172a';
          ctx.fill();
        },
      });
    }

    // 5b. Installed switches & optional push-to-reset breaker boots
    for (const sw of switches) {
      const zCenter = project(sw.x, sw.y, thick).z;
      const isSelected = sw.id === selectedId;

      hardware.push({
        depth: zCenter,
        draw: () => {
          const installed = getSwitchInstalledBounds(sw);
          if (sw.shape === 'circle') {
            // Circular hardware outer bezel/flange driven by installed switch footprint
            const flangeDia = installed.w;
            const ringOuterDia = sw.diameter - 1.2;
            const capDia = sw.diameter * 0.66;

            // Shadow
            tracePoly(circlePoints(sw.x + 0.9, sw.y + 1.2, flangeDia * 1.03, 36), thick + 0.02, true);
            ctx.fillStyle = 'rgba(0,0,0,0.38)';
            ctx.fill();

            // Outer flange bezel
            const fL = project(sw.x - flangeDia / 2, sw.y - flangeDia / 2, thick + 2.4);
            const fR = project(sw.x + flangeDia / 2, sw.y + flangeDia / 2, thick + 2.4);
            const flangeGrad = ctx.createLinearGradient(fL.x, fL.y, fR.x, fR.y);
            if (sw.presetId === 'aux-28') {
              flangeGrad.addColorStop(0, '#334155');
              flangeGrad.addColorStop(0.45, '#1e293b');
              flangeGrad.addColorStop(1, '#0b1120');
            } else {
              flangeGrad.addColorStop(0, '#f8fafc');
              flangeGrad.addColorStop(0.28, '#94a3b8');
              flangeGrad.addColorStop(0.55, '#e2e8f0');
              flangeGrad.addColorStop(0.85, '#475569');
              flangeGrad.addColorStop(1, '#cbd5e1');
            }

            drawPrism(
              circlePoints(sw.x, sw.y, flangeDia, 36),
              thick,
              thick + 2.4,
              flangeGrad,
              sw.presetId === 'aux-28' ? '#090e17' : '#64748b',
              isSelected ? '#0284c7' : '#334155',
              isSelected ? 1.6 : 0.8
            );

            // Recessed dark collar groove
            tracePoly(circlePoints(sw.x, sw.y, ringOuterDia, 36), thick + 2.45, true);
            ctx.fillStyle = '#0f172a';
            ctx.fill();

            // Illuminated LED indicator halo ring
            const ledDia = (ringOuterDia + capDia) / 2;
            const ledThick = Math.max(1.2, ((ringOuterDia - capDia) / 2) * scale * 0.56);
            if (backlit) {
              ctx.save();
              tracePoly(circlePoints(sw.x, sw.y, ledDia, 36), thick + 2.52, true);
              ctx.strokeStyle = '#38bdf8';
              ctx.lineWidth = ledThick * 1.9;
              ctx.globalAlpha = 0.35;
              ctx.stroke();
              ctx.restore();
            }
            tracePoly(circlePoints(sw.x, sw.y, ledDia, 36), thick + 2.55, true);
            ctx.strokeStyle = backlit ? '#7dd3fc' : '#64748b';
            ctx.lineWidth = ledThick;
            ctx.stroke();

            // Brushed stainless actuator cap / inner face
            const cL = project(sw.x - capDia / 2, sw.y - capDia / 2, thick + 3.6);
            const cR = project(sw.x + capDia / 2, sw.y + capDia / 2, thick + 3.6);
            const capGrad = ctx.createLinearGradient(cL.x, cL.y, cR.x, cR.y);
            if (sw.presetId === 'aux-28') {
              capGrad.addColorStop(0, '#1e293b');
              capGrad.addColorStop(0.55, '#0f172a');
              capGrad.addColorStop(1, '#334155');
            } else {
              capGrad.addColorStop(0, '#cbd5e1');
              capGrad.addColorStop(0.45, '#f8fafc');
              capGrad.addColorStop(1, '#64748b');
            }

            drawPrism(
              circlePoints(sw.x, sw.y, capDia, 32),
              thick + 2.4,
              thick + 3.5,
              capGrad,
              '#475569',
              '#334155',
              0.7
            );
          } else {
            // Marine rocker switch assembly sized to exact installed bezel footprint
            const { w, h } = getSwitchCutoutBounds(sw);
            const rotated = sw.rotation === 90;
            const bezelW = installed.w;
            const bezelH = installed.h;
            const bezelPts = roundedRectPoints(sw.x, sw.y, bezelW, bezelH, installed.r, 6);

            // Soft drop shadow cast by switch housing onto plate
            tracePoly(
              roundedRectPoints(sw.x + 1.1, sw.y + 1.4, bezelW * 1.02, bezelH * 1.02, installed.r + 0.2, 6),
              thick + 0.02,
              true
            );
            ctx.fillStyle = 'rgba(0,0,0,0.42)';
            ctx.fill();

            // Outer matte black polymer bezel housing
            const bTL = project(sw.x - bezelW / 2, sw.y - bezelH / 2, thick + 3.2);
            const bBR = project(sw.x + bezelW / 2, sw.y + bezelH / 2, thick + 3.2);
            const bezelGrad = ctx.createLinearGradient(bTL.x, bTL.y, bBR.x, bBR.y);
            bezelGrad.addColorStop(0, '#334155');
            bezelGrad.addColorStop(0.35, '#1e293b');
            bezelGrad.addColorStop(1, '#0b1120');

            drawPrism(
              bezelPts,
              thick,
              thick + 3.2,
              bezelGrad,
              '#090e17',
              isSelected ? '#0284c7' : '#3f4b5e',
              isSelected ? 1.8 : 0.9
            );

            // Recessed bezel inner moat (safely inset inside each preset's bezel)
            const endMoat = Math.min(2.2, Math.max(0.4, (rotated ? installed.overhangX : installed.overhangY) * 0.52));
            const sideMoat = Math.min(0.4, Math.max(0.15, (rotated ? installed.overhangY : installed.overhangX) * 0.3));
            const moatW = w + (rotated ? endMoat * 2 : sideMoat * 2);
            const moatH = h + (rotated ? sideMoat * 2 : endMoat * 2);
            tracePoly(roundedRectPoints(sw.x, sw.y, moatW, moatH, 1.2, 5), thick + 3.24, true);
            ctx.fillStyle = '#020617';
            ctx.fill();

            // Contoured rocker actuator paddle (always fits inside the moat)
            const padW = Math.min(moatW - 0.8, w - (rotated ? -Math.min(2.2, endMoat * 1.1) : 1.0));
            const padH = Math.min(moatH - 0.8, h - (rotated ? 1.0 : -Math.min(2.2, endMoat * 1.1)));
            const padPts = roundedRectPoints(sw.x, sw.y, padW, padH, 1.6, 6);
            const pTL = project(sw.x - padW / 2, sw.y - padH / 2, thick + 6.4);
            const pBR = project(sw.x + padW / 2, sw.y + padH / 2, thick + 6.4);
            const padGrad = ctx.createLinearGradient(pTL.x, pTL.y, pBR.x, pBR.y);
            padGrad.addColorStop(0, '#475569');
            padGrad.addColorStop(0.28, '#1e293b');
            padGrad.addColorStop(0.55, '#0f172a');
            padGrad.addColorStop(0.84, '#1e293b');
            padGrad.addColorStop(1, '#334155');

            drawPrism(padPts, thick + 3.2, thick + 6.2, padGrad, '#090e17', '#475569', 0.7);

            // Rocker center pivot highlight crease
            const midA = rotated
              ? project(sw.x, sw.y - padH * 0.44, thick + 6.32)
              : project(sw.x - padW * 0.44, sw.y, thick + 6.32);
            const midB = rotated
              ? project(sw.x, sw.y + padH * 0.44, thick + 6.32)
              : project(sw.x + padW * 0.44, sw.y, thick + 6.32);
            ctx.strokeStyle = 'rgba(255,255,255,0.08)';
            ctx.lineWidth = 1.0;
            ctx.beginPath();
            ctx.moveTo(midA.x, midA.y);
            ctx.lineTo(midB.x, midB.y);
            ctx.stroke();

            // Upper & lower tactile ribs + translucent lens windows
            const mainLen = rotated ? padW : padH;
            const crossLen = rotated ? padH : padW;
            const lensW = crossLen * 0.56;
            const lensH = Math.max(2.0, mainLen * 0.085);
            const lensOff = mainLen * 0.28;

            const makeLocalRect = (along: number, rw: number, rh: number) =>
              rotated
                ? roundedRectPoints(sw.x + along, sw.y, rh, rw, 0.7, 3)
                : roundedRectPoints(sw.x, sw.y + along, rw, rh, 0.7, 3);

            // Upper backlit lens (function bar - crisp marine sky blue)
            const topLens = makeLocalRect(-lensOff, lensW, lensH);
            if (backlit) {
              ctx.save();
              tracePoly(topLens, thick + 6.28, true);
              ctx.shadowColor = '#38bdf8';
              ctx.shadowBlur = Math.max(6, 12 * cam3d.zoom);
              ctx.fillStyle = '#38bdf8';
              ctx.fill();
              ctx.restore();
            }
            tracePoly(topLens, thick + 6.35, true);
            ctx.fillStyle = backlit ? '#bae6fd' : '#334155';
            ctx.fill();
            ctx.strokeStyle = backlit ? '#0ea5e9' : '#1e293b';
            ctx.lineWidth = 0.6;
            ctx.stroke();

            // Lower indicator slit (ON pilot bar - soft red/amber when backlit)
            const botLens = makeLocalRect(lensOff * 1.12, lensW * 0.62, Math.max(1.5, lensH * 0.62));
            if (backlit) {
              ctx.save();
              tracePoly(botLens, thick + 6.28, true);
              ctx.shadowColor = '#ef4444';
              ctx.shadowBlur = Math.max(4, 9 * cam3d.zoom);
              ctx.fillStyle = '#ef4444';
              ctx.fill();
              ctx.restore();
            }
            tracePoly(botLens, thick + 6.35, true);
            ctx.fillStyle = backlit ? '#fca5a5' : '#450a0a';
            ctx.fill();

            // Tactile molded grip ribs on top & bottom edges of actuator
            for (const dir of [-1, 1]) {
              for (const rOff of [0.39, 0.43]) {
                const along = dir * mainLen * rOff;
                const ribLen = crossLen * 0.34;
                const a = rotated
                  ? project(sw.x + along, sw.y - ribLen, thick + 6.36)
                  : project(sw.x - ribLen, sw.y + along, thick + 6.36);
                const b = rotated
                  ? project(sw.x + along, sw.y + ribLen, thick + 6.36)
                  : project(sw.x + ribLen, sw.y + along, thick + 6.36);
                ctx.strokeStyle = 'rgba(255,255,255,0.16)';
                ctx.lineWidth = Math.max(0.7, scale * 0.28);
                ctx.beginPath();
                ctx.moveTo(a.x, a.y);
                ctx.lineTo(b.x, b.y);
                ctx.stroke();
              }
            }
          }
        },
      });

      // 5c. Installed Push-to-Reset Marine Circuit Breaker Waterproof Silicone Boot
      const br = getBreakerHole(sw);
      if (br) {
        hardware.push({
          depth: project(br.x, br.y, thick).z,
          draw: () => {
            const hexPts: Point2D[] = [];
            const hexR = br.capDiameter / 2;
            for (let i = 0; i < 6; i++) {
              const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
              hexPts.push({ x: br.x + Math.cos(a) * hexR, y: br.y + Math.sin(a) * hexR });
            }

            // Boot shadow on panel
            tracePoly(circlePoints(br.x + 0.8, br.y + 1.1, br.capDiameter * 1.04, 28), thick + 0.02, true);
            ctx.fillStyle = 'rgba(0,0,0,0.40)';
            ctx.fill();

            // Molded rubber hex nut flange base
            const hL = project(br.x - hexR, br.y - hexR, thick + 2.8);
            const hR = project(br.x + hexR, br.y + hexR, thick + 2.8);
            const hexGrad = ctx.createLinearGradient(hL.x, hL.y, hR.x, hR.y);
            hexGrad.addColorStop(0, '#334155');
            hexGrad.addColorStop(0.45, '#1e293b');
            hexGrad.addColorStop(1, '#0b0f19');
            drawPrism(
              hexPts,
              thick,
              thick + 2.8,
              hexGrad,
              '#0a0e17',
              isSelected ? '#0284c7' : '#3f4b5e',
              isSelected ? 1.5 : 0.75
            );

            // Mid collar ridge
            const midDia = br.capDiameter * 0.74;
            drawPrism(
              circlePoints(br.x, br.y, midDia, 28),
              thick + 2.8,
              thick + 5.2,
              '#1e293b',
              '#0f172a',
              '#334155',
              0.65
            );

            // Domed push-to-reset silicone button cap with specular highlight
            const domeDia = br.capDiameter * 0.62;
            const dC = project(br.x - domeDia * 0.14, br.y - domeDia * 0.14, thick + 6.6);
            const dEdge = project(br.x + domeDia / 2, br.y, thick + 6.6);
            const dRad = Math.max(2, Math.hypot(dEdge.x - dC.x, dEdge.y - dC.y));
            const domeGrad = ctx.createRadialGradient(dC.x, dC.y, dRad * 0.08, dC.x, dC.y, dRad * 1.15);
            domeGrad.addColorStop(0, '#64748b');
            domeGrad.addColorStop(0.32, '#1e293b');
            domeGrad.addColorStop(0.85, '#090d16');
            domeGrad.addColorStop(1, '#020617');
            drawPrism(
              circlePoints(br.x, br.y, domeDia, 28),
              thick + 5.0,
              thick + 6.6,
              domeGrad,
              '#020617',
              'rgba(255,255,255,0.14)',
              0.6
            );

            // Tiny molded white/silver "PRESS" dot in center of cap
            const dotP = project(br.x, br.y, thick + 6.65);
            ctx.beginPath();
            ctx.arc(dotP.x, dotP.y, Math.max(1.2, domeDia * 0.09 * scale * 0.5), 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(226,232,240,0.22)';
            ctx.fill();
          },
        });
      }
    }

    hardware.sort((a, b) => b.depth - a.depth);
    for (const item of hardware) item.draw();
  }, [backlit, cam.chamferAngle, cam.chamferDepth, cam.chamferEnabled, cam.chamferTipDiameter, cam.chamferToolDiameter, cam.engraveToolDiameter, cam3d, plate, selectedId, size, switches]);

  useEffect(() => {
    drawScene();
  }, [drawScene]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    dragRef.current = {
      x: e.clientX,
      y: e.clientY,
      rx: cam3d.rotX,
      rz: cam3d.rotZ,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (Math.hypot(dx, dy) > 3) d.moved = true;
    setCam3d((prev) => ({
      ...prev,
      rotZ: d.rz + dx * 0.008,
      rotX: Math.max(-0.25, Math.min(1.48, d.rx + dy * 0.008)),
    }));
  };

  const handlePointerUp = () => {
    if (dragRef.current && !dragRef.current.moved) {
      onSelectSwitch(null);
    }
    dragRef.current = null;
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    setCam3d((prev) => ({
      ...prev,
      zoom: Math.max(0.55, Math.min(2.6, prev.zoom * (e.deltaY < 0 ? 1.1 : 0.91))),
    }));
  };

  const breakerCount = switches.filter((s) => s.breakerEnabled).length;
  const mountCount = getMountingHoles(plate).length;

  return (
    <div
      ref={containerRef}
      className="flex-1 min-w-0 min-h-0 relative overflow-hidden bg-[#dce4ee]"
    >
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onWheel={handleWheel}
        className="w-full h-full block cursor-grab active:cursor-grabbing"
      />

      {/* Top status badge */}
      <div className="absolute top-3 left-3 px-2.5 py-1.5 rounded-md bg-white/90 backdrop-blur-xs border border-slate-200/80 shadow-xs text-[11px] font-mono tabular-nums text-slate-700 pointer-events-none">
        {formatDim(plate.width, unit)} × {formatDim(plate.height, unit)} ×{' '}
        {formatDim(plate.thickness, unit)} · {switches.length} switch
        {switches.length === 1 ? '' : 'es'}
        {breakerCount > 0 ? ` · ${breakerCount} breaker${breakerCount === 1 ? '' : 's'}` : ''}
        {mountCount > 0 ? ` · ${mountCount} screws` : ''}
      </div>

      {/* Bottom centered camera & lighting toolbar */}
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-1 px-2 py-1.5 rounded-lg bg-white/95 backdrop-blur-xs border border-slate-200 shadow-sm">
        <button
          type="button"
          onClick={() => setCam3d(FRONT_VIEW)}
          title="Center view horizontal and normal to screen"
          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors cursor-pointer"
        >
          <Maximize2 className="w-3.5 h-3.5" />
          Front View
        </button>
        <button
          type="button"
          onClick={() => setCam3d(ISO_VIEW)}
          title="3/4 perspective rendering"
          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors cursor-pointer"
        >
          <Box className="w-3.5 h-3.5" />
          3/4 View
        </button>
        <span className="w-px h-4 bg-slate-200 mx-0.5" />
        <button
          type="button"
          onClick={() => setBacklit((b) => !b)}
          title="Toggle switch LED backlight preview"
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
            backlit
              ? 'bg-sky-50 text-sky-800 border border-sky-200'
              : 'text-slate-700 hover:text-slate-900 hover:bg-slate-100'
          }`}
        >
          <Lightbulb className="w-3.5 h-3.5" />
          LED Backlight
        </button>
        <span className="w-px h-4 bg-slate-200 mx-0.5" />
        <button
          type="button"
          onClick={() => setCam3d((p) => ({ ...p, zoom: Math.max(0.55, p.zoom * 0.85) }))}
          aria-label="Zoom out"
          className="p-1 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
        <span className="text-[11px] font-mono tabular-nums text-slate-500 w-10 text-center">
          {Math.round(cam3d.zoom * 100)}%
        </span>
        <button
          type="button"
          onClick={() => setCam3d((p) => ({ ...p, zoom: Math.min(2.6, p.zoom * 1.18) }))}
          aria-label="Zoom in"
          className="p-1 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
