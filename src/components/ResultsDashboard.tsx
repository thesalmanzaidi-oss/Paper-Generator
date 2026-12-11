import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  ClipboardList,
  Download,
  FileSpreadsheet,
  Pencil,
  Printer,
  Trash2,
  UserPlus,
  X,
  XCircle,
} from 'lucide-react';
import { toPng } from 'html-to-image';
import { jsPDF } from 'jspdf';
import {
  PAPER_LABELS,
  roundScore,
  type SavedPaper,
  type StudentPaperResult,
} from '../types/paper';

interface ResultsDashboardProps {
  savedPapers: SavedPaper[];
  selectedPaperId: string | null;
  studentResults: StudentPaperResult[];
  onSelectPaper: (paperId: string) => void;
  onDeleteResult: (resultId: string) => void;
  onEditResult: (result: StudentPaperResult) => void;
  onGoToCheckPapers: () => void;
  onReportError: (msg: string) => void;
}

interface MissedQuestionStat {
  key: string;
  label: string;
  questionText: string;
  accuracyPct: number;
  missedCount: number;
  totalAttempts: number;
}

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export const ResultsDashboard: React.FC<ResultsDashboardProps> = ({
  savedPapers,
  selectedPaperId,
  studentResults,
  onSelectPaper,
  onDeleteResult,
  onEditResult,
  onGoToCheckPapers,
  onReportError,
}) => {
  const [passThreshold, setPassThreshold] = useState<number>(40);
  const [sortBy, setSortBy] = useState<'roll' | 'scoreDesc' | 'name'>('roll');
  const [activeCardResult, setActiveCardResult] = useState<StudentPaperResult | null>(
    null
  );
  const [isExportingClassPdf, setIsExportingClassPdf] = useState(false);
  const [isExportingCardPdf, setIsExportingCardPdf] = useState(false);

  const classReportRef = useRef<HTMLDivElement>(null);
  const resultCardRef = useRef<HTMLDivElement>(null);

  const activeSavedPaper = useMemo(() => {
    if (!savedPapers.length) return null;
    if (selectedPaperId) {
      const found = savedPapers.find((p) => p.id === selectedPaperId);
      if (found) return found;
    }
    return savedPapers[0];
  }, [savedPapers, selectedPaperId]);

  const paperResults = useMemo(() => {
    if (!activeSavedPaper) return [];
    const list = studentResults.filter((r) => r.paperId === activeSavedPaper.id);
    return [...list].sort((a, b) => {
      if (sortBy === 'scoreDesc') {
        return b.totalScore - a.totalScore;
      }
      if (sortBy === 'name') {
        return a.studentName.localeCompare(b.studentName);
      }
      return a.rollNo.localeCompare(b.rollNo, undefined, { numeric: true });
    });
  }, [activeSavedPaper, studentResults, sortBy]);

  const resultCountByPaper = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const r of studentResults) {
      counts[r.paperId] = (counts[r.paperId] || 0) + 1;
    }
    return counts;
  }, [studentResults]);

  const summary = useMemo(() => {
    if (paperResults.length === 0) {
      return {
        count: 0,
        avgScore: 0,
        avgPct: 0,
        highestScore: 0,
        highestName: '',
        lowestScore: 0,
        lowestName: '',
        passedCount: 0,
        passPct: 0,
        maxTotal: activeSavedPaper?.paper.meta.totalMarks || 0,
      };
    }

    const totalSum = paperResults.reduce((s, r) => s + r.totalScore, 0);
    const pctSum = paperResults.reduce((s, r) => s + r.percentage, 0);
    let highest = paperResults[0];
    let lowest = paperResults[0];
    let passedCount = 0;

    for (const r of paperResults) {
      if (r.totalScore > highest.totalScore) highest = r;
      if (r.totalScore < lowest.totalScore) lowest = r;
      if (r.percentage >= passThreshold) passedCount += 1;
    }

    return {
      count: paperResults.length,
      avgScore: roundScore(totalSum / paperResults.length),
      avgPct: Math.round((pctSum / paperResults.length) * 10) / 10,
      highestScore: highest.totalScore,
      highestName: highest.studentName,
      lowestScore: lowest.totalScore,
      lowestName: lowest.studentName,
      passedCount,
      passPct: Math.round((passedCount / paperResults.length) * 1000) / 10,
      maxTotal: paperResults[0].totalMax || activeSavedPaper?.paper.meta.totalMarks || 0,
    };
  }, [paperResults, passThreshold, activeSavedPaper]);

  const mostMissedQuestions = useMemo<MissedQuestionStat[]>(() => {
    if (!activeSavedPaper || paperResults.length === 0) return [];
    const paper = activeSavedPaper.paper;
    const stats: MissedQuestionStat[] = [];

    // MCQs
    paper.objective.mcqs.forEach((mcq, idx) => {
      let missed = 0;
      let total = 0;
      for (const r of paperResults) {
        const entry = r.mcqEntries.find((e) => e.questionIndex === idx);
        if (entry) {
          total += 1;
          if (!entry.isCorrect) missed += 1;
        }
      }
      if (total > 0) {
        const accuracy = Math.round(((total - missed) / total) * 100);
        stats.push({
          key: `mcq-${idx}`,
          label: `MCQ #${idx + 1}`,
          questionText: mcq.question,
          accuracyPct: accuracy,
          missedCount: missed,
          totalAttempts: total,
        });
      }
    });

    // Fill in the blanks
    paper.objective.fillInTheBlanks.forEach((fib, idx) => {
      let missed = 0;
      let total = 0;
      for (const r of paperResults) {
        const entry = r.fibEntries.find((e) => e.questionIndex === idx);
        if (entry) {
          total += 1;
          if (!entry.isCorrect) missed += 1;
        }
      }
      if (total > 0) {
        const accuracy = Math.round(((total - missed) / total) * 100);
        stats.push({
          key: `fib-${idx}`,
          label: `Blank #${idx + 1}`,
          questionText: fib.question,
          accuracyPct: accuracy,
          missedCount: missed,
          totalAttempts: total,
        });
      }
    });

    // True/False
    paper.objective.trueFalse.forEach((tf, idx) => {
      let missed = 0;
      let total = 0;
      for (const r of paperResults) {
        const entry = r.tfEntries.find((e) => e.questionIndex === idx);
        if (entry) {
          total += 1;
          if (!entry.isCorrect) missed += 1;
        }
      }
      if (total > 0) {
        const accuracy = Math.round(((total - missed) / total) * 100);
        stats.push({
          key: `tf-${idx}`,
          label: `True/False #${idx + 1}`,
          questionText: tf.statement,
          accuracyPct: accuracy,
          missedCount: missed,
          totalAttempts: total,
        });
      }
    });

    // Subjective Short & Long
    const subjBuckets: Record<
      string,
      { label: string; questionText: string; earned: number; max: number; lowMarksCount: number; attempts: number }
    > = {};

    for (const r of paperResults) {
      for (const s of r.subjectiveEntries) {
        if (!s.attempted && s.marksObtained === 0) continue;
        if (!subjBuckets[s.questionKey]) {
          subjBuckets[s.questionKey] = {
            label:
              s.section === 'short'
                ? `Short Q(${s.questionIndex + 1})`
                : `Long Q${s.questionIndex + 1}`,
            questionText: s.questionText,
            earned: 0,
            max: 0,
            lowMarksCount: 0,
            attempts: 0,
          };
        }
        subjBuckets[s.questionKey].earned += s.marksObtained;
        subjBuckets[s.questionKey].max += s.maxMarks;
        subjBuckets[s.questionKey].attempts += 1;
        if (s.maxMarks > 0 && s.marksObtained / s.maxMarks < 0.5) {
          subjBuckets[s.questionKey].lowMarksCount += 1;
        }
      }
    }

    for (const [key, b] of Object.entries(subjBuckets)) {
      if (b.attempts > 0 && b.max > 0) {
        const accuracy = Math.round((b.earned / b.max) * 100);
        stats.push({
          key,
          label: b.label,
          questionText: b.questionText,
          accuracyPct: accuracy,
          missedCount: b.lowMarksCount,
          totalAttempts: b.attempts,
        });
      }
    }

    return stats
      .filter((s) => s.accuracyPct < 75 || s.missedCount > 0)
      .sort((a, b) => a.accuracyPct - b.accuracyPct || b.missedCount - a.missedCount)
      .slice(0, 5);
  }, [activeSavedPaper, paperResults]);

  const handleDownloadCsv = () => {
    if (!activeSavedPaper || paperResults.length === 0) return;
    const headers = [
      'Roll No',
      'Student Name',
      'Objective Marks',
      'Objective Max',
      'Subjective Marks',
      'Subjective Max',
      'Total Marks',
      'Max Marks',
      'Percentage (%)',
      'Grade',
      'Result',
      'Checked At',
    ];

    const rows = paperResults.map((r) => [
      r.rollNo,
      r.studentName,
      r.objectiveScore,
      r.objectiveMax,
      r.subjectiveScore,
      r.subjectiveMax,
      r.totalScore,
      r.totalMax,
      r.percentage,
      r.grade,
      r.percentage >= passThreshold ? 'Pass' : 'Fail',
      new Date(r.checkedAt).toLocaleString(),
    ]);

    const csvContent =
      '\uFEFF' +
      [headers, ...rows]
        .map((row) => row.map((cell) => escapeCsvCell(cell)).join(','))
        .join('\r\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const safeSubj = (activeSavedPaper.paper.meta.subject || 'Class').replace(
      /[^a-z0-9]+/gi,
      '_'
    );
    const safeCls = (activeSavedPaper.paper.meta.className || 'Result').replace(
      /[^a-z0-9]+/gi,
      '_'
    );
    link.href = url;
    link.download = `${safeSubj}_${safeCls}_Results.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const exportElementToA4Pdf = async (
    el: HTMLElement | null,
    fileName: string,
    setBusy: (v: boolean) => void
  ) => {
    if (!el) return;
    setBusy(true);
    onReportError('');
    try {
      const dataUrl = await toPng(el, {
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
        img.onerror = () => reject(new Error('Could not generate PDF image.'));
        img.src = dataUrl;
      });

      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4',
      });
      const pageWidth = 210;
      const pageHeight = 297;
      const margin = 10;
      const printableW = pageWidth - margin * 2;
      const printableH = pageHeight - margin * 2;
      const imgH = (img.height * printableW) / img.width;

      let heightLeft = imgH;
      let yOffset = margin;
      pdf.addImage(dataUrl, 'PNG', margin, yOffset, printableW, imgH);
      heightLeft -= printableH;

      while (heightLeft > 1) {
        yOffset -= printableH;
        pdf.addPage();
        pdf.addImage(dataUrl, 'PNG', margin, yOffset, printableW, imgH);
        heightLeft -= printableH;
      }

      pdf.save(fileName);
    } catch {
      onReportError(
        'Direct PDF export hit a browser restriction. Opening Print dialog so you can choose "Save as PDF".'
      );
      window.print();
    } finally {
      setBusy(false);
    }
  };

  if (savedPapers.length === 0) {
    return (
      <section className="bg-white rounded-xl border border-slate-200 p-8 text-center space-y-4">
        <ClipboardList className="w-10 h-10 text-slate-400 mx-auto" />
        <div className="space-y-1 max-w-md mx-auto">
          <h2 className="text-lg font-bold text-slate-900">No Class Results Yet</h2>
          <p className="text-sm text-slate-600">
            Save a generated paper and check student answer sheets under &ldquo;Check
            Papers&rdquo; to view class analytics and export mark sheets.
          </p>
        </div>
        <button
          type="button"
          onClick={onGoToCheckPapers}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-sm font-semibold transition-colors"
        >
          <UserPlus className="w-4 h-4" />
          <span>Go to Check Papers</span>
        </button>
      </section>
    );
  }

  const meta = activeSavedPaper?.paper.meta;
  const isUrduPaper = meta?.language === 'Urdu';
  const labels = PAPER_LABELS[meta?.language || 'English'] || PAPER_LABELS.English;

  return (
    <div className="space-y-5">
      {/* Main Dashboard (hidden when individual Result Card modal is open for printing) */}
      <div className={activeCardResult ? 'no-print space-y-5' : 'space-y-5'}>
        {/* Top Controls Bar */}
        <section className="no-print bg-white rounded-xl border border-slate-200 p-4 sm:p-5 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div className="flex-1 grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label
                htmlFor="results-paper-select"
                className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1"
              >
                Exam Paper
              </label>
              <select
                id="results-paper-select"
                value={activeSavedPaper?.id || ''}
                onChange={(e) => onSelectPaper(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900"
              >
                {savedPapers.map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    {sp.title} ({resultCountByPaper[sp.id] || 0} checked)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="pass-threshold-input"
                className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1"
              >
                Pass Marks (%)
              </label>
              <input
                id="pass-threshold-input"
                type="number"
                min={0}
                max={100}
                value={passThreshold}
                onChange={(e) =>
                  setPassThreshold(
                    Math.min(100, Math.max(0, Number(e.target.value) || 0))
                  )
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono-tabular text-slate-900"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onGoToCheckPapers}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap"
            >
              <UserPlus className="w-4 h-4" />
              <span>Check Student</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadCsv}
              disabled={paperResults.length === 0}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap disabled:opacity-50"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Download Result as Excel (CSV)</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (!activeSavedPaper) return;
                const safeSubj = (
                  activeSavedPaper.paper.meta.subject || 'Class'
                ).replace(/[^a-z0-9]+/gi, '_');
                void exportElementToA4Pdf(
                  classReportRef.current,
                  `${safeSubj}_Class_Results.pdf`,
                  setIsExportingClassPdf
                );
              }}
              disabled={paperResults.length === 0 || isExportingClassPdf}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              <span>
                {isExportingClassPdf
                  ? 'Preparing PDF...'
                  : 'Download Class Result PDF'}
              </span>
            </button>
          </div>
        </section>

        {paperResults.length === 0 ? (
          <section className="bg-white rounded-xl border border-slate-200 p-8 text-center space-y-3">
            <Award className="w-9 h-9 text-slate-400 mx-auto" />
            <h3 className="text-base font-bold text-slate-900">
              No Students Checked for This Paper Yet
            </h3>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              Switch to &ldquo;Check Papers&rdquo; to grade objective and subjective
              sheets for {meta?.subject} ({meta?.className}).
            </p>
            <button
              type="button"
              onClick={onGoToCheckPapers}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-sm font-semibold transition-colors"
            >
              <UserPlus className="w-4 h-4" />
              <span>Check First Student</span>
            </button>
          </section>
        ) : (
          /* Printable / PDF-exportable Class Report Container */
          <div
            ref={classReportRef}
            className="bg-white rounded-xl border border-slate-200 p-5 sm:p-7 space-y-6"
          >
            {/* Header */}
            <header className="border-b border-slate-200 pb-4 flex flex-col sm:flex-row sm:items-end justify-between gap-2">
              <div>
                <h2 className="text-lg sm:text-xl font-bold text-slate-900">
                  {meta?.schoolName} — Class Result Sheet
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
                  {meta?.className} · {meta?.subject} · {meta?.chapters} · Total Marks:{' '}
                  <span className="font-mono-tabular font-semibold">
                    {summary.maxTotal}
                  </span>{' '}
                  · Pass Threshold:{' '}
                  <span className="font-mono-tabular font-semibold">
                    {passThreshold}%
                  </span>
                </p>
              </div>
              <div
                data-export-hide="true"
                className="no-print flex items-center gap-2 text-xs"
              >
                <span className="text-slate-500 font-medium">Sort by:</span>
                <select
                  value={sortBy}
                  onChange={(e) =>
                    setSortBy(e.target.value as 'roll' | 'scoreDesc' | 'name')
                  }
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700"
                >
                  <option value="roll">Roll Number</option>
                  <option value="scoreDesc">Highest Score</option>
                  <option value="name">Student Name</option>
                </select>
              </div>
            </header>

            {/* Class Summary Metrics */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 pb-5 border-b border-slate-200">
              <div>
                <div className="text-xs font-medium text-slate-500">
                  Students Checked
                </div>
                <div className="text-xl font-bold font-mono-tabular text-slate-900 mt-0.5">
                  {summary.count}
                </div>
              </div>

              <div>
                <div className="text-xs font-medium text-slate-500">Class Average</div>
                <div className="text-xl font-bold font-mono-tabular text-slate-900 mt-0.5">
                  {summary.avgScore}{' '}
                  <span className="text-xs font-normal text-slate-500">
                    ({summary.avgPct}%)
                  </span>
                </div>
              </div>

              <div>
                <div className="text-xs font-medium text-slate-500">Highest Score</div>
                <div className="text-xl font-bold font-mono-tabular text-emerald-700 mt-0.5">
                  {summary.highestScore}
                  <span className="text-xs font-normal text-slate-500">
                    /{summary.maxTotal}
                  </span>
                </div>
                <div className="text-[11px] text-slate-500 truncate">
                  {summary.highestName}
                </div>
              </div>

              <div>
                <div className="text-xs font-medium text-slate-500">Lowest Score</div>
                <div className="text-xl font-bold font-mono-tabular text-amber-700 mt-0.5">
                  {summary.lowestScore}
                  <span className="text-xs font-normal text-slate-500">
                    /{summary.maxTotal}
                  </span>
                </div>
                <div className="text-[11px] text-slate-500 truncate">
                  {summary.lowestName}
                </div>
              </div>

              <div>
                <div className="text-xs font-medium text-slate-500">Pass Rate</div>
                <div className="text-xl font-bold font-mono-tabular text-sky-800 mt-0.5">
                  {summary.passPct}%
                </div>
                <div className="text-[11px] text-slate-500 font-mono-tabular">
                  {summary.passedCount} of {summary.count} passed
                </div>
              </div>
            </div>

            {/* Most Missed Questions */}
            {mostMissedQuestions.length > 0 && (
              <div className="space-y-2.5">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-700" />
                  <h3 className="text-sm font-bold text-slate-900">
                    Questions Students Struggled With Most
                  </h3>
                </div>
                <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
                  {mostMissedQuestions.map((stat) => (
                    <div
                      key={stat.key}
                      className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs sm:text-sm"
                    >
                      <div className="min-w-0 flex-1">
                        <span className="font-bold text-slate-900 me-2">
                          {stat.label}
                        </span>
                        <span
                          dir="auto"
                          className={`text-slate-700 ${
                            isUrduPaper ? 'font-urdu-compact' : ''
                          }`}
                        >
                          {stat.questionText}
                        </span>
                      </div>
                      <div className="flex items-center gap-4 shrink-0 font-mono-tabular text-xs">
                        <span className="text-amber-800 font-semibold">
                          {stat.missedCount}/{stat.totalAttempts} low/wrong
                        </span>
                        <span className="text-slate-700 font-bold w-20 text-right">
                          {stat.accuracyPct}% avg
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Whole-Class Results Table */}
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                    <th className="py-2.5 px-3">Roll No</th>
                    <th className="py-2.5 px-3">Student Name</th>
                    <th className="py-2.5 px-3 text-right">Objective</th>
                    <th className="py-2.5 px-3 text-right">Subjective</th>
                    <th className="py-2.5 px-3 text-right">Total</th>
                    <th className="py-2.5 px-3 text-right">%</th>
                    <th className="py-2.5 px-3 text-center">Grade</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th
                      data-export-hide="true"
                      className="no-print py-2.5 px-3 text-right"
                    >
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {paperResults.map((r) => {
                    const passed = r.percentage >= passThreshold;
                    return (
                      <tr key={r.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-3 font-mono-tabular font-semibold text-slate-800">
                          {r.rollNo}
                        </td>
                        <td className="py-2.5 px-3 font-medium text-slate-900">
                          {r.studentName}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-tabular text-slate-700">
                          {r.objectiveMax > 0
                            ? `${r.objectiveScore}/${r.objectiveMax}`
                            : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-tabular text-slate-700">
                          {r.subjectiveMax > 0
                            ? `${r.subjectiveScore}/${r.subjectiveMax}`
                            : '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-tabular font-bold text-slate-900">
                          {r.totalScore}/{r.totalMax}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-tabular font-semibold text-slate-800">
                          {r.percentage}%
                        </td>
                        <td className="py-2.5 px-3 text-center font-bold text-slate-900">
                          {r.grade}
                        </td>
                        <td className="py-2.5 px-3">
                          {passed ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold text-xs">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Pass
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-red-700 font-semibold text-xs">
                              <XCircle className="w-3.5 h-3.5" />
                              Fail
                            </span>
                          )}
                        </td>
                        <td
                          data-export-hide="true"
                          className="no-print py-2 px-3 text-right whitespace-nowrap"
                        >
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setActiveCardResult(r)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 hover:bg-slate-100 text-slate-700 text-xs font-medium"
                              title="Print individual result card"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              <span>Result Card</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onEditResult(r)}
                              className="p-1.5 rounded border border-slate-200 hover:bg-slate-100 text-slate-600 hover:text-sky-700"
                              title="Edit checked paper"
                              aria-label="Edit checked paper"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteResult(r.id)}
                              className="p-1.5 rounded border border-slate-200 hover:bg-red-50 text-slate-500 hover:text-red-700"
                              title="Delete student result"
                              aria-label="Delete student result"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Individual Student Result Card Modal */}
      {activeCardResult && activeSavedPaper && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 flex items-start justify-center overflow-y-auto p-3 sm:p-6 print:static print:bg-white print:p-0"
          role="dialog"
          aria-modal="true"
          aria-label="Individual Student Result Card"
        >
          <div className="w-full max-w-[215mm] space-y-3 print:max-w-full print:space-y-0">
            {/* Modal Toolbar */}
            <div className="no-print bg-white rounded-xl border border-slate-200 p-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Individual Result Card — {activeCardResult.studentName}
                </h3>
                <p className="text-xs text-slate-500">
                  Includes objective & subjective question marks and teacher/AI
                  feedback.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const safeName = (activeCardResult.studentName || 'Student').replace(
                      /[^a-z0-9]+/gi,
                      '_'
                    );
                    void exportElementToA4Pdf(
                      resultCardRef.current,
                      `${safeName}_Result_Card.pdf`,
                      setIsExportingCardPdf
                    );
                  }}
                  disabled={isExportingCardPdf}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold disabled:opacity-50"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{isExportingCardPdf ? 'Preparing...' : 'Download PDF'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-xs font-semibold"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Result Card</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveCardResult(null)}
                  className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
                  aria-label="Close result card"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* A4 Result Card Sheet */}
            <article
              ref={resultCardRef}
              className="paper-sheet bg-white rounded-xl border border-slate-200 p-6 sm:p-9 text-slate-900 space-y-6"
            >
              {/* School Header */}
              <header className="border-b-2 border-slate-900 pb-4 text-center space-y-1">
                <h2 className="text-xl font-bold text-slate-900">
                  {activeSavedPaper.paper.meta.schoolName}
                </h2>
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                  Official Student Assessment Report Card
                </p>
              </header>

              {/* Student & Exam Info */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-lg p-3.5">
                <div>
                  <span className="text-slate-500">Student Name: </span>
                  <span className="font-bold text-slate-900">
                    {activeCardResult.studentName}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">Roll No: </span>
                  <span className="font-bold font-mono-tabular text-slate-900">
                    {activeCardResult.rollNo}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">Class: </span>
                  <span className="font-semibold text-slate-900">
                    {activeSavedPaper.paper.meta.className}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">Subject: </span>
                  <span className="font-semibold text-slate-900">
                    {activeSavedPaper.paper.meta.subject}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">Chapters: </span>
                  <span className="font-semibold text-slate-900">
                    {activeSavedPaper.paper.meta.chapters}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">Date: </span>
                  <span className="font-mono-tabular text-slate-900">
                    {new Date(activeCardResult.checkedAt).toLocaleDateString()}
                  </span>
                </div>
              </div>

              {/* Overall Score Summary */}
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-3 border border-slate-200 rounded-lg p-3.5 text-center">
                <div>
                  <div className="text-[11px] font-semibold uppercase text-slate-500">
                    Objective
                  </div>
                  <div className="text-base font-bold font-mono-tabular text-slate-900 mt-0.5">
                    {activeCardResult.objectiveMax > 0
                      ? `${activeCardResult.objectiveScore}/${activeCardResult.objectiveMax}`
                      : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-semibold uppercase text-slate-500">
                    Subjective
                  </div>
                  <div className="text-base font-bold font-mono-tabular text-slate-900 mt-0.5">
                    {activeCardResult.subjectiveMax > 0
                      ? `${activeCardResult.subjectiveScore}/${activeCardResult.subjectiveMax}`
                      : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-semibold uppercase text-slate-500">
                    Total Score
                  </div>
                  <div className="text-base font-bold font-mono-tabular text-sky-800 mt-0.5">
                    {activeCardResult.totalScore}/{activeCardResult.totalMax}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-semibold uppercase text-slate-500">
                    Percentage
                  </div>
                  <div className="text-base font-bold font-mono-tabular text-slate-900 mt-0.5">
                    {activeCardResult.percentage}%
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-semibold uppercase text-slate-500">
                    Grade
                  </div>
                  <div className="text-base font-bold text-slate-900 mt-0.5">
                    {activeCardResult.grade}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-semibold uppercase text-slate-500">
                    Result
                  </div>
                  <div
                    className={`text-base font-bold mt-0.5 ${
                      activeCardResult.percentage >= passThreshold
                        ? 'text-emerald-700'
                        : 'text-red-700'
                    }`}
                  >
                    {activeCardResult.percentage >= passThreshold ? 'PASS' : 'FAIL'}
                  </div>
                </div>
              </div>

              {/* Objective Section Breakdown */}
              {(activeCardResult.mcqEntries.length > 0 ||
                activeCardResult.fibEntries.length > 0 ||
                activeCardResult.tfEntries.length > 0) && (
                <section className="space-y-3">
                  <h3 className="text-sm font-bold text-slate-900 border-b border-slate-200 pb-1">
                    {labels.sectionA}
                  </h3>

                  {activeCardResult.mcqEntries.length > 0 && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                      {activeCardResult.mcqEntries.map((m) => (
                        <div
                          key={m.questionIndex}
                          className={`px-2.5 py-1.5 rounded border font-mono-tabular flex items-center justify-between ${
                            m.isCorrect
                              ? 'border-emerald-200 bg-emerald-50/50 text-emerald-900'
                              : 'border-red-200 bg-red-50/50 text-red-900'
                          }`}
                        >
                          <span>
                            Q{m.questionIndex + 1}: {m.selectedOption || '—'}
                            {!m.isCorrect ? ` (Key: ${m.correctOption})` : ''}
                          </span>
                          <span className="font-bold">
                            {m.marksObtained}/{m.maxMarks}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {activeCardResult.fibEntries.length > 0 && (
                    <div className="space-y-1 text-xs">
                      <div className="font-semibold text-slate-700">
                        Fill in the Blanks:
                      </div>
                      {activeCardResult.fibEntries.map((f) => (
                        <div
                          key={f.questionIndex}
                          className="flex items-center justify-between gap-2 border-b border-slate-100 py-1"
                        >
                          <span dir="auto">
                            <span className="font-mono-tabular font-semibold me-1">
                              {f.questionIndex + 1}.
                            </span>
                            Student: {f.studentAnswer || '—'} · Key: {f.correctAnswer}
                          </span>
                          <span className="font-mono-tabular font-bold shrink-0">
                            {f.marksObtained}/{f.maxMarks}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {activeCardResult.tfEntries.length > 0 && (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                      {activeCardResult.tfEntries.map((t) => (
                        <div
                          key={t.questionIndex}
                          className="px-2.5 py-1 rounded border border-slate-200 flex items-center justify-between font-mono-tabular"
                        >
                          <span>
                            T/F {t.questionIndex + 1}: {t.selectedAnswer || '—'} (
                            {t.correctAnswer})
                          </span>
                          <span className="font-bold">
                            {t.marksObtained}/{t.maxMarks}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {/* Subjective Section Question-by-Question Marks & Feedback */}
              {activeCardResult.subjectiveEntries.length > 0 && (
                <section className="space-y-3">
                  <h3 className="text-sm font-bold text-slate-900 border-b border-slate-200 pb-1">
                    {labels.sectionB} — Question-by-Question Feedback
                  </h3>
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg">
                    {activeCardResult.subjectiveEntries.map((s) => (
                      <div
                        key={s.questionKey}
                        className="avoid-break p-3 space-y-1 text-xs sm:text-sm"
                      >
                        <div className="flex items-baseline justify-between gap-3">
                          <div
                            dir={isUrduPaper ? 'rtl' : 'ltr'}
                            className={`font-semibold text-slate-900 ${
                              isUrduPaper ? 'font-urdu-compact' : ''
                            }`}
                          >
                            <span className="font-mono-tabular me-1.5">
                              {s.section === 'short'
                                ? `Short (${s.questionIndex + 1})`
                                : `Long Q${s.questionIndex + 1}.`}
                            </span>
                            {s.questionText}
                          </div>
                          <span className="font-mono-tabular font-bold text-slate-900 shrink-0">
                            {s.marksObtained} / {s.maxMarks}
                          </span>
                        </div>
                        <p dir="auto" className="text-xs text-slate-600">
                          <span className="font-semibold text-slate-700">Feedback: </span>
                          {s.reason || (s.attempted ? 'Graded' : 'Not attempted')}
                        </p>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Signatures Footer */}
              <footer className="pt-8 grid grid-cols-2 gap-8 text-xs text-slate-600">
                <div className="border-t border-slate-400 pt-1.5 text-center">
                  Teacher&apos;s Signature
                </div>
                <div className="border-t border-slate-400 pt-1.5 text-center">
                  Principal / Parent Signature
                </div>
              </footer>
            </article>
          </div>
        </div>
      )}
    </div>
  );
};
