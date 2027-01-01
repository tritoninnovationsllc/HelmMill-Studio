import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignHorizontalDistributeCenter,
  AlignVerticalJustifyCenter,
  Grid3x3,
  Layers,
  Magnet,
  Maximize2,
  Pause,
  Play,
  Redo2,
  RotateCcw,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { MAKERA_Z1_SPECS, MATERIAL_SPECS } from '../data/presets';
import {
  analyzeLayoutIssues,
  formatCoord,
  formatDim,
  getBreakerHole,
  getMountingCountersinkSpec,
  getMountingHoles,
  getStockPlacement,
  getSwitchCutoutBounds,
  getSwitchEngravingPolylines,
  getSwitchInstalledBounds,
  polylineLength,
  polylineToSvgPath,
  round3,
  roundedRectPoints,
} from '../lib/geometry';
import {
  getChamferMetrics,
  getCountersinkToolpathMetrics,
  getPerimeterTabRanges,
  hasChamferOperation,
  subdivideSegmentByTabs,
  TabRange,
} from '../lib/camEngine';
import { textToPolylines } from '../lib/vectorFont';
import {
  CamSettings,
  PlateConfig,
  Point2D,
  SwitchElement,
  ToolpathSegment,
  UnitMode,
  ViewMode,
} from '../types/panel';

interface DraftingCanvasProps {
  plate: PlateConfig;
  switches: SwitchElement[];
  cam: CamSettings;
  segments: ToolpathSegment[];
  selectedId: string | null;
  viewMode: ViewMode;
  unit: UnitMode;
  canUndo: boolean;
  canRedo: boolean;
  onSelectSwitch: (id: string | null) => void;
  onMoveSwitch: (id: string, x: number, y: number, commitHistory?: boolean) => void;
  onUndo: () => void;
  onRedo: () => void;
  onDistributeRow: () => void;
  onAlignCenterY: () => void;
  onCenterPlate: () => void;
  onAutoSpace: () => void;
}

interface SnapGuide {
  axis: 'x' | 'y';
  pos: number;
}

