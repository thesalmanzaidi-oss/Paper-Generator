import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  ChevronDown,
  ChevronUp,
  Copy,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  getDisplayTermSession,
  type DifficultyLevel,
  type ExamTermOption,
  type MarksBreakdown,
  type PaperConfig,
  type PaperLanguage,
  type PaperTemplate,
  type SchoolSettings,
  type SubjectCategory,
} from '../types/paper';

interface StepPaperDetailsProps {
  config: PaperConfig;
  marksBreakdown: MarksBreakdown;
  schoolSettings: SchoolSettings;
  templates: PaperTemplate[];
  selectedTemplateId: string;
  isGenerating: boolean;
  generationStatus: string;
  onSelectTemplate: (templateId: string) => void;
  onDuplicateTemplate: (templateId: string) => void;
  onDeleteTemplate: (templateId: string) => void;
  onUpdateConfig: <K extends keyof PaperConfig>(field: K, value: PaperConfig[K]) => void;
  onChangeLanguage: (language: PaperLanguage) => void;
  onChangeCategory: (category: SubjectCategory) => void;
  onUpdateMarksBox: (field: 'hw' | 'r' | 'w' | 't', value: number) => void;
  onBack: () => void;
  onNext: () => void;
  onGenerateNow: () => void;
}

const EXAM_TERMS: ExamTermOption[] = [
  'Mid-Term',
  'Final-Term',
  'First Term',
  'Send-up',
  'Custom',
];

const DIFFICULTIES: DifficultyLevel[] = ['Easy', 'Medium', 'Hard', 'Mixed'];
const LANGUAGES: PaperLanguage[] = [
  'Urdu',
  'English',
  'Sindhi',
  'Roman Urdu',
  'Other',
];

