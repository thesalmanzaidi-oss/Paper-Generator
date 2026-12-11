import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BarChart3,
  FileCheck2,
  Settings,
  Sparkles,
} from 'lucide-react';
import {
  calculateMarksBreakdown,
  MAX_HARD_CHARS,
  MAX_RECOMMENDED_CHARS,
  syncLegacyCountsFromSections,
  type PaperConfig,
  type PaperData,
  type PaperLanguage,
  type PaperSectionConfig,
  type PaperTemplate,
  type QuestionCategory,
  type SavedPaper,
  type SchoolSettings,
  type StudentPaperResult,
  type UploadedTextFile,
} from './types/paper';
import { extractScannedPdfWithVision } from './utils/fileExtractor';
import {
  ApiRequestError,
  generateExamPaper,
  regenerateSingleBlock,
  regenerateSinglePaperQuestion,
  syncPaperLegacyCollections,
} from './services/geminiService';
import {
  deleteSavedPaperFromDb,
  deleteStudentResultFromDb,
  getAllSavedPapers,
  getAllStudentResults,
  savePaperToDb,
  saveStudentResultToDb,
} from './utils/storage';
import {
  buildConfigFromSchoolSettings,
  deletePaperTemplate,
  duplicatePaperTemplate,
  loadPaperTemplates,
  loadSchoolSettings,
  savePaperTemplate,
  saveSchoolSettings,
} from './utils/schoolTemplates';
import { StepSourceMaterial } from './components/StepSourceMaterial';
import { StepPaperDetails } from './components/StepPaperDetails';
import { StepMarksSetup } from './components/StepMarksSetup';
import { ExamPaperView } from './components/ExamPaperView';
import { CheckPapersWorkspace } from './components/CheckPapersWorkspace';
import { ResultsDashboard } from './components/ResultsDashboard';
import { SchoolSettingsPage } from './components/SchoolSettingsPage';

type AppTab = 'generate' | 'check' | 'results' | 'settings';
type WizardStep = 1 | 2 | 3 | 4;

const STEPS: Array<{ num: WizardStep; label: string }> = [
  { num: 1, label: 'Source Text' },
  { num: 2, label: 'Paper Details' },
  { num: 3, label: 'Sections & Marks' },
  { num: 4, label: 'Exam Paper' },
];

