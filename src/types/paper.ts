export type PaperType = 'Objective only' | 'Subjective only' | 'Both';
export type DifficultyLevel = 'Easy' | 'Medium' | 'Hard' | 'Mixed';
export type PaperLanguage = 'English' | 'Urdu' | 'Sindhi' | 'Roman Urdu' | 'Other';
export type SubjectCategory = 'linguistic' | 'general';

export type DetectedContentType =
  | 'prose lesson'
  | 'poem'
  | 'grammar'
  | 'exercises'
  | 'science concepts'
  | 'numerical problems'
  | 'mixed';

export type ExamTermOption =
  | 'Mid-Term'
  | 'Final-Term'
  | 'First Term'
  | 'Send-up'
  | 'Custom';

export type QuestionCategory =
  | 'mcqs'
  | 'fillInTheBlanks'
  | 'trueFalse'
  | 'shortQuestions'
  | 'longQuestions';

export type QuestionBlockType =
  | 'comprehension'
  | 'makeSentences'
  | 'proverbs'
  | 'plurals'
  | 'sentenceTypes'
  | 'wordMeanings'
  | 'centralIdea'
  | 'synonymsAntonyms'
  | 'translation'
  | 'tensesGrammar'
  | 'composition'
  | 'shortQuestions'
  | 'longQuestions'
  | 'mcqs'
  | 'fillInTheBlanks'
  | 'trueFalse'
  | 'matchColumns'
  | 'numericalProblems'
  | 'scienceReasons'
  | 'diagramLabel'
  | 'referenceContext';

export interface MarksBox {
  hw: number;
  r: number;
  w: number;
  t: number;
}

export interface SchoolSettings {
  schoolName: string;
  logoDataUrl: string;
  defaultSession: string;
  defaultMarksBox: MarksBox;
  defaultUrduRtl: boolean;
}

export interface QuestionBlockConfig {
  id: string;
  type: QuestionBlockType;
  customHeading?: string;
  itemCount: number;
  attemptCount?: number;
  hasOrChoice?: boolean;
  totalMarks: number;
  lineLimit?: number;
}

export interface PaperSectionConfig {
  id: string;
  title: string;
  blocks: QuestionBlockConfig[];
}

export interface FileDetectionEntry {
  fileId?: string;
  fileName: string;
  subject: string;
  language: PaperLanguage;
  category: SubjectCategory;
  confidence: number;
  chapters: string[];
}

export interface SubjectDetectionResult {
  subject: string;
  language: PaperLanguage;
  category: SubjectCategory;
  contentType: DetectedContentType;
  chapters: string[];
  classLevelGuess: string;
  confidence: number;
  reason: string;
  mixedSubjectsDetected?: boolean;
  fileDetections?: FileDetectionEntry[];
}

export interface PatternProfile {
  id: string;
  category: SubjectCategory;
  language?: PaperLanguage;
  subjectHint?: string;
  name: string;
  description: string;
  sections: PaperSectionConfig[];
  defaultTotalMarks: number;
  defaultTimeAllowed: string;
  updatedAt: string;
}

export interface PaperValidationIssue {
  id: string;
  severity: 'warning' | 'fixed';
  message: string;
}

export interface PaperTemplate {
  id: string;
  name: string;
  updatedAt: string;
  config: PaperConfig;
}

export type SourceFileType = 'TXT' | 'DOCX' | 'PDF';
export type FileExtractionStatus = 'ready' | 'scanned' | 'extracting_vision' | 'error';

export interface UploadedTextFile {
  id: string;
  name: string;
  fileType: SourceFileType;
  size: number;
  content: string;
  pageCount?: number;
  status: FileExtractionStatus;
  statusMessage?: string;
  rawFile?: File;
}

export interface PaperConfig {
  paperType: PaperType;
  category?: SubjectCategory;
  contentType?: DetectedContentType;
  grammarOnlyFromFile?: boolean;
  schoolName: string;
  schoolLogoDataUrl?: string;
  examTerm: ExamTermOption;
  customTerm: string;
  session: string;
  className: string;
  subject: string;
  chapters: string;
  marksBox: MarksBox;
  totalMarks: number;
  timeAllowed: string;
  difficulty: DifficultyLevel;
  language: PaperLanguage;
  direction?: 'rtl' | 'ltr';
  sections: PaperSectionConfig[];
  // Synchronized legacy fields for Check Papers & Bubble Sheet compatibility
  mcqCount: number;
  mcqMarks: number;
  fibCount: number;
  fibMarks: number;
  tfCount: number;
  tfMarks: number;
  shortTotal: number;
  shortAttempt: number;
  shortMarks: number;
  longTotal: number;
  longAttempt: number;
  longMarks: number;
}

export interface McqOptions {
  A: string;
  B: string;
  C: string;
  D: string;
}

export interface McqQuestion {
  id: string;
  question: string;
  options: McqOptions;
  correctOption: 'A' | 'B' | 'C' | 'D';
  marks: number;
}

export interface FillBlankQuestion {
  id: string;
  question: string;
  answer: string;
  marks: number;
}

export interface TrueFalseQuestion {
  id: string;
  statement: string;
  answer: string;
  marks: number;
}

export interface SubjectiveQuestion {
  id: string;
  question: string;
  answer: string;
  marks: number;
}

export interface GeneratedSubItem {
  id: string;
  prompt: string;
  answer: string;
  orPrompt?: string;
  orAnswer?: string;
  options?: McqOptions;
  correctOption?: 'A' | 'B' | 'C' | 'D';
}

export interface GeneratedQuestionBlock {
  id: string;
  type: QuestionBlockType;
  questionNumber: number;
  headingPrompt: string;
  passage?: string;
  attemptCount?: number;
  hasOrChoice?: boolean;
  lineLimit?: number;
  totalMarks: number;
  subItems: GeneratedSubItem[];
  modelAnswer?: string;
}

export interface GeneratedSection {
  id: string;
  title: string;
  blocks: GeneratedQuestionBlock[];
}

