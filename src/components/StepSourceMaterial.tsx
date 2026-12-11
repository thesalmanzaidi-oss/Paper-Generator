import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  FileText,
  RefreshCw,
  ScanEye,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import type {
  PaperLanguage,
  SubjectCategory,
  SubjectDetectionResult,
  UploadedTextFile,
} from '../types/paper';
import { extractFileEntry } from '../utils/fileExtractor';

interface StepSourceMaterialProps {
  uploadedFiles: UploadedTextFile[];
  pastedText: string;
  combinedSourceText: string;
  totalChars: number;
  totalWords: number;
  detectionResult: SubjectDetectionResult | null;
  isDetecting: boolean;
  detectionError: string;
  isQuickGenerating: boolean;
  generationStatus: string;
  onAddFiles: (files: UploadedTextFile[]) => void;
  onRemoveFile: (id: string) => void;
  onKeepOnlySubjectFiles: (subjectName: string) => void;
  onReadScannedPdfWithVision: (id: string) => void;
  onPastedTextChange: (text: string) => void;
  onReDetect: () => void;
  onUpdateDetection: (patch: Partial<SubjectDetectionResult>) => void;
  onReportError: (msg: string) => void;
  onNext: () => void;
  onQuickGenerate: () => void;
}

const LANGUAGES: PaperLanguage[] = [
  'Urdu',
  'English',
  'Sindhi',
  'Roman Urdu',
  'Other',
];

