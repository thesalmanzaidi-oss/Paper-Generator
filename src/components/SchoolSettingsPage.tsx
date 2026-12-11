import React, { useRef, useState } from 'react';
import { Check, RotateCcw, Upload } from 'lucide-react';
import type { SchoolSettings } from '../types/paper';
import {
  DEFAULT_SCHOOL_LOGO_DATA_URL,
  DEFAULT_SCHOOL_SETTINGS,
} from '../utils/schoolTemplates';

interface SchoolSettingsPageProps {
  settings: SchoolSettings;
  onSaveSettings: (next: SchoolSettings) => void;
  onApplyToCurrentPaper: (next: SchoolSettings) => void;
}

async function resizeLogoToDataUrl(file: File): Promise<string> {
  if (file.type === 'image/svg+xml') {
    const svgText = await file.text();
    return `data:image/svg+xml;utf8,${encodeURIComponent(svgText)}`;
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const src = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        const maxDim = 360;
        const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(src);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/png'));
      };
      img.onerror = () => reject(new Error('Could not read the selected logo image.'));
      img.src = src;
    };
    reader.onerror = () => reject(new Error('Failed to read the selected file.'));
    reader.readAsDataURL(file);
  });
}

export const SchoolSettingsPage: React.FC<SchoolSettingsPageProps> = ({
  settings,
  onSaveSettings,
  onApplyToCurrentPaper,
}) => {
  const [draft, setDraft] = useState<SchoolSettings>(settings);
  const [savedNotice, setSavedNotice] = useState(false);
  const [logoError, setLogoError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleLogoFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLogoError('');

    if (!file.type.startsWith('image/')) {
      setLogoError('Please choose a valid PNG, JPG, or SVG image file.');
      return;
    }

    try {
      const dataUrl = await resizeLogoToDataUrl(file);
      setDraft((prev) => ({ ...prev, logoDataUrl: dataUrl }));
      setSavedNotice(false);
    } catch (err) {
      setLogoError(err instanceof Error ? err.message : 'Unable to load logo.');
    } finally {
      e.target.value = '';
    }
  };

  const updateMarksBox = (field: 'hw' | 'r' | 'w' | 't', val: number) => {
    setDraft((prev) => {
      const nextBox = { ...prev.defaultMarksBox, [field]: Math.max(0, val) };
      if (field !== 't') {
        nextBox.t = nextBox.hw + nextBox.r + nextBox.w;
      }
      return { ...prev, defaultMarksBox: nextBox };
    });
    setSavedNotice(false);
  };

  const handleSave = (applyNow: boolean) => {
    const cleaned: SchoolSettings = {
      ...draft,
      schoolName: draft.schoolName.trim() || DEFAULT_SCHOOL_SETTINGS.schoolName,
      defaultSession:
        draft.defaultSession.trim() || DEFAULT_SCHOOL_SETTINGS.defaultSession,
    };
    onSaveSettings(cleaned);
    if (applyNow) {
      onApplyToCurrentPaper(cleaned);
    }
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 3000);
  };

  return (
    <div className="space-y-6">
      <section className="bg-white rounded-xl border border-slate-200 p-5 sm:p-8 space-y-7">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-5 border-b border-slate-200">
          <div>
            <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              School Settings & Paper Defaults
            </h2>
            <p className="text-sm text-slate-600 mt-1">
              Saved permanently in your browser and reused automatically across all new exam papers.
            </p>
          </div>
          {savedNotice && (
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold">
              <Check className="w-4 h-4" />
              <span>Settings Saved</span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Left Form Controls */}
          <div className="lg:col-span-7 space-y-5">
            <div>
              <label
                htmlFor="settings-school-name"
                className="block text-sm font-semibold text-slate-800 mb-1.5"
              >
                School Name
              </label>
              <input
                id="settings-school-name"
                type="text"
                value={draft.schoolName}
                onChange={(e) => {
                  setDraft((prev) => ({ ...prev, schoolName: e.target.value }));
                  setSavedNotice(false);
                }}
                placeholder="The Peak School"
                className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="settings-session"
                  className="block text-sm font-semibold text-slate-800 mb-1.5"
                >
                  Default Academic Session
                </label>
                <input
                  id="settings-session"
                  type="text"
                  value={draft.defaultSession}
                  onChange={(e) => {
                    setDraft((prev) => ({ ...prev, defaultSession: e.target.value }));
                    setSavedNotice(false);
                  }}
                  placeholder="2026-27"
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-mono-tabular text-slate-900 focus:border-sky-600 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                  Urdu Subject Direction
                </label>
                <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => {
                      setDraft((prev) => ({ ...prev, defaultUrduRtl: true }));
                      setSavedNotice(false);
                    }}
                    className={`min-h-[36px] rounded-md text-xs font-semibold transition-colors ${
                      draft.defaultUrduRtl
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600'
                    }`}
                  >
                    RTL (Urdu Standard)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDraft((prev) => ({ ...prev, defaultUrduRtl: false }));
                      setSavedNotice(false);
                    }}
                    className={`min-h-[36px] rounded-md text-xs font-semibold transition-colors ${
                      !draft.defaultUrduRtl
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600'
                    }`}
                  >
                    LTR
                  </button>
                </div>
                <p className="text-xs text-slate-500 mt-1">
                  English papers always default to LTR.
                </p>
              </div>
            </div>

            {/* Default Marks Box */}
            <div className="pt-2">
              <label className="block text-sm font-semibold text-slate-800 mb-2">
                Default Header Marks Box (H.W / R / W / T)
              </label>
              <div className="grid grid-cols-4 gap-3 p-4 rounded-lg bg-slate-50 border border-slate-200">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    H.W
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={draft.defaultMarksBox.hw}
                    onChange={(e) => updateMarksBox('hw', Number(e.target.value) || 0)}
                    className="w-full min-h-[40px] rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-mono-tabular"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    R
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={draft.defaultMarksBox.r}
                    onChange={(e) => updateMarksBox('r', Number(e.target.value) || 0)}
                    className="w-full min-h-[40px] rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-mono-tabular"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    W (Written)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={draft.defaultMarksBox.w}
                    onChange={(e) => updateMarksBox('w', Number(e.target.value) || 0)}
                    className="w-full min-h-[40px] rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-mono-tabular"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    T (Total)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={draft.defaultMarksBox.t}
                    onChange={(e) => updateMarksBox('t', Number(e.target.value) || 0)}
                    className="w-full min-h-[40px] rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-mono-tabular"
                  />
                </div>
              </div>
            </div>

            {/* Logo Upload */}
            <div className="pt-2 space-y-2.5">
              <label className="block text-sm font-semibold text-slate-800">
                School Logo
              </label>
              <div className="flex flex-wrap items-center gap-3">
                <div className="w-20 h-20 rounded-lg border border-slate-300 bg-white flex items-center justify-center p-2 overflow-hidden">
                  <img
                    src={draft.logoDataUrl || DEFAULT_SCHOOL_LOGO_DATA_URL}
                    alt="School Logo"
                    className="max-w-full max-h-full object-contain"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/svg+xml"
                    onChange={(e) => void handleLogoFile(e)}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="min-h-[40px] inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-semibold transition-colors"
                  >
                    <Upload className="w-4 h-4" />
                    <span>Upload Logo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDraft((prev) => ({
                        ...prev,
                        logoDataUrl: DEFAULT_SCHOOL_LOGO_DATA_URL,
                      }));
                      setSavedNotice(false);
                    }}
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs sm:text-sm font-medium transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset Default Crest</span>
                  </button>
                </div>
              </div>
              {logoError && <p className="text-xs text-red-700">{logoError}</p>}
              <p className="text-xs text-slate-500">
                Upload once (PNG, JPG, or SVG) — automatically resized for crisp A4 black & white printing.
              </p>
            </div>
          </div>

          {/* Right Live Header Preview */}
          <div className="lg:col-span-5 space-y-3">
            <div className="text-sm font-semibold text-slate-800">
              Live Paper Header Preview
            </div>
            <div className="rounded-lg border border-slate-300 bg-white p-5 font-paper-english text-slate-900">
              <div className="grid grid-cols-3 items-start gap-2">
                <div className="text-[11px] leading-relaxed space-y-1">
                  <div>Date: ________</div>
                  <div>Name: ______________</div>
                  <div>Class: VII</div>
                </div>

                <div className="flex flex-col items-center text-center">
                  <img
                    src={draft.logoDataUrl || DEFAULT_SCHOOL_LOGO_DATA_URL}
                    alt={draft.schoolName}
                    className="h-14 w-auto object-contain"
                  />
                  <div className="text-[11px] font-bold tracking-tight mt-0.5">
                    {draft.schoolName}
                  </div>
                  <div className="text-[11px] italic mt-0.5">
                    Mid-Term {draft.defaultSession || '2026-27'}
                  </div>
                </div>

                <div className="flex justify-end">
                  <table className="border-collapse text-[11px] tabular-nums">
                    <thead>
                      <tr>
                        <th className="border border-slate-900 px-1.5 py-0.5 whitespace-nowrap">
                          H.W
                        </th>
                        <th className="border border-slate-900 px-1.5 py-0.5 whitespace-nowrap">
                          R
                        </th>
                        <th className="border border-slate-900 px-1.5 py-0.5 whitespace-nowrap">
                          W
                        </th>
                        <th className="border border-slate-900 px-1.5 py-0.5 whitespace-nowrap">
                          T
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr className="text-center">
                        <td className="border border-slate-900 px-1.5 py-0.5 whitespace-nowrap">
                          {draft.defaultMarksBox.hw}
                        </td>
                        <td className="border border-slate-900 px-1.5 py-0.5 whitespace-nowrap">
                          {draft.defaultMarksBox.r}
                        </td>
                        <td className="border border-slate-900 px-1.5 py-0.5 whitespace-nowrap">
                          {draft.defaultMarksBox.w}
                        </td>
                        <td className="border border-slate-900 px-1.5 py-0.5 whitespace-nowrap font-bold">
                          {draft.defaultMarksBox.t}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="text-center font-bold text-base mt-3 mb-2 font-paper-urdu">
                اردو
              </div>
              <div className="paper-double-line" />
            </div>
          </div>
        </div>

        <div className="pt-5 border-t border-slate-200 flex flex-wrap items-center justify-end gap-3">
          <button
            type="button"
            onClick={() => handleSave(false)}
            className="min-h-[44px] px-5 py-2 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-800 text-sm font-semibold transition-colors"
          >
            Save Defaults Only
          </button>
          <button
            type="button"
            onClick={() => handleSave(true)}
            className="min-h-[44px] px-6 py-2 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-sm font-semibold transition-colors"
          >
            Save & Apply to Current Paper
          </button>
        </div>
      </section>
    </div>
  );
};