export interface PaperData {
  meta: PaperConfig;
  sections?: GeneratedSection[];
  validationIssues?: PaperValidationIssue[];
  objective: {
    mcqs: McqQuestion[];
    fillInTheBlanks: FillBlankQuestion[];
    trueFalse: TrueFalseQuestion[];
  };
  subjective: {
    shortQuestions: SubjectiveQuestion[];
    longQuestions: SubjectiveQuestion[];
  };
}

export interface MarksBreakdown {
  mcqTotal: number;
  fibTotal: number;
  tfTotal: number;
  objectiveSum: number;
  shortSum: number;
  longSum: number;
  subjectiveSum: number;
  grandSum: number;
  targetWritten: number;
  matchesTarget: boolean;
  sectionSums: Record<string, number>;
}

export interface QuestionBlockTypeMeta {
  type: QuestionBlockType;
  label: string;
  urduLabel: string;
  sindhiLabel: string;
  categoryGroup:
    | 'Language & Grammar'
    | 'Literature & Comprehension'
    | 'Objective'
    | 'General & STEM';
  defaultUrduHeading: string;
  defaultSindhiHeading: string;
  defaultEnglishHeading: string;
  defaultItemCount: number;
  defaultMarks: number;
  defaultLineLimit: number;
  supportsAttemptCount: boolean;
  supportsOrChoice?: boolean;
  supportsLineLimit: boolean;
  hasSingleQuestionOnly?: boolean;
}

