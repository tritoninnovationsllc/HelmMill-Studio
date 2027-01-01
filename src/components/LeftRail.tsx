import { Circle, Plus, RectangleHorizontal, Trash2 } from 'lucide-react';
import {
  MAKERA_Z1_SPECS,
  MATERIAL_GROUPS,
  MATERIAL_SPECS,
  STANDARD_MOUNTING_HOLE_OPTIONS,
  STANDARD_MOUNTING_HOLE_OPTIONS_MM,
  STANDARD_THICKNESS_OPTIONS,
  STANDARD_THICKNESS_OPTIONS_MM,
} from '../data/presets';
import {
  formatCoord,
  formatDim,
  fromDisplayUnit,
  getMountingCountersinkSpec,
  toDisplayUnit,
} from '../lib/geometry';
import { ENGRAVING_FONTS } from '../lib/vectorFont';
import {
  EngravingFontId,
  MaterialId,
  MountingPattern,
  PlateConfig,
  SwitchElement,
  SwitchShape,
  UnitMode,
} from '../types/panel';
import { NumericInput } from './NumericInput';

interface LeftRailProps {
  plate: PlateConfig;
  switches: SwitchElement[];
  selectedId: string | null;
  unit: UnitMode;
  onChangeUnit: (u: UnitMode) => void;
  onUpdatePlate: (patch: Partial<PlateConfig>) => void;
  onApplyMaterial: (id: MaterialId) => void;
  onApplyGlobalFont: (fontId: EngravingFontId) => void;
  onApplyGlobalBold: (bold: boolean) => void;
  onAddSwitch: (shape: SwitchShape) => void;
  onSelectSwitch: (id: string | null) => void;
  onDeleteSwitch: (id: string) => void;
}

