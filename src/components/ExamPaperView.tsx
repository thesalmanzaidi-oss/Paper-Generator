import React, { useRef, useState } from 'react';
import {
  ArrowLeft,
  BookmarkCheck,
  BookmarkPlus,
  Check,
  Download,
  Eye,
  EyeOff,
  FileCheck2,
  Grid3X3,
  Pencil,
  Printer,
  RefreshCw,
} from 'lucide-react';
import { toPng } from 'html-to-image';
import { jsPDF } from 'jspdf';
import {
  calculateMarksBreakdown,
  getDisplayTermSession,
  PAPER_LABELS,
  type ExamTermOption,
  type GeneratedQuestionBlock,
  type GeneratedSection,
  type PaperConfig,
  type PaperData,
  type QuestionCategory,
  type SchoolSettings,
} from '../types/paper';
import { syncPaperLegacyCollections } from '../services/geminiService';
import { DEFAULT_SCHOOL_LOGO_DATA_URL } from '../utils/schoolTemplates';
import { BubbleSheetModal } from './BubbleSheetModal';

interface ExamPaperViewProps {
  paperData: PaperData;
  schoolSettings: SchoolSettings;
  isGenerating: boolean;
  generationStatus?: string;
  regeneratingKey: string | null;
  isSavedForChecking: boolean;
  onSaveForChecking: () => void;
  onGoToCheckPapers: () => void;
  onBackToSetup: () => void;
  onRegeneratePaper: () => void;
  onRegenerateBlock: (sectionId: string, blockId: string) => void;
  onRegenerateQuestion: (category: QuestionCategory, index: number) => void;
  onUpdatePaper: (updater: (prev: PaperData) => PaperData) => void;
  onReportError: (msg: string) => void;
}

const ROMAN_ONES = ['', 'i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix'];
const ROMAN_TENS = ['', 'x', 'xx', 'xxx', 'xl'];

function toLowerRoman(num: number): string {
  if (num <= 0 || num >= 50) return String(num);
  const tens = Math.floor(num / 10);
  const ones = num % 10;
  return `${ROMAN_TENS[tens]}${ROMAN_ONES[ones]}`;
}

function getShuffledColumnB(block: GeneratedQuestionBlock): Array<{ letter: string; text: string; origIndex: number }> {
  const items = block.subItems.map((it, idx) => ({
    text: it.answer || '',
    origIndex: idx,
  }));
  const n = items.length;
  if (n <= 1) {
    return items.map((x, i) => ({
      letter: String.fromCharCode(65 + i),
      text: x.text,
      origIndex: x.origIndex,
    }));
  }
  // Deterministic cyclic/paired permutation based on block.id so Column B never mirrors Column A row-by-row
  let seed = 0;
  for (let i = 0; i < block.id.length; i++) {
    seed = (seed * 31 + block.id.charCodeAt(i)) % 100000;
  }
  const shifted = items.map((_, i) => items[(i + 1 + (seed % (n - 1))) % n]);
  return shifted.map((x, i) => ({
    letter: String.fromCharCode(65 + i),
    text: x.text,
    origIndex: x.origIndex,
  }));
}

function buildFallbackSectionsFromLegacy(paper: PaperData): GeneratedSection[] {
  const isUrdu = paper.meta.language === 'Urdu';
  const isSindhi = paper.meta.language === 'Sindhi';
  const blocks: GeneratedQuestionBlock[] = [];
  let qNum = 1;

  if (paper.objective.mcqs.length > 0) {
    blocks.push({
      id: 'legacy-mcq',
      type: 'mcqs',
      questionNumber: qNum++,
      headingPrompt: isUrdu
        ? 'درست جواب کا انتخاب کریں۔'
        : 'Choose the correct option (MCQs).',
      totalMarks: paper.objective.mcqs.reduce((s, q) => s + q.marks, 0),
      subItems: paper.objective.mcqs.map((m, idx) => ({
        id: m.id || `lmcq-${idx}`,
        prompt: m.question,
        answer: m.correctOption,
        options: m.options,
        correctOption: m.correctOption,
      })),
    });
  }
  if (paper.objective.fillInTheBlanks.length > 0) {
    blocks.push({
      id: 'legacy-fib',
      type: 'fillInTheBlanks',
      questionNumber: qNum++,
      headingPrompt: isUrdu ? 'خالی جگہ پُر کریں۔' : 'Fill in the blanks.',
      totalMarks: paper.objective.fillInTheBlanks.reduce((s, q) => s + q.marks, 0),
      subItems: paper.objective.fillInTheBlanks.map((f, idx) => ({
        id: f.id || `lfib-${idx}`,
        prompt: f.question,
        answer: f.answer,
      })),
    });
  }
  if (paper.objective.trueFalse.length > 0) {
    blocks.push({
      id: 'legacy-tf',
      type: 'trueFalse',
      questionNumber: qNum++,
      headingPrompt: isUrdu
        ? 'صحیح یا غلط کی نشاندہی کریں۔'
        : 'State whether True or False.',
      totalMarks: paper.objective.trueFalse.reduce((s, q) => s + q.marks, 0),
      subItems: paper.objective.trueFalse.map((t, idx) => ({
        id: t.id || `ltf-${idx}`,
        prompt: t.statement,
        answer: t.answer,
      })),
    });
  }
  if (paper.subjective.shortQuestions.length > 0) {
    blocks.push({
      id: 'legacy-short',
      type: 'shortQuestions',
      questionNumber: qNum++,
      headingPrompt: isUrdu
        ? `مختصر سوالات (کوئی سے ${paper.meta.shortAttempt} سوالات حل کریں)`
        : `Answer any ${paper.meta.shortAttempt} of the following short questions.`,
      attemptCount: paper.meta.shortAttempt,
      totalMarks: paper.meta.shortAttempt * paper.meta.shortMarks,
      subItems: paper.subjective.shortQuestions.map((s, idx) => ({
        id: s.id || `lsq-${idx}`,
        prompt: s.question,
        answer: s.answer,
      })),
    });
  }
  if (paper.subjective.longQuestions.length > 0) {
    blocks.push({
      id: 'legacy-long',
      type: 'longQuestions',
      questionNumber: qNum++,
      headingPrompt: isUrdu
        ? `تفصیلی سوالات (کوئی سے ${paper.meta.longAttempt} سوالات حل کریں)`
        : `Answer any ${paper.meta.longAttempt} of the following long questions.`,
      attemptCount: paper.meta.longAttempt,
      totalMarks: paper.meta.longAttempt * paper.meta.longMarks,
      subItems: paper.subjective.longQuestions.map((l, idx) => ({
        id: l.id || `llq-${idx}`,
        prompt: l.question,
        answer: l.answer,
      })),
    });
  }

  return [
    {
      id: 'legacy-section',
      title: isUrdu ? 'سوالیہ پرچہ' : 'Examination Paper',
      blocks,
    },
  ];
}