export const QUESTION_BLOCK_CATALOG: QuestionBlockTypeMeta[] = [
  {
    type: 'comprehension',
    label: 'Comprehension Passage',
    urduLabel: 'تفہیم',
    sindhiLabel: 'تفھيم (عبارت پڙهي سوال حل ڪريو)',
    categoryGroup: 'Literature & Comprehension',
    defaultUrduHeading: 'درج ذیل عبارت کو غور سے پڑھیں اور آخر میں دیے گئے سوالات کے جوابات تحریر کریں۔',
    defaultSindhiHeading: 'هيٺ ڏنل عبارت غور سان پڙهو ۽ آخر ۾ ڏنل سوالن جا جواب لکو.',
    defaultEnglishHeading: 'Read the following passage carefully and answer the questions given below.',
    defaultItemCount: 5,
    defaultMarks: 10,
    defaultLineLimit: 0,
    supportsAttemptCount: false,
    supportsLineLimit: true,
  },
  {
    type: 'makeSentences',
    label: 'Make Sentences',
    urduLabel: 'جملے بنائیں',
    sindhiLabel: 'جملن ۾ استعمال',
    categoryGroup: 'Language & Grammar',
    defaultUrduHeading: 'درج ذیل الفاظ و محاورات کو اپنے جملوں میں اس طرح استعمال کریں کہ ان کا مفہوم واضح ہو جائے۔',
    defaultSindhiHeading: 'هيٺ ڏنل لفظن يا محاورن کي پنهنجن جملن ۾ استعمال ڪريو.',
    defaultEnglishHeading: 'Use the following words/phrases in meaningful sentences of your own.',
    defaultItemCount: 5,
    defaultMarks: 5,
    defaultLineLimit: 0,
    supportsAttemptCount: false,
    supportsLineLimit: false,
  },
  {
    type: 'proverbs',
    label: 'Proverbs (Complete & Meaning)',
    urduLabel: 'ضرب الامثال',
    sindhiLabel: 'پهاڪا ۽ اصطلاح',
    categoryGroup: 'Language & Grammar',
    defaultUrduHeading: 'درج ذیل ضرب الامثال مکمل کریں اور ان کے معنی تحریر کریں۔',
    defaultSindhiHeading: 'هيٺ ڏنل پهاڪا مڪمل ڪريو ۽ انهن جي معنيٰ لکو.',
    defaultEnglishHeading: 'Complete the following proverbs and write their meanings.',
    defaultItemCount: 5,
    defaultMarks: 5,
    defaultLineLimit: 0,
    supportsAttemptCount: false,
    supportsLineLimit: false,
  },
  {
    type: 'plurals',
    label: 'Plurals & Plural of Plurals',
    urduLabel: 'جمع اور جمع الجمع',
    sindhiLabel: 'واحد ۽ جمع',
    categoryGroup: 'Language & Grammar',
    defaultUrduHeading: 'درج ذیل الفاظ کی جمع اور جمع الجمع تحریر کریں۔',
    defaultSindhiHeading: 'هيٺ ڏنل لفظن جا جمع ۽ جمع الجمع لکو.',
    defaultEnglishHeading: 'Write the plurals and plural-of-plurals of the following words.',
    defaultItemCount: 4,
    defaultMarks: 8,
    defaultLineLimit: 0,
    supportsAttemptCount: false,
    supportsLineLimit: false,
  },
  {
    type: 'sentenceTypes',
    label: 'Positive, Negative & Interrogative',
    urduLabel: 'فعلِ مثبت، منفی، سوالیہ',
    sindhiLabel: 'مثبت، منفي ۽ سواليه جملا',
    categoryGroup: 'Language & Grammar',
    defaultUrduHeading: 'درج ذیل جملوں کو فعلِ مثبت، منفی اور سوالیہ میں تبدیل کریں (یا ہر قسم کی مثال لکھیں)۔',
    defaultSindhiHeading: 'هيٺ ڏنل جملن کي مثبت، منفي ۽ سواليه جملن ۾ تبديل ڪريو.',
    defaultEnglishHeading: 'Write or convert the following into Positive, Negative, and Interrogative sentences.',
    defaultItemCount: 3,
    defaultMarks: 6,
    defaultLineLimit: 0,
    supportsAttemptCount: false,
    supportsLineLimit: false,
  },
  {
    type: 'synonymsAntonyms',
    label: 'Synonyms & Antonyms',
    urduLabel: 'مترادف و متضاد الفاظ',
    sindhiLabel: 'هم معنيٰ ۽ ضد',
    categoryGroup: 'Language & Grammar',
    defaultUrduHeading: 'درج ذیل الفاظ کے مترادف اور متضاد تحریر کریں۔',
    defaultSindhiHeading: 'هيٺ ڏنل لفظن جا هم معنيٰ ۽ ضد لکو.',
    defaultEnglishHeading: 'Write synonyms and antonyms for the following words.',
    defaultItemCount: 5,
    defaultMarks: 5,
    defaultLineLimit: 0,
    supportsAttemptCount: false,
    supportsLineLimit: false,
  },
  {
    type: 'translation',
    label: 'Translation',
    urduLabel: 'ترجمہ',
    sindhiLabel: 'ترجمو',
    categoryGroup: 'Language & Grammar',
    defaultUrduHeading: 'درج ذیل عبارت یا جملوں کا بامحاورہ ترجمہ تحریر کریں۔',
    defaultSindhiHeading: 'هيٺ ڏنل جملن يا عبارت جو ترجمو ڪريو.',
    defaultEnglishHeading: 'Translate the following sentences/passage accurately.',
    defaultItemCount: 5,
    defaultMarks: 5,
    defaultLineLimit: 0,
    supportsAttemptCount: false,
    supportsLineLimit: false,
  },
  {
    type: 'tensesGrammar',
    label: 'Tenses & Parts of Speech',
    urduLabel: 'قواعد / زمانے اور اجزائے کلام',
    sindhiLabel: 'گرامر (زمان ۽ لفظن جا قسم)',
    categoryGroup: 'Language & Grammar',
    defaultUrduHeading: 'درج ذیل قواعدی سوالات (زمانے / اجزائے کلام) حل کریں۔',
    defaultSindhiHeading: 'هيٺ ڏنل گرامر جا سوال حل ڪريو.',
    defaultEnglishHeading: 'Identify/transform the tenses or parts of speech as directed.',
    defaultItemCount: 5,
    defaultMarks: 5,
    defaultLineLimit: 0,
    supportsAttemptCount: false,
    supportsLineLimit: false,
  },
  {
    type: 'composition',
    label: 'Letter / Application / Essay',
    urduLabel: 'خط / درخواست / مضمون',
    sindhiLabel: 'خط / درخواست / مضمون',
    categoryGroup: 'Language & Grammar',
    defaultUrduHeading: 'درج ذیل موضوعات میں سے کسی ایک پر مضمون یا خط/درخواست تحریر کریں۔',
    defaultSindhiHeading: 'هيٺ ڏنل عنوانن مان ڪنهن هڪ تي مضمون يا خط/درخواست لکو.',
    defaultEnglishHeading: 'Write a letter, application, or short essay on the given topic.',
    defaultItemCount: 2,
    defaultMarks: 10,
    defaultLineLimit: 12,
    supportsAttemptCount: true,
    supportsOrChoice: true,
    supportsLineLimit: true,
  },
  {
    type: 'wordMeanings',
    label: 'Word Meanings',
    urduLabel: 'الفاظ کے معانی',
    sindhiLabel: 'لفظن جا معنيٰ',
    categoryGroup: 'Literature & Comprehension',
    defaultUrduHeading: 'درج ذیل الفاظ کے معانی تحریر کریں۔',
    defaultSindhiHeading: 'هيٺ ڏنل لفظن جا معنيٰ لکو.',
    defaultEnglishHeading: 'Write the meanings of the following words.',
    defaultItemCount: 6,
    defaultMarks: 6,
    defaultLineLimit: 0,
    supportsAttemptCount: false,
    supportsLineLimit: false,
  },
  {
    type: 'centralIdea',
    label: 'Central Idea of Poem',
    urduLabel: 'نظم کا مرکزی خیال',
    sindhiLabel: 'نظم جو مرڪزي خيال',
    categoryGroup: 'Literature & Comprehension',
    defaultUrduHeading: 'سبق/نظم کا مرکزی خیال تحریر کریں۔',
    defaultSindhiHeading: 'سبق يا نظم جو مرڪزي خيال لکو.',
    defaultEnglishHeading: 'Write the central idea / summary of the poem from the lesson.',
    defaultItemCount: 1,
    defaultMarks: 5,
    defaultLineLimit: 8,
    supportsAttemptCount: false,
    supportsLineLimit: true,
    hasSingleQuestionOnly: true,
  },
  {
    type: 'shortQuestions',
    label: 'Short Questions',
    urduLabel: 'مختصر سوالات',
    sindhiLabel: 'مختصر سوال',
    categoryGroup: 'Literature & Comprehension',
    defaultUrduHeading: 'درج ذیل مختصر سوالات کے جوابات تحریر کریں۔',
    defaultSindhiHeading: 'هيٺ ڏنل مختصر سوالن جا جواب لکو.',
    defaultEnglishHeading: 'Answer the following short questions.',
    defaultItemCount: 7,
    defaultMarks: 20,
    defaultLineLimit: 4,
    supportsAttemptCount: true,
    supportsLineLimit: true,
  },
  {
    type: 'longQuestions',
    label: 'Long Questions',
    urduLabel: 'تفصیلی سوالات',
    sindhiLabel: 'تفصيلي سوال',
    categoryGroup: 'Literature & Comprehension',
    defaultUrduHeading: 'درج ذیل تفصیلی سوالات کے جوابات تحریر کریں۔',
    defaultSindhiHeading: 'هيٺ ڏنل تفصيلي سوالن جا جواب لکو.',
    defaultEnglishHeading: 'Answer the following long questions in detail.',
    defaultItemCount: 3,
    defaultMarks: 15,
    defaultLineLimit: 8,
    supportsAttemptCount: true,
    supportsOrChoice: true,
    supportsLineLimit: true,
  },
  {
    type: 'mcqs',
    label: 'Multiple Choice Questions (MCQs)',
    urduLabel: 'کثیر الانتخابی سوالات',
    sindhiLabel: 'گهڻ چونڊيل سوال (MCQs)',
    categoryGroup: 'Objective',
    defaultUrduHeading: 'درست جواب کا انتخاب کریں۔',
    defaultSindhiHeading: 'صحيح جواب چونڊيو (MCQs).',
    defaultEnglishHeading: 'Choose the correct option (MCQs).',
    defaultItemCount: 10,
    defaultMarks: 10,
    defaultLineLimit: 0,
    supportsAttemptCount: false,
    supportsLineLimit: false,
  },
  {
    type: 'fillInTheBlanks',
    label: 'Fill in the Blanks',
    urduLabel: 'خالی جگہ پُر کریں',
    sindhiLabel: 'خالي جايون ڀريو',
    categoryGroup: 'Objective',
    defaultUrduHeading: 'مناسب الفاظ کی مدد سے خالی جگہ پُر کریں۔',
    defaultSindhiHeading: 'مناسب لفظن سان خالي جايون ڀريو.',
    defaultEnglishHeading: 'Fill in the blanks with suitable words.',
    defaultItemCount: 5,
    defaultMarks: 5,
    defaultLineLimit: 0,
    supportsAttemptCount: false,
    supportsLineLimit: false,
  },
  {
    type: 'trueFalse',
    label: 'True / False',
    urduLabel: 'صحیح / غلط',
    sindhiLabel: 'صحيح / غلط',
    categoryGroup: 'Objective',
    defaultUrduHeading: 'درج ذیل بیانات میں سے صحیح یا غلط کی نشاندہی کریں۔',
    defaultSindhiHeading: 'هيٺ ڏنل جملن مان صحيح يا غلط جي نشاندهي ڪريو.',
    defaultEnglishHeading: 'State whether the following statements are True or False.',
    defaultItemCount: 5,
    defaultMarks: 5,
    defaultLineLimit: 0,
    supportsAttemptCount: false,
    supportsLineLimit: false,
  },
  {
    type: 'matchColumns',
    label: 'Match the Columns',
    urduLabel: 'کالم ملائیں',
    sindhiLabel: 'ڪالم ملايو',
    categoryGroup: 'Objective',
    defaultUrduHeading: 'کالم (الف) کو کالم (ب) کے درست بیانات سے ملائیں۔',
    defaultSindhiHeading: 'ڪالم (الف) کي ڪالم (ب) سان ملايو.',
    defaultEnglishHeading: 'Match Column A with the correct items in Column B.',
    defaultItemCount: 5,
    defaultMarks: 5,
    defaultLineLimit: 0,
    supportsAttemptCount: false,
    supportsLineLimit: false,
  },
  {
    type: 'numericalProblems',
    label: 'Numerical / Problem-Solving',
    urduLabel: 'حسابی / عددی سوالات',
    sindhiLabel: 'حسابي / عددي سوال',
    categoryGroup: 'General & STEM',
    defaultUrduHeading: 'درج ذیل حسابی / عددی سوالات مرحلہ وار حل کریں۔',
    defaultSindhiHeading: 'هيٺ ڏنل حسابي سوال مرحليوار حل ڪريو.',
    defaultEnglishHeading: 'Solve the following numerical/mathematical problems step by step.',
    defaultItemCount: 4,
    defaultMarks: 16,
    defaultLineLimit: 6,
    supportsAttemptCount: true,
    supportsOrChoice: true,
    supportsLineLimit: true,
  },
  {
    type: 'scienceReasons',
    label: 'Definitions, Reasons & Diagrams',
    urduLabel: 'تعریفیں، وجوہات اور فرق / خاکے',
    sindhiLabel: 'تعريفون، سبب، فرق ۽ خاڪا',
    categoryGroup: 'General & STEM',
    defaultUrduHeading: 'درج ذیل تعریفیں، سائنسی وجوہات (کیوں)، فرق یا خاکے پر مبنی سوالات حل کریں۔',
    defaultSindhiHeading: 'هيٺ ڏنل تعريفون، سبب (ڇو)، فرق يا شڪل تي ٻڌل سوال حل ڪريو.',
    defaultEnglishHeading: 'Answer the following definitions, scientific reasons ("Why"), differences, or diagram-based questions.',
    defaultItemCount: 5,
    defaultMarks: 15,
    defaultLineLimit: 4,
    supportsAttemptCount: true,
    supportsLineLimit: true,
  },
  {
    type: 'diagramLabel',
    label: 'Diagram / Labeling',
    urduLabel: 'خاکہ اور لیبلنگ',
    sindhiLabel: 'شڪل ۽ ليبلنگ',
    categoryGroup: 'General & STEM',
    defaultUrduHeading: 'درج ذیل خاکوں سے متعلق سوالات کے جوابات دیں یا اجزاء کے نام (لیبل) تحریر کریں۔',
    defaultSindhiHeading: 'هيٺ ڏنل شڪلين جا حصا سڃاڻو يا لاڳاپيل سوال حل ڪريو.',
    defaultEnglishHeading: 'Answer the following diagram / labeling questions based on the text.',
    defaultItemCount: 2,
    defaultMarks: 8,
    defaultLineLimit: 5,
    supportsAttemptCount: true,
    supportsOrChoice: true,
    supportsLineLimit: true,
  },
  {
    type: 'referenceContext',
    label: 'Reference / Map / Source-Based',
    urduLabel: 'حوالہ / نقشہ یا ماخذ پر مبنی سوالات',
    sindhiLabel: 'حوالي / نقشي تي ٻڌل سوال',
    categoryGroup: 'General & STEM',
    defaultUrduHeading: 'سبق یا دیے گئے حوالے/نقشے کی روشنی میں درج ذیل سوالات کے جوابات دیں۔',
    defaultSindhiHeading: 'ڏنل حوالي يا نقشي جي روشني ۾ هيٺين سوالن جا جواب ڏيو.',
    defaultEnglishHeading: 'Answer the following reference, map, or source-based questions from the text.',
    defaultItemCount: 3,
    defaultMarks: 12,
    defaultLineLimit: 5,
    supportsAttemptCount: true,
    supportsOrChoice: true,
    supportsLineLimit: true,
  },
];

