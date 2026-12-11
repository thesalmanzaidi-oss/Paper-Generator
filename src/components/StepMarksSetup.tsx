import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BookmarkPlus,
  Check,
  CheckCircle2,
  Copy,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  createDefaultEnglishSections,
  createDefaultUrduSections,
  getBlockTypeMeta,
  QUESTION_BLOCK_CATALOG,
  suggestLineLimitForMarks,
  type MarksBreakdown,
  type PaperConfig,
  type PaperSectionConfig,
  type PaperTemplate,
  type QuestionBlockConfig,
  type QuestionBlockType,
} from '../types/paper';
import {
  createDefaultGeneralSections,
  createDefaultSindhiLinguisticSections,
} from '../utils/patternProfiles';

interface StepMarksSetupProps {
  config: PaperConfig;
  marksBreakdown: MarksBreakdown;
  templates: PaperTemplate[];
  selectedTemplateId: string;
  isGenerating: boolean;
  generationStatus?: string;
  onUpdateSections: (sections: PaperSectionConfig[]) => void;
  onSyncWrittenMarks: (newWrittenMarks: number) => void;
  onSaveTemplate: (name: string) => void;
  onDuplicateTemplate: (templateId: string) => void;
  onBack: () => void;
  onGenerate: () => void;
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

export const StepMarksSetup: React.FC<StepMarksSetupProps> = ({
  config,
  marksBreakdown,
  templates,
  selectedTemplateId,
  isGenerating,
  generationStatus,
  onUpdateSections,
  onSyncWrittenMarks,
  onSaveTemplate,
  onDuplicateTemplate,
  onBack,
  onGenerate,
}) => {
  const isUrdu = config.language === 'Urdu';
  const isSindhi = config.language === 'Sindhi';
  const isRtl = isUrdu || isSindhi || config.direction === 'rtl';
  const sections = config.sections || [];
  const writtenTarget = Number(config.marksBox?.w ?? config.totalMarks) || 0;

  const [newBlockTypes, setNewBlockTypes] = useState<Record<string, QuestionBlockType>>({});
  const [templateNameInput, setTemplateNameInput] = useState(
    `${config.className} ${config.subject} ${
      config.examTerm === 'Custom' ? config.customTerm || 'Custom' : config.examTerm
    }`.trim()
  );
  const [templateSavedBadge, setTemplateSavedBadge] = useState(false);

  const addSection = () => {
    const nextIdx = sections.length + 1;
    const defaultTitle = isUrdu
      ? `حصہ ${nextIdx}`
      : isSindhi
      ? `حصو ${nextIdx}`
      : `Section ${String.fromCharCode(64 + nextIdx)}`;
    const nextSec: PaperSectionConfig = {
      id: `sec-${Date.now()}`,
      title: defaultTitle,
      blocks: [],
    };
    onUpdateSections([...sections, nextSec]);
  };

  const updateSectionTitle = (sectionId: string, title: string) => {
    onUpdateSections(
      sections.map((s) => (s.id === sectionId ? { ...s, title } : s))
    );
  };

  const moveSection = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= sections.length) return;
    const copy = [...sections];
    const [removed] = copy.splice(index, 1);
    copy.splice(target, 0, removed);
    onUpdateSections(copy);
  };

  const removeSection = (sectionId: string) => {
    onUpdateSections(sections.filter((s) => s.id !== sectionId));
  };

  const addBlockToSection = (sectionId: string) => {
    const chosenType: QuestionBlockType =
      newBlockTypes[sectionId] || (isUrdu || isSindhi ? 'shortQuestions' : 'mcqs');
    const meta = getBlockTypeMeta(chosenType);
    const newBlock: QuestionBlockConfig = {
      id: `blk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      type: chosenType,
      itemCount: meta.defaultItemCount,
      attemptCount: meta.supportsAttemptCount
        ? Math.max(1, Math.min(meta.defaultItemCount, meta.defaultItemCount - 2))
        : undefined,
      totalMarks: meta.defaultMarks,
      lineLimit: meta.defaultLineLimit,
    };

    onUpdateSections(
      sections.map((s) =>
        s.id === sectionId ? { ...s, blocks: [...s.blocks, newBlock] } : s
      )
    );
  };

  const updateBlock = (
    sectionId: string,
    blockId: string,
    patch: Partial<QuestionBlockConfig>
  ) => {
    onUpdateSections(
      sections.map((s) => {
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
            // Auto-suggest lineLimit when marks change if user hasn't cleared it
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

  const moveBlock = (sectionId: string, index: number, delta: -1 | 1) => {
    onUpdateSections(
      sections.map((s) => {
        if (s.id !== sectionId) return s;
        const target = index + delta;
        if (target < 0 || target >= s.blocks.length) return s;
        const copy = [...s.blocks];
        const [removed] = copy.splice(index, 1);
        copy.splice(target, 0, removed);
        return { ...s, blocks: copy };
      })
    );
  };

  const removeBlock = (sectionId: string, blockId: string) => {
    onUpdateSections(
      sections.map((s) =>
        s.id === sectionId
          ? { ...s, blocks: s.blocks.filter((b) => b.id !== blockId) }
          : s
      )
    );
  };

  const applyPreset = (preset: 'urdu' | 'english' | 'sindhi' | 'general') => {
    const nextSections =
      preset === 'urdu'
        ? createDefaultUrduSections()
        : preset === 'sindhi'
        ? createDefaultSindhiLinguisticSections()
        : preset === 'general'
        ? createDefaultGeneralSections(config.language)
        : createDefaultEnglishSections();
    onUpdateSections(nextSections);
  };

  let runningQuestionNum = 0;

  return (
    <section className="bg-white rounded-xl border border-slate-200 p-5 sm:p-8 space-y-6">
      {/* Header & Written Marks (W) Check */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            Sections, Question Types & Marks Setup
          </h2>
          <p className="text-sm text-slate-600">
            Organize custom sections, reorder question types, set line limits, and match total marks to Written (W ={' '}
            <span className="font-mono-tabular font-semibold text-slate-900">
              {writtenTarget}
            </span>
            ).
          </p>
        </div>

        <div
          className={`rounded-lg border px-4 py-3 flex flex-wrap items-center gap-3 text-sm ${
            marksBreakdown.matchesTarget
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-amber-50 border-amber-300 text-amber-950'
          }`}
        >
          {marksBreakdown.matchesTarget ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
          )}
          <div className="font-medium">
            Questions Total:{' '}
            <span className="font-mono-tabular font-bold">
              {marksBreakdown.grandSum} / {writtenTarget}
            </span>{' '}
            (W)
            <span className="ms-2 text-xs">
              {marksBreakdown.matchesTarget
                ? '— Matches W marks'
                : '— Warning: does not match W marks'}
            </span>
          </div>
          {!marksBreakdown.matchesTarget && marksBreakdown.grandSum > 0 && (
            <button
              type="button"
              onClick={() => onSyncWrittenMarks(marksBreakdown.grandSum)}
              className="px-3 py-1.5 rounded-md bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              Set W to {marksBreakdown.grandSum}
            </button>
          )}
        </div>
      </div>

      {/* Quick Presets & Add Section Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-slate-500">
            Quick Layouts:
          </span>
          <button
            type="button"
            onClick={() => applyPreset('urdu')}
            className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-800 transition-colors"
          >
            Urdu Linguistic (80 W)
          </button>
          <button
            type="button"
            onClick={() => applyPreset('sindhi')}
            className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-800 transition-colors"
          >
            Sindhi Linguistic (80 W)
          </button>
          <button
            type="button"
            onClick={() => applyPreset('english')}
            className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-800 transition-colors"
          >
            English Standard (50 W)
          </button>
          <button
            type="button"
            onClick={() => applyPreset('general')}
            className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-800 transition-colors"
          >
            General Subject (80 W)
          </button>
        </div>

        <button
          type="button"
          onClick={addSection}
          className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>Add Section</span>
        </button>
      </div>

      {/* Sections List */}
      <div className="space-y-6">
        {sections.length === 0 && (
          <div className="p-8 rounded-xl border border-dashed border-slate-300 text-center text-sm text-slate-600">
            No sections yet. Click <strong>Add Section</strong> or pick a Quick Layout above.
          </div>
        )}

        {sections.map((section, secIdx) => {
          const secTotal = marksBreakdown.sectionSums[section.id] ?? 0;
          const selectedNewType: QuestionBlockType =
            newBlockTypes[section.id] ||
            (isUrdu || isSindhi ? 'shortQuestions' : 'mcqs');

          return (
            <div
              key={section.id}
              className="rounded-xl border border-slate-300 bg-slate-50/70 p-4 sm:p-5 space-y-4"
            >
              {/* Section Header Row */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-3 pb-3 border-b border-slate-200">
                <div className="flex-1">
                  <label className="block text-xs font-semibold text-slate-500 mb-1">
                    Section {secIdx + 1} Heading (centered, bold & underlined on paper)
                  </label>
                  <input
                    type="text"
                    dir={isRtl ? 'rtl' : 'ltr'}
                    value={section.title}
                    onChange={(e) => updateSectionTitle(section.id, e.target.value)}
                    placeholder={
                      isUrdu
                        ? 'حصہ اول : اردو زبان'
                        : isSindhi
                        ? 'حصو پهريون : سنڌي ٻولي'
                        : 'Section A: Language'
                    }
                    className={`w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-bold text-slate-900 focus:border-sky-600 focus:outline-none ${
                      isUrdu ? 'font-urdu-compact' : isSindhi ? 'font-sindhi' : ''
                    }`}
                  />
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-2 pt-2 sm:pt-5">
                  <span className="text-xs font-mono-tabular font-semibold text-sky-900 bg-sky-50 border border-sky-200 rounded-md px-2.5 py-1.5 whitespace-nowrap">
                    Section Total: {secTotal}
                  </span>
                  <button
                    type="button"
                    disabled={secIdx === 0}
                    onClick={() => moveSection(secIdx, -1)}
                    className="p-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 disabled:opacity-40"
                    title="Move section up"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={secIdx === sections.length - 1}
                    onClick={() => moveSection(secIdx, 1)}
                    className="p-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 disabled:opacity-40"
                    title="Move section down"
                  >
                    <ArrowDown className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => removeSection(section.id)}
                    className="p-2 rounded-lg border border-red-200 bg-white hover:bg-red-50 text-red-700"
                    title="Remove section"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Question Blocks inside Section */}
              <div className="space-y-3">
                {section.blocks.map((block, blkIdx) => {
                  runningQuestionNum += 1;
                  const meta = getBlockTypeMeta(block.type);

                  return (
                    <div
                      key={block.id}
                      className="rounded-lg border border-slate-200 bg-white p-3.5 sm:p-4 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[220px]">
                          <span className="font-mono-tabular text-xs font-bold px-2.5 py-1 rounded bg-slate-900 text-white whitespace-nowrap">
                            {isUrdu || isSindhi
                              ? `سوال ${runningQuestionNum}`
                              : `Q${runningQuestionNum}`}
                          </span>

                          <select
                            value={block.type}
                            onChange={(e) =>
                              changeBlockType(
                                section.id,
                                block.id,
                                e.target.value as QuestionBlockType
                              )
                            }
                            className="flex-1 min-w-[200px] min-h-[38px] rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm font-semibold text-slate-900"
                          >
                            {CATALOG_GROUPS.map((group) => (
                              <optgroup key={group} label={group}>
                                {QUESTION_BLOCK_CATALOG.filter(
                                  (m) => m.categoryGroup === group
                                ).map((m) => (
                                  <option key={m.type} value={m.type}>
                                    {m.label} — {isSindhi ? m.sindhiLabel : m.urduLabel}
                                  </option>
                                ))}
                              </optgroup>
                            ))}
                          </select>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <span className="font-mono-tabular text-xs font-bold text-slate-700 me-1">
                            {block.totalMarks}/
                          </span>
                          <button
                            type="button"
                            disabled={blkIdx === 0}
                            onClick={() => moveBlock(section.id, blkIdx, -1)}
                            className="p-1.5 rounded border border-slate-200 hover:bg-slate-100 text-slate-600 disabled:opacity-35"
                            title="Move question up"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={blkIdx === section.blocks.length - 1}
                            onClick={() => moveBlock(section.id, blkIdx, 1)}
                            className="p-1.5 rounded border border-slate-200 hover:bg-slate-100 text-slate-600 disabled:opacity-35"
                            title="Move question down"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeBlock(section.id, block.id)}
                            className="p-1.5 rounded border border-red-200 hover:bg-red-50 text-red-700"
                            title="Remove question block"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Numeric Controls */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        {!meta.hasSingleQuestionOnly && (
                          <div>
                            <label className="text-xs text-slate-600 block mb-1">
                              {block.type === 'comprehension'
                                ? 'Sub-Questions'
                                : meta.supportsAttemptCount
                                ? 'Total Given'
                                : 'Items Count'}
                            </label>
                            <input
                              type="number"
                              min={1}
                              max={40}
                              value={block.itemCount}
                              onChange={(e) =>
                                updateBlock(section.id, block.id, {
                                  itemCount: Math.max(1, Number(e.target.value) || 1),
                                })
                              }
                              className="w-full min-h-[38px] rounded-md border border-slate-300 px-2.5 py-1 text-sm font-mono-tabular"
                            />
                          </div>
                        )}

                        {meta.supportsAttemptCount && (
                          <div>
                            <label className="text-xs text-slate-600 block mb-1">
                              To Attempt
                            </label>
                            <input
                              type="number"
                              min={1}
                              max={block.itemCount}
                              value={block.attemptCount ?? block.itemCount}
                              onChange={(e) =>
                                updateBlock(section.id, block.id, {
                                  attemptCount: Math.min(
                                    block.itemCount,
                                    Math.max(1, Number(e.target.value) || 1)
                                  ),
                                })
                              }
                              className="w-full min-h-[38px] rounded-md border border-slate-300 px-2.5 py-1 text-sm font-mono-tabular"
                            />
                          </div>
                        )}

                        <div>
                          <label className="text-xs font-semibold text-slate-700 block mb-1">
                            Question Marks (e.g. 5/)
                          </label>
                          <input
                            type="number"
                            min={1}
                            step="0.5"
                            value={block.totalMarks}
                            onChange={(e) =>
                              updateBlock(section.id, block.id, {
                                totalMarks: Math.max(0.5, Number(e.target.value) || 1),
                              })
                            }
                            className="w-full min-h-[38px] rounded-md border border-sky-300 bg-sky-50/30 px-2.5 py-1 text-sm font-mono-tabular font-semibold"
                          />
                        </div>

                        {meta.supportsLineLimit && (
                          <div>
                            <label className="text-xs text-slate-600 block mb-1">
                              Line Limit (0 = hide)
                            </label>
                            <input
                              type="number"
                              min={0}
                              max={30}
                              value={block.lineLimit ?? 0}
                              onChange={(e) =>
                                updateBlock(section.id, block.id, {
                                  lineLimit: Math.max(0, Number(e.target.value) || 0),
                                })
                              }
                              className="w-full min-h-[38px] rounded-md border border-slate-300 px-2.5 py-1 text-sm font-mono-tabular"
                            />
                          </div>
                        )}
                      </div>

                      {meta.supportsOrChoice && (
                        <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(block.hasOrChoice)}
                            onChange={(e) =>
                              updateBlock(section.id, block.id, {
                                hasOrChoice: e.target.checked,
                              })
                            }
                            className="rounded border-slate-300 text-sky-700"
                          />
                          <span>Include internal "OR" choice per question</span>
                        </label>
                      )}

                      {/* Optional Custom Heading Prompt */}
                      <div>
                        <input
                          type="text"
                          dir={isRtl ? 'rtl' : 'ltr'}
                          value={block.customHeading ?? ''}
                          onChange={(e) =>
                            updateBlock(section.id, block.id, {
                              customHeading: e.target.value,
                            })
                          }
                          placeholder={
                            isUrdu
                              ? `اختیاری عنوان (خالی چھوڑیں تو خودکار: ${meta.defaultUrduHeading})`
                              : isSindhi
                              ? `اختياري عنوان (خالي ڇڏيو ته خودڪار: ${meta.defaultSindhiHeading})`
                              : `Optional custom heading (leave blank for: ${meta.defaultEnglishHeading})`
                          }
                          className={`w-full rounded-md border border-slate-200 bg-slate-50/70 px-3 py-1.5 text-xs text-slate-700 focus:bg-white focus:border-sky-600 focus:outline-none ${
                            isUrdu ? 'font-urdu-compact' : isSindhi ? 'font-sindhi' : ''
                          }`}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Add Question Block to this Section */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-2">
                <select
                  value={selectedNewType}
                  onChange={(e) =>
                    setNewBlockTypes((prev) => ({
                      ...prev,
                      [section.id]: e.target.value as QuestionBlockType,
                    }))
                  }
                  className="flex-1 min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900"
                >
                  {CATALOG_GROUPS.map((group) => (
                    <optgroup key={group} label={group}>
                      {QUESTION_BLOCK_CATALOG.filter(
                        (m) => m.categoryGroup === group
                      ).map((m) => (
                        <option key={m.type} value={m.type}>
                          {m.label} — {isSindhi ? m.sindhiLabel : m.urduLabel}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => addBlockToSection(section.id)}
                  className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg border border-sky-700 text-sky-800 bg-sky-50 hover:bg-sky-100 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add Question</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Save / Duplicate as Template */}
      <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-sm font-semibold text-slate-900">
            Save This Setup as Template
          </div>
          {templateSavedBadge && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
              <Check className="w-3.5 h-3.5" />
              Saved to Templates
            </span>
          )}
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <input
            type="text"
            value={templateNameInput}
            onChange={(e) => setTemplateNameInput(e.target.value)}
            placeholder="e.g., Class VII Urdu Mid-Term"
            className="flex-1 min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900"
          />
          <button
            type="button"
            onClick={() => {
              onSaveTemplate(templateNameInput);
              setTemplateSavedBadge(true);
              window.setTimeout(() => setTemplateSavedBadge(false), 2500);
            }}
            className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap"
          >
            <BookmarkPlus className="w-4 h-4" />
            <span>Save this setup as Template</span>
          </button>
          {(selectedTemplateId || templates.length > 0) && (
            <button
              type="button"
              onClick={() =>
                onDuplicateTemplate(selectedTemplateId || templates[0].id)
              }
              className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap"
            >
              <Copy className="w-4 h-4" />
              <span>Duplicate Template</span>
            </button>
          )}
        </div>
      </div>

      {/* Navigation */}
      <div className="pt-5 border-t border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          disabled={isGenerating}
          className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 font-medium text-sm transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back</span>
        </button>

        <button
          type="button"
          onClick={onGenerate}
          disabled={
            isGenerating ||
            !marksBreakdown.matchesTarget ||
            runningQuestionNum === 0
          }
          className={`min-h-[44px] inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-lg font-semibold text-sm transition-colors whitespace-nowrap shrink-0 ${
            isGenerating ||
            !marksBreakdown.matchesTarget ||
            runningQuestionNum === 0
              ? 'bg-slate-200 text-slate-500 cursor-not-allowed'
              : 'bg-sky-700 hover:bg-sky-800 text-white'
          }`}
        >
          {isGenerating ? (
            <>
              <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
              <span>{generationStatus || 'Generating Exam Paper...'}</span>
            </>
          ) : (
            <>
              <Sparkles className="w-4 h-4" />
              <span>Generate Exam Paper</span>
            </>
          )}
        </button>
      </div>
    </section>
  );
};