export function LeftRail({
  plate,
  switches,
  selectedId,
  unit,
  onChangeUnit,
  onUpdatePlate,
  onApplyMaterial,
  onApplyGlobalFont,
  onApplyGlobalBold,
  onAddSwitch,
  onSelectSwitch,
  onDeleteSwitch,
}: LeftRailProps) {
  const step = unit === 'in' ? 0.05 : 1;
  const fineStep = unit === 'in' ? 0.01 : 0.1;

  const numVal = (mm: number) => {
    const v = toDisplayUnit(mm, unit);
    return Number(v.toFixed(unit === 'in' ? 3 : 1));
  };

  const minDisp = (mm: number) =>
    unit === 'in' ? Math.ceil((mm / 25.4) * 1000) / 1000 : Number(mm.toFixed(1));
  const maxDisp = (mm: number) =>
    unit === 'in' ? Math.floor((mm / 25.4) * 1000) / 1000 : Number(mm.toFixed(1));

  const commitDim = (key: keyof PlateConfig, displayValue: number) => {
    const mm = fromDisplayUnit(displayValue, unit);
    if (key === 'width') onUpdatePlate({ width: Math.max(40, Math.min(350, mm)) });
    if (key === 'height') onUpdatePlate({ height: Math.max(30, Math.min(350, mm)) });
    if (key === 'thickness') onUpdatePlate({ thickness: Math.max(0.5, Math.min(25, mm)) });
    if (key === 'cornerRadius') onUpdatePlate({ cornerRadius: Math.max(0, Math.min(40, mm)) });
    if (key === 'mountingHoleDiameter')
      onUpdatePlate({
        mountingHoleDiameter: Math.max(2, Math.min(12, mm)),
        mountingCountersinkDiameter: undefined,
        mountingCountersinkAngle: undefined,
      });
    if (key === 'mountingInset') onUpdatePlate({ mountingInset: Math.max(3, Math.min(40, mm)) });
    if (key === 'borderInset') onUpdatePlate({ borderInset: Math.max(1.5, Math.min(20, mm)) });
    if (key === 'headerHeight') onUpdatePlate({ headerHeight: Math.max(2, Math.min(12, mm)) });
  };

  const unitSuffix = unit === 'in' ? 'in' : 'mm';
  const exceedsX = plate.width > MAKERA_Z1_SPECS.workX;
  const exceedsY = plate.height > MAKERA_Z1_SPECS.workY;
  const thicknessOptions =
    unit === 'in' ? STANDARD_THICKNESS_OPTIONS : STANDARD_THICKNESS_OPTIONS_MM;
  const mountingHoleOptions =
    unit === 'in' ? STANDARD_MOUNTING_HOLE_OPTIONS : STANDARD_MOUNTING_HOLE_OPTIONS_MM;
  const matchedThicknessPreset = thicknessOptions.find(
    (opt) => Math.abs(plate.thickness - opt.mm) < 0.015
  );
  const matchedHolePreset = mountingHoleOptions.find(
    (opt) => Math.abs(plate.mountingHoleDiameter - opt.mm) < 0.02
  );
  const countersinkSpec = getMountingCountersinkSpec(plate, unit);

  return (
    <aside className="w-[272px] shrink-0 bg-white border-r border-slate-200 flex flex-col min-h-0 overflow-y-auto">
      {/* Add Switches */}
      <section className="p-4 border-b border-slate-200">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-xs font-semibold text-slate-900">Add Cutout</h2>
          <span className="text-[11px] text-slate-500">Click to place</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onAddSwitch('rocker')}
            className="flex flex-col items-center justify-center gap-1.5 py-2.5 px-2 rounded-md border border-slate-200 bg-slate-50 hover:bg-sky-50 hover:border-sky-300 text-slate-800 hover:text-sky-800 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-1">
              <Plus className="w-3.5 h-3.5" />
              <RectangleHorizontal className="w-4 h-4" />
            </span>
            <span className="text-xs font-medium whitespace-nowrap">Rocker Switch</span>
          </button>
          <button
            type="button"
            onClick={() => onAddSwitch('circle')}
            className="flex flex-col items-center justify-center gap-1.5 py-2.5 px-2 rounded-md border border-slate-200 bg-slate-50 hover:bg-sky-50 hover:border-sky-300 text-slate-800 hover:text-sky-800 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-1">
              <Plus className="w-3.5 h-3.5" />
              <Circle className="w-4 h-4" />
            </span>
            <span className="text-xs font-medium whitespace-nowrap">Circular Switch</span>
          </button>
        </div>
      </section>

      {/* Plate Geometry */}
      <section className="p-4 border-b border-slate-200 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-semibold text-slate-900">Panel Plate</h2>
          <div className="flex items-center bg-slate-100 rounded p-0.5">
            {(['mm', 'in'] as UnitMode[]).map((u) => (
              <button
                key={u}
                type="button"
                onClick={() => onChangeUnit(u)}
                className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                  unit === u
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {u}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-[11px] text-slate-600 mb-1">Project Name</label>
          <input
            type="text"
            value={plate.name}
            onChange={(e) => onUpdatePlate({ name: e.target.value })}
            className="w-full h-8 px-2.5 text-xs text-slate-900 bg-white border border-slate-200 rounded focus:outline-none focus:border-sky-600 focus:ring-1 focus:ring-sky-600"
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[11px] text-slate-600 mb-1">
              Width ({unitSuffix})
            </label>
            <NumericInput
              step={step}
              min={minDisp(40)}
              max={maxDisp(350)}
              value={numVal(plate.width)}
              resetKey={unit}
              ariaLabel={`Width (${unitSuffix})`}
              onCommit={(v) => commitDim('width', v)}
              className={`w-full h-8 px-2.5 text-xs font-mono tabular-nums bg-white border rounded focus:outline-none focus:ring-1 ${
                exceedsX
                  ? 'border-amber-500 text-amber-900 focus:border-amber-600 focus:ring-amber-500'
                  : 'border-slate-200 text-slate-900 focus:border-sky-600 focus:ring-sky-600'
              }`}
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-600 mb-1">
              Height ({unitSuffix})
            </label>
            <NumericInput
              step={step}
              min={minDisp(30)}
              max={maxDisp(350)}
              value={numVal(plate.height)}
              resetKey={unit}
              ariaLabel={`Height (${unitSuffix})`}
              onCommit={(v) => commitDim('height', v)}
              className={`w-full h-8 px-2.5 text-xs font-mono tabular-nums bg-white border rounded focus:outline-none focus:ring-1 ${
                exceedsY
                  ? 'border-amber-500 text-amber-900 focus:border-amber-600 focus:ring-amber-500'
                  : 'border-slate-200 text-slate-900 focus:border-sky-600 focus:ring-sky-600'
              }`}
            />
          </div>
          <div className="col-span-2 grid grid-cols-[90px_1fr] gap-2">
            <div>
              <label
                htmlFor="plate-thickness-preset"
                className="block text-[11px] text-slate-600 mb-1 whitespace-nowrap"
              >
                Thickness ({unitSuffix})
              </label>
              <select
                id="plate-thickness-preset"
                value={matchedThicknessPreset ? matchedThicknessPreset.id : 'custom'}
                onChange={(e) => {
                  const preset = thicknessOptions.find(
                    (opt) => opt.id === e.target.value
                  );
                  if (preset) {
                    onUpdatePlate({ thickness: preset.mm });
                  }
                }}
                className="w-full h-8 px-2 text-xs font-mono tabular-nums text-slate-900 bg-white border border-slate-200 rounded focus:outline-none focus:border-sky-600 focus:ring-1 focus:ring-sky-600 cursor-pointer"
              >
                {!matchedThicknessPreset && (
                  <option value="custom" disabled>
                    Custom
                  </option>
                )}
                {thicknessOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-600 mb-1 whitespace-nowrap">
                Thickness Override ({unitSuffix})
              </label>
              <NumericInput
                step={fineStep}
                min={minDisp(0.5)}
                max={maxDisp(25)}
                value={numVal(plate.thickness)}
                resetKey={unit}
                ariaLabel={`Thickness Override (${unitSuffix})`}
                onCommit={(v) => commitDim('thickness', v)}
                className="w-full h-8 px-2.5 text-xs font-mono tabular-nums text-slate-900 bg-white border border-slate-200 rounded focus:outline-none focus:border-sky-600 focus:ring-1 focus:ring-sky-600"
              />
            </div>
          </div>
          <div>
            <label className="block text-[11px] text-slate-600 mb-1">
              Corner R ({unitSuffix})
            </label>
            <NumericInput
              step={fineStep}
              min={minDisp(0)}
              max={maxDisp(40)}
              value={numVal(plate.cornerRadius)}
              resetKey={unit}
              ariaLabel={`Corner R (${unitSuffix})`}
              onCommit={(v) => commitDim('cornerRadius', v)}
              className="w-full h-8 px-2.5 text-xs font-mono tabular-nums text-slate-900 bg-white border border-slate-200 rounded focus:outline-none focus:border-sky-600 focus:ring-1 focus:ring-sky-600"
            />
          </div>
        </div>

        {(exceedsX || exceedsY) && (
          <p className="text-[11px] leading-snug text-amber-800 bg-amber-50 border border-amber-200 rounded px-2.5 py-1.5">
            Exceeds Makera Z1 bed limit ({formatDim(MAKERA_Z1_SPECS.workX, unit)} × {formatDim(MAKERA_Z1_SPECS.workY, unit)}).
          </p>
        )}
      </section>

      {/* Material Finish */}
      <section className="p-4 border-b border-slate-200">
        <div className="flex items-center justify-between mb-2.5">
          <h2 className="text-xs font-semibold text-slate-900">Stock Material</h2>
          <span className="text-[11px] text-slate-500">
            {MATERIAL_SPECS[plate.materialId].shortName}
          </span>
        </div>
        <div className="space-y-3">
          {MATERIAL_GROUPS.map((group) => (
            <div key={group.label}>
              <div className="text-[10px] font-medium uppercase tracking-wider text-slate-400 mb-1.5">
                {group.label}
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {group.items.map((mat) => {
                  const active = plate.materialId === mat.id;
                  const isGloss = mat.id === 'gloss-black-anodized';
                  return (
                    <button
                      key={mat.id}
                      type="button"
                      onClick={() => onApplyMaterial(mat.id)}
                      title={`${mat.name} — ${mat.description}`}
                      className={`group flex flex-col items-center gap-1 p-1.5 rounded border transition-colors cursor-pointer ${
                        active
                          ? 'border-sky-600 bg-sky-50/70'
                          : 'border-slate-200 hover:border-slate-300 bg-white'
                      }`}
                    >
                      <span
                        className="w-full h-5 rounded-xs border border-black/15 block"
                        style={{
                          background: isGloss
                            ? `linear-gradient(125deg, #090b0f 0%, #090b0f 36%, #64748b 49%, #e2e8f0 52%, #1e242e 60%, #090b0f 100%)`
                            : `linear-gradient(135deg, ${mat.surface} 0%, ${mat.surfaceSecondary} 100%)`,
                        }}
                      />
                      <span className="text-[10px] font-medium text-slate-700 truncate w-full text-center">
                        {mat.shortName}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Mounting Holes & Plate Engraving */}
      <section className="p-4 border-b border-slate-200 space-y-3">
        <h2 className="text-xs font-semibold text-slate-900">Mounting & Border</h2>
        <div className="grid grid-cols-3 gap-1 bg-slate-100 p-0.5 rounded">
          {(
            [
              { id: 'none', label: 'None' },
              { id: '4-corner', label: '4 Holes' },
              { id: '6-hole', label: '6 Holes' },
            ] as Array<{ id: MountingPattern; label: string }>
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => onUpdatePlate({ mountingPattern: opt.id })}
              className={`py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                plate.mountingPattern === opt.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {plate.mountingPattern !== 'none' && (
          <div className="space-y-2">
            <div className="grid grid-cols-[90px_1fr] gap-2">
              <div>
                <label
                  htmlFor="mounting-hole-preset"
                  className="block text-[11px] text-slate-600 mb-1 whitespace-nowrap"
                >
                  Screw Size
                </label>
                <select
                  id="mounting-hole-preset"
                  value={matchedHolePreset ? matchedHolePreset.id : 'custom'}
                  onChange={(e) => {
                    const preset = mountingHoleOptions.find(
                      (opt) => opt.id === e.target.value
                    );
                    if (preset) {
                      onUpdatePlate({
                        mountingHoleDiameter: preset.mm,
                        mountingCountersinkDiameter: preset.countersinkMm,
                        mountingCountersinkAngle: preset.countersinkAngle,
                      });
                    }
                  }}
                  className="w-full h-8 px-2 text-xs font-mono tabular-nums text-slate-900 bg-white border border-slate-200 rounded focus:outline-none focus:border-sky-600 focus:ring-1 focus:ring-sky-600 cursor-pointer"
                >
                  {!matchedHolePreset && (
                    <option value="custom" disabled>
                      Custom
                    </option>
                  )}
                  {mountingHoleOptions.map((opt) => (
                    <option key={opt.id} value={opt.id} title={opt.title}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-slate-600 mb-1 whitespace-nowrap">
                  Hole Ø Override ({unitSuffix})
                </label>
                <NumericInput
                  step={fineStep}
                  min={minDisp(2)}
                  max={maxDisp(12)}
                  value={numVal(plate.mountingHoleDiameter)}
                  resetKey={unit}
                  ariaLabel={`Hole Ø Override (${unitSuffix})`}
                  onCommit={(v) => commitDim('mountingHoleDiameter', v)}
                  className="w-full h-8 px-2.5 text-xs font-mono tabular-nums text-slate-900 bg-white border border-slate-200 rounded focus:outline-none focus:border-sky-600 focus:ring-1 focus:ring-sky-600"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] text-slate-600 mb-1">
                  Inset ({unitSuffix})
                </label>
                <NumericInput
                  step={fineStep}
                  min={minDisp(3)}
                  max={maxDisp(40)}
                  value={numVal(plate.mountingInset)}
                  resetKey={unit}
                  ariaLabel={`Mounting inset (${unitSuffix})`}
                  onCommit={(v) => commitDim('mountingInset', v)}
                  className="w-full h-8 px-2.5 text-xs font-mono tabular-nums text-slate-900 bg-white border border-slate-200 rounded focus:outline-none focus:border-sky-600"
                />
              </div>
            </div>
            <div className="pt-1 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-slate-700">Countersink clearance holes</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(plate.mountingCountersink)}
                  aria-label="Include countersink on screw clearance holes"
                  onClick={() => {
                    const next = !plate.mountingCountersink;
                    onUpdatePlate({
                      mountingCountersink: next,
                      ...(next
                        ? {
                            mountingCountersinkDiameter: countersinkSpec.diameterMm,
                            mountingCountersinkAngle: countersinkSpec.angleDeg,
                          }
                        : {}),
                    });
                  }}
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                    plate.mountingCountersink ? 'bg-sky-700' : 'bg-slate-300'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform ${
                      plate.mountingCountersink ? 'translate-x-4.5' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>
              {plate.mountingCountersink && (
                <div className="rounded border border-slate-200 bg-slate-50 px-2.5 py-2 space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-600">
                      {countersinkSpec.screwLabel
                        ? `${countersinkSpec.screwLabel} Standard CSK`
                        : 'Countersink Ø'}
                    </span>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      Ø {formatDim(countersinkSpec.diameterMm, unit)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-slate-500 font-mono tabular-nums">
                    <span>
                      {countersinkSpec.angleDeg}° ({countersinkSpec.standardLabel})
                    </span>
                    <span>Depth {formatDim(countersinkSpec.depthMm, unit)}</span>
                  </div>
                  {countersinkSpec.exceedsThickness && (
                    <div className="text-[10px] text-amber-800 leading-snug pt-0.5">
                      Countersink depth exceeds panel thickness ({formatDim(plate.thickness, unit)}). Use thicker stock or a smaller screw.
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        <div className="space-y-2 pt-1">
          <label className="flex items-center justify-between text-xs text-slate-700 cursor-pointer">
            <span>Engraved perimeter border</span>
            <input
              type="checkbox"
              checked={plate.borderEnabled}
              onChange={(e) => onUpdatePlate({ borderEnabled: e.target.checked })}
              className="accent-sky-700 w-3.5 h-3.5"
            />
          </label>
          <div>
            <label className="block text-[11px] text-slate-600 mb-1">
              Optional Panel Title (Top)
            </label>
            <input
              type="text"
              placeholder="e.g. HELM POWER"
              value={plate.headerTitle}
              onChange={(e) => onUpdatePlate({ headerTitle: e.target.value })}
              className="w-full h-8 px-2.5 text-xs text-slate-900 bg-white border border-slate-200 rounded focus:outline-none focus:border-sky-600"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-600 mb-1">
              Text Font (All Labels)
            </label>
            <select
              value={(() => {
                const base = plate.headerFont ?? 'block';
                const allMatch = switches.every((sw) => (sw.labelFont ?? base) === base);
                return allMatch ? base : 'mixed';
              })()}
              onChange={(e) => {
                const val = e.target.value;
                if (val !== 'mixed') {
                  onApplyGlobalFont(val as EngravingFontId);
                }
              }}
              className="w-full h-8 px-2 text-xs text-slate-900 bg-white border border-slate-200 rounded focus:outline-none focus:border-sky-600 cursor-pointer"
            >
              {switches.some((sw) => (sw.labelFont ?? (plate.headerFont ?? 'block')) !== (plate.headerFont ?? 'block')) && (
                <option value="mixed" disabled>
                  Mixed (per switch)
                </option>
              )}
              {ENGRAVING_FONTS.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>
          {(() => {
            const baseBold = Boolean(plate.headerBold);
            const hasMixedBold = switches.some((sw) => Boolean(sw.labelBold) !== baseBold);
            return (
              <div className="flex items-center justify-between pt-0.5">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs text-slate-700">Bold text (all labels)</span>
                  {hasMixedBold && (
                    <span className="text-[10px] text-slate-500">Mixed</span>
                  )}
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={baseBold}
                  aria-label="Bold text for all labels"
                  onClick={() => onApplyGlobalBold(!baseBold)}
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                    baseBold
                      ? 'bg-sky-700 border-sky-700'
                      : 'bg-slate-200 border-slate-300'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                      baseBold ? 'translate-x-4.5' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>
            );
          })()}
        </div>
      </section>

      {/* Switch Elements List */}
      <section className="p-4 flex-1">
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-xs font-semibold text-slate-900">
            Cutouts ({switches.length})
          </h2>
          {selectedId && (
            <button
              type="button"
              onClick={() => onSelectSwitch(null)}
              className="text-[11px] text-sky-700 hover:underline cursor-pointer"
            >
              Deselect
            </button>
          )}
        </div>

        {switches.length === 0 ? (
          <p className="text-xs text-slate-500 py-3">
            No switches placed yet. Add a rocker or circular switch above.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100 border-t border-slate-100">
            {switches.map((sw) => {
              const active = sw.id === selectedId;
              return (
                <li
                  key={sw.id}
                  className={`flex items-center gap-2 py-1.5 px-1.5 -mx-1.5 rounded transition-colors ${
                    active ? 'bg-sky-50' : 'hover:bg-slate-50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectSwitch(sw.id)}
                    className="flex-1 flex items-center gap-2 min-w-0 text-left cursor-pointer"
                  >
                    {sw.shape === 'rocker' ? (
                      <RectangleHorizontal
                        className={`w-3.5 h-3.5 shrink-0 ${
                          active ? 'text-sky-700' : 'text-slate-400'
                        }`}
                      />
                    ) : (
                      <Circle
                        className={`w-3.5 h-3.5 shrink-0 ${
                          active ? 'text-sky-700' : 'text-slate-400'
                        }`}
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div
                        className={`text-xs font-medium truncate ${
                          active ? 'text-sky-900' : 'text-slate-800'
                        }`}
                      >
                        {sw.label || '(Unlabeled)'}
                      </div>
                      <div className="text-[10px] font-mono tabular-nums text-slate-500">
                        X {formatCoord(sw.x, unit)} · Y {formatCoord(sw.y, unit)}
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteSwitch(sw.id)}
                    aria-label={`Delete ${sw.label || 'switch'}`}
                    className="p-1 text-slate-400 hover:text-rose-600 rounded transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </aside>
  );
}