export function DraftingCanvas({
  plate,
  switches,
  cam,
  segments,
  selectedId,
  viewMode,
  unit,
  canUndo,
  canRedo,
  onSelectSwitch,
  onMoveSwitch,
  onUndo,
  onRedo,
  onDistributeRow,
  onAlignCenterY,
  onCenterPlate,
  onAutoSpace,
}: DraftingCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<Point2D>({ x: 0, y: 0 });
  const [showGrid, setShowGrid] = useState(true);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [snapStep, setSnapStep] = useState(1);
  const [guides, setGuides] = useState<SnapGuide[]>([]);

  // Dragging state
  const [dragState, setDragState] = useState<{
    kind: 'switch' | 'pan';
    id?: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);

  // Toolpath simulation state
  const [simPlaying, setSimPlaying] = useState(false);
  const [simProgress, setSimProgress] = useState(0); // 0..1
  const [showStockRemoval, setShowStockRemoval] = useState(true);

  const material = MATERIAL_SPECS[plate.materialId];
  const isBlueprint = viewMode === 'blueprint';
  const isToolpaths = viewMode === 'toolpaths';

  // Fit plate + Makera Z1 bed nicely inside container
  const [viewportSize, setViewportSize] = useState({ w: 900, h: 620 });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (r && r.width > 0 && r.height > 0) {
        setViewportSize({ w: r.width, h: r.height });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const stock = useMemo(() => getStockPlacement(plate, cam), [plate, cam]);

  const fitZoom = useMemo(() => {
    const minX = Math.min(0, stock.svgX, stock.bedSvgX, stock.anchorSvgX);
    const maxX = Math.max(
      plate.width,
      stock.svgX + stock.stockWidth,
      stock.bedSvgX + MAKERA_Z1_SPECS.workX,
      stock.anchorSvgX
    );
    const minY = Math.min(0, stock.svgY, stock.bedSvgY, stock.anchorSvgY);
    const maxY = Math.max(
      plate.height,
      stock.svgY + stock.stockHeight,
      stock.bedSvgY + MAKERA_Z1_SPECS.workY,
      stock.anchorSvgY
    );
    const targetW = Math.max(maxX - minX, MAKERA_Z1_SPECS.workX) + 56;
    const targetH = Math.max(maxY - minY, MAKERA_Z1_SPECS.workY) + 56;
    const zx = (viewportSize.w * 0.88) / targetW;
    const zy = (viewportSize.h * 0.82) / targetH;
    return Math.max(1.0, Math.min(8, Math.min(zx, zy)));
  }, [
    viewportSize.w,
    viewportSize.h,
    plate.width,
    plate.height,
    stock.svgX,
    stock.svgY,
    stock.stockWidth,
    stock.stockHeight,
    stock.bedSvgX,
    stock.bedSvgY,
    stock.anchorSvgX,
    stock.anchorSvgY,
  ]);

  const effectiveScale = fitZoom * zoom; // px per mm

  const handleFitBed = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  // Layout validation markers
  const layoutIssues = useMemo(
    () => analyzeLayoutIssues(plate, switches),
    [plate, switches]
  );

  // Precompute toolpath playback polyline sample points and per-segment cut intervals
  const simData = useMemo(() => {
    const samples: Array<{ x: number; y: number; kind: ToolpathSegment['kind']; label: string }> = [];
    const segRanges: Array<{
      seg: ToolpathSegment;
      pts: Point2D[];
      startDist: number;
      endDist: number;
      cutLen: number;
    }> = [];
    let totalLen = 0;
    const cumLengths: number[] = [];

    segments.forEach((seg) => {
      const pts = seg.closed ? [...seg.points, seg.points[0]] : seg.points;
      if (pts.length === 0) return;
      let segStartDist = totalLen;
      let cutLen = 0;

      pts.forEach((p, idx) => {
        if (samples.length > 0) {
          const prev = samples[samples.length - 1];
          const d = Math.hypot(p.x - prev.x, p.y - prev.y);
          totalLen += idx === 0 ? d * 0.4 : d;
          if (idx === 0) {
            segStartDist = totalLen;
          } else {
            cutLen += d;
          }
        }
        samples.push({ x: p.x, y: p.y, kind: seg.kind, label: seg.label });
        cumLengths.push(totalLen);
      });

      segRanges.push({
        seg,
        pts,
        startDist: segStartDist,
        endDist: totalLen,
        cutLen,
      });
    });

    return { samples, cumLengths, totalLen, segRanges };
  }, [segments]);

  useEffect(() => {
    if (!simPlaying) return;
    if (!isToolpaths) {
      setSimPlaying(false);
      return;
    }
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      setSimProgress((prev) => {
        const next = prev + dt * 0.14;
        if (next >= 1) {
          setSimPlaying(false);
          return 1;
        }
        return next;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [simPlaying, isToolpaths]);

  const activeSimPoint = useMemo(() => {
    if (!isToolpaths || simData.samples.length === 0) return null;
    const targetDist = simProgress * simData.totalLen;
    let idx = 0;
    while (idx < simData.cumLengths.length - 1 && simData.cumLengths[idx] < targetDist) {
      idx++;
    }
    return simData.samples[idx];
  }, [isToolpaths, simData, simProgress]);

  const simTargetDist = simProgress * simData.totalLen;

  const chamferMetrics = useMemo(
    () => (cam.chamferEnabled ? getChamferMetrics(plate, cam) : null),
    [plate, cam]
  );

  const perimeterTabs = useMemo(() => {
    if (!cam.useTabs || !cam.cutPerimeter) return [];
    const perim = segments.find((s) => s.kind === 'perimeter');
    if (!perim || perim.points.length < 4) return [];
    return getPerimeterTabRanges(
      perim.points,
      cam.tabWidth,
      cam.cutToolDiameter,
      cam.tabCount === 4 ? 4 : 6
    );
  }, [segments, cam.useTabs, cam.cutPerimeter, cam.tabWidth, cam.cutToolDiameter, cam.tabCount]);

  // Build SVG path(s) for the carved portion of a segment up to maxCutDist, optionally leaving holding tabs intact
  const buildCarvedPath = (
    pts: Point2D[],
    maxCutDist: number,
    tabRanges: TabRange[]
  ): string => {
    if (pts.length === 0 || maxCutDist < 0) return '';
    if (pts.length === 1) {
      return `M ${round3(pts[0].x)} ${round3(pts[0].y)} L ${round3(pts[0].x)} ${round3(pts[0].y)}`;
    }
    const parts: string[] = [];
    let acc = 0;
    let drawing = false;

    for (let i = 1; i < pts.length && acc < maxCutDist; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      if (d < 1e-4) continue;
      const segEnd = Math.min(d, maxCutDist - acc);
      const tEnd = segEnd / d;
      const clippedB = {
        x: a.x + (b.x - a.x) * tEnd,
        y: a.y + (b.y - a.y) * tEnd,
      };
      const pieces =
        tabRanges.length > 0
          ? subdivideSegmentByTabs(a, clippedB, acc, tabRanges)
          : [{ a, b: clippedB, inTab: false, startDist: acc, endDist: acc + segEnd }];

      for (const piece of pieces) {
        if (piece.inTab) {
          drawing = false;
        } else {
          if (!drawing) {
            parts.push(`M ${round3(piece.a.x)} ${round3(piece.a.y)}`);
            drawing = true;
          }
          parts.push(`L ${round3(piece.b.x)} ${round3(piece.b.y)}`);
        }
      }
      acc += d;
    }

    return parts.join(' ');
  };

  const hasOp2 = useMemo(() => hasChamferOperation(plate, cam), [plate, cam]);

  const activeToolLabel = useMemo(() => {
    if (!activeSimPoint) return '';
    if (activeSimPoint.kind === 'engrave') return 'T1 · Engrave';
    if (activeSimPoint.kind === 'cutout') return 'T2 · Cutout';
    if (activeSimPoint.kind === 'mounting') return 'T2 · Mount';
    if (activeSimPoint.kind === 'perimeter') return 'T2 · Perimeter';
    if (activeSimPoint.kind === 'chamfer') return 'T3 · Chamfer';
    return 'T3 · CSK';
  }, [activeSimPoint]);

  // Screen <-> Plate mm coordinate helper
  const screenToPlateMm = (clientX: number, clientY: number): Point2D => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    const sx = clientX - rect.left - rect.width / 2 - pan.x;
    const sy = clientY - rect.top - rect.height / 2 - pan.y;
    return {
      x: sx / effectiveScale + plate.width / 2,
      y: sy / effectiveScale + plate.height / 2,
    };
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.9;
    setZoom((z) => Math.max(0.45, Math.min(4.5, z * factor)));
  };

  const handleCanvasPointerDown = (e: React.PointerEvent) => {
    if (e.button === 0 || e.button === 1) {
      onSelectSwitch(null);
      setDragState({
        kind: 'pan',
        startClientX: e.clientX,
        startClientY: e.clientY,
        origX: pan.x,
        origY: pan.y,
        moved: false,
      });
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
    }
  };

  const handleSwitchPointerDown = (e: React.PointerEvent, sw: SwitchElement) => {
    e.stopPropagation();
    onSelectSwitch(sw.id);
    setDragState({
      kind: 'switch',
      id: sw.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: sw.x,
      origY: sw.y,
      moved: false,
    });
    (e.target as Element).setPointerCapture?.(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragState) return;
    const dxPx = e.clientX - dragState.startClientX;
    const dyPx = e.clientY - dragState.startClientY;

    if (dragState.kind === 'pan') {
      setPan({ x: dragState.origX + dxPx, y: dragState.origY + dyPx });
      return;
    }

    if (dragState.kind === 'switch' && dragState.id) {
      const moved = Math.hypot(dxPx, dyPx) > 1;
      let nx = dragState.origX + dxPx / effectiveScale;
      let ny = dragState.origY + dyPx / effectiveScale;

      if (snapEnabled) {
        nx = Math.round(nx / snapStep) * snapStep;
        ny = Math.round(ny / snapStep) * snapStep;
      }

      // Smart alignment snapping against plate center and sibling switches
      const activeGuides: SnapGuide[] = [];
      const alignTol = Math.max(1.2, 6 / effectiveScale);

      if (Math.abs(nx - plate.width / 2) < alignTol) {
        nx = plate.width / 2;
        activeGuides.push({ axis: 'x', pos: plate.width / 2 });
      }
      if (Math.abs(ny - plate.height / 2) < alignTol) {
        ny = plate.height / 2;
        activeGuides.push({ axis: 'y', pos: plate.height / 2 });
      }

      for (const other of switches) {
        if (other.id === dragState.id) continue;
        if (Math.abs(nx - other.x) < alignTol) {
          nx = other.x;
          activeGuides.push({ axis: 'x', pos: other.x });
        }
        if (Math.abs(ny - other.y) < alignTol) {
          ny = other.y;
          activeGuides.push({ axis: 'y', pos: other.y });
        }
      }

      nx = Math.max(0, Math.min(plate.width, round3(nx)));
      ny = Math.max(0, Math.min(plate.height, round3(ny)));

      setGuides(activeGuides);
      setDragState({ ...dragState, moved });
      onMoveSwitch(dragState.id, nx, ny, false);
    }
  };

  const handlePointerUp = () => {
    if (dragState?.kind === 'switch' && dragState.id && dragState.moved) {
      const sw = switches.find((s) => s.id === dragState.id);
      if (sw) {
        onMoveSwitch(sw.id, sw.x, sw.y, true);
      }
    }
    setDragState(null);
    setGuides([]);
  };

  // Precompute geometry
  const mountingHoles = useMemo(() => getMountingHoles(plate), [plate]);
  const countersinkSpec = useMemo(
    () => getMountingCountersinkSpec(plate, unit),
    [plate, unit]
  );
  const borderPath = useMemo(() => {
    if (!plate.borderEnabled) return '';
    const inset = Math.max(1.5, Math.min(plate.borderInset, Math.min(plate.width, plate.height) / 4));
    const pts = roundedRectPoints(
      plate.width / 2,
      plate.height / 2,
      plate.width - inset * 2,
      plate.height - inset * 2,
      Math.max(1, plate.cornerRadius - inset * 0.5),
      10
    );
    return polylineToSvgPath(pts, true);
  }, [plate]);

  const headerPolylines = useMemo(() => {
    if (!plate.headerTitle.trim()) return [];
    const topY = plate.borderEnabled ? Math.max(5.5, plate.borderInset + 3.2) : 6.0;
    return textToPolylines(
      plate.headerTitle,
      plate.width / 2,
      topY,
      Math.max(2.2, plate.headerHeight),
      0.3,
      plate.headerFont ?? 'block',
      Boolean(plate.headerBold)
    ).polylines;
  }, [plate]);

  // Center viewport on the union of Z1 bed, stock, and panel
  const unionMinX = Math.min(0, stock.svgX, stock.bedSvgX);
  const unionMaxX = Math.max(plate.width, stock.svgX + stock.stockWidth, stock.bedSvgX + MAKERA_Z1_SPECS.workX);
  const unionMinY = Math.min(0, stock.svgY, stock.bedSvgY);
  const unionMaxY = Math.max(plate.height, stock.svgY + stock.stockHeight, stock.bedSvgY + MAKERA_Z1_SPECS.workY);
  const focusCenterX = (unionMinX + unionMaxX) / 2;
  const focusCenterY = (unionMinY + unionMaxY) / 2;
  const originOffsetX = viewportSize.w / 2 + pan.x - focusCenterX * effectiveScale;
  const originOffsetY = viewportSize.h / 2 + pan.y - focusCenterY * effectiveScale;

  // Makera Z1 200x200mm work envelope positioned according to bedPlacement (centered vs anchor)
  const bedX = stock.bedSvgX;
  const bedY = stock.bedSvgY;
  const bedFits = stock.fitsZ1;

  // Work zero is ALWAYS relative to the stock, never the finished panel
  const workZeroX = cam.origin === 'center' ? stock.svgX + stock.stockWidth / 2 : stock.svgX;
  const workZeroY =
    cam.origin === 'center'
      ? stock.svgY + stock.stockHeight / 2
      : stock.svgY + stock.stockHeight;

  const rapidSegments = useMemo(() => {
    if (!isToolpaths || segments.length === 0) return [];
    const list: Array<{ from: Point2D; to: Point2D }> = [];
    let prev: Point2D = { x: workZeroX, y: workZeroY };
    for (const seg of segments) {
      const start = seg.points[0];
      if (start) {
        list.push({ from: prev, to: start });
        prev = seg.closed ? seg.points[0] : seg.points[seg.points.length - 1];
      }
    }
    return list;
  }, [isToolpaths, segments, workZeroX, workZeroY]);

  // Subtle top/left coordinate ruler ticks
  const rulerStepMm = effectiveScale >= 4 ? 10 : effectiveScale >= 2 ? 20 : 25;
  const xTicks: number[] = [];
  const yTicks: number[] = [];
  const minVisX = Math.floor(-originOffsetX / effectiveScale / rulerStepMm) * rulerStepMm;
  const maxVisX = Math.ceil((viewportSize.w - originOffsetX) / effectiveScale / rulerStepMm) * rulerStepMm;
  for (let x = minVisX; x <= maxVisX; x += rulerStepMm) xTicks.push(x);

  const minVisY = Math.floor(-originOffsetY / effectiveScale / rulerStepMm) * rulerStepMm;
  const maxVisY = Math.ceil((viewportSize.h - originOffsetY) / effectiveScale / rulerStepMm) * rulerStepMm;
  for (let y = minVisY; y <= maxVisY; y += rulerStepMm) yTicks.push(y);

  const strokeInv = 1 / effectiveScale;
  const activeCursorPt = screenToPlateMm(0, 0);
  void activeCursorPt;

  const toolColor = (kind: ToolpathSegment['kind']) => {
    if (kind === 'engrave') return '#d97706';
    if (kind === 'chamfer' || kind === 'countersink') return '#7c3aed';
    if (kind === 'cutout') return '#0284c7';
    if (kind === 'mounting') return '#059669';
    return '#dc2626';
  };

  return (
    <div
      ref={containerRef}
      className={`relative flex-1 min-w-0 min-h-0 overflow-hidden select-none ${
        isBlueprint ? 'bg-[#F8FAFC]' : 'bg-[#E9EEF3]'
      }`}
    >
      {/* Top Floating Canvas Toolbar */}
      <div className="absolute top-3 left-1/2 -translate-x-1/2 z-10 flex items-center gap-1 px-2 py-1 bg-white/95 backdrop-blur border border-slate-200 rounded-lg shadow-xs">
        <button
          type="button"
          onClick={onUndo}
          disabled={!canUndo}
          title="Undo (Ctrl+Z)"
          className="p-1.5 rounded text-slate-600 hover:text-slate-900 hover:bg-slate-100 disabled:opacity-35 disabled:pointer-events-none cursor-pointer"
        >
          <Undo2 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={onRedo}
          disabled={!canRedo}
          title="Redo (Ctrl+Y)"
          className="p-1.5 rounded text-slate-600 hover:text-slate-900 hover:bg-slate-100 disabled:opacity-35 disabled:pointer-events-none cursor-pointer"
        >
          <Redo2 className="w-3.5 h-3.5" />
        </button>

        <span className="w-px h-4 bg-slate-200 mx-1" aria-hidden="true" />

        <button
          type="button"
          onClick={() => setShowGrid((g) => !g)}
          title="Toggle drafting grid"
          className={`p-1.5 rounded cursor-pointer ${
            showGrid
              ? 'bg-sky-50 text-sky-700'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
          }`}
        >
          <Grid3x3 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setSnapEnabled((s) => !s)}
          title="Toggle grid snapping"
          className={`p-1.5 rounded cursor-pointer ${
            snapEnabled
              ? 'bg-sky-50 text-sky-700'
              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
          }`}
        >
          <Magnet className="w-3.5 h-3.5" />
        </button>
        <select
          value={snapStep}
          onChange={(e) => setSnapStep(parseFloat(e.target.value))}
          title="Grid snap step"
          className="h-7 px-1.5 text-[11px] font-mono text-slate-700 bg-transparent hover:bg-slate-100 rounded focus:outline-none cursor-pointer"
        >
          <option value={0.5}>0.5 mm</option>
          <option value={1}>1 mm</option>
          <option value={2.5}>2.5 mm</option>
          <option value={5}>5 mm</option>
        </select>

        <span className="w-px h-4 bg-slate-200 mx-1" aria-hidden="true" />

        <button
          type="button"
          onClick={onDistributeRow}
          title="Evenly space switches horizontally"
          className="p-1.5 rounded text-slate-600 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
        >
          <AlignHorizontalDistributeCenter className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={onAlignCenterY}
          title="Align all switches vertically to plate center"
          className="p-1.5 rounded text-slate-600 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
        >
          <AlignVerticalJustifyCenter className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={onCenterPlate}
          title="Center entire switch group on plate"
          className="px-2 py-1 text-[11px] font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-100 rounded whitespace-nowrap cursor-pointer"
        >
          Center
        </button>
        <button
          type="button"
          onClick={onAutoSpace}
          title="Automatically space all switches evenly horizontally and vertically and center on plate"
          className="px-2 py-1 text-[11px] font-medium text-sky-700 bg-sky-50 hover:bg-sky-100 rounded whitespace-nowrap cursor-pointer"
        >
          Auto Space
        </button>

        <span className="w-px h-4 bg-slate-200 mx-1" aria-hidden="true" />

        <button
          type="button"
          onClick={() => setZoom((z) => Math.max(0.45, z * 0.85))}
          title="Zoom out"
          className="p-1.5 rounded text-slate-600 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
        <span className="text-[11px] font-mono tabular-nums text-slate-700 w-10 text-center">
          {Math.round(zoom * 100)}%
        </span>
        <button
          type="button"
          onClick={() => setZoom((z) => Math.min(4.5, z * 1.18))}
          title="Zoom in"
          className="p-1.5 rounded text-slate-600 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={handleFitBed}
          title="Fit Makera Z1 bed to view"
          className="p-1.5 rounded text-slate-600 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Main Interactive SVG Canvas */}
      <svg
        ref={svgRef}
        className={`w-full h-full block ${dragState?.kind === 'pan' ? 'cursor-grabbing' : 'cursor-default'}`}
        onWheel={handleWheel}
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      >
        <defs>
          {/* Material surface gradients */}
          <linearGradient id="panel-grad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={material.surfaceSecondary} />
            <stop offset="100%" stopColor={material.surface} />
          </linearGradient>

          {/* Subtle brushed metal grain */}
          <pattern id="brushed-pattern" width="24" height="4" patternUnits="userSpaceOnUse">
            <line x1="0" y1="1" x2="24" y2="1" stroke="#ffffff" strokeOpacity="0.16" strokeWidth="0.5" />
            <line x1="0" y1="3" x2="24" y2="3" stroke="#000000" strokeOpacity="0.06" strokeWidth="0.5" />
          </pattern>

          {/* Carbon fiber twill weave */}
          <pattern id="carbon-pattern" width="4" height="4" patternUnits="userSpaceOnUse">
            <rect width="4" height="4" fill="#1d2025" />
            <path d="M0 2 L2 0 L4 2 L2 4 Z" fill="#2b3038" />
          </pattern>

          {/* Marine teak wood horizontal grain */}
          <pattern id="teak-pattern" width="48" height="10" patternUnits="userSpaceOnUse">
            <path d="M0 2 Q12 1.2 24 2 T48 2" fill="none" stroke="#3b200c" strokeOpacity="0.22" strokeWidth="0.7" />
            <path d="M0 5 Q16 5.9 32 5 T48 5" fill="none" stroke="#d8a26a" strokeOpacity="0.18" strokeWidth="0.6" />
            <path d="M0 8 Q14 7.3 28 8 T48 8" fill="none" stroke="#3b200c" strokeOpacity="0.18" strokeWidth="0.55" />
          </pattern>

          {/* CNC spoilboard surface revealed where material is milled all the way through */}
          <pattern id="spoilboard-pattern" width="6" height="6" patternUnits="userSpaceOnUse">
            <rect width="6" height="6" fill="#d8cfc0" />
            <path d="M0 6 L6 0 M-1 1 L1 -1 M5 7 L7 5" stroke="#b9ad99" strokeOpacity="0.45" strokeWidth="0.55" />
          </pattern>

          {/* Panel drop shadow */}
          <filter id="plate-shadow" x="-15%" y="-15%" width="130%" height="135%">
            <feDropShadow dx="0" dy="8" stdDeviation="10" floodColor="#0f172a" floodOpacity="0.18" />
          </filter>

          {/* Drafting bed grid */}
          <pattern
            id="grid-minor"
            width={10 * effectiveScale}
            height={10 * effectiveScale}
            x={originOffsetX}
            y={originOffsetY}
            patternUnits="userSpaceOnUse"
          >
            <path
              d={`M ${10 * effectiveScale} 0 L 0 0 0 ${10 * effectiveScale}`}
              fill="none"
              stroke={isBlueprint ? '#cbd5e1' : '#d5dee8'}
              strokeWidth={0.75}
            />
          </pattern>
          <pattern
            id="grid-major"
            width={50 * effectiveScale}
            height={50 * effectiveScale}
            x={originOffsetX}
            y={originOffsetY}
            patternUnits="userSpaceOnUse"
          >
            <rect width={50 * effectiveScale} height={50 * effectiveScale} fill="url(#grid-minor)" />
            <path
              d={`M ${50 * effectiveScale} 0 L 0 0 0 ${50 * effectiveScale}`}
              fill="none"
              stroke={isBlueprint ? '#94a3b8' : '#b8c6d6'}
              strokeWidth={1}
            />
          </pattern>
        </defs>

        {/* Background Grid */}
        {showGrid && <rect width="100%" height="100%" fill="url(#grid-major)" />}

        {/* World Transform Group (1 unit = 1 mm) */}
        <g transform={`translate(${originOffsetX}, ${originOffsetY}) scale(${effectiveScale})`}>
          {/* Makera Z1 200x200mm Work Envelope */}
          <g pointerEvents="none">
            <rect
              x={bedX}
              y={bedY}
              width={MAKERA_Z1_SPECS.workX}
              height={MAKERA_Z1_SPECS.workY}
              fill={isBlueprint ? 'none' : '#ffffff'}
              fillOpacity={isBlueprint ? 0 : 0.35}
              stroke={bedFits ? '#94a3b8' : '#d97706'}
              strokeWidth={1.05 * strokeInv}
              strokeDasharray={`${4 * strokeInv} ${4 * strokeInv}`}
            />
            <text
              x={bedX + 3 * strokeInv}
              y={bedY - 5 * strokeInv}
              fill={bedFits ? '#64748b' : '#b45309'}
              fontSize={10 * strokeInv}
              fontFamily="IBM Plex Mono, monospace"
              fontWeight={500}
            >
              MAKERA Z1 BED · {MAKERA_Z1_SPECS.workX} × {MAKERA_Z1_SPECS.workY} mm ·{' '}
              {stock.bedPlacement === 'anchor' ? 'ANCHOR MODE' : 'CENTERED'}
            </text>

            {/* Makera Studio Anchor 1 L-bracket reference at global bed bottom-left (0, 0) */}
            <path
              d={`M ${stock.bedOriginSvgX} ${stock.bedOriginSvgY - 14 * strokeInv} L ${stock.bedOriginSvgX} ${stock.bedOriginSvgY} L ${stock.bedOriginSvgX + 14 * strokeInv} ${stock.bedOriginSvgY}`}
              fill="none"
              stroke="#475569"
              strokeWidth={2.4 * strokeInv}
              strokeLinecap="square"
            />
            {!stock.isGlobalAnchorZero && (
              <text
                x={stock.bedOriginSvgX}
                y={stock.bedOriginSvgY + 11 * strokeInv}
                fill="#64748b"
                fontSize={8.5 * strokeInv}
                fontFamily="IBM Plex Mono, monospace"
              >
                BED 0,0
              </text>
            )}

            {/* Dashed X/Y offset guide lines from global bed (0,0) to custom bed anchor */}
            {!stock.isGlobalAnchorZero && (
              <g opacity={0.75}>
                <line
                  x1={stock.bedOriginSvgX}
                  y1={stock.anchorSvgY}
                  x2={stock.anchorSvgX}
                  y2={stock.anchorSvgY}
                  stroke="#6d28d9"
                  strokeWidth={0.9 * strokeInv}
                  strokeDasharray={`${3 * strokeInv} ${2.5 * strokeInv}`}
                />
                <line
                  x1={stock.anchorSvgX}
                  y1={stock.bedOriginSvgY}
                  x2={stock.anchorSvgX}
                  y2={stock.anchorSvgY}
                  stroke="#6d28d9"
                  strokeWidth={0.9 * strokeInv}
                  strokeDasharray={`${3 * strokeInv} ${2.5 * strokeInv}`}
                />
              </g>
            )}
          </g>

          {/* Stock Fill & Offset Callouts (visible on Design, Blueprint, and Toolpaths) */}
          <g pointerEvents="none">
            <rect
              x={stock.svgX}
              y={stock.svgY}
              width={stock.stockWidth}
              height={stock.stockHeight}
              fill={stock.fitsPlate ? (isToolpaths ? '#cbd5e1' : '#dbeafe') : '#fde68a'}
              fillOpacity={stock.fitsPlate ? (isToolpaths ? 0.28 : isBlueprint ? 0.18 : 0.2) : 0.24}
            />

            {/* X / Y stock margin callouts on Blueprint & Toolpaths */}
            {(isToolpaths || isBlueprint) && stock.offsetX > 0.5 && (
              <g>
                <line
                  x1={stock.svgX}
                  y1={plate.height / 2}
                  x2={0}
                  y2={plate.height / 2}
                  stroke="#475569"
                  strokeWidth={0.9 * strokeInv}
                />
                <text
                  x={stock.svgX / 2}
                  y={plate.height / 2 - 4 * strokeInv}
                  textAnchor="middle"
                  fill="#334155"
                  fontSize={8.5 * strokeInv}
                  fontFamily="IBM Plex Mono, monospace"
                >
                  X {formatDim(stock.offsetX, unit)}
                </text>
              </g>
            )}

            {(isToolpaths || isBlueprint) && stock.offsetY > 0.5 && (
              <g>
                <line
                  x1={plate.width / 2}
                  y1={plate.height}
                  x2={plate.width / 2}
                  y2={stock.svgY + stock.stockHeight}
                  stroke="#475569"
                  strokeWidth={0.9 * strokeInv}
                />
                <text
                  x={plate.width / 2 + 4 * strokeInv}
                  y={plate.height + stock.offsetY / 2 + 3 * strokeInv}
                  fill="#334155"
                  fontSize={8.5 * strokeInv}
                  fontFamily="IBM Plex Mono, monospace"
                >
                  Y {formatDim(stock.offsetY, unit)}
                </text>
              </g>
            )}
          </g>

          {/* Bed Anchor Point & Work Origin Crosshair */}
          <g pointerEvents="none">
            {(() => {
              const r = 6 * strokeInv;
              const sameSpot =
                Math.hypot(stock.anchorSvgX - workZeroX, stock.anchorSvgY - workZeroY) < 0.5;
              const anchorText = stock.isGlobalAnchorZero
                ? 'ANCHOR 0,0'
                : `ANCHOR (${formatCoord(stock.bedAnchorX, unit)}, ${formatCoord(stock.bedAnchorY, unit)})`;
              return (
                <>
                  {/* Bed Anchor diamond target */}
                  <g transform={`translate(${stock.anchorSvgX}, ${stock.anchorSvgY})`}>
                    <polygon
                      points={`0,${-r * 1.15} ${r * 1.15},0 0,${r * 1.15} ${-r * 1.15},0`}
                      fill="#7c3aed"
                      fillOpacity={0.14}
                      stroke="#6d28d9"
                      strokeWidth={1.25 * strokeInv}
                    />
                    <circle cx={0} cy={0} r={1.8 * strokeInv} fill="#6d28d9" />
                    {!sameSpot && (
                      <text
                        x={r * 1.35 + 2 * strokeInv}
                        y={stock.isGlobalAnchorZero ? r + 6 * strokeInv : -r * 0.9}
                        fill="#6d28d9"
                        fontSize={9 * strokeInv}
                        fontFamily="IBM Plex Mono, monospace"
                        fontWeight={600}
                      >
                        {anchorText}
                      </text>
                    )}
                  </g>

                  {/* Work Zero Crosshair (always relative to the stock) */}
                  <g transform={`translate(${workZeroX}, ${workZeroY})`}>
                    <circle cx={0} cy={0} r={r} fill="none" stroke="#0369a1" strokeWidth={1.3 * strokeInv} />
                    <line x1={-r * 1.6} y1={0} x2={r * 1.6} y2={0} stroke="#0369a1" strokeWidth={1.1 * strokeInv} />
                    <line x1={0} y1={-r * 1.6} x2={0} y2={r * 1.6} stroke="#0369a1" strokeWidth={1.1 * strokeInv} />
                    <text
                      x={r + 4 * strokeInv}
                      y={r + 6 * strokeInv}
                      fill={sameSpot ? '#6d28d9' : '#0369a1'}
                      fontSize={9.5 * strokeInv}
                      fontFamily="IBM Plex Mono, monospace"
                      fontWeight={600}
                    >
                      {sameSpot ? `X0,Y0 = ${anchorText}` : 'X0,Y0 (Stock)'}
                    </text>
                  </g>
                </>
              );
            })()}
          </g>

          {/* Main Switch Panel Plate */}
          <g filter={isBlueprint || isToolpaths ? undefined : 'url(#plate-shadow)'}>
            <rect
              x={0}
              y={0}
              width={plate.width}
              height={plate.height}
              rx={plate.cornerRadius}
              ry={plate.cornerRadius}
              fill={
                isBlueprint
                  ? '#ffffff'
                  : isToolpaths
                    ? '#f8fafc'
                    : plate.materialId === 'carbon-fiber'
                      ? 'url(#carbon-pattern)'
                      : 'url(#panel-grad)'
              }
              stroke={
                isBlueprint
                  ? '#0f172a'
                  : isToolpaths
                    ? '#94a3b8'
                    : material.stroke
              }
              strokeWidth={isBlueprint ? 1.4 * strokeInv : 1.0 * strokeInv}
            />

            {!isBlueprint &&
              !isToolpaths &&
              (plate.materialId === 'brushed-aluminum' ||
                plate.materialId === 'black-anodized' ||
                plate.materialId === 'red-anodized' ||
                plate.materialId === 'blue-anodized' ||
                plate.materialId === 'brushed-brass') && (
                <rect
                  x={0}
                  y={0}
                  width={plate.width}
                  height={plate.height}
                  rx={plate.cornerRadius}
                  ry={plate.cornerRadius}
                  fill="url(#brushed-pattern)"
                  pointerEvents="none"
                />
              )}
            {!isBlueprint && !isToolpaths && plate.materialId === 'teak-wood' && (
              <rect
                x={0}
                y={0}
                width={plate.width}
                height={plate.height}
                rx={plate.cornerRadius}
                ry={plate.cornerRadius}
                fill="url(#teak-pattern)"
                pointerEvents="none"
              />
            )}

            {/* Outer Perimeter Chamfer / Bevel Preview Line (Design & Blueprint) */}
            {cam.chamferEnabled && !isToolpaths && (() => {
              const cm = getChamferMetrics(plate, cam);
              const bw = Math.min(cm.bevelWidthMm, Math.min(plate.width, plate.height) / 6);
              if (bw <= 0.05) return null;
              return (
                <rect
                  x={bw}
                  y={bw}
                  width={Math.max(1, plate.width - bw * 2)}
                  height={Math.max(1, plate.height - bw * 2)}
                  rx={Math.max(0.5, plate.cornerRadius - bw)}
                  ry={Math.max(0.5, plate.cornerRadius - bw)}
                  fill="none"
                  stroke={isBlueprint ? '#7c3aed' : '#ffffff'}
                  strokeOpacity={isBlueprint ? 0.85 : 0.45}
                  strokeWidth={isBlueprint ? 0.9 * strokeInv : Math.max(0.35, 0.7 * strokeInv)}
                  strokeDasharray={isBlueprint ? `${3 * strokeInv} ${2 * strokeInv}` : undefined}
                  pointerEvents="none"
                />
              );
            })()}
          </g>

          {/* Stock Boundary Outline (rendered above panel drop shadow so always crisp on Design, Blueprint & Toolpaths) */}
          <g pointerEvents="none">
            <rect
              x={stock.svgX}
              y={stock.svgY}
              width={stock.stockWidth}
              height={stock.stockHeight}
              fill="none"
              stroke={stock.fitsPlate ? '#0f766e' : '#d97706'}
              strokeWidth={1.8 * strokeInv}
              strokeDasharray={`${7 * strokeInv} ${3.5 * strokeInv}`}
            />
            <text
              x={stock.svgX + stock.stockWidth - 2 * strokeInv}
              y={stock.svgY + stock.stockHeight + 11.5 * strokeInv}
              textAnchor="end"
              fill={stock.fitsPlate ? '#0f766e' : '#b45309'}
              fontSize={9.2 * strokeInv}
              fontFamily="IBM Plex Mono, monospace"
              fontWeight={600}
            >
              STOCK · {formatDim(stock.stockWidth, unit)} × {formatDim(stock.stockHeight, unit)}
            </text>
          </g>

          {/* Plate Decorative Engraved Border */}
          {plate.borderEnabled && borderPath && (
            <path
              d={borderPath}
              fill="none"
              stroke={isBlueprint ? '#0284c7' : isToolpaths ? '#d97706' : material.engraveColor}
              strokeOpacity={isBlueprint || isToolpaths ? 0.85 : 0.72}
              strokeWidth={isToolpaths ? 0.35 : Math.max(0.35, cam.engraveToolDiameter * 0.7)}
              pointerEvents="none"
            />
          )}

          {/* Optional Engraved Header Title */}
          {headerPolylines.length > 0 && (
            <g pointerEvents="none">
              {headerPolylines.map((poly, i) => (
                <path
                  key={`hdr-${i}`}
                  d={polylineToSvgPath(poly, false)}
                  fill="none"
                  stroke={isBlueprint ? '#0284c7' : isToolpaths ? '#d97706' : material.engraveColor}
                  strokeWidth={Math.max(0.38, cam.engraveToolDiameter * 0.78) * (plate.headerBold ? 1.22 : 1)}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ))}
            </g>
          )}

          {/* Mounting Screw Holes */}
          {mountingHoles.map((hole, idx) => {
            const cskRadius = countersinkSpec.diameterMm / 2;
            const crossHalf = Math.max(plate.mountingHoleDiameter * 0.9, cskRadius + 1.2);
            return (
              <g key={`mnt-${idx}`} pointerEvents="none">
                {plate.mountingCountersink && (
                  <circle
                    cx={hole.x}
                    cy={hole.y}
                    r={cskRadius}
                    fill={
                      isBlueprint
                        ? 'none'
                        : isToolpaths
                          ? 'none'
                          : material.cutoutEdge
                    }
                    fillOpacity={isBlueprint || isToolpaths ? 0 : 0.28}
                    stroke={
                      isBlueprint
                        ? '#334155'
                        : isToolpaths
                          ? '#059669'
                          : material.cutoutEdge
                    }
                    strokeWidth={isBlueprint ? 0.85 * strokeInv : isToolpaths ? 0.85 * strokeInv : 0.35}
                    strokeDasharray={isToolpaths ? `${2.2 * strokeInv} ${1.6 * strokeInv}` : undefined}
                    strokeOpacity={isToolpaths ? 0.75 : 0.9}
                  />
                )}
                <circle
                  cx={hole.x}
                  cy={hole.y}
                  r={plate.mountingHoleDiameter / 2}
                  fill={isBlueprint || isToolpaths ? '#e2e8f0' : '#dce3ec'}
                  stroke={isBlueprint ? '#0f172a' : isToolpaths ? '#059669' : material.cutoutEdge}
                  strokeWidth={isBlueprint ? 1.1 * strokeInv : 0.35}
                />
                {isBlueprint && (
                  <>
                    <line
                      x1={hole.x - crossHalf}
                      y1={hole.y}
                      x2={hole.x + crossHalf}
                      y2={hole.y}
                      stroke="#64748b"
                      strokeWidth={0.6 * strokeInv}
                    />
                    <line
                      x1={hole.x}
                      y1={hole.y - crossHalf}
                      x2={hole.x}
                      y2={hole.y + crossHalf}
                      stroke="#64748b"
                      strokeWidth={0.6 * strokeInv}
                    />
                    {idx === 0 && plate.mountingCountersink && (
                      <text
                        x={hole.x + cskRadius + 1.6}
                        y={hole.y - cskRadius * 0.15}
                        fill="#334155"
                        fontSize={Math.max(2.0, Math.min(2.8, cskRadius * 0.65))}
                        fontFamily="IBM Plex Mono, monospace"
                        dominantBaseline="middle"
                      >
                        CSK Ø{formatDim(countersinkSpec.diameterMm, unit)}×{countersinkSpec.angleDeg}°
                      </text>
                    )}
                  </>
                )}
              </g>
            );
          })}

          {/* Switches & Engraved Labels */}
          {switches.map((sw) => {
            const { w, h, r } = getSwitchCutoutBounds(sw);
            const installed = getSwitchInstalledBounds(sw);
            const selected = sw.id === selectedId;
            const hasIssue =
              layoutIssues.outOfBoundsIds.has(sw.id) || layoutIssues.overlappingIds.has(sw.id);
            const eng = getSwitchEngravingPolylines(sw);
            const breaker = getBreakerHole(sw);
            const bRad = breaker ? breaker.diameter / 2 : 0;

            const hitPad = 2.5;
            const hitMinX =
              Math.min(
                sw.x - w / 2,
                eng.totalBounds.minX,
                breaker ? breaker.x - bRad : Infinity
              ) - hitPad;
            const hitMinY =
              Math.min(
                sw.y - h / 2,
                eng.totalBounds.minY,
                breaker ? breaker.y - bRad : Infinity
              ) - hitPad;
            const hitW =
              Math.max(
                sw.x + w / 2,
                eng.totalBounds.maxX,
                breaker ? breaker.x + bRad : -Infinity
              ) +
              hitPad -
              hitMinX;
            const hitH =
              Math.max(
                sw.y + h / 2,
                eng.totalBounds.maxY,
                breaker ? breaker.y + bRad : -Infinity
              ) +
              hitPad -
              hitMinY;

            return (
              <g
                key={sw.id}
                onPointerDown={(e) => handleSwitchPointerDown(e, sw)}
                className="cursor-move"
              >
                {/* Invisible hit box covering cutout + engraved label */}
                <rect
                  x={hitMinX}
                  y={hitMinY}
                  width={hitW}
                  height={hitH}
                  fill="transparent"
                />

                {/* Selection bounding highlight */}
                {(selected || hasIssue) && (
                  <rect
                    x={hitMinX}
                    y={hitMinY}
                    width={hitW}
                    height={hitH}
                    rx={1.5}
                    fill={selected ? 'rgba(2, 132, 199, 0.08)' : 'rgba(217, 119, 6, 0.08)'}
                    stroke={selected ? '#0284c7' : '#d97706'}
                    strokeWidth={1.3 * strokeInv}
                    strokeDasharray={selected ? undefined : `${3 * strokeInv} ${2 * strokeInv}`}
                    pointerEvents="none"
                  />
                )}

                {/* Switch Hole Cutout */}
                {sw.shape === 'circle' ? (
                  <circle
                    cx={sw.x}
                    cy={sw.y}
                    r={sw.diameter / 2}
                    fill={isBlueprint || isToolpaths ? '#f1f5f9' : '#e2e8f0'}
                    stroke={
                      isBlueprint
                        ? '#0f172a'
                        : isToolpaths
                          ? '#0284c7'
                          : hasIssue
                            ? '#d97706'
                            : material.cutoutEdge
                    }
                    strokeWidth={isBlueprint ? 1.2 * strokeInv : 0.45}
                  />
                ) : (
                  <rect
                    x={sw.x - w / 2}
                    y={sw.y - h / 2}
                    width={w}
                    height={h}
                    rx={r}
                    ry={r}
                    fill={isBlueprint || isToolpaths ? '#f1f5f9' : '#e2e8f0'}
                    stroke={
                      isBlueprint
                        ? '#0f172a'
                        : isToolpaths
                          ? '#0284c7'
                          : hasIssue
                            ? '#d97706'
                            : material.cutoutEdge
                    }
                    strokeWidth={isBlueprint ? 1.2 * strokeInv : 0.45}
                  />
                )}

                {/* Installed Switch Bezel / Flange Reference Outline */}
                {(isBlueprint || selected) && (
                  sw.shape === 'circle' ? (
                    <circle
                      cx={sw.x}
                      cy={sw.y}
                      r={installed.w / 2}
                      fill="none"
                      stroke={isBlueprint ? '#64748b' : '#94a3b8'}
                      strokeWidth={0.7 * strokeInv}
                      strokeDasharray={`${2.4 * strokeInv} ${1.8 * strokeInv}`}
                      opacity={0.75}
                      pointerEvents="none"
                    />
                  ) : (
                    <rect
                      x={sw.x - installed.w / 2}
                      y={sw.y - installed.h / 2}
                      width={installed.w}
                      height={installed.h}
                      rx={installed.r}
                      ry={installed.r}
                      fill="none"
                      stroke={isBlueprint ? '#64748b' : '#94a3b8'}
                      strokeWidth={0.7 * strokeInv}
                      strokeDasharray={`${2.4 * strokeInv} ${1.8 * strokeInv}`}
                      opacity={0.75}
                      pointerEvents="none"
                    />
                  )
                )}

                {/* Optional Push-to-Reset Marine Circuit Breaker Hole */}
                {breaker && (
                  <g pointerEvents="none">
                    <circle
                      cx={breaker.x}
                      cy={breaker.y}
                      r={breaker.diameter / 2}
                      fill={isBlueprint || isToolpaths ? '#f1f5f9' : '#e2e8f0'}
                      stroke={
                        isBlueprint
                          ? '#0f172a'
                          : isToolpaths
                            ? '#0284c7'
                            : hasIssue
                              ? '#d97706'
                              : material.cutoutEdge
                      }
                      strokeWidth={isBlueprint ? 1.15 * strokeInv : 0.45}
                    />
                    {(isBlueprint || selected) && (
                      <>
                        <circle
                          cx={breaker.x}
                          cy={breaker.y}
                          r={breaker.capDiameter / 2}
                          fill="none"
                          stroke="#64748b"
                          strokeWidth={0.7 * strokeInv}
                          strokeDasharray={`${2.2 * strokeInv} ${1.8 * strokeInv}`}
                          opacity={0.7}
                        />
                        <line
                          x1={breaker.x - breaker.capDiameter / 2 - 1.5}
                          y1={breaker.y}
                          x2={breaker.x + breaker.capDiameter / 2 + 1.5}
                          y2={breaker.y}
                          stroke="#0284c7"
                          strokeWidth={0.65 * strokeInv}
                          strokeDasharray={`${2.4 * strokeInv} ${1.8 * strokeInv}`}
                          opacity={0.75}
                        />
                        <line
                          x1={breaker.x}
                          y1={sw.y}
                          x2={breaker.x}
                          y2={breaker.y + breaker.capDiameter / 2 + 1.5}
                          stroke="#0284c7"
                          strokeWidth={0.6 * strokeInv}
                          strokeDasharray={`${2.4 * strokeInv} ${1.8 * strokeInv}`}
                          opacity={0.6}
                        />
                      </>
                    )}
                    {isBlueprint && (
                      <text
                        x={breaker.x}
                        y={breaker.y + breaker.capDiameter / 2 + 2.4}
                        textAnchor="middle"
                        dominantBaseline="hanging"
                        fill="#334155"
                        fontSize={Math.max(1.8, Math.min(2.6, breaker.diameter * 0.24))}
                        fontFamily="IBM Plex Mono, monospace"
                      >
                        Ø{formatDim(breaker.diameter, unit)} CB (cap Ø{formatDim(breaker.capDiameter, unit)})
                      </text>
                    )}
                  </g>
                )}

                {/* Subtle center crosshairs in Blueprint or when selected */}
                {(isBlueprint || selected) && (
                  <g pointerEvents="none" opacity={0.75}>
                    <line
                      x1={sw.x - w / 2 - 2.2}
                      y1={sw.y}
                      x2={sw.x + w / 2 + 2.2}
                      y2={sw.y}
                      stroke="#0284c7"
                      strokeWidth={0.7 * strokeInv}
                      strokeDasharray={`${3 * strokeInv} ${2 * strokeInv}`}
                    />
                    <line
                      x1={sw.x}
                      y1={sw.y - h / 2 - 2.2}
                      x2={sw.x}
                      y2={sw.y + h / 2 + 2.2}
                      stroke="#0284c7"
                      strokeWidth={0.7 * strokeInv}
                      strokeDasharray={`${3 * strokeInv} ${2 * strokeInv}`}
                    />
                  </g>
                )}

                {/* Single-stroke Engraved Vector Text & Optional Rule/Frame */}
                <g pointerEvents="none">
                  {eng.polylines.map((poly, idx) => (
                    <path
                      key={`en-${sw.id}-${idx}`}
                      d={polylineToSvgPath(poly, false)}
                      fill="none"
                      stroke={
                        isBlueprint
                          ? '#0369a1'
                          : isToolpaths
                            ? '#d97706'
                            : material.engraveColor
                      }
                      strokeWidth={Math.max(0.38, cam.engraveToolDiameter * 0.8) * (sw.labelBold ? 1.22 : 1)}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  ))}
                </g>

                {/* Blueprint hole size callout */}
                {isBlueprint && (() => {
                  const uMark = unit === 'in' ? '"' : '';
                  if (sw.shape === 'circle') {
                    const fs = Math.max(1.8, Math.min(3.2, w * (unit === 'in' ? 0.145 : 0.16)));
                    return (
                      <text
                        x={sw.x}
                        y={sw.y}
                        textAnchor="middle"
                        dominantBaseline="middle"
                        fill="#334155"
                        fontSize={fs}
                        fontFamily="IBM Plex Mono, monospace"
                        pointerEvents="none"
                      >
                        {`Ø${formatCoord(sw.diameter, unit)}${uMark}`}
                      </text>
                    );
                  }
                  if (unit === 'in' && h >= w) {
                    const fs = Math.max(1.9, Math.min(3.0, w * 0.145));
                    return (
                      <text
                        x={sw.x}
                        y={sw.y}
                        textAnchor="middle"
                        dominantBaseline="middle"
                        fill="#334155"
                        fontSize={fs}
                        fontFamily="IBM Plex Mono, monospace"
                        pointerEvents="none"
                      >
                        <tspan x={sw.x} dy={-fs * 0.62}>{`${formatCoord(w, unit)}"`}</tspan>
                        <tspan x={sw.x} dy={fs * 1.24}>{`×${formatCoord(h, unit)}"`}</tspan>
                      </text>
                    );
                  }
                  const fs = Math.max(1.8, Math.min(3.2, w * (unit === 'in' ? 0.11 : 0.16)));
                  return (
                    <text
                      x={sw.x}
                      y={sw.y}
                      textAnchor="middle"
                      dominantBaseline="middle"
                      fill="#334155"
                      fontSize={fs}
                      fontFamily="IBM Plex Mono, monospace"
                      pointerEvents="none"
                    >
                      {`${formatCoord(w, unit)}${uMark}×${formatCoord(h, unit)}${uMark}`}
                    </text>
                  );
                })()}
              </g>
            );
          })}

          {/* Toolpaths Overlay */}
          {isToolpaths && (
            <g pointerEvents="none">
              {/* Live Stock Material Removal Simulation */}
              {showStockRemoval && (
                <g>
                  {/* Unmachined raw stock sheet */}
                  <rect
                    x={stock.svgX}
                    y={stock.svgY}
                    width={stock.stockWidth}
                    height={stock.stockHeight}
                    rx={1.2}
                    ry={1.2}
                    fill={
                      plate.materialId === 'carbon-fiber'
                        ? 'url(#carbon-pattern)'
                        : 'url(#panel-grad)'
                    }
                    stroke={stock.fitsPlate ? '#0f766e' : '#d97706'}
                    strokeWidth={1.6 * strokeInv}
                    strokeDasharray={`${5 * strokeInv} ${3.5 * strokeInv}`}
                    opacity={0.96}
                  />
                  {(plate.materialId === 'brushed-aluminum' ||
                    plate.materialId === 'black-anodized' ||
                    plate.materialId === 'red-anodized' ||
                    plate.materialId === 'blue-anodized' ||
                    plate.materialId === 'brushed-brass') && (
                    <rect
                      x={stock.svgX}
                      y={stock.svgY}
                      width={stock.stockWidth}
                      height={stock.stockHeight}
                      fill="url(#brushed-pattern)"
                      opacity={0.9}
                    />
                  )}
                  {plate.materialId === 'teak-wood' && (
                    <rect
                      x={stock.svgX}
                      y={stock.svgY}
                      width={stock.stockWidth}
                      height={stock.stockHeight}
                      fill="url(#teak-pattern)"
                      opacity={0.9}
                    />
                  )}

                  {/* Subtle un-cut finished panel outline reference on top of raw stock */}
                  <rect
                    x={0}
                    y={0}
                    width={plate.width}
                    height={plate.height}
                    rx={plate.cornerRadius}
                    ry={plate.cornerRadius}
                    fill="none"
                    stroke="#ffffff"
                    strokeOpacity={0.22}
                    strokeWidth={0.85 * strokeInv}
                    strokeDasharray={`${3.5 * strokeInv} ${2.5 * strokeInv}`}
                  />

                  {/* Progressively carved material grooves & through-cuts */}
                  {simData.segRanges.map((item) => {
                    if (simTargetDist < item.startDist) return null;
                    const localCut = Math.max(0, simTargetDist - item.startDist);
                    const done = simTargetDist >= item.endDist - 0.01;
                    const { seg, pts, cutLen } = item;

                    if (seg.kind === 'engrave') {
                      const d = done
                        ? polylineToSvgPath(seg.points, seg.closed)
                        : buildCarvedPath(pts, localCut, []);
                      if (!d) return null;
                      return (
                        <path
                          key={`rm-${seg.id}`}
                          d={d}
                          fill="none"
                          stroke={material.engraveColor}
                          strokeWidth={Math.max(0.55, cam.engraveToolDiameter * 1.15)}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      );
                    }

                    if (seg.kind === 'chamfer') {
                      const d = done
                        ? polylineToSvgPath(seg.points, seg.closed)
                        : buildCarvedPath(pts, localCut, []);
                      if (!d) return null;
                      const bevelW = Math.max(0.9, (chamferMetrics?.bevelWidthMm ?? 0.8) * 1.9);
                      return (
                        <g key={`rm-${seg.id}`}>
                          <path
                            d={d}
                            fill="none"
                            stroke="#0f172a"
                            strokeOpacity={0.35}
                            strokeWidth={bevelW + 0.35}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                          <path
                            d={d}
                            fill="none"
                            stroke="#ddd6fe"
                            strokeOpacity={0.82}
                            strokeWidth={bevelW}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </g>
                      );
                    }

                    if (seg.kind === 'countersink') {
                      const csk = getCountersinkToolpathMetrics(plate, cam);
                      const cx =
                        pts.length === 1
                          ? pts[0].x
                          : pts.reduce((sum, p) => sum + p.x, 0) / pts.length;
                      const cy =
                        pts.length === 1
                          ? pts[0].y
                          : pts.reduce((sum, p) => sum + p.y, 0) / pts.length;
                      const prog = done ? 1 : Math.max(0.2, Math.min(1, localCut / Math.max(0.1, cutLen)));
                      const r = (csk.cs.diameterMm / 2) * prog;
                      return (
                        <g key={`rm-${seg.id}`}>
                          <circle
                            cx={cx}
                            cy={cy}
                            r={r}
                            fill="#cbd5e1"
                            fillOpacity={0.8}
                            stroke="#0f172a"
                            strokeOpacity={0.45}
                            strokeWidth={0.35}
                          />
                        </g>
                      );
                    }

                    const isPerim = seg.kind === 'perimeter';
                    const segTabs = isPerim && cam.useTabs ? perimeterTabs : [];
                    const skipTabs = segTabs.length > 0;
                    const d =
                      done && !skipTabs
                        ? polylineToSvgPath(seg.points, seg.closed)
                        : buildCarvedPath(pts, done ? cutLen : localCut, segTabs);
                    if (!d) return null;
                    const kerf = Math.max(0.6, cam.cutToolDiameter);

                    return (
                      <g key={`rm-${seg.id}`}>
                        {/* When an internal cutout/hole finishes, expose spoilboard inside the dropped slug */}
                        {done && !isPerim && seg.closed && seg.points.length > 2 && (
                          <path
                            d={polylineToSvgPath(seg.points, true)}
                            fill="url(#spoilboard-pattern)"
                            stroke="none"
                          />
                        )}
                        {/* Slight dark bevel rim around milled edge */}
                        <path
                          d={d}
                          fill="none"
                          stroke="#0f172a"
                          strokeOpacity={0.42}
                          strokeWidth={kerf + 0.45}
                          strokeLinecap={skipTabs ? 'butt' : 'round'}
                          strokeLinejoin="round"
                        />
                        {/* Full-width physical end-mill kerf revealing spoilboard */}
                        <path
                          d={d}
                          fill="none"
                          stroke="url(#spoilboard-pattern)"
                          strokeWidth={kerf}
                          strokeLinecap={skipTabs ? 'butt' : 'round'}
                          strokeLinejoin="round"
                        />
                      </g>
                    );
                  })}
                </g>
              )}

              {/* Rapid G0 travel moves */}
              {rapidSegments.map((rm, i) => (
                <line
                  key={`rap-${i}`}
                  x1={rm.from.x}
                  y1={rm.from.y}
                  x2={rm.to.x}
                  y2={rm.to.y}
                  stroke="#94a3b8"
                  strokeWidth={0.8 * strokeInv}
                  strokeDasharray={`${3 * strokeInv} ${3 * strokeInv}`}
                  opacity={showStockRemoval ? 0.35 : 0.75}
                />
              ))}

              {/* Tool-center compensated cut paths */}
              {segments.map((seg) => (
                <path
                  key={seg.id}
                  d={polylineToSvgPath(seg.points, seg.closed)}
                  fill="none"
                  stroke={toolColor(seg.kind)}
                  strokeWidth={
                    seg.kind === 'engrave'
                      ? Math.max(0.35, 1.0 * strokeInv)
                      : Math.max(0.5, 1.6 * strokeInv)
                  }
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  opacity={showStockRemoval ? 0.48 : 1}
                />
              ))}

              {/* Holding tab markers on outer perimeter (4 centered per side, or 6: 2 per long side, 1 centered per short side) */}
              {perimeterTabs.map((tab, idx) => {
                const isHorizontal = tab.side === 'top' || tab.side === 'bottom';
                const bw = isHorizontal ? tab.physicalWidth : 2.6;
                const bh = isHorizontal ? 2.6 : tab.physicalWidth;
                return (
                  <g key={`tab-${idx}`}>
                    <rect
                      x={tab.x - bw / 2}
                      y={tab.y - bh / 2}
                      width={bw}
                      height={bh}
                      rx={0.9}
                      fill="#fef3c7"
                      stroke="#d97706"
                      strokeWidth={1.1 * strokeInv}
                    />
                  </g>
                );
              })}

              {/* Simulated Spindle Tool Head */}
              {activeSimPoint && (
                <g transform={`translate(${activeSimPoint.x}, ${activeSimPoint.y})`}>
                  <circle
                    cx={0}
                    cy={0}
                    r={
                      activeSimPoint.kind === 'engrave'
                        ? Math.max(1.2, cam.engraveToolDiameter)
                        : activeSimPoint.kind === 'chamfer' || activeSimPoint.kind === 'countersink'
                          ? (cam.chamferToolDiameter ?? 6.35) / 2
                          : cam.cutToolDiameter / 2
                    }
                    fill="#0284c7"
                    fillOpacity={0.35}
                    stroke="#0369a1"
                    strokeWidth={1.6 * strokeInv}
                  />
                  <circle cx={0} cy={0} r={1.8 * strokeInv} fill="#0f172a" />
                </g>
              )}
            </g>
          )}

          {/* Blueprint Overall Dimension Callouts */}
          {isBlueprint && (
            <g pointerEvents="none" fill="#0f172a" stroke="#475569" strokeWidth={0.9 * strokeInv}>
              {/* Width Dimension Line */}
              <line x1={0} y1={-12 * strokeInv} x2={plate.width} y2={-12 * strokeInv} />
              <line x1={0} y1={-2} x2={0} y2={-17 * strokeInv} strokeOpacity={0.5} />
              <line x1={plate.width} y1={-2} x2={plate.width} y2={-17 * strokeInv} strokeOpacity={0.5} />
              <text
                x={plate.width / 2}
                y={-18 * strokeInv}
                textAnchor="middle"
                stroke="none"
                fontSize={11 * strokeInv}
                fontFamily="IBM Plex Mono, monospace"
                fontWeight={600}
              >
                {formatDim(plate.width, unit)}
              </text>

              {/* Height Dimension Line */}
              <line x1={plate.width + 12 * strokeInv} y1={0} x2={plate.width + 12 * strokeInv} y2={plate.height} />
              <line x1={plate.width + 2} y1={0} x2={plate.width + 17 * strokeInv} y2={0} strokeOpacity={0.5} />
              <line x1={plate.width + 2} y1={plate.height} x2={plate.width + 17 * strokeInv} y2={plate.height} strokeOpacity={0.5} />
              <text
                x={plate.width + 20 * strokeInv}
                y={plate.height / 2}
                textAnchor="middle"
                stroke="none"
                fontSize={11 * strokeInv}
                fontFamily="IBM Plex Mono, monospace"
                fontWeight={600}
                transform={`rotate(90, ${plate.width + 20 * strokeInv}, ${plate.height / 2})`}
              >
                {formatDim(plate.height, unit)}
              </text>
            </g>
          )}

          {/* Active Smart Alignment Guides */}
          {guides.map((g, i) =>
            g.axis === 'x' ? (
              <line
                key={`gx-${i}`}
                x1={g.pos}
                y1={-12}
                x2={g.pos}
                y2={plate.height + 12}
                stroke="#0284c7"
                strokeWidth={1.1 * strokeInv}
                strokeDasharray={`${4 * strokeInv} ${3 * strokeInv}`}
                pointerEvents="none"
              />
            ) : (
              <line
                key={`gy-${i}`}
                x1={-12}
                y1={g.pos}
                x2={plate.width + 12}
                y2={g.pos}
                stroke="#0284c7"
                strokeWidth={1.1 * strokeInv}
                strokeDasharray={`${4 * strokeInv} ${3 * strokeInv}`}
                pointerEvents="none"
              />
            )
          )}
        </g>

        {/* Crisp Screen-Space Rulers (Top & Left) */}
        <g pointerEvents="none">
          <rect x={0} y={0} width={viewportSize.w} height={22} fill="#f8fafc" stroke="#e2e8f0" strokeWidth={1} />
          <rect x={0} y={0} width={28} height={viewportSize.h} fill="#f8fafc" stroke="#e2e8f0" strokeWidth={1} />
          {xTicks.map((x) => {
            const sx = originOffsetX + x * effectiveScale;
            if (sx < 30 || sx > viewportSize.w - 6) return null;
            return (
              <g key={`tx-${x}`}>
                <line x1={sx} y1={16} x2={sx} y2={22} stroke="#94a3b8" strokeWidth={1} />
                <text
                  x={sx + 3}
                  y={13}
                  fontSize={9}
                  fontFamily="IBM Plex Mono, monospace"
                  fill="#64748b"
                >
                  {unit === 'in' ? (x / 25.4).toFixed(1) : x}
                </text>
              </g>
            );
          })}
          {yTicks.map((y) => {
            const sy = originOffsetY + y * effectiveScale;
            if (sy < 26 || sy > viewportSize.h - 6) return null;
            return (
              <g key={`ty-${y}`}>
                <line x1={22} y1={sy} x2={28} y2={sy} stroke="#94a3b8" strokeWidth={1} />
                <text
                  x={4}
                  y={sy + 3}
                  fontSize={9}
                  fontFamily="IBM Plex Mono, monospace"
                  fill="#64748b"
                >
                  {unit === 'in' ? (y / 25.4).toFixed(1) : y}
                </text>
              </g>
            );
          })}
          <rect x={0} y={0} width={28} height={22} fill="#f1f5f9" stroke="#e2e8f0" strokeWidth={1} />
          <text
            x={14}
            y={14}
            textAnchor="middle"
            fontSize={8.5}
            fontFamily="IBM Plex Mono, monospace"
            fill="#475569"
          >
            {unit}
          </text>
        </g>
      </svg>

      {/* Bottom Floating Legend / Toolpath Simulation Bar */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-10 flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 px-3.5 py-2 bg-white/95 backdrop-blur border border-slate-200 rounded-lg shadow-xs max-w-[94%]">
        {isToolpaths ? (
          <>
            <button
              type="button"
              onClick={() => {
                if (simProgress >= 1) setSimProgress(0);
                setSimPlaying((p) => !p);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-white bg-sky-700 hover:bg-sky-800 rounded cursor-pointer whitespace-nowrap"
            >
              {simPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {simPlaying ? 'Pause' : 'Simulate'}
            </button>
            <button
              type="button"
              onClick={() => {
                setSimPlaying(false);
                setSimProgress(0);
              }}
              aria-label="Reset simulation"
              className="p-1 text-slate-500 hover:text-slate-900 rounded cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.002}
              value={simProgress}
              onChange={(e) => {
                setSimPlaying(false);
                setSimProgress(parseFloat(e.target.value));
              }}
              className="w-36 accent-sky-700"
            />
            <span className="text-[11px] font-mono text-slate-600 tabular-nums whitespace-nowrap">
              {Math.round(simProgress * 100)}%
            </span>
            {activeToolLabel && simProgress > 0 && (
              <span className="px-1.5 py-0.5 text-[10px] font-mono font-medium text-slate-700 bg-slate-100 rounded whitespace-nowrap">
                {activeToolLabel}
              </span>
            )}
            <button
              type="button"
              onClick={() => setShowStockRemoval((v) => !v)}
              title="Toggle live stock material removal simulation"
              className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border transition-colors cursor-pointer whitespace-nowrap ${
                showStockRemoval
                  ? 'bg-slate-900 border-slate-900 text-white'
                  : 'bg-white border-slate-200 text-slate-600 hover:text-slate-900'
              }`}
            >
              <Layers className="w-3 h-3" />
              Stock Removal
            </button>
            <span className="inline-flex items-center gap-3 pl-2.5 border-l border-slate-200 text-[11px] text-slate-700 whitespace-nowrap">
              <span className="flex items-center gap-1.5 font-medium" title="Raw stock boundary around finished panel">
                <i className={`w-3.5 border-t-2 border-dashed inline-block ${stock.fitsPlate ? 'border-teal-700' : 'border-amber-600'}`} />
                Stock
              </span>
              <span className="flex items-center gap-1">
                <i className="w-2.5 border-t border-dashed border-slate-400 inline-block" /> Z1 Bed
              </span>
              <span className="flex items-center gap-1" title="Makera Z1 bed anchor point (0,0 = bottom-left)">
                <i className="w-2 h-2 border border-violet-700 bg-violet-600/20 rotate-45 inline-block" /> Anchor
              </span>
              <span className="flex items-center gap-1">
                <i className="w-2.5 h-0.5 bg-amber-600 inline-block" /> Engrave
              </span>
              {hasOp2 && (
                <span className="flex items-center gap-1">
                  <i className="w-2.5 h-0.5 bg-violet-600 inline-block" /> {cam.chamferEnabled && plate.mountingCountersink ? 'Chamfer / CSK' : cam.chamferEnabled ? 'Chamfer' : 'CSK'}
                </span>
              )}
              <span className="flex items-center gap-1">
                <i className="w-2.5 h-0.5 bg-sky-600 inline-block" /> Cutouts
              </span>
              <span className="flex items-center gap-1">
                <i className="w-2.5 h-0.5 bg-emerald-600 inline-block" /> Mount
              </span>
              <span className="flex items-center gap-1">
                <i className="w-2.5 h-0.5 bg-red-600 inline-block" /> Perimeter
              </span>
            </span>
          </>
        ) : (
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] text-slate-600 whitespace-nowrap">
            <span className="inline-flex items-center gap-3 pr-2.5 border-r border-slate-200 text-slate-700">
              <span className="flex items-center gap-1.5 font-medium" title="Raw stock boundary around finished panel">
                <i className={`w-3.5 border-t-2 border-dashed inline-block ${stock.fitsPlate ? 'border-teal-700' : 'border-amber-600'}`} />
                Stock ({formatDim(stock.stockWidth, unit)} × {formatDim(stock.stockHeight, unit)})
              </span>
              <span className="flex items-center gap-1" title="Makera Z1 200 × 200 mm work envelope">
                <i className={`w-3 border-t border-dashed inline-block ${bedFits ? 'border-slate-400' : 'border-amber-600'}`} />
                Z1 Bed
              </span>
              <span className="flex items-center gap-1" title="Makera Z1 bed anchor point (0,0 = bottom-left corner)">
                <i className="w-2 h-2 border border-violet-700 bg-violet-600/20 rotate-45 inline-block" />
                Anchor
              </span>
              <span className="flex items-center gap-1" title="Finished cut panel outline">
                <i className="w-3 h-2 border border-slate-900 bg-slate-200/70 rounded-[1px] inline-block" />
                Panel
              </span>
            </span>
            <span className="font-mono tabular-nums text-slate-900">
              {formatDim(plate.width, unit)} × {formatDim(plate.height, unit)} × {formatDim(plate.thickness, unit)}
            </span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span>{material.shortName}</span>
            <span aria-hidden="true" className="text-slate-300 hidden xl:inline">·</span>
            <span className="hidden xl:inline">Drag switches · Arrows to nudge</span>
          </div>
        )}
      </div>
    </div>
  );
}
