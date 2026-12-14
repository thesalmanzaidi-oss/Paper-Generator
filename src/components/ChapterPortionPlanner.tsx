import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookmarkPlus,
  Check,
  CheckCircle2,
  CheckSquare,
  Clock,
  Copy,
  FileText,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  Wand2,
  X,
  XCircle,
} from 'lucide-react';
import {
  getBlockTypeMeta,
  QUESTION_BLOCK_CATALOG,
  type ChapterItem,
  type ChapterPortionCell,
  type ChapterPortionPlan,
  type MarksBreakdown,
  type PaperConfig,
  type PaperSectionConfig,
  type PaperTemplate,
  type PortionGenerationTask,
  type QuestionBlockType,
  type SavedBlueprint,
} from '../types/paper';
import {
  applyPresetEvenCoverage,
  applyPresetWeightBySize,
  calculatePlanSummary,
  createDefaultCell,
  fixPlanMarksAutomatically,
  getCellMarks,
  supportsAttemptCountForPortion,
} from '../utils/chapterUtils';
import { StepMarksSetup } from './StepMarksSetup';

interface ChapterPortionPlannerProps {
  mode: 'chapter' | 'whole';
  onChangeMode: (mode: 'chapter' | 'whole') => void;
  chapters: ChapterItem[];
  plan: ChapterPortionPlan;
  config: PaperConfig;
  marksBreakdown: MarksBreakdown;
  templates: PaperTemplate[];
  selectedTemplateId: string;
  blueprints: SavedBlueprint[];
  portionTasks: PortionGenerationTask[];
  isGenerating: boolean;
  generationStatus: string;
  onUpdatePlan: (nextPlan: ChapterPortionPlan) => void;
  onSyncWrittenMarks: (newWritten: number) => void;
  onUpdateSections: (sections: PaperSectionConfig[]) => void;
  onSaveTemplate: (name: string) => void;
  onDuplicateTemplate: (templateId: string) => void;
  onSaveBlueprint: (name: string) => void;
  onLoadBlueprint: (blueprintId: string) => void;
  onDeleteBlueprint: (blueprintId: string) => void;
  onGeneratePortionByPortion: () => void;
  onRetrySingleTask: (taskId: string) => void;
  onRetryAllFailed: () => void;
  onOpenAssembledPaper: () => void;
  onGenerateWholeSections: () => void;
  onBack: () => void;
}