export function getBlockTypeMeta(type: QuestionBlockType): QuestionBlockTypeMeta {
  return (
    QUESTION_BLOCK_CATALOG.find((item) => item.type === type) ||
    QUESTION_BLOCK_CATALOG[7]
  );
}

export function suggestLineLimitForMarks(
  type: QuestionBlockType,
  totalMarks: number,
  itemCount: number,
  attemptCount?: number
): number {
  const meta = getBlockTypeMeta(type);
  if (!meta.supportsLineLimit) return 0;
  if (type === 'centralIdea') {
    return totalMarks >= 5 ? 8 : 5;
  }
  const effectiveItems = Math.max(1, attemptCount || itemCount || 1);
  const perQuestionMarks = totalMarks / effectiveItems;
  if (type === 'longQuestions') {
    return perQuestionMarks >= 7 ? 10 : 8;
  }
  if (type === 'shortQuestions') {
    return perQuestionMarks >= 4 ? 5 : 4;
  }
  if (type === 'comprehension') {
    return 0;
  }
  return 0;
}

export function createDefaultUrduSections(): PaperSectionConfig[] {
  return [
    {
      id: 'sec-urdu-1',
      title: 'حصہ اول : اردو زبان',
      blocks: [
        {
          id: 'blk-1',
          type: 'comprehension',
          itemCount: 5,
          totalMarks: 10,
          lineLimit: 0,
        },
        {
          id: 'blk-2',
          type: 'makeSentences',
          itemCount: 5,
          totalMarks: 5,
          lineLimit: 0,
        },
        {
          id: 'blk-3',
          type: 'proverbs',
          itemCount: 5,
          totalMarks: 5,
          lineLimit: 0,
        },
        {
          id: 'blk-4',
          type: 'plurals',
          itemCount: 4,
          totalMarks: 8,
          lineLimit: 0,
        },
        {
          id: 'blk-5',
          type: 'sentenceTypes',
          itemCount: 3,
          totalMarks: 6,
          lineLimit: 0,
        },
      ],
    },
    {
      id: 'sec-urdu-2',
      title: 'حصہ دوم: اردو ادب',
      blocks: [
        {
          id: 'blk-6',
          type: 'wordMeanings',
          itemCount: 6,
          totalMarks: 6,
          lineLimit: 0,
        },
        {
          id: 'blk-7',
          type: 'centralIdea',
          itemCount: 1,
          totalMarks: 5,
          lineLimit: 8,
        },
        {
          id: 'blk-8',
          type: 'shortQuestions',
          itemCount: 7,
          attemptCount: 5,
          totalMarks: 20,
          lineLimit: 4,
        },
        {
          id: 'blk-9',
          type: 'longQuestions',
          itemCount: 3,
          attemptCount: 2,
          totalMarks: 15,
          lineLimit: 8,
        },
      ],
    },
  ];
}

