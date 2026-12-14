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

export interface SheetPageImage {
  id: string;
  label: string;
  dataUrl: string;
  mimeType: string;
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
