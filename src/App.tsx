import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CustomerToolModal } from './components/CustomerToolModal';
import { DraftingCanvas } from './components/DraftingCanvas';
import { ExportModal } from './components/ExportModal';
import { LeftRail } from './components/LeftRail';
import { RightInspector } from './components/RightInspector';
import { RenderingView } from './components/RenderingView';
import { TemplatesModal } from './components/TemplatesModal';
import { TopBar } from './components/TopBar';
import { TutorialModal } from './components/TutorialModal';
import {
  createDefaultProject,
  DEFAULT_CAM_SETTINGS,
  MATERIAL_SPECS,
  SWITCH_PRESETS,
} from './data/presets';
import { parseImportedPanelFile } from './lib/cadObj';
import { buildToolpaths, downloadTextFile, sanitizeFileSlug } from './lib/camEngine';
import { autoSpaceAndCenterSwitches, round3 } from './lib/geometry';
import {
  CamSettings,
  MaterialId,
  PanelProject,
  PlateConfig,
  SwitchElement,
  SwitchShape,
  UnitMode,
  ViewMode,
} from './types/panel';

const STORAGE_CURRENT_KEY = 'helmmill_current_project_v1';
const STORAGE_SAVED_KEY = 'helmmill_saved_projects_v1';
const MAX_HISTORY = 40;

function normalizeProject(parsed: PanelProject): PanelProject {
  const mat = MATERIAL_SPECS[parsed.plate.materialId] ?? MATERIAL_SPECS['black-acrylic'];
  return {
    ...parsed,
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
      ...Object.fromEntries(
        Object.entries(parsed.cam).filter(
          ([, v]) => v !== undefined && v !== null && (typeof v !== 'number' || Number.isFinite(v))
        )
      ),
    } as CamSettings,
  };
}

function loadInitialProject(): PanelProject {
  try {
    const raw = localStorage.getItem(STORAGE_CURRENT_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as PanelProject;
      if (parsed?.plate && Array.isArray(parsed?.switches) && parsed?.cam) {
        return normalizeProject(parsed);
      }
    }
  } catch {
    // Fall back to default template
  }
  return createDefaultProject();
}

function loadSavedProjects(): PanelProject[] {
  try {
    const raw = localStorage.getItem(STORAGE_SAVED_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed
          .filter((p): p is PanelProject => Boolean(p?.plate && Array.isArray(p?.switches) && p?.cam))
          .map(normalizeProject);
      }
    }
  } catch {
    // Ignore storage parse failure
  }
  return [];
}