export function createDefaultEnglishSections(): PaperSectionConfig[] {
  return [
    {
      id: 'sec-eng-1',
      title: 'Section A: Objective & Language',
      blocks: [
        {
          id: 'blk-e1',
          type: 'mcqs',
          itemCount: 10,
          totalMarks: 10,
          lineLimit: 0,
        },
        {
          id: 'blk-e2',
          type: 'fillInTheBlanks',
          itemCount: 5,
          totalMarks: 5,
          lineLimit: 0,
        },
        {
          id: 'blk-e3',
          type: 'trueFalse',
          itemCount: 5,
          totalMarks: 5,
          lineLimit: 0,
        },
      ],
    },
    {
      id: 'sec-eng-2',
      title: 'Section B: Subjective',
      blocks: [
        {
          id: 'blk-e4',
          type: 'shortQuestions',
          itemCount: 7,
          attemptCount: 5,
          totalMarks: 20,
          lineLimit: 4,
        },
        {
          id: 'blk-e5',
          type: 'longQuestions',
          itemCount: 3,
          attemptCount: 2,
          totalMarks: 10,
          lineLimit: 8,
        },
      ],
    },
  ];
}

export const MAX_RECOMMENDED_CHARS = 300_000;
export const MAX_HARD_CHARS = 800_000;

export const DEFAULT_MARKS_BOX: MarksBox = {
  hw: 10,
  r: 10,
  w: 80,
  t: 100,
};

export const DEFAULT_CONFIG: PaperConfig = {
  paperType: 'Both',
  schoolName: 'The Peak School',
  examTerm: 'Mid-Term',
  customTerm: '',
  session: '2026-27',
  className: 'VII',
  subject: 'اردو',
  chapters: 'اسباق 1 تا 4',
  marksBox: { ...DEFAULT_MARKS_BOX },
  totalMarks: 80,
  timeAllowed: '2 Hours',
  difficulty: 'Mixed',
  language: 'Urdu',
  direction: 'rtl',
  sections: createDefaultUrduSections(),
  mcqCount: 0,
  mcqMarks: 1,
  fibCount: 0,
  fibMarks: 1,
  tfCount: 0,
  tfMarks: 1,
  shortTotal: 7,
  shortAttempt: 5,
  shortMarks: 4,
  longTotal: 3,
  longAttempt: 2,
  longMarks: 7.5,
};

export function getDisplayTermSession(meta: Pick<PaperConfig, 'examTerm' | 'customTerm' | 'session'>): string {
  const term =
    meta.examTerm === 'Custom'
      ? (meta.customTerm || '').trim() || 'Term Exam'
      : meta.examTerm || 'Mid-Term';
  const session = (meta.session || '').trim();
  return session ? `${term} ${session}` : term;
}