export default function App() {
  const [schoolSettings, setSchoolSettings] = useState<SchoolSettings>(() =>
    loadSchoolSettings()
  );
  const [templates, setTemplates] = useState<PaperTemplate[]>(() =>
    loadPaperTemplates(loadSchoolSettings())
  );
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');

  const [activeTab, setActiveTab] = useState<AppTab>('generate');
  const [step, setStep] = useState<WizardStep>(1);
  const [uploadedFiles, setUploadedFiles] = useState<UploadedTextFile[]>([]);
  const [pastedText, setPastedText] = useState('');
  const [config, setConfig] = useState<PaperConfig>(() =>
    buildConfigFromSchoolSettings(loadSchoolSettings(), 'Urdu')
  );

  const [errorMsg, setErrorMsg] = useState('');
  const [retryAction, setRetryAction] = useState<(() => void) | null>(null);
  const [retryCountdown, setRetryCountdown] = useState(0);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generationStatus, setGenerationStatus] = useState('');
  const [regeneratingKey, setRegeneratingKey] = useState<string | null>(null);
  const [paperData, setPaperData] = useState<PaperData | null>(null);

  // Saved papers & checked student results state
  const [savedPapers, setSavedPapers] = useState<SavedPaper[]>([]);
  const [studentResults, setStudentResults] = useState<StudentPaperResult[]>([]);
  const [currentSavedPaperId, setCurrentSavedPaperId] = useState<string | null>(null);
  const [selectedPaperId, setSelectedPaperId] = useState<string | null>(null);
  const [editingResult, setEditingResult] = useState<StudentPaperResult | null>(null);

  useEffect(() => {
    let active = true;
    const loadStored = async () => {
      const [papers, results] = await Promise.all([
        getAllSavedPapers(),
        getAllStudentResults(),
      ]);
      if (!active) return;
      setSavedPapers(papers);
      setStudentResults(results);
      if (papers.length > 0) {
        setSelectedPaperId(papers[0].id);
      }
    };
    void loadStored();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (retryCountdown <= 0) return;
    const timer = window.setTimeout(() => {
      setRetryCountdown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [retryCountdown]);

  const applyApiError = (err: unknown, fallback: string, retryFn: () => void) => {
    const msg = err instanceof Error ? err.message : fallback;
    setErrorMsg(msg);
    setRetryAction(() => retryFn);
    if (
      err instanceof ApiRequestError &&
      err.retryAfterSeconds &&
      err.retryAfterSeconds > 0
    ) {
      setRetryCountdown(err.retryAfterSeconds);
    } else {
      const waitMatch = msg.match(/wait\s+(\d+)s/i);
      setRetryCountdown(waitMatch ? Number(waitMatch[1]) : 0);
    }
  };

  const combinedSourceText = useMemo(() => {
    const parts: string[] = [];
    for (const file of uploadedFiles) {
      if (file.status === 'ready' && file.content.trim()) {
        parts.push(
          `--- FILE (${file.fileType}): ${file.name} ---\n${file.content.trim()}`
        );
      }
    }
    if (pastedText.trim()) {
      parts.push(`--- PASTED NOTES ---\n${pastedText.trim()}`);
    }
    return parts.join('\n\n');
  }, [uploadedFiles, pastedText]);

  const totalChars = combinedSourceText.length;
  const totalWords = useMemo(() => {
    const trimmed = combinedSourceText.trim();
    return trimmed ? trimmed.split(/\s+/).length : 0;
  }, [combinedSourceText]);

  const largeTextWarning = useMemo(() => {
    if (totalChars > MAX_HARD_CHARS) {
      return `Source text is very large (${totalChars.toLocaleString()} characters). Please trim or split chapters under ${MAX_HARD_CHARS.toLocaleString()} characters so all content fits reliably.`;
    }
    if (totalChars > MAX_RECOMMENDED_CHARS) {
      return `Large study text detected (${totalChars.toLocaleString()} characters). Generation may take a few extra seconds.`;
    }
    return '';
  }, [totalChars]);

  const marksBreakdown = useMemo(() => calculateMarksBreakdown(config), [config]);

  const updateConfig = <K extends keyof PaperConfig>(
    field: K,
    value: PaperConfig[K]
  ) => {
    setConfig((prev) => {
      const next = { ...prev, [field]: value };
      if (field === 'shortTotal' && Number(next.shortAttempt) > Number(value)) {
        next.shortAttempt = Number(value);
      }
      if (field === 'longTotal' && Number(next.longAttempt) > Number(value)) {
        next.longAttempt = Number(value);
      }
      return next;
    });
  };

  const handleChangeLanguage = (language: PaperLanguage) => {
    setConfig((prev) => ({
      ...prev,
      language,
      direction:
        language === 'Urdu'
          ? schoolSettings.defaultUrduRtl
            ? 'rtl'
            : 'ltr'
          : 'ltr',
    }));
  };

  const handleUpdateMarksBox = (field: 'hw' | 'r' | 'w' | 't', value: number) => {
    setConfig((prev) => {
      const current = prev.marksBox || { ...schoolSettings.defaultMarksBox };
      const nextBox = { ...current, [field]: Math.max(0, value) };
      if (field !== 't') {
        nextBox.t = nextBox.hw + nextBox.r + nextBox.w;
      }
      return {
        ...prev,
        marksBox: nextBox,
        totalMarks: nextBox.w,
      };
    });
  };

  const handleUpdateSections = (sections: PaperSectionConfig[]) => {
    setConfig((prev) =>
      syncLegacyCountsFromSections({
        ...prev,
        sections,
      })
    );
  };

  const handleSyncWrittenMarks = (newWritten: number) => {
    handleUpdateMarksBox('w', newWritten);
  };

  const handleSaveSchoolSettings = (next: SchoolSettings) => {
    saveSchoolSettings(next);
    setSchoolSettings(next);
  };

  const handleApplySettingsToCurrentPaper = (next: SchoolSettings) => {
    setConfig((prev) => ({
      ...prev,
      schoolName: next.schoolName,
      schoolLogoDataUrl: next.logoDataUrl,
      session: next.defaultSession,
      marksBox: { ...next.defaultMarksBox },
      totalMarks: next.defaultMarksBox.w,
      direction:
        prev.language === 'Urdu'
          ? next.defaultUrduRtl
            ? 'rtl'
            : 'ltr'
          : 'ltr',
    }));
  };

  const handleSelectTemplate = (templateId: string) => {
    setSelectedTemplateId(templateId);
    if (!templateId) return;
    const found = templates.find((t) => t.id === templateId);
    if (!found) return;

    const cloned: PaperConfig = JSON.parse(JSON.stringify(found.config));
    setConfig(
      syncLegacyCountsFromSections({
        ...cloned,
        schoolName: schoolSettings.schoolName || cloned.schoolName,
        schoolLogoDataUrl: schoolSettings.logoDataUrl,
        session: cloned.session || schoolSettings.defaultSession,
      })
    );
  };

  const handleSaveTemplate = (name: string) => {
    const nextList = savePaperTemplate(name, config);
    setTemplates(nextList);
    if (nextList[0]) {
      setSelectedTemplateId(nextList[0].id);
    }
  };

  const handleDuplicateTemplate = (templateId: string) => {
    const nextList = duplicatePaperTemplate(templateId);
    setTemplates(nextList);
    if (nextList[0]) {
      setSelectedTemplateId(nextList[0].id);
      const cloned: PaperConfig = JSON.parse(JSON.stringify(nextList[0].config));
      setConfig(
        syncLegacyCountsFromSections({
          ...cloned,
          schoolLogoDataUrl: schoolSettings.logoDataUrl,
        })
      );
    }
  };

  const handleDeleteTemplate = (templateId: string) => {
    const nextList = deletePaperTemplate(templateId);
    setTemplates(nextList);
    if (selectedTemplateId === templateId) {
      setSelectedTemplateId('');
    }
  };

  const handleAddFiles = (newFiles: UploadedTextFile[]) => {
    setUploadedFiles((prev) => [...prev, ...newFiles]);
  };

  const handleRemoveFile = (id: string) => {
    setUploadedFiles((prev) => prev.filter((f) => f.id !== id));
  };

  const handleReadScannedPdfWithVision = async (id: string) => {
    const target = uploadedFiles.find((f) => f.id === id);
    if (!target || !target.rawFile) return;

    setErrorMsg('');
    setRetryAction(null);
    setUploadedFiles((prev) =>
      prev.map((f) =>
        f.id === id
          ? {
              ...f,
              status: 'extracting_vision',
              statusMessage: 'Reading scanned PDF pages with Gemini Vision...',
            }
          : f
      )
    );

    try {
      const extractedText = await extractScannedPdfWithVision(target.rawFile);
      setUploadedFiles((prev) =>
        prev.map((f) =>
          f.id === id
            ? {
                ...f,
                content: extractedText,
                status: 'ready',
                statusMessage: undefined,
                rawFile: undefined,
              }
            : f
        )
      );
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : `Gemini Vision could not extract text from "${target.name}".`;
      applyApiError(err, message, () => void handleReadScannedPdfWithVision(id));
      setUploadedFiles((prev) =>
        prev.map((f) =>
          f.id === id
            ? {
                ...f,
                status: 'error',
                statusMessage: message,
              }
            : f
        )
      );
    }
  };

  const goToStep = (target: WizardStep) => {
    setErrorMsg('');
    setRetryAction(null);
    if (target > 1 && !combinedSourceText.trim()) {
      const hasScannedOnly = uploadedFiles.some(
        (f) => f.status === 'scanned' || f.status === 'extracting_vision'
      );
      setErrorMsg(
        hasScannedOnly
          ? 'Your uploaded PDF appears to be scanned (no selectable text). Click "Try Gemini Vision" on the file card, or upload/paste readable text before continuing.'
          : 'Please upload at least one .txt, .docx, or .pdf file, or paste chapter text before continuing.'
      );
      return;
    }
    if (target > 1 && totalChars > MAX_HARD_CHARS) {
      setErrorMsg(
        `Please reduce the combined text below ${MAX_HARD_CHARS.toLocaleString()} characters.`
      );
      return;
    }
    if (target > 2) {
      if (
        !config.schoolName.trim() ||
        !config.className.trim() ||
        !config.subject.trim()
      ) {
        setErrorMsg('Please fill in School Name, Class, and Subject.');
        return;
      }
      if ((Number(config.marksBox?.w ?? config.totalMarks) || 0) <= 0) {
        setErrorMsg('Written marks (W) must be greater than 0.');
        return;
      }
    }
    if (target === 4 && !paperData) {
      void generatePaper();
      return;
    }
    setStep(target);
  };

  const generatePaper = async () => {
    setErrorMsg('');
    setRetryAction(null);
    if (!combinedSourceText.trim()) {
      setErrorMsg(
        'Please upload at least one .txt, .docx, or .pdf file, or paste study text first.'
      );
      return;
    }
    if (!marksBreakdown.matchesTarget) {
      setErrorMsg(
        `Questions total (${marksBreakdown.grandSum}) must match Written marks W (${marksBreakdown.targetWritten}) exactly.`
      );
      return;
    }

    setIsGenerating(true);
    setGenerationStatus('Generating exam paper...');
    try {
      const enrichedConfig: PaperConfig = {
        ...config,
        schoolLogoDataUrl: config.schoolLogoDataUrl || schoolSettings.logoDataUrl,
      };
      const generated = await generateExamPaper(
        combinedSourceText,
        enrichedConfig,
        (status) => setGenerationStatus(status)
      );
      setPaperData(generated);
      setCurrentSavedPaperId(null);
      setStep(4);
    } catch (err) {
      applyApiError(
        err,
        'Could not generate the exam paper right now. Please click "Try again".',
        () => void generatePaper()
      );
    } finally {
      setIsGenerating(false);
      setGenerationStatus('');
    }
  };

  const handleRegenerateBlock = async (sectionId: string, blockId: string) => {
    if (!paperData || !paperData.sections) return;
    const section = paperData.sections.find((s) => s.id === sectionId);
    const block = section?.blocks.find((b) => b.id === blockId);
    if (!section || !block) return;

    const key = `block-${blockId}`;
    setRegeneratingKey(key);
    setErrorMsg('');
    setRetryAction(null);

    try {
      const freshBlock = await regenerateSingleBlock({
        sourceText: combinedSourceText,
        config: paperData.meta,
        sectionTitle: section.title,
        block,
      });

      setPaperData((prev) => {
        if (!prev || !prev.sections) return prev;
        const nextSections = prev.sections.map((s) =>
          s.id === sectionId
            ? {
                ...s,
                blocks: s.blocks.map((b) => (b.id === blockId ? freshBlock : b)),
              }
            : s
        );
        const { objective, subjective } = syncPaperLegacyCollections(
          prev.meta,
          nextSections
        );
        const updated: PaperData = {
          ...prev,
          sections: nextSections,
          objective,
          subjective,
        };
        if (currentSavedPaperId) {
          void syncSavedPaper(currentSavedPaperId, updated);
        }
        return updated;
      });
    } catch (err) {
      applyApiError(
        err,
        'Unable to regenerate that question right now. Please click "Try again".',
        () => void handleRegenerateBlock(sectionId, blockId)
      );
    } finally {
      setRegeneratingKey(null);
    }
  };

  const regenerateSingleQuestion = async (
    category: QuestionCategory,
    index: number
  ) => {
    if (!paperData) return;
    const key = `${category}-${index}`;
    setRegeneratingKey(key);
    setErrorMsg('');
    setRetryAction(null);

    try {
      let existingQuestions: string[] = [];
      if (category === 'mcqs') {
        existingQuestions = paperData.objective.mcqs.map((q) => q.question);
      } else if (category === 'fillInTheBlanks') {
        existingQuestions = paperData.objective.fillInTheBlanks.map(
          (q) => q.question
        );
      } else if (category === 'trueFalse') {
        existingQuestions = paperData.objective.trueFalse.map((q) => q.statement);
      } else if (category === 'shortQuestions') {
        existingQuestions = paperData.subjective.shortQuestions.map(
          (q) => q.question
        );
      } else if (category === 'longQuestions') {
        existingQuestions = paperData.subjective.longQuestions.map(
          (q) => q.question
        );
      }

      const q = await regenerateSinglePaperQuestion(
        combinedSourceText,
        paperData.meta,
        category,
        existingQuestions
      );

      setPaperData((prev) => {
        if (!prev) return prev;
        let updated: PaperData;
        if (category === 'mcqs') {
          const next = [...prev.objective.mcqs];
          next[index] = {
            ...next[index],
            question: String(q.question ?? ''),
            options: (q.options as {
              A: string;
              B: string;
              C: string;
              D: string;
            }) || {
              A: '',
              B: '',
              C: '',
              D: '',
            },
            correctOption: (q.correctOption as 'A' | 'B' | 'C' | 'D') || 'A',
          };
          updated = { ...prev, objective: { ...prev.objective, mcqs: next } };
        } else if (category === 'fillInTheBlanks') {
          const next = [...prev.objective.fillInTheBlanks];
          next[index] = {
            ...next[index],
            question: String(q.question ?? ''),
            answer: String(q.answer ?? ''),
          };
          updated = {
            ...prev,
            objective: { ...prev.objective, fillInTheBlanks: next },
          };
        } else if (category === 'trueFalse') {
          const next = [...prev.objective.trueFalse];
          next[index] = {
            ...next[index],
            statement: String(q.statement ?? ''),
            answer: String(q.answer ?? ''),
          };
          updated = {
            ...prev,
            objective: { ...prev.objective, trueFalse: next },
          };
        } else if (category === 'shortQuestions') {
          const next = [...prev.subjective.shortQuestions];
          next[index] = {
            ...next[index],
            question: String(q.question ?? ''),
            answer: String(q.answer ?? ''),
          };
          updated = {
            ...prev,
            subjective: { ...prev.subjective, shortQuestions: next },
          };
        } else {
          const next = [...prev.subjective.longQuestions];
          next[index] = {
            ...next[index],
            question: String(q.question ?? ''),
            answer: String(q.answer ?? ''),
          };
          updated = {
            ...prev,
            subjective: { ...prev.subjective, longQuestions: next },
          };
        }

        if (currentSavedPaperId) {
          void syncSavedPaper(currentSavedPaperId, updated);
        }
        return updated;
      });
    } catch (err) {
      applyApiError(
        err,
        'Unable to regenerate that question right now. Please click "Try again".',
        () => void regenerateSingleQuestion(category, index)
      );
    } finally {
      setRegeneratingKey(null);
    }
  };

  const syncSavedPaper = async (id: string, data: PaperData) => {
    const title = `${data.meta.subject} — ${data.meta.className} (${
      data.meta.examTerm === 'Custom'
        ? data.meta.customTerm || data.meta.chapters
        : `${data.meta.examTerm} ${data.meta.session}`
    })`;
    const savedObj: SavedPaper = {
      id,
      title,
      savedAt: new Date().toISOString(),
      paper: data,
    };
    await savePaperToDb(savedObj);
    setSavedPapers((prev) => {
      const filtered = prev.filter((p) => p.id !== id);
      return [savedObj, ...filtered];
    });
  };

  const handleSaveForChecking = async () => {
    if (!paperData) return;
    const id = currentSavedPaperId || `paper-${Date.now()}`;
    await syncSavedPaper(id, paperData);
    setCurrentSavedPaperId(id);
    setSelectedPaperId(id);
  };

  const handleUpdatePaper = (updater: (prev: PaperData) => PaperData) => {
    setPaperData((prev) => {
      if (!prev) return prev;
      const updated = updater(prev);
      if (currentSavedPaperId) {
        void syncSavedPaper(currentSavedPaperId, updated);
      }
      return updated;
    });
  };

  const handleDeleteSavedPaper = async (paperId: string) => {
    await deleteSavedPaperFromDb(paperId);
    setSavedPapers((prev) => {
      const remaining = prev.filter((p) => p.id !== paperId);
      if (selectedPaperId === paperId) {
        setSelectedPaperId(remaining.length > 0 ? remaining[0].id : null);
      }
      return remaining;
    });
    setStudentResults((prev) => prev.filter((r) => r.paperId !== paperId));
    if (currentSavedPaperId === paperId) {
      setCurrentSavedPaperId(null);
    }
  };

  const handleSaveStudentResult = async (result: StudentPaperResult) => {
    await saveStudentResultToDb(result);
    setStudentResults((prev) => {
      const filtered = prev.filter((r) => r.id !== result.id);
      return [result, ...filtered];
    });
  };

  const handleDeleteStudentResult = async (resultId: string) => {
    await deleteStudentResultFromDb(resultId);
    setStudentResults((prev) => prev.filter((r) => r.id !== resultId));
  };

  const resetWizard = () => {
    setErrorMsg('');
    setRetryAction(null);
    setPaperData(null);
    setCurrentSavedPaperId(null);
    setStep(1);
    setActiveTab('generate');
  };

  const switchTab = (tab: AppTab) => {
    setErrorMsg('');
    setRetryAction(null);
    if (tab !== 'check') {
      setEditingResult(null);
    }
    setActiveTab(tab);
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Compact Single-Row Top Bar with Navigation Tabs */}
      <header className="no-print bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              switchTab('generate');
            }}
            className="font-display text-base sm:text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            Auto Paper Generator
          </a>

          {/* Primary Navigation */}
          <nav
            aria-label="Main navigation"
            className="hidden md:flex items-center gap-1 h-full"
          >
            <button
              type="button"
              onClick={() => switchTab('generate')}
              className={`h-full px-3.5 inline-flex items-center gap-2 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'generate'
                  ? 'border-sky-700 text-sky-800'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <Sparkles className="w-4 h-4" />
              <span>Generate Paper</span>
            </button>

            <button
              type="button"
              onClick={() => switchTab('check')}
              className={`h-full px-3.5 inline-flex items-center gap-2 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'check'
                  ? 'border-sky-700 text-sky-800'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileCheck2 className="w-4 h-4" />
              <span>
                Check Papers
                {savedPapers.length > 0 ? ` (${savedPapers.length})` : ''}
              </span>
            </button>

            <button
              type="button"
              onClick={() => switchTab('results')}
              className={`h-full px-3.5 inline-flex items-center gap-2 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'results'
                  ? 'border-sky-700 text-sky-800'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <BarChart3 className="w-4 h-4" />
              <span>
                Results
                {studentResults.length > 0 ? ` (${studentResults.length})` : ''}
              </span>
            </button>

            <button
              type="button"
              onClick={() => switchTab('settings')}
              className={`h-full px-3.5 inline-flex items-center gap-2 text-sm font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'settings'
                  ? 'border-sky-700 text-sky-800'
                  : 'border-transparent text-slate-600 hover:text-slate-900'
              }`}
            >
              <Settings className="w-4 h-4" />
              <span>School Settings</span>
            </button>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            {activeTab === 'generate' && paperData && step !== 4 ? (
              <button
                type="button"
                onClick={() => setStep(4)}
                className="px-3.5 py-1.5 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                View Paper
              </button>
            ) : (
              <button
                type="button"
                onClick={resetWizard}
                className="px-3.5 py-1.5 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0"
              >
                New Paper
              </button>
            )}
          </div>
        </div>

        {/* Mobile 4-Tab Strip */}
        <div className="md:hidden border-t border-slate-200 grid grid-cols-4 text-xs font-semibold">
          <button
            type="button"
            onClick={() => switchTab('generate')}
            className={`py-2.5 flex items-center justify-center gap-1 border-b-2 ${
              activeTab === 'generate'
                ? 'border-sky-700 text-sky-800 bg-sky-50/50'
                : 'border-transparent text-slate-600'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Paper</span>
          </button>
          <button
            type="button"
            onClick={() => switchTab('check')}
            className={`py-2.5 flex items-center justify-center gap-1 border-b-2 ${
              activeTab === 'check'
                ? 'border-sky-700 text-sky-800 bg-sky-50/50'
                : 'border-transparent text-slate-600'
            }`}
          >
            <FileCheck2 className="w-3.5 h-3.5" />
            <span>Check</span>
          </button>
          <button
            type="button"
            onClick={() => switchTab('results')}
            className={`py-2.5 flex items-center justify-center gap-1 border-b-2 ${
              activeTab === 'results'
                ? 'border-sky-700 text-sky-800 bg-sky-50/50'
                : 'border-transparent text-slate-600'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span>Results</span>
          </button>
          <button
            type="button"
            onClick={() => switchTab('settings')}
            className={`py-2.5 flex items-center justify-center gap-1 border-b-2 ${
              activeTab === 'settings'
                ? 'border-sky-700 text-sky-800 bg-sky-50/50'
                : 'border-transparent text-slate-600'
            }`}
          >
            <Settings className="w-3.5 h-3.5" />
            <span>School</span>
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-5 sm:py-7 space-y-5">
        {/* Error Banner */}
        {errorMsg && (
          <div
            role="alert"
            className="no-print p-4 rounded-xl bg-red-50 border border-red-200 text-red-900 flex flex-col sm:flex-row sm:items-center gap-3"
          >
            <div className="flex items-start gap-3 flex-1">
              <AlertCircle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
              <div className="text-sm">{errorMsg}</div>
            </div>
            <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
              {retryAction && (
                <button
                  type="button"
                  disabled={
                    isGenerating || Boolean(regeneratingKey) || retryCountdown > 0
                  }
                  onClick={() => {
                    const action = retryAction;
                    setErrorMsg('');
                    setRetryAction(null);
                    setRetryCountdown(0);
                    action();
                  }}
                  className="px-3.5 py-1.5 rounded-lg bg-red-700 hover:bg-red-800 text-white text-xs font-semibold transition-colors whitespace-nowrap disabled:opacity-50 font-mono-tabular"
                >
                  {retryCountdown > 0 ? `Try again (${retryCountdown}s)` : 'Try again'}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setErrorMsg('');
                  setRetryAction(null);
                  setRetryCountdown(0);
                }}
                className="text-xs font-semibold text-red-800 hover:text-red-950 px-2.5 py-1.5 rounded-lg hover:bg-red-100/70 transition-colors"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* TAB 1: GENERATE PAPER */}
        {activeTab === 'generate' && (
          <>
            {/* Compact Wizard Step Sub-Bar */}
            <div className="no-print flex items-center gap-2 sm:gap-5 pb-3 border-b border-slate-200 overflow-x-auto text-xs sm:text-sm">
              {STEPS.map((s) => {
                const reachable = s.num <= step || (s.num === 4 && Boolean(paperData));
                const active = step === s.num;
                return (
                  <button
                    key={s.num}
                    type="button"
                    disabled={!reachable}
                    onClick={() => reachable && goToStep(s.num)}
                    className={`whitespace-nowrap shrink-0 px-2.5 py-1 rounded-md font-medium transition-colors ${
                      active
                        ? 'bg-sky-700 text-white font-semibold'
                        : reachable
                        ? 'text-slate-700 hover:bg-slate-100'
                        : 'text-slate-400 cursor-not-allowed'
                    }`}
                  >
                    {s.num}. {s.label}
                  </button>
                );
              })}
            </div>

            {/* Large Text Warning Banner */}
            {largeTextWarning && step !== 4 && (
              <div className="no-print p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                <div className="flex-1 text-sm">{largeTextWarning}</div>
              </div>
            )}

            {step === 1 && (
              <StepSourceMaterial
                uploadedFiles={uploadedFiles}
                pastedText={pastedText}
                combinedSourceText={combinedSourceText}
                totalChars={totalChars}
                totalWords={totalWords}
                onAddFiles={handleAddFiles}
                onRemoveFile={handleRemoveFile}
                onReadScannedPdfWithVision={(id) =>
                  void handleReadScannedPdfWithVision(id)
                }
                onPastedTextChange={setPastedText}
                onReportError={(msg) => {
                  setRetryAction(null);
                  setErrorMsg(msg);
                }}
                onNext={() => goToStep(2)}
              />
            )}

            {step === 2 && (
              <StepPaperDetails
                config={config}
                schoolSettings={schoolSettings}
                templates={templates}
                selectedTemplateId={selectedTemplateId}
                onSelectTemplate={handleSelectTemplate}
                onDuplicateTemplate={handleDuplicateTemplate}
                onDeleteTemplate={handleDeleteTemplate}
                onUpdateConfig={updateConfig}
                onChangeLanguage={handleChangeLanguage}
                onUpdateMarksBox={handleUpdateMarksBox}
                onBack={() => setStep(1)}
                onNext={() => goToStep(3)}
              />
            )}

            {step === 3 && (
              <StepMarksSetup
                config={config}
                marksBreakdown={marksBreakdown}
                templates={templates}
                selectedTemplateId={selectedTemplateId}
                isGenerating={isGenerating}
                generationStatus={generationStatus}
                onUpdateSections={handleUpdateSections}
                onSyncWrittenMarks={handleSyncWrittenMarks}
                onSaveTemplate={handleSaveTemplate}
                onDuplicateTemplate={handleDuplicateTemplate}
                onBack={() => setStep(2)}
                onGenerate={() => void generatePaper()}
              />
            )}

            {step === 4 && paperData && (
              <ExamPaperView
                paperData={paperData}
                schoolSettings={schoolSettings}
                isGenerating={isGenerating}
                generationStatus={generationStatus}
                regeneratingKey={regeneratingKey}
                isSavedForChecking={Boolean(currentSavedPaperId)}
                onSaveForChecking={() => void handleSaveForChecking()}
                onGoToCheckPapers={() => {
                  if (currentSavedPaperId) {
                    setSelectedPaperId(currentSavedPaperId);
                  }
                  switchTab('check');
                }}
                onBackToSetup={() => setStep(3)}
                onRegeneratePaper={() => void generatePaper()}
                onRegenerateBlock={(secId, blkId) =>
                  void handleRegenerateBlock(secId, blkId)
                }
                onRegenerateQuestion={(cat, idx) =>
                  void regenerateSingleQuestion(cat, idx)
                }
                onUpdatePaper={handleUpdatePaper}
                onReportError={(msg) => {
                  setRetryAction(null);
                  setErrorMsg(msg);
                }}
              />
            )}
          </>
        )}

        {/* TAB 2: CHECK PAPERS */}
        {activeTab === 'check' && (
          <CheckPapersWorkspace
            key={`${selectedPaperId || 'none'}-${editingResult?.id || 'new'}`}
            savedPapers={savedPapers}
            selectedPaperId={selectedPaperId}
            editingResult={editingResult}
            onSelectPaper={(id) => {
              setEditingResult(null);
              setSelectedPaperId(id);
            }}
            onDeleteSavedPaper={(id) => void handleDeleteSavedPaper(id)}
            onSaveStudentResult={handleSaveStudentResult}
            onClearEditingResult={() => setEditingResult(null)}
            onGoToGenerate={() => switchTab('generate')}
            onGoToResults={(paperId) => {
              setSelectedPaperId(paperId);
              switchTab('results');
            }}
            onReportError={(msg, retryFn) => {
              setErrorMsg(msg);
              setRetryAction(() => retryFn || null);
              const waitMatch = msg.match(/wait\s+(\d+)s/i);
              setRetryCountdown(waitMatch ? Number(waitMatch[1]) : 0);
            }}
          />
        )}

        {/* TAB 3: RESULTS */}
        {activeTab === 'results' && (
          <ResultsDashboard
            savedPapers={savedPapers}
            selectedPaperId={selectedPaperId}
            studentResults={studentResults}
            onSelectPaper={setSelectedPaperId}
            onDeleteResult={(id) => void handleDeleteStudentResult(id)}
            onEditResult={(result) => {
              setSelectedPaperId(result.paperId);
              setEditingResult(result);
              setActiveTab('check');
            }}
            onGoToCheckPapers={() => switchTab('check')}
            onReportError={(msg) => {
              setRetryAction(null);
              setErrorMsg(msg);
            }}
          />
        )}

        {/* TAB 4: SCHOOL SETTINGS */}
        {activeTab === 'settings' && (
          <SchoolSettingsPage
            settings={schoolSettings}
            onSaveSettings={handleSaveSchoolSettings}
            onApplyToCurrentPaper={handleApplySettingsToCurrentPaper}
          />
        )}
      </main>
    </div>
  );
}
