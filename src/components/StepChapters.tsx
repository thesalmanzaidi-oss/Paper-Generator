import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BookOpen,
  ChevronDown,
  ChevronUp,
  GitMerge,
  Plus,
  Scissors,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { ChapterItem } from '../types/paper';
import { countWords, createChapterItem } from '../utils/chapterUtils';

interface StepChaptersProps {
  chapters: ChapterItem[];
  isSplitting: boolean;
  splittingChapterId: string | null;
  onUpdateChapters: (nextChapters: ChapterItem[]) => void;
  onAiSplitChapter: (chapterId: string) => void;
  onResetChaptersFromSources: () => void;
  onBack: () => void;
  onNext: () => void;
}

export const StepChapters: React.FC<StepChaptersProps> = ({
  chapters,
  isSplitting,
  splittingChapterId,
  onUpdateChapters,
  onAiSplitChapter,
  onResetChaptersFromSources,
  onBack,
  onNext,
}) => {
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [manualSplitId, setManualSplitId] = useState<string | null>(null);
  const [manualSplitMarker, setManualSplitMarker] = useState('');
  const [manualSplitNewTitle, setManualSplitNewTitle] = useState('');
  const [manualSplitError, setManualSplitError] = useState('');

  const [mergeSourceId, setMergeSourceId] = useState<string | null>(null);
  const [mergeTargetId, setMergeTargetId] = useState<string>('');

  const [showAddForm, setShowAddForm] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newText, setNewText] = useState('');

  const totalWords = chapters.reduce((s, c) => s + c.wordCount, 0);
  const totalChars = chapters.reduce((s, c) => s + c.charCount, 0);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleRename = (id: string, title: string) => {
    onUpdateChapters(
      chapters.map((c) => (c.id === id ? { ...c, title } : c))
    );
  };

  const handleMove = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= chapters.length) return;
    const copy = [...chapters];
    const [removed] = copy.splice(index, 1);
    copy.splice(target, 0, removed);
    onUpdateChapters(copy);
  };

  const handleDelete = (id: string) => {
    onUpdateChapters(chapters.filter((c) => c.id !== id));
  };

  const openManualSplit = (ch: ChapterItem) => {
    setManualSplitId(ch.id);
    setManualSplitMarker('');
    setManualSplitNewTitle(`${ch.title} (Part 2)`);
    setManualSplitError('');
    setMergeSourceId(null);
  };

  const handleConfirmManualSplit = (ch: ChapterItem) => {
    const marker = manualSplitMarker.trim();
    if (!marker) {
      // Split at halfway paragraph if no marker entered
      const half = Math.floor(ch.text.length / 2);
      const newlineAfter = ch.text.indexOf('\n', half);
      const splitAt = newlineAfter !== -1 ? newlineAfter : half;
      const part1 = ch.text.slice(0, splitAt).trim();
      const part2 = ch.text.slice(splitAt).trim();
      if (!part1 || !part2) {
        setManualSplitError('This chapter is too short to split in half.');
        return;
      }
      const next1: ChapterItem = {
        ...ch,
        text: part1,
        wordCount: countWords(part1),
        charCount: part1.length,
      };
      const next2 = createChapterItem(
        manualSplitNewTitle.trim() || `${ch.title} (Part 2)`,
        part2,
        ch.sourceFileName
      );
      const idx = chapters.findIndex((c) => c.id === ch.id);
      const copy = [...chapters];
      copy.splice(idx, 1, next1, next2);
      onUpdateChapters(copy);
      setManualSplitId(null);
      return;
    }

    let splitIdx = ch.text.indexOf(marker);
    if (splitIdx === -1) {
      splitIdx = ch.text.toLowerCase().indexOf(marker.toLowerCase());
    }
    if (splitIdx <= 0) {
      setManualSplitError(
        `Could not find "${marker}" inside this chapter's text (or it was at the very start).`
      );
      return;
    }

    const part1 = ch.text.slice(0, splitIdx).trim();
    const part2 = ch.text.slice(splitIdx).trim();
    if (!part1 || !part2) {
      setManualSplitError('Both parts must contain text after splitting.');
      return;
    }

    const next1: ChapterItem = {
      ...ch,
      text: part1,
      wordCount: countWords(part1),
      charCount: part1.length,
    };
    const next2 = createChapterItem(
      manualSplitNewTitle.trim() || marker.slice(0, 60),
      part2,
      ch.sourceFileName
    );
    const idx = chapters.findIndex((c) => c.id === ch.id);
    const copy = [...chapters];
    copy.splice(idx, 1, next1, next2);
    onUpdateChapters(copy);
    setManualSplitId(null);
  };

  const openMerge = (ch: ChapterItem) => {
    const others = chapters.filter((c) => c.id !== ch.id);
    if (others.length === 0) return;
    setMergeSourceId(ch.id);
    setMergeTargetId(others[0].id);
    setManualSplitId(null);
  };

  const handleConfirmMerge = () => {
    if (!mergeSourceId || !mergeTargetId || mergeSourceId === mergeTargetId) return;
    const src = chapters.find((c) => c.id === mergeSourceId);
    const tgt = chapters.find((c) => c.id === mergeTargetId);
    if (!src || !tgt) return;

    const srcIdx = chapters.findIndex((c) => c.id === mergeSourceId);
    const tgtIdx = chapters.findIndex((c) => c.id === mergeTargetId);
    const combinedText =
      tgtIdx < srcIdx
        ? `${tgt.text}\n\n${src.text}`
        : `${src.text}\n\n${tgt.text}`;

    const updatedTarget: ChapterItem = {
      ...tgt,
      text: combinedText.trim(),
      wordCount: countWords(combinedText),
      charCount: combinedText.trim().length,
    };

    const next = chapters
      .map((c) => (c.id === tgt.id ? updatedTarget : c))
      .filter((c) => c.id !== src.id);
    onUpdateChapters(next);
    setMergeSourceId(null);
  };

  const handleAddChapter = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newText.trim()) return;
    const item = createChapterItem(
      newTitle.trim() || `Chapter ${chapters.length + 1}`,
      newText.trim(),
      'Manual Entry'
    );
    onUpdateChapters([...chapters, item]);
    setNewTitle('');
    setNewText('');
    setShowAddForm(false);
  };

  return (
    <section className="bg-white rounded-xl border border-slate-200 p-5 sm:p-8 space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            Chapters Manager
          </h2>
          <p className="text-sm text-slate-600 max-w-2xl">
            Review, rename, split, merge, or reorder your chapters before building the Chapter × Portion exam plan. Each chapter&apos;s text is kept separate so AI generates questions directly from that lesson.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={isSplitting}
            onClick={onResetChaptersFromSources}
            className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors whitespace-nowrap disabled:opacity-50"
          >
            Rebuild from Files
          </button>
          <button
            type="button"
            onClick={() => setShowAddForm((prev) => !prev)}
            className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Add / Paste Chapter</span>
          </button>
        </div>
      </div>

      {/* Summary Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 py-2.5 px-3.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
        <div className="flex items-center gap-2 font-semibold text-slate-800">
          <BookOpen className="w-4 h-4 text-sky-700 shrink-0" />
          <span className="font-mono-tabular">
            {chapters.length} {chapters.length === 1 ? 'chapter' : 'chapters'} ready
          </span>
        </div>
        <div className="font-mono-tabular">
          {totalWords.toLocaleString()} words · {totalChars.toLocaleString()} characters total
        </div>
      </div>

      {isSplitting && (
        <div className="p-4 rounded-xl bg-sky-50 border border-sky-200 text-sky-900 flex items-center gap-3 text-sm">
          <span className="w-4 h-4 border-2 border-sky-700 border-t-transparent rounded-full animate-spin shrink-0" />
          <span>Detecting chapter headings and splitting text locally...</span>
        </div>
      )}

      {/* Manual Add Chapter Form */}
      {showAddForm && (
        <form
          onSubmit={handleAddChapter}
          className="rounded-xl border border-sky-200 bg-sky-50/40 p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              Add / Paste a New Chapter
            </h3>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              Cancel
            </button>
          </div>
          <input
            type="text"
            dir="auto"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Chapter title (e.g., Chapter 4: Acids and Bases)"
            className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-900 focus:border-sky-600 focus:outline-none"
          />
          <textarea
            dir="auto"
            rows={5}
            value={newText}
            onChange={(e) => setNewText(e.target.value)}
            placeholder="Paste chapter content here..."
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
          />
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={!newText.trim()}
              className="min-h-[38px] px-4 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-xs sm:text-sm font-semibold disabled:opacity-50"
            >
              Save Chapter
            </button>
          </div>
        </form>
      )}

      {/* Chapters List */}
      {chapters.length === 0 ? (
        <div className="p-8 rounded-xl border border-dashed border-slate-300 text-center text-sm text-slate-600">
          No chapters yet. Go back to upload files or click <strong>Add / Paste Chapter</strong> above.
        </div>
      ) : (
        <div className="space-y-3">
          {chapters.map((ch, idx) => {
            const isExpanded = Boolean(expandedIds[ch.id]);
            const isThisSplitting = splittingChapterId === ch.id;
            const isMergingThis = mergeSourceId === ch.id;
            const isManualSplittingThis = manualSplitId === ch.id;

            return (
              <div
                key={ch.id}
                className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-3"
              >
                <div className="flex flex-col lg:flex-row lg:items-center gap-3">
                  {/* Index + Editable Title */}
                  <div className="flex items-center gap-2.5 flex-1 min-w-0">
                    <span className="font-mono-tabular text-xs font-bold px-2.5 py-1 rounded bg-slate-900 text-white whitespace-nowrap shrink-0">
                      Ch {idx + 1}
                    </span>
                    <input
                      type="text"
                      dir="auto"
                      value={ch.title}
                      onChange={(e) => handleRename(ch.id, e.target.value)}
                      aria-label={`Chapter ${idx + 1} title`}
                      className="flex-1 min-w-0 min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-900 focus:border-sky-600 focus:outline-none"
                    />
                  </div>

                  {/* Metadata & Actions */}
                  <div className="flex flex-wrap items-center justify-between lg:justify-end gap-2">
                    <span className="text-xs text-slate-600 font-mono-tabular me-1">
                      {ch.wordCount.toLocaleString()} words · {ch.charCount.toLocaleString()} chars
                      {ch.sourceFileName ? ` · ${ch.sourceFileName}` : ''}
                    </span>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isSplitting || ch.charCount < 300}
                        onClick={() => onAiSplitChapter(ch.id)}
                        title="Detect headings inside this chapter and split with AI"
                        className="min-h-[34px] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-sky-300 bg-sky-50 hover:bg-sky-100 text-sky-900 text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-45"
                      >
                        {isThisSplitting ? (
                          <span className="w-3.5 h-3.5 border-2 border-sky-700 border-t-transparent rounded-full animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" />
                        )}
                        <span>Split with AI</span>
                      </button>

                      <button
                        type="button"
                        disabled={isSplitting || ch.charCount < 60}
                        onClick={() =>
                          isManualSplittingThis
                            ? setManualSplitId(null)
                            : openManualSplit(ch)
                        }
                        title="Split manually at a heading or midpoint"
                        className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-45"
                      >
                        <Scissors className="w-3.5 h-3.5" />
                        <span>Manual Split</span>
                      </button>

                      {chapters.length > 1 && (
                        <button
                          type="button"
                          disabled={isSplitting}
                          onClick={() =>
                            isMergingThis ? setMergeSourceId(null) : openMerge(ch)
                          }
                          title="Merge this chapter into another chapter"
                          className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-45"
                        >
                          <GitMerge className="w-3.5 h-3.5" />
                          <span>Merge</span>
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={idx === 0 || isSplitting}
                        onClick={() => handleMove(idx, -1)}
                        className="p-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 disabled:opacity-35"
                        title="Move chapter up"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        disabled={idx === chapters.length - 1 || isSplitting}
                        onClick={() => handleMove(idx, 1)}
                        className="p-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 disabled:opacity-35"
                        title="Move chapter down"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        disabled={chapters.length <= 1 || isSplitting}
                        onClick={() => handleDelete(ch.id)}
                        className="p-1.5 rounded-md border border-red-200 bg-white hover:bg-red-50 text-red-700 disabled:opacity-35"
                        title="Delete chapter"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Manual Split Inline Drawer */}
                {isManualSplittingThis && (
                  <div className="rounded-lg border border-sky-200 bg-white p-3.5 space-y-2.5">
                    <div className="text-xs font-semibold text-slate-800">
                      Manual Split — enter the exact starting text/heading of the second chapter (or leave blank to split evenly in half):
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        dir="auto"
                        value={manualSplitMarker}
                        onChange={(e) => {
                          setManualSplitMarker(e.target.value);
                          setManualSplitError('');
                        }}
                        placeholder="Exact heading or phrase where next chapter begins..."
                        className="min-h-[36px] rounded-md border border-slate-300 px-3 py-1 text-xs text-slate-900"
                      />
                      <input
                        type="text"
                        dir="auto"
                        value={manualSplitNewTitle}
                        onChange={(e) => setManualSplitNewTitle(e.target.value)}
                        placeholder="Title for new second chapter"
                        className="min-h-[36px] rounded-md border border-slate-300 px-3 py-1 text-xs text-slate-900"
                      />
                    </div>
                    {manualSplitError && (
                      <p className="text-xs text-red-700">{manualSplitError}</p>
                    )}
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setManualSplitId(null)}
                        className="px-3 py-1.5 rounded-md border border-slate-300 text-xs font-medium text-slate-700"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => handleConfirmManualSplit(ch)}
                        className="px-3 py-1.5 rounded-md bg-sky-700 hover:bg-sky-800 text-white text-xs font-semibold"
                      >
                        Split Chapter
                      </button>
                    </div>
                  </div>
                )}

                {/* Merge Inline Drawer */}
                {isMergingThis && (
                  <div className="rounded-lg border border-amber-200 bg-white p-3.5 flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-800">
                      <span className="font-semibold">Merge into chapter:</span>
                      <select
                        value={mergeTargetId}
                        onChange={(e) => setMergeTargetId(e.target.value)}
                        className="min-h-[34px] rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-900"
                      >
                        {chapters
                          .filter((other) => other.id !== ch.id)
                          .map((other) => (
                            <option key={other.id} value={other.id}>
                              {other.title}
                            </option>
                          ))}
                      </select>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setMergeSourceId(null)}
                        className="px-3 py-1.5 rounded-md border border-slate-300 text-xs font-medium text-slate-700"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={handleConfirmMerge}
                        className="px-3 py-1.5 rounded-md bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold"
                      >
                        Confirm Merge
                      </button>
                    </div>
                  </div>
                )}

                {/* Short Text Preview */}
                <div className="rounded-lg bg-white border border-slate-200 px-3 py-2 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span>Chapter Preview</span>
                    {ch.text.length > 260 && (
                      <button
                        type="button"
                        onClick={() => toggleExpand(ch.id)}
                        className="inline-flex items-center gap-1 text-sky-700 hover:text-sky-900 font-semibold"
                      >
                        <span>{isExpanded ? 'Hide' : 'Read more'}</span>
                        {isExpanded ? (
                          <ChevronUp className="w-3 h-3" />
                        ) : (
                          <ChevronDown className="w-3 h-3" />
                        )}
                      </button>
                    )}
                  </div>
                  <p
                    dir="auto"
                    className={`text-xs text-slate-700 whitespace-pre-wrap leading-relaxed ${
                      isExpanded ? 'max-h-64 overflow-y-auto' : 'line-clamp-2'
                    }`}
                  >
                    {isExpanded ? ch.text.slice(0, 5000) : ch.text.slice(0, 320)}
                    {((!isExpanded && ch.text.length > 320) ||
                      (isExpanded && ch.text.length > 5000)) &&
                      '…'}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Navigation */}
      <div className="pt-5 border-t border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 font-medium text-sm transition-colors whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Files</span>
        </button>

        <button
          type="button"
          onClick={onNext}
          disabled={chapters.length === 0 || isSplitting}
          className="min-h-[44px] inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-lg bg-sky-700 hover:bg-sky-800 text-white font-semibold text-sm transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          <span>Confirm Chapters &amp; Next: Quick Setup</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </section>
  );
};