export function syncLegacyCountsFromSections(config: PaperConfig): PaperConfig {
  const blocks = (config.sections || []).flatMap((s) => s.blocks || []);
  let mcqCount = 0;
  let mcqTotalMarks = 0;
  let fibCount = 0;
  let fibTotalMarks = 0;
  let tfCount = 0;
  let tfTotalMarks = 0;
  let shortTotal = 0;
  let shortAttempt = 0;
  let shortTotalMarks = 0;
  let longTotal = 0;
  let longAttempt = 0;
  let longTotalMarks = 0;

  for (const b of blocks) {
    if (b.type === 'mcqs') {
      mcqCount += b.itemCount;
      mcqTotalMarks += b.totalMarks;
    } else if (b.type === 'fillInTheBlanks') {
      fibCount += b.itemCount;
      fibTotalMarks += b.totalMarks;
    } else if (b.type === 'trueFalse') {
      tfCount += b.itemCount;
      tfTotalMarks += b.totalMarks;
    } else if (b.type === 'shortQuestions') {
      shortTotal += b.itemCount;
      shortAttempt += b.attemptCount ?? b.itemCount;
      shortTotalMarks += b.totalMarks;
    } else if (b.type === 'longQuestions') {
      longTotal += b.itemCount;
      longAttempt += b.attemptCount ?? b.itemCount;
      longTotalMarks += b.totalMarks;
    }
  }

  const hasObj =
    mcqCount + fibCount + tfCount > 0 ||
    blocks.some((b) => b.type === 'matchColumns');
  const hasSubj = blocks.some(
    (b) =>
      b.type !== 'mcqs' &&
      b.type !== 'fillInTheBlanks' &&
      b.type !== 'trueFalse' &&
      b.type !== 'matchColumns'
  );
  const paperType: PaperType =
    hasObj && hasSubj ? 'Both' : hasObj ? 'Objective only' : 'Subjective only';

  const writtenTarget = Number(config.marksBox?.w ?? config.totalMarks) || 0;

  return {
    ...config,
    paperType,
    totalMarks: writtenTarget,
    mcqCount,
    mcqMarks: mcqCount > 0 ? roundMarks(mcqTotalMarks / mcqCount) : 1,
    fibCount,
    fibMarks: fibCount > 0 ? roundMarks(fibTotalMarks / fibCount) : 1,
    tfCount,
    tfMarks: tfCount > 0 ? roundMarks(tfTotalMarks / tfCount) : 1,
    shortTotal,
    shortAttempt,
    shortMarks: shortAttempt > 0 ? roundMarks(shortTotalMarks / shortAttempt) : 2,
    longTotal,
    longAttempt,
    longMarks: longAttempt > 0 ? roundMarks(longTotalMarks / longAttempt) : 5,
  };
}

export function calculateMarksBreakdown(config: PaperConfig): MarksBreakdown {
  if (Array.isArray(config.sections) && config.sections.length > 0) {
    let mcqTotal = 0;
    let fibTotal = 0;
    let tfTotal = 0;
    let shortSum = 0;
    let longSum = 0;
    let objectiveSum = 0;
    let subjectiveSum = 0;
    const sectionSums: Record<string, number> = {};

    for (const sec of config.sections) {
      let secSum = 0;
      for (const blk of sec.blocks || []) {
        const m = Number(blk.totalMarks) || 0;
        secSum += m;
        if (blk.type === 'mcqs') {
          mcqTotal += m;
          objectiveSum += m;
        } else if (blk.type === 'fillInTheBlanks') {
          fibTotal += m;
          objectiveSum += m;
        } else if (blk.type === 'trueFalse') {
          tfTotal += m;
          objectiveSum += m;
        } else if (blk.type === 'matchColumns') {
          objectiveSum += m;
        } else if (blk.type === 'shortQuestions') {
          shortSum += m;
          subjectiveSum += m;
        } else if (blk.type === 'longQuestions') {
          longSum += m;
          subjectiveSum += m;
        } else {
          subjectiveSum += m;
        }
      }
      sectionSums[sec.id] = roundMarks(secSum);
    }

    const grandSum = roundMarks(objectiveSum + subjectiveSum);
    const targetWritten = roundMarks(
      Number(config.marksBox?.w ?? config.totalMarks) || 0
    );

    return {
      mcqTotal: roundMarks(mcqTotal),
      fibTotal: roundMarks(fibTotal),
      tfTotal: roundMarks(tfTotal),
      objectiveSum: roundMarks(objectiveSum),
      shortSum: roundMarks(shortSum),
      longSum: roundMarks(longSum),
      subjectiveSum: roundMarks(subjectiveSum),
      grandSum,
      targetWritten,
      matchesTarget: grandSum > 0 && Math.abs(grandSum - targetWritten) < 0.001,
      sectionSums,
    };
  }

  // Fallback for legacy saved papers without sections array
  const hasObj = config.paperType === 'Objective only' || config.paperType === 'Both';
  const hasSubj = config.paperType === 'Subjective only' || config.paperType === 'Both';

  const mcqTotal = hasObj ? (Number(config.mcqCount) || 0) * (Number(config.mcqMarks) || 0) : 0;
  const fibTotal = hasObj ? (Number(config.fibCount) || 0) * (Number(config.fibMarks) || 0) : 0;
  const tfTotal = hasObj ? (Number(config.tfCount) || 0) * (Number(config.tfMarks) || 0) : 0;
  const objectiveSum = roundMarks(mcqTotal + fibTotal + tfTotal);

  const shortSum = hasSubj
    ? (Number(config.shortAttempt) || 0) * (Number(config.shortMarks) || 0)
    : 0;
  const longSum = hasSubj
    ? (Number(config.longAttempt) || 0) * (Number(config.longMarks) || 0)
    : 0;
  const subjectiveSum = roundMarks(shortSum + longSum);

  const grandSum = roundMarks(objectiveSum + subjectiveSum);
  const target = roundMarks(Number(config.totalMarks) || 0);

  return {
    mcqTotal: roundMarks(mcqTotal),
    fibTotal: roundMarks(fibTotal),
    tfTotal: roundMarks(tfTotal),
    objectiveSum,
    shortSum: roundMarks(shortSum),
    longSum: roundMarks(longSum),
    subjectiveSum,
    grandSum,
    targetWritten: target,
    matchesTarget: grandSum > 0 && Math.abs(grandSum - target) < 0.001,
    sectionSums: {},
  };
}

