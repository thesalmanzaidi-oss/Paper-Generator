import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BookOpenCheck,
  Check,
  FileUp,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  X,
} from 'lucide-react';
import {
  getBlockTypeMeta,
  QUESTION_BLOCK_CATALOG,
  suggestLineLimitForMarks,
  type PaperLanguage,
  type PaperSectionConfig,
  type PatternProfile,
  type QuestionBlockConfig,
  type QuestionBlockType,
  type SubjectCategory,
} from '../types/paper';
import {
  learnPatternFromSampleText,
  type LearnedPatternResult,
} from '../services/geminiService';
import { extractDocxRawText } from '../utils/fileExtractor';

interface PatternSettingsPageProps {
  profiles: PatternProfile[];
  onSaveProfile: (profile: PatternProfile) => void;
  onResetProfile: (profileId: string) => void;
  onResetAllProfiles: () => void;
  onDeleteProfile: (profileId: string) => void;
  onApplyProfileToCurrentPaper: (profile: PatternProfile) => void;
  onReportError: (msg: string) => void;
}

const CATALOG_GROUPS: Array<
  | 'Language & Grammar'
  | 'Literature & Comprehension'
  | 'Objective'
  | 'General & STEM'
> = [
  'Language & Grammar',
  'Literature & Comprehension',
  'Objective',
  'General & STEM',
];

const LANGUAGES: PaperLanguage[] = [
  'Urdu',
  'English',
  'Sindhi',
  'Roman Urdu',
  'Other',
];

