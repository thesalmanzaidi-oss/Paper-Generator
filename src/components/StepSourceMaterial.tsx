import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  FileText,
  ScanEye,
  Upload,
  X,
} from 'lucide-react';
import type { UploadedTextFile } from '../types/paper';
import { extractFileEntry } from '../utils/fileExtractor';

interface StepSourceMaterialProps {
  uploadedFiles: UploadedTextFile[];
  pastedText: string;
  combinedSourceText: string;
  totalChars: number;
  totalWords: number;
  onAddFiles: (files: UploadedTextFile[]) => void;
  onRemoveFile: (id: string) => void;
  onReadScannedPdfWithVision: (id: string) => void;
  onPastedTextChange: (text: string) => void;
  onReportError: (msg: string) => void;
  onNext: () => void;
}

export const StepSourceMaterial: React.FC<StepSourceMaterialProps> = ({
  uploadedFiles,
  pastedText,
  combinedSourceText,
  totalChars,
  totalWords,
  onAddFiles,
  onRemoveFile,
  onReadScannedPdfWithVision,
  onPastedTextChange,
  onReportError,
  onNext,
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

  return (
    <section className="bg-white rounded-xl border border-slate-200 p-5 sm:p-8 space-y-6">
      <div className="space-y-1">
        <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
          Upload Study Material or Paste Text
        </h2>
        <p className="text-sm text-slate-600 max-w-2xl">
          Upload one or more <span className="font-medium text-slate-800">.txt</span>,{' '}
          <span className="font-medium text-slate-800">.docx</span> (Word), or{' '}
          <span className="font-medium text-slate-800">.pdf</span> files (even mixed together), or paste notes manually.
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
        className={`rounded-xl border-2 border-dashed p-6 sm:p-9 text-center cursor-pointer transition-colors ${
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

      {/* Uploaded Files List with Per-File Type, Preview & Remove (X) */}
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
                  {/* File Header Row */}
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
                          {file.pageCount ? ` · ${file.pageCount} ${file.pageCount === 1 ? 'page' : 'pages'}` : ''}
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

                  {/* Scanned / Image-Based PDF Prompt */}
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

                  {/* Per-File Extracted Text Preview */}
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
          rows={5}
          value={pastedText}
          onChange={(e) => onPastedTextChange(e.target.value)}
          placeholder="Paste textbook chapters, study notes, or Urdu/English passages here..."
          className="w-full rounded-lg border border-slate-300 px-4 py-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:outline-none transition-colors"
        />
      </div>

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

      <div className="pt-4 border-t border-slate-200 flex justify-end">
        <button
          type="button"
          onClick={onNext}
          disabled={isParsingFiles}
          className="min-h-[44px] inline-flex items-center gap-2 px-6 py-2.5 rounded-lg bg-sky-700 hover:bg-sky-800 text-white font-semibold text-sm transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          <span>Next: Paper Details</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </section>
  );
};