function roundMarks(value: number): number {
  return Math.round(value * 100) / 100;
}

export interface LocalizedLabels {
  rollNo: string;
  studentName: string;
  dateLabel: string;
  classLabel: string;
  subjectLabel: string;
  chaptersLabel: string;
  timeLabel: string;
  totalMarksLabel: string;
  sectionA: string;
  sectionB: string;
  mcqHeading: string;
  fibHeading: string;
  tfHeading: string;
  shortHeading: string;
  longHeading: string;
  attemptInstruction: (attempt: number, total: number) => string;
  marksLabel: (m: number) => string;
  answerKeyTitle: string;
  mcqAnswerLabel: string;
}

export const PAPER_LABELS: Record<PaperLanguage, LocalizedLabels> = {
  English: {
    rollNo: 'Roll No:',
    studentName: 'Student Name:',
    dateLabel: 'Date:',
    classLabel: 'Class:',
    subjectLabel: 'Subject:',
    chaptersLabel: 'Chapter(s):',
    timeLabel: 'Time Allowed:',
    totalMarksLabel: 'Total Marks:',
    sectionA: 'Section A: Objective Type',
    sectionB: 'Section B: Subjective Type',
    mcqHeading: 'Q1. Choose the correct option (MCQs).',
    fibHeading: 'Fill in the blanks.',
    tfHeading: 'State whether True or False.',
    shortHeading: 'Short Answer Questions',
    longHeading: 'Long Answer Questions',
    attemptInstruction: (attempt, total) =>
      `Attempt any ${attempt} out of ${total} questions.`,
    marksLabel: (m) => `[${m} ${m === 1 ? 'Mark' : 'Marks'}]`,
    answerKeyTitle: 'Answer Key & Marking Scheme',
    mcqAnswerLabel: 'Multiple Choice Questions (MCQs)',
  },
  'Roman Urdu': {
    rollNo: 'Roll No:',
    studentName: 'Talib-e-Ilm ka Naam:',
    dateLabel: 'Tareekh:',
    classLabel: 'Jamaat:',
    subjectLabel: 'Mazmoon:',
    chaptersLabel: 'Asbaaq:',
    timeLabel: 'Waqt:',
    totalMarksLabel: 'Kul Number:',
    sectionA: 'Hissa Awwal: Maroozi (Objective)',
    sectionB: 'Hissa Dom: Inshaiya (Subjective)',
    mcqHeading: 'Sawal 1. Durust jawab ka intikhab karein (MCQs).',
    fibHeading: 'Khali jagah pur karein.',
    tfHeading: 'Sahih ya Ghalat batayein.',
    shortHeading: 'Mukhtasar Sawalat',
    longHeading: 'Tafseeli Sawalat',
    attemptInstruction: (attempt, total) =>
      `Kul ${total} mein se koi se ${attempt} sawalat hal karein.`,
    marksLabel: (m) => `[${m} Number]`,
    answerKeyTitle: 'Jawab Nama (Answer Key)',
    mcqAnswerLabel: 'Maroozi Sawalat (MCQs)',
  },
  Urdu: {
    rollNo: 'رول نمبر:',
    studentName: 'طالب علم کا نام:',
    dateLabel: 'تاریخ:',
    classLabel: 'جماعت:',
    subjectLabel: 'مضمون:',
    chaptersLabel: 'اسباق:',
    timeLabel: 'کل وقت:',
    totalMarksLabel: 'کل نمبر:',
    sectionA: 'حصہ اول: معروضی طرز',
    sectionB: 'حصہ دوم: انشائیہ طرز',
    mcqHeading: 'سوال نمبر 1۔ درست جواب کا انتخاب کریں۔',
    fibHeading: 'خالی جگہ پُر کریں۔',
    tfHeading: 'صحیح یا غلط کی نشاندہی کریں۔',
    shortHeading: 'مختصر سوالات',
    longHeading: 'تفصیلی سوالات',
    attemptInstruction: (attempt, total) =>
      `کل ${total} میں سے کوئی سے ${attempt} سوالات حل کریں۔`,
    marksLabel: (m) => `[${m} نمبر]`,
    answerKeyTitle: 'جواب نامہ (Answer Key)',
    mcqAnswerLabel: 'کثیر الانتخابی سوالات (MCQs)',
  },
  Sindhi: {
    rollNo: 'رول نمبر:',
    studentName: 'شاگرد جو نالو:',
    dateLabel: 'تاريخ:',
    classLabel: 'جماعت:',
    subjectLabel: 'مضمون:',
    chaptersLabel: 'سبق:',
    timeLabel: 'مقرر وقت:',
    totalMarksLabel: 'ڪل مارڪون:',
    sectionA: 'حصو الف: معروضي (Objective)',
    sectionB: 'حصو ب: انشائيه (Subjective)',
    mcqHeading: 'سوال 1. صحيح جواب چونڊيو (MCQs).',
    fibHeading: 'خالي جايون ڀريو.',
    tfHeading: 'صحيح يا غلط جي نشاندهي ڪريو.',
    shortHeading: 'مختصر سوال',
    longHeading: 'تفصيلي سوال',
    attemptInstruction: (attempt, total) =>
      `ڪل ${total} مان ڪي به ${attempt} سوال حل ڪريو.`,
    marksLabel: (m) => `[${m} مارڪون]`,
    answerKeyTitle: 'جواب نامو (Answer Key)',
    mcqAnswerLabel: 'گهڻ چونڊيل سوال (MCQs)',
  },
  Other: {
    rollNo: 'Roll No:',
    studentName: 'Student Name:',
    dateLabel: 'Date:',
    classLabel: 'Class:',
    subjectLabel: 'Subject:',
    chaptersLabel: 'Chapter(s):',
    timeLabel: 'Time Allowed:',
    totalMarksLabel: 'Total Marks:',
    sectionA: 'Section A: Objective Type',
    sectionB: 'Section B: Subjective Type',
    mcqHeading: 'Q1. Choose the correct option (MCQs).',
    fibHeading: 'Fill in the blanks.',
    tfHeading: 'State whether True or False.',
    shortHeading: 'Short Answer Questions',
    longHeading: 'Long Answer Questions',
    attemptInstruction: (attempt, total) =>
      `Attempt any ${attempt} out of ${total} questions.`,
    marksLabel: (m) => `[${m} ${m === 1 ? 'Mark' : 'Marks'}]`,
    answerKeyTitle: 'Answer Key & Marking Scheme',
    mcqAnswerLabel: 'Multiple Choice Questions (MCQs)',
  },
};

