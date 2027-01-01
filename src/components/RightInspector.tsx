import { AlignCenter, Anchor, Copy, Crosshair, RotateCw, Trash2 } from 'lucide-react';
import {
  MAKERA_Z1_SPECS,
  MARINE_LABEL_SUGGESTIONS,
  SWITCH_PRESETS,
} from '../data/presets';
import {
  DEFAULT_BREAKER_HOLE_DIAMETER,
  fromDisplayUnit,
  getBreakerCapDiameter,
  getDefaultBreakerOffset,
  getEffectiveLabelOffset,
  getMinSafeBreakerOffset,
  getMinSafeLabelOffset,
  getStockPlacement,
  toDisplayUnit,
} from '../lib/geometry';
import { getChamferMetrics, hasChamferOperation, hasCountersinkToolpath } from '../lib/camEngine';
import { ENGRAVING_FONTS } from '../lib/vectorFont';
import {
  CamSettings,
  ComputedJobStats,
  EngravingFontId,
  PanelCustomerInfo,
  PlateConfig,
  SwitchElement,
  UnitMode,
} from '../types/panel';
import { NumericInput } from './NumericInput';

interface RightInspectorProps {
  selectedSwitch: SwitchElement | null;
  plate: PlateConfig;
  cam: CamSettings;
  stats: ComputedJobStats;
  customer?: PanelCustomerInfo;
  unit: UnitMode;
  onUpdateSwitch: (id: string, patch: Partial<SwitchElement>) => void;
  onApplyPreset: (id: string, presetId: string) => void;
  onDuplicateSwitch: (id: string) => void;
  onDeleteSwitch: (id: string) => void;
  onUpdateCam: (patch: Partial<CamSettings>) => void;
  onApplyLabelToAll: (height: number, fontId: EngravingFontId, bold: boolean) => void;
}

