import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  CheckCircle2,
  ClipboardPaste,
  FileCheck2,
  Grid3X3,
  Printer,
  RefreshCw,
  Save,
  ScanEye,
  Trash2,
  Upload,
  UserPlus,
  X,
  XCircle,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  calculateMarksBreakdown,
  computeLetterGrade,
  computeSubjectiveTotals,
  roundScore,
  type FibCheckEntry,
  type McqCheckEntry,
  type PaperData,
  type SavedPaper,
  type SheetPageImage,
  type StudentPaperResult,
  type SubjectiveGradeEntry,
  type TfCheckEntry,
} from '../types/paper';
import { convertSheetFilesToImages } from '../utils/fileExtractor';
import {
  gradeSubjectiveSheetsWithVision,
  readObjectiveSheetWithVision,
  recheckSingleSubjectiveAnswer,
} from '../services/geminiService';
import { BubbleSheetModal } from './BubbleSheetModal';

interface CheckPapersWorkspaceProps {
  savedPapers: SavedPaper[];
  selectedPaperId: string | null;
  editingResult: StudentPaperResult | null;
  onSelectPaper: (paperId: string) => void;
  onDeleteSavedPaper: (paperId: string) => void;
  onSaveStudentResult: (result: StudentPaperResult) => Promise<void>;
  onClearEditingResult: () => void;
  onGoToGenerate: () => void;
  onGoToResults: (paperId: string) => void;
  onReportError: (msg: string, retryFn?: () => void) => void;
}

type ObjectiveInputMode = 'grid' | 'photo' | 'paste';