export interface SavedPaper {
  id: string;
  title: string;
  savedAt: string;
  paper: PaperData;
}

export interface SheetPageImage {
  id: string;
  label: string;
  dataUrl: string;
  mimeType: string;
}

export interface McqCheckEntry {
  questionIndex: number;
  selectedOption: string;
  correctOption: 'A' | 'B' | 'C' | 'D';
  isCorrect: boolean;
  marksObtained: number;
  maxMarks: number;
  confidence?: 'high' | 'low';
}

export interface FibCheckEntry {
  questionIndex: number;
  studentAnswer: string;
  correctAnswer: string;
  isCorrect: boolean;
  marksObtained: number;
  maxMarks: number;
}

export interface TfCheckEntry {
  questionIndex: number;
  selectedAnswer: string;
  correctAnswer: string;
  isCorrect: boolean;
  marksObtained: number;
  maxMarks: number;
}

export interface SubjectiveGradeEntry {
  questionKey: string;
  section: 'short' | 'long';
  questionIndex: number;
  questionText: string;
  answerKey: string;
  extractedAnswer: string;
  attempted: boolean;
  marksObtained: number;
  maxMarks: number;
  reason: string;
  confidence: 'high' | 'low';
  pageIndex: number;
}

export interface StudentPaperResult {
  id: string;
  paperId: string;
  studentName: string;
  rollNo: string;
  checkedAt: string;
  objectiveScore: number;
  objectiveMax: number;
  subjectiveScore: number;
  subjectiveMax: number;
  totalScore: number;
  totalMax: number;
  percentage: number;
  grade: string;
  mcqEntries: McqCheckEntry[];
  fibEntries: FibCheckEntry[];
  tfEntries: TfCheckEntry[];
  subjectiveEntries: SubjectiveGradeEntry[];
  subjectivePages: SheetPageImage[];
}

export function roundScore(value: number): number {
  return Math.round(value * 100) / 100;
}

export function computeLetterGrade(percentage: number): string {
  if (percentage >= 90) return 'A+';
  if (percentage >= 80) return 'A';
  if (percentage >= 70) return 'B';
  if (percentage >= 60) return 'C';
  if (percentage >= 50) return 'D';
  if (percentage >= 40) return 'E';
  return 'F';
}

export function computeSubjectiveTotals(
  entries: SubjectiveGradeEntry[],
  meta: PaperConfig
): {
  shortScore: number;
  longScore: number;
  totalSubjective: number;
  shortAttemptedCount: number;
  longAttemptedCount: number;
} {
  const shortEntries = entries.filter((e) => e.section === 'short');
  const longEntries = entries.filter((e) => e.section === 'long');

  const shortAttemptCap = Math.max(0, Number(meta.shortAttempt) || 0);
  const longAttemptCap = Math.max(0, Number(meta.longAttempt) || 0);

  const shortScores = shortEntries
    .map((e) => Math.min(Math.max(0, Number(e.marksObtained) || 0), e.maxMarks))
    .sort((a, b) => b - a);
  const longScores = longEntries
    .map((e) => Math.min(Math.max(0, Number(e.marksObtained) || 0), e.maxMarks))
    .sort((a, b) => b - a);

  const shortScore = roundScore(
    shortScores.slice(0, shortAttemptCap).reduce((sum, v) => sum + v, 0)
  );
  const longScore = roundScore(
    longScores.slice(0, longAttemptCap).reduce((sum, v) => sum + v, 0)
  );

  return {
    shortScore,
    longScore,
    totalSubjective: roundScore(shortScore + longScore),
    shortAttemptedCount: shortEntries.filter((e) => e.attempted || e.marksObtained > 0).length,
    longAttemptedCount: longEntries.filter((e) => e.attempted || e.marksObtained > 0).length,
  };
}

export interface ChapterItem {
  id: string;
  title: string;
  text: string;
  sourceFileName?: string;
  wordCount: number;
  charCount: number;
}

export interface ChapterPortionCell {
  enabled: boolean;
  count: number;
  attemptCount?: number;
  marksPerQuestion: number;
  lineLimit?: number;
  hasOrChoice?: boolean;
}

export interface ChapterPortionPlan {
  portions: QuestionBlockType[];
  cells: Record<string, Record<string, ChapterPortionCell>>;
}

export interface SavedBlueprint {
  id: string;
  name: string;
  category: SubjectCategory;
  language: PaperLanguage;
  className: string;
  subject: string;
  examTerm: ExamTermOption;
  customTerm: string;
  marksBox: MarksBox;
  portions: QuestionBlockType[];
  chapterTemplates: Array<Record<string, ChapterPortionCell>>;
  updatedAt: string;
}

export type PortionTaskStatus = 'waiting' | 'generating' | 'done' | 'failed';

export interface PortionGenerationTask {
  id: string;
  chapterId: string;
  chapterTitle: string;
  portionType: QuestionBlockType;
  cell: ChapterPortionCell;
  questionNumber: number;
  status: PortionTaskStatus;
  error?: string;
  generatedBlock?: GeneratedQuestionBlock;
}

export interface PersistedProjectState {
  id: 'active_project';
  updatedAt: string;
  uploadedFiles: UploadedTextFile[];
  pastedText: string;
  chapters: ChapterItem[];
  portionPlan: ChapterPortionPlan | null;
  config: PaperConfig;
  detectionResult: SubjectDetectionResult | null;
  plannerMode: 'chapter' | 'whole';
  chaptersKey: string;
}

