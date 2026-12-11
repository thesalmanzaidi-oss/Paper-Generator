import {
  createDefaultUrduSections,
  syncLegacyCountsFromSections,
  type DifficultyLevel,
  type ExamTermOption,
  type MarksBox,
  type PaperConfig,
  type PaperLanguage,
  type PaperSectionConfig,
  type PatternProfile,
  type SchoolSettings,
  type SubjectCategory,
} from '../types/paper';

const PATTERN_PROFILES_KEY = 'apg_pattern_profiles_v1';
const SUBJECT_MEMORY_KEY = 'apg_subject_memory_v1';

export interface RememberedSubjectSettings {
  key: string;
  subject: string;
  language: PaperLanguage;
  category: SubjectCategory;
  className: string;
  examTerm: ExamTermOption;
  customTerm: string;
  marksBox: MarksBox;
  timeAllowed: string;
  difficulty: DifficultyLevel;
  grammarOnlyFromFile?: boolean;
  sections?: PaperSectionConfig[];
  updatedAt: string;
}

export function createDefaultEnglishLinguisticSections(): PaperSectionConfig[] {
  return [
    {
      id: 'sec-eng-ling-1',
      title: 'Part I: English Language & Grammar',
      blocks: [
        {
          id: 'blk-el1',
          type: 'comprehension',
          itemCount: 5,
          totalMarks: 10,
          lineLimit: 0,
        },
        {
          id: 'blk-el2',
          type: 'synonymsAntonyms',
          itemCount: 5,
          totalMarks: 5,
          lineLimit: 0,
        },
        {
          id: 'blk-el3',
          type: 'makeSentences',
          itemCount: 5,
          totalMarks: 5,
          lineLimit: 0,
        },
        {
          id: 'blk-el4',
          type: 'tensesGrammar',
          itemCount: 5,
          totalMarks: 10,
          lineLimit: 0,
        },
        {
          id: 'blk-el5',
          type: 'composition',
          itemCount: 2,
          attemptCount: 1,
          hasOrChoice: true,
          totalMarks: 10,
          lineLimit: 12,
        },
      ],
    },
    {
      id: 'sec-eng-ling-2',
      title: 'Part II: Literature',
      blocks: [
        {
          id: 'blk-el6',
          type: 'wordMeanings',
          itemCount: 5,
          totalMarks: 5,
          lineLimit: 0,
        },
        {
          id: 'blk-el7',
          type: 'centralIdea',
          itemCount: 1,
          totalMarks: 5,
          lineLimit: 8,
        },
        {
          id: 'blk-el8',
          type: 'shortQuestions',
          itemCount: 7,
          attemptCount: 5,
          totalMarks: 20,
          lineLimit: 4,
        },
        {
          id: 'blk-el9',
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

export function createDefaultSindhiLinguisticSections(): PaperSectionConfig[] {
  return [
    {
      id: 'sec-sindhi-1',
      title: 'حصو پهريون : سنڌي ٻولي ۽ گرامر',
      blocks: [
        {
          id: 'blk-sd1',
          type: 'comprehension',
          itemCount: 5,
          totalMarks: 10,
          lineLimit: 0,
        },
        {
          id: 'blk-sd2',
          type: 'makeSentences',
          itemCount: 5,
          totalMarks: 5,
          lineLimit: 0,
        },
        {
          id: 'blk-sd3',
          type: 'proverbs',
          itemCount: 5,
          totalMarks: 5,
          lineLimit: 0,
        },
        {
          id: 'blk-sd4',
          type: 'plurals',
          itemCount: 4,
          totalMarks: 8,
          lineLimit: 0,
        },
        {
          id: 'blk-sd5',
          type: 'synonymsAntonyms',
          itemCount: 6,
          totalMarks: 6,
          lineLimit: 0,
        },
      ],
    },
    {
      id: 'sec-sindhi-2',
      title: 'حصو ٻيو : سنڌي ادب',
      blocks: [
        {
          id: 'blk-sd6',
          type: 'wordMeanings',
          itemCount: 6,
          totalMarks: 6,
          lineLimit: 0,
        },
        {
          id: 'blk-sd7',
          type: 'centralIdea',
          itemCount: 1,
          totalMarks: 5,
          lineLimit: 8,
        },
        {
          id: 'blk-sd8',
          type: 'shortQuestions',
          itemCount: 7,
          attemptCount: 5,
          totalMarks: 20,
          lineLimit: 4,
        },
        {
          id: 'blk-sd9',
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

export function createDefaultGeneralSections(language: PaperLanguage = 'English'): PaperSectionConfig[] {
  if (language === 'Urdu') {
    return [
      {
        id: 'sec-gen-u1',
        title: 'حصہ اول : معروضی (Objective)',
        blocks: [
          { id: 'blk-gu1', type: 'mcqs', itemCount: 10, totalMarks: 10, lineLimit: 0 },
          { id: 'blk-gu2', type: 'fillInTheBlanks', itemCount: 5, totalMarks: 5, lineLimit: 0 },
          { id: 'blk-gu3', type: 'trueFalse', itemCount: 5, totalMarks: 5, lineLimit: 0 },
          { id: 'blk-gu4', type: 'matchColumns', itemCount: 5, totalMarks: 5, lineLimit: 0 },
        ],
      },
      {
        id: 'sec-gen-u2',
        title: 'حصہ دوم : انشائیہ (Subjective)',
        blocks: [
          {
            id: 'blk-gu5',
            type: 'shortQuestions',
            itemCount: 8,
            attemptCount: 5,
            totalMarks: 25,
            lineLimit: 4,
          },
          {
            id: 'blk-gu6',
            type: 'longQuestions',
            itemCount: 3,
            attemptCount: 3,
            hasOrChoice: true,
            totalMarks: 30,
            lineLimit: 8,
          },
        ],
      },
    ];
  }

  if (language === 'Sindhi') {
    return [
      {
        id: 'sec-gen-s1',
        title: 'حصو الف : معروضي (Objective)',
        blocks: [
          { id: 'blk-gs1', type: 'mcqs', itemCount: 10, totalMarks: 10, lineLimit: 0 },
          { id: 'blk-gs2', type: 'fillInTheBlanks', itemCount: 5, totalMarks: 5, lineLimit: 0 },
          { id: 'blk-gs3', type: 'trueFalse', itemCount: 5, totalMarks: 5, lineLimit: 0 },
          { id: 'blk-gs4', type: 'matchColumns', itemCount: 5, totalMarks: 5, lineLimit: 0 },
        ],
      },
      {
        id: 'sec-gen-s2',
        title: 'حصو ب : انشائيه (Subjective)',
        blocks: [
          {
            id: 'blk-gs5',
            type: 'shortQuestions',
            itemCount: 8,
            attemptCount: 5,
            totalMarks: 25,
            lineLimit: 4,
          },
          {
            id: 'blk-gs6',
            type: 'longQuestions',
            itemCount: 3,
            attemptCount: 3,
            hasOrChoice: true,
            totalMarks: 30,
            lineLimit: 8,
          },
        ],
      },
    ];
  }

  return [
    {
      id: 'sec-gen-1',
      title: 'Section A: Objective',
      blocks: [
        { id: 'blk-g1', type: 'mcqs', itemCount: 10, totalMarks: 10, lineLimit: 0 },
        { id: 'blk-g2', type: 'fillInTheBlanks', itemCount: 5, totalMarks: 5, lineLimit: 0 },
        { id: 'blk-g3', type: 'trueFalse', itemCount: 5, totalMarks: 5, lineLimit: 0 },
        { id: 'blk-g4', type: 'matchColumns', itemCount: 5, totalMarks: 5, lineLimit: 0 },
      ],
    },
    {
      id: 'sec-gen-2',
      title: 'Section B: Subjective',
      blocks: [
        {
          id: 'blk-g5',
          type: 'shortQuestions',
          itemCount: 8,
          attemptCount: 5,
          totalMarks: 25,
          lineLimit: 4,
        },
        {
          id: 'blk-g6',
          type: 'longQuestions',
          itemCount: 3,
          attemptCount: 3,
          hasOrChoice: true,
          totalMarks: 30,
          lineLimit: 8,
        },
      ],
    },
  ];
}

export function createDefaultMathSections(language: PaperLanguage = 'English'): PaperSectionConfig[] {
  return [
    {
      id: 'sec-math-1',
      title:
        language === 'Urdu'
          ? 'حصہ اول : معروضی (Objective)'
          : language === 'Sindhi'
          ? 'حصو الف : معروضي'
          : 'Section A: Objective',
      blocks: [
        { id: 'blk-m1', type: 'mcqs', itemCount: 10, totalMarks: 10, lineLimit: 0 },
        { id: 'blk-m2', type: 'fillInTheBlanks', itemCount: 5, totalMarks: 5, lineLimit: 0 },
      ],
    },
    {
      id: 'sec-math-2',
      title:
        language === 'Urdu'
          ? 'حصہ دوم : حسابی و تفصیلی سوالات'
          : language === 'Sindhi'
          ? 'حصو ب : حسابي سوال'
          : 'Section B: Short & Problem-Solving',
      blocks: [
        {
          id: 'blk-m3',
          type: 'shortQuestions',
          itemCount: 8,
          attemptCount: 5,
          totalMarks: 25,
          lineLimit: 4,
        },
        {
          id: 'blk-m4',
          type: 'numericalProblems',
          itemCount: 4,
          attemptCount: 4,
          hasOrChoice: true,
          totalMarks: 40,
          lineLimit: 8,
        },
      ],
    },
  ];
}

export function getDefaultPatternProfiles(): PatternProfile[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'profile-linguistic-urdu',
      category: 'linguistic',
      language: 'Urdu',
      name: 'Linguistic — Urdu (زبان و ادب)',
      description:
        'Two-part Urdu paper: Part I Language/Grammar (comprehension, sentences, proverbs, plurals, sentence types) & Part II Literature (word meanings, central idea, short & long questions with line limits).',
      sections: createDefaultUrduSections(),
      defaultTotalMarks: 80,
      defaultTimeAllowed: '2 Hours',
      updatedAt: now,
    },
    {
      id: 'profile-linguistic-english',
      category: 'linguistic',
      language: 'English',
      name: 'Linguistic — English (Language & Literature)',
      description:
        'Two-part LTR English paper: Part I Language & Grammar (comprehension passage, synonyms/antonyms, sentences, tenses/grammar, composition) & Part II Literature.',
      sections: createDefaultEnglishLinguisticSections(),
      defaultTotalMarks: 80,
      defaultTimeAllowed: '2 Hours',
      updatedAt: now,
    },
    {
      id: 'profile-linguistic-sindhi',
      category: 'linguistic',
      language: 'Sindhi',
      name: 'Linguistic — Sindhi (ٻولي ۽ ادب)',
      description:
        'Two-part RTL Sindhi paper in Noto Naskh Arabic: Part I Language/Grammar & Part II Literature with Sindhi line limits and numbering.',
      sections: createDefaultSindhiLinguisticSections(),
      defaultTotalMarks: 80,
      defaultTimeAllowed: '2 Hours',
      updatedAt: now,
    },
    {
      id: 'profile-general-standard',
      category: 'general',
      name: 'General — Science / S.St / Islamiyat / GK',
      description:
        'Section A Objective (MCQs, Fill-in-the-blanks, True/False, Match the Columns) & Section B Subjective (Short questions with "attempt any N", Long questions with internal "OR" choice).',
      sections: createDefaultGeneralSections('English'),
      defaultTotalMarks: 80,
      defaultTimeAllowed: '2 Hours',
      updatedAt: now,
    },
    {
      id: 'profile-general-math',
      category: 'general',
      subjectHint: 'math',
      name: 'General — Mathematics (Numerical & Steps)',
      description:
        'Objective MCQs & blanks paired with Short Calculations and Step-by-Step Numerical Problems with internal "OR" choice and worked solution steps in the answer key.',
      sections: createDefaultMathSections('English'),
      defaultTotalMarks: 80,
      defaultTimeAllowed: '2 Hours',
      updatedAt: now,
    },
  ];
}

export function loadPatternProfiles(): PatternProfile[] {
  try {
    const raw = localStorage.getItem(PATTERN_PROFILES_KEY);
    if (!raw) {
      const defaults = getDefaultPatternProfiles();
      localStorage.setItem(PATTERN_PROFILES_KEY, JSON.stringify(defaults));
      return defaults;
    }
    const parsed = JSON.parse(raw) as PatternProfile[];
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return getDefaultPatternProfiles();
    }
    return parsed;
  } catch {
    return getDefaultPatternProfiles();
  }
}

export function savePatternProfiles(profiles: PatternProfile[]): PatternProfile[] {
  localStorage.setItem(PATTERN_PROFILES_KEY, JSON.stringify(profiles));
  return profiles;
}

export function updateSinglePatternProfile(updated: PatternProfile): PatternProfile[] {
  const current = loadPatternProfiles();
  const exists = current.some((p) => p.id === updated.id);
  const next = exists
    ? current.map((p) =>
        p.id === updated.id ? { ...updated, updatedAt: new Date().toISOString() } : p
      )
    : [{ ...updated, updatedAt: new Date().toISOString() }, ...current];
  return savePatternProfiles(next);
}

export function resetPatternProfileToDefault(profileId: string): PatternProfile[] {
  const defaults = getDefaultPatternProfiles();
  const defaultMatch = defaults.find((p) => p.id === profileId);
  const current = loadPatternProfiles();
  if (!defaultMatch) return current;
  const next = current.map((p) =>
    p.id === profileId ? { ...defaultMatch, updatedAt: new Date().toISOString() } : p
  );
  return savePatternProfiles(next);
}

export function resetAllPatternProfiles(): PatternProfile[] {
  const defaults = getDefaultPatternProfiles();
  return savePatternProfiles(defaults);
}

function isMathSubject(subject: string): boolean {
  const lower = subject.toLowerCase();
  return (
    lower.includes('math') ||
    lower.includes('algebra') ||
    lower.includes('geometry') ||
    lower.includes('arithmetic') ||
    lower.includes('حساب') ||
    lower.includes('ریاضی') ||
    lower.includes('رياضي')
  );
}

function isScienceSubject(subject: string): boolean {
  const lower = subject.toLowerCase();
  return (
    lower.includes('science') ||
    lower.includes('biology') ||
    lower.includes('physics') ||
    lower.includes('chemistry') ||
    lower.includes('سائنس')
  );
}

function localizeGeneralSections(
  sections: PaperSectionConfig[],
  language: PaperLanguage,
  subject: string
): PaperSectionConfig[] {
  const cloned: PaperSectionConfig[] = JSON.parse(JSON.stringify(sections));
  const isSci = isScienceSubject(subject);

  return cloned.map((sec, idx) => {
    let title = sec.title;
    if (language === 'Urdu' && !/[\u0600-\u06FF]/.test(title)) {
      title = idx === 0 ? 'حصہ اول : معروضی (Objective)' : 'حصہ دوم : انشائیہ (Subjective)';
    } else if (language === 'Sindhi' && !/[\u0600-\u06FF]/.test(title)) {
      title = idx === 0 ? 'حصو الف : معروضي' : 'حصو ب : انشائيه';
    }

    // For Science, if Section B has a generic shortQuestions block, keep or enrich naturally
    const blocks = sec.blocks.map((b) => {
      if (isSci && b.type === 'shortQuestions' && !b.customHeading && language === 'English') {
        return {
          ...b,
          customHeading:
            'Answer any ' +
            (b.attemptCount ?? b.itemCount) +
            ' of the following short questions (definitions, reasons, differences & concepts).',
        };
      }
      return b;
    });

    return { ...sec, title, blocks };
  });
}

export function findMatchingProfile(
  profiles: PatternProfile[],
  params: { category: SubjectCategory; language: PaperLanguage; subject: string }
): PatternProfile {
  const { category, language, subject } = params;

  if (category === 'linguistic') {
    const langMatch = profiles.find(
      (p) => p.category === 'linguistic' && p.language === language
    );
    if (langMatch) return langMatch;
    return (
      profiles.find((p) => p.category === 'linguistic') ||
      getDefaultPatternProfiles()[0]
    );
  }

  if (isMathSubject(subject)) {
    const mathMatch = profiles.find(
      (p) => p.category === 'general' && p.subjectHint === 'math'
    );
    if (mathMatch) return mathMatch;
  }

  return (
    profiles.find((p) => p.category === 'general' && !p.subjectHint) ||
    profiles.find((p) => p.category === 'general') ||
    getDefaultPatternProfiles()[3]
  );
}

export function getSubjectMemoryKey(subject: string, language: PaperLanguage): string {
  return `${subject.trim().toLowerCase() || 'general'}::${language}`;
}

export function loadSubjectMemory(): Record<string, RememberedSubjectSettings> {
  try {
    const raw = localStorage.getItem(SUBJECT_MEMORY_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function getRememberedSubjectSettings(
  subject: string,
  language: PaperLanguage
): RememberedSubjectSettings | null {
  const map = loadSubjectMemory();
  return map[getSubjectMemoryKey(subject, language)] || null;
}

export function saveRememberedSubjectSettings(config: PaperConfig): void {
  try {
    const map = loadSubjectMemory();
    const key = getSubjectMemoryKey(config.subject, config.language);
    map[key] = {
      key,
      subject: config.subject,
      language: config.language,
      category: config.category || 'general',
      className: config.className,
      examTerm: config.examTerm,
      customTerm: config.customTerm,
      marksBox: { ...config.marksBox },
      timeAllowed: config.timeAllowed,
      difficulty: config.difficulty,
      grammarOnlyFromFile: config.grammarOnlyFromFile,
      sections: JSON.parse(JSON.stringify(config.sections || [])),
      updatedAt: new Date().toISOString(),
    };
    localStorage.setItem(SUBJECT_MEMORY_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function applyDetectionAndProfileToConfig(params: {
  currentConfig: PaperConfig;
  schoolSettings: SchoolSettings;
  profiles: PatternProfile[];
  category: SubjectCategory;
  language: PaperLanguage;
  subject: string;
  chapters: string[];
  classLevelGuess?: string;
  contentType?: PaperConfig['contentType'];
  useRemembered?: boolean;
}): PaperConfig {
  const {
    currentConfig,
    schoolSettings,
    profiles,
    category,
    language,
    subject,
    chapters,
    classLevelGuess,
    contentType,
    useRemembered = true,
  } = params;

  const remembered = useRemembered
    ? getRememberedSubjectSettings(subject, language)
    : null;
  const profile = findMatchingProfile(profiles, { category, language, subject });

  const baseSections: PaperSectionConfig[] = remembered?.sections?.length
    ? JSON.parse(JSON.stringify(remembered.sections))
    : category === 'general'
    ? localizeGeneralSections(profile.sections, language, subject)
    : JSON.parse(JSON.stringify(profile.sections));

  const sectionsTotal = baseSections
    .flatMap((s) => s.blocks)
    .reduce((sum, b) => sum + (Number(b.totalMarks) || 0), 0);

  const hw = remembered?.marksBox?.hw ?? schoolSettings.defaultMarksBox.hw;
  const r = remembered?.marksBox?.r ?? schoolSettings.defaultMarksBox.r;
  const w = sectionsTotal > 0 ? sectionsTotal : profile.defaultTotalMarks || 80;
  const t = hw + r + w;

  const isRtl =
    language === 'Sindhi' ||
    (language === 'Urdu' && schoolSettings.defaultUrduRtl);

  return syncLegacyCountsFromSections({
    ...currentConfig,
    category,
    contentType,
    schoolName: schoolSettings.schoolName,
    schoolLogoDataUrl: schoolSettings.logoDataUrl,
    session: currentConfig.session || schoolSettings.defaultSession,
    examTerm: remembered?.examTerm || currentConfig.examTerm,
    customTerm: remembered?.customTerm ?? currentConfig.customTerm,
    className:
      (classLevelGuess || '').trim() ||
      remembered?.className ||
      currentConfig.className ||
      'VII',
    subject: subject.trim() || currentConfig.subject,
    chapters:
      chapters.length > 0
        ? chapters.join(', ')
        : currentConfig.chapters,
    language,
    direction: isRtl ? 'rtl' : 'ltr',
    difficulty: remembered?.difficulty || currentConfig.difficulty,
    timeAllowed: remembered?.timeAllowed || profile.defaultTimeAllowed || '2 Hours',
    grammarOnlyFromFile:
      remembered?.grammarOnlyFromFile ?? currentConfig.grammarOnlyFromFile ?? false,
    marksBox: { hw, r, w, t },
    totalMarks: w,
    sections: baseSections,
  });
}