function normalizeTextAnswer(val: string): string {
  return val
    .trim()
    .toLowerCase()
    .replace(/[\s]+/g, ' ')
    .replace(/[.,;:!?'"`]/g, '');
}

function parsePastedObjectiveAnswers(
  raw: string,
  mcqCount: number
): Record<number, string> {
  const map: Record<number, string> = {};
  const cleaned = raw.trim();
  if (!cleaned) return map;

  // Match explicit numbered pairs: "1-A", "1: A", "1. A", "Q1 B", "1 A"
  const pairRegex = /(?:q\s*)?(\d+)\s*[-:.)\s]\s*([a-dA-D])\b/g;
  let match: RegExpExecArray | null;
  let matchedExplicit = false;

  while ((match = pairRegex.exec(cleaned)) !== null) {
    const qNum = Number(match[1]);
    const opt = match[2].toUpperCase();
    if (qNum >= 1 && qNum <= mcqCount && ['A', 'B', 'C', 'D'].includes(opt)) {
      map[qNum - 1] = opt;
      matchedExplicit = true;
    }
  }

  // Fallback: sequential letters like "A, C, B, D" or "ACBD"
  if (!matchedExplicit) {
    const tokens = cleaned
      .split(/[\s,;|/]+/)
      .map((t) => t.trim().toUpperCase())
      .filter((t) => ['A', 'B', 'C', 'D'].includes(t));
    tokens.forEach((opt, idx) => {
      if (idx < mcqCount) {
        map[idx] = opt;
      }
    });
  }

  return map;
}

function buildInitialSubjectiveEntries(paper: PaperData): SubjectiveGradeEntry[] {
  return [
    ...paper.subjective.shortQuestions.map((sq, idx) => ({
      questionKey: `short-${idx}`,
      section: 'short' as const,
      questionIndex: idx,
      questionText: sq.question,
      answerKey: sq.answer,
      extractedAnswer: '',
      attempted: false,
      marksObtained: 0,
      maxMarks: Number(sq.marks) || Number(paper.meta.shortMarks),
      reason: '',
      confidence: 'high' as const,
      pageIndex: 1,
    })),
    ...paper.subjective.longQuestions.map((lq, idx) => ({
      questionKey: `long-${idx}`,
      section: 'long' as const,
      questionIndex: idx,
      questionText: lq.question,
      answerKey: lq.answer,
      extractedAnswer: '',
      attempted: false,
      marksObtained: 0,
      maxMarks: Number(lq.marks) || Number(paper.meta.longMarks),
      reason: '',
      confidence: 'high' as const,
      pageIndex: 1,
    })),
  ];
}

export const CheckPapersWorkspace: React.FC<CheckPapersWorkspaceProps> = ({
  savedPapers,
  selectedPaperId,
  editingResult,
  onSelectPaper,
  onDeleteSavedPaper,
  onSaveStudentResult,
  onClearEditingResult,
  onGoToGenerate,
  onGoToResults,
  onReportError,
}) => {
  const activeSaved = useMemo(
    () => savedPapers.find((p) => p.id === selectedPaperId) || savedPapers[0] || null,
    [savedPapers, selectedPaperId]
  );

  const paper = activeSaved?.paper || null;
  const breakdown = useMemo(
    () => (paper ? calculateMarksBreakdown(paper.meta) : null),
    [paper]
  );

  const hasObjective = Boolean(
    paper &&
      (paper.objective.mcqs.length > 0 ||
        paper.objective.trueFalse.length > 0 ||
        paper.objective.fillInTheBlanks.length > 0)
  );
  const hasSubjective = Boolean(
    paper &&
      (paper.subjective.shortQuestions.length > 0 ||
        paper.subjective.longQuestions.length > 0)
  );

  // Student identity
  const [studentName, setStudentName] = useState(editingResult?.studentName || '');
  const [rollNo, setRollNo] = useState(editingResult?.rollNo || '');
  const rollInputRef = useRef<HTMLInputElement>(null);

  // Objective state
  const [objMode, setObjMode] = useState<ObjectiveInputMode>('grid');
  const [mcqSelected, setMcqSelected] = useState<Record<number, string>>(() => {
    const map: Record<number, string> = {};
    editingResult?.mcqEntries.forEach((e) => {
      map[e.questionIndex] = e.selectedOption;
    });
    return map;
  });
  const [mcqConfidence, setMcqConfidence] = useState<Record<number, 'high' | 'low'>>({});
  const [tfSelected, setTfSelected] = useState<Record<number, string>>(() => {
    const map: Record<number, string> = {};
    editingResult?.tfEntries.forEach((e) => {
      map[e.questionIndex] = e.selectedAnswer;
    });
    return map;
  });
  const [fibWritten, setFibWritten] = useState<Record<number, string>>(() => {
    const map: Record<number, string> = {};
    editingResult?.fibEntries.forEach((e) => {
      map[e.questionIndex] = e.studentAnswer;
    });
    return map;
  });
  const [fibOverrides, setFibOverrides] = useState<Record<number, boolean>>(() => {
    const map: Record<number, boolean> = {};
    editingResult?.fibEntries.forEach((e) => {
      map[e.questionIndex] = e.isCorrect;
    });
    return map;
  });
  const [pasteInput, setPasteInput] = useState('');
  const [objGraded, setObjGraded] = useState<boolean>(Boolean(editingResult));
  const [objPhotoPages, setObjPhotoPages] = useState<SheetPageImage[]>([]);
  const [isReadingObjPhoto, setIsReadingObjPhoto] = useState(false);
  const [objNeedsConfirmation, setObjNeedsConfirmation] = useState(false);

  // Subjective state
  const [subjPages, setSubjPages] = useState<SheetPageImage[]>(
    editingResult?.subjectivePages || []
  );
  const [subjEntries, setSubjEntries] = useState<SubjectiveGradeEntry[]>(() =>
    editingResult?.subjectiveEntries || (paper ? buildInitialSubjectiveEntries(paper) : [])
  );
  const [isGradingSubj, setIsGradingSubj] = useState(false);
  const [subjProgress, setSubjProgress] = useState('');
  const [subjGraded, setSubjGraded] = useState<boolean>(
    Boolean(editingResult && editingResult.subjectiveEntries.length > 0)
  );
  const [activeReviewPage, setActiveReviewPage] = useState(1);
  const [zoomViewer, setZoomViewer] = useState(false);
  const [flaggedFirst, setFlaggedFirst] = useState(false);
  const [recheckingKey, setRecheckingKey] = useState<string | null>(null);

  // Modals / Toast
  const [showBubbleModal, setShowBubbleModal] = useState(false);
  const [saveNotice, setSaveNotice] = useState('');
  const [isSavingResult, setIsSavingResult] = useState(false);

  const objFileRef = useRef<HTMLInputElement>(null);
  const subjFileRef = useRef<HTMLInputElement>(null);

  // Sync when paper changes or editingResult loads
  const lastPaperIdRef = useRef<string | null>(activeSaved?.id || null);
  if (paper && activeSaved && lastPaperIdRef.current !== activeSaved.id && !editingResult) {
    lastPaperIdRef.current = activeSaved.id;
  }

  const resetForNextStudent = (keepPaper = true) => {
    setStudentName('');
    setRollNo('');
    setMcqSelected({});
    setMcqConfidence({});
    setTfSelected({});
    setFibWritten({});
    setFibOverrides({});
    setPasteInput('');
    setObjGraded(false);
    setObjPhotoPages([]);
    setObjNeedsConfirmation(false);
    setSubjPages([]);
    setSubjEntries(paper && keepPaper ? buildInitialSubjectiveEntries(paper) : []);
    setSubjGraded(false);
    setActiveReviewPage(1);
    setFlaggedFirst(false);
    onClearEditingResult();
    setTimeout(() => rollInputRef.current?.focus(), 60);
  };

  // Compute Objective Entries & Score
  const objectiveEvaluation = useMemo(() => {
    if (!paper) {
      return {
        mcqEntries: [] as McqCheckEntry[],
        tfEntries: [] as TfCheckEntry[],
        fibEntries: [] as FibCheckEntry[],
        score: 0,
        max: 0,
      };
    }

    const mcqMarksEach = Number(paper.meta.mcqMarks) || 0;
    const tfMarksEach = Number(paper.meta.tfMarks) || 0;
    const fibMarksEach = Number(paper.meta.fibMarks) || 0;

    const mcqEntries: McqCheckEntry[] = paper.objective.mcqs.map((m, idx) => {
      const selected = (mcqSelected[idx] || '').trim().toUpperCase();
      const isCorrect = selected !== '' && selected === m.correctOption;
      return {
        questionIndex: idx,
        selectedOption: selected,
        correctOption: m.correctOption,
        isCorrect,
        marksObtained: isCorrect ? mcqMarksEach : 0,
        maxMarks: mcqMarksEach,
        confidence: mcqConfidence[idx],
      };
    });

    const tfEntries: TfCheckEntry[] = paper.objective.trueFalse.map((t, idx) => {
      const selected = (tfSelected[idx] || '').trim();
      const isCorrect =
        selected !== '' &&
        normalizeTextAnswer(selected) === normalizeTextAnswer(t.answer);
      return {
        questionIndex: idx,
        selectedAnswer: selected,
        correctAnswer: t.answer,
        isCorrect,
        marksObtained: isCorrect ? tfMarksEach : 0,
        maxMarks: tfMarksEach,
      };
    });

    const fibEntries: FibCheckEntry[] = paper.objective.fillInTheBlanks.map((f, idx) => {
      const written = (fibWritten[idx] || '').trim();
      const autoMatch =
        written !== '' &&
        normalizeTextAnswer(written) === normalizeTextAnswer(f.answer);
      const isCorrect =
        fibOverrides[idx] !== undefined ? fibOverrides[idx] : autoMatch;
      return {
        questionIndex: idx,
        studentAnswer: written,
        correctAnswer: f.answer,
        isCorrect,
        marksObtained: isCorrect ? fibMarksEach : 0,
        maxMarks: fibMarksEach,
      };
    });

    const score = roundScore(
      mcqEntries.reduce((s, e) => s + e.marksObtained, 0) +
        tfEntries.reduce((s, e) => s + e.marksObtained, 0) +
        fibEntries.reduce((s, e) => s + e.marksObtained, 0)
    );
    const max = roundScore(
      mcqEntries.length * mcqMarksEach +
        tfEntries.length * tfMarksEach +
        fibEntries.length * fibMarksEach
    );

    return { mcqEntries, tfEntries, fibEntries, score, max };
  }, [paper, mcqSelected, mcqConfidence, tfSelected, fibWritten, fibOverrides]);

  // Compute Subjective Score
  const subjectiveTotals = useMemo(() => {
    if (!paper) {
      return {
        shortScore: 0,
        longScore: 0,
        totalSubjective: 0,
        shortAttemptedCount: 0,
        longAttemptedCount: 0,
      };
    }
    return computeSubjectiveTotals(subjEntries, paper.meta);
  }, [paper, subjEntries]);

  const objectiveMax = breakdown?.objectiveSum || 0;
  const subjectiveMax = breakdown?.subjectiveSum || 0;
  const totalMax = Number(paper?.meta.totalMarks) || objectiveMax + subjectiveMax;

  const finalObjectiveScore = hasObjective ? objectiveEvaluation.score : 0;
  const finalSubjectiveScore = hasSubjective ? subjectiveTotals.totalSubjective : 0;
  const totalScore = roundScore(finalObjectiveScore + finalSubjectiveScore);
  const percentage = totalMax > 0 ? roundScore((totalScore / totalMax) * 100) : 0;
  const grade = computeLetterGrade(percentage);

  const flaggedEntries = useMemo(
    () => subjEntries.filter((e) => e.confidence === 'low'),
    [subjEntries]
  );

  const orderedSubjEntries = useMemo(() => {
    if (!flaggedFirst) return subjEntries;
    return [...subjEntries].sort((a, b) => {
      if (a.confidence === 'low' && b.confidence !== 'low') return -1;
      if (a.confidence !== 'low' && b.confidence === 'low') return 1;
      return 0;
    });
  }, [subjEntries, flaggedFirst]);

  // Handlers: Objective Photo Upload & Vision
  const handleObjPhotoSelect = async (files: FileList | null) => {
    if (!files || files.length === 0 || !paper) return;
    onReportError('');
    try {
      const pages = await convertSheetFilesToImages(files);
      setObjPhotoPages(pages);
      await runObjVisionRead(pages);
    } catch (err) {
      onReportError(err instanceof Error ? err.message : 'Could not read image file.');
    }
  };

  const runObjVisionRead = async (pagesToRead = objPhotoPages) => {
    if (!paper || pagesToRead.length === 0) return;
    onReportError('');
    setIsReadingObjPhoto(true);
    try {
      const res = await readObjectiveSheetWithVision(pagesToRead, paper);
      if (res.studentName && !studentName.trim()) setStudentName(res.studentName);
      if (res.rollNo && !rollNo.trim()) setRollNo(res.rollNo);

      const nextMcq: Record<number, string> = {};
      const nextConf: Record<number, 'high' | 'low'> = {};
      res.mcqAnswers.forEach((item) => {
        const idx = item.questionNumber - 1;
        if (idx >= 0 && idx < paper.objective.mcqs.length) {
          nextMcq[idx] = item.selectedOption;
          nextConf[idx] = item.confidence;
        }
      });
      setMcqSelected(nextMcq);
      setMcqConfidence(nextConf);

      const nextTf: Record<number, string> = {};
      res.tfAnswers.forEach((item) => {
        const idx = item.questionNumber - 1;
        if (idx >= 0 && idx < paper.objective.trueFalse.length) {
          nextTf[idx] = item.selectedAnswer;
        }
      });
      setTfSelected(nextTf);

      const nextFib: Record<number, string> = {};
      res.fibAnswers.forEach((item) => {
        const idx = item.questionNumber - 1;
        if (idx >= 0 && idx < paper.objective.fillInTheBlanks.length) {
          nextFib[idx] = item.writtenAnswer;
        }
      });
      setFibWritten(nextFib);
      setFibOverrides({});
      setObjNeedsConfirmation(true);
      setObjGraded(false);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Could not read the answer sheet image.';
      onReportError(msg, () => void runObjVisionRead(pagesToRead));
    } finally {
      setIsReadingObjPhoto(false);
    }
  };

  const handleApplyPastedAnswers = () => {
    if (!paper) return;
    const parsed = parsePastedObjectiveAnswers(
      pasteInput,
      paper.objective.mcqs.length
    );
    if (Object.keys(parsed).length === 0) {
      onReportError(
        'No valid answers found. Try a format like "1-A, 2-C, 3-B" or "A, C, B".'
      );
      return;
    }
    onReportError('');
    setMcqSelected((prev) => ({ ...prev, ...parsed }));
    setMcqConfidence({});
    setObjNeedsConfirmation(true);
    setObjGraded(false);
  };

  // Handlers: Subjective Upload & Vision Grading
  const handleSubjFilesSelect = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    onReportError('');
    try {
      const newPages = await convertSheetFilesToImages(files);
      setSubjPages((prev) => [...prev, ...newPages]);
    } catch (err) {
      onReportError(err instanceof Error ? err.message : 'Could not load answer sheets.');
    }
  };

  const runSubjectiveGrading = async () => {
    if (!paper || subjPages.length === 0) {
      onReportError('Please upload at least one photo or PDF of the student answer sheet.');
      return;
    }
    onReportError('');
    setIsGradingSubj(true);
    setSubjProgress('Starting Gemini Vision grading...');

    try {
      const res = await gradeSubjectiveSheetsWithVision(
        subjPages,
        paper,
        (msg) => setSubjProgress(msg)
      );
      if (res.detectedName && !studentName.trim()) setStudentName(res.detectedName);
      if (res.detectedRollNo && !rollNo.trim()) setRollNo(res.detectedRollNo);
      setSubjEntries(res.entries);
      setSubjGraded(true);
      setActiveReviewPage(1);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Could not grade subjective answers.';
      onReportError(msg, () => void runSubjectiveGrading());
    } finally {
      setIsGradingSubj(false);
      setSubjProgress('');
    }
  };

  const handleRecheckSingle = async (questionKey: string) => {
    if (!paper) return;
    const entry = subjEntries.find((e) => e.questionKey === questionKey);
    if (!entry) return;

    onReportError('');
    setRecheckingKey(questionKey);
    try {
      const updated = await recheckSingleSubjectiveAnswer(subjPages, paper, entry);
      setSubjEntries((prev) =>
        prev.map((e) => (e.questionKey === questionKey ? updated : e))
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Could not re-check that answer.';
      onReportError(msg, () => void handleRecheckSingle(questionKey));
    } finally {
      setRecheckingKey(null);
    }
  };

  const updateSubjEntry = (
    questionKey: string,
    patch: Partial<SubjectiveGradeEntry>
  ) => {
    setSubjEntries((prev) =>
      prev.map((e) => {
        if (e.questionKey !== questionKey) return e;
        const next = { ...e, ...patch };
        if (patch.marksObtained !== undefined) {
          next.marksObtained = roundScore(
            Math.min(Math.max(0, Number(patch.marksObtained) || 0), e.maxMarks)
          );
          if (next.marksObtained > 0) next.attempted = true;
        }
        if (patch.extractedAnswer !== undefined) {
          next.attempted = patch.extractedAnswer.trim().length > 0 || next.marksObtained > 0;
        }
        return next;
      })
    );
  };

  // Save Result
  const handleSaveResult = async (andNextStudent: boolean) => {
    if (!activeSaved || !paper) return;
    if (!rollNo.trim() || !studentName.trim()) {
      onReportError('Please enter both Student Roll Number and Student Name before saving.');
      rollInputRef.current?.focus();
      return;
    }

    onReportError('');
    setIsSavingResult(true);

    try {
      const record: StudentPaperResult = {
        id: editingResult?.id || `res-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        paperId: activeSaved.id,
        studentName: studentName.trim(),
        rollNo: rollNo.trim(),
        checkedAt: new Date().toISOString(),
        objectiveScore: finalObjectiveScore,
        objectiveMax,
        subjectiveScore: finalSubjectiveScore,
        subjectiveMax,
        totalScore,
        totalMax,
        percentage,
        grade,
        mcqEntries: objectiveEvaluation.mcqEntries,
        fibEntries: objectiveEvaluation.fibEntries,
        tfEntries: objectiveEvaluation.tfEntries,
        subjectiveEntries: subjEntries,
        subjectivePages: subjPages,
      };

      await onSaveStudentResult(record);
      setSaveNotice(`Saved result for ${record.studentName} (Roll ${record.rollNo}).`);
      setTimeout(() => setSaveNotice(''), 4000);

      if (andNextStudent) {
        resetForNextStudent(true);
      }
    } catch {
      onReportError('Could not save student result. Please try again.');
    } finally {
      setIsSavingResult(false);
    }
  };

  // Empty state when no paper is saved yet
  if (savedPapers.length === 0 || !paper || !activeSaved) {
    return (
      <section className="bg-white rounded-xl border border-slate-200 p-8 sm:p-12 text-center space-y-4">
        <div className="w-12 h-12 rounded-xl bg-sky-50 text-sky-700 flex items-center justify-center mx-auto border border-sky-200/70">
          <FileCheck2 className="w-6 h-6" />
        </div>
        <h2 className="text-xl font-bold text-slate-900">No Saved Papers Yet</h2>
        <p className="text-sm text-slate-600 max-w-md mx-auto">
          Generate an exam paper first and click <strong>"Save for Checking"</strong> to store its answer key and marking scheme for grading student papers.
        </p>
        <div className="pt-2">
          <button
            type="button"
            onClick={onGoToGenerate}
            className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-sm font-semibold transition-colors"
          >
            <span>Go to Generate Paper</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      <div className={showBubbleModal ? 'no-print space-y-6' : 'space-y-6'}>
        {/* Saved Papers Selector & Metadata Bar */}
        <section className="bg-white rounded-xl border border-slate-200 p-4 sm:p-6 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1 flex-1 min-w-0">
              <label
                htmlFor="saved-paper-select"
                className="block text-xs font-semibold text-slate-500"
              >
                Saved Papers ({savedPapers.length})
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  id="saved-paper-select"
                  value={activeSaved.id}
                  onChange={(e) => {
                    onSelectPaper(e.target.value);
                    const nextSaved = savedPapers.find((p) => p.id === e.target.value);
                    if (nextSaved) {
                      setSubjEntries(buildInitialSubjectiveEntries(nextSaved.paper));
                    }
                    resetForNextStudent(false);
                  }}
                  className="flex-1 min-w-[240px] min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-900"
                >
                  {savedPapers.map((sp) => (
                    <option key={sp.id} value={sp.id}>
                      {sp.paper.meta.subject} — {sp.paper.meta.className} ({sp.paper.meta.totalMarks} Marks · {sp.paper.meta.language})
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => onDeleteSavedPaper(activeSaved.id)}
                  className="min-h-[42px] min-w-[42px] inline-flex items-center justify-center rounded-lg border border-slate-300 text-slate-500 hover:text-red-700 hover:border-red-300 hover:bg-red-50 transition-colors"
                  title="Delete this saved paper"
                  aria-label="Delete saved paper"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-slate-500 pt-0.5">
                {paper.meta.schoolName} · {paper.meta.chapters} ·{' '}
                {paper.meta.category === 'linguistic'
                  ? 'Linguistic (graded on content, language accuracy & completeness)'
                  : 'General Subject (graded on key points & factual/numerical accuracy)'}{' '}
                · Objective {objectiveMax} Marks · Subjective {subjectiveMax} Marks
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {hasObjective && (
                <button
                  type="button"
                  onClick={() => setShowBubbleModal(true)}
                  className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap"
                >
                  <Printer className="w-4 h-4 text-sky-700" />
                  <span>Bubble Answer Sheet</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onGoToResults(activeSaved.id)}
                className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap"
              >
                <span>View Class Results</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>

        {/* Save Notice */}
        {saveNotice && (
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 flex items-center gap-2.5 text-sm font-medium">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
            <span>{saveNotice}</span>
          </div>
        )}

        {/* Student Name & Roll Number */}
        <section className="bg-white rounded-xl border border-slate-200 p-4 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base sm:text-lg font-bold text-slate-900">
              {editingResult ? `Editing Checked Paper: ${editingResult.studentName}` : 'Student Details'}
            </h2>
            <button
              type="button"
              onClick={() => resetForNextStudent(true)}
              className="text-xs font-semibold text-sky-700 hover:text-sky-900 inline-flex items-center gap-1"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Clear for Next Student</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="student-roll-no"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Roll Number
              </label>
              <input
                ref={rollInputRef}
                id="student-roll-no"
                type="text"
                value={rollNo}
                onChange={(e) => setRollNo(e.target.value)}
                placeholder="e.g., 104"
                className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-mono-tabular text-slate-900 focus:border-sky-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="student-name"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Student Name
              </label>
              <input
                id="student-name"
                type="text"
                dir="auto"
                value={studentName}
                onChange={(e) => setStudentName(e.target.value)}
                placeholder="e.g., Ayesha Khan"
                className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
              />
            </div>
          </div>
        </section>

        {/* ============================================================ */}
        {/* SECTION 1: OBJECTIVE CHECKING                                */}
        {/* ============================================================ */}
        {hasObjective && (
          <section className="bg-white rounded-xl border border-slate-200 p-4 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-slate-900">
                  Section A: Objective Checking
                </h2>
                <p className="text-xs text-slate-500">
                  Choose any entry method below, confirm marked options, and compare with the answer key.
                </p>
              </div>
              <div className="font-mono-tabular text-sm font-bold text-slate-900">
                Objective Score: {objectiveEvaluation.score} / {objectiveEvaluation.max}
              </div>
            </div>

            {/* 3 Input Mode Tabs */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setObjMode('grid')}
                className={`min-h-[42px] inline-flex items-center justify-center gap-2 px-3 py-2 rounded-md text-xs sm:text-sm font-semibold transition-colors ${
                  objMode === 'grid'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Grid3X3 className="w-4 h-4" />
                <span>Quick Entry Grid</span>
              </button>

              <button
                type="button"
                onClick={() => setObjMode('photo')}
                className={`min-h-[42px] inline-flex items-center justify-center gap-2 px-3 py-2 rounded-md text-xs sm:text-sm font-semibold transition-colors ${
                  objMode === 'photo'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Camera className="w-4 h-4" />
                <span>Upload Answer Sheet Photo</span>
              </button>

              <button
                type="button"
                onClick={() => setObjMode('paste')}
                className={`min-h-[42px] inline-flex items-center justify-center gap-2 px-3 py-2 rounded-md text-xs sm:text-sm font-semibold transition-colors ${
                  objMode === 'paste'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <ClipboardPaste className="w-4 h-4" />
                <span>Type / Paste Answers</span>
              </button>
            </div>

            {/* Mode B: Upload Answer Sheet Photo */}
            {objMode === 'photo' && (
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">
                      Upload Photo or Scan of Filled Bubble / Objective Sheet
                    </p>
                    <p className="text-xs text-slate-500">
                      Gemini Vision will detect marked bubbles (A–D) and display them below for your confirmation before grading.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      ref={objFileRef}
                      type="file"
                      accept="image/*,.pdf,application/pdf"
                      multiple
                      className="hidden"
                      onChange={(e) => {
                        void handleObjPhotoSelect(e.target.files);
                        e.target.value = '';
                      }}
                    />
                    <button
                      type="button"
                      disabled={isReadingObjPhoto}
                      onClick={() => objFileRef.current?.click()}
                      className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-xs sm:text-sm font-semibold transition-colors disabled:opacity-60 whitespace-nowrap"
                    >
                      {isReadingObjPhoto ? (
                        <>
                          <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                          <span>Reading Sheet...</span>
                        </>
                      ) : (
                        <>
                          <Upload className="w-4 h-4" />
                          <span>Upload Photo / PDF</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {objPhotoPages.length > 0 && (
                  <div className="flex flex-wrap gap-3 pt-2 border-t border-slate-200">
                    {objPhotoPages.map((pg) => (
                      <div
                        key={pg.id}
                        className="w-28 rounded-lg border border-slate-300 bg-white overflow-hidden"
                      >
                        <img
                          src={pg.dataUrl}
                          alt={pg.label}
                          className="w-full h-24 object-cover"
                        />
                        <p className="text-[11px] text-slate-600 truncate px-1.5 py-1">
                          {pg.label}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Mode C: Paste Answers */}
            {objMode === 'paste' && (
              <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-3">
                <label
                  htmlFor="paste-obj-answers"
                  className="block text-sm font-semibold text-slate-900"
                >
                  Paste or Type MCQ Answers
                </label>
                <p className="text-xs text-slate-500">
                  Examples: <span className="font-mono">1-A, 2-C, 3-B, 4-D</span> or{' '}
                  <span className="font-mono">A, C, B, D</span>
                </p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    id="paste-obj-answers"
                    type="text"
                    value={pasteInput}
                    onChange={(e) => setPasteInput(e.target.value)}
                    placeholder="1-A, 2-C, 3-B, 4-D..."
                    className="flex-1 min-h-[44px] rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-mono"
                  />
                  <button
                    type="button"
                    onClick={handleApplyPastedAnswers}
                    className="min-h-[44px] px-4 py-2 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-sm font-semibold transition-colors whitespace-nowrap"
                  >
                    Apply to Grid
                  </button>
                </div>
              </div>
            )}

            {/* Confirmation Banner after Vision or Paste */}
            {objNeedsConfirmation && !objGraded && (
              <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-300 text-amber-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 text-xs sm:text-sm">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <span>
                    Please confirm the detected answers below (any unclear or blank bubbles are highlighted in amber), then click <strong>Confirm &amp; Grade Objective</strong>.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setObjGraded(true);
                    setObjNeedsConfirmation(false);
                  }}
                  className="min-h-[40px] px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0"
                >
                  Confirm &amp; Grade Objective
                </button>
              </div>
            )}

            {/* Quick Entry & Confirmation Grid */}
            {paper.objective.mcqs.length > 0 && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900">
                    MCQs ({paper.objective.mcqs.length} questions)
                  </h3>
                  {!objGraded && (
                    <button
                      type="button"
                      onClick={() => {
                        setObjGraded(true);
                        setObjNeedsConfirmation(false);
                      }}
                      className="min-h-[38px] px-4 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-xs font-semibold transition-colors"
                    >
                      Grade Objective Answers
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {objectiveEvaluation.mcqEntries.map((entry) => {
                    const isLowConf = entry.confidence === 'low' || (objNeedsConfirmation && !entry.selectedOption);
                    const rowTone = objGraded
                      ? entry.isCorrect
                        ? 'bg-emerald-50/70 border-emerald-300'
                        : 'bg-red-50/70 border-red-300'
                      : isLowConf
                      ? 'bg-amber-50/70 border-amber-300'
                      : 'bg-slate-50/60 border-slate-200';

                    return (
                      <div
                        key={entry.questionIndex}
                        className={`rounded-lg border p-3 flex flex-wrap items-center justify-between gap-2 ${rowTone}`}
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-mono-tabular text-sm font-bold text-slate-900 w-8">
                            Q{entry.questionIndex + 1}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {(['A', 'B', 'C', 'D'] as const).map((opt) => {
                              const selected = entry.selectedOption === opt;
                              return (
                                <button
                                  key={opt}
                                  type="button"
                                  onClick={() =>
                                    setMcqSelected((prev) => ({
                                      ...prev,
                                      [entry.questionIndex]: selected ? '' : opt,
                                    }))
                                  }
                                  className={`w-9 h-9 rounded-lg font-mono-tabular text-xs font-bold border transition-colors ${
                                    selected
                                      ? 'bg-sky-700 text-white border-sky-700'
                                      : 'bg-white text-slate-700 border-slate-300 hover:border-sky-500'
                                  }`}
                                >
                                  {opt}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 text-xs">
                          {objGraded ? (
                            entry.isCorrect ? (
                              <span className="inline-flex items-center gap-1 font-semibold text-emerald-800">
                                <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                                <span className="font-mono-tabular">+{entry.marksObtained}</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 font-semibold text-red-800">
                                <XCircle className="w-4 h-4 text-red-700" />
                                <span>Key: {entry.correctOption}</span>
                              </span>
                            )
                          ) : isLowConf ? (
                            <span className="text-amber-800 font-medium">Check bubble</span>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* True / False Checking */}
            {paper.objective.trueFalse.length > 0 && (
              <div className="pt-4 border-t border-slate-200 space-y-3">
                <h3 className="text-sm font-bold text-slate-900">
                  True / False ({paper.objective.trueFalse.length})
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {objectiveEvaluation.tfEntries.map((entry, idx) => {
                    const isUrdu = paper.meta.language === 'Urdu';
                    const isSindhi = paper.meta.language === 'Sindhi';
                    const optTrue = isUrdu ? 'صحیح' : isSindhi ? 'صحيح' : 'True';
                    const optFalse = isUrdu || isSindhi ? 'غلط' : 'False';
                    const rowTone = objGraded
                      ? entry.isCorrect
                        ? 'bg-emerald-50/70 border-emerald-300'
                        : 'bg-red-50/70 border-red-300'
                      : 'bg-slate-50/60 border-slate-200';

                    return (
                      <div
                        key={idx}
                        className={`rounded-lg border p-3 flex flex-wrap items-center justify-between gap-2 ${rowTone}`}
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-mono-tabular text-sm font-bold text-slate-900">
                            TF{idx + 1}
                          </span>
                          {[optTrue, optFalse].map((val) => {
                            const active =
                              normalizeTextAnswer(entry.selectedAnswer) ===
                              normalizeTextAnswer(val);
                            return (
                              <button
                                key={val}
                                type="button"
                                onClick={() =>
                                  setTfSelected((prev) => ({
                                    ...prev,
                                    [idx]: active ? '' : val,
                                  }))
                                }
                                className={`px-3 h-9 rounded-lg text-xs font-semibold border transition-colors ${
                                  active
                                    ? 'bg-sky-700 text-white border-sky-700'
                                    : 'bg-white text-slate-700 border-slate-300 hover:border-sky-500'
                                }`}
                              >
                                {val}
                              </button>
                            );
                          })}
                        </div>
                        {objGraded && (
                          <span
                            className={`text-xs font-semibold inline-flex items-center gap-1 ${
                              entry.isCorrect ? 'text-emerald-800' : 'text-red-800'
                            }`}
                          >
                            {entry.isCorrect ? (
                              <>
                                <CheckCircle2 className="w-4 h-4" />
                                <span className="font-mono-tabular">+{entry.marksObtained}</span>
                              </>
                            ) : (
                              <>
                                <XCircle className="w-4 h-4" />
                                <span>Key: {entry.correctAnswer}</span>
                              </>
                            )}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Fill in the Blanks Checking */}
            {paper.objective.fillInTheBlanks.length > 0 && (
              <div className="pt-4 border-t border-slate-200 space-y-3">
                <h3 className="text-sm font-bold text-slate-900">
                  Fill in the Blanks ({paper.objective.fillInTheBlanks.length})
                </h3>
                <div className="space-y-2.5">
                  {objectiveEvaluation.fibEntries.map((entry, idx) => {
                    const rowTone = objGraded
                      ? entry.isCorrect
                        ? 'bg-emerald-50/70 border-emerald-300'
                        : 'bg-red-50/70 border-red-300'
                      : 'bg-slate-50/60 border-slate-200';
                    return (
                      <div
                        key={idx}
                        className={`rounded-lg border p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${rowTone}`}
                      >
                        <div className="flex items-center gap-2.5 flex-1">
                          <span className="font-mono-tabular text-sm font-bold text-slate-900 shrink-0">
                            FB{idx + 1}
                          </span>
                          <input
                            type="text"
                            dir="auto"
                            value={entry.studentAnswer}
                            onChange={(e) => {
                              const val = e.target.value;
                              setFibWritten((prev) => ({ ...prev, [idx]: val }));
                              setFibOverrides((prev) => {
                                const copy = { ...prev };
                                delete copy[idx];
                                return copy;
                              });
                            }}
                            placeholder="Student's written answer..."
                            className="flex-1 min-h-[38px] rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm"
                          />
                        </div>

                        <div className="flex items-center gap-3 text-xs shrink-0">
                          <span className="text-slate-600" dir="auto">
                            Key: <strong className="text-slate-900">{entry.correctAnswer}</strong>
                          </span>
                          {objGraded && (
                            <button
                              type="button"
                              onClick={() =>
                                setFibOverrides((prev) => ({
                                  ...prev,
                                  [idx]: !entry.isCorrect,
                                }))
                              }
                              className={`px-2.5 py-1 rounded border font-semibold inline-flex items-center gap-1 ${
                                entry.isCorrect
                                  ? 'bg-emerald-700 text-white border-emerald-700'
                                  : 'bg-white text-red-800 border-red-300'
                              }`}
                              title="Click to toggle right/wrong manually"
                            >
                              {entry.isCorrect ? (
                                <>
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>+{entry.marksObtained}</span>
                                </>
                              ) : (
                                <>
                                  <XCircle className="w-3.5 h-3.5" />
                                  <span>0 (Mark Right)</span>
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        )}

        {/* ============================================================ */}
        {/* SECTION 2: SUBJECTIVE CHECKING + TEACHER REVIEW SCREEN       */}
        {/* ============================================================ */}
        {hasSubjective && (
          <section className="bg-white rounded-xl border border-slate-200 p-4 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-slate-900">
                  Section B: Subjective Checking &amp; Teacher Review
                </h2>
                <p className="text-xs text-slate-500">
                  Upload photos or a multi-page PDF of the student&apos;s handwritten/typed answers. Gemini Vision grades against the answer key for your review.
                </p>
              </div>
              <div className="font-mono-tabular text-sm font-bold text-slate-900">
                Subjective Score: {subjectiveTotals.totalSubjective} / {subjectiveMax}
              </div>
            </div>

            {/* Multi-page Sheet Upload */}
            <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs sm:text-sm text-slate-700">
                  <span className="font-semibold text-slate-900">
                    Student Answer Sheet Pages ({subjPages.length})
                  </span>
                  <span className="block text-xs text-slate-500">
                    Supports JPG, PNG, WebP photos and multi-page PDFs (English, Urdu, Sindhi, or Roman Urdu).
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={subjFileRef}
                    type="file"
                    accept="image/*,.pdf,application/pdf"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      void handleSubjFilesSelect(e.target.files);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    disabled={isGradingSubj}
                    onClick={() => subjFileRef.current?.click()}
                    className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap"
                  >
                    <Upload className="w-4 h-4" />
                    <span>Add Sheet Pages</span>
                  </button>

                  <button
                    type="button"
                    disabled={isGradingSubj || subjPages.length === 0}
                    onClick={() => void runSubjectiveGrading()}
                    className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-xs sm:text-sm font-semibold transition-colors disabled:opacity-50 whitespace-nowrap"
                  >
                    {isGradingSubj ? (
                      <>
                        <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        <span>{subjProgress || 'Checking Answers...'}</span>
                      </>
                    ) : (
                      <>
                        <ScanEye className="w-4 h-4" />
                        <span>Check Subjective with Gemini Vision</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {subjPages.length > 0 && (
                <div className="flex flex-wrap gap-3 pt-2 border-t border-slate-200">
                  {subjPages.map((pg, idx) => (
                    <div
                      key={pg.id}
                      className="relative w-28 rounded-lg border border-slate-300 bg-white overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setSubjPages((prev) => prev.filter((p) => p.id !== pg.id))
                        }
                        className="absolute top-1 right-1 w-6 h-6 rounded bg-slate-900/75 text-white flex items-center justify-center hover:bg-red-700"
                        title="Remove page"
                        aria-label={`Remove ${pg.label}`}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                      <img
                        src={pg.dataUrl}
                        alt={pg.label}
                        onClick={() => setActiveReviewPage(idx + 1)}
                        className="w-full h-24 object-cover cursor-pointer"
                      />
                      <p className="text-[11px] font-medium text-slate-700 truncate px-1.5 py-1">
                        Page {idx + 1}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Teacher Review Screen (Side-by-Side) */}
            {(subjGraded || subjEntries.length > 0) && (
              <div className="space-y-4 pt-2">
                {/* Review Header & Flagged Filter */}
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
                  <div className="flex flex-wrap items-center gap-3 text-xs sm:text-sm">
                    <span className="font-bold text-slate-900">
                      Teacher Review Screen
                    </span>
                    {flaggedEntries.length > 0 && (
                      <span className="inline-flex items-center gap-1.5 text-amber-800 font-semibold">
                        <AlertTriangle className="w-4 h-4 text-amber-700" />
                        <span>{flaggedEntries.length} flagged for review</span>
                      </span>
                    )}
                    <span className="text-slate-500 text-xs">
                      Short: {subjectiveTotals.shortScore} ({paper.meta.shortAttempt} best of {paper.subjective.shortQuestions.length}) · Long: {subjectiveTotals.longScore} ({paper.meta.longAttempt} best of {paper.subjective.longQuestions.length})
                    </span>
                  </div>

                  {flaggedEntries.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setFlaggedFirst((v) => !v)}
                      className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                        flaggedFirst
                          ? 'bg-amber-700 text-white border-amber-700'
                          : 'bg-white text-amber-900 border-amber-300 hover:bg-amber-50'
                      }`}
                    >
                      {flaggedFirst ? 'Showing Flagged First' : 'Show Flagged First'}
                    </button>
                  )}
                </div>

                {/* Side-by-Side Split: Image Viewer (Left) + Question Review Cards (Right) */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                  {/* Left: Sticky Original Student Sheet Image Viewer */}
                  <div className="lg:col-span-5 lg:sticky lg:top-20 rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-800">
                        Original Answer Sheet
                      </span>
                      {subjPages.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setZoomViewer((z) => !z)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-100"
                        >
                          {zoomViewer ? (
                            <>
                              <ZoomOut className="w-3.5 h-3.5" />
                              <span>Fit</span>
                            </>
                          ) : (
                            <>
                              <ZoomIn className="w-3.5 h-3.5" />
                              <span>Zoom</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>

                    {subjPages.length > 0 ? (
                      <>
                        <div className="flex flex-wrap gap-1.5">
                          {subjPages.map((pg, idx) => (
                            <button
                              key={pg.id}
                              type="button"
                              onClick={() => setActiveReviewPage(idx + 1)}
                              className={`px-2.5 py-1 rounded text-xs font-semibold border transition-colors ${
                                activeReviewPage === idx + 1
                                  ? 'bg-sky-700 text-white border-sky-700'
                                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                              }`}
                            >
                              Page {idx + 1}
                            </button>
                          ))}
                        </div>

                        <div className="rounded-lg border border-slate-200 bg-white overflow-auto max-h-[540px]">
                          <img
                            src={
                              subjPages[
                                Math.min(
                                  Math.max(0, activeReviewPage - 1),
                                  subjPages.length - 1
                                )
                              ]?.dataUrl
                            }
                            alt={`Student sheet page ${activeReviewPage}`}
                            className={
                              zoomViewer
                                ? 'w-[160%] max-w-none h-auto'
                                : 'w-full h-auto object-contain'
                            }
                          />
                        </div>
                      </>
                    ) : (
                      <div className="py-12 px-4 text-center text-xs text-slate-500 border border-dashed border-slate-300 rounded-lg bg-white">
                        No sheet images uploaded yet. You can upload photos/PDF above for AI grading, or enter extracted text and marks manually on the right.
                      </div>
                    )}
                  </div>

                  {/* Right: Question-by-Question Review Cards */}
                  <div className="lg:col-span-7 space-y-4">
                    {orderedSubjEntries.map((entry) => {
                      const isLow = entry.confidence === 'low';
                      const isRechecking = recheckingKey === entry.questionKey;
                      const label = `${
                        entry.section === 'short' ? 'Short' : 'Long'
                      } Q${entry.questionIndex + 1}`;

                      return (
                        <div
                          key={entry.questionKey}
                          className={`rounded-xl border p-4 space-y-3.5 transition-colors ${
                            isLow
                              ? 'bg-amber-50/70 border-amber-300'
                              : 'bg-white border-slate-200'
                          }`}
                        >
                          {/* Card Header */}
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="space-y-1 flex-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-2 text-xs">
                                <span className="font-bold text-slate-900">
                                  {label}
                                </span>
                                <span className="text-slate-400">·</span>
                                <span className="font-mono-tabular text-slate-600">
                                  Max {entry.maxMarks} marks
                                </span>
                                {isLow && (
                                  <>
                                    <span className="text-slate-400">·</span>
                                    <span className="inline-flex items-center gap-1 font-semibold text-amber-800">
                                      <AlertTriangle className="w-3.5 h-3.5 text-amber-700" />
                                      <span>
                                        {entry.attempted
                                          ? 'Low confidence — review'
                                          : 'Blank / not attempted'}
                                      </span>
                                    </span>
                                  </>
                                )}
                              </div>
                              <p
                                dir="auto"
                                className="text-sm font-semibold text-slate-900"
                              >
                                {entry.questionText}
                              </p>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              {subjPages.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => setActiveReviewPage(entry.pageIndex)}
                                  className="px-2.5 py-1.5 rounded-md border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
                                >
                                  Page {entry.pageIndex}
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={isRechecking || subjPages.length === 0}
                                onClick={() => void handleRecheckSingle(entry.questionKey)}
                                className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-sky-300 bg-sky-50 hover:bg-sky-100 text-sky-800 text-xs font-semibold transition-colors disabled:opacity-50 whitespace-nowrap"
                              >
                                <RefreshCw
                                  className={`w-3.5 h-3.5 ${
                                    isRechecking ? 'animate-spin' : ''
                                  }`}
                                />
                                <span>
                                  {isRechecking ? 'Re-checking...' : 'Re-check this answer'}
                                </span>
                              </button>
                            </div>
                          </div>

                          {/* Side-by-Side Extracted Answer & Answer Key */}
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            <div className="space-y-1">
                              <label className="block text-xs font-semibold text-slate-700">
                                Student&apos;s Answer (Editable)
                              </label>
                              <textarea
                                rows={3}
                                dir="auto"
                                value={entry.extractedAnswer}
                                onChange={(e) =>
                                  updateSubjEntry(entry.questionKey, {
                                    extractedAnswer: e.target.value,
                                  })
                                }
                                placeholder="No answer extracted (leave blank if unattempted)"
                                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                              />
                            </div>

                            <div className="space-y-1">
                              <span className="block text-xs font-semibold text-slate-700">
                                Official Answer Key
                              </span>
                              <div
                                dir="auto"
                                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs sm:text-sm text-slate-700 min-h-[82px]"
                              >
                                {entry.answerKey}
                              </div>
                            </div>
                          </div>

                          {/* Marks & AI Reason */}
                          <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-2 border-t border-slate-200/80">
                            <div className="flex items-center gap-2 shrink-0">
                              <label
                                htmlFor={`marks-${entry.questionKey}`}
                                className="text-xs font-semibold text-slate-700"
                              >
                                Marks:
                              </label>
                              <input
                                id={`marks-${entry.questionKey}`}
                                type="number"
                                min={0}
                                max={entry.maxMarks}
                                step="0.5"
                                value={entry.marksObtained}
                                onChange={(e) =>
                                  updateSubjEntry(entry.questionKey, {
                                    marksObtained: Number(e.target.value),
                                  })
                                }
                                className="w-20 min-h-[38px] rounded-md border border-slate-300 bg-white px-2.5 py-1 text-sm font-mono-tabular font-bold text-slate-900"
                              />
                              <span className="text-xs font-mono-tabular text-slate-500">
                                / {entry.maxMarks}
                              </span>
                            </div>

                            <div className="flex-1">
                              <input
                                type="text"
                                dir="auto"
                                value={entry.reason}
                                onChange={(e) =>
                                  updateSubjEntry(entry.questionKey, {
                                    reason: e.target.value,
                                  })
                                }
                                placeholder="One-line grading reason..."
                                className="w-full min-h-[38px] rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700"
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </section>
        )}

        {/* ============================================================ */}
        {/* FINAL TOTAL & SAVE BAR                                       */}
        {/* ============================================================ */}
        <section className="bg-white rounded-xl border border-slate-200 p-4 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            {hasObjective && (
              <div className="text-xs sm:text-sm text-slate-600">
                Objective:{' '}
                <span className="font-mono-tabular font-bold text-slate-900">
                  {finalObjectiveScore} / {objectiveMax}
                </span>
              </div>
            )}
            {hasSubjective && (
              <div className="text-xs sm:text-sm text-slate-600">
                Subjective:{' '}
                <span className="font-mono-tabular font-bold text-slate-900">
                  {finalSubjectiveScore} / {subjectiveMax}
                </span>
              </div>
            )}
            <div className="text-sm sm:text-base text-slate-900">
              Total:{' '}
              <span className="font-mono-tabular font-extrabold text-sky-800">
                {totalScore} / {totalMax}
              </span>{' '}
              <span className="font-mono-tabular text-xs sm:text-sm text-slate-600">
                ({percentage}% · Grade {grade})
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={isSavingResult}
              onClick={() => void handleSaveResult(false)}
              className="min-h-[44px] inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-semibold transition-colors whitespace-nowrap"
            >
              <Save className="w-4 h-4" />
              <span>{editingResult ? 'Update Result' : 'Save Result'}</span>
            </button>

            <button
              type="button"
              disabled={isSavingResult}
              onClick={() => void handleSaveResult(true)}
              className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-sm font-semibold transition-colors whitespace-nowrap"
            >
              <UserPlus className="w-4 h-4" />
              <span>Save &amp; Check Next Student</span>
            </button>
          </div>
        </section>
      </div>

      {showBubbleModal && (
        <BubbleSheetModal
          paper={paper}
          onClose={() => setShowBubbleModal(false)}
        />
      )}
    </div>
  );
};