export const StepSourceMaterial: React.FC<StepSourceMaterialProps> = ({
  uploadedFiles,
  pastedText,
  combinedSourceText,
  totalChars,
  totalWords,
  detectionResult,
  isDetecting,
  detectionError,
  isQuickGenerating,
  generationStatus,
  onAddFiles,
  onRemoveFile,
  onKeepOnlySubjectFiles,
  onReadScannedPdfWithVision,
  onPastedTextChange,
  onReDetect,
  onUpdateDetection,
  onReportError,
  onNext,
  onQuickGenerate,
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const [isParsingFiles, setIsParsingFiles] = useState(false);
  const [expandedPreviews, setExpandedPreviews] = useState<Record<string, boolean>>({});
  const fileInputRef = useRef<HTMLInputElement>(null);

  const toggleExpanded = (id: string) => {
    setExpandedPreviews((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const processFiles = async (fileList: FileList | null) => {
    onReportError('');
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    setIsParsingFiles(true);
    const extractedEntries: UploadedTextFile[] = [];
    const errors: string[] = [];

    for (const file of files) {
      try {
        const entry = await extractFileEntry(file);
        extractedEntries.push(entry);
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : `Could not read "${file.name}". Please check the file and try again.`;
        errors.push(msg);
      }
    }

    setIsParsingFiles(false);

    if (errors.length > 0) {
      onReportError(errors.join(' '));
    }
    if (extractedEntries.length > 0) {
      onAddFiles(extractedEntries);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    void processFiles(e.dataTransfer.files);
  };

  const readyFilesCount = uploadedFiles.filter((f) => f.status === 'ready').length;
  const scannedPendingCount = uploadedFiles.filter(
    (f) => f.status === 'scanned' || f.status === 'extracting_vision'
  ).length;

  const isLowConfidence =
    detectionResult !== null && detectionResult.confidence < 0.7;
  const distinctDetectedSubjects = Array.from(
    new Set(
      (detectionResult?.fileDetections || [])
        .map((fd) => fd.subject.trim())
        .filter(Boolean)
    )
  );

  return (
    <section className="bg-white rounded-xl border border-slate-200 p-5 sm:p-8 space-y-6">
      <div className="space-y-1">
        <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
          Upload Study Material &amp; Auto-Detect Subject
        </h2>
        <p className="text-sm text-slate-600 max-w-2xl">
          Upload <span className="font-medium text-slate-800">.txt</span>,{' '}
          <span className="font-medium text-slate-800">.docx</span> (Word), or{' '}
          <span className="font-medium text-slate-800">.pdf</span> files, or paste chapter text. The agent automatically detects the subject, language, chapters, and best exam pattern.
        </p>
      </div>

      {/* Drag & Drop File Upload */}
      <div
        role="button"
        tabIndex={0}
        onClick={() => !isParsingFiles && fileInputRef.current?.click()}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && !isParsingFiles) {
            e.preventDefault();
            fileInputRef.current?.click();
          }
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`rounded-xl border-2 border-dashed p-6 sm:p-8 text-center cursor-pointer transition-colors ${
          isDragging
            ? 'border-sky-600 bg-sky-50/70'
            : 'border-slate-300 hover:border-sky-500 hover:bg-slate-50'
        } ${isParsingFiles ? 'opacity-70 cursor-wait' : ''}`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".txt,.docx,.pdf,text/plain,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          multiple
          className="hidden"
          onChange={(e) => {
            void processFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <div className="w-11 h-11 rounded-lg bg-sky-50 text-sky-700 flex items-center justify-center mx-auto mb-3 border border-sky-200/70">
          {isParsingFiles ? (
            <span className="w-5 h-5 border-2 border-sky-700 border-t-transparent rounded-full animate-spin" />
          ) : (
            <Upload className="w-5 h-5" />
          )}
        </div>
        <p className="text-sm sm:text-base font-semibold text-slate-900">
          {isParsingFiles
            ? 'Extracting text from selected files...'
            : 'Drop .txt, .docx, or .pdf files here, or click to browse'}
        </p>
        <p className="text-xs text-slate-500 mt-1">
          Select multiple files at once (Word documents, PDFs, and UTF-8 text files up to 25 MB each)
        </p>
      </div>

      {/* Uploaded Files List */}
      {uploadedFiles.length > 0 && (
        <div className="pt-2 border-t border-slate-200 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
            <span className="font-semibold text-slate-800">Uploaded Files</span>
            <span className="tabular-nums">
              {readyFilesCount} ready
              {scannedPendingCount > 0 ? ` · ${scannedPendingCount} awaiting Vision OCR` : ''}
            </span>
          </div>

          <ul className="divide-y divide-slate-200 border border-slate-200 rounded-lg bg-slate-50/40">
            {uploadedFiles.map((file) => {
              const isExpanded = Boolean(expandedPreviews[file.id]);
              const isScanned = file.status === 'scanned';
              const isExtractingVision = file.status === 'extracting_vision';
              const isError = file.status === 'error';

              return (
                <li key={file.id} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <FileText className="w-4 h-4 text-sky-700 shrink-0 mt-1" />
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-sm font-semibold text-slate-900 truncate">
                          {file.name}
                        </p>
                        <p className="text-xs text-slate-500 font-mono-tabular">
                          <span className="font-semibold text-slate-700">
                            {file.fileType}
                          </span>
                          {' · '}
                          {(file.size / 1024).toFixed(1)} KB
                          {file.pageCount
                            ? ` · ${file.pageCount} ${file.pageCount === 1 ? 'page' : 'pages'}`
                            : ''}
                          {file.status === 'ready'
                            ? ` · ${file.content.length.toLocaleString()} characters`
                            : ''}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onRemoveFile(file.id)}
                      className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50 transition-colors shrink-0"
                      aria-label={`Remove ${file.name}`}
                      title={`Remove ${file.name}`}
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {(isScanned || isExtractingVision || isError) && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-start gap-2.5 text-xs sm:text-sm text-amber-900">
                        <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                        <span>
                          {file.statusMessage ||
                            'This PDF appears to be scanned or image-based (no selectable text could be extracted).'}
                        </span>
                      </div>

                      {file.rawFile && (
                        <button
                          type="button"
                          disabled={isExtractingVision}
                          onClick={() => onReadScannedPdfWithVision(file.id)}
                          className="min-h-[40px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
                        >
                          {isExtractingVision ? (
                            <>
                              <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                              <span>Reading with Gemini Vision...</span>
                            </>
                          ) : (
                            <>
                              <ScanEye className="w-4 h-4" />
                              <span>Try Gemini Vision</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  )}

                  {file.status === 'ready' && file.content && (
                    <div className="rounded-lg bg-white border border-slate-200 p-3 space-y-2">
                      <div className="flex items-center justify-between text-xs text-slate-500">
                        <span className="font-medium text-slate-700">
                          Extracted Text Preview
                        </span>
                        {file.content.length > 350 && (
                          <button
                            type="button"
                            onClick={() => toggleExpanded(file.id)}
                            className="inline-flex items-center gap-1 text-sky-700 hover:text-sky-900 font-medium"
                          >
                            <span>{isExpanded ? 'Show less' : 'Expand'}</span>
                            {isExpanded ? (
                              <ChevronUp className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}
                      </div>
                      <pre
                        dir="auto"
                        className={`text-xs text-slate-700 whitespace-pre-wrap font-sans leading-relaxed overflow-y-auto ${
                          isExpanded ? 'max-h-72' : 'max-h-24'
                        }`}
                      >
                        {isExpanded
                          ? file.content.slice(0, 6000)
                          : file.content.slice(0, 600)}
                        {(!isExpanded && file.content.length > 600) ||
                        (isExpanded && file.content.length > 6000)
                          ? '…'
                          : ''}
                      </pre>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Manual Text Paste */}
      <div className="space-y-2">
        <label
          htmlFor="manual-source-text"
          className="block text-sm font-semibold text-slate-800"
        >
          Or Paste Text Manually
        </label>
        <textarea
          id="manual-source-text"
          dir="auto"
          rows={4}
          value={pastedText}
          onChange={(e) => onPastedTextChange(e.target.value)}
          placeholder="Paste textbook chapters, study notes, or Urdu / Sindhi / English passages here..."
          className="w-full rounded-lg border border-slate-300 px-4 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none transition-colors"
        />
      </div>

      {/* AUTO-DETECTED SUBJECT CARD */}
      {(combinedSourceText || isDetecting) && (
        <div className="rounded-xl border border-slate-300 bg-slate-50/70 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                Detected Subject &amp; Blueprint
              </h3>
              <p className="text-xs text-slate-500">
                Review or override any detected field below. The matching pattern loads automatically.
              </p>
            </div>

            {combinedSourceText && (
              <button
                type="button"
                disabled={isDetecting}
                onClick={onReDetect}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${isDetecting ? 'animate-spin' : ''}`}
                />
                <span>{isDetecting ? 'Detecting...' : 'Re-detect'}</span>
              </button>
            )}
          </div>

          {isDetecting && !detectionResult && (
            <div className="flex items-center gap-2.5 text-sm text-sky-800 py-2">
              <span className="w-4 h-4 border-2 border-sky-700 border-t-transparent rounded-full animate-spin" />
              <span>Analyzing first ~3,000 characters of your material...</span>
            </div>
          )}

          {detectionError && (
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-center justify-between gap-2">
              <span>{detectionError}</span>
              <button
                type="button"
                onClick={onReDetect}
                className="font-semibold underline shrink-0"
              >
                Try again
              </button>
            </div>
          )}

          {detectionResult && (
            <div className="space-y-4">
              {/* Confidence / Mixed Subject Warnings */}
              {(isLowConfidence || detectionResult.mixedSubjectsDetected) && (
                <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-950 space-y-2.5 text-xs sm:text-sm">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      {detectionResult.mixedSubjectsDetected && (
                        <p className="font-semibold">
                          Uploaded files appear to belong to different subjects. Please pick one subject to keep, or confirm if you want a combined paper.
                        </p>
                      )}
                      {isLowConfidence && (
                        <p>
                          Detection confidence is low ({Math.round(detectionResult.confidence * 100)}%). Please verify Subject, Language, and Category below before continuing.
                        </p>
                      )}
                    </div>
                  </div>

                  {detectionResult.mixedSubjectsDetected &&
                    distinctDetectedSubjects.length > 1 && (
                      <div className="flex flex-wrap items-center gap-2 ps-6">
                        <span className="text-xs font-medium text-amber-900">
                          Keep files for:
                        </span>
                        {distinctDetectedSubjects.map((subj) => (
                          <button
                            key={subj}
                            type="button"
                            onClick={() => onKeepOnlySubjectFiles(subj)}
                            className="px-3 py-1 rounded-md border border-amber-400 bg-white hover:bg-amber-100 text-xs font-semibold text-amber-950"
                          >
                            Only {subj}
                          </button>
                        ))}
                      </div>
                    )}
                </div>
              )}

              {/* Editable Override Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Subject
                  </label>
                  <input
                    type="text"
                    dir="auto"
                    value={detectionResult.subject}
                    onChange={(e) =>
                      onUpdateDetection({ subject: e.target.value })
                    }
                    className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-slate-900 focus:border-sky-600 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Language / Script
                  </label>
                  <select
                    value={detectionResult.language}
                    onChange={(e) =>
                      onUpdateDetection({
                        language: e.target.value as PaperLanguage,
                      })
                    }
                    className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                  >
                    {LANGUAGES.map((l) => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Subject Category
                  </label>
                  <select
                    value={detectionResult.category}
                    onChange={(e) =>
                      onUpdateDetection({
                        category: e.target.value as SubjectCategory,
                      })
                    }
                    className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                  >
                    <option value="linguistic">
                      Linguistic (Language &amp; Literature)
                    </option>
                    <option value="general">
                      General (Science, Math, S.St, GK...)
                    </option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Class Guess
                  </label>
                  <input
                    type="text"
                    value={detectionResult.classLevelGuess}
                    onChange={(e) =>
                      onUpdateDetection({ classLevelGuess: e.target.value })
                    }
                    placeholder="e.g., VII"
                    className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Detected Chapters / Lessons (comma-separated)
                </label>
                <input
                  type="text"
                  dir="auto"
                  value={detectionResult.chapters.join(', ')}
                  onChange={(e) =>
                    onUpdateDetection({
                      chapters: e.target.value
                        .split(',')
                        .map((s) => s.trim())
                        .filter(Boolean),
                    })
                  }
                  placeholder="Chapter 1, Chapter 2..."
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                />
              </div>

              {/* Clean unboxed detection metadata row */}
              <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-1">
                <span>
                  Content: <strong className="text-slate-900">{detectionResult.contentType}</strong>
                </span>
                <span>·</span>
                <span className="font-mono-tabular">
                  Confidence: <strong className="text-slate-900">{Math.round(detectionResult.confidence * 100)}%</strong>
                </span>
                {detectionResult.reason && (
                  <>
                    <span>·</span>
                    <span>{detectionResult.reason}</span>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Combined Text Summary */}
      {combinedSourceText && (
        <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
          <span className="font-semibold text-slate-800">
            Combined Source Ready for Paper Generation
          </span>
          <span className="font-mono-tabular text-slate-700">
            {totalWords.toLocaleString()} words · {totalChars.toLocaleString()} characters
          </span>
        </div>
      )}

      <div className="pt-4 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-end gap-3">
        <button
          type="button"
          onClick={onQuickGenerate}
          disabled={isParsingFiles || isQuickGenerating || !combinedSourceText.trim()}
          className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg border border-sky-700 text-sky-800 bg-sky-50 hover:bg-sky-100 font-semibold text-sm transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          {isQuickGenerating ? (
            <>
              <span className="w-4 h-4 border-2 border-sky-700 border-t-transparent rounded-full animate-spin" />
              <span>{generationStatus || 'Quick Generating...'}</span>
            </>
          ) : (
            <>
              <Sparkles className="w-4 h-4" />
              <span>Quick Generate Paper</span>
            </>
          )}
        </button>

        <button
          type="button"
          onClick={onNext}
          disabled={isParsingFiles || isQuickGenerating}
          className="min-h-[44px] inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-lg bg-sky-700 hover:bg-sky-800 text-white font-semibold text-sm transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          <span>Confirm &amp; Next: Quick Setup</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </section>
  );
};