export const StepPaperDetails: React.FC<StepPaperDetailsProps> = ({
  config,
  marksBreakdown,
  schoolSettings,
  templates,
  selectedTemplateId,
  isGenerating,
  generationStatus,
  onSelectTemplate,
  onDuplicateTemplate,
  onDeleteTemplate,
  onUpdateConfig,
  onChangeLanguage,
  onChangeCategory,
  onUpdateMarksBox,
  onBack,
  onNext,
  onGenerateNow,
}) => {
  const [isPatternExpanded, setIsPatternExpanded] = useState(false);

  const termBanner = getDisplayTermSession(config);
  const currentDirection =
    config.direction ||
    (config.language === 'Sindhi' ||
    (config.language === 'Urdu' && schoolSettings.defaultUrduRtl)
      ? 'rtl'
      : 'ltr');
  const category = config.category || 'general';

  return (
    <section className="bg-white rounded-xl border border-slate-200 p-5 sm:p-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="space-y-1">
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            Quick Paper Setup
          </h2>
          <p className="text-sm text-slate-600">
            Confirm Term, Class, Subject, Chapters, and Marks Box — your matching{' '}
            <strong className="text-slate-900">
              {category === 'linguistic' ? 'Linguistic' : 'General'} ({config.language})
            </strong>{' '}
            pattern ({marksBreakdown.grandSum} marks across {config.sections?.length || 0} sections) is pre-loaded.
          </p>
        </div>
      </div>

      {/* Primary Quick Setup Fields: Exam Term, Session, Class, Subject, Chapters, Marks Box */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div>
          <label
            htmlFor="exam-term"
            className="block text-sm font-semibold text-slate-800 mb-1.5"
          >
            Exam Term
          </label>
          <select
            id="exam-term"
            value={config.examTerm}
            onChange={(e) =>
              onUpdateConfig('examTerm', e.target.value as ExamTermOption)
            }
            className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
          >
            {EXAM_TERMS.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>

        {config.examTerm === 'Custom' ? (
          <div>
            <label
              htmlFor="custom-term"
              className="block text-sm font-semibold text-slate-800 mb-1.5"
            >
              Custom Term Name
            </label>
            <input
              id="custom-term"
              type="text"
              value={config.customTerm}
              onChange={(e) => onUpdateConfig('customTerm', e.target.value)}
              placeholder="e.g., Monthly Test / Pre-Board"
              className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
            />
          </div>
        ) : (
          <div>
            <label
              htmlFor="exam-session"
              className="block text-sm font-semibold text-slate-800 mb-1.5"
            >
              Session
            </label>
            <input
              id="exam-session"
              type="text"
              value={config.session}
              onChange={(e) => onUpdateConfig('session', e.target.value)}
              placeholder="2026-27"
              className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-mono-tabular text-slate-900 focus:border-sky-600 focus:outline-none"
            />
          </div>
        )}

        <div className="flex flex-col justify-end">
          <div className="min-h-[44px] px-3.5 py-2 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
            <span className="text-xs text-slate-500">Header Text:</span>
            <span className="text-sm font-paper-english italic font-semibold text-slate-900">
              {termBanner}
            </span>
          </div>
        </div>

        {config.examTerm === 'Custom' && (
          <div>
            <label
              htmlFor="exam-session-custom"
              className="block text-sm font-semibold text-slate-800 mb-1.5"
            >
              Session
            </label>
            <input
              id="exam-session-custom"
              type="text"
              value={config.session}
              onChange={(e) => onUpdateConfig('session', e.target.value)}
              placeholder="2026-27"
              className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-mono-tabular text-slate-900 focus:border-sky-600 focus:outline-none"
            />
          </div>
        )}
      </div>

      {/* Class, Subject, Chapters, Marks Box */}
      <div className="pt-4 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label
            htmlFor="class-name"
            className="block text-sm font-medium text-slate-700 mb-1.5"
          >
            Class / Grade
          </label>
          <input
            id="class-name"
            type="text"
            value={config.className}
            onChange={(e) => onUpdateConfig('className', e.target.value)}
            placeholder="e.g., VII"
            className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor="subject-name"
            className="block text-sm font-medium text-slate-700 mb-1.5"
          >
            Subject (shown centered above double line)
          </label>
          <input
            id="subject-name"
            type="text"
            dir="auto"
            value={config.subject}
            onChange={(e) => onUpdateConfig('subject', e.target.value)}
            placeholder="e.g., اردو or Science"
            className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor="chapters-name"
            className="block text-sm font-medium text-slate-700 mb-1.5"
          >
            Chapter(s) / Syllabus Scope
          </label>
          <input
            id="chapters-name"
            type="text"
            dir="auto"
            value={config.chapters}
            onChange={(e) => onUpdateConfig('chapters', e.target.value)}
            placeholder="e.g., اسباق 1 تا 4 / Chapters 1-3"
            className="w-full min-h-[44px] rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1.5">
            Marks Box (W = Written Paper Total)
          </label>
          <div className="grid grid-cols-4 gap-2">
            <div>
              <span className="text-[11px] font-semibold text-slate-500 block">
                H.W
              </span>
              <input
                type="number"
                min={0}
                value={config.marksBox?.hw ?? 10}
                onChange={(e) =>
                  onUpdateMarksBox('hw', Math.max(0, Number(e.target.value) || 0))
                }
                className="w-full min-h-[40px] rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm font-mono-tabular"
              />
            </div>
            <div>
              <span className="text-[11px] font-semibold text-slate-500 block">
                R
              </span>
              <input
                type="number"
                min={0}
                value={config.marksBox?.r ?? 10}
                onChange={(e) =>
                  onUpdateMarksBox('r', Math.max(0, Number(e.target.value) || 0))
                }
                className="w-full min-h-[40px] rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm font-mono-tabular"
              />
            </div>
            <div>
              <span className="text-[11px] font-semibold text-sky-800 block">
                W (Paper)
              </span>
              <input
                type="number"
                min={1}
                value={config.marksBox?.w ?? config.totalMarks}
                onChange={(e) =>
                  onUpdateMarksBox('w', Math.max(1, Number(e.target.value) || 1))
                }
                className="w-full min-h-[40px] rounded-lg border border-sky-400 bg-sky-50/40 px-2.5 py-1.5 text-sm font-mono-tabular font-semibold"
              />
            </div>
            <div>
              <span className="text-[11px] font-semibold text-slate-700 block">
                T (Total)
              </span>
              <input
                type="number"
                min={1}
                value={config.marksBox?.t ?? 100}
                onChange={(e) =>
                  onUpdateMarksBox('t', Math.max(1, Number(e.target.value) || 1))
                }
                className="w-full min-h-[40px] rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm font-mono-tabular font-bold"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Linguistic Grammar Mode Toggle */}
      {category === 'linguistic' && (
        <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
          <label className="flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(config.grammarOnlyFromFile)}
              onChange={(e) =>
                onUpdateConfig('grammarOnlyFromFile', e.target.checked)
              }
              className="mt-0.5 rounded border-slate-300 text-sky-700"
            />
            <span className="text-xs sm:text-sm text-slate-800">
              <strong className="font-semibold text-slate-900">
                Grammar &amp; composition only from uploaded file content
              </strong>
              <span className="block text-xs text-slate-500 mt-0.5">
                When unchecked (default), comprehension &amp; literature questions come strictly from your file while grammar/composition may include standard class-level items.
              </span>
            </span>
          </label>
        </div>
      )}

      {/* Collapsible Advanced Customization & Saved Templates */}
      <div className="rounded-xl border border-slate-200 overflow-hidden">
        <button
          type="button"
          onClick={() => setIsPatternExpanded((v) => !v)}
          className="w-full px-4 py-3 bg-slate-50 hover:bg-slate-100 flex items-center justify-between text-sm font-semibold text-slate-800 transition-colors"
        >
          <span>
            Customize Pattern, Language, Direction &amp; Saved Templates (Optional)
          </span>
          {isPatternExpanded ? (
            <ChevronUp className="w-4 h-4 text-slate-500" />
          ) : (
            <ChevronDown className="w-4 h-4 text-slate-500" />
          )}
        </button>

        {isPatternExpanded && (
          <div className="p-4 sm:p-5 space-y-5 bg-white border-t border-slate-200">
            {/* Saved Templates */}
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <Bookmark className="w-4 h-4 text-sky-700" />
                  <span>Load Saved Template</span>
                </div>
                <span className="text-xs text-slate-500">
                  Reuses sections, question types &amp; marks box
                </span>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <select
                  value={selectedTemplateId}
                  onChange={(e) => onSelectTemplate(e.target.value)}
                  className="flex-1 min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:outline-none"
                >
                  <option value="">-- Choose a saved template --</option>
                  {templates.map((tpl) => (
                    <option key={tpl.id} value={tpl.id}>
                      {tpl.name} ({tpl.config.className} · {tpl.config.subject} · W=
                      {tpl.config.marksBox?.w ?? tpl.config.totalMarks})
                    </option>
                  ))}
                </select>

                {selectedTemplateId && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onDuplicateTemplate(selectedTemplateId)}
                      className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Duplicate</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteTemplate(selectedTemplateId)}
                      className="min-h-[42px] min-w-[42px] inline-flex items-center justify-center rounded-lg border border-red-200 bg-white hover:bg-red-50 text-red-700 transition-colors"
                      title="Delete template"
                      aria-label="Delete selected template"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* School Name, Time Allowed, Category */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  School Name
                </label>
                <input
                  type="text"
                  value={config.schoolName}
                  onChange={(e) => onUpdateConfig('schoolName', e.target.value)}
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Time Allowed
                </label>
                <input
                  type="text"
                  value={config.timeAllowed}
                  onChange={(e) => onUpdateConfig('timeAllowed', e.target.value)}
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Subject Category
                </label>
                <select
                  value={category}
                  onChange={(e) =>
                    onChangeCategory(e.target.value as SubjectCategory)
                  }
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                >
                  <option value="linguistic">Linguistic (Language &amp; Literature)</option>
                  <option value="general">General (Science, Math, S.St, GK)</option>
                </select>
              </div>
            </div>

            {/* Difficulty, Language & Direction */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-800">
                  Difficulty Level
                </label>
                <div className="grid grid-cols-4 gap-1 p-1 bg-slate-100 rounded-lg">
                  {DIFFICULTIES.map((level) => {
                    const active = config.difficulty === level;
                    return (
                      <button
                        key={level}
                        type="button"
                        onClick={() => onUpdateConfig('difficulty', level)}
                        className={`min-h-[36px] px-2 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {level}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-800">
                  Language of Paper
                </label>
                <select
                  value={config.language}
                  onChange={(e) =>
                    onChangeLanguage(e.target.value as PaperLanguage)
                  }
                  className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                >
                  {LANGUAGES.map((lang) => (
                    <option key={lang} value={lang}>
                      {lang}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-800">
                  Text Direction
                </label>
                <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => onUpdateConfig('direction', 'rtl')}
                    className={`min-h-[36px] px-2 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      currentDirection === 'rtl'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    RTL (Right-to-Left)
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateConfig('direction', 'ltr')}
                    className={`min-h-[36px] px-2 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      currentDirection === 'ltr'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    LTR (Left-to-Right)
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Navigation */}
      <div className="pt-4 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          disabled={isGenerating}
          className="min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 font-medium text-sm transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back</span>
        </button>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <button
            type="button"
            onClick={onNext}
            disabled={isGenerating}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-semibold text-sm transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <span>Next: Chapter × Portion Planner</span>
            <ArrowRight className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onGenerateNow}
            disabled={isGenerating || !marksBreakdown.matchesTarget}
            className="min-h-[44px] inline-flex items-center justify-center gap-2 px-6 py-2 rounded-lg bg-sky-700 hover:bg-sky-800 text-white font-semibold text-sm transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            {isGenerating ? (
              <>
                <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                <span>{generationStatus || 'Generating Paper...'}</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                <span>Generate Exam Paper</span>
              </>
            )}
          </button>
        </div>
      </div>
    </section>
  );
};
