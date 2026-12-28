import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Download,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { ViewMode } from '../types/panel';

interface TutorialModalProps {
  onClose: () => void;
  onJumpToView: (target: ViewMode | 'export' | 'templates') => void;
}

interface TutorialChapter {
  id: string;
  num: string;
  title: string;
  shortTitle: string;
  durationSec: number;
  narration: string;
  jumpLabel: string;
  jumpTarget: ViewMode | 'export' | 'templates';
  callout: string;
}

const CHAPTERS: TutorialChapter[] = [
  {
    id: 'setup',
    num: '01',
    title: 'Initial Setup & Units',
    shortTitle: 'Setup & Units',
    durationSec: 8,
    narration:
      'Start by selecting millimeters or inches in the left rail. Enter your plate width, height, and corner radius, then pick a standard fractional inch or metric acrylic thickness—or use Thickness Override for custom stock.',
    callout: 'Switch mm / in anytime — standard thicknesses & screw sizes update automatically.',
    jumpLabel: 'Open Plate Setup',
    jumpTarget: 'design',
  },
  {
    id: 'materials',
    num: '02',
    title: 'Stock Material Finishes',
    shortTitle: 'Materials',
    durationSec: 8,
    narration:
      'Choose your stock material from the grouped picker. All aluminum options—Brushed, Matte Black, Gloss Black, Red, and Blue anodized—are grouped together above plastics, composites, brass, and teak. Feeds and spindle RPM update automatically.',
    callout: 'Selecting any material loads tuned Makera Z1 engraving & cutting speeds.',
    jumpLabel: 'View Materials',
    jumpTarget: 'design',
  },
  {
    id: 'mounting',
    num: '03',
    title: 'Mounting Holes & Border',
    shortTitle: 'Mounting & Title',
    durationSec: 8,
    narration:
      'Select None, 4-hole, or 6-hole mounting patterns. Pick standard screw clearance holes—#6 through 1/4 inch, or M3 through M6 in metric—or enter a custom Hole Override diameter. Add an engraved perimeter border and optional top title.',
    callout: 'Standard ASME / ISO screw clearance presets keep hardware fit exact.',
    jumpLabel: 'Configure Mounting',
    jumpTarget: 'design',
  },
  {
    id: 'switches',
    num: '04',
    title: 'Adding & Aligning Switches',
    shortTitle: 'Switches & Layout',
    durationSec: 8,
    narration:
      'Add rectangular rockers like Carling Contura or circular pushbuttons, toggles, and 12V USB sockets. Drag cutouts with grid snapping, rotate rockers 90 degrees, and use the toolbar to distribute evenly or center the group.',
    callout: 'Smart alignment guides snap switches cleanly to plate center and siblings.',
    jumpLabel: 'Edit Layout',
    jumpTarget: 'design',
  },
  {
    id: 'labels',
    num: '05',
    title: 'Labels & Bezel Clearance',
    shortTitle: 'Labels & Fonts',
    durationSec: 9,
    narration:
      'Type engraved function text and optional sub-labels, pick a single-stroke CNC font, and toggle Bold. Gap from Hole stays editable while enforcing clearance outside each switch bezel. Match font, bold, and size across all switches without altering individual gaps.',
    callout: 'Installed bezel overhang prevents switches from covering engraved text.',
    jumpLabel: 'Inspect Labels',
    jumpTarget: 'design',
  },
  {
    id: 'breakers',
    num: '06',
    title: 'Push-to-Reset Breakers',
    shortTitle: 'Breaker Holes',
    durationSec: 8,
    narration:
      'Toggle on Push-to-Reset Breaker under any switch to add a mounting hole below the cutout. Customize the hole diameter and radial offset; the layout automatically clears the waterproof silicone cap and any below-hole engraved text.',
    callout: 'Silicone boot diameter + margin are reserved automatically.',
    jumpLabel: 'Add Breaker Hole',
    jumpTarget: 'design',
  },
  {
    id: 'blueprint',
    num: '07',
    title: 'Blueprint & 3D Rendering',
    shortTitle: 'Blueprint & 3D',
    durationSec: 9,
    narration:
      'Switch to Blueprint view to inspect overall dimensions, switch cutout sizes, and breaker hole callouts in your active unit—mm or inches—with dashed installed-bezel outlines. Then open Rendering to orbit the assembled panel with LED backlights on.',
    callout: 'Verify adjacent hardware spacing visually before cutting a single chip.',
    jumpLabel: 'Open Rendering',
    jumpTarget: 'rendering',
  },
  {
    id: 'toolpaths',
    num: '08',
    title: 'Toolpaths & Stock Setup',
    shortTitle: 'Toolpaths & G54',
    durationSec: 8,
    narration:
      'Open Toolpaths to review Op 1 engraving and Op 2 cutouts. Confirm your stock blank size, offset, and G54 Work Zero origin. Enable 4 holding tabs for perimeter cuts and press Play to simulate spindle motion inside the 200 by 200 millimeter Makera Z1 bed.',
    callout: 'Work zero is always referenced to the stock blank, not the finished panel.',
    jumpLabel: 'Open Toolpaths',
    jumpTarget: 'toolpaths',
  },
  {
    id: 'export',
    num: '09',
    title: 'Exporting for Makera Z1',
    shortTitle: 'Export CNC',
    durationSec: 9,
    narration:
      'Click Export CNC to download your combined .nc G-code file—formatted with native Smoothieware M5 spindle stop, safe Z retract, and M6 T1 and M6 T2 tool-change prompts—or export separate Op 1 and Op 2 files, plus MKS, SVG, DXF, and 3D CAD.',
    callout: 'Load T1 engraving bit first, then swap to T2 end mill when prompted by M6 T2.',
    jumpLabel: 'Open Export CNC',
    jumpTarget: 'export',
  },
];

const TOTAL_DURATION = CHAPTERS.reduce((sum, c) => sum + c.durationSec, 0);

function getChapterAtTime(t: number): { chapter: TutorialChapter; index: number; localT: number; progress: number } {
  let acc = 0;
  for (let i = 0; i < CHAPTERS.length; i++) {
    const ch = CHAPTERS[i];
    if (t < acc + ch.durationSec || i === CHAPTERS.length - 1) {
      const localT = Math.max(0, Math.min(ch.durationSec, t - acc));
      return { chapter: ch, index: i, localT, progress: localT / ch.durationSec };
    }
    acc += ch.durationSec;
  }
  return { chapter: CHAPTERS[0], index: 0, localT: 0, progress: 0 };
}

function getChapterStart(index: number): number {
  let acc = 0;
  for (let i = 0; i < index; i++) acc += CHAPTERS[i].durationSec;
  return acc;
}

function formatTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

function easeOutCubic(x: number): number {
  return 1 - Math.pow(1 - Math.max(0, Math.min(1, x)), 3);
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function drawCursor(ctx: CanvasRenderingContext2D, x: number, y: number, clicking = false) {
  ctx.save();
  ctx.translate(x, y);
  if (clicking) {
    ctx.beginPath();
    ctx.arc(0, 0, 14, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, 20);
  ctx.lineTo(5.5, 15.5);
  ctx.lineTo(9.5, 23);
  ctx.lineTo(12.5, 21.5);
  ctx.lineTo(8.5, 14);
  ctx.lineTo(15, 14);
  ctx.closePath();
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = '#0f172a';
  ctx.stroke();
  ctx.restore();
}

function drawTutorialFrame(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  timeSec: number
) {
  const { chapter, index, progress } = getChapterAtTime(timeSec);
  const p = progress;
  const e = easeOutCubic(Math.min(1, p * 2.2));

  // Studio background
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#0f172a');
  bg.addColorStop(1, '#1e293b');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Subtle blueprint grid behind workspace frame
  ctx.save();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.07)';
  ctx.lineWidth = 1;
  for (let gx = 0; gx < W; gx += 40) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, H);
    ctx.stroke();
  }
  for (let gy = 0; gy < H; gy += 40) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(W, gy);
    ctx.stroke();
  }
  ctx.restore();

  // Top app mockup bar
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(48, 44, W - 96, 42);
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(48, 85, W - 96, 1);

  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 14px system-ui, -apple-system, sans-serif';
  ctx.fillText('HelmMill Studio', 66, 70);

  const tabs = ['Design', 'Blueprint', 'Toolpaths', 'Templates', 'Rendering'];
  const activeTabIdx =
    chapter.id === 'blueprint'
      ? p < 0.5 ? 1 : 4
      : chapter.id === 'toolpaths'
        ? 2
        : 0;
  let tx = 290;
  tabs.forEach((lbl, i) => {
    const isAct = i === activeTabIdx;
    ctx.fillStyle = isAct ? '#0369a1' : '#64748b';
    ctx.font = `${isAct ? '600' : '500'} 12px system-ui, -apple-system, sans-serif`;
    ctx.fillText(lbl, tx, 69);
    if (isAct) {
      ctx.fillStyle = '#0369a1';
      ctx.fillRect(tx - 2, 83, ctx.measureText(lbl).width + 4, 2.5);
    }
    tx += 82;
  });

  // Export button in top bar
  roundRect(ctx, W - 156, 53, 94, 24, 5);
  ctx.fillStyle = chapter.id === 'export' ? '#0284c7' : '#0369a1';
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = '600 11px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Export CNC', W - 109, 69);
  ctx.textAlign = 'left';

  // Main simulated workspace window
  const wx = 48;
  const wy = 86;
  const ww = W - 96;
  const wh = H - 186;
  ctx.fillStyle = chapter.id === 'blueprint' && p < 0.5 ? '#f8fafc' : '#e9eef3';
  ctx.fillRect(wx, wy, ww, wh);

  // Inner workspace grid
  ctx.save();
  ctx.beginPath();
  ctx.rect(wx, wy, ww, wh);
  ctx.clip();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.28)';
  ctx.lineWidth = 0.7;
  for (let gx = wx; gx < wx + ww; gx += 28) {
    ctx.beginPath();
    ctx.moveTo(gx, wy);
    ctx.lineTo(gx, wy + wh);
    ctx.stroke();
  }
  for (let gy = wy; gy < wy + wh; gy += 28) {
    ctx.beginPath();
    ctx.moveTo(wx, gy);
    ctx.lineTo(wx + ww, gy);
    ctx.stroke();
  }
  ctx.restore();

  // Left & Right mock panels
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(wx, wy, 198, wh);
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(wx + 198, wy, 1, wh);

  // Scene-specific visuals
  const cx = wx + 198 + (ww - 198) / 2;
  const cy = wy + wh / 2 + 4;

  const drawPanelBase = (
    px: number,
    py: number,
    pw: number,
    ph: number,
    fill: string | CanvasGradient,
    stroke = '#0f172a',
    borderColor = '#e2e8f0'
  ) => {
    ctx.save();
    ctx.shadowColor = 'rgba(15, 23, 42, 0.22)';
    ctx.shadowBlur = 22;
    ctx.shadowOffsetY = 8;
    roundRect(ctx, px, py, pw, ph, 12);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.restore();
    roundRect(ctx, px, py, pw, ph, 12);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.6;
    ctx.stroke();

    if (borderColor) {
      roundRect(ctx, px + 8, py + 8, pw - 16, ph - 16, 7);
      ctx.strokeStyle = borderColor;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  };

  if (chapter.id === 'setup') {
    // Left rail unit toggle & plate size fields
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.fillText('Panel Setup', wx + 16, wy + 28);

    const isInch = p > 0.45;
    roundRect(ctx, wx + 16, wy + 40, 166, 26, 5);
    ctx.fillStyle = '#f1f5f9';
    ctx.fill();
    roundRect(ctx, isInch ? wx + 100 : wx + 18, wy + 42, 80, 22, 4);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.font = '600 11px system-ui, sans-serif';
    ctx.fillStyle = !isInch ? '#0369a1' : '#64748b';
    ctx.fillText('mm', wx + 48, wy + 57);
    ctx.fillStyle = isInch ? '#0369a1' : '#64748b';
    ctx.fillText('in', wx + 135, wy + 57);

    const fields = isInch
      ? [
          ['Width (in)', '7.480'],
          ['Height (in)', '4.961'],
          ['Thickness (in)', '1/8" (0.125")'],
          ['Thickness Override', '0.125'],
        ]
      : [
          ['Width (mm)', '190.0'],
          ['Height (mm)', '126.0'],
          ['Thickness (mm)', '3 mm'],
          ['Thickness Override', '3.0'],
        ];
    fields.forEach(([k, v], i) => {
      const fy = wy + 84 + i * 50;
      ctx.fillStyle = '#64748b';
      ctx.font = '500 10px system-ui, sans-serif';
      ctx.fillText(k, wx + 16, fy);
      roundRect(ctx, wx + 16, fy + 6, 166, 28, 4);
      ctx.fillStyle = i === 2 ? '#f0f9ff' : '#ffffff';
      ctx.fill();
      ctx.strokeStyle = i === 2 ? '#0284c7' : '#cbd5e1';
      ctx.lineWidth = i === 2 ? 1.5 : 1;
      ctx.stroke();
      ctx.fillStyle = '#0f172a';
      ctx.font = '500 11px ui-monospace, monospace';
      ctx.fillText(v, wx + 24, fy + 24);
    });

    const pw = 340 * (0.85 + 0.15 * e);
    const ph = 220 * (0.85 + 0.15 * e);
    drawPanelBase(cx - pw / 2, cy - ph / 2, pw, ph, '#1f242b', '#0f172a', 'rgba(241,245,249,0.5)');

    // Animated dimension callouts
    ctx.strokeStyle = '#0369a1';
    ctx.fillStyle = '#0369a1';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(cx - pw / 2, cy - ph / 2 - 18);
    ctx.lineTo(cx + pw / 2, cy - ph / 2 - 18);
    ctx.stroke();
    ctx.font = '600 12px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(isInch ? '7.480"' : '190.0 mm', cx, cy - ph / 2 - 26);
    ctx.save();
    ctx.translate(cx + pw / 2 + 24, cy);
    ctx.rotate(Math.PI / 2);
    ctx.fillText(isInch ? '4.961"' : '126.0 mm', 0, 0);
    ctx.restore();
    ctx.textAlign = 'left';

    drawCursor(ctx, wx + 135 - (1 - Math.min(1, p * 2)) * 60, wy + 53, p > 0.43 && p < 0.55);
  } else if (chapter.id === 'materials') {
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.fillText('Stock Material', wx + 16, wy + 28);

    const alu = [
      { n: 'Brushed Al', c1: '#CBD2D9', c2: '#E4E7EB', w: '#64748B', eng: '#1E293B', rpm: '12,000 RPM · 500 mm/min' },
      { n: 'Matte Black', c1: '#1C1F24', c2: '#282C33', w: '#94A3B8', eng: '#E2E8F0', rpm: '12,000 RPM · 500 mm/min' },
      { n: 'Gloss Black', c1: '#0B0D11', c2: '#2D3440', w: '#94A3B8', eng: '#F1F5F9', gloss: true, rpm: '12,000 RPM · 500 mm/min' },
      { n: 'Red Al', c1: '#8F1D24', c2: '#C2313A', w: '#94A3B8', eng: '#F8FAFC', rpm: '12,000 RPM · 500 mm/min' },
      { n: 'Blue Al', c1: '#163F73', c2: '#2563A8', w: '#94A3B8', eng: '#F8FAFC', rpm: '12,000 RPM · 500 mm/min' },
    ];
    const selIdx = Math.min(alu.length - 1, Math.floor(p * alu.length));
    const mat = alu[selIdx];

    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 9px system-ui, sans-serif';
    ctx.fillText('ALUMINUM', wx + 16, wy + 52);
    alu.forEach((m, i) => {
      const col = i % 3;
      const row = Math.floor(i / 3);
      const bx = wx + 16 + col * 57;
      const by = wy + 60 + row * 50;
      roundRect(ctx, bx, by, 52, 42, 4);
      ctx.fillStyle = i === selIdx ? '#f0f9ff' : '#ffffff';
      ctx.fill();
      ctx.strokeStyle = i === selIdx ? '#0284c7' : '#cbd5e1';
      ctx.lineWidth = i === selIdx ? 1.8 : 1;
      ctx.stroke();

      const swG = ctx.createLinearGradient(bx + 5, by + 5, bx + 47, by + 25);
      if (m.gloss) {
        swG.addColorStop(0, '#090b0f');
        swG.addColorStop(0.42, '#090b0f');
        swG.addColorStop(0.5, '#cbd5e1');
        swG.addColorStop(0.58, '#090b0f');
        swG.addColorStop(1, '#1e293b');
      } else {
        swG.addColorStop(0, m.c1);
        swG.addColorStop(1, m.c2);
      }
      roundRect(ctx, bx + 5, by + 5, 42, 19, 2);
      ctx.fillStyle = swG;
      ctx.fill();

      ctx.fillStyle = '#334155';
      ctx.font = '500 7.8px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(m.n, bx + 26, by + 35);
      ctx.textAlign = 'left';
    });

    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 9px system-ui, sans-serif';
    ctx.fillText('OTHER FINISHES', wx + 16, wy + 182);
    const others = [
      ['#1F242B', 'Acrylic'],
      ['#16324F', 'Navy Lam'],
      ['#F1F5F9', 'HDPE'],
      ['#23262B', 'Carbon'],
      ['#C9A44C', 'Brass'],
      ['#8C5A32', 'Teak'],
    ];
    others.forEach(([c, n], i) => {
      const col = i % 3;
      const row = Math.floor(i / 3);
      const bx = wx + 16 + col * 57;
      const by = wy + 190 + row * 44;
      roundRect(ctx, bx, by, 52, 36, 4);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1;
      ctx.stroke();
      roundRect(ctx, bx + 5, by + 5, 42, 14, 2);
      ctx.fillStyle = c;
      ctx.fill();
      ctx.fillStyle = '#475569';
      ctx.font = '500 8px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(n, bx + 26, by + 30);
      ctx.textAlign = 'left';
    });

    const pw = 350;
    const ph = 215;
    const pg = ctx.createLinearGradient(cx - pw / 2, cy - ph / 2, cx + pw / 2, cy + ph / 2);
    if (mat.gloss) {
      pg.addColorStop(0, '#090b0f');
      pg.addColorStop(0.35, '#1e242e');
      pg.addColorStop(0.49, '#64748b');
      pg.addColorStop(0.55, '#0b0d11');
      pg.addColorStop(1, '#1e242e');
    } else {
      pg.addColorStop(0, mat.c2);
      pg.addColorStop(1, mat.c1);
    }
    drawPanelBase(cx - pw / 2, cy - ph / 2, pw, ph, pg, mat.w, mat.eng);
    ctx.fillStyle = mat.eng;
    ctx.font = 'bold 16px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(mat.n.toUpperCase(), cx, cy - 6);
    ctx.font = '500 11px ui-monospace, monospace';
    ctx.fillText(mat.rpm, cx, cy + 20);
    ctx.textAlign = 'left';
  } else if (chapter.id === 'mounting') {
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.fillText('Mounting & Border', wx + 16, wy + 28);

    const isSix = p > 0.45;
    const patBtns = ['None', '4 Holes', '6 Holes'];
    patBtns.forEach((lbl, i) => {
      const act = (i === 1 && !isSix) || (i === 2 && isSix);
      roundRect(ctx, wx + 16 + i * 56, wy + 44, 52, 24, 4);
      ctx.fillStyle = act ? '#0369a1' : '#f1f5f9';
      ctx.fill();
      ctx.fillStyle = act ? '#fff' : '#475569';
      ctx.font = '600 10px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(lbl, wx + 42 + i * 56, wy + 60);
    });
    ctx.textAlign = 'left';

    ctx.fillStyle = '#64748b';
    ctx.font = '500 10px system-ui, sans-serif';
    ctx.fillText('Screw Clearance Preset', wx + 16, wy + 96);
    roundRect(ctx, wx + 16, wy + 102, 166, 28, 4);
    ctx.fillStyle = '#f0f9ff';
    ctx.fill();
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fillStyle = '#0f172a';
    ctx.font = '500 11px ui-monospace, monospace';
    ctx.fillText(isSix ? '#10 (0.201")' : 'M4 (4.5 mm)', wx + 24, wy + 120);

    ctx.fillStyle = '#64748b';
    ctx.font = '500 10px system-ui, sans-serif';
    ctx.fillText('Optional Top Title', wx + 16, wy + 154);
    roundRect(ctx, wx + 16, wy + 160, 166, 28, 4);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#0f172a';
    ctx.font = '600 11px ui-monospace, monospace';
    ctx.fillText('HELM POWER', wx + 24, wy + 178);

    const pw = 360;
    const ph = 225;
    drawPanelBase(cx - pw / 2, cy - ph / 2, pw, ph, '#1f242b', '#0f172a', 'rgba(241,245,249,0.75)');

    // Top engraved title
    ctx.fillStyle = '#f1f5f9';
    ctx.font = '600 13px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('HELM POWER', cx, cy - ph / 2 + 28);
    ctx.textAlign = 'left';

    const holes = [
      [cx - pw / 2 + 18, cy - ph / 2 + 18],
      [cx + pw / 2 - 18, cy - ph / 2 + 18],
      [cx + pw / 2 - 18, cy + ph / 2 - 18],
      [cx - pw / 2 + 18, cy + ph / 2 - 18],
    ];
    if (isSix) {
      holes.push([cx, cy - ph / 2 + 18], [cx, cy + ph / 2 - 18]);
    }
    holes.forEach(([hx, hy]) => {
      ctx.beginPath();
      ctx.arc(hx, hy, 11, 0, Math.PI * 2);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(hx, hy, 6.5, 0, Math.PI * 2);
      ctx.fillStyle = '#e2e8f0';
      ctx.fill();
    });
  } else if (chapter.id === 'switches') {
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.fillText('Add Cutouts', wx + 16, wy + 28);
    ['+ Rocker Switch', '+ Circular Button'].forEach((lbl, i) => {
      roundRect(ctx, wx + 16, wy + 44 + i * 36, 166, 28, 5);
      ctx.fillStyle = '#f8fafc';
      ctx.fill();
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#0f172a';
      ctx.font = '600 11px system-ui, sans-serif';
      ctx.fillText(lbl, wx + 28, wy + 62 + i * 36);
    });

    const pw = 390;
    const ph = 225;
    drawPanelBase(cx - pw / 2, cy - ph / 2, pw, ph, '#1f242b', '#0f172a', 'rgba(241,245,249,0.55)');

    // Smart alignment guide
    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(cx - pw / 2 + 12, cy - 30);
    ctx.lineTo(cx + pw / 2 - 12, cy - 30);
    ctx.stroke();
    ctx.restore();

    const labels = ['NAV LTS', 'ANCHOR', 'BILGE', 'LIVEWELL'];
    labels.forEach((lbl, i) => {
      const targetX = cx - 129 + i * 86;
      const sx = i === 3 ? targetX + (1 - e) * 28 : targetX;
      const sy = cy - 30;
      roundRect(ctx, sx - 21, sy - 36, 42, 72, 3);
      ctx.fillStyle = '#e2e8f0';
      ctx.fill();
      if (i === 3) {
        roundRect(ctx, sx - 28, sy - 44, 56, 108, 4);
        ctx.fillStyle = 'rgba(2,132,199,0.16)';
        ctx.fill();
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      ctx.fillStyle = '#f1f5f9';
      ctx.font = '600 9.5px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(lbl, sx, sy + 56);
    });

    // Circular row
    [
      ['HORN', 19],
      ['COURTESY', 19],
      ['12V USB', 28],
    ].forEach(([lbl, rad], i) => {
      const bx = cx - 90 + i * 90;
      const by = cy + 62;
      ctx.beginPath();
      ctx.arc(bx, by, Number(rad), 0, Math.PI * 2);
      ctx.fillStyle = '#e2e8f0';
      ctx.fill();
      ctx.fillStyle = '#f1f5f9';
      ctx.font = '600 9px ui-monospace, monospace';
      ctx.fillText(String(lbl), bx, by + Number(rad) + 14);
    });
    ctx.textAlign = 'left';

    drawCursor(ctx, cx + 129 + (1 - e) * 28 + 10, cy - 22, true);
  } else if (chapter.id === 'labels') {
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.fillText('Engraved Label', wx + 16, wy + 28);

    const rows = [
      ['Function Text', 'NAV LTS'],
      ['Text Font', 'Marine Block'],
      ['Gap from Hole (mm)', p > 0.4 ? '8.0  (min 8.0)' : '4.5  (covered!)'],
    ];
    rows.forEach(([k, v], i) => {
      const fy = wy + 46 + i * 52;
      ctx.fillStyle = '#64748b';
      ctx.font = '500 10px system-ui, sans-serif';
      ctx.fillText(k, wx + 16, fy);
      roundRect(ctx, wx + 16, fy + 6, 166, 28, 4);
      ctx.fillStyle = i === 2 && p > 0.4 ? '#ecfdf5' : i === 2 ? '#fef2f2' : '#ffffff';
      ctx.fill();
      ctx.strokeStyle = i === 2 && p > 0.4 ? '#10b981' : i === 2 ? '#ef4444' : '#cbd5e1';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.fillStyle = '#0f172a';
      ctx.font = '600 10.5px ui-monospace, monospace';
      ctx.fillText(v, wx + 24, fy + 24);
    });

    roundRect(ctx, wx + 16, wy + 210, 166, 30, 5);
    ctx.fillStyle = '#f0f9ff';
    ctx.fill();
    ctx.strokeStyle = '#7dd3fc';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#0369a1';
    ctx.font = '600 9.5px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Match font, bold & size', wx + 99, wy + 229);
    ctx.textAlign = 'left';

    // Close-up Contura rocker showing bezel vs label shift
    const pw = 320;
    const ph = 240;
    drawPanelBase(cx - pw / 2, cy - ph / 2, pw, ph, '#1f242b', '#0f172a', 'rgba(241,245,249,0.5)');

    const shift = easeOutCubic(Math.min(1, Math.max(0, (p - 0.25) * 2.5)));
    const labelY = cy + 68 + shift * 20;

    // Bezel outline (semi-translucent switch overlay)
    roundRect(ctx, cx - 44, cy - 78, 88, 152, 8);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.fill();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([5, 4]);
    ctx.stroke();
    ctx.setLineDash([]);

    // Rocker body
    roundRect(ctx, cx - 32, cy - 58, 64, 112, 6);
    ctx.fillStyle = '#1e293b';
    ctx.fill();
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 1;
    ctx.stroke();
    // Blue LED lens
    roundRect(ctx, cx - 18, cy - 42, 36, 9, 3);
    ctx.fillStyle = '#38bdf8';
    ctx.fill();

    // Engraved label shifting clear below bezel
    ctx.fillStyle = shift > 0.5 ? '#f8fafc' : '#fca5a5';
    ctx.font = 'bold 16px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('NAV LTS', cx, labelY);
    ctx.font = '600 11px ui-monospace, monospace';
    ctx.fillText(shift > 0.5 ? 'CLEAR OF BEZEL ✓' : 'COVERED BY BEZEL!', cx, labelY + 20);
    ctx.textAlign = 'left';
  } else if (chapter.id === 'breakers') {
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.fillText('Push-to-Reset Breaker', wx + 16, wy + 28);

    const on = p > 0.25;
    roundRect(ctx, wx + 16, wy + 44, 40, 22, 11);
    ctx.fillStyle = on ? '#0369a1' : '#cbd5e1';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(on ? wx + 45 : wx + 27, wy + 55, 8, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.fillStyle = '#334155';
    ctx.font = '500 11px system-ui, sans-serif';
    ctx.fillText(on ? 'Enabled' : 'Disabled', wx + 66, wy + 59);

    if (on) {
      ctx.fillStyle = '#64748b';
      ctx.font = '500 10px system-ui, sans-serif';
      ctx.fillText('Radial Offset (mm)', wx + 16, wy + 98);
      roundRect(ctx, wx + 16, wy + 104, 166, 28, 4);
      ctx.fillStyle = '#f0f9ff';
      ctx.fill();
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.fillStyle = '#0f172a';
      ctx.font = '600 11px ui-monospace, monospace';
      ctx.fillText('47.5 mm (min safe)', wx + 24, wy + 122);
      ctx.fillStyle = '#64748b';
      ctx.font = '500 9.5px system-ui, sans-serif';
      ctx.fillText('Clears Ø16.5 mm cap + text', wx + 16, wy + 150);
    }

    const pw = 320;
    const ph = 248;
    drawPanelBase(cx - pw / 2, cy - ph / 2, pw, ph, '#1f242b', '#0f172a', 'rgba(241,245,249,0.5)');

    // Rocker
    roundRect(ctx, cx - 28, cy - 92, 56, 86, 4);
    ctx.fillStyle = '#e2e8f0';
    ctx.fill();
    // Label
    ctx.fillStyle = '#f1f5f9';
    ctx.font = 'bold 14px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText('BILGE', cx, cy + 16);
    ctx.font = '600 10px ui-monospace, monospace';
    ctx.fillText('15A', cx, cy + 31);

    if (on) {
      const by = cy + 74;
      // Dashed silicone cap ring
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.arc(cx, by, 26, 0, Math.PI * 2);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();
      // Actual drilled hole
      ctx.beginPath();
      ctx.arc(cx, by, 14, 0, Math.PI * 2);
      ctx.fillStyle = '#e2e8f0';
      ctx.fill();
      // Clearance callout
      ctx.fillStyle = '#7dd3fc';
      ctx.font = '600 9.5px ui-monospace, monospace';
      ctx.fillText('Ø10 hole · Ø16.5 silicone cap', cx, by + 40);
    }
    ctx.textAlign = 'left';
  } else if (chapter.id === 'blueprint') {
    const showRender = p >= 0.5;
    if (!showRender) {
      // Blueprint mode
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 12px system-ui, sans-serif';
      ctx.fillText('Blueprint View', wx + 16, wy + 28);
      ctx.fillStyle = '#475569';
      ctx.font = '500 10px system-ui, sans-serif';
      ctx.fillText('• Dimensions follow mm / in', wx + 16, wy + 58);
      ctx.fillText('• Dashed bezel outlines', wx + 16, wy + 78);
      ctx.fillText('• Breaker hole & cap Ø', wx + 16, wy + 98);

      const pw = 360;
      const ph = 215;
      drawPanelBase(cx - pw / 2, cy - ph / 2, pw, ph, '#ffffff', '#0f172a', '#0284c7');
      const labels = [
        ['0.831"', '×1.449"'],
        ['0.831"', '×1.449"'],
        ['0.831"', '×1.449"'],
      ];
      labels.forEach(([wTxt, hTxt], i) => {
        const sx = cx - 96 + i * 96;
        const sy = cy - 10;
        // Dashed bezel
        ctx.save();
        ctx.setLineDash([4, 3]);
        roundRect(ctx, sx - 28, sy - 50, 56, 100, 4);
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.restore();
        // Cutout
        roundRect(ctx, sx - 24, sy - 38, 48, 76, 3);
        ctx.fillStyle = '#f1f5f9';
        ctx.fill();
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        ctx.fillStyle = '#334155';
        ctx.font = '600 9.5px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(wTxt, sx, sy - 4);
        ctx.fillText(hTxt, sx, sy + 9);
      });
      ctx.fillStyle = '#0369a1';
      ctx.font = '600 11px ui-monospace, monospace';
      ctx.fillText('7.480" × 4.961"', cx, cy - ph / 2 - 14);
      ctx.textAlign = 'left';
    } else {
      // 3D Rendering mode with backlit switches
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 12px system-ui, sans-serif';
      ctx.fillText('3D Rendering', wx + 16, wy + 28);
      ctx.fillStyle = '#475569';
      ctx.font = '500 10px system-ui, sans-serif';
      ctx.fillText('• Drag to orbit · Scroll zoom', wx + 16, wy + 58);
      ctx.fillText('• Front / 3/4 View presets', wx + 16, wy + 78);
      ctx.fillText('• LED Backlight toggle', wx + 16, wy + 98);

      ctx.save();
      ctx.translate(cx, cy);
      ctx.transform(1, -0.05, 0.14 * Math.sin(p * 4), 0.9, 0, 0);
      drawPanelBase(-190, -108, 380, 216, '#1c1f24', '#475569', 'rgba(241,245,249,0.55)');

      // Corner Phillips screws
      [
        [-170, -88],
        [170, -88],
        [170, 88],
        [-170, 88],
      ].forEach(([sx, sy]) => {
        ctx.beginPath();
        ctx.arc(sx, sy, 8, 0, Math.PI * 2);
        ctx.fillStyle = '#cbd5e1';
        ctx.fill();
        ctx.strokeStyle = '#1e293b';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(sx - 4, sy);
        ctx.lineTo(sx + 4, sy);
        ctx.moveTo(sx, sy - 4);
        ctx.lineTo(sx, sy + 4);
        ctx.stroke();
      });

      ['NAV LTS', 'ANCHOR', 'BILGE', 'LIVEWELL'].forEach((lbl, i) => {
        const sx = -126 + i * 84;
        // Bezel housing
        roundRect(ctx, sx - 25, -62, 50, 102, 5);
        ctx.fillStyle = '#0f172a';
        ctx.fill();
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        // Rocker actuator
        roundRect(ctx, sx - 20, -48, 40, 74, 4);
        ctx.fillStyle = '#1e293b';
        ctx.fill();
        // Glowing blue LED
        ctx.save();
        ctx.shadowColor = '#38bdf8';
        ctx.shadowBlur = 12;
        roundRect(ctx, sx - 11, -36, 22, 6, 2);
        ctx.fillStyle = '#bae6fd';
        ctx.fill();
        ctx.restore();
        // Red pilot slit
        ctx.save();
        ctx.shadowColor = '#ef4444';
        ctx.shadowBlur = 8;
        roundRect(ctx, sx - 7, 14, 14, 4, 1.5);
        ctx.fillStyle = '#fca5a5';
        ctx.fill();
        ctx.restore();

        // Crisp label clearly below bezel!
        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 10px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(lbl, sx, 60);
      });
      ctx.restore();
      ctx.textAlign = 'left';
    }
  } else if (chapter.id === 'toolpaths') {
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.fillText('Toolpaths & Stock', wx + 16, wy + 28);
    ctx.fillStyle = '#d97706';
    ctx.font = '600 10px ui-monospace, monospace';
    ctx.fillText('● Op 1 Engraving (T1)', wx + 16, wy + 58);
    ctx.fillStyle = '#0284c7';
    ctx.fillText('● Op 2 Cutouts (T2)', wx + 16, wy + 78);
    ctx.fillStyle = '#059669';
    ctx.fillText('● Mounting Holes (T2)', wx + 16, wy + 98);
    ctx.fillStyle = '#dc2626';
    ctx.fillText('● Perimeter + 4 Tabs', wx + 16, wy + 118);

    ctx.fillStyle = '#475569';
    ctx.font = '500 10px system-ui, sans-serif';
    ctx.fillText('Work Zero: G54 Stock', wx + 16, wy + 156);
    ctx.fillText('Bed: 200 × 200 mm (Z1)', wx + 16, wy + 176);

    // Makera Z1 bed & stock outline
    ctx.save();
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.4;
    ctx.strokeRect(cx - 210, cy - 135, 420, 270);
    ctx.restore();
    ctx.fillStyle = '#475569';
    ctx.font = '600 9.5px ui-monospace, monospace';
    ctx.fillText('MAKERA Z1 BED · 200 × 200 mm', cx - 208, cy - 142);

    const pw = 340;
    const ph = 205;
    drawPanelBase(cx - pw / 2, cy - ph / 2, pw, ph, '#f8fafc', '#dc2626', '#d97706');

    // Cutout paths
    [-110, -37, 37, 110].forEach((ox) => {
      roundRect(ctx, cx + ox - 20, cy - 42, 40, 68, 3);
      ctx.strokeStyle = '#0284c7';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#d97706';
      ctx.font = '600 8px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('LABEL', cx + ox, cy + 44);
    });
    ctx.textAlign = 'left';

    // Animated holding tabs
    [
      [cx - pw / 2, cy - 35],
      [cx + pw / 2, cy - 35],
      [cx - 60, cy + ph / 2],
      [cx + 60, cy + ph / 2],
    ].forEach(([txp, typ]) => {
      ctx.beginPath();
      ctx.arc(txp, typ, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = '#fef3c7';
      ctx.fill();
      ctx.strokeStyle = '#d97706';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    });

    // Moving simulated spindle head
    const angle = p * Math.PI * 2;
    const spX = cx + Math.cos(angle) * 145;
    const spY = cy + Math.sin(angle * 2) * 52;
    ctx.beginPath();
    ctx.arc(spX, spY, 13, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(2, 132, 199, 0.25)';
    ctx.fill();
    ctx.strokeStyle = '#0369a1';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(spX, spY, 3, 0, Math.PI * 2);
    ctx.fillStyle = '#0f172a';
    ctx.fill();

    // G54 Work Zero crosshair
    const gx = cx - 210;
    const gy = cy + 135;
    ctx.beginPath();
    ctx.arc(gx, gy, 7, 0, Math.PI * 2);
    ctx.strokeStyle = '#0369a1';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.fillStyle = '#0369a1';
    ctx.font = '600 9.5px ui-monospace, monospace';
    ctx.fillText('X0,Y0 (G54)', gx + 12, gy + 4);
  } else if (chapter.id === 'export') {
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.fillText('Export Formats', wx + 16, wy + 28);
    const fmts = [
      ['Combined .nc', 'Makera Z1 + M6'],
      ['Op 1 Engrave .nc', 'V-bit / Tip only'],
      ['Op 2 Cutouts .nc', 'End mill only'],
      ['Makera .mks', 'CAM project'],
      ['SVG / DXF / OBJ', 'Vector & 3D CAD'],
    ];
    fmts.forEach(([title, sub], i) => {
      const fy = wy + 44 + i * 44;
      roundRect(ctx, wx + 16, fy, 166, 36, 5);
      ctx.fillStyle = i === 0 ? '#f0f9ff' : '#ffffff';
      ctx.fill();
      ctx.strokeStyle = i === 0 ? '#0284c7' : '#cbd5e1';
      ctx.lineWidth = i === 0 ? 1.6 : 1;
      ctx.stroke();
      ctx.fillStyle = '#0f172a';
      ctx.font = '600 10.5px system-ui, sans-serif';
      ctx.fillText(title, wx + 24, fy + 16);
      ctx.fillStyle = '#64748b';
      ctx.font = '500 9px system-ui, sans-serif';
      ctx.fillText(sub, wx + 24, fy + 29);
    });

    // Dark G-code terminal preview showing real Smoothieware M6 tool change
    roundRect(ctx, cx - 220, cy - 135, 440, 270, 8);
    ctx.fillStyle = '#0b1120';
    ctx.fill();
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    ctx.font = '600 11px ui-monospace, monospace';
    ctx.fillText('panel-combined-makera-z1.nc', cx - 200, cy - 108);
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(cx - 220, cy - 96, 440, 1);

    const gLines = [
      ['G21 G90 G17 G54', '#e2e8f0'],
      ['; --- OP 1: ENGRAVE LABELS (T1) ---', '#fbbf24'],
      ['M6 T1        ; Prompt for Engraving Bit', '#7dd3fc'],
      ['M3 S10500    ; Start Spindle', '#cbd5e1'],
      ['G1 Z-0.25 F250', '#94a3b8'],
      ['... engraving toolpaths ...', '#64748b'],
      ['M5           ; Stop Spindle', '#f87171'],
      ['G0 Z25.000   ; Safe Tool-Change Height', '#a7f3d0'],
      ['; --- OP 2: CUTOUTS & HOLES (T2) ---', '#fbbf24'],
      ['M6 T2        ; Machine Pauses for End Mill!', '#38bdf8'],
      ['M3 S10500    ; Resume Cutout Passes', '#cbd5e1'],
      ['M5 / G0 Z25  ; Job Complete', '#a7f3d0'],
    ];
    const visCount = Math.max(3, Math.ceil(Math.min(1, p * 1.4) * gLines.length));
    gLines.slice(0, visCount).forEach(([txt, color], i) => {
      const ly = cy - 72 + i * 19;
      if (i === 9) {
        roundRect(ctx, cx - 208, ly - 13, 416, 18, 3);
        ctx.fillStyle = 'rgba(2, 132, 199, 0.28)';
        ctx.fill();
      }
      ctx.fillStyle = color;
      ctx.font = `${i === 9 ? 'bold ' : ''}11.5px ui-monospace, monospace`;
      ctx.fillText(txt, cx - 200, ly);
    });
  }

  // Bottom broadcast-style title/caption overlay bar
  ctx.fillStyle = 'rgba(2, 6, 23, 0.88)';
  ctx.fillRect(0, H - 84, W, 84);
  ctx.fillStyle = '#0284c7';
  ctx.fillRect(0, H - 84, (timeSec / TOTAL_DURATION) * W, 3);

  // Chapter badge
  roundRect(ctx, 28, H - 64, 34, 24, 4);
  ctx.fillStyle = '#0369a1';
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 12px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.fillText(chapter.num, 45, H - 48);
  ctx.textAlign = 'left';

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 16px system-ui, -apple-system, sans-serif';
  ctx.fillText(chapter.title, 74, H - 46);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '400 12.5px system-ui, -apple-system, sans-serif';
  ctx.fillText(chapter.callout, 74, H - 24);

  // Slide counter right side
  ctx.fillStyle = '#94a3b8';
  ctx.font = '600 11px ui-monospace, monospace';
  ctx.textAlign = 'right';
  ctx.fillText(`STEP ${index + 1} / ${CHAPTERS.length}`, W - 28, H - 46);
  ctx.fillText(`${formatTime(timeSec)} / ${formatTime(TOTAL_DURATION)}`, W - 28, H - 24);
  ctx.textAlign = 'left';
}

export function TutorialModal({ onClose, onJumpToView }: TutorialModalProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rafRef = useRef<number | null>(null);
  const lastFrameRef = useRef<number>(0);
  const lastSpokenRef = useRef<number>(-1);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<1 | 1.5>(1);
  const [voiceOn, setVoiceOn] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [recording, setRecording] = useState(false);
  const [recordNotice, setRecordNotice] = useState<string | null>(null);

  const currentInfo = useMemo(() => getChapterAtTime(currentTime), [currentTime]);

  const stopSpeech = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }, []);

  const speakChapter = useCallback(
    (idx: number) => {
      if (!voiceOn || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      stopSpeech();
      const ch = CHAPTERS[idx];
      if (!ch) return;
      const utt = new SpeechSynthesisUtterance(ch.narration);
      utt.rate = speed === 1.5 ? 1.22 : 1.02;
      window.speechSynthesis.speak(utt);
    },
    [speed, stopSpeech, voiceOn]
  );

  useEffect(() => {
    if (!voiceOn || !playing) {
      stopSpeech();
      return;
    }
    if (lastSpokenRef.current !== currentInfo.index) {
      lastSpokenRef.current = currentInfo.index;
      speakChapter(currentInfo.index);
    }
  }, [currentInfo.index, playing, speakChapter, stopSpeech, voiceOn]);

  useEffect(() => {
    return () => {
      stopSpeech();
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
    };
  }, [stopSpeech]);

  // Draw current frame whenever time changes
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    drawTutorialFrame(ctx, canvas.width, canvas.height, currentTime);
  }, [currentTime]);

  // Animation loop
  useEffect(() => {
    if (!playing) {
      lastFrameRef.current = 0;
      return;
    }
    const tick = (now: number) => {
      if (lastFrameRef.current === 0) {
        lastFrameRef.current = now;
      }
      const dt = Math.min(0.1, (now - lastFrameRef.current) / 1000) * (recording ? 1 : speed);
      lastFrameRef.current = now;
      setCurrentTime((prev) => {
        const next = prev + dt;
        if (next >= TOTAL_DURATION) {
          if (recording && recorderRef.current && recorderRef.current.state !== 'inactive') {
            recorderRef.current.stop();
          }
          setPlaying(false);
          return TOTAL_DURATION;
        }
        return next;
      });
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [playing, recording, speed]);

  const jumpToChapter = (idx: number) => {
    const clamped = Math.max(0, Math.min(CHAPTERS.length - 1, idx));
    lastSpokenRef.current = -1;
    setCurrentTime(getChapterStart(clamped));
    setPlaying(true);
  };

  const handleTogglePlay = () => {
    if (currentTime >= TOTAL_DURATION - 0.05) {
      lastSpokenRef.current = -1;
      setCurrentTime(0);
      setPlaying(true);
    } else {
      setPlaying((p) => !p);
    }
  };

  const handleStartRecording = () => {
    setRecordNotice(null);
    const canvas = canvasRef.current;
    if (!canvas || typeof MediaRecorder === 'undefined' || typeof canvas.captureStream !== 'function') {
      setRecordNotice('Video recording is not supported in this browser.');
      return;
    }
    try {
      const stream = canvas.captureStream(30);
      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : MediaRecorder.isTypeSupported('video/webm')
          ? 'video/webm'
          : '';
      const rec = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      rec.onstop = () => {
        setRecording(false);
        const blob = new Blob(chunksRef.current, { type: mimeType || 'video/webm' });
        if (blob.size > 0) {
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = 'helmmill-studio-tutorial.webm';
          document.body.appendChild(a);
          a.click();
          a.remove();
          URL.revokeObjectURL(url);
          setRecordNotice('Saved helmmill-studio-tutorial.webm');
        }
        stream.getTracks().forEach((tr) => tr.stop());
      };
      recorderRef.current = rec;
      lastSpokenRef.current = -1;
      setVoiceOn(false);
      setSpeed(1);
      setCurrentTime(0);
      rec.start(200);
      setRecording(true);
      setPlaying(true);
    } catch {
      setRecordNotice('Could not start video export in this browser.');
    }
  };

  const handleStopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  };

  const progressPct = (currentTime / TOTAL_DURATION) * 100;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="HelmMill Studio Video Tutorial"
    >
      <div className="w-full max-w-6xl bg-slate-900 text-slate-100 rounded-xl shadow-2xl border border-slate-700/80 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-5 py-3.5 bg-slate-900 border-b border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-white">
              HelmMill Studio — Makera Z1 Video Tutorial
            </h2>
            <p className="text-[11px] text-slate-400">
              Complete walkthrough from initial plate setup to exporting G-code with M6 tool changes
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {recording ? (
              <button
                type="button"
                onClick={handleStopRecording}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-md cursor-pointer"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                Stop & Save ({Math.round(progressPct)}%)
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStartRecording}
                title="Records the animated tutorial as a downloadable .webm video file"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-100 bg-sky-700 hover:bg-sky-600 rounded-md transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Download Video (.webm)
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close tutorial"
              className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-md cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Main Theater Body */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
          {/* Left Video Player */}
          <div className="flex-1 min-w-0 flex flex-col bg-slate-950">
            <div className="flex-1 min-h-0 flex items-center justify-center p-3">
              <canvas
                ref={canvasRef}
                width={960}
                height={540}
                onClick={handleTogglePlay}
                className="w-full h-auto max-h-[58vh] aspect-video rounded-lg border border-slate-800 shadow-xl cursor-pointer bg-slate-950"
              />
            </div>

            {/* Scrubber & Controls */}
            <div className="px-4 py-3 bg-slate-900 border-t border-slate-800 space-y-2.5 shrink-0">
              {/* Clickable progress bar with chapter dividers */}
              <div
                className="relative h-2 bg-slate-800 rounded-full overflow-hidden cursor-pointer"
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                  lastSpokenRef.current = -1;
                  setCurrentTime(frac * TOTAL_DURATION);
                }}
              >
                <div
                  className="h-full bg-sky-500 transition-[width] duration-75"
                  style={{ width: `${progressPct}%` }}
                />
                {CHAPTERS.slice(1).map((c, idx) => {
                  const startPct = (getChapterStart(idx + 1) / TOTAL_DURATION) * 100;
                  return (
                    <span
                      key={c.id}
                      aria-hidden="true"
                      className="absolute top-0 bottom-0 w-px bg-slate-950/90"
                      style={{ left: `${startPct}%` }}
                    />
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => jumpToChapter(currentInfo.index - 1)}
                    aria-label="Previous chapter"
                    className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded cursor-pointer"
                  >
                    <SkipBack className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleTogglePlay}
                    aria-label={playing ? 'Pause tutorial' : 'Play tutorial'}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-sky-700 hover:bg-sky-600 rounded cursor-pointer"
                  >
                    {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    {playing ? 'Pause' : currentTime >= TOTAL_DURATION - 0.05 ? 'Replay' : 'Play'}
                  </button>
                  <button
                    type="button"
                    onClick={() => jumpToChapter(currentInfo.index + 1)}
                    aria-label="Next chapter"
                    className="p-1.5 text-slate-300 hover:text-white hover:bg-slate-800 rounded cursor-pointer"
                  >
                    <SkipForward className="w-4 h-4" />
                  </button>
                  <span className="text-[11px] font-mono tabular-nums text-slate-400 ml-1.5">
                    {formatTime(currentTime)} / {formatTime(TOTAL_DURATION)}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  {recordNotice && (
                    <span className="text-[11px] text-sky-300">{recordNotice}</span>
                  )}
                  <button
                    type="button"
                    disabled={recording}
                    onClick={() => setSpeed((s) => (s === 1 ? 1.5 : 1))}
                    className="px-2 py-1 text-[11px] font-mono font-medium text-slate-300 hover:text-white bg-slate-800 hover:bg-slate-700 disabled:opacity-40 rounded cursor-pointer"
                  >
                    {speed}×
                  </button>
                  <button
                    type="button"
                    disabled={recording}
                    onClick={() => {
                      setVoiceOn((v) => {
                        const next = !v;
                        if (!next) stopSpeech();
                        else lastSpokenRef.current = -1;
                        return next;
                      });
                    }}
                    title="Toggle browser voice narration"
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded disabled:opacity-40 cursor-pointer ${
                      voiceOn
                        ? 'bg-sky-700 text-white'
                        : 'bg-slate-800 text-slate-300 hover:text-white'
                    }`}
                  >
                    {voiceOn ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                    Narration
                  </button>
                </div>
              </div>

              {/* Active caption / script + Jump button */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-slate-800/80">
                <p className="text-xs text-slate-300 leading-relaxed max-w-3xl">
                  {currentInfo.chapter.narration}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    onJumpToView(currentInfo.chapter.jumpTarget);
                    onClose();
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-medium text-sky-300 hover:text-white bg-sky-950/60 hover:bg-sky-900 border border-sky-800 rounded whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {currentInfo.chapter.jumpLabel}
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Right Chapter List */}
          <aside className="w-full lg:w-[272px] shrink-0 bg-slate-900 border-t lg:border-t-0 lg:border-l border-slate-800 overflow-y-auto">
            <div className="px-4 py-3 border-b border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Chapters ({CHAPTERS.length})
            </div>
            <div className="divide-y divide-slate-800/70">
              {CHAPTERS.map((ch, idx) => {
                const active = idx === currentInfo.index;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => jumpToChapter(idx)}
                    className={`w-full text-left px-4 py-3 flex items-start gap-2.5 transition-colors cursor-pointer ${
                      active ? 'bg-sky-950/60 text-white' : 'text-slate-300 hover:bg-slate-800/60'
                    }`}
                  >
                    <span
                      className={`text-[10px] font-mono font-semibold px-1.5 py-0.5 rounded shrink-0 mt-0.5 ${
                        active ? 'bg-sky-600 text-white' : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {ch.num}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium truncate">{ch.title}</div>
                      <div className="text-[10px] font-mono tabular-nums text-slate-500 mt-0.5">
                        {formatTime(getChapterStart(idx))} · {ch.durationSec}s
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
