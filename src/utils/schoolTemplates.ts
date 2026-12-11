import {
  createDefaultEnglishSections,
  createDefaultUrduSections,
  DEFAULT_CONFIG,
  DEFAULT_MARKS_BOX,
  syncLegacyCountsFromSections,
  type PaperConfig,
  type PaperTemplate,
  type SchoolSettings,
} from '../types/paper';

const SCHOOL_SETTINGS_KEY = 'apg_school_settings_v1';
const PAPER_TEMPLATES_KEY = 'apg_paper_templates_v1';

// Clean, print-sharp B&W crest emblem SVG for The Peak School
const DEFAULT_PEAK_LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="120" height="120">
  <rect width="120" height="120" fill="none"/>
  <path d="M60 10 L102 26 V64 C102 88 83 105 60 112 C37 105 18 88 18 64 V26 Z" fill="#ffffff" stroke="#0f172a" stroke-width="4.5"/>
  <path d="M60 17 L95 30 V63 C95 83 79 98 60 104 C41 98 25 83 25 63 V30 Z" fill="none" stroke="#0f172a" stroke-width="1.6"/>
  <polygon points="30,78 52,42 66,64 76,50 92,78" fill="#0f172a"/>
  <polygon points="52,42 46,53 52,51 58,53" fill="#ffffff"/>
  <path d="M35 84 H85" stroke="#0f172a" stroke-width="2.4" stroke-linecap="round"/>
  <text x="60" y="96" text-anchor="middle" font-family="Times New Roman, serif" font-size="9" font-weight="bold" fill="#0f172a" letter-spacing="0.8">THE PEAK</text>
