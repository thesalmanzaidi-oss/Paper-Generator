import React, { useRef, useState } from 'react';
import { Download, Printer, X } from 'lucide-react';
import { toPng } from 'html-to-image';
import { jsPDF } from 'jspdf';
import { PAPER_LABELS, type PaperData } from '../types/paper';

interface BubbleSheetModalProps {
  paper: PaperData;
  onClose: () => void;
}

export const BubbleSheetModal: React.FC<BubbleSheetModalProps> = ({
  paper,
  onClose,
}) => {
  const sheetRef = useRef<HTMLDivElement>(null);
  const [isExporting, setIsExporting] = useState(false);

  const mcqs = paper.objective.mcqs;
  const tfItems = paper.objective.trueFalse;
  const fibItems = paper.objective.fillInTheBlanks;

  const lang = paper.meta.language;
  const isUrdu = lang === 'Urdu';
  const labels = PAPER_LABELS[lang] || PAPER_LABELS.English;

  const handlePrint = () => {
    window.print();
  };

  const handleDownloadPdf = async () => {
    if (!sheetRef.current) return;
    setIsExporting(true);
    try {
      const dataUrl = await toPng(sheetRef.current, {
        pixelRatio: 2,
        backgroundColor: '#ffffff',
      });
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Failed to render bubble sheet'));
        img.src = dataUrl;
      });
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const margin = 10;
      const printableW = 190;
      const printableH = 277;
      const imgH = (img.height * printableW) / img.width;

      let left = imgH;
      let y = margin;
      pdf.addImage(dataUrl, 'PNG', margin, y, printableW, imgH);
      left -= printableH;
      while (left > 1) {
        y -= printableH;
        pdf.addPage();
        pdf.addImage(dataUrl, 'PNG', margin, y, printableW, imgH);
        left -= printableH;
      }

      const safeSubject = (paper.meta.subject || 'Exam').replace(/[^a-z0-9]+/gi, '_');
      pdf.save(`${safeSubject}_Bubble_Answer_Sheet.pdf`);
    } catch {
      window.print();
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 overflow-y-auto p-3 sm:p-6 print:static print:bg-white print:p-0 print:overflow-visible">
      <div className="max-w-4xl mx-auto space-y-4 print:max-w-none print:space-y-0">
        {/* Modal Action Bar (hidden when printing) */}
        <div className="no-print bg-white rounded-xl border border-slate-200 p-3.5 sm:px-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
              Printable Objective Bubble Answer Sheet
            </h3>
            <p className="text-xs text-slate-500">
              Print and distribute to students, then scan or photograph filled sheets in Check Papers.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleDownloadPdf()}
              disabled={isExporting}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              <span>{isExporting ? 'Saving PDF...' : 'Download PDF'}</span>
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap"
            >
              <Printer className="w-4 h-4" />
              <span>Print Sheet</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-100"
              aria-label="Close bubble sheet preview"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable A4 Sheet */}
        <div
          ref={sheetRef}
          dir={isUrdu ? 'rtl' : 'ltr'}
          className="paper-sheet bg-white rounded-xl border border-slate-200 p-6 sm:p-10 text-slate-900 print:border-none print:rounded-none print:p-0"
        >
          {/* Sheet Header */}
          <div className="border-b-2 border-slate-900 pb-4 mb-5">
            <h2
              className={`text-center text-lg sm:text-xl font-bold tracking-tight uppercase ${
                isUrdu ? 'font-urdu text-2xl' : ''
              }`}
            >
              {paper.meta.schoolName}
            </h2>
            <p className="text-center text-xs sm:text-sm font-semibold text-slate-700 mt-1">
              Objective OMR Answer Sheet · {paper.meta.subject} ({paper.meta.className})
            </p>

            {/* Student Identification Box */}
            <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-4 border border-slate-800 rounded p-3 text-xs sm:text-sm">
              <div className="sm:col-span-1">
                <span className="font-bold">{labels.rollNo}</span>
                <div className="mt-3 border-b border-slate-700 h-4" />
              </div>
              <div className="sm:col-span-1">
                <span className="font-bold">{labels.studentName}</span>
                <div className="mt-3 border-b border-slate-700 h-4" />
              </div>
              <div className="sm:col-span-1">
                <span className="font-bold">{labels.dateLabel}</span>
                <div className="mt-3 border-b border-slate-700 h-4" />
              </div>
            </div>

            <p className="mt-2.5 text-xs text-slate-600 text-center">
              Instructions: Completely fill or darken only ONE circle (A, B, C, or D) per question using a blue or black pen.
            </p>
          </div>

          {/* MCQ Bubbles Grid */}
          {mcqs.length > 0 && (
            <div className="mb-6" dir="ltr">
              <h3 className="text-sm font-bold text-slate-900 border-b border-slate-300 pb-1.5 mb-4">
                Part 1: Multiple Choice Questions (1 – {mcqs.length})
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-x-6 gap-y-2.5">
                {mcqs.map((_, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between border-b border-slate-200 pb-1.5 px-1"
                  >
                    <span className="font-mono-tabular text-xs font-bold text-slate-800 w-7">
                      {idx + 1}.
                    </span>
                    <div className="flex items-center gap-3">
                      {(['A', 'B', 'C', 'D'] as const).map((opt) => (
                        <span
                          key={opt}
                          className="w-6 h-6 rounded-full border-[1.5px] border-slate-800 flex items-center justify-center text-[11px] font-bold text-slate-800"
                        >
                          {opt}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* True / False Bubbles (if present) */}
          {tfItems.length > 0 && (
            <div className="mb-6" dir="ltr">
              <h3 className="text-sm font-bold text-slate-900 border-b border-slate-300 pb-1.5 mb-3">
                Part 2: True / False (1 – {tfItems.length})
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-2.5">
                {tfItems.map((_, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between border-b border-slate-200 pb-1.5 px-1"
                  >
                    <span className="font-mono-tabular text-xs font-bold text-slate-800 w-7">
                      {idx + 1}.
                    </span>
                    <div className="flex items-center gap-2.5">
                      <span className="px-2.5 h-6 rounded-full border-[1.5px] border-slate-800 flex items-center justify-center text-[11px] font-bold">
                        {isUrdu ? 'صحیح' : 'True'}
                      </span>
                      <span className="px-2.5 h-6 rounded-full border-[1.5px] border-slate-800 flex items-center justify-center text-[11px] font-bold">
                        {isUrdu ? 'غلط' : 'False'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Fill in the Blanks Lines (if present) */}
          {fibItems.length > 0 && (
            <div>
              <h3 className="text-sm font-bold text-slate-900 border-b border-slate-300 pb-1.5 mb-3">
                {isUrdu
                  ? `حصہ سوم: خالی جگہ کے جوابات (1 – ${fibItems.length})`
                  : `Part 3: Fill in the Blanks Answers (1 – ${fibItems.length})`}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
                {fibItems.map((_, idx) => (
                  <div key={idx} className="flex items-end gap-2">
                    <span className="font-mono-tabular text-xs font-bold text-slate-800">
                      {idx + 1}.
                    </span>
                    <div className="flex-1 border-b border-slate-700 h-5" />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
