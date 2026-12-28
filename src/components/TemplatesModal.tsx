import React, { useRef } from 'react';
import { Trash2, Upload, X } from 'lucide-react';
import { MATERIAL_SPECS, STARTER_TEMPLATES } from '../data/presets';
import { parseImportedPanelFile } from '../lib/cadObj';
import {
  getBreakerHole,
  getSwitchCutoutBounds,
  getSwitchEngravingPolylines,
  polylineToSvgPath,
} from '../lib/geometry';
import { PanelProject } from '../types/panel';

interface TemplatesModalProps {
  savedProjects: PanelProject[];
  onLoadProject: (project: PanelProject) => void;
  onDeleteSaved: (id: string) => void;
  onSaveCurrentAsCopy: () => void;
  onImportJson: (project: PanelProject) => void;
  onClose: () => void;
}

function PanelMiniPreview({ project }: { project: PanelProject }) {
  const { plate, switches } = project;
  const mat = MATERIAL_SPECS[plate.materialId];
  const pad = 8;
  const vb = `${-pad} ${-pad} ${plate.width + pad * 2} ${plate.height + pad * 2}`;

  return (
    <div className="h-28 bg-slate-100 rounded border border-slate-200 flex items-center justify-center p-2 overflow-hidden">
      <svg viewBox={vb} className="max-h-full max-w-full">
        <rect
          x={0}
          y={0}
          width={plate.width}
          height={plate.height}
          rx={plate.cornerRadius}
          fill={mat.surface}
          stroke={mat.stroke}
          strokeWidth={1.2}
        />
        {switches.map((sw) => {
          const { w, h, r } = getSwitchCutoutBounds(sw);
          const eng = getSwitchEngravingPolylines(sw);
          return (
            <g key={sw.id}>
              {sw.shape === 'circle' ? (
                <circle cx={sw.x} cy={sw.y} r={sw.diameter / 2} fill="#e2e8f0" />
              ) : (
                <rect x={sw.x - w / 2} y={sw.y - h / 2} width={w} height={h} rx={r} fill="#e2e8f0" />
              )}
              {(() => {
                const b = getBreakerHole(sw);
                return b ? (
                  <circle cx={b.x} cy={b.y} r={b.diameter / 2} fill="#e2e8f0" />
                ) : null;
              })()}
              {eng.polylines.map((poly, idx) => (
                <path
                  key={idx}
                  d={polylineToSvgPath(poly, false)}
                  fill="none"
                  stroke={mat.engraveColor}
                  strokeWidth={0.55}
                />
              ))}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function TemplatesModal({
  savedProjects,
  onLoadProject,
  onDeleteSaved,
  onSaveCurrentAsCopy,
  onImportJson,
  onClose,
}: TemplatesModalProps) {
  const fileRef = useRef<HTMLInputElement>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const parsed = parseImportedPanelFile(file.name, String(reader.result ?? ''));
      if (parsed) {
        onImportJson({
          ...parsed.project,
          ...(parsed.customer ? { customer: parsed.customer } : {}),
        });
        onClose();
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[86vh] bg-white rounded-lg border border-slate-200 shadow-xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Templates & Saved Panels
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Start from a marine boat switch panel layout or reopen your saved designs.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              accept=".obj,.json"
              className="hidden"
              onChange={handleFileChange}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              Import CAD (.obj / .json)
            </button>
            <button
              type="button"
              onClick={onSaveCurrentAsCopy}
              className="px-3 py-1.5 text-xs font-semibold text-white bg-sky-700 hover:bg-sky-800 rounded-md cursor-pointer whitespace-nowrap"
            >
              Save Current Panel
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close templates modal"
              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-7">
          <section>
            <h3 className="text-xs font-semibold text-slate-900 mb-3">
              Marine Panel Templates
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {STARTER_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => {
                    onLoadProject(structuredClone(tpl));
                    onClose();
                  }}
                  className="text-left group border border-slate-200 hover:border-sky-500 rounded-md p-3 transition-colors bg-white cursor-pointer"
                >
                  <PanelMiniPreview project={tpl} />
                  <div className="mt-2.5 text-xs font-semibold text-slate-900 group-hover:text-sky-800 truncate">
                    {tpl.plate.name}
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                    {tpl.plate.width} × {tpl.plate.height} mm · {tpl.switches.length} holes
                  </div>
                </button>
              ))}
            </div>
          </section>

          <section className="pt-4 border-t border-slate-200">
            <h3 className="text-xs font-semibold text-slate-900 mb-3">
              Saved on This Computer ({savedProjects.length})
            </h3>
            {savedProjects.length === 0 ? (
              <p className="text-xs text-slate-500">
                No saved snapshots yet. Click “Save Current Panel” to keep named copies locally in your browser.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {savedProjects.map((proj) => (
                  <div
                    key={proj.id}
                    className="border border-slate-200 rounded-md p-3 bg-white flex flex-col"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onLoadProject(structuredClone(proj));
                        onClose();
                      }}
                      className="text-left group cursor-pointer"
                    >
                      <PanelMiniPreview project={proj} />
                      <div className="mt-2.5 text-xs font-semibold text-slate-900 group-hover:text-sky-800 truncate">
                        {proj.plate.name}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-slate-500 mt-0.5">
                        {proj.plate.width.toFixed(0)} × {proj.plate.height.toFixed(0)} mm · {proj.switches.length} holes
                      </div>
                    </button>
                    <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between">
                      <span className="text-[10px] text-slate-500">
                        {new Date(proj.updatedAt).toLocaleDateString()}
                      </span>
                      <button
                        type="button"
                        onClick={() => onDeleteSaved(proj.id)}
                        className="p-1 text-slate-400 hover:text-rose-600 rounded cursor-pointer"
                        aria-label={`Delete ${proj.plate.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