export function RightInspector({
  selectedSwitch,
  plate,
  cam,
  stats,
  customer,
  unit,
  onUpdateSwitch,
  onApplyPreset,
  onDuplicateSwitch,
  onDeleteSwitch,
  onUpdateCam,
  onApplyLabelToAll,
}: RightInspectorProps) {
  const unitSuffix = unit === 'in' ? 'in' : 'mm';
  const rateSuffix = unit === 'in' ? 'ipm' : 'mm/min';
  const step = unit === 'in' ? 0.05 : 0.5;
  const fineStep = unit === 'in' ? 0.01 : 0.1;
  const toolStep = unit === 'in' ? 0.005 : 0.1;
  const depthStep = unit === 'in' ? 0.002 : 0.05;
  const feedStep = unit === 'in' ? 1 : 25;
  const plungeStep = unit === 'in' ? 0.5 : 20;

  const numVal = (mm: number) => Number(toDisplayUnit(mm, unit).toFixed(unit === 'in' ? 3 : 2));
  const fineVal = (mm: number) => Number(toDisplayUnit(mm, unit).toFixed(unit === 'in' ? 4 : 2));
  const rateVal = (mmPerMin: number) =>
    unit === 'in' ? Number((mmPerMin / 25.4).toFixed(1)) : Math.round(mmPerMin);
  const minDisp = (mm: number) =>
    unit === 'in' ? Math.ceil((mm / 25.4) * 1000) / 1000 : Number(mm.toFixed(2));
  const maxDisp = (mm: number) =>
    unit === 'in' ? Math.floor((mm / 25.4) * 1000) / 1000 : Number(mm.toFixed(2));
  const minFineDisp = (mm: number) =>
    unit === 'in' ? Math.ceil((mm / 25.4) * 10000) / 10000 : Number(mm.toFixed(2));
  const maxFineDisp = (mm: number) =>
    unit === 'in' ? Math.floor((mm / 25.4) * 10000) / 10000 : Number(mm.toFixed(2));
  const minRateDisp = (mmPerMin: number) =>
    unit === 'in' ? Math.ceil((mmPerMin / 25.4) * 10) / 10 : Math.round(mmPerMin);
  const maxRateDisp = (mmPerMin: number) =>
    unit === 'in' ? Math.floor((mmPerMin / 25.4) * 10) / 10 : Math.round(mmPerMin);
  const fmtDim = (mm: number, digitsMm = 2) =>
    unit === 'in' ? `${(mm / 25.4).toFixed(3)} in` : `${mm.toFixed(digitsMm)} mm`;

  if (selectedSwitch) {
    const matchingPresets = SWITCH_PRESETS.filter((p) => p.shape === selectedSwitch.shape);
    const swResetKey = `${selectedSwitch.id}:${unit}`;
    const commitNum = (key: keyof SwitchElement, displayVal: number, min = 0, max = 300) => {
      const mm = Math.max(min, Math.min(max, fromDisplayUnit(displayVal, unit)));
      onUpdateSwitch(selectedSwitch.id, { [key]: mm } as Partial<SwitchElement>);
    };

    return (
      <aside className="w-[292px] shrink-0 bg-white border-l border-slate-200 flex flex-col min-h-0 overflow-y-auto">
        <div className="p-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-xs font-semibold text-slate-900">
              {selectedSwitch.shape === 'rocker' ? 'Rocker Switch' : 'Circular Switch'}
            </h2>
            <p className="text-[11px] text-slate-500 font-mono tabular-nums">
              {selectedSwitch.shape === 'rocker'
                ? `${numVal(selectedSwitch.width)} × ${numVal(selectedSwitch.height)} ${unitSuffix}`
                : `Ø ${numVal(selectedSwitch.diameter)} ${unitSuffix}`}
            </p>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onDuplicateSwitch(selectedSwitch.id)}
              title="Duplicate switch (Ctrl+D)"
              className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded transition-colors cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onDeleteSwitch(selectedSwitch.id)}
              title="Delete switch (Delete)"
              className="p-1.5 text-slate-600 hover:text-rose-600 hover:bg-rose-50 rounded transition-colors cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Cutout Shape & Preset */}
        <section className="p-4 border-b border-slate-200 space-y-3">
          <div className="grid grid-cols-2 gap-1 bg-slate-100 p-0.5 rounded">
            {(['rocker', 'circle'] as const).map((shape) => (
              <button
                key={shape}
                type="button"
                onClick={() => {
                  const first = SWITCH_PRESETS.find((p) => p.shape === shape)!;
                  onApplyPreset(selectedSwitch.id, first.id);
                }}
                className={`py-1 text-xs font-medium rounded transition-colors cursor-pointer ${
                  selectedSwitch.shape === shape
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {shape === 'rocker' ? 'Rectangular' : 'Circular'}
              </button>
            ))}
          </div>

          <div>
            <label className="block text-[11px] text-slate-600 mb-1">Standard Size Preset</label>
            <select
              value={selectedSwitch.presetId}
              onChange={(e) => onApplyPreset(selectedSwitch.id, e.target.value)}
              className="w-full h-8 px-2 text-xs text-slate-900 bg-white border border-slate-200 rounded focus:outline-none focus:border-sky-600"
            >
              {matchingPresets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-slate-600 mb-1">
                Center X ({unitSuffix})
              </label>
              <NumericInput
                step={step}
                min={minDisp(0)}
                max={maxDisp(plate.width)}
                value={numVal(selectedSwitch.x)}
                resetKey={swResetKey}
                ariaLabel={`Center X (${unitSuffix})`}
                onCommit={(v) => commitNum('x', v, 0, plate.width)}
                className="w-full h-8 px-2.5 text-xs font-mono tabular-nums text-slate-900 bg-white border border-slate-200 rounded focus:outline-none focus:border-sky-600"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-600 mb-1">
                Center Y ({unitSuffix})
              </label>
              <NumericInput
                step={step}
                min={minDisp(0)}
                max={maxDisp(plate.height)}
                value={numVal(selectedSwitch.y)}
                resetKey={swResetKey}
                ariaLabel={`Center Y (${unitSuffix})`}
                onCommit={(v) => commitNum('y', v, 0, plate.height)}
                className="w-full h-8 px-2.5 text-xs font-mono tabular-nums text-slate-900 bg-white border border-slate-200 rounded focus:outline-none focus:border-sky-600"
              />
            </div>
          </div>

          {selectedSwitch.shape === 'rocker' ? (
            <div className="space-y-2">
              <div className="grid grid-cols-3 gap-1.5">
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">W</label>
                  <NumericInput
                    step={fineStep}
                    min={minDisp(4)}
                    max={maxDisp(150)}
                    value={numVal(selectedSwitch.width)}
                    resetKey={swResetKey}
                    ariaLabel="Cutout width"
                    onCommit={(v) => commitNum('width', v, 4, 150)}
                    className="w-full h-8 px-2 text-xs font-mono tabular-nums text-slate-900 bg-white border border-slate-200 rounded focus:outline-none focus:border-sky-600"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">H</label>
                  <NumericInput
                    step={fineStep}
                    min={minDisp(4)}
                    max={maxDisp(150)}
                    value={numVal(selectedSwitch.height)}
                    resetKey={swResetKey}
                    ariaLabel="Cutout height"
                    onCommit={(v) => commitNum('height', v, 4, 150)}
                    className="w-full h-8 px-2 text-xs font-mono tabular-nums text-slate-900 bg-white border border-slate-200 rounded focus:outline-none focus:border-sky-600"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-600 mb-1">R</label>
                  <NumericInput
                    step={fineStep}
                    min={minDisp(0)}
                    max={maxDisp(20)}
                    value={numVal(selectedSwitch.cornerRadius)}
                    resetKey={swResetKey}
                    ariaLabel="Cutout corner radius"
                    onCommit={(v) => commitNum('cornerRadius', v, 0, 20)}
                    className="w-full h-8 px-2 text-xs font-mono tabular-nums text-slate-900 bg-white border border-slate-200 rounded focus:outline-none focus:border-sky-600"
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdateSwitch(selectedSwitch.id, {
                    rotation: selectedSwitch.rotation === 0 ? 90 : 0,
                  })
                }
                className="w-full flex items-center justify-center gap-1.5 h-8 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded transition-colors cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5" />
                Rotate 90° ({selectedSwitch.rotation === 0 ? 'Vertical' : 'Horizontal'})
              </button>
            </div>
          ) : (
            <div>
              <label className="block text-[11px] text-slate-600 mb-1">
                Hole Diameter ({unitSuffix})
              </label>
              <NumericInput
                step={fineStep}
                min={minDisp(4)}
                max={maxDisp(120)}
                value={numVal(selectedSwitch.diameter)}
                resetKey={swResetKey}
                ariaLabel={`Hole diameter (${unitSuffix})`}
                onCommit={(v) => commitNum('diameter', v, 4, 120)}
                className="w-full h-8 px-2.5 text-xs font-mono tabular-nums text-slate-900 bg-white border border-slate-200 rounded focus:outline-none focus:border-sky-600"
              />
            </div>
          )}
        </section>

        {/* Push-to-Reset Marine Circuit Breaker Hole */}
        <section className="p-4 border-b border-slate-200 space-y-3">
          {(() => {
            const breakerOn = Boolean(selectedSwitch.breakerEnabled);
            const defaultOffset = getDefaultBreakerOffset(selectedSwitch);
            const minSafeOffset = getMinSafeBreakerOffset(selectedSwitch);
            const diaMm = selectedSwitch.breakerDiameter ?? DEFAULT_BREAKER_HOLE_DIAMETER;
            const capDiaMm = getBreakerCapDiameter(diaMm);
            const offsetMm = Math.max(
              minSafeOffset,
              selectedSwitch.breakerOffset ?? defaultOffset
            );
            const textBelow = selectedSwitch.labelPosition !== 'above';
            return (
              <>
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-xs font-semibold text-slate-900">
                      Push-to-Reset Breaker
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Hole mounted below switch cutout
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={breakerOn}
                    aria-label="Enable push-to-reset breaker hole"
                    onClick={() =>
                      onUpdateSwitch(selectedSwitch.id, {
                        breakerEnabled: !breakerOn,
                        ...(selectedSwitch.breakerOffset === undefined
                          ? { breakerOffset: defaultOffset }
                          : {}),
                        ...(selectedSwitch.breakerDiameter === undefined
                          ? { breakerDiameter: DEFAULT_BREAKER_HOLE_DIAMETER }
                          : {}),
                      })
                    }
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                      breakerOn
                        ? 'bg-sky-700 border-sky-700'
                        : 'bg-slate-200 border-slate-300'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                        breakerOn ? 'translate-x-4.5' : 'translate-x-0.5'
                      }`}
                    />
                  </button>
                </div>

                {breakerOn && (
                  <div className="space-y-1.5">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label
                          className="block text-[11px] text-slate-600 mb-1"
                          title="Radial center-to-center distance downward from switch cutout center to breaker hole center"
                        >
                          Radial Offset ({unitSuffix})
                        </label>
                        <NumericInput
                          step={step}
                          min={minDisp(minSafeOffset)}
                          max={maxDisp(150)}
                          value={numVal(offsetMm)}
                          resetKey={`${swResetKey}:${minSafeOffset}`}
                          ariaLabel={`Breaker radial offset (${unitSuffix})`}
                          onCommit={(v) => commitNum('breakerOffset', v, minSafeOffset, 150)}
                          className="w-full h-8 px-2.5 text-xs font-mono tabular-nums text-slate-900 bg-white border border-slate-200 rounded focus:outline-none focus:border-sky-600 focus:ring-1 focus:ring-sky-600"
                        />
                      </div>
                      <div>
                        <label
                          className="block text-[11px] text-slate-600 mb-1"
                          title={
                            unit === 'in'
                              ? `Mounting hole diameter (default ${fmtDim(DEFAULT_BREAKER_HOLE_DIAMETER, 1)} / 3/8-24 marine breaker bushing)`
                              : 'Mounting hole diameter (default 10 mm / 3/8-24 marine breaker bushing)'
                          }
                        >
                          Breaker Ø ({unitSuffix})
                        </label>
                        <NumericInput
                          step={fineStep}
                          min={minDisp(3)}
                          max={maxDisp(30)}
                          value={numVal(diaMm)}
                          resetKey={swResetKey}
                          ariaLabel={`Breaker hole diameter (${unitSuffix})`}
                          onCommit={(v) => commitNum('breakerDiameter', v, 3, 30)}
                          className="w-full h-8 px-2.5 text-xs font-mono tabular-nums text-slate-900 bg-white border border-slate-200 rounded focus:outline-none focus:border-sky-600 focus:ring-1 focus:ring-sky-600"
                        />
                      </div>
                    </div>
                    <p className="text-[10px] leading-snug text-slate-500">
                      Min {numVal(minSafeOffset)} {unitSuffix} to clear Ø{numVal(capDiaMm)} {unitSuffix} silicone cap{textBelow ? ' & below-hole text' : ''}.
                    </p>
                  </div>
                )}
              </>
            );
          })()}
        </section>

        {/* Engraved Label Section */}
        <section className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-slate-900">Engraved Label</h3>
            <span className="text-[11px] text-slate-500">Single-stroke CNC</span>
          </div>

          <div>
            <label className="block text-[11px] text-slate-600 mb-1">Function Text</label>
            <input
              type="text"
              placeholder="e.g. NAV LTS"
              value={selectedSwitch.label}
              onChange={(e) => onUpdateSwitch(selectedSwitch.id, { label: e.target.value })}
              className="w-full h-8 px-2.5 text-xs font-mono uppercase tracking-wide text-slate-900 bg-white border border-slate-200 rounded focus:outline-none focus:border-sky-600 focus:ring-1 focus:ring-sky-600"
            />
          </div>

          <div>
            <label className="block text-[11px] text-slate-600 mb-1">
              Sub-Label (Optional)
            </label>
            <input
              type="text"
              placeholder="e.g. 15A or AUTO/MAN"
              value={selectedSwitch.subLabel}
              onChange={(e) => onUpdateSwitch(selectedSwitch.id, { subLabel: e.target.value })}
              className="w-full h-8 px-2.5 text-xs font-mono uppercase text-slate-900 bg-white border border-slate-200 rounded focus:outline-none focus:border-sky-600"
            />
          </div>

          <div>
            <label className="block text-[11px] text-slate-600 mb-1">Text Font</label>
            <select
              value={selectedSwitch.labelFont ?? plate.headerFont ?? 'block'}
              onChange={(e) =>
                onUpdateSwitch(selectedSwitch.id, {
                  labelFont: e.target.value as EngravingFontId,
                })
              }
              className="w-full h-8 px-2 text-xs text-slate-900 bg-white border border-slate-200 rounded focus:outline-none focus:border-sky-600 cursor-pointer"
            >
              {ENGRAVING_FONTS.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>

          {(() => {
            const isBold = Boolean(selectedSwitch.labelBold ?? plate.headerBold);
            return (
              <div className="flex items-center justify-between pt-0.5">
                <span className="text-xs text-slate-700">Bold text</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={isBold}
                  aria-label="Bold text"
                  onClick={() =>
                    onUpdateSwitch(selectedSwitch.id, { labelBold: !isBold })
                  }
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                    isBold
                      ? 'bg-sky-700 border-sky-700'
                      : 'bg-slate-200 border-slate-300'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                      isBold ? 'translate-x-4.5' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>
            );
          })()}

          <div className="grid grid-cols-2 gap-1 bg-slate-100 p-0.5 rounded">
            {(['below', 'above'] as const).map((pos) => (
              <button
                key={pos}
                type="button"
                onClick={() => onUpdateSwitch(selectedSwitch.id, { labelPosition: pos })}
                className={`py-1 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                  selectedSwitch.labelPosition === pos
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {pos === 'below' ? 'Below Hole' : 'Above Hole'}
              </button>
            ))}
          </div>

          {(() => {
            const minLabelOffset = getMinSafeLabelOffset(selectedSwitch);
            const effectiveLabelOffset = getEffectiveLabelOffset(selectedSwitch);
            return (
              <div className="space-y-1.5">
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">
                      Text Size ({unitSuffix})
                    </label>
                    <NumericInput
                      step={fineStep}
                      min={minDisp(2.0)}
                      max={maxDisp(14.0)}
                      value={numVal(selectedSwitch.labelHeight)}
                      resetKey={swResetKey}
                      ariaLabel={`Text size (${unitSuffix})`}
                      onCommit={(v) => commitNum('labelHeight', v, 2.0, 14.0)}
                      className="w-full h-8 px-2.5 text-xs font-mono tabular-nums text-slate-900 bg-white border border-slate-200 rounded focus:outline-none focus:border-sky-600"
                    />
                  </div>
                  <div>
                    <label
                      className="block text-[11px] text-slate-600 mb-1"
                      title="Distance from the switch cutout edge to the engraved text (enforces minimum clearance outside the installed bezel)"
                    >
                      Gap from Hole ({unitSuffix})
                    </label>
                    <NumericInput
                      step={fineStep}
                      min={minDisp(minLabelOffset)}
                      max={maxDisp(30.0)}
                      value={numVal(effectiveLabelOffset)}
                      resetKey={`${swResetKey}:${minLabelOffset}`}
                      ariaLabel={`Gap from hole (${unitSuffix})`}
                      onCommit={(v) => commitNum('labelOffset', v, minLabelOffset, 30.0)}
                      className="w-full h-8 px-2.5 text-xs font-mono tabular-nums text-slate-900 bg-white border border-slate-200 rounded focus:outline-none focus:border-sky-600"
                    />
                  </div>
                </div>
                <p className="text-[10px] leading-snug text-slate-500">
                  Min {numVal(minLabelOffset)} {unitSuffix} to clear installed switch bezel.
                </p>
              </div>
            );
          })()}

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] text-slate-600">Letter Spacing</label>
              <span className="text-[11px] font-mono tabular-nums text-slate-500">
                {selectedSwitch.letterSpacing.toFixed(2)}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={0.9}
              step={0.05}
              value={selectedSwitch.letterSpacing}
              onChange={(e) =>
                onUpdateSwitch(selectedSwitch.id, {
                  letterSpacing: parseFloat(e.target.value),
                })
              }
              className="w-full accent-sky-700"
            />
          </div>

          <div className="space-y-1.5 pt-1">
            <label className="flex items-center justify-between text-xs text-slate-700 cursor-pointer">
              <span>Engraved divider rule</span>
              <input
                type="checkbox"
                checked={selectedSwitch.showUnderline}
                onChange={(e) =>
                  onUpdateSwitch(selectedSwitch.id, { showUnderline: e.target.checked })
                }
                className="accent-sky-700 w-3.5 h-3.5"
              />
            </label>
            <label className="flex items-center justify-between text-xs text-slate-700 cursor-pointer">
              <span>Engraved outline frame</span>
              <input
                type="checkbox"
                checked={selectedSwitch.showFrame}
                onChange={(e) =>
                  onUpdateSwitch(selectedSwitch.id, { showFrame: e.target.checked })
                }
                className="accent-sky-700 w-3.5 h-3.5"
              />
            </label>
          </div>

          <button
            type="button"
            onClick={() =>
              onApplyLabelToAll(
                selectedSwitch.labelHeight,
                selectedSwitch.labelFont ?? plate.headerFont ?? 'block',
                Boolean(selectedSwitch.labelBold ?? plate.headerBold)
              )
            }
            className="w-full py-1.5 text-[11px] font-medium text-sky-700 hover:text-sky-900 hover:bg-sky-50 border border-sky-200 rounded transition-colors cursor-pointer"
          >
            Match font, bold & size across all switches
          </button>

          <div className="pt-2 border-t border-slate-100">
            <div className="text-[11px] font-medium text-slate-600 mb-2">
              Quick Marine Functions
            </div>
            <div className="flex flex-wrap gap-1">
              {MARINE_LABEL_SUGGESTIONS.map((lbl) => (
                <button
                  key={lbl}
                  type="button"
                  onClick={() => onUpdateSwitch(selectedSwitch.id, { label: lbl })}
                  className={`px-2 py-1 text-[10px] font-mono rounded border transition-colors cursor-pointer ${
                    selectedSwitch.label.toUpperCase() === lbl
                      ? 'bg-sky-700 text-white border-sky-700'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-sky-400 hover:text-sky-800'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>
        </section>
      </aside>
    );
  }

  // Nothing selected: Show Makera Z1 Machining Parameters, Stock Setup & Panel Summary
  const stock = getStockPlacement(plate, cam);
  const stockStep = unit === 'in' ? 0.05 : 1;
  const commitCamNum = (key: keyof CamSettings, val: number, min: number, max: number) => {
    onUpdateCam({ [key]: Math.max(min, Math.min(max, val)) } as Partial<CamSettings>);
  };
  const commitCamDim = (key: keyof CamSettings, displayVal: number, minMm: number, maxMm: number) => {
    const mm = Math.max(minMm, Math.min(maxMm, fromDisplayUnit(displayVal, unit)));
    onUpdateCam({ [key]: Number(mm.toFixed(4)) } as Partial<CamSettings>);
  };
  const commitCamRate = (key: keyof CamSettings, displayVal: number, minMm: number, maxMm: number) => {
    const mmPerMin = Math.max(minMm, Math.min(maxMm, fromDisplayUnit(displayVal, unit)));
    onUpdateCam({ [key]: Math.round(mmPerMin) } as Partial<CamSettings>);
  };
  const commitStockDim = (key: 'stockWidth' | 'stockHeight', displayVal: number) => {
    const mm = Math.max(10, Math.min(400, fromDisplayUnit(displayVal, unit)));
    if (stock.centered) {
      const nextW = key === 'stockWidth' ? mm : stock.stockWidth;
      const nextH = key === 'stockHeight' ? mm : stock.stockHeight;
      onUpdateCam({
        [key]: mm,
        stockOffsetX: Number(((nextW - plate.width) / 2).toFixed(3)),
        stockOffsetY: Number(((nextH - plate.height) / 2).toFixed(3)),
      });
    } else {
      onUpdateCam({ [key]: mm });
    }
  };
  const commitStockOffset = (key: 'stockOffsetX' | 'stockOffsetY', displayVal: number) => {
    const mm = Math.max(-200, Math.min(350, fromDisplayUnit(displayVal, unit)));
    onUpdateCam({
      stockCentered: false,
      [key]: mm,
    });
  };
  const handleCenterOnStock = () => {
    onUpdateCam({
      stockWidth: stock.stockWidth,
      stockHeight: stock.stockHeight,
      stockCentered: true,
      stockOffsetX: Number(((stock.stockWidth - plate.width) / 2).toFixed(3)),
      stockOffsetY: Number(((stock.stockHeight - plate.height) / 2).toFixed(3)),
    });
  };
  const handleEnableCustomOffset = () => {
    onUpdateCam({
      stockWidth: stock.stockWidth,
      stockHeight: stock.stockHeight,
      stockCentered: false,
      stockOffsetX: stock.offsetX,
      stockOffsetY: stock.offsetY,
    });
  };
  const commitBedAnchor = (key: 'bedAnchorX' | 'bedAnchorY', displayVal: number) => {
    const mm = Math.max(-200, Math.min(MAKERA_Z1_SPECS.workX, fromDisplayUnit(displayVal, unit)));
    onUpdateCam({
      [key]: Number(mm.toFixed(3)),
    });
  };
  const handleSetGlobalAnchorZero = () => {
    onUpdateCam({
      bedAnchorX: 0,
      bedAnchorY: 0,
    });
  };

  return (
    <aside className="w-[292px] shrink-0 bg-white border-l border-slate-200 flex flex-col min-h-0 overflow-y-auto">
      <div className="p-4 border-b border-slate-200">
        <h2 className="text-xs font-semibold text-slate-900">Makera Z1 Job Setup</h2>
        <p className="text-[11px] text-slate-500 mt-0.5">
          Click any switch to edit its cutout and engraved text.
        </p>
      </div>

      {customer && (customer.name || customer.email || customer.boatModel || customer.notes) && (
        <section className="p-4 border-b border-slate-200 bg-sky-50/60 space-y-1">
          <div className="text-[11px] font-semibold text-sky-900">Customer Order Details</div>
          {customer.name && <div className="text-xs text-slate-900">{customer.name}</div>}
          {customer.email && <div className="text-[11px] text-slate-600 font-mono">{customer.email}</div>}
          {customer.boatModel && <div className="text-[11px] text-slate-700">{customer.boatModel}</div>}
          {customer.notes && <p className="text-[11px] text-slate-600 pt-1 leading-relaxed">{customer.notes}</p>}
        </section>
      )}

      {/* Summary metrics (unboxed clean grid) */}
      <section className="p-4 border-b border-slate-200 grid grid-cols-2 gap-y-3 gap-x-4">
        <div>
          <div className="text-[11px] text-slate-500">Est. Run Time</div>
          <div className="text-sm font-mono font-semibold tabular-nums text-slate-900">
            {stats.estimatedMinutes.toFixed(1)} min
          </div>
        </div>
        <div>
          <div className="text-[11px] text-slate-500">Work Area Fit</div>
          <div
            className={`text-sm font-semibold ${
              stats.fitsMakeraZ1 ? 'text-emerald-700' : 'text-amber-700'
            }`}
          >
            {stats.fitsMakeraZ1 ? 'Fits Z1 Bed' : 'Oversized'}
          </div>
        </div>
        <div>
          <div className="text-[11px] text-slate-500">Cutouts</div>
          <div className="text-sm font-mono tabular-nums text-slate-900">
            {stats.cutoutCount} switch · {stats.mountingCount} mnt
          </div>
        </div>
        <div>
          <div className="text-[11px] text-slate-500">Toolpath Length</div>
          <div className="text-sm font-mono tabular-nums text-slate-900">
            {unit === 'in'
              ? `${(stats.totalCutDistanceMm / 25.4).toFixed(1)} in`
              : `${Math.round(stats.totalCutDistanceMm)} mm`}
          </div>
        </div>
      </section>

      {(stats.overlappingCount > 0 || stats.outOfBoundsCount > 0) && (
        <section className="px-4 py-2.5 bg-amber-50 border-b border-amber-200 text-[11px] text-amber-900">
          {stats.outOfBoundsCount > 0 && (
            <div>{stats.outOfBoundsCount} cutout(s) too close to plate edge (&lt; {fmtDim(3, 0)}).</div>
          )}
          {stats.overlappingCount > 0 && (
            <div>{stats.overlappingCount} cutout(s) overlap or have &lt; {fmtDim(2, 0)} web between them.</div>
          )}
        </section>
      )}

      {/* Engraving Tool Settings */}
      <section className="p-4 border-b border-slate-200 space-y-2.5">
        <h3 className="text-xs font-semibold text-slate-900">Engraving Pass (Op 1)</h3>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[11px] text-slate-600 mb-1">Bit Tip Ø ({unitSuffix})</label>
            <NumericInput
              step={toolStep}
              min={minFineDisp(0.1)}
              max={maxFineDisp(3.0)}
              value={fineVal(cam.engraveToolDiameter)}
              resetKey={unit}
              ariaLabel={`Engraving bit tip diameter (${unitSuffix})`}
              onCommit={(v) => commitCamDim('engraveToolDiameter', v, 0.1, 3.0)}
              className="w-full h-8 px-2 text-xs font-mono tabular-nums text-slate-900 border border-slate-200 rounded focus:outline-none focus:border-sky-600"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-600 mb-1">Depth ({unitSuffix})</label>
            <NumericInput
              step={depthStep}
              min={minFineDisp(0.05)}
              max={maxFineDisp(2.0)}
              value={fineVal(cam.engraveDepth)}
              resetKey={unit}
              ariaLabel={`Engraving depth (${unitSuffix})`}
              onCommit={(v) => commitCamDim('engraveDepth', v, 0.05, 2.0)}
              className="w-full h-8 px-2 text-xs font-mono tabular-nums text-slate-900 border border-slate-200 rounded focus:outline-none focus:border-sky-600"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-600 mb-1">Feed ({rateSuffix})</label>
            <NumericInput
              step={feedStep}
              min={minRateDisp(50)}
              max={maxRateDisp(2000)}
              value={rateVal(cam.engraveFeed)}
              resetKey={unit}
              ariaLabel={`Engraving feed rate (${rateSuffix})`}
              onCommit={(v) => commitCamRate('engraveFeed', v, 50, 2000)}
              className="w-full h-8 px-2 text-xs font-mono tabular-nums text-slate-900 border border-slate-200 rounded focus:outline-none focus:border-sky-600"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-600 mb-1">Spindle RPM</label>
            <NumericInput
              step={500}
              min={1000}
              max={MAKERA_Z1_SPECS.maxRpm}
              value={cam.engraveRpm}
              ariaLabel="Engraving spindle RPM"
              onCommit={(v) => commitCamNum('engraveRpm', v, 1000, MAKERA_Z1_SPECS.maxRpm)}
              className="w-full h-8 px-2 text-xs font-mono tabular-nums text-slate-900 border border-slate-200 rounded focus:outline-none focus:border-sky-600"
            />
          </div>
          <div className="col-span-2">
            <label className="block text-[11px] text-slate-600 mb-1">Plunge ({rateSuffix})</label>
            <NumericInput
              step={plungeStep}
              min={minRateDisp(30)}
              max={maxRateDisp(1000)}
              value={rateVal(cam.engravePlunge)}
              resetKey={unit}
              ariaLabel={`Engraving plunge rate (${rateSuffix})`}
              onCommit={(v) => commitCamRate('engravePlunge', v, 30, 1000)}
              className="w-full h-8 px-2 text-xs font-mono tabular-nums text-slate-900 border border-slate-200 rounded focus:outline-none focus:border-sky-600"
            />
          </div>
        </div>
      </section>

      {/* Outer Perimeter Chamfer / Beveled Edge */}
      <section className="p-4 border-b border-slate-200 space-y-2.5">
        {(() => {
          const chamferOn = Boolean(cam.chamferEnabled);
          const hasCskOp = hasCountersinkToolpath(plate);
          const hasOp2 = hasChamferOperation(plate, cam);
          const cm = getChamferMetrics(plate, cam);
          return (
            <>
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold text-slate-900">
                    {hasOp2 ? 'Beveled Edge (Op 3)' : 'Beveled Edge (Chamfer)'}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {hasCskOp
                      ? 'Perimeter bevel & countersinks (T3 bit)'
                      : 'Outer perimeter chamfering bit'}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={chamferOn}
                  aria-label="Enable beveled edge chamfer"
                  onClick={() =>
                    onUpdateCam({
                      chamferEnabled: !chamferOn,
                      ...(cam.chamferToolDiameter === undefined ? { chamferToolDiameter: 6.35 } : {}),
                      ...(cam.chamferTipDiameter === undefined ? { chamferTipDiameter: 0.5 } : {}),
                      ...(cam.chamferAngle === undefined ? { chamferAngle: 90 } : {}),
                      ...(cam.chamferDepth === undefined ? { chamferDepth: 0.8 } : {}),
                      ...(cam.chamferFeed === undefined ? { chamferFeed: Math.round(cam.cutFeed * 0.9) } : {}),
                      ...(cam.chamferPlunge === undefined ? { chamferPlunge: Math.round(cam.cutPlunge * 0.85) } : {}),
                      ...(cam.chamferRpm === undefined ? { chamferRpm: cam.cutRpm } : {}),
                    })
                  }
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                    chamferOn
                      ? 'bg-sky-700 border-sky-700'
                      : 'bg-slate-200 border-slate-300'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                      chamferOn ? 'translate-x-4.5' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>

              {chamferOn && (
                <div className="space-y-2.5 pt-0.5">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-1">Bit Ø ({unitSuffix})</label>
                      <NumericInput
                        step={unit === 'in' ? 0.025 : 0.5}
                        min={minFineDisp(1.5)}
                        max={maxFineDisp(12.7)}
                        value={fineVal(cam.chamferToolDiameter ?? 6.35)}
                        resetKey={unit}
                        ariaLabel={`Chamfer bit diameter (${unitSuffix})`}
                        onCommit={(v) => commitCamDim('chamferToolDiameter', v, 1.5, 12.7)}
                        className="w-full h-8 px-2 text-xs font-mono tabular-nums text-slate-900 border border-slate-200 rounded focus:outline-none focus:border-sky-600"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-1">Tip Ø ({unitSuffix})</label>
                      <NumericInput
                        step={toolStep}
                        min={0}
                        max={maxFineDisp(3.0)}
                        value={fineVal(cam.chamferTipDiameter ?? 0.5)}
                        resetKey={unit}
                        ariaLabel={`Chamfer bit tip diameter (${unitSuffix})`}
                        onCommit={(v) => commitCamDim('chamferTipDiameter', v, 0, 3.0)}
                        className="w-full h-8 px-2 text-xs font-mono tabular-nums text-slate-900 border border-slate-200 rounded focus:outline-none focus:border-sky-600"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-1">Bit Angle (°)</label>
                      <NumericInput
                        step={15}
                        min={30}
                        max={120}
                        value={cam.chamferAngle ?? 90}
                        ariaLabel="Chamfer bit included angle"
                        onCommit={(v) => commitCamNum('chamferAngle', v, 30, 120)}
                        className="w-full h-8 px-2 text-xs font-mono tabular-nums text-slate-900 border border-slate-200 rounded focus:outline-none focus:border-sky-600"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-1">Depth ({unitSuffix})</label>
                      <NumericInput
                        step={fineStep}
                        min={minFineDisp(0.1)}
                        max={maxFineDisp(Math.max(0.2, Number((plate.thickness - 0.1).toFixed(2))))}
                        value={fineVal(cam.chamferDepth ?? 0.8)}
                        resetKey={unit}
                        ariaLabel={`Chamfer bevel depth (${unitSuffix})`}
                        onCommit={(v) =>
                          commitCamDim(
                            'chamferDepth',
                            v,
                            0.1,
                            Math.max(0.2, Number((plate.thickness - 0.1).toFixed(2)))
                          )
                        }
                        className="w-full h-8 px-2 text-xs font-mono tabular-nums text-slate-900 border border-slate-200 rounded focus:outline-none focus:border-sky-600"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-1">Feed ({rateSuffix})</label>
                      <NumericInput
                        step={feedStep}
                        min={minRateDisp(50)}
                        max={maxRateDisp(2000)}
                        value={rateVal(cam.chamferFeed ?? Math.round(cam.cutFeed * 0.9))}
                        resetKey={unit}
                        ariaLabel={`Chamfer feed rate (${rateSuffix})`}
                        onCommit={(v) => commitCamRate('chamferFeed', v, 50, 2000)}
                        className="w-full h-8 px-2 text-xs font-mono tabular-nums text-slate-900 border border-slate-200 rounded focus:outline-none focus:border-sky-600"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-600 mb-1">Spindle RPM</label>
                      <NumericInput
                        step={500}
                        min={1000}
                        max={MAKERA_Z1_SPECS.maxRpm}
                        value={cam.chamferRpm ?? cam.cutRpm}
                        ariaLabel="Chamfer spindle RPM"
                        onCommit={(v) => commitCamNum('chamferRpm', v, 1000, MAKERA_Z1_SPECS.maxRpm)}
                        className="w-full h-8 px-2 text-xs font-mono tabular-nums text-slate-900 border border-slate-200 rounded focus:outline-none focus:border-sky-600"
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="block text-[11px] text-slate-600 mb-1">Plunge ({rateSuffix})</label>
                      <NumericInput
                        step={plungeStep}
                        min={minRateDisp(30)}
                        max={maxRateDisp(1000)}
                        value={rateVal(cam.chamferPlunge ?? Math.round(cam.cutPlunge * 0.85))}
                        resetKey={unit}
                        ariaLabel={`Chamfer plunge rate (${rateSuffix})`}
                        onCommit={(v) => commitCamRate('chamferPlunge', v, 30, 1000)}
                        className="w-full h-8 px-2 text-xs font-mono tabular-nums text-slate-900 border border-slate-200 rounded focus:outline-none focus:border-sky-600"
                      />
                    </div>
                  </div>
                  <div className="text-[10px] text-slate-500 font-mono leading-relaxed">
                    {cm.bevelAngleDeg.toFixed(0)}° bevel · {fmtDim(cm.bevelWidthMm)} top width · Z −{fmtDim(cm.totalPlungeDepthMm)}
                  </div>
                  {(cm.exceedsFlute || cm.exceedsThickness) && (
                    <div className="p-2 rounded border border-amber-200 bg-amber-50 text-[10px] text-amber-900 leading-snug">
                      {cm.exceedsThickness
                        ? 'Bevel depth meets or exceeds plate thickness.'
                        : `Depth exceeds ${fmtDim(cm.toolDia)} bit cutting flute (max ${fmtDim(cm.maxFluteDepthMm)}).`}
                    </div>
                  )}
                </div>
              )}
            </>
          );
        })()}
      </section>

      {/* Cutout End Mill Settings */}
      <section className="p-4 border-b border-slate-200 space-y-2.5">
        <h3 className="text-xs font-semibold text-slate-900">
          Cutouts &amp; Profile (Op 2)
        </h3>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[11px] text-slate-600 mb-1">End Mill Ø ({unitSuffix})</label>
            <NumericInput
              step={toolStep}
              min={minFineDisp(0.8)}
              max={maxFineDisp(6.35)}
              value={fineVal(cam.cutToolDiameter)}
              resetKey={unit}
              ariaLabel={`End mill diameter (${unitSuffix})`}
              onCommit={(v) => commitCamDim('cutToolDiameter', v, 0.8, 6.35)}
              className="w-full h-8 px-2 text-xs font-mono tabular-nums text-slate-900 border border-slate-200 rounded focus:outline-none focus:border-sky-600"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-600 mb-1">Stepdown ({unitSuffix})</label>
            <NumericInput
              step={fineStep}
              min={minFineDisp(0.1)}
              max={maxFineDisp(5.0)}
              value={fineVal(cam.cutStepdown)}
              resetKey={unit}
              ariaLabel={`Stepdown depth (${unitSuffix})`}
              onCommit={(v) => commitCamDim('cutStepdown', v, 0.1, 5.0)}
              className="w-full h-8 px-2 text-xs font-mono tabular-nums text-slate-900 border border-slate-200 rounded focus:outline-none focus:border-sky-600"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-600 mb-1">Feed ({rateSuffix})</label>
            <NumericInput
              step={feedStep}
              min={minRateDisp(50)}
              max={maxRateDisp(2000)}
              value={rateVal(cam.cutFeed)}
              resetKey={unit}
              ariaLabel={`Cutout feed rate (${rateSuffix})`}
              onCommit={(v) => commitCamRate('cutFeed', v, 50, 2000)}
              className="w-full h-8 px-2 text-xs font-mono tabular-nums text-slate-900 border border-slate-200 rounded focus:outline-none focus:border-sky-600"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-600 mb-1">Spindle RPM</label>
            <NumericInput
              step={500}
              min={1000}
              max={MAKERA_Z1_SPECS.maxRpm}
              value={cam.cutRpm}
              ariaLabel="Cutout spindle RPM"
              onCommit={(v) => commitCamNum('cutRpm', v, 1000, MAKERA_Z1_SPECS.maxRpm)}
              className="w-full h-8 px-2 text-xs font-mono tabular-nums text-slate-900 border border-slate-200 rounded focus:outline-none focus:border-sky-600"
            />
          </div>
          <div className="col-span-2">
            <label className="block text-[11px] text-slate-600 mb-1">Plunge ({rateSuffix})</label>
            <NumericInput
              step={plungeStep}
              min={minRateDisp(30)}
              max={maxRateDisp(1000)}
              value={rateVal(cam.cutPlunge)}
              resetKey={unit}
              ariaLabel={`Cutout plunge rate (${rateSuffix})`}
              onCommit={(v) => commitCamRate('cutPlunge', v, 30, 1000)}
              className="w-full h-8 px-2 text-xs font-mono tabular-nums text-slate-900 border border-slate-200 rounded focus:outline-none focus:border-sky-600"
            />
          </div>
        </div>

        <div className="space-y-2 pt-1">
          <label className="flex items-center justify-between text-xs text-slate-700 cursor-pointer">
            <span>{cam.tabCount === 4 ? '4' : '6'} Holding tabs on perimeter</span>
            <input
              type="checkbox"
              checked={cam.useTabs}
              onChange={(e) =>
                onUpdateCam({
                  useTabs: e.target.checked,
                  ...(e.target.checked && cam.tabCount !== 4 && cam.tabCount !== 6 ? { tabCount: 6 } : {}),
                  ...(e.target.checked && !Number.isFinite(cam.tabWidth) ? { tabWidth: 5.0 } : {}),
                  ...(e.target.checked && !Number.isFinite(cam.tabHeight) ? { tabHeight: 0.8 } : {}),
                })
              }
              className="accent-sky-700 w-3.5 h-3.5"
            />
          </label>
          {cam.useTabs && (() => {
            const curTabCount: 4 | 6 = cam.tabCount === 4 ? 4 : 6;
            const maxTabHeightMm = Math.max(0.4, Math.round((plate.thickness - 0.2) * 100) / 100);
            const curTabWidthMm = Number.isFinite(cam.tabWidth) && cam.tabWidth > 0 ? cam.tabWidth : 5.0;
            const curTabHeightMm = Number.isFinite(cam.tabHeight) && cam.tabHeight > 0 ? cam.tabHeight : 0.8;
            return (
              <div className="space-y-2 pl-2 border-l-2 border-amber-200 pb-0.5">
                <div className="space-y-1">
                  <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Holding tab count">
                    {([4, 6] as const).map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        role="radio"
                        aria-checked={curTabCount === cnt}
                        onClick={() => onUpdateCam({ tabCount: cnt })}
                        className={`h-7 text-[11px] font-medium rounded border transition-colors cursor-pointer ${
                          curTabCount === cnt
                            ? 'bg-sky-700 border-sky-700 text-white'
                            : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                        }`}
                      >
                        {cnt} Tabs
                      </button>
                    ))}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {curTabCount === 4
                      ? '1 tab centered on each side'
                      : '2 tabs per long side · 1 centered per short side'}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">Tab Width ({unitSuffix})</label>
                    <NumericInput
                      step={unit === 'in' ? 0.02 : 0.5}
                      min={minDisp(1.0)}
                      max={maxDisp(25.0)}
                      value={numVal(curTabWidthMm)}
                      resetKey={unit}
                      ariaLabel={`Holding tab width (${unitSuffix})`}
                      onCommit={(v) => commitCamDim('tabWidth', v, 1.0, 25.0)}
                      className="w-full h-8 px-2 text-xs font-mono tabular-nums text-slate-900 border border-slate-200 rounded focus:outline-none focus:border-sky-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 mb-1">Tab Height ({unitSuffix})</label>
                    <NumericInput
                      step={fineStep}
                      min={minFineDisp(0.2)}
                      max={maxFineDisp(maxTabHeightMm)}
                      value={fineVal(curTabHeightMm)}
                      resetKey={unit}
                      ariaLabel={`Holding tab height (${unitSuffix})`}
                      onCommit={(v) => commitCamDim('tabHeight', v, 0.2, maxTabHeightMm)}
                      className="w-full h-8 px-2 text-xs font-mono tabular-nums text-slate-900 border border-slate-200 rounded focus:outline-none focus:border-sky-600"
                    />
                  </div>
                </div>
                {curTabHeightMm >= plate.thickness && (
                  <div className="text-[10px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1 leading-snug">
                    Tab height meets or exceeds plate thickness ({fmtDim(plate.thickness)}); G-code caps lift to stay inside stock.
                  </div>
                )}
              </div>
            );
          })()}
          <label className="flex items-center justify-between text-xs text-slate-700 cursor-pointer">
            <span>Cut mounting screw holes</span>
            <input
              type="checkbox"
              checked={cam.cutMountingHoles}
              onChange={(e) => onUpdateCam({ cutMountingHoles: e.target.checked })}
              className="accent-sky-700 w-3.5 h-3.5"
            />
          </label>
          <label className="flex items-center justify-between text-xs text-slate-700 cursor-pointer">
            <span>Cut outer plate perimeter</span>
            <input
              type="checkbox"
              checked={cam.cutPerimeter}
              onChange={(e) => onUpdateCam({ cutPerimeter: e.target.checked })}
              className="accent-sky-700 w-3.5 h-3.5"
            />
          </label>
        </div>
      </section>

      {/* Stock Size & Panel Placement */}
      <section className="p-4 border-b border-slate-200 space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-slate-900">Stock Size & Placement</h3>
          <span className="text-[10px] font-mono text-slate-500">{unitSuffix}</span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[11px] text-slate-600 mb-1">
              Stock W ({unitSuffix})
            </label>
            <NumericInput
              step={stockStep}
              min={minDisp(10)}
              max={maxDisp(400)}
              value={numVal(stock.stockWidth)}
              resetKey={unit}
              ariaLabel={`Stock width (${unitSuffix})`}
              onCommit={(v) => commitStockDim('stockWidth', v)}
              className={`w-full h-8 px-2 text-xs font-mono tabular-nums border rounded focus:outline-none focus:border-sky-600 ${
                stock.exceedsZ1X ? 'border-amber-500 text-amber-900' : 'border-slate-200 text-slate-900'
              }`}
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-600 mb-1">
              Stock H ({unitSuffix})
            </label>
            <NumericInput
              step={stockStep}
              min={minDisp(10)}
              max={maxDisp(400)}
              value={numVal(stock.stockHeight)}
              resetKey={unit}
              ariaLabel={`Stock height (${unitSuffix})`}
              onCommit={(v) => commitStockDim('stockHeight', v)}
              className={`w-full h-8 px-2 text-xs font-mono tabular-nums border rounded focus:outline-none focus:border-sky-600 ${
                stock.exceedsZ1Y ? 'border-amber-500 text-amber-900' : 'border-slate-200 text-slate-900'
              }`}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1 bg-slate-100 p-0.5 rounded">
          <button
            type="button"
            onClick={handleCenterOnStock}
            className={`py-1 px-1.5 text-[11px] font-medium rounded transition-colors cursor-pointer flex items-center justify-center gap-1 ${
              stock.centered
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <AlignCenter className="w-3 h-3" />
            Center on Stock
          </button>
          <button
            type="button"
            onClick={handleEnableCustomOffset}
            className={`py-1 px-1.5 text-[11px] font-medium rounded transition-colors cursor-pointer ${
              !stock.centered
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Custom Offset
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[11px] text-slate-600 mb-1">
              Offset X Left ({unitSuffix})
            </label>
            <NumericInput
              step={fineStep}
              min={minDisp(-200)}
              max={maxDisp(350)}
              value={numVal(stock.offsetX)}
              resetKey={`${unit}:${stock.centered ? 'c' : 'm'}`}
              ariaLabel={`Panel offset X from stock left edge (${unitSuffix})`}
              onCommit={(v) => commitStockOffset('stockOffsetX', v)}
              className="w-full h-8 px-2 text-xs font-mono tabular-nums text-slate-900 border border-slate-200 rounded focus:outline-none focus:border-sky-600"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-600 mb-1">
              Offset Y Bottom ({unitSuffix})
            </label>
            <NumericInput
              step={fineStep}
              min={minDisp(-200)}
              max={maxDisp(350)}
              value={numVal(stock.offsetY)}
              resetKey={`${unit}:${stock.centered ? 'c' : 'm'}`}
              ariaLabel={`Panel offset Y from stock bottom edge (${unitSuffix})`}
              onCommit={(v) => commitStockOffset('stockOffsetY', v)}
              className="w-full h-8 px-2 text-xs font-mono tabular-nums text-slate-900 border border-slate-200 rounded focus:outline-none focus:border-sky-600"
            />
          </div>
        </div>

        {!stock.fitsPlate && (
          <div className="p-2 rounded border border-amber-200 bg-amber-50 text-[11px] text-amber-900 leading-snug">
            Finished plate extends outside the stock boundary. Increase stock size or adjust offsets.
          </div>
        )}
      </section>

      {/* Z1 Bed Placement & Anchor Point */}
      <section className="p-4 border-b border-slate-200 space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-slate-900">Z1 Bed Placement &amp; Anchor</h3>
          <span className="text-[10px] font-mono text-slate-500">
            {unit === 'in'
              ? `${(MAKERA_Z1_SPECS.workX / 25.4).toFixed(2)}×${(MAKERA_Z1_SPECS.workY / 25.4).toFixed(2)} in`
              : `${MAKERA_Z1_SPECS.workX}×${MAKERA_Z1_SPECS.workY} mm`}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-1 bg-slate-100 p-0.5 rounded">
          <button
            type="button"
            onClick={() => onUpdateCam({ bedPlacement: 'centered' })}
            className={`py-1 px-1.5 text-[11px] font-medium rounded transition-colors cursor-pointer flex items-center justify-center gap-1 whitespace-nowrap ${
              stock.bedPlacement === 'centered'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <AlignCenter className="w-3 h-3 shrink-0" />
            Center on Bed
          </button>
          <button
            type="button"
            onClick={() => onUpdateCam({ bedPlacement: 'anchor' })}
            className={`py-1 px-1.5 text-[11px] font-medium rounded transition-colors cursor-pointer flex items-center justify-center gap-1 whitespace-nowrap ${
              stock.bedPlacement === 'anchor'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Anchor className="w-3 h-3 shrink-0" />
            X0,Y0 at Anchor
          </button>
        </div>

        {/* Separate Global Bed Anchor Point inputs (matches Makera Studio Anchor 1 convention) */}
        <div className="rounded border border-slate-200 bg-slate-50 p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-slate-700">
              Bed Anchor Point
            </span>
            <button
              type="button"
              onClick={handleSetGlobalAnchorZero}
              title="Set anchor to bottom-left corner of Makera Z1 bed (0, 0) — matches Makera Studio Anchor 1"
              className={`px-2 py-0.5 text-[10px] font-medium rounded border transition-colors cursor-pointer flex items-center gap-1 ${
                stock.isGlobalAnchorZero
                  ? 'bg-violet-700 border-violet-700 text-white'
                  : 'bg-white border-slate-200 text-slate-700 hover:border-violet-400 hover:text-violet-800'
              }`}
            >
              <Crosshair className="w-2.5 h-2.5" />
              Global 0,0
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[10px] text-slate-600 mb-1">
                Anchor X ({unitSuffix})
              </label>
              <NumericInput
                step={fineStep}
                min={minDisp(-200)}
                max={maxDisp(MAKERA_Z1_SPECS.workX)}
                value={numVal(stock.bedAnchorX)}
                resetKey={`${unit}:${stock.bedAnchorX}`}
                ariaLabel={`Bed anchor X coordinate (${unitSuffix})`}
                onCommit={(v) => commitBedAnchor('bedAnchorX', v)}
                className="w-full h-7 px-2 text-xs font-mono tabular-nums text-slate-900 bg-white border border-slate-200 rounded focus:outline-none focus:border-violet-600"
              />
            </div>
            <div>
              <label className="block text-[10px] text-slate-600 mb-1">
                Anchor Y ({unitSuffix})
              </label>
              <NumericInput
                step={fineStep}
                min={minDisp(-200)}
                max={maxDisp(MAKERA_Z1_SPECS.workY)}
                value={numVal(stock.bedAnchorY)}
                resetKey={`${unit}:${stock.bedAnchorY}`}
                ariaLabel={`Bed anchor Y coordinate (${unitSuffix})`}
                onCommit={(v) => commitBedAnchor('bedAnchorY', v)}
                className="w-full h-7 px-2 text-xs font-mono tabular-nums text-slate-900 bg-white border border-slate-200 rounded focus:outline-none focus:border-violet-600"
              />
            </div>
          </div>
          <div className="text-[10px] text-slate-500 font-mono tabular-nums leading-snug">
            {stock.isGlobalAnchorZero
              ? 'Global Anchor 0,0 = bottom-left corner of Z1 bed'
              : `Measured from Z1 bed bottom-left (0, 0)`}
            <br />
            {stock.bedPlacement === 'anchor'
              ? `Stock X0,Y0 → Bed (${numVal(stock.bedAnchorX)}, ${numVal(stock.bedAnchorY)}) ${unitSuffix}`
              : `Stock BL on Bed → (${numVal(stock.stockBedLeft)}, ${numVal(stock.stockBedBottom)}) ${unitSuffix}`}
          </div>
        </div>

        {!stock.fitsZ1 && (
          <div className="p-2 rounded border border-amber-200 bg-amber-50 text-[11px] text-amber-900 leading-snug">
            {stock.bedPlacement === 'anchor'
              ? `Stock extends past the Makera Z1 ${unit === 'in' ? `${(MAKERA_Z1_SPECS.workX / 25.4).toFixed(2)} × ${(MAKERA_Z1_SPECS.workY / 25.4).toFixed(2)} in` : `${MAKERA_Z1_SPECS.workX} × ${MAKERA_Z1_SPECS.workY} mm`} bed at this anchor position. Adjust anchor X/Y or stock size.`
              : `Stock exceeds the Makera Z1 ${unit === 'in' ? `${(MAKERA_Z1_SPECS.workX / 25.4).toFixed(2)} × ${(MAKERA_Z1_SPECS.workY / 25.4).toFixed(2)} in` : `${MAKERA_Z1_SPECS.workX} × ${MAKERA_Z1_SPECS.workY} mm`} bed travel.`}
          </div>
        )}
      </section>

      {/* Work Origin */}
      <section className="p-4 space-y-2">
        <h3 className="text-xs font-semibold text-slate-900">Work Zero Origin (G54)</h3>
        <div className="grid grid-cols-2 gap-1 bg-slate-100 p-0.5 rounded">
          {(
            [
              { id: 'bottom-left', label: 'Stock Bottom-Left' },
              { id: 'center', label: 'Stock Center' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => onUpdateCam({ origin: opt.id })}
              className={`py-1 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                cam.origin === opt.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <p className="text-[11px] text-slate-500 leading-relaxed">
          Work zero is always relative to the stock blank. In Anchor mode, Stock X0,Y0 locks onto the Z1 Bed Anchor point. Bed travel: {unit === 'in'
            ? `${(MAKERA_Z1_SPECS.workX / 25.4).toFixed(2)} × ${(MAKERA_Z1_SPECS.workY / 25.4).toFixed(2)} × ${(MAKERA_Z1_SPECS.workZ / 25.4).toFixed(2)} in`
            : `${MAKERA_Z1_SPECS.workX} × ${MAKERA_Z1_SPECS.workY} × ${MAKERA_Z1_SPECS.workZ} mm`}. Max {MAKERA_Z1_SPECS.maxRpm.toLocaleString()} RPM ({MAKERA_Z1_SPECS.spindleWatts}W).
        </p>
      </section>
    </aside>
  );
}
