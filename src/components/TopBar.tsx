import { Download, FolderOpen, PlayCircle, Save } from 'lucide-react';
import { ViewMode } from '../types/panel';

interface TopBarProps {
  viewMode: ViewMode;
  onChangeView: (mode: ViewMode) => void;
  onOpenTemplates: () => void;
  onOpenCustomerTool: () => void;
  onOpenTutorial: () => void;
  onOpenFile: () => void;
  onSaveFile: () => void;
  onOpenExport: () => void;
}

export function TopBar({
  viewMode,
  onChangeView,
  onOpenTemplates,
  onOpenCustomerTool,
  onOpenTutorial,
  onOpenFile,
  onSaveFile,
  onOpenExport,
}: TopBarProps) {
  const navItems: Array<{ label: string; active: boolean; onClick: () => void }> = [
    { label: 'Design', active: viewMode === 'design', onClick: () => onChangeView('design') },
    { label: 'Blueprint', active: viewMode === 'blueprint', onClick: () => onChangeView('blueprint') },
    { label: 'Toolpaths', active: viewMode === 'toolpaths', onClick: () => onChangeView('toolpaths') },
    { label: 'Templates', active: false, onClick: onOpenTemplates },
    { label: 'Rendering', active: viewMode === 'rendering', onClick: () => onChangeView('rendering') },
    { label: 'Customer Tool', active: false, onClick: onOpenCustomerTool },
  ];

  return (
    <header className="h-14 shrink-0 bg-white border-b border-slate-200 px-5 flex items-center justify-between gap-4 z-20">
      <button
        type="button"
        onClick={() => onChangeView('design')}
        className="text-[17px] font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 rounded"
      >
        HelmMill Studio
      </button>

      <nav className="flex items-center gap-6" aria-label="Workspace views">
        {navItems.map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={item.onClick}
            className={`relative py-4 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:text-sky-700 cursor-pointer ${
              item.active
                ? 'text-sky-700'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {item.label}
            {item.active && (
              <span
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-0.5 bg-sky-700"
              />
            )}
          </button>
        ))}
      </nav>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onOpenTutorial}
          title="Watch step-by-step video tutorial"
          className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-sky-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 cursor-pointer"
        >
          <PlayCircle className="w-4 h-4" />
          Tutorial
        </button>
        <button
          type="button"
          onClick={onOpenFile}
          title="Open saved panel (.json or .obj) · Ctrl+O"
          className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 cursor-pointer"
        >
          <FolderOpen className="w-4 h-4" />
          Open
        </button>
        <button
          type="button"
          onClick={onSaveFile}
          title="Save panel file (.json) · Ctrl+S"
          className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 cursor-pointer"
        >
          <Save className="w-4 h-4" />
          Save
        </button>
        <button
          type="button"
          onClick={onOpenExport}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-sky-700 hover:bg-sky-800 active:bg-sky-900 rounded-md transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-sky-600 cursor-pointer"
        >
          <Download className="w-4 h-4" />
          Export CNC
        </button>
      </div>
    </header>
  );
}