export const ChapterPortionPlanner: React.FC<ChapterPortionPlannerProps> = ({
  mode,
  onChangeMode,
  chapters,
  plan,
  config,
  marksBreakdown,
  templates,
  selectedTemplateId,
  blueprints,
  portionTasks,
  isGenerating,
  generationStatus,
  onUpdatePlan,
  onSyncWrittenMarks,
  onUpdateSections,
  onSaveTemplate,
  onDuplicateTemplate,
  onSaveBlueprint,
  onLoadBlueprint,
  onDeleteBlueprint,
  onGeneratePortionByPortion,
  onRetrySingleTask,
  onRetryAllFailed,
  onOpenAssembledPaper,
  onGenerateWholeSections,
  onBack,
}) => {
  const isSindhi = config.language === 'Sindhi';
  const isUrdu = config.language === 'Urdu';
  const category = config.category || 'linguistic';
  const writtenTarget = Number(config.marksBox?.w ?? config.totalMarks) || 0;

  const [addPortionType, setAddPortionType] = useState<QuestionBlockType | ''>('');
  const [distributeTarget, setDistributeTarget] = useState<QuestionBlockType | null>(null);
  const [distributeTotalCount, setDistributeTotalCount] = useState<number>(
    Math.max(chapters.length * 2, 5)
  );
  const [copyRowChapterId, setCopyRowChapterId] = useState<string | null>(null);
  const [copySourceId, setCopySourceId] = useState<string>('');

  const [blueprintName, setBlueprintName] = useState(
    `Class ${config.className} ${config.subject} ${
      config.examTerm === 'Custom' ? config.customTerm || 'Custom' : config.examTerm
    } Blueprint`.trim()
  );
  const [selectedBlueprintId, setSelectedBlueprintId] = useState<string>(
    blueprints[0]?.id || ''
  );
  const [blueprintSavedBadge, setBlueprintSavedBadge] = useState(false);

  const summary = useMemo(
    () => calculatePlanSummary(chapters, plan, writtenTarget),
    [chapters, plan, writtenTarget]
  );

  const availableToAdd = useMemo(
    () => QUESTION_BLOCK_CATALOG.filter((m) => !plan.portions.includes(m.type)),
    [plan.portions]
  );

  const updateCell = (
    chapterId: string,
    portionType: QuestionBlockType,
    patch: Partial<ChapterPortionCell>
  ) => {
    const existingRow = plan.cells[chapterId] || {};
    const current = existingRow[portionType] || createDefaultCell(portionType);
    const nextCell: ChapterPortionCell = {
      ...current,
      ...patch,
    };
    if (portionType === 'centralIdea') {
      nextCell.count = 1;
    } else if (nextCell.count < 1) {
      nextCell.count = 1;
    }
    if (
      supportsAttemptCountForPortion(portionType) &&
      nextCell.attemptCount !== undefined
    ) {
      nextCell.attemptCount = Math.min(
        nextCell.count,
        Math.max(1, nextCell.attemptCount)
      );
    }

    onUpdatePlan({
      portions: plan.portions,
      cells: {
        ...plan.cells,
        [chapterId]: {
          ...existingRow,
          [portionType]: nextCell,
        },
      },
    });
  };

  const handleToggleAllForPortion = (portionType: QuestionBlockType) => {
    const allEnabled =
      chapters.length > 0 &&
      chapters.every((ch) => plan.cells[ch.id]?.[portionType]?.enabled);
    const nextCells = { ...plan.cells };
    for (const ch of chapters) {
      const row = { ...(nextCells[ch.id] || {}) };
      const curr = row[portionType] || createDefaultCell(portionType);
      row[portionType] = { ...curr, enabled: !allEnabled };
      nextCells[ch.id] = row;
    }
    onUpdatePlan({ portions: plan.portions, cells: nextCells });
  };

  const handleDistributeEqually = (portionType: QuestionBlockType) => {
    if (chapters.length === 0) return;
    const total = Math.max(1, distributeTotalCount);
    const n = chapters.length;
    const base = Math.floor(total / n);
    let rem = total % n;

    const nextCells = { ...plan.cells };
    chapters.forEach((ch) => {
      const qty = base + (rem > 0 ? 1 : 0);
      if (rem > 0) rem--;
      const row = { ...(nextCells[ch.id] || {}) };
      const curr = row[portionType] || createDefaultCell(portionType);
      if (qty > 0) {
        row[portionType] = {
          ...curr,
          enabled: true,
          count: portionType === 'centralIdea' ? 1 : qty,
          attemptCount: supportsAttemptCountForPortion(portionType)
            ? portionType === 'centralIdea'
              ? 1
              : qty
            : undefined,
        };
      } else {
        row[portionType] = { ...curr, enabled: false };
      }
      nextCells[ch.id] = row;
    });

    onUpdatePlan({ portions: plan.portions, cells: nextCells });
    setDistributeTarget(null);
  };

  const handleCopyChapterSettings = (targetChapterId: string) => {
    if (!copySourceId || copySourceId === targetChapterId) return;
    const srcRow = plan.cells[copySourceId] || {};
    const clonedRow: Record<string, ChapterPortionCell> = {};
    for (const p of plan.portions) {
      clonedRow[p] = srcRow[p] ? { ...srcRow[p] } : createDefaultCell(p);
    }
    onUpdatePlan({
      portions: plan.portions,
      cells: {
        ...plan.cells,
        [targetChapterId]: clonedRow,
      },
    });
    setCopyRowChapterId(null);
  };

  const handleAddPortionColumn = () => {
    const chosen = addPortionType || availableToAdd[0]?.type;
    if (!chosen || plan.portions.includes(chosen)) return;
    const nextCells = { ...plan.cells };
    for (const ch of chapters) {
      nextCells[ch.id] = {
        ...(nextCells[ch.id] || {}),
        [chosen]: createDefaultCell(chosen),
      };
    }
    onUpdatePlan({
      portions: [...plan.portions, chosen],
      cells: nextCells,
    });
    setAddPortionType('');
  };

  const handleRemovePortionColumn = (portionType: QuestionBlockType) => {
    if (plan.portions.length <= 1) return;
    onUpdatePlan({
      portions: plan.portions.filter((p) => p !== portionType),
      cells: plan.cells,
    });
  };

  const doneCount = portionTasks.filter((t) => t.status === 'done').length;
  const failedCount = portionTasks.filter((t) => t.status === 'failed').length;

  return (
    <div className="space-y-5">
      {/* Mode Selector Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 text-sm">
          <Layers className="w-4 h-4 text-sky-700 shrink-0" />
          <div>
            <span className="font-bold text-slate-900">Builder Mode:</span>{' '}
            <span className="text-slate-600 text-xs sm:text-sm">
              Plan chapter-by-chapter coverage or configure whole-text sections
            </span>
          </div>
        </div>
        <div className="inline-flex rounded-lg border border-slate-300 bg-slate-100 p-0.5 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => onChangeMode('chapter')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
              mode === 'chapter'
                ? 'bg-white text-sky-800 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Chapter × Portion Planner
          </button>
          <button
            type="button"
            onClick={() => onChangeMode('whole')}
            className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
              mode === 'whole'
                ? 'bg-white text-sky-800 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Whole-Text Sections
          </button>
        </div>
      </div>

      {mode === 'whole' ? (
        <StepMarksSetup
          config={config}
          marksBreakdown={marksBreakdown}
          templates={templates}
          selectedTemplateId={selectedTemplateId}
          isGenerating={isGenerating}
          generationStatus={generationStatus}
          onUpdateSections={onUpdateSections}
          onSyncWrittenMarks={onSyncWrittenMarks}
          onSaveTemplate={onSaveTemplate}
          onDuplicateTemplate={onDuplicateTemplate}
          onBack={onBack}
          onGenerate={onGenerateWholeSections}
        />
      ) : (
        <section className="bg-white rounded-xl border border-slate-200 p-5 sm:p-7 space-y-6">
          {/* Live Summary Strip */}
          <div className="space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1">
                <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
                  Chapter × Portion Planner
                </h2>
                <p className="text-sm text-slate-600">
                  Tick which question portions to take from each chapter. AI generates each checked cell one-by-one directly from that chapter&apos;s text.
                </p>
              </div>

              {/* Target Marks Status Box */}
              <div
                className={`rounded-lg border px-4 py-3 flex flex-wrap items-center gap-3 text-sm ${
                  summary.matchesTarget
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                    : 'bg-amber-50 border-amber-300 text-amber-950'
                }`}
              >
                {summary.matchesTarget ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                )}
                <div>
                  <div className="font-semibold font-mono-tabular">
                    Written Marks: {summary.totalMarks} / {writtenTarget} (W)
                  </div>
                  <div className="text-xs opacity-85 font-mono-tabular">
                    Objective: {summary.objectiveMarks} · Subjective: {summary.subjectiveMarks} · Tasks: {summary.enabledCount}
                  </div>
                </div>

                {!summary.matchesTarget && summary.totalMarks > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdatePlan(
                          fixPlanMarksAutomatically(chapters, plan, writtenTarget)
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                    >
                      <Wand2 className="w-3.5 h-3.5" />
                      <span>Fix automatically</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onSyncWrittenMarks(summary.totalMarks)}
                      className="px-2.5 py-1.5 rounded-md border border-amber-400 bg-white hover:bg-amber-100 text-amber-950 text-xs font-semibold transition-colors whitespace-nowrap"
                    >
                      Set W to {summary.totalMarks}
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Per-Chapter & Per-Portion Breakdown */}
            <div className="rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-700">
              <span className="font-semibold text-slate-900">By Chapter:</span>
              {chapters.map((ch, idx) => (
                <span key={ch.id} className="font-mono-tabular">
                  Ch {idx + 1}:{' '}
                  <strong className="text-slate-900">
                    {summary.byChapter[ch.id] || 0}
                  </strong>
                  m
                </span>
              ))}
              <span className="text-slate-300">|</span>
              <span className="font-semibold text-slate-900">By Portion:</span>
              {plan.portions
                .filter((p) => (summary.byPortion[p] || 0) > 0)
                .map((p) => (
                  <span key={p} className="font-mono-tabular">
                    {getBlockTypeMeta(p).label.split(' ')[0]}:{' '}
                    <strong className="text-slate-900">
                      {summary.byPortion[p] || 0}
                    </strong>
                    m
                  </span>
                ))}
            </div>
          </div>

          {/* Presets & Add Column Bar */}
          <div className="pt-4 border-t border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-slate-600 inline-flex items-center gap-1">
                <SlidersHorizontal className="w-3.5 h-3.5" />
                Presets:
              </span>
              <button
                type="button"
                onClick={() =>
                  onUpdatePlan(
                    applyPresetEvenCoverage(chapters, plan, writtenTarget, category)
                  )
                }
                className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-800 transition-colors whitespace-nowrap"
              >
                Even coverage
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdatePlan(
                    applyPresetWeightBySize(chapters, plan, writtenTarget, category)
                  )
                }
                className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-800 transition-colors whitespace-nowrap"
              >
                Weight by chapter size
              </button>
            </div>

            {availableToAdd.length > 0 && (
              <div className="flex items-center gap-2">
                <select
                  value={addPortionType || availableToAdd[0]?.type || ''}
                  onChange={(e) =>
                    setAddPortionType(e.target.value as QuestionBlockType)
                  }
                  className="min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-900"
                >
                  {availableToAdd.map((m) => (
                    <option key={m.type} value={m.type}>
                      {m.label} ({isSindhi ? m.sindhiLabel : m.urduLabel})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleAddPortionColumn}
                  className="min-h-[36px] inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-sky-700 bg-sky-50 hover:bg-sky-100 text-sky-800 text-xs font-semibold whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Column</span>
                </button>
              </div>
            )}
          </div>

          {/* Matrix Table */}
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="min-w-full border-collapse text-xs">
              <thead>
                <tr className="bg-slate-100 border-b border-slate-200">
                  <th className="sticky left-0 z-20 bg-slate-100 text-left px-3.5 py-3 min-w-[205px] border-r border-slate-200 align-top">
                    <div className="font-bold text-slate-900 text-sm">
                      Chapters ({chapters.length})
                    </div>
                    <div className="text-[11px] font-normal text-slate-500 mt-0.5">
                      Row marks &amp; copy helpers
                    </div>
                  </th>

                  {plan.portions.map((portionType) => {
                    const meta = getBlockTypeMeta(portionType);
                    const portionMarks = summary.byPortion[portionType] || 0;
                    const allSelected =
                      chapters.length > 0 &&
                      chapters.every((ch) => plan.cells[ch.id]?.[portionType]?.enabled);
                    const isDistributingThis = distributeTarget === portionType;

                    return (
                      <th
                        key={portionType}
                        className="px-3 py-2.5 min-w-[175px] max-w-[205px] border-r border-slate-200 last:border-r-0 align-top text-left"
                      >
                        <div className="flex items-start justify-between gap-1.5">
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 text-xs leading-snug">
                              {meta.label}
                            </div>
                            {(isUrdu || isSindhi) && (
                              <div
                                dir="rtl"
                                className="text-[11px] text-slate-600 font-medium truncate"
                              >
                                {isSindhi ? meta.sindhiLabel : meta.urduLabel}
                              </div>
                            )}
                          </div>
                          {plan.portions.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleRemovePortionColumn(portionType)}
                              title={`Remove ${meta.label} column`}
                              className="p-0.5 rounded text-slate-400 hover:text-red-700 hover:bg-red-50 shrink-0"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          <span className="font-mono-tabular text-[11px] font-bold text-sky-900 bg-sky-100/80 px-1.5 py-0.5 rounded">
                            {portionMarks}m
                          </span>

                          <button
                            type="button"
                            onClick={() => handleToggleAllForPortion(portionType)}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded border border-slate-300 bg-white hover:bg-slate-50 text-[10px] font-semibold text-slate-700 whitespace-nowrap"
                            title="Select or deselect all chapters for this portion"
                          >
                            {allSelected ? (
                              <CheckSquare className="w-3 h-3 text-sky-700" />
                            ) : (
                              <Square className="w-3 h-3" />
                            )}
                            <span>{allSelected ? 'Clear all' : 'Select all'}</span>
                          </button>

                          {portionType !== 'centralIdea' && (
                            <button
                              type="button"
                              onClick={() =>
                                setDistributeTarget(
                                  isDistributingThis ? null : portionType
                                )
                              }
                              className="px-1.5 py-0.5 rounded border border-slate-300 bg-white hover:bg-slate-50 text-[10px] font-semibold text-slate-700 whitespace-nowrap"
                              title="Distribute a total count of questions equally across chapters"
                            >
                              Distribute
                            </button>
                          )}
                        </div>

                        {isDistributingThis && (
                          <div className="mt-2 p-2 rounded border border-sky-300 bg-white space-y-1.5">
                            <div className="text-[10px] font-semibold text-slate-700">
                              Total across {chapters.length} chapters:
                            </div>
                            <div className="flex items-center gap-1">
                              <input
                                type="number"
                                min={1}
                                max={60}
                                value={distributeTotalCount}
                                onChange={(e) =>
                                  setDistributeTotalCount(
                                    Math.max(1, Number(e.target.value) || 1)
                                  )
                                }
                                className="w-14 rounded border border-slate-300 px-1.5 py-0.5 text-xs font-mono-tabular"
                              />
                              <button
                                type="button"
                                onClick={() => handleDistributeEqually(portionType)}
                                className="px-2 py-0.5 rounded bg-sky-700 text-white text-[10px] font-semibold whitespace-nowrap"
                              >
                                Apply
                              </button>
                            </div>
                          </div>
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-200">
                {chapters.map((ch, chIdx) => {
                  const chMarks = summary.byChapter[ch.id] || 0;
                  const isCopyingThis = copyRowChapterId === ch.id;
                  const otherChapters = chapters.filter((o) => o.id !== ch.id);

                  return (
                    <tr key={ch.id} className="hover:bg-slate-50/60">
                      {/* Sticky Chapter Header Column */}
                      <td className="sticky left-0 z-10 bg-white px-3.5 py-3 border-r border-slate-200 align-top">
                        <div className="space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 font-mono-tabular">
                                Chapter {chIdx + 1} · {ch.wordCount.toLocaleString()}w
                              </div>
                              <div
                                dir="auto"
                                className="font-semibold text-slate-900 text-xs leading-snug line-clamp-2"
                                title={ch.title}
                              >
                                {ch.title}
                              </div>
                            </div>
                            <span className="font-mono-tabular text-xs font-bold text-slate-900 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded shrink-0">
                              {chMarks}m
                            </span>
                          </div>

                          {otherChapters.length > 0 && (
                            <div>
                              <button
                                type="button"
                                onClick={() => {
                                  if (isCopyingThis) {
                                    setCopyRowChapterId(null);
                                  } else {
                                    setCopyRowChapterId(ch.id);
                                    setCopySourceId(otherChapters[0].id);
                                  }
                                }}
                                className="inline-flex items-center gap-1 text-[11px] text-sky-700 hover:text-sky-900 font-medium"
                              >
                                <Copy className="w-3 h-3" />
                                <span>Copy settings from…</span>
                              </button>

                              {isCopyingThis && (
                                <div className="mt-1.5 flex items-center gap-1">
                                  <select
                                    value={copySourceId}
                                    onChange={(e) => setCopySourceId(e.target.value)}
                                    className="flex-1 min-w-0 rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px]"
                                  >
                                    {otherChapters.map((o) => (
                                      <option key={o.id} value={o.id}>
                                        {o.title}
                                      </option>
                                    ))}
                                  </select>
                                  <button
                                    type="button"
                                    onClick={() => handleCopyChapterSettings(ch.id)}
                                    className="px-2 py-0.5 rounded bg-sky-700 text-white text-[10px] font-semibold"
                                  >
                                    Copy
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </td>

                      {/* Portion Cells */}
                      {plan.portions.map((portionType) => {
                        const meta = getBlockTypeMeta(portionType);
                        const cell =
                          plan.cells[ch.id]?.[portionType] ||
                          createDefaultCell(portionType);
                        const cellMarks = getCellMarks(portionType, cell);
                        const hasAttempt = supportsAttemptCountForPortion(portionType);

                        return (
                          <td
                            key={`${ch.id}-${portionType}`}
                            className={`px-2.5 py-2.5 border-r border-slate-200 last:border-r-0 align-top transition-colors ${
                              cell.enabled ? 'bg-sky-50/45' : 'bg-white'
                            }`}
                          >
                            <div className="space-y-2">
                              <div className="flex items-center justify-between gap-2">
                                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                                  <input
                                    type="checkbox"
                                    checked={cell.enabled}
                                    onChange={(e) =>
                                      updateCell(ch.id, portionType, {
                                        enabled: e.target.checked,
                                      })
                                    }
                                    className="rounded border-slate-300 text-sky-700 focus:ring-sky-600"
                                  />
                                  <span
                                    className={`text-[11px] font-semibold ${
                                      cell.enabled ? 'text-sky-900' : 'text-slate-400'
                                    }`}
                                  >
                                    {cell.enabled ? 'Included' : 'Off'}
                                  </span>
                                </label>
                                {cell.enabled && (
                                  <span className="font-mono-tabular text-[11px] font-bold text-sky-900">
                                    ={cellMarks}m
                                  </span>
                                )}
                              </div>

                              {cell.enabled && (
                                <div className="grid grid-cols-2 gap-1.5">
                                  {portionType !== 'centralIdea' && (
                                    <div>
                                      <label className="block text-[10px] text-slate-500">
                                        Qty
                                      </label>
                                      <input
                                        type="number"
                                        min={1}
                                        max={40}
                                        value={cell.count}
                                        onChange={(e) =>
                                          updateCell(ch.id, portionType, {
                                            count: Math.max(1, Number(e.target.value) || 1),
                                          })
                                        }
                                        className="w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-xs font-mono-tabular"
                                      />
                                    </div>
                                  )}

                                  <div>
                                    <label className="block text-[10px] text-slate-500">
                                      Marks/Q
                                    </label>
                                    <input
                                      type="number"
                                      min={0.5}
                                      step="0.5"
                                      value={cell.marksPerQuestion}
                                      onChange={(e) =>
                                        updateCell(ch.id, portionType, {
                                          marksPerQuestion: Math.max(
                                            0.5,
                                            Number(e.target.value) || 0.5
                                          ),
                                        })
                                      }
                                      className="w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-xs font-mono-tabular"
                                    />
                                  </div>

                                  {hasAttempt && (
                                    <div>
                                      <label className="block text-[10px] text-slate-500">
                                        Attempt N
                                      </label>
                                      <input
                                        type="number"
                                        min={1}
                                        max={cell.count}
                                        value={cell.attemptCount ?? cell.count}
                                        onChange={(e) =>
                                          updateCell(ch.id, portionType, {
                                            attemptCount: Math.max(
                                              1,
                                              Math.min(
                                                cell.count,
                                                Number(e.target.value) || 1
                                              )
                                            ),
                                          })
                                        }
                                        className="w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-xs font-mono-tabular"
                                      />
                                    </div>
                                  )}

                                  {meta.supportsLineLimit && (
                                    <div>
                                      <label className="block text-[10px] text-slate-500">
                                        Lines
                                      </label>
                                      <input
                                        type="number"
                                        min={0}
                                        max={30}
                                        value={cell.lineLimit ?? 0}
                                        onChange={(e) =>
                                          updateCell(ch.id, portionType, {
                                            lineLimit: Math.max(
                                              0,
                                              Number(e.target.value) || 0
                                            ),
                                          })
                                        }
                                        className="w-full rounded border border-slate-300 bg-white px-1.5 py-1 text-xs font-mono-tabular"
                                      />
                                    </div>
                                  )}

                                  {meta.supportsOrChoice && (
                                    <label className="col-span-2 inline-flex items-center gap-1.5 text-[10px] text-slate-700 cursor-pointer pt-0.5">
                                      <input
                                        type="checkbox"
                                        checked={Boolean(cell.hasOrChoice)}
                                        onChange={(e) =>
                                          updateCell(ch.id, portionType, {
                                            hasOrChoice: e.target.checked,
                                          })
                                        }
                                        className="rounded border-slate-300 text-sky-700"
                                      />
                                      <span>Include OR choice</span>
                                    </label>
                                  )}
                                </div>
                              )}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Save / Load Blueprints */}
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold text-slate-900">
                Reusable Blueprints (Save &amp; Reuse Term Structure)
              </div>
              {blueprintSavedBadge && (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                  <Check className="w-3.5 h-3.5" />
                  Blueprint saved
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={blueprintName}
                  onChange={(e) => setBlueprintName(e.target.value)}
                  placeholder="e.g., Class VII Urdu Mid-Term Blueprint"
                  className="flex-1 min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs sm:text-sm text-slate-900"
                />
                <button
                  type="button"
                  onClick={() => {
                    onSaveBlueprint(blueprintName);
                    setBlueprintSavedBadge(true);
                    window.setTimeout(() => setBlueprintSavedBadge(false), 2500);
                  }}
                  className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-800 whitespace-nowrap"
                >
                  <BookmarkPlus className="w-4 h-4" />
                  <span>Save Blueprint</span>
                </button>
              </div>

              {blueprints.length > 0 && (
                <div className="flex items-center gap-2">
                  <select
                    value={selectedBlueprintId || blueprints[0]?.id || ''}
                    onChange={(e) => setSelectedBlueprintId(e.target.value)}
                    className="flex-1 min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs sm:text-sm text-slate-900"
                  >
                    {blueprints.map((bp) => (
                      <option key={bp.id} value={bp.id}>
                        {bp.name} ({bp.marksBox.w} W)
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      onLoadBlueprint(selectedBlueprintId || blueprints[0].id)
                    }
                    className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold whitespace-nowrap"
                  >
                    Load
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const targetId = selectedBlueprintId || blueprints[0].id;
                      onDeleteBlueprint(targetId);
                      setSelectedBlueprintId('');
                    }}
                    title="Delete selected blueprint"
                    className="min-h-[38px] p-2 rounded-lg border border-red-200 bg-white hover:bg-red-50 text-red-700"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Portion-by-Portion Sequential Generation Progress List */}
          {portionTasks.length > 0 && (
            <div className="rounded-xl border border-slate-300 bg-slate-50/70 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200">
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Portion-by-Portion Generation Queue
                  </h3>
                  <p className="text-xs text-slate-600 font-mono-tabular">
                    {doneCount} of {portionTasks.length} completed
                    {failedCount > 0 ? ` · ${failedCount} failed` : ''}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {failedCount > 0 && !isGenerating && (
                    <button
                      type="button"
                      onClick={onRetryAllFailed}
                      className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold whitespace-nowrap"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Retry Failed ({failedCount})</span>
                    </button>
                  )}

                  {doneCount > 0 && !isGenerating && (
                    <button
                      type="button"
                      onClick={onOpenAssembledPaper}
                      className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold whitespace-nowrap"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>
                        {failedCount > 0
                          ? `Open Paper (${doneCount} portions ready)`
                          : 'Open Exam Paper'}
                      </span>
                    </button>
                  )}
                </div>
              </div>

              <ul className="divide-y divide-slate-200 border border-slate-200 rounded-lg bg-white max-h-80 overflow-y-auto">
                {portionTasks.map((task) => {
                  const meta = getBlockTypeMeta(task.portionType);
                  const taskMarks = getCellMarks(task.portionType, task.cell);

                  return (
                    <li
                      key={task.id}
                      className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 truncate">
                          <span dir="auto">{task.chapterTitle}</span> — {meta.label}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono-tabular">
                          {task.cell.count} item(s) · {taskMarks} marks
                        </div>
                        {task.status === 'failed' && task.error && (
                          <div className="text-[11px] text-red-700 mt-0.5">
                            {task.error}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                        {task.status === 'waiting' && (
                          <span className="inline-flex items-center gap-1 text-slate-500 font-medium whitespace-nowrap">
                            <Clock className="w-3.5 h-3.5" />
                            <span>Waiting</span>
                          </span>
                        )}
                        {task.status === 'generating' && (
                          <span className="inline-flex items-center gap-1 text-sky-700 font-semibold whitespace-nowrap">
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            <span>Generating...</span>
                          </span>
                        )}
                        {task.status === 'done' && (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold whitespace-nowrap">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Done</span>
                          </span>
                        )}
                        {task.status === 'failed' && (
                          <>
                            <span className="inline-flex items-center gap-1 text-red-700 font-semibold whitespace-nowrap">
                              <XCircle className="w-3.5 h-3.5" />
                              <span>Failed</span>
                            </span>
                            <button
                              type="button"
                              disabled={isGenerating}
                              onClick={() => onRetrySingleTask(task.id)}
                              className="px-2.5 py-1 rounded border border-red-300 bg-red-50 hover:bg-red-100 text-red-800 text-[11px] font-semibold whitespace-nowrap disabled:opacity-50"
                            >
                              Retry
                            </button>
                          </>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {/* Navigation & Generate Button */}
          <div className="pt-5 border-t border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <button
              type="button"
              onClick={onBack}
              disabled={isGenerating}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 font-medium text-sm transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back to Quick Setup</span>
            </button>

            <button
              type="button"
              onClick={onGeneratePortionByPortion}
              disabled={
                isGenerating ||
                summary.enabledCount === 0 ||
                !summary.matchesTarget
              }
              className={`min-h-[44px] inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-lg font-semibold text-sm transition-colors whitespace-nowrap shrink-0 ${
                isGenerating ||
                summary.enabledCount === 0 ||
                !summary.matchesTarget
                  ? 'bg-slate-200 text-slate-500 cursor-not-allowed'
                  : 'bg-sky-700 hover:bg-sky-800 text-white'
              }`}
            >
              {isGenerating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{generationStatus || 'Generating portions...'}</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>Generate Paper ({summary.enabledCount} Portions)</span>
                </>
              )}
            </button>
          </div>
        </section>
      )}
    </div>
  );
};