export const ExamPaperView: React.FC<ExamPaperViewProps> = ({
  paperData,
  schoolSettings,
  isGenerating,
  generationStatus,
  regeneratingKey,
  isSavedForChecking,
  onSaveForChecking,
  onGoToCheckPapers,
  onBackToSetup,
  onRegeneratePaper,
  onRegenerateBlock,
  onUpdatePaper,
  onReportError,
}) => {
  const [isPreviewMode, setIsPreviewMode] = useState(false);
  const [showAnswerKey, setShowAnswerKey] = useState(false);
  const [showBubbleSheet, setShowBubbleSheet] = useState(false);
  const [editingTarget, setEditingTarget] = useState<string | null>(null);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const paperRef = useRef<HTMLDivElement>(null);

  const lang = paperData.meta.language;
  const isUrdu = lang === 'Urdu';
  const isSindhi = lang === 'Sindhi';
  const bodyDir =
    paperData.meta.direction ||
    (isSindhi || (isUrdu && schoolSettings.defaultUrduRtl) ? 'rtl' : 'ltr');
  const paperFontClass = isUrdu
    ? 'font-paper-urdu'
    : isSindhi
    ? 'font-paper-sindhi'
    : 'font-paper-english';
  const labels = PAPER_LABELS[lang] || PAPER_LABELS.English;

  const sections: GeneratedSection[] =
    Array.isArray(paperData.sections) && paperData.sections.length > 0
      ? paperData.sections
      : buildFallbackSectionsFromLegacy(paperData);

  const breakdown = calculateMarksBreakdown(paperData.meta);
  const marksBox = paperData.meta.marksBox || {
    hw: schoolSettings.defaultMarksBox.hw,
    r: schoolSettings.defaultMarksBox.r,
    w: paperData.meta.totalMarks || breakdown.grandSum,
    t:
      schoolSettings.defaultMarksBox.hw +
      schoolSettings.defaultMarksBox.r +
      (paperData.meta.totalMarks || breakdown.grandSum),
  };

  const logoSrc =
    paperData.meta.schoolLogoDataUrl ||
    schoolSettings.logoDataUrl ||
    DEFAULT_SCHOOL_LOGO_DATA_URL;
  const termSessionLabel = getDisplayTermSession(paperData.meta);

  const updateMetaField = <K extends keyof PaperConfig>(
    field: K,
    value: PaperConfig[K]
  ) => {
    onUpdatePaper((prev) => ({
      ...prev,
      meta: { ...prev.meta, [field]: value },
    }));
  };

  const updateMarksBoxField = (field: 'hw' | 'r' | 'w' | 't', val: number) => {
    onUpdatePaper((prev) => {
      const current = prev.meta.marksBox || { ...marksBox };
      const nextBox = { ...current, [field]: Math.max(0, val) };
      if (field !== 't') {
        nextBox.t = nextBox.hw + nextBox.r + nextBox.w;
      }
      return {
        ...prev,
        meta: {
          ...prev.meta,
          marksBox: nextBox,
          totalMarks: nextBox.w,
        },
      };
    });
  };

  const updateSectionTitle = (sectionId: string, title: string) => {
    onUpdatePaper((prev) => {
      if (!prev.sections) return prev;
      return {
        ...prev,
        sections: prev.sections.map((s) =>
          s.id === sectionId ? { ...s, title } : s
        ),
      };
    });
  };

  const updateBlockField = (
    sectionId: string,
    blockId: string,
    updater: (blk: GeneratedQuestionBlock) => GeneratedQuestionBlock
  ) => {
    onUpdatePaper((prev) => {
      if (!prev.sections) return prev;
      const nextSections = prev.sections.map((s) =>
        s.id === sectionId
          ? {
              ...s,
              blocks: s.blocks.map((b) => (b.id === blockId ? updater(b) : b)),
            }
          : s
      );
      const { objective, subjective } = syncPaperLegacyCollections(
        prev.meta,
        nextSections
      );
      return {
        ...prev,
        sections: nextSections,
        objective,
        subjective,
      };
    });
  };

  const handlePrint = () => {
    setEditingTarget(null);
    setTimeout(() => {
      window.print();
    }, 100);
  };

  const handleDownloadPDF = async () => {
    if (!paperRef.current) return;
    setEditingTarget(null);
    setIsDownloadingPdf(true);
    onReportError('');

    await new Promise((resolve) => setTimeout(resolve, 120));

    try {
      const dataUrl = await toPng(paperRef.current, {
        pixelRatio: 2,
        backgroundColor: '#ffffff',
        filter: (node) => {
          if (node instanceof HTMLElement && node.dataset.exportHide === 'true') {
            return false;
          }
          return true;
        },
      });

      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Could not render paper image for PDF.'));
        img.src = dataUrl;
      });

      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4',
      });

      const pageWidth = 210;
      const pageHeight = 297;
      const margin = 15; // ~1.5cm as requested
      const printableWidth = pageWidth - margin * 2;
      const printableHeight = pageHeight - margin * 2;
      const imgHeightMm = (img.height * printableWidth) / img.width;

      let heightLeft = imgHeightMm;
      let yOffset = margin;

      pdf.addImage(dataUrl, 'PNG', margin, yOffset, printableWidth, imgHeightMm);
      heightLeft -= printableHeight;

      while (heightLeft > 1) {
        yOffset -= printableHeight;
        pdf.addPage();
        pdf.addImage(dataUrl, 'PNG', margin, yOffset, printableWidth, imgHeightMm);
        heightLeft -= printableHeight;
      }

      const safeSubject = (paperData.meta.subject || 'Exam').replace(/[^a-z0-9]+/gi, '_');
      const safeClass = (paperData.meta.className || 'Paper').replace(/[^a-z0-9]+/gi, '_');
      pdf.save(`${safeSubject || 'Exam'}_${safeClass || 'Paper'}.pdf`);
    } catch {
      onReportError(
        'Direct PDF export encountered a browser restriction. Opening Print dialog so you can choose "Save as PDF".'
      );
      window.print();
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  const hasObjective =
    paperData.objective.mcqs.length > 0 ||
    paperData.objective.fillInTheBlanks.length > 0 ||
    paperData.objective.trueFalse.length > 0;

  return (
    <div className="space-y-5">
      <div className={showBubbleSheet ? 'no-print space-y-5' : 'space-y-5'}>
        {/* Action Toolbar */}
        <div className="no-print bg-white rounded-xl border border-slate-200 p-3 sm:p-4 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onBackToSetup}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Edit Setup</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setEditingTarget(null);
                setIsPreviewMode((v) => !v);
              }}
              className={`min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                isPreviewMode
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-800 border-slate-300 hover:bg-slate-50'
              }`}
            >
              {isPreviewMode ? (
                <Pencil className="w-4 h-4" />
              ) : (
                <Eye className="w-4 h-4" />
              )}
              <span>{isPreviewMode ? 'Exit Preview (Edit)' : 'Preview Paper'}</span>
            </button>

            <button
              type="button"
              onClick={onRegeneratePaper}
              disabled={isGenerating}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-50 text-sky-800 hover:bg-sky-100 border border-sky-200 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <RefreshCw
                className={`w-4 h-4 ${isGenerating ? 'animate-spin' : ''}`}
              />
              <span>{isGenerating ? 'Regenerating...' : 'Regenerate Paper'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowAnswerKey((v) => !v)}
              className={`min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                showAnswerKey
                  ? 'bg-emerald-700 text-white border-emerald-700 hover:bg-emerald-800'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {showAnswerKey ? (
                <EyeOff className="w-4 h-4" />
              ) : (
                <Eye className="w-4 h-4" />
              )}
              <span>{showAnswerKey ? 'Hide Answer Key' : 'Show Answer Key'}</span>
            </button>

            {hasObjective && (
              <button
                type="button"
                onClick={() => setShowBubbleSheet(true)}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white text-slate-700 border border-slate-200 hover:bg-slate-50 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                <Grid3X3 className="w-4 h-4" />
                <span>Bubble Answer Sheet</span>
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onSaveForChecking}
              className={`min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 ${
                isSavedForChecking
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100'
                  : 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
              }`}
            >
              {isSavedForChecking ? (
                <BookmarkCheck className="w-4 h-4" />
              ) : (
                <BookmarkPlus className="w-4 h-4" />
              )}
              <span>
                {isSavedForChecking ? 'Saved for Checking' : 'Save for Checking'}
              </span>
            </button>

            {isSavedForChecking && (
              <button
                type="button"
                onClick={onGoToCheckPapers}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                <FileCheck2 className="w-4 h-4" />
                <span>Check Papers</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleDownloadPDF}
              disabled={isDownloadingPdf}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              <span>{isDownloadingPdf ? 'Preparing PDF...' : 'Download as PDF'}</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <Printer className="w-4 h-4" />
              <span>Print</span>
            </button>
          </div>
        </div>

        {/* Preview Mode Banner */}
        {isPreviewMode && (
          <div className="no-print bg-slate-900 text-white rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
            <span>
              <strong>A4 Print Preview</strong> — Showing exact printable paper layout without edit buttons.
            </span>
            <button
              type="button"
              onClick={() => setIsPreviewMode(false)}
              className="px-3 py-1 rounded-md bg-white text-slate-900 font-semibold text-xs"
            >
              Return to Edit Mode
            </button>
          </div>
        )}

        {/* Loading Indicator while Regenerating Whole Paper */}
        {isGenerating && (
          <div className="no-print bg-sky-50 border border-sky-200 rounded-xl p-4 flex items-center justify-center gap-3 text-sky-900 font-medium text-sm">
            <span className="w-4 h-4 border-2 border-sky-700 border-t-transparent rounded-full animate-spin" />
            <span>
              {generationStatus ||
                'Generating fresh questions strictly from your uploaded text...'}
            </span>
          </div>
        )}

        {/* Validation Pass Summary (if auto-fixes or warnings exist) */}
        {!isPreviewMode &&
          Array.isArray(paperData.validationIssues) &&
          paperData.validationIssues.length > 0 && (
            <div className="no-print bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-xs text-slate-700 space-y-1">
              <div className="font-semibold text-slate-900">
                Paper Quality Check ({paperData.validationIssues.length}{' '}
                {paperData.validationIssues.length === 1 ? 'note' : 'notes'})
              </div>
              <ul className="list-disc ps-5 space-y-0.5">
                {paperData.validationIssues.map((issue) => (
                  <li
                    key={issue.id}
                    className={
                      issue.severity === 'warning'
                        ? 'text-amber-800 font-medium'
                        : 'text-slate-600'
                    }
                  >
                    {issue.message}
                  </li>
                ))}
              </ul>
            </div>
          )}

        {/* Printable A4 Exam Sheet */}
        <article
          ref={paperRef}
          className={`paper-sheet rounded-xl border border-slate-300 bg-white p-7 sm:p-11 text-slate-950 ${
            isPreviewMode ? 'shadow-md' : ''
          }`}
        >
          {/* OFFICIAL 3-COLUMN SCHOOL HEADER (Page 1 Top) */}
          <header dir="ltr" className="relative mb-6 group">
            {!isPreviewMode && (
              <button
                type="button"
                data-export-hide="true"
                onClick={() =>
                  setEditingTarget(editingTarget === 'header' ? null : 'header')
                }
                className="no-print absolute -top-3 -right-3 p-2 rounded-lg bg-white border border-slate-200 text-slate-500 hover:text-sky-700 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity z-10"
                title="Edit paper header"
                aria-label="Edit paper header"
              >
                {editingTarget === 'header' ? (
                  <Check className="w-4 h-4 text-emerald-700" />
                ) : (
                  <Pencil className="w-4 h-4" />
                )}
              </button>
            )}

            {editingTarget === 'header' && !isPreviewMode ? (
              <div
                data-export-hide="true"
                className="no-print bg-slate-50 p-4 rounded-lg border border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4"
              >
                <input
                  value={paperData.meta.schoolName}
                  onChange={(e) => updateMetaField('schoolName', e.target.value)}
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold"
                  placeholder="School Name"
                />
                <select
                  value={paperData.meta.examTerm || 'Mid-Term'}
                  onChange={(e) =>
                    updateMetaField('examTerm', e.target.value as ExamTermOption)
                  }
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm"
                >
                  <option value="Mid-Term">Mid-Term</option>
                  <option value="Final-Term">Final-Term</option>
                  <option value="First Term">First Term</option>
                  <option value="Send-up">Send-up</option>
                  <option value="Custom">Custom</option>
                </select>
                <input
                  value={paperData.meta.session || ''}
                  onChange={(e) => updateMetaField('session', e.target.value)}
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-mono-tabular"
                  placeholder="2026-27"
                />
                {paperData.meta.examTerm === 'Custom' && (
                  <input
                    value={paperData.meta.customTerm || ''}
                    onChange={(e) => updateMetaField('customTerm', e.target.value)}
                    className="sm:col-span-3 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm"
                    placeholder="Custom Term Name"
                  />
                )}
                <input
                  value={paperData.meta.className}
                  onChange={(e) => updateMetaField('className', e.target.value)}
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm"
                  placeholder="Class (e.g. VII)"
                />
                <input
                  value={paperData.meta.subject}
                  onChange={(e) => updateMetaField('subject', e.target.value)}
                  className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm"
                  placeholder="Subject"
                />
                <div className="grid grid-cols-4 gap-1.5">
                  <input
                    type="number"
                    value={marksBox.hw}
                    onChange={(e) =>
                      updateMarksBoxField('hw', Number(e.target.value) || 0)
                    }
                    className="rounded border border-slate-300 bg-white px-2 py-1 text-xs font-mono-tabular"
                    title="H.W"
                  />
                  <input
                    type="number"
                    value={marksBox.r}
                    onChange={(e) =>
                      updateMarksBoxField('r', Number(e.target.value) || 0)
                    }
                    className="rounded border border-slate-300 bg-white px-2 py-1 text-xs font-mono-tabular"
                    title="R"
                  />
                  <input
                    type="number"
                    value={marksBox.w}
                    onChange={(e) =>
                      updateMarksBoxField('w', Number(e.target.value) || 0)
                    }
                    className="rounded border border-slate-300 bg-white px-2 py-1 text-xs font-mono-tabular"
                    title="W"
                  />
                  <input
                    type="number"
                    value={marksBox.t}
                    onChange={(e) =>
                      updateMarksBoxField('t', Number(e.target.value) || 0)
                    }
                    className="rounded border border-slate-300 bg-white px-2 py-1 text-xs font-mono-tabular font-bold"
                    title="T"
                  />
                </div>
              </div>
            ) : null}

            {/* 3-Column Header Grid */}
            <div className="grid grid-cols-3 items-start gap-4 font-paper-english text-slate-950">
              {/* LEFT Column: Date, Name, Class */}
              <div className="text-xs sm:text-sm leading-relaxed space-y-1.5 pt-1">
                <div>Date: ____________</div>
                <div>Name: _______________________</div>
                <div>
                  Class: <span className="font-semibold">{paperData.meta.className}</span>
                </div>
              </div>

              {/* CENTER Column: School Logo + Term Session in Italic */}
              <div className="flex flex-col items-center text-center">
                <img
                  src={logoSrc}
                  alt={paperData.meta.schoolName}
                  className="h-16 sm:h-20 w-auto object-contain"
                />
                <div className="text-xs sm:text-sm font-bold tracking-wide uppercase mt-1">
                  {paperData.meta.schoolName}
                </div>
                <div className="text-xs sm:text-sm italic font-medium mt-0.5">
                  {termSessionLabel}
                </div>
              </div>

              {/* RIGHT Column: 2x4 Bordered Marks Table (H.W | R | W | T) */}
              <div className="flex flex-col items-end pt-1">
                <table className="border-collapse text-xs sm:text-sm tabular-nums">
                  <thead>
                    <tr>
                      <th className="border border-slate-950 px-2.5 py-1 min-w-[36px] text-center font-bold whitespace-nowrap">
                        H.W
                      </th>
                      <th className="border border-slate-950 px-2.5 py-1 min-w-[32px] text-center font-bold whitespace-nowrap">
                        R
                      </th>
                      <th className="border border-slate-950 px-2.5 py-1 min-w-[32px] text-center font-bold whitespace-nowrap">
                        W
                      </th>
                      <th className="border border-slate-950 px-2.5 py-1 min-w-[34px] text-center font-bold whitespace-nowrap">
                        T
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="border border-slate-950 px-2.5 py-1 min-w-[36px] text-center whitespace-nowrap">
                        {marksBox.hw}
                      </td>
                      <td className="border border-slate-950 px-2.5 py-1 min-w-[32px] text-center whitespace-nowrap">
                        {marksBox.r}
                      </td>
                      <td className="border border-slate-950 px-2.5 py-1 min-w-[32px] text-center whitespace-nowrap">
                        {marksBox.w}
                      </td>
                      <td className="border border-slate-950 px-2.5 py-1 min-w-[34px] text-center font-bold whitespace-nowrap">
                        {marksBox.t}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {/* Subject Name Centered & Bold + Thin Double Horizontal Line */}
            <div className="mt-4 mb-2 text-center">
              <h2
                className={`text-lg sm:text-2xl font-bold text-slate-950 ${paperFontClass}`}
              >
                {paperData.meta.subject}
              </h2>
            </div>
            <div className="paper-double-line" />
          </header>

          {/* PAPER SECTIONS & QUESTIONS */}
          <div dir={bodyDir} className={`space-y-8 ${paperFontClass}`}>
            {sections.map((section) => (
              <section key={section.id} className="space-y-5">
                {/* Centered, Bold, Underlined Section Heading */}
                <div className="relative group text-center">
                  {editingTarget === `sec-${section.id}` && !isPreviewMode ? (
                    <div
                      data-export-hide="true"
                      className="no-print flex items-center justify-center gap-2"
                    >
                      <input
                        value={section.title}
                        onChange={(e) =>
                          updateSectionTitle(section.id, e.target.value)
                        }
                        className="rounded-md border border-slate-300 px-3 py-1.5 text-base font-bold text-center min-w-[260px]"
                      />
                      <button
                        type="button"
                        onClick={() => setEditingTarget(null)}
                        className="p-1.5 rounded bg-emerald-700 text-white"
                      >
                        <Check className="w-4 h-4" />
                      </button>
                    </div>
                  ) : (
                    <div className="inline-flex items-center gap-2">
                      <h3 className="text-base sm:text-lg font-bold underline underline-offset-4 decoration-1 text-slate-950">
                        {section.title}
                      </h3>
                      {!isPreviewMode && paperData.sections && (
                        <button
                          type="button"
                          data-export-hide="true"
                          onClick={() => setEditingTarget(`sec-${section.id}`)}
                          className="no-print p-1 rounded text-slate-400 hover:text-sky-700 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity"
                          title="Edit section heading"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Question Blocks */}
                <div className="space-y-6">
                  {section.blocks.map((block) => {
                    const editKey = `blk-${block.id}`;
                    const isEdit = editingTarget === editKey && !isPreviewMode;
                    const isRegen = regeneratingKey === `block-${block.id}`;

                    const qPrefix = isUrdu
                      ? `سوال نمبر ${block.questionNumber}:`
                      : isSindhi
                      ? `سوال ${block.questionNumber}:`
                      : `Q${block.questionNumber}:`;

                    const lineLimitText =
                      block.lineLimit && block.lineLimit > 0
                        ? isUrdu
                          ? ` (${block.lineLimit} سطریں)`
                          : isSindhi
                          ? ` (${block.lineLimit} سٽون)`
                          : ` (${block.lineLimit} lines)`
                        : '';

                    return (
                      <div
                        key={block.id}
                        className={`avoid-break relative group rounded-lg transition-colors ${
                          isPreviewMode
                            ? ''
                            : 'p-2 -mx-2 hover:bg-slate-50/70'
                        }`}
                      >
                        {/* Hover Edit & Regenerate Controls (hidden in Preview/Print/PDF) */}
                        {!isPreviewMode && paperData.sections && (
                          <div
                            data-export-hide="true"
                            className="no-print absolute -top-2 end-1 flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity bg-white border border-slate-200 rounded-md px-1 py-0.5 z-10"
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setEditingTarget(isEdit ? null : editKey)
                              }
                              className="p-1.5 text-slate-500 hover:text-sky-700"
                              title="Edit question"
                            >
                              {isEdit ? (
                                <Check className="w-3.5 h-3.5 text-emerald-700" />
                              ) : (
                                <Pencil className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onRegenerateBlock(section.id, block.id)
                              }
                              disabled={isRegen}
                              className="p-1.5 text-slate-500 hover:text-sky-700 disabled:opacity-50"
                              title="Regenerate this question"
                            >
                              <RefreshCw
                                className={`w-3.5 h-3.5 ${
                                  isRegen ? 'animate-spin text-sky-700' : ''
                                }`}
                              />
                            </button>
                          </div>
                        )}

                        {isEdit ? (
                          <div
                            data-export-hide="true"
                            className="no-print space-y-3 bg-slate-50 p-3.5 rounded-lg border border-slate-200 font-sans"
                          >
                            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                              <input
                                dir={bodyDir}
                                value={block.headingPrompt}
                                onChange={(e) =>
                                  updateBlockField(section.id, block.id, (b) => ({
                                    ...b,
                                    headingPrompt: e.target.value,
                                  }))
                                }
                                className="sm:col-span-8 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium"
                                placeholder="Question prompt"
                              />
                              <input
                                type="number"
                                step="0.5"
                                value={block.totalMarks}
                                onChange={(e) =>
                                  updateBlockField(section.id, block.id, (b) => ({
                                    ...b,
                                    totalMarks: Math.max(
                                      0.5,
                                      Number(e.target.value) || 1
                                    ),
                                  }))
                                }
                                className="sm:col-span-2 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono-tabular"
                                placeholder="Marks"
                                title="Question total marks"
                              />
                              <input
                                type="number"
                                min={0}
                                value={block.lineLimit ?? 0}
                                onChange={(e) =>
                                  updateBlockField(section.id, block.id, (b) => ({
                                    ...b,
                                    lineLimit: Math.max(
                                      0,
                                      Number(e.target.value) || 0
                                    ),
                                  }))
                                }
                                className="sm:col-span-2 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono-tabular"
                                placeholder="Lines"
                                title="Line limit (0 to hide)"
                              />
                            </div>

                            {block.type === 'comprehension' && (
                              <textarea
                                dir={bodyDir}
                                rows={4}
                                value={block.passage || ''}
                                onChange={(e) =>
                                  updateBlockField(section.id, block.id, (b) => ({
                                    ...b,
                                    passage: e.target.value,
                                  }))
                                }
                                placeholder="Comprehension passage text"
                                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                              />
                            )}

                            {block.type === 'centralIdea' && (
                              <textarea
                                dir={bodyDir}
                                rows={3}
                                value={block.modelAnswer || ''}
                                onChange={(e) =>
                                  updateBlockField(section.id, block.id, (b) => ({
                                    ...b,
                                    modelAnswer: e.target.value,
                                  }))
                                }
                                placeholder="Model answer / rubric for Answer Key"
                                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs"
                              />
                            )}

                            {block.subItems.map((item, itemIdx) => (
                              <div
                                key={item.id}
                                className="p-2.5 rounded border border-slate-200 bg-white space-y-1.5"
                              >
                                <div className="flex items-center gap-2">
                                  <span className="font-mono-tabular text-xs font-bold w-6">
                                    {toLowerRoman(itemIdx + 1)}.
                                  </span>
                                  <input
                                    dir={bodyDir}
                                    value={item.prompt}
                                    onChange={(e) =>
                                      updateBlockField(
                                        section.id,
                                        block.id,
                                        (b) => ({
                                          ...b,
                                          subItems: b.subItems.map((si, idx) =>
                                            idx === itemIdx
                                              ? { ...si, prompt: e.target.value }
                                              : si
                                          ),
                                        })
                                      )
                                    }
                                    className="flex-1 rounded border border-slate-300 px-2.5 py-1 text-sm"
                                  />
                                </div>
                                {block.type === 'mcqs' && item.options && (
                                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 ps-8">
                                    {(['A', 'B', 'C', 'D'] as const).map((k) => (
                                      <input
                                        key={k}
                                        dir={bodyDir}
                                        value={item.options?.[k] || ''}
                                        onChange={(e) =>
                                          updateBlockField(
                                            section.id,
                                            block.id,
                                            (b) => ({
                                              ...b,
                                              subItems: b.subItems.map((si, idx) =>
                                                idx === itemIdx
                                                  ? {
                                                      ...si,
                                                      options: {
                                                        ...(si.options || {
                                                          A: '',
                                                          B: '',
                                                          C: '',
                                                          D: '',
                                                        }),
                                                        [k]: e.target.value,
                                                      },
                                                    }
                                                  : si
                                              ),
                                            })
                                          )
                                        }
                                        placeholder={`Option ${k}`}
                                        className="rounded border border-slate-300 px-2 py-1 text-xs"
                                      />
                                    ))}
                                  </div>
                                )}
                                <input
                                  dir={bodyDir}
                                  value={item.answer}
                                  onChange={(e) =>
                                    updateBlockField(
                                      section.id,
                                      block.id,
                                      (b) => ({
                                        ...b,
                                        subItems: b.subItems.map((si, idx) =>
                                          idx === itemIdx
                                            ? {
                                                ...si,
                                                answer: e.target.value,
                                                ...(b.type === 'mcqs'
                                                  ? {
                                                      correctOption: e.target.value
                                                        .trim()
                                                        .toUpperCase() as
                                                        | 'A'
                                                        | 'B'
                                                        | 'C'
                                                        | 'D',
                                                    }
                                                  : {}),
                                              }
                                            : si
                                        ),
                                      })
                                    )
                                  }
                                  placeholder="Answer key"
                                  className="w-full rounded border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs"
                                />
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div>
                            {/* Question Heading Row: Question Number + Prompt + Line Limit + Marks ("5/") */}
                            <div className="flex items-baseline justify-between gap-6">
                              <p className="text-sm sm:text-base font-bold text-slate-950 flex-1">
                                <span className="me-2">{qPrefix}</span>
                                <span className="font-semibold">
                                  {block.headingPrompt}
                                </span>
                                {lineLimitText && (
                                  <span className="font-normal text-slate-800">
                                    {lineLimitText}
                                  </span>
                                )}
                              </p>

                              {/* Opposite-side Marks formatted strictly as "5/" */}
                              <span
                                dir="ltr"
                                className="font-paper-english font-bold text-sm sm:text-base tabular-nums whitespace-nowrap shrink-0 min-w-[38px] text-end"
                              >
                                {block.totalMarks}/
                              </span>
                            </div>

                            {/* Comprehension Passage (if present) */}
                            {block.type === 'comprehension' && block.passage && (
                              <div className="mt-2.5 mb-3 ps-4 sm:ps-6 pe-2 py-2.5 border-s-2 border-slate-400 text-sm sm:text-base text-slate-900">
                                {block.passage}
                              </div>
                            )}

                            {/* Match the Columns Table */}
                            {block.type === 'matchColumns' && block.subItems.length > 0 && (
                              <div className="mt-3 ps-4 sm:ps-8">
                                {(() => {
                                  const colB = getShuffledColumnB(block);
                                  const colALabel = isUrdu
                                    ? 'کالم (الف)'
                                    : isSindhi
                                    ? 'ڪالم (الف)'
                                    : 'Column A';
                                  const colBLabel = isUrdu
                                    ? 'کالم (ب)'
                                    : isSindhi
                                    ? 'ڪالم (ب)'
                                    : 'Column B';
                                  return (
                                    <table className="w-full border-collapse text-xs sm:text-sm">
                                      <thead>
                                        <tr>
                                          <th className="border border-slate-800 px-3 py-1.5 text-start font-bold bg-slate-50 w-1/2">
                                            {colALabel}
                                          </th>
                                          <th className="border border-slate-800 px-3 py-1.5 text-start font-bold bg-slate-50 w-1/2">
                                            {colBLabel}
                                          </th>
                                        </tr>
                                      </thead>
                                      <tbody>
                                        {block.subItems.map((item, itemIdx) => (
                                          <tr key={item.id || itemIdx}>
                                            <td className="border border-slate-800 px-3 py-1.5">
                                              <span
                                                dir="ltr"
                                                className="font-paper-english font-semibold me-2"
                                              >
                                                {toLowerRoman(itemIdx + 1)}.
                                              </span>
                                              {item.prompt}
                                            </td>
                                            <td className="border border-slate-800 px-3 py-1.5">
                                              <span
                                                dir="ltr"
                                                className="font-paper-english font-semibold me-2"
                                              >
                                                ({colB[itemIdx]?.letter})
                                              </span>
                                              {colB[itemIdx]?.text}
                                            </td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  );
                                })()}
                              </div>
                            )}

                            {/* Sub-items with Roman Numerals (i., ii., iii., ...) */}
                            {block.type !== 'matchColumns' && block.subItems.length > 0 && (
                              <ol className="mt-2.5 space-y-2 ps-6 sm:ps-9">
                                {block.subItems.map((item, itemIdx) => (
                                  <li
                                    key={item.id || itemIdx}
                                    className="text-sm sm:text-base text-slate-950"
                                  >
                                    <div className="flex items-baseline justify-between gap-4">
                                      <div className="flex items-baseline gap-2.5 flex-1">
                                        <span
                                          dir="ltr"
                                          className="font-paper-english font-semibold text-sm min-w-[26px] shrink-0"
                                        >
                                          {toLowerRoman(itemIdx + 1)}.
                                        </span>
                                        <div className="flex-1 space-y-1">
                                          <div>{item.prompt}</div>
                                          {item.orPrompt && (
                                            <div className="space-y-1">
                                              <div className="text-xs font-bold uppercase tracking-wider text-slate-700 ps-4">
                                                {isUrdu || isSindhi ? 'یا (OR)' : 'OR'}
                                              </div>
                                              <div>{item.orPrompt}</div>
                                            </div>
                                          )}
                                        </div>
                                      </div>

                                      {block.type === 'trueFalse' && (
                                        <span
                                          dir="ltr"
                                          className="font-paper-english text-xs text-slate-600 shrink-0"
                                        >
                                          [ ________ ]
                                        </span>
                                      )}
                                    </div>

                                    {block.type === 'mcqs' && item.options && (
                                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-1 mt-1 ps-8 text-xs sm:text-sm">
                                        {(['A', 'B', 'C', 'D'] as const).map(
                                          (opt) => (
                                            <div
                                              key={opt}
                                              className="flex items-baseline gap-1.5"
                                            >
                                              <span
                                                dir="ltr"
                                                className="font-paper-english font-semibold"
                                              >
                                                ({opt})
                                              </span>
                                              <span>{item.options?.[opt]}</span>
                                            </div>
                                          )
                                        )}
                                      </div>
                                    )}
                                  </li>
                                ))}
                              </ol>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>

          {/* ANSWER KEY */}
          {showAnswerKey && (
            <section
              dir={bodyDir}
              className={`page-break-before mt-10 pt-6 border-t-2 border-dashed border-slate-400 ${paperFontClass}`}
            >
              <h3 className="text-lg font-bold text-slate-950 mb-5 underline underline-offset-4">
                {labels.answerKeyTitle}
              </h3>

              <div className="space-y-6">
                {sections.map((section) => (
                  <div key={`ak-${section.id}`} className="space-y-4">
                    <h4 className="text-base font-bold text-slate-900">
                      {section.title}
                    </h4>

                    {section.blocks.map((block) => (
                      <div
                        key={`ak-blk-${block.id}`}
                        className="avoid-break space-y-1.5 ps-2"
                      >
                        <div className="font-bold text-sm text-slate-900">
                          {isUrdu
                            ? `سوال نمبر ${block.questionNumber}:`
                            : isSindhi
                            ? `سوال ${block.questionNumber}:`
                            : `Q${block.questionNumber}:`}{' '}
                          {block.headingPrompt}{' '}
                          <span dir="ltr" className="font-mono-tabular">
                            ({block.totalMarks}/)
                          </span>
                        </div>

                        {block.modelAnswer && (
                          <p className="text-sm text-slate-800 ps-4">
                            {block.modelAnswer}
                          </p>
                        )}

                        {block.subItems.length > 0 && (
                          <div className="space-y-1.5 ps-5 text-sm text-slate-800">
                            {block.subItems.map((item, i) => (
                              <div key={item.id || i} className="flex gap-2">
                                <span
                                  dir="ltr"
                                  className="font-paper-english font-semibold min-w-[24px] shrink-0"
                                >
                                  {toLowerRoman(i + 1)}.
                                </span>
                                <div className="space-y-0.5">
                                  {block.type === 'mcqs' ? (
                                    <span>
                                      <strong dir="ltr">
                                        ({item.correctOption || item.answer})
                                      </strong>{' '}
                                      {item.options &&
                                      item.correctOption &&
                                      item.options[item.correctOption]
                                        ? item.options[item.correctOption]
                                        : ''}
                                    </span>
                                  ) : (
                                    <div>
                                      <span>
                                        <strong className="me-1.5">
                                          {item.prompt}
                                        </strong>{' '}
                                        — {item.answer}
                                      </span>
                                      {item.orPrompt && (
                                        <div className="text-slate-700 ps-2">
                                          <strong>OR: {item.orPrompt}</strong> —{' '}
                                          {item.orAnswer || ''}
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </section>
          )}
        </article>
      </div>

      {/* Printable Bubble Answer Sheet Modal */}
      {showBubbleSheet && (
        <BubbleSheetModal
          paper={paperData}
          onClose={() => setShowBubbleSheet(false)}
        />
      )}
    </div>
  );
};
