import React, { useRef, useState } from 'react';
import { Check, Copy, Download, ExternalLink, Upload, X } from 'lucide-react';
import { parseImportedPanelFile } from '../lib/cadObj';
import { PanelProject } from '../types/panel';

interface CustomerToolModalProps {
  onImportProject: (project: PanelProject) => void;
  onClose: () => void;
}

export function CustomerToolModal({ onImportProject, onClose }: CustomerToolModalProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [copiedEmbed, setCopiedEmbed] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [showPreview, setShowPreview] = useState(false);

  const fileUrl = `${window.location.origin}/customer-panel-designer.html`;
  const embedSnippet = `<iframe src="customer-panel-designer.html" title="Custom Boat Switch Panel Designer" style="width:100%;height:760px;border:1px solid #e2e8f0;border-radius:8px;" loading="lazy"></iframe>`;

  const handleDownloadStandalone = async () => {
    const res = await fetch('/customer-panel-designer.html');
    const html = await res.text();
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'customer-panel-designer.html';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleCopyEmbed = async () => {
    await navigator.clipboard.writeText(embedSnippet);
    setCopiedEmbed(true);
    setTimeout(() => setCopiedEmbed(false), 1800);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);
    const reader = new FileReader();
    reader.onload = () => {
      const parsed = parseImportedPanelFile(file.name, String(reader.result ?? ''));
      if (!parsed) {
        setImportError(
          'Could not find embedded panel data in that file. Please import a .obj file exported from the Customer Panel Designer or a .panel.json file.'
        );
        return;
      }
      const nextProject: PanelProject = {
        ...parsed.project,
        ...(parsed.customer ? { customer: parsed.customer } : {}),
      };
      onImportProject(nextProject);
      onClose();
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
        className={`w-full ${showPreview ? 'max-w-6xl h-[88vh]' : 'max-w-2xl max-h-[88vh]'} bg-white rounded-lg border border-slate-200 shadow-xl flex flex-col overflow-hidden transition-all`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Customer Panel Designer
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Standalone single-file web tool for buyers to design their switch panel and send you a 3D CAD (.obj) file.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close customer tool modal"
            className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {showPreview ? (
          <div className="flex-1 min-h-0 flex flex-col">
            <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
              <span className="text-slate-600">
                Live preview of <span className="font-mono text-slate-900">customer-panel-designer.html</span>
              </span>
              <button
                type="button"
                onClick={() => setShowPreview(false)}
                className="text-sky-700 font-medium hover:underline cursor-pointer"
              >
                Back to options
              </button>
            </div>
            <iframe
              src="/customer-panel-designer.html"
              title="Customer Switch Panel Designer Preview"
              className="flex-1 w-full border-0 bg-white"
            />
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            <section className="space-y-3">
              <h3 className="text-xs font-semibold text-slate-900">
                1. Share or Embed on Your Website
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                This standalone file includes only the 2D/3D switch panel modeling tool and exports a 3D CAD <span className="font-mono">.obj</span> file. It keeps all CNC G-code, Makera Z1 setup, and feeds/speeds hidden inside your shop app.
              </p>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={handleDownloadStandalone}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-sky-700 hover:bg-sky-800 rounded-md transition-colors cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  Download customer-panel-designer.html
                </button>
                <button
                  type="button"
                  onClick={() => setShowPreview(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-md cursor-pointer"
                >
                  Preview Live
                </button>
                <a
                  href={fileUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-50 border border-slate-200 rounded-md"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Open Page
                </a>
              </div>

              <div className="pt-2">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-[11px] font-medium text-slate-600">
                    Website Embed Snippet (after uploading the HTML file)
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyEmbed}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-700 hover:underline cursor-pointer"
                  >
                    {copiedEmbed ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    {copiedEmbed ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <pre className="p-3 bg-slate-950 text-slate-200 rounded-md text-[11px] font-mono overflow-x-auto leading-relaxed">
                  {embedSnippet}
                </pre>
              </div>
            </section>

            <section className="pt-5 border-t border-slate-200 space-y-3">
              <h3 className="text-xs font-semibold text-slate-900">
                2. Import a Customer’s 3D CAD File (.obj)
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                When a buyer sends back their exported <span className="font-mono">.obj</span> CAD file, import it here to load every exact cutout, mounting hole, material finish, engraved label, and order note straight into HelmMill Studio for Makera Z1 G-code generation.
              </p>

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
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-900 bg-white hover:bg-sky-50 hover:border-sky-400 border border-slate-300 rounded-md transition-colors cursor-pointer"
              >
                <Upload className="w-4 h-4 text-sky-700" />
                Import Customer CAD (.obj / .json)
              </button>

              {importError && (
                <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded px-3 py-2">
                  {importError}
                </p>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