</svg>`;

export const DEFAULT_SCHOOL_LOGO_DATA_URL = `data:image/svg+xml;utf8,${encodeURIComponent(
  DEFAULT_PEAK_LOGO_SVG
)}`;

export const DEFAULT_SCHOOL_SETTINGS: SchoolSettings = {
  schoolName: 'The Peak School',
  logoDataUrl: DEFAULT_SCHOOL_LOGO_DATA_URL,
  defaultSession: '2026-27',
  defaultMarksBox: { ...DEFAULT_MARKS_BOX },
  defaultUrduRtl: true,
};

export function loadSchoolSettings(): SchoolSettings {
  try {
    const raw = localStorage.getItem(SCHOOL_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_SCHOOL_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<SchoolSettings>;
    return {
      schoolName: (parsed.schoolName || '').trim() || DEFAULT_SCHOOL_SETTINGS.schoolName,
      logoDataUrl:
        typeof parsed.logoDataUrl === 'string' && parsed.logoDataUrl.trim()
          ? parsed.logoDataUrl
          : DEFAULT_SCHOOL_LOGO_DATA_URL,
      defaultSession:
        (parsed.defaultSession || '').trim() || DEFAULT_SCHOOL_SETTINGS.defaultSession,
      defaultMarksBox: {
        hw: Number(parsed.defaultMarksBox?.hw ?? DEFAULT_MARKS_BOX.hw) || 0,
        r: Number(parsed.defaultMarksBox?.r ?? DEFAULT_MARKS_BOX.r) || 0,
        w: Number(parsed.defaultMarksBox?.w ?? DEFAULT_MARKS_BOX.w) || 80,
        t: Number(parsed.defaultMarksBox?.t ?? DEFAULT_MARKS_BOX.t) || 100,
      },
      defaultUrduRtl:
        typeof parsed.defaultUrduRtl === 'boolean' ? parsed.defaultUrduRtl : true,
    };
  } catch {
    return { ...DEFAULT_SCHOOL_SETTINGS };
  }
}

export function saveSchoolSettings(settings: SchoolSettings): void {
  localStorage.setItem(SCHOOL_SETTINGS_KEY, JSON.stringify(settings));
}

export function buildConfigFromSchoolSettings(
  settings: SchoolSettings,
  language: PaperConfig['language'] = 'Urdu'
): PaperConfig {
  const isUrdu = language === 'Urdu';
  const sections = isUrdu ? createDefaultUrduSections() : createDefaultEnglishSections();
  const baseWritten = isUrdu
    ? settings.defaultMarksBox.w
    : sections.flatMap((s) => s.blocks).reduce((sum, b) => sum + b.totalMarks, 0);
  const hw = settings.defaultMarksBox.hw;
  const r = settings.defaultMarksBox.r;
  const t = hw + r + baseWritten;

  return syncLegacyCountsFromSections({
    ...DEFAULT_CONFIG,
    schoolName: settings.schoolName,
    schoolLogoDataUrl: settings.logoDataUrl,
    session: settings.defaultSession,
    marksBox: {
      hw,
      r,
      w: baseWritten,
      t,
    },
    totalMarks: baseWritten,
    language,
    subject: isUrdu ? 'اردو' : 'English',
    chapters: isUrdu ? 'اسباق 1 تا 4' : 'Chapters 1 to 4',
    direction: isUrdu ? (settings.defaultUrduRtl ? 'rtl' : 'ltr') : 'ltr',
    sections,
  });
}

function getStarterTemplates(settings: SchoolSettings): PaperTemplate[] {
  const urduCfg = buildConfigFromSchoolSettings(settings, 'Urdu');
  const engCfg = buildConfigFromSchoolSettings(settings, 'English');
  return [
    {
      id: 'starter-urdu-midterm',
      name: 'Class VII Urdu Mid-Term (80W)',
      updatedAt: new Date().toISOString(),
      config: urduCfg,
    },
    {
      id: 'starter-english-midterm',
      name: 'English Standard Mid-Term (50W)',
      updatedAt: new Date().toISOString(),
      config: engCfg,
    },
  ];
}

export function loadPaperTemplates(settings: SchoolSettings): PaperTemplate[] {
  try {
    const raw = localStorage.getItem(PAPER_TEMPLATES_KEY);
    if (!raw) {
      const starters = getStarterTemplates(settings);
      localStorage.setItem(PAPER_TEMPLATES_KEY, JSON.stringify(starters));
      return starters;
    }
    const parsed = JSON.parse(raw) as PaperTemplate[];
    if (!Array.isArray(parsed)) return getStarterTemplates(settings);
    return parsed;
  } catch {
    return getStarterTemplates(settings);
  }
}

function persistTemplates(templates: PaperTemplate[]): void {
  localStorage.setItem(PAPER_TEMPLATES_KEY, JSON.stringify(templates));
}

export function savePaperTemplate(name: string, config: PaperConfig): PaperTemplate[] {
  const settings = loadSchoolSettings();
  const current = loadPaperTemplates(settings);
  const cleanName = name.trim() || `${config.className} ${config.subject} ${config.examTerm}`;
  const existingIdx = current.findIndex(
    (t) => t.name.toLowerCase() === cleanName.toLowerCase()
  );

  // Strip bulky logo data url if identical to settings or keep lightweight
  const newTemplate: PaperTemplate = {
    id: existingIdx >= 0 ? current[existingIdx].id : `tpl-${Date.now()}`,
    name: cleanName,
    updatedAt: new Date().toISOString(),
    config: JSON.parse(JSON.stringify(syncLegacyCountsFromSections(config))),
  };

  const next =
    existingIdx >= 0
      ? current.map((t, i) => (i === existingIdx ? newTemplate : t))
      : [newTemplate, ...current];
  persistTemplates(next);
  return next;
}

export function duplicatePaperTemplate(templateId: string): PaperTemplate[] {
  const settings = loadSchoolSettings();
  const current = loadPaperTemplates(settings);
  const source = current.find((t) => t.id === templateId);
  if (!source) return current;

  const suggestedTerm =
    source.config.examTerm === 'Mid-Term' ? 'Final-Term' : source.config.examTerm;
  const copyName = `${source.name} (Copy)`;
  const duplicated: PaperTemplate = {
    id: `tpl-${Date.now()}`,
    name: copyName,
    updatedAt: new Date().toISOString(),
    config: {
      ...JSON.parse(JSON.stringify(source.config)),
      examTerm: suggestedTerm,
    },
  };
  const next = [duplicated, ...current];
  persistTemplates(next);
  return next;
}

export function deletePaperTemplate(templateId: string): PaperTemplate[] {
  const settings = loadSchoolSettings();
  const current = loadPaperTemplates(settings);
  const next = current.filter((t) => t.id !== templateId);
  persistTemplates(next);
  return next;
}