export const PatternSettingsPage: React.FC<PatternSettingsPageProps> = ({
  profiles,
  onSaveProfile,
  onResetProfile,
  onResetAllProfiles,
  onDeleteProfile,
  onApplyProfileToCurrentPaper,
  onReportError,
}) => {
  const [selectedId, setSelectedId] = useState<string>(profiles[0]?.id || '');
  const selectedProfile = useMemo(
    () => profiles.find((p) => p.id === selectedId) || profiles[0],
    [profiles, selectedId]
  );

  const [draft, setDraft] = useState<PatternProfile>(() =>
    selectedProfile
      ? JSON.parse(JSON.stringify(selectedProfile))
      : profiles[0]
  );
  const [savedNotice, setSavedNotice] = useState('');
  const [newBlockTypes, setNewBlockTypes] = useState<Record<string, QuestionBlockType>>({});

  // Word pattern learning state
  const sampleFileRef = useRef<HTMLInputElement>(null);
  const [isLearning, setIsLearning] = useState(false);
  const [learnedPreview, setLearnedPreview] = useState<{
    fileName: string;
    result: LearnedPatternResult;
  } | null>(null);

  const selectProfile = (id: string) => {
    setSelectedId(id);
    const found = profiles.find((p) => p.id === id);
    if (found) {
      setDraft(JSON.parse(JSON.stringify(found)));
    }
    setSavedNotice('');
  };

  const draftTotalMarks = useMemo(
    () =>
      (draft?.sections || [])
        .flatMap((s) => s.blocks || [])
        .reduce((sum, b) => sum + (Number(b.totalMarks) || 0), 0),
    [draft]
  );

  const isRtl = draft?.language === 'Urdu' || draft?.language === 'Sindhi';

  const updateSections = (sections: PaperSectionConfig[]) => {
    const sum = sections
      .flatMap((s) => s.blocks || [])
      .reduce((acc, b) => acc + (Number(b.totalMarks) || 0), 0);
    setDraft((prev) => ({
      ...prev,
      sections,
      defaultTotalMarks: sum > 0 ? sum : prev.defaultTotalMarks,
    }));
  };

  const addSection = () => {
    const nextIdx = (draft.sections?.length || 0) + 1;
    const title =
      draft.language === 'Urdu'
        ? `حصہ ${nextIdx}`
        : draft.language === 'Sindhi'
        ? `حصو ${nextIdx}`
        : `Section ${String.fromCharCode(64 + nextIdx)}`;
    updateSections([
      ...(draft.sections || []),
      { id: `sec-p-${Date.now()}`, title, blocks: [] },
    ]);
  };

  const moveSection = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= draft.sections.length) return;
    const copy = [...draft.sections];
    const [removed] = copy.splice(idx, 1);
    copy.splice(target, 0, removed);
    updateSections(copy);
  };

  const removeSection = (sectionId: string) => {
    updateSections(draft.sections.filter((s) => s.id !== sectionId));
  };

  const addBlock = (sectionId: string) => {
    const type: QuestionBlockType =
      newBlockTypes[sectionId] ||
      (draft.category === 'linguistic' ? 'shortQuestions' : 'mcqs');
    const meta = getBlockTypeMeta(type);
    const blk: QuestionBlockConfig = {
      id: `blk-p-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      type,
      itemCount: meta.defaultItemCount,
      attemptCount: meta.supportsAttemptCount
        ? Math.max(1, Math.min(meta.defaultItemCount, meta.defaultItemCount - 2))
        : undefined,
      totalMarks: meta.defaultMarks,
      lineLimit: meta.defaultLineLimit,
    };
    updateSections(
      draft.sections.map((s) =>
        s.id === sectionId ? { ...s, blocks: [...s.blocks, blk] } : s
      )
    );
  };

  const updateBlock = (
    sectionId: string,
    blockId: string,
    patch: Partial<QuestionBlockConfig>
  ) => {
    updateSections(
      draft.sections.map((s) => {
        if (s.id !== sectionId) return s;
        return {
          ...s,
          blocks: s.blocks.map((b) => {
            if (b.id !== blockId) return b;
            const next = { ...b, ...patch };
            if (
              patch.itemCount !== undefined &&
              next.attemptCount !== undefined &&
              next.attemptCount > next.itemCount
            ) {
              next.attemptCount = next.itemCount;
            }
            if (patch.totalMarks !== undefined && patch.lineLimit === undefined) {
              const meta = getBlockTypeMeta(next.type);
              if (meta.supportsLineLimit && next.type !== 'comprehension') {
                next.lineLimit = suggestLineLimitForMarks(
                  next.type,
                  next.totalMarks,
                  next.itemCount,
                  next.attemptCount
                );
              }
            }
            return next;
          }),
        };
      })
    );
  };

  const changeBlockType = (
    sectionId: string,
    blockId: string,
    nextType: QuestionBlockType
  ) => {
    const meta = getBlockTypeMeta(nextType);
    updateBlock(sectionId, blockId, {
      type: nextType,
      customHeading: undefined,
      itemCount: meta.defaultItemCount,
      attemptCount: meta.supportsAttemptCount
        ? Math.max(1, Math.min(meta.defaultItemCount, meta.defaultItemCount - 2))
        : undefined,
      hasOrChoice: false,
      totalMarks: meta.defaultMarks,
      lineLimit: meta.defaultLineLimit,
    });
  };

  const removeBlock = (sectionId: string, blockId: string) => {
    updateSections(
      draft.sections.map((s) =>
        s.id === sectionId
          ? { ...s, blocks: s.blocks.filter((b) => b.id !== blockId) }
          : s
      )
    );
  };

  const handleSave = () => {
    onReportError('');
    const toSave: PatternProfile = {
      ...draft,
      defaultTotalMarks: draftTotalMarks || draft.defaultTotalMarks,
      updatedAt: new Date().toISOString(),
    };
    onSaveProfile(toSave);
    setSavedNotice('Pattern profile saved.');
    window.setTimeout(() => setSavedNotice(''), 2500);
  };

  const handleResetOne = () => {
    onResetProfile(draft.id);
    setSavedNotice('Reset profile to built-in default.');
    window.setTimeout(() => setSavedNotice(''), 2500);
  };

  const handleSampleUpload = async (file: File | undefined) => {
    if (!file) return;
    onReportError('');
    setIsLearning(true);
    setLearnedPreview(null);
    try {
      const sampleText = await extractDocxRawText(file);
      const result = await learnPatternFromSampleText(sampleText, file.name);
      setLearnedPreview({ fileName: file.name, result });
    } catch (err) {
      onReportError(
        err instanceof Error
          ? err.message
          : 'Could not extract pattern from that Word paper.'
      );
    } finally {
      setIsLearning(false);
    }
  };

  const handleApproveLearnedPattern = () => {
    if (!learnedPreview) return;
    const r = learnedPreview.result;
    const newProfile: PatternProfile = {
      id: `profile-learned-${Date.now()}`,
      category: r.category,
      language: r.language,
      subjectHint: r.subjectHint || undefined,
      name: r.profileName,
      description: r.summary,
      sections: r.sections,
      defaultTotalMarks: r.defaultTotalMarks,
      defaultTimeAllowed: r.defaultTimeAllowed,
      updatedAt: new Date().toISOString(),
    };
    onSaveProfile(newProfile);
    setSelectedId(newProfile.id);
    setDraft(JSON.parse(JSON.stringify(newProfile)));
    setLearnedPreview(null);
    setSavedNotice(`Saved learned pattern "${newProfile.name}".`);
    window.setTimeout(() => setSavedNotice(''), 3000);
  };

  const isBuiltIn = draft?.id.startsWith('profile-linguistic-') ||
    draft?.id.startsWith('profile-general-');

  return (
    <div className="space-y-6">
      {/* Learn Pattern from Word Paper Card */}
      <section className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-slate-900">
              Learn Pattern from a Sample Word Paper (.docx)
            </h2>
            <p className="text-sm text-slate-600">
              Upload any past school exam in <span className="font-semibold">.docx</span> format. Sections, question types, marks, OR-choices, and line limits are extracted for your review before saving.
            </p>
          </div>

          <div className="shrink-0">
            <input
              ref={sampleFileRef}
              type="file"
              accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              className="hidden"
              onChange={(e) => {
                void handleSampleUpload(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <button
              type="button"
              disabled={isLearning}
              onClick={() => sampleFileRef.current?.click()}
              className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-sm font-semibold transition-colors whitespace-nowrap disabled:opacity-60"
            >
              {isLearning ? (
                <>
                  <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  <span>Analyzing Sample Paper...</span>
                </>
              ) : (
                <>
                  <FileUp className="w-4 h-4" />
                  <span>Upload Sample .docx Paper</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Learned Pattern Preview for Teacher Approval */}
        {learnedPreview && (
          <div className="p-4 rounded-xl border border-sky-300 bg-sky-50/50 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="space-y-1">
                <p className="text-xs font-semibold text-sky-800 uppercase tracking-wide">
                  Pattern Ready for Approval · {learnedPreview.fileName}
                </p>
                <h3 className="text-base font-bold text-slate-900">
                  {learnedPreview.result.profileName}
                </h3>
                <p className="text-xs text-slate-600">
                  Category: <strong className="text-slate-900">{learnedPreview.result.category}</strong>
                  {' · '}
                  Language: <strong className="text-slate-900">{learnedPreview.result.language}</strong>
                  {' · '}
                  Written Marks: <strong className="font-mono-tabular text-slate-900">{learnedPreview.result.defaultTotalMarks}</strong>
                  {' · '}
                  Time: <strong className="text-slate-900">{learnedPreview.result.defaultTimeAllowed}</strong>
                </p>
                <p className="text-xs text-slate-700 pt-1">
                  {learnedPreview.result.summary}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setLearnedPreview(null)}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Discard</span>
                </button>
                <button
                  type="button"
                  onClick={handleApproveLearnedPattern}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Approve &amp; Save Pattern</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {learnedPreview.result.sections.map((sec, sIdx) => (
                <div
                  key={sec.id}
                  className="p-3 rounded-lg bg-white border border-slate-200 space-y-2"
                >
                  <p className="text-xs font-bold text-slate-900">
                    Section {sIdx + 1}: {sec.title}
                  </p>
                  <ul className="space-y-1 text-xs text-slate-700">
                    {sec.blocks.map((blk, bIdx) => (
                      <li key={blk.id} className="flex items-center justify-between gap-2">
                        <span>
                          {bIdx + 1}. {getBlockTypeMeta(blk.type).label} ({blk.itemCount}
                          {blk.attemptCount ? `, attempt ${blk.attemptCount}` : ''}
                          {blk.hasOrChoice ? ', OR choice' : ''}
                          {blk.lineLimit ? `, ${blk.lineLimit} lines` : ''})
                        </span>
                        <span className="font-mono-tabular font-semibold">
                          {blk.totalMarks}m
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Main Editable Pattern Profiles Editor */}
      <section className="bg-white rounded-xl border border-slate-200 p-5 sm:p-7 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
          <div className="space-y-1">
            <h2 className="text-xl font-bold text-slate-900">
              Pattern Profiles &amp; Subject Blueprints
            </h2>
            <p className="text-sm text-slate-600">
              These blueprints auto-load whenever a matching Linguistic or General subject is detected. Edit them anytime or reset to default.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              onResetAllProfiles();
              setSavedNotice('All pattern profiles reset to default.');
              window.setTimeout(() => setSavedNotice(''), 2500);
            }}
            className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 whitespace-nowrap self-start sm:self-center"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset All Defaults</span>
          </button>
        </div>

        {/* Profile Selector List + Editor */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Sidebar list of profiles */}
          <div className="lg:col-span-4 space-y-2">
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wide px-1">
              Saved Profiles ({profiles.length})
            </p>
            <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden bg-slate-50/50">
              {profiles.map((p) => {
                const active = p.id === selectedProfile?.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => selectProfile(p.id)}
                    className={`w-full text-left p-3.5 transition-colors ${
                      active
                        ? 'bg-sky-50 border-s-2 border-sky-700'
                        : 'bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="text-sm font-bold text-slate-900 truncate">
                      {p.name}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5 font-mono-tabular">
                      {p.category === 'linguistic' ? 'Linguistic' : 'General'}
                      {p.language ? ` · ${p.language}` : ''}
                      {' · '}
                      {p.sections.length} sections · {p.defaultTotalMarks}m
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Editor */}
          {draft && (
            <div className="lg:col-span-8 space-y-5">
              {savedNotice && (
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs sm:text-sm font-medium flex items-center gap-2">
                  <Check className="w-4 h-4 text-emerald-700" />
                  <span>{savedNotice}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Profile Name
                  </label>
                  <input
                    type="text"
                    value={draft.name}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, name: e.target.value }))
                    }
                    className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-semibold text-slate-900"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Category
                    </label>
                    <select
                      value={draft.category}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          category: e.target.value as SubjectCategory,
                        }))
                      }
                      className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                    >
                      <option value="linguistic">Linguistic</option>
                      <option value="general">General</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Default Language
                    </label>
                    <select
                      value={draft.language || 'English'}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          language: e.target.value as PaperLanguage,
                        }))
                      }
                      className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
                    >
                      {LANGUAGES.map((l) => (
                        <option key={l} value={l}>
                          {l}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Notes / Description
                  </label>
                  <input
                    type="text"
                    value={draft.description}
                    onChange={(e) =>
                      setDraft((prev) => ({ ...prev, description: e.target.value }))
                    }
                    className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 py-1.5 text-xs sm:text-sm text-slate-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Default Time Allowed
                  </label>
                  <input
                    type="text"
                    value={draft.defaultTimeAllowed}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        defaultTimeAllowed: e.target.value,
                      }))
                    }
                    className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                  />
                </div>
              </div>

              {/* Sections Editor */}
              <div className="space-y-4 pt-2 border-t border-slate-200">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-bold text-slate-900">
                    Sections &amp; Question Blocks{' '}
                    <span className="font-mono-tabular text-sky-800">
                      (Total: {draftTotalMarks} Marks)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={addSection}
                    className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Section</span>
                  </button>
                </div>

                {draft.sections.map((sec, secIdx) => {
                  const selectedAddType: QuestionBlockType =
                    newBlockTypes[sec.id] ||
                    (draft.category === 'linguistic' ? 'shortQuestions' : 'mcqs');

                  return (
                    <div
                      key={sec.id}
                      className="rounded-xl border border-slate-300 bg-slate-50/70 p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          dir={isRtl ? 'rtl' : 'ltr'}
                          value={sec.title}
                          onChange={(e) =>
                            updateSections(
                              draft.sections.map((s) =>
                                s.id === sec.id
                                  ? { ...s, title: e.target.value }
                                  : s
                              )
                            )
                          }
                          className="flex-1 min-w-[200px] min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-bold"
                        />
                        <button
                          type="button"
                          disabled={secIdx === 0}
                          onClick={() => moveSection(secIdx, -1)}
                          className="p-1.5 rounded border border-slate-300 bg-white text-slate-600 disabled:opacity-40"
                          title="Move section up"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={secIdx === draft.sections.length - 1}
                          onClick={() => moveSection(secIdx, 1)}
                          className="p-1.5 rounded border border-slate-300 bg-white text-slate-600 disabled:opacity-40"
                          title="Move section down"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeSection(sec.id)}
                          className="p-1.5 rounded border border-red-200 bg-white text-red-700 hover:bg-red-50"
                          title="Remove section"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="space-y-2.5">
                        {sec.blocks.map((blk) => {
                          const meta = getBlockTypeMeta(blk.type);
                          return (
                            <div
                              key={blk.id}
                              className="rounded-lg border border-slate-200 bg-white p-3 space-y-2.5"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <select
                                  value={blk.type}
                                  onChange={(e) =>
                                    changeBlockType(
                                      sec.id,
                                      blk.id,
                                      e.target.value as QuestionBlockType
                                    )
                                  }
                                  className="flex-1 min-w-[200px] min-h-[36px] rounded-md border border-slate-300 px-2.5 py-1 text-xs sm:text-sm font-semibold"
                                >
                                  {CATALOG_GROUPS.map((g) => (
                                    <optgroup key={g} label={g}>
                                      {QUESTION_BLOCK_CATALOG.filter(
                                        (m) => m.categoryGroup === g
                                      ).map((m) => (
                                        <option key={m.type} value={m.type}>
                                          {m.label}
                                        </option>
                                      ))}
                                    </optgroup>
                                  ))}
                                </select>

                                <button
                                  type="button"
                                  onClick={() => removeBlock(sec.id, blk.id)}
                                  className="p-1.5 rounded border border-red-200 text-red-700 hover:bg-red-50"
                                  title="Remove question block"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>

                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                                {!meta.hasSingleQuestionOnly && (
                                  <div>
                                    <span className="text-slate-500 block mb-0.5">
                                      Items
                                    </span>
                                    <input
                                      type="number"
                                      min={1}
                                      max={40}
                                      value={blk.itemCount}
                                      onChange={(e) =>
                                        updateBlock(sec.id, blk.id, {
                                          itemCount: Math.max(
                                            1,
                                            Number(e.target.value) || 1
                                          ),
                                        })
                                      }
                                      className="w-full min-h-[34px] rounded border border-slate-300 px-2 py-1 font-mono-tabular"
                                    />
                                  </div>
                                )}

                                {meta.supportsAttemptCount && (
                                  <div>
                                    <span className="text-slate-500 block mb-0.5">
                                      Attempt
                                    </span>
                                    <input
                                      type="number"
                                      min={1}
                                      max={blk.itemCount}
                                      value={blk.attemptCount ?? blk.itemCount}
                                      onChange={(e) =>
                                        updateBlock(sec.id, blk.id, {
                                          attemptCount: Math.min(
                                            blk.itemCount,
                                            Math.max(1, Number(e.target.value) || 1)
                                          ),
                                        })
                                      }
                                      className="w-full min-h-[34px] rounded border border-slate-300 px-2 py-1 font-mono-tabular"
                                    />
                                  </div>
                                )}

                                <div>
                                  <span className="text-slate-700 font-semibold block mb-0.5">
                                    Marks
                                  </span>
                                  <input
                                    type="number"
                                    min={0.5}
                                    step="0.5"
                                    value={blk.totalMarks}
                                    onChange={(e) =>
                                      updateBlock(sec.id, blk.id, {
                                        totalMarks: Math.max(
                                          0.5,
                                          Number(e.target.value) || 1
                                        ),
                                      })
                                    }
                                    className="w-full min-h-[34px] rounded border border-sky-300 bg-sky-50/30 px-2 py-1 font-mono-tabular font-semibold"
                                  />
                                </div>

                                {meta.supportsLineLimit && (
                                  <div>
                                    <span className="text-slate-500 block mb-0.5">
                                      Lines
                                    </span>
                                    <input
                                      type="number"
                                      min={0}
                                      max={30}
                                      value={blk.lineLimit ?? 0}
                                      onChange={(e) =>
                                        updateBlock(sec.id, blk.id, {
                                          lineLimit: Math.max(
                                            0,
                                            Number(e.target.value) || 0
                                          ),
                                        })
                                      }
                                      className="w-full min-h-[34px] rounded border border-slate-300 px-2 py-1 font-mono-tabular"
                                    />
                                  </div>
                                )}
                              </div>

                              {meta.supportsOrChoice && (
                                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(blk.hasOrChoice)}
                                    onChange={(e) =>
                                      updateBlock(sec.id, blk.id, {
                                        hasOrChoice: e.target.checked,
                                      })
                                    }
                                    className="rounded border-slate-300 text-sky-700"
                                  />
                                  <span>Include internal "OR" choice per question</span>
                                </label>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      <div className="flex items-center gap-2 pt-1">
                        <select
                          value={selectedAddType}
                          onChange={(e) =>
                            setNewBlockTypes((prev) => ({
                              ...prev,
                              [sec.id]: e.target.value as QuestionBlockType,
                            }))
                          }
                          className="flex-1 min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs sm:text-sm"
                        >
                          {CATALOG_GROUPS.map((g) => (
                            <optgroup key={g} label={g}>
                              {QUESTION_BLOCK_CATALOG.filter(
                                (m) => m.categoryGroup === g
                              ).map((m) => (
                                <option key={m.type} value={m.type}>
                                  {m.label}
                                </option>
                              ))}
                            </optgroup>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => addBlock(sec.id)}
                          className="min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-sky-700 text-sky-800 bg-sky-50 hover:bg-sky-100 text-xs font-semibold whitespace-nowrap"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Add Question</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Action Footer */}
              <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  {isBuiltIn ? (
                    <button
                      type="button"
                      onClick={handleResetOne}
                      className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs sm:text-sm font-semibold text-slate-700"
                    >
                      <RotateCcw className="w-4 h-4" />
                      <span>Reset to Default</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onDeleteProfile(draft.id)}
                      className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-red-200 bg-white hover:bg-red-50 text-xs sm:text-sm font-semibold text-red-700"
                    >
                      <Trash2 className="w-4 h-4" />
                      <span>Delete Profile</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      handleSave();
                      onApplyProfileToCurrentPaper(draft);
                    }}
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-sky-700 text-sky-800 bg-sky-50 hover:bg-sky-100 text-xs sm:text-sm font-semibold"
                  >
                    <BookOpenCheck className="w-4 h-4" />
                    <span>Save &amp; Use for Current Paper</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleSave}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-xs sm:text-sm font-semibold"
                >
                  <Save className="w-4 h-4" />
                  <span>Save Pattern Profile</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