export default function App() {
  const [project, setProject] = useState<PanelProject>(loadInitialProject);
  const [savedProjects, setSavedProjects] = useState<PanelProject[]>(loadSavedProjects);
  const [history, setHistory] = useState<PanelProject[]>([]);
  const [future, setFuture] = useState<PanelProject[]>([]);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>('design');
  const [unit, setUnit] = useState<UnitMode>('mm');
  const [showExport, setShowExport] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const [showCustomerTool, setShowCustomerTool] = useState(false);
  const [showTutorial, setShowTutorial] = useState(false);
  const [fileNotice, setFileNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const openFileRef = useRef<HTMLInputElement>(null);
  const noticeTimerRef = useRef<number | null>(null);

  const showNotice = useCallback((text: string, error = false) => {
    setFileNotice({ text, error });
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setFileNotice(null), 3200);
  }, []);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    };
  }, []);

  // Persist current working panel locally
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_CURRENT_KEY, JSON.stringify(project));
    } catch {
      // Ignore quota errors
    }
  }, [project]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SAVED_KEY, JSON.stringify(savedProjects));
    } catch {
      // Ignore quota errors
    }
  }, [savedProjects]);

  const commitProject = useCallback((updater: (prev: PanelProject) => PanelProject) => {
    setProject((prev) => {
      const next = updater(prev);
      setHistory((h) => [...h.slice(-(MAX_HISTORY - 1)), prev]);
      setFuture([]);
      return { ...next, updatedAt: new Date().toISOString() };
    });
  }, []);

  const handleUndo = useCallback(() => {
    setHistory((h) => {
      if (h.length === 0) return h;
      const previous = h[h.length - 1];
      setFuture((f) => [project, ...f.slice(0, MAX_HISTORY - 1)]);
      setProject(previous);
      return h.slice(0, -1);
    });
  }, [project]);

  const handleRedo = useCallback(() => {
    setFuture((f) => {
      if (f.length === 0) return f;
      const next = f[0];
      setHistory((h) => [...h.slice(-(MAX_HISTORY - 1)), project]);
      setProject(next);
      return f.slice(1);
    });
  }, [project]);

  const handleUpdatePlate = useCallback(
    (patch: Partial<PlateConfig>) => {
      commitProject((prev) => ({
        ...prev,
        plate: { ...prev.plate, ...patch },
      }));
    },
    [commitProject]
  );

  const handleApplyMaterial = useCallback(
    (materialId: MaterialId) => {
      const spec = MATERIAL_SPECS[materialId];
      commitProject((prev) => ({
        ...prev,
        plate: { ...prev.plate, materialId },
        cam: {
          ...prev.cam,
          engraveDepth: spec.defaultEngraveDepth,
          engraveFeed: spec.defaultEngraveFeed,
          engravePlunge: spec.defaultEngravePlunge,
          engraveRpm: spec.defaultEngraveRpm,
          chamferFeed: Math.round(spec.defaultCutFeed * 0.9),
          chamferPlunge: Math.round(spec.defaultCutPlunge * 0.85),
          chamferRpm: spec.defaultCutRpm,
          cutFeed: spec.defaultCutFeed,
          cutPlunge: spec.defaultCutPlunge,
          cutStepdown: spec.defaultCutStepdown,
          cutRpm: spec.defaultCutRpm,
        },
      }));
    },
    [commitProject]
  );

  const handleUpdateCam = useCallback(
    (patch: Partial<CamSettings>) => {
      commitProject((prev) => ({
        ...prev,
        cam: { ...prev.cam, ...patch },
      }));
    },
    [commitProject]
  );

  const handleAddSwitch = useCallback(
    (shape: SwitchShape) => {
      const preset = SWITCH_PRESETS.find(
        (p) => p.id === (shape === 'rocker' ? 'carling-contura' : 'push-19')
      )!;
      const id = `sw-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      const offsetIdx = project.switches.length;
      const defaultX = Math.min(
        project.plate.width - 20,
        Math.max(20, project.plate.width / 2 + ((offsetIdx % 3) - 1) * 14)
      );
      const defaultY = Math.min(
        project.plate.height - 22,
        Math.max(22, project.plate.height / 2)
      );

      const newSw: SwitchElement = {
        id,
        shape,
        presetId: preset.id,
        x: round3(defaultX),
        y: round3(defaultY),
        width: preset.width,
        height: preset.height,
        cornerRadius: preset.cornerRadius,
        diameter: preset.diameter,
        rotation: 0,
        label: shape === 'rocker' ? `ACC ${offsetIdx + 1}` : `BTN ${offsetIdx + 1}`,
        subLabel: '',
        labelFont: project.plate.headerFont ?? 'block',
        labelBold: Boolean(project.plate.headerBold),
        labelHeight: 4.0,
        labelOffset: shape === 'rocker' ? 5.5 : 4.5,
        letterSpacing: 0.25,
        showUnderline: false,
        showFrame: false,
        labelPosition: 'below',
      };

      commitProject((prev) => ({
        ...prev,
        switches: [...prev.switches, newSw],
      }));
      setSelectedId(id);
    },
    [commitProject, project.plate.headerBold, project.plate.headerFont, project.plate.height, project.plate.width, project.switches.length]
  );

  const handleUpdateSwitch = useCallback(
    (id: string, patch: Partial<SwitchElement>) => {
      commitProject((prev) => ({
        ...prev,
        switches: prev.switches.map((sw) => (sw.id === id ? { ...sw, ...patch } : sw)),
      }));
    },
    [commitProject]
  );

  const handleMoveSwitch = useCallback(
    (id: string, x: number, y: number, commitHistory = false) => {
      if (commitHistory) {
        commitProject((prev) => ({
          ...prev,
          switches: prev.switches.map((sw) => (sw.id === id ? { ...sw, x, y } : sw)),
        }));
      } else {
        setProject((prev) => ({
          ...prev,
          switches: prev.switches.map((sw) => (sw.id === id ? { ...sw, x, y } : sw)),
        }));
      }
    },
    [commitProject]
  );

  const handleApplyPreset = useCallback(
    (id: string, presetId: string) => {
      const preset = SWITCH_PRESETS.find((p) => p.id === presetId);
      if (!preset) return;
      commitProject((prev) => ({
        ...prev,
        switches: prev.switches.map((sw) =>
          sw.id === id
            ? {
                ...sw,
                shape: preset.shape,
                presetId: preset.id,
                width: preset.width || sw.width,
                height: preset.height || sw.height,
                cornerRadius: preset.shape === 'rocker' ? preset.cornerRadius : sw.cornerRadius,
                diameter: preset.diameter || sw.diameter,
              }
            : sw
        ),
      }));
    },
    [commitProject]
  );

  const handleDuplicateSwitch = useCallback(
    (id: string) => {
      const src = project.switches.find((s) => s.id === id);
      if (!src) return;
      const newId = `sw-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      const copy: SwitchElement = {
        ...src,
        id: newId,
        x: round3(Math.min(project.plate.width - 15, src.x + 28)),
        y: src.y,
      };
      commitProject((prev) => ({
        ...prev,
        switches: [...prev.switches, copy],
      }));
      setSelectedId(newId);
    },
    [commitProject, project.plate.width, project.switches]
  );

  const handleDeleteSwitch = useCallback(
    (id: string) => {
      commitProject((prev) => ({
        ...prev,
        switches: prev.switches.filter((s) => s.id !== id),
      }));
      setSelectedId((curr) => (curr === id ? null : curr));
    },
    [commitProject]
  );

  const handleApplyLabelToAll = useCallback(
    (
      labelHeight: number,
      labelFont: NonNullable<SwitchElement['labelFont']>,
      labelBold: boolean
    ) => {
      commitProject((prev) => ({
        ...prev,
        plate: { ...prev.plate, headerFont: labelFont, headerBold: labelBold },
        switches: prev.switches.map((sw) => ({
          ...sw,
          labelHeight,
          labelFont,
          labelBold,
        })),
      }));
    },
    [commitProject]
  );

  const handleApplyGlobalFont = useCallback(
    (fontId: NonNullable<PlateConfig['headerFont']>) => {
      commitProject((prev) => ({
        ...prev,
        plate: { ...prev.plate, headerFont: fontId },
        switches: prev.switches.map((sw) => ({ ...sw, labelFont: fontId })),
      }));
    },
    [commitProject]
  );

  const handleApplyGlobalBold = useCallback(
    (bold: boolean) => {
      commitProject((prev) => ({
        ...prev,
        plate: { ...prev.plate, headerBold: bold },
        switches: prev.switches.map((sw) => ({ ...sw, labelBold: bold })),
      }));
    },
    [commitProject]
  );

  const handleDistributeRow = useCallback(() => {
    if (project.switches.length < 3) return;
    commitProject((prev) => {
      const sorted = [...prev.switches].sort((a, b) => a.x - b.x);
      const minX = sorted[0].x;
      const maxX = sorted[sorted.length - 1].x;
      const step = (maxX - minX) / (sorted.length - 1);
      const posMap = new Map<string, number>();
      sorted.forEach((s, idx) => posMap.set(s.id, round3(minX + step * idx)));
      return {
        ...prev,
        switches: prev.switches.map((s) => ({
          ...s,
          x: posMap.get(s.id) ?? s.x,
        })),
      };
    });
  }, [commitProject, project.switches.length]);

  const handleAlignCenterY = useCallback(() => {
    if (project.switches.length === 0) return;
    commitProject((prev) => ({
      ...prev,
      switches: prev.switches.map((s) => ({
        ...s,
        y: round3(prev.plate.height / 2),
      })),
    }));
  }, [commitProject, project.switches.length]);

  const handleCenterPlate = useCallback(() => {
    if (project.switches.length === 0) return;
    commitProject((prev) => {
      const minX = Math.min(...prev.switches.map((s) => s.x));
      const maxX = Math.max(...prev.switches.map((s) => s.x));
      const centerShift = prev.plate.width / 2 - (minX + maxX) / 2;
      return {
        ...prev,
        switches: prev.switches.map((s) => ({
          ...s,
          x: round3(s.x + centerShift),
        })),
      };
    });
  }, [commitProject, project.switches.length]);

  const handleAutoSpace = useCallback(() => {
    if (project.switches.length === 0) return;
    commitProject((prev) => ({
      ...prev,
      switches: autoSpaceAndCenterSwitches(prev.plate, prev.switches),
    }));
  }, [commitProject, project.switches.length]);

  const handleLoadProject = useCallback(
    (next: PanelProject) => {
      setHistory((h) => [...h.slice(-(MAX_HISTORY - 1)), project]);
      setFuture([]);
      setProject(next);
      setSelectedId(null);
    },
    [project]
  );

  const handleSaveCurrentCopy = useCallback(() => {
    const snap: PanelProject = {
      ...structuredClone(project),
      id: `save-${Date.now()}`,
      updatedAt: new Date().toISOString(),
    };
    setSavedProjects((prev) => [snap, ...prev]);
  }, [project]);

  const handleDeleteSaved = useCallback((id: string) => {
    setSavedProjects((prev) => prev.filter((p) => p.id !== id));
  }, []);

  const handleSaveFile = useCallback(() => {
    const filename = `${sanitizeFileSlug(project.plate.name)}.panel.json`;
    const payload: PanelProject = {
      ...project,
      updatedAt: new Date().toISOString(),
    };
    downloadTextFile(filename, JSON.stringify(payload, null, 2), 'application/json;charset=utf-8');
    showNotice(`Saved ${filename}`);
  }, [project, showNotice]);

  const handleTriggerOpenFile = useCallback(() => {
    openFileRef.current?.click();
  }, []);

  const handleOpenFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const parsed = parseImportedPanelFile(file.name, String(reader.result ?? ''));
        if (!parsed) {
          showNotice('Could not open file. Choose a saved .json or HelmMill .obj file.', true);
          return;
        }
        handleLoadProject({
          ...parsed.project,
          ...(parsed.customer ? { customer: parsed.customer } : {}),
        });
        showNotice(`Opened ${file.name}`);
      };
      reader.onerror = () => {
        showNotice('Failed to read the selected file.', true);
      };
      reader.readAsText(file);
      e.target.value = '';
    },
    [handleLoadProject, showNotice]
  );

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT');

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleSaveFile();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        handleTriggerOpenFile();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        if (!inInput) {
          e.preventDefault();
          handleUndo();
        }
        return;
      }
      if (
        (e.metaKey || e.ctrlKey) &&
        (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))
      ) {
        if (!inInput) {
          e.preventDefault();
          handleRedo();
        }
        return;
      }
      if (e.key === 'Escape') {
        if (showExport) setShowExport(false);
        else if (showTemplates) setShowTemplates(false);
        else if (showCustomerTool) setShowCustomerTool(false);
        else setSelectedId(null);
        return;
      }

      if (inInput || !selectedId) return;

      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        handleDeleteSwitch(selectedId);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        handleDuplicateSwitch(selectedId);
        return;
      }

      const step = e.shiftKey ? 5 : 0.5;
      const sw = project.switches.find((s) => s.id === selectedId);
      if (!sw) return;

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleMoveSwitch(sw.id, Math.max(0, round3(sw.x - step)), sw.y, true);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleMoveSwitch(sw.id, Math.min(project.plate.width, round3(sw.x + step)), sw.y, true);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        handleMoveSwitch(sw.id, sw.x, Math.max(0, round3(sw.y - step)), true);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        handleMoveSwitch(sw.id, sw.x, Math.min(project.plate.height, round3(sw.y + step)), true);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleDeleteSwitch,
    handleDuplicateSwitch,
    handleMoveSwitch,
    handleRedo,
    handleSaveFile,
    handleTriggerOpenFile,
    handleUndo,
    project.plate.height,
    project.plate.width,
    project.switches,
    selectedId,
    showCustomerTool,
    showExport,
    showTemplates,
  ]);

  const { segments, stats } = useMemo(() => buildToolpaths(project), [project]);
  const selectedSwitch = useMemo(
    () => project.switches.find((s) => s.id === selectedId) ?? null,
    [project.switches, selectedId]
  );

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-[#F4F6F8]">
      <input
        ref={openFileRef}
        type="file"
        accept=".json,.obj"
        className="hidden"
        onChange={handleOpenFileChange}
      />

      <TopBar
        viewMode={viewMode}
        onChangeView={(mode) => {
          setViewMode(mode);
          if (mode === 'toolpaths') setSelectedId(null);
        }}
        onOpenTemplates={() => setShowTemplates(true)}
        onOpenCustomerTool={() => setShowCustomerTool(true)}
        onOpenTutorial={() => setShowTutorial(true)}
        onOpenFile={handleTriggerOpenFile}
        onSaveFile={handleSaveFile}
        onOpenExport={() => setShowExport(true)}
      />

      {fileNotice && (
        <div
          role="status"
          className={`fixed top-16 right-5 z-50 px-3.5 py-2 text-xs font-medium rounded-md border shadow-md ${
            fileNotice.error
              ? 'bg-rose-50 text-rose-800 border-rose-200'
              : 'bg-white text-slate-800 border-slate-200'
          }`}
        >
          {fileNotice.text}
        </div>
      )}

      <main className="flex-1 min-h-0 flex overflow-hidden">
        <LeftRail
          plate={project.plate}
          switches={project.switches}
          selectedId={selectedId}
          unit={unit}
          onChangeUnit={setUnit}
          onUpdatePlate={handleUpdatePlate}
          onApplyMaterial={handleApplyMaterial}
          onApplyGlobalFont={handleApplyGlobalFont}
          onApplyGlobalBold={handleApplyGlobalBold}
          onAddSwitch={handleAddSwitch}
          onSelectSwitch={setSelectedId}
          onDeleteSwitch={handleDeleteSwitch}
        />

        {viewMode === 'rendering' ? (
          <RenderingView
            plate={project.plate}
            switches={project.switches}
            cam={project.cam}
            selectedId={selectedId}
            unit={unit}
            onSelectSwitch={setSelectedId}
          />
        ) : (
          <DraftingCanvas
            plate={project.plate}
            switches={project.switches}
            cam={project.cam}
            segments={segments}
            selectedId={selectedId}
            viewMode={viewMode}
            unit={unit}
            canUndo={history.length > 0}
            canRedo={future.length > 0}
            onSelectSwitch={setSelectedId}
            onMoveSwitch={handleMoveSwitch}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onDistributeRow={handleDistributeRow}
            onAlignCenterY={handleAlignCenterY}
            onCenterPlate={handleCenterPlate}
            onAutoSpace={handleAutoSpace}
          />
        )}

        <RightInspector
          selectedSwitch={selectedSwitch}
          plate={project.plate}
          cam={project.cam}
          stats={stats}
          customer={project.customer}
          unit={unit}
          onUpdateSwitch={handleUpdateSwitch}
          onApplyPreset={handleApplyPreset}
          onDuplicateSwitch={handleDuplicateSwitch}
          onDeleteSwitch={handleDeleteSwitch}
          onUpdateCam={handleUpdateCam}
          onApplyLabelToAll={handleApplyLabelToAll}
        />
      </main>

      {showExport && (
        <ExportModal
          project={project}
          stats={stats}
          onClose={() => setShowExport(false)}
        />
      )}

      {showTemplates && (
        <TemplatesModal
          savedProjects={savedProjects}
          onLoadProject={handleLoadProject}
          onDeleteSaved={handleDeleteSaved}
          onSaveCurrentAsCopy={handleSaveCurrentCopy}
          onImportJson={handleLoadProject}
          onClose={() => setShowTemplates(false)}
        />
      )}

      {showCustomerTool && (
        <CustomerToolModal
          onImportProject={handleLoadProject}
          onClose={() => setShowCustomerTool(false)}
        />
      )}

      {showTutorial && (
        <TutorialModal
          onClose={() => setShowTutorial(false)}
          onJumpToView={(target) => {
            if (target === 'export') setShowExport(true);
            else if (target === 'templates') setShowTemplates(true);
            else {
              setViewMode(target);
              if (target === 'toolpaths') setSelectedId(null);
            }
          }}
        />
      )}
    </div>
  );
}
