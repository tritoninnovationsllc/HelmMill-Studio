import { useMemo, useState } from 'react';
import { Check, Copy, Download, FileBox, FileCode2, FileJson, X } from 'lucide-react';
import { generateCadObj } from '../lib/cadObj';
import {
  downloadTextFile,
  GcodeExportMode,
  generateDxfExport,
  generateGcode,
  generateSvgExport,
  hasChamferOperation,
  hasCountersinkToolpath,
  sanitizeFileSlug,
} from '../lib/camEngine';
import { getStockPlacement } from '../lib/geometry';
import { downloadBinaryFile, generateMakeraMks } from '../lib/mksExport';
import { ComputedJobStats, PanelProject } from '../types/panel';

interface ExportModalProps {
  project: PanelProject;
  stats: ComputedJobStats;
  onClose: () => void;
}

export function ExportModal({ project, stats, onClose }: ExportModalProps) {
  const [gcodeMode, setGcodeMode] = useState<GcodeExportMode>('combined');
  const [copied, setCopied] = useState(false);
  const [mksBusy, setMksBusy] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const gcode = useMemo(
    () => generateGcode(project, gcodeMode),
    [project, gcodeMode]
  );

  const slug = sanitizeFileSlug(project.plate.name);
  const lineCount = useMemo(() => gcode.split('\n').length, [gcode]);
  const stock = useMemo(
    () => getStockPlacement(project.plate, project.cam),
    [project.plate, project.cam]
  );

  const hasCskOp = hasCountersinkToolpath(project.plate);
  const hasOp2 = hasChamferOperation(project.plate, project.cam);
  const op2Label =
    project.cam.chamferEnabled && hasCskOp
      ? 'Chamfer & Countersinks'
      : project.cam.chamferEnabled
        ? 'Chamfer Bevel'
        : 'Countersinks';

  const handleDownloadGcode = (mode: GcodeExportMode) => {
    const suffix =
      mode === 'combined'
        ? 'makera-z1-full.nc'
        : mode === 'engrave'
          ? '01-engrave-vbit.nc'
          : mode === 'chamfer'
            ? project.cam.chamferEnabled
              ? hasCskOp
                ? '02-chamfer-countersink.nc'
                : '02-chamfer-bevel.nc'
              : '02-countersinks.nc'
            : hasOp2
              ? '03-cutouts-endmill.nc'
              : '02-cutouts-endmill.nc';
    downloadTextFile(`${slug}-${suffix}`, generateGcode(project, mode));
  };

  const handleDownloadSvg = () => {
    downloadTextFile(`${slug}-1to1.svg`, generateSvgExport(project), 'image/svg+xml');
  };

  const handleDownloadDxf = () => {
    downloadTextFile(`${slug}-r12.dxf`, generateDxfExport(project), 'application/dxf');
  };

  const handleDownloadObj = () => {
    downloadTextFile(
      `${slug}-3d.obj`,
      generateCadObj(project.plate, project.switches, project.customer),
      'text/plain;charset=utf-8'
    );
  };

  const handleDownloadMks = async () => {
    setMksBusy(true);
    setExportError(null);
    try {
      const mksBytes = await generateMakeraMks(project);
      downloadBinaryFile(`${slug}.mks`, mksBytes, 'application/zip');
    } catch (err) {
      setExportError(
        err instanceof Error ? err.message : 'Could not generate Makera Studio (.mks) file.'
      );
    } finally {
      setMksBusy(false);
    }
  };

  const handleDownloadJson = () => {
    downloadTextFile(
      `${slug}.panel.json`,
      JSON.stringify(project, null, 2),
      'application/json'
    );
  };

  const handleCopy = async () => {
    await navigator.clipboard.writeText(gcode);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[88vh] bg-white rounded-lg border border-slate-200 shadow-xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Export for Makera Z1
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {project.plate.name} · Panel {project.plate.width.toFixed(1)} × {project.plate.height.toFixed(1)} mm · Stock {stock.stockWidth.toFixed(1)} × {stock.stockHeight.toFixed(1)} × {project.plate.thickness.toFixed(1)} mm · Est. {stats.estimatedMinutes.toFixed(1)} min
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export modal"
            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-12 divide-y md:divide-y-0 md:divide-x divide-slate-200 overflow-hidden">
          {/* Left Download Options */}
          <div className="md:col-span-5 p-5 overflow-y-auto space-y-5">
            {!stats.fitsMakeraZ1 && (
              <div className="p-3 rounded border border-amber-200 bg-amber-50 text-xs text-amber-900 leading-relaxed">
                Warning: Stock or plate exceeds the Makera Z1 200 × 200 mm bed area. Reduce size or tile your cut before running.
              </div>
            )}
            {!stats.stockFitsPlate && (
              <div className="p-3 rounded border border-amber-200 bg-amber-50 text-xs text-amber-900 leading-relaxed">
                Warning: Finished plate extends outside the configured stock ({stock.stockWidth.toFixed(1)} × {stock.stockHeight.toFixed(1)} mm). Increase stock size or adjust offsets.
              </div>
            )}

            <div className="space-y-2.5">
              <h3 className="text-xs font-semibold text-slate-900">
                Ready-to-Mill G-Code (.nc)
              </h3>
              <p className="text-[11px] text-slate-600 leading-relaxed">
                Makera Z1 compatible millimeters (G21), with automatic inside/outside tool offset compensation. Separate files work cleanly with the Z1 lever quick-change system.
              </p>

              <div className="space-y-2 pt-1">
                <button
                  type="button"
                  onClick={() => handleDownloadGcode('engrave')}
                  className="w-full flex items-center justify-between px-3 py-2.5 text-left border border-slate-200 hover:border-sky-400 hover:bg-sky-50/50 rounded-md transition-colors cursor-pointer"
                >
                  <div>
                    <div className="text-xs font-semibold text-slate-900">
                      01. Engraving Pass (.nc)
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                      T1 · {project.cam.engraveToolDiameter}mm bit · {project.cam.engraveDepth}mm depth · {project.cam.engraveRpm} RPM
                    </div>
                  </div>
                  <Download className="w-4 h-4 text-sky-700 shrink-0" />
                </button>

                {hasOp2 && (
                  <button
                    type="button"
                    onClick={() => handleDownloadGcode('chamfer')}
                    className="w-full flex items-center justify-between px-3 py-2.5 text-left border border-slate-200 hover:border-violet-400 hover:bg-violet-50/50 rounded-md transition-colors cursor-pointer"
                  >
                    <div>
                      <div className="text-xs font-semibold text-slate-900">
                        02. {op2Label} (.nc)
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                        T2 · {project.cam.chamferToolDiameter ?? 6.35}mm {project.cam.chamferAngle ?? 90}° bit
                        {project.cam.chamferEnabled ? ` · ${project.cam.chamferDepth ?? 0.8}mm bevel` : ''}
                        {hasCskOp ? ' · CSK holes' : ''} · {project.cam.chamferRpm ?? project.cam.cutRpm} RPM
                      </div>
                    </div>
                    <Download className="w-4 h-4 text-violet-700 shrink-0" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => handleDownloadGcode('cutouts')}
                  className="w-full flex items-center justify-between px-3 py-2.5 text-left border border-slate-200 hover:border-sky-400 hover:bg-sky-50/50 rounded-md transition-colors cursor-pointer"
                >
                  <div>
                    <div className="text-xs font-semibold text-slate-900">
                      {hasOp2 ? '03.' : '02.'} Cutouts &amp; Profile (.nc)
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                      {hasOp2 ? 'T3' : 'T2'} · {project.cam.cutToolDiameter}mm end mill · {project.cam.cutStepdown}mm/pass · {project.cam.useTabs ? '6 tabs' : 'no tabs'}
                    </div>
                  </div>
                  <Download className="w-4 h-4 text-sky-700 shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => handleDownloadGcode('combined')}
                  className="w-full flex items-center justify-between px-3 py-2.5 text-left border border-sky-700 bg-sky-700 hover:bg-sky-800 text-white rounded-md transition-colors cursor-pointer"
                >
                  <div>
                    <div className="text-xs font-semibold">
                      Combined Program (.nc)
                    </div>
                    <div className="text-[11px] text-sky-100">
                      {hasOp2
                        ? 'M600 pause + M6 T1 / T2 / T3 tool changes'
                        : 'M600 pause + M6 T1 / T2 tool change'}
                    </div>
                  </div>
                  <Download className="w-4 h-4 shrink-0" />
                </button>
              </div>
            </div>

            <div className="pt-4 border-t border-slate-200 space-y-2">
              <h3 className="text-xs font-semibold text-slate-900">
                Makera Studio Project (.mks)
              </h3>
              <button
                type="button"
                onClick={handleDownloadMks}
                disabled={mksBusy}
                className="w-full flex items-center justify-between px-3 py-2.5 text-left border border-slate-300 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white rounded-md transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <FileBox className="w-4 h-4 text-sky-300 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold">
                      {mksBusy ? 'Building .mks Project…' : 'Makera Studio Project (.mks)'}
                    </div>
                    <div className="text-[11px] text-slate-300">
                      Z1 stock, layers, toolpaths & preview
                    </div>
                  </div>
                </div>
                <Download className="w-4 h-4 text-slate-200 shrink-0" />
              </button>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Includes stock setup, Engraving, Cutouts, Mounting Holes, and Perimeter layers, plus linked 2D contour toolpaths (tools, depths, feeds, safe Z, tabs) and 3D toolpath geometry. In Makera Studio, verify each tool’s <strong>Feed Rate</strong> and <strong>Plunge Rate</strong> are non-zero and click <strong>Recalculate</strong> before generating Z1 G-code (or download our ready-to-mill <strong>.nc</strong> files above directly).
              </p>
              {exportError && (
                <div className="p-2 rounded border border-red-200 bg-red-50 text-[11px] text-red-800">
                  {exportError}
                </div>
              )}
            </div>

            <div className="pt-4 border-t border-slate-200 space-y-2.5">
              <h3 className="text-xs font-semibold text-slate-900">
                CAD Vectors (for MakeraCAM / Fusion 360)
              </h3>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={handleDownloadSvg}
                  className="flex items-center justify-center gap-1 px-2 py-2 text-xs font-medium text-slate-800 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md cursor-pointer"
                >
                  <FileCode2 className="w-3.5 h-3.5 text-slate-600" />
                  SVG
                </button>
                <button
                  type="button"
                  onClick={handleDownloadDxf}
                  className="flex items-center justify-center gap-1 px-2 py-2 text-xs font-medium text-slate-800 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md cursor-pointer"
                >
                  <FileCode2 className="w-3.5 h-3.5 text-slate-600" />
                  DXF
                </button>
                <button
                  type="button"
                  onClick={handleDownloadObj}
                  className="flex items-center justify-center gap-1 px-2 py-2 text-xs font-medium text-slate-800 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md cursor-pointer"
                >
                  <FileCode2 className="w-3.5 h-3.5 text-slate-600" />
                  3D OBJ
                </button>
              </div>
              <button
                type="button"
                onClick={handleDownloadJson}
                className="w-full flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 border border-slate-200 rounded-md cursor-pointer"
              >
                <FileJson className="w-3.5 h-3.5 text-slate-500" />
                Save Project File (.panel.json)
              </button>
            </div>

            <div className="pt-4 border-t border-slate-200 text-[11px] text-slate-600 space-y-1">
              <div className="font-semibold text-slate-800">Before Milling Checklist</div>
              <div>1. Secure stock flat on wasteboard with clamps or double-sided tape.</div>
              <div>2. Set work origin to {project.cam.origin === 'bottom-left' ? 'bottom-left corner of the stock' : 'center of the stock'} and probe Z top surface.</div>
              <div>3. Run 01 (T1) first{hasOp2 ? `, then 02 (T2 ${op2Label.toLowerCase()}), then 03 (T3 end mill)` : ', then 02 (T2 end mill)'}. If the Z1 prompts for the previous tool first, it is unloading the tool still registered in spindle memory before asking for the next one.</div>
            </div>
          </div>

          {/* Right Live G-Code Preview */}
          <div className="md:col-span-7 flex flex-col min-h-0 bg-slate-950 text-slate-100">
            <div className="px-4 py-2.5 border-b border-slate-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1 bg-slate-900 p-0.5 rounded">
                {(
                  [
                    { id: 'combined', label: 'Combined' },
                    { id: 'engrave', label: 'Engrave' },
                    ...(hasOp2
                      ? [{ id: 'chamfer' as const, label: hasCskOp && !project.cam.chamferEnabled ? 'CSK' : 'Chamfer' }]
                      : []),
                    { id: 'cutouts', label: 'Cutouts' },
                  ] as Array<{ id: GcodeExportMode; label: string }>
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setGcodeMode(m.id)}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                      gcodeMode === m.id
                        ? 'bg-slate-700 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-3">
                <span className="text-[11px] font-mono tabular-nums text-slate-400">
                  {lineCount.toLocaleString()} lines
                </span>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-800 rounded cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>

            <pre className="flex-1 min-h-[260px] overflow-auto p-4 text-[11px] leading-relaxed font-mono text-slate-200 selection:bg-sky-700">
              {gcode.slice(0, 28000)}
              {gcode.length > 28000
                ? `\n\n... (${gcode.length.toLocaleString()} bytes total — download .nc file for complete program)`
                : ''}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
