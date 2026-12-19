import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  COMPETITION_SYLLABUS_CATALOG,
  MCQ_BANK_DIR,
  normalizeQuestionKey,
  rebuildMcqManifest,
  type CompactQuestionTuple,
  type SubjectQuestionBankPayload,
} from '../server/competitionBank.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

function cleanTopicLabel(title: string): string {
  return String(title || '')
    .replace(/^\d+\.\s*/, '')
    .trim();
}

function scoreTopicMatch(topicText: string, chapterTitle: string): number {
  const a = normalizeQuestionKey(topicText);
  const b = normalizeQuestionKey(cleanTopicLabel(chapterTitle));
  if (!a || !b) return 0;
  if (a === b) return 100;
  if (a.includes(b) || b.includes(a)) return 80;

  const stop = new Set(['एवं', 'और', 'के', 'का', 'की', 'में', 'से', 'को', 'प्रमुख', 'भारत', 'विश्व']);
  const tokensA = new Set(a.split(' ').filter((w) => w.length >= 2 && !stop.has(w)));
  const tokensB = new Set(b.split(' ').filter((w) => w.length >= 2 && !stop.has(w)));
  if (tokensA.size === 0 || tokensB.size === 0) return 0;

  let hit = 0;
  tokensA.forEach((t) => {
    if (tokensB.has(t)) hit++;
  });
  return Math.round((hit / Math.max(tokensA.size, tokensB.size)) * 70);
}

function readJsonSafe(filePath: string): SubjectQuestionBankPayload | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed.lessons === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function writeJsonAtomic(filePath: string, data: SubjectQuestionBankPayload) {
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data), 'utf-8');
  fs.renameSync(tmp, filePath);
}

async function syncAllJsonBanks() {
  // 1. Extract capital/currency questions from competition_miscellaneous.json first
  const miscPath = path.join(MCQ_BANK_DIR, 'competition_miscellaneous.json');
  const miscPayload = readJsonSafe(miscPath);
  const capitalCurrencyTuples: CompactQuestionTuple[] = [];
  const seenCapNorm = new Set<string>();

  if (miscPayload?.lessons) {
    for (const [lid, arr] of Object.entries(miscPayload.lessons)) {
      if (!Array.isArray(arr)) continue;
      const kept: CompactQuestionTuple[] = [];
      for (const tuple of arr) {
        const topic = String(tuple?.[7] || tuple?.[6] || '');
        const qText = String(tuple?.[1] || '');
        const isCapitalCurrency =
          lid === 'comp_misc_4' ||
          /राजधानी\s*एवं\s*मुद्रा|देशों की राजधानी|capital.*currency|किस देश की मुद्रा|किस देश की राजधानी/i.test(
            `${topic} ${qText}`
          );
        if (isCapitalCurrency) {
          const nk = normalizeQuestionKey(qText);
          if (nk && !seenCapNorm.has(nk)) {
            seenCapNorm.add(nk);
            const copy: CompactQuestionTuple = [...tuple] as CompactQuestionTuple;
            copy[6] = 'World Geography';
            copy[7] = 'विश्व के प्रमुख देशों की राजधानी एवं मुद्रा';
            capitalCurrencyTuples.push(copy);
          }
        } else {
          kept.push(tuple);
        }
      }
      miscPayload.lessons[lid] = kept;
    }
  }

  // Write cleaned misc back temporarily so the loop below reads misc without capital/currency
  if (miscPayload) {
    writeJsonAtomic(miscPath, miscPayload);
  }

  let grandTotalChapters = 0;
  let grandTotalMcqs = 0;

  for (const entry of COMPETITION_SYLLABUS_CATALOG) {
    const filePath = path.join(MCQ_BANK_DIR, `${entry.fileKey}.json`);
    const existing = readJsonSafe(filePath);
    const oldLessons = existing?.lessons || {};

    // Gather all unique tuples from old file
    const allTuples: Array<{ oldKey: string; tuple: CompactQuestionTuple }> = [];
    const seenQ = new Set<string>();

    const pushTuple = (oldKey: string, tuple: CompactQuestionTuple) => {
      if (!Array.isArray(tuple) || !tuple[1]) return;
      const nk = normalizeQuestionKey(String(tuple[1]));
      if (!nk || seenQ.has(nk)) return;
      seenQ.add(nk);
      allTuples.push({ oldKey, tuple: [...tuple] as CompactQuestionTuple });
    };

    // Prefer non-_subject_pool keys first
    for (const [k, arr] of Object.entries(oldLessons)) {
      if (k.startsWith('_') || !Array.isArray(arr)) continue;
      for (const t of arr) pushTuple(k, t);
    }
    if (Array.isArray(oldLessons._subject_pool)) {
      for (const t of oldLessons._subject_pool) pushTuple('_subject_pool', t);
    }

    // Inject migrated capital/currency MCQs into world_geography -> comp_wg_33
    if (entry.fileKey === 'competition_world_geography') {
      for (const t of capitalCurrencyTuples) {
        pushTuple('comp_wg_33', t);
      }
    }

    const newLessons: Record<string, CompactQuestionTuple[]> = {};
    for (let i = 0; i < entry.chapters.length; i++) {
      newLessons[`${entry.lessonPrefix}${i + 1}`] = [];
    }

    if (entry.fileKey === 'competition_computer') {
      // Consolidate up to 200 MCQs under comp_comp_1
      const consolidated = allTuples.slice(0, 200).map(({ tuple }, idx) => {
        const copy: CompactQuestionTuple = [...tuple] as CompactQuestionTuple;
        copy[0] = `comp_comp_1_${idx + 1}`;
        copy[6] = entry.titleEn;
        copy[7] = cleanTopicLabel(entry.chapters[0]);
        return copy;
      });
      newLessons['comp_comp_1'] = consolidated;
    } else {
      for (const { oldKey, tuple } of allTuples) {
        const topicHi = String(tuple[7] || tuple[6] || '').trim();
        let targetIdx = -1;

        // Specific known key shifts for Lucent TOC sync
        if (entry.fileKey === 'competition_world_geography' && oldKey === 'comp_wg_33') {
          targetIdx = 32; // Chapter 33
        } else {
          // Try best fuzzy topic match across catalog chapters
          let bestScore = 0;
          let bestIdx = -1;
          for (let i = 0; i < entry.chapters.length; i++) {
            const sc = scoreTopicMatch(topicHi, entry.chapters[i]);
            if (sc > bestScore) {
              bestScore = sc;
              bestIdx = i;
            }
          }
          if (bestScore >= 40 && bestIdx >= 0) {
            targetIdx = bestIdx;
          } else {
            // Fallback to same numeric chapter if within range (when not _subject_pool)
            const m = oldKey.match(/_(\d+)$/);
            const num = m ? parseInt(m[1], 10) : 0;
            if (num >= 1 && num <= entry.chapters.length) {
              targetIdx = num - 1;
            } else {
              targetIdx = entry.chapters.length - 1; // last miscellaneous/catch-all chapter
            }
          }
        }

        const targetKey = `${entry.lessonPrefix}${targetIdx + 1}`;
        const copy: CompactQuestionTuple = [...tuple] as CompactQuestionTuple;
        copy[6] = entry.titleEn;
        copy[7] = cleanTopicLabel(entry.chapters[targetIdx]);
        newLessons[targetKey].push(copy);
      }
    }

    const updatedPayload: SubjectQuestionBankPayload = {
      v: 1,
      board: 'competition',
      classLevel: 'COMPETITION',
      subjectId: entry.subjectId,
      lessons: newLessons,
    };

    writeJsonAtomic(filePath, updatedPayload);

    const chCount = entry.chapters.length;
    const mcqCount = Object.values(newLessons).reduce((s, a) => s + a.length, 0);
    grandTotalChapters += chCount;
    grandTotalMcqs += mcqCount;
    console.log(`[SYNC] ${entry.fileKey}.json -> ${chCount} chapters, ${mcqCount} MCQs`);
  }

  await rebuildMcqManifest();
  console.log(
    `\n[DONE] Total: ${COMPETITION_SYLLABUS_CATALOG.length} JSON files, ${grandTotalChapters} chapters, ${grandTotalMcqs} MCQs synced + manifest.json rebuilt.`
  );
}

function syncCompetitionSyllabusTs() {
  const byId = new Map(COMPETITION_SYLLABUS_CATALOG.map((e) => [e.subjectId, e.chapters]));
  const history = byId.get('history') || [];
  const geography = byId.get('geography') || [];
  const polity = byId.get('polity') || [];
  const physics = byId.get('physics') || [];
  const chemistry = byId.get('chemistry') || [];
  const biology = byId.get('biology') || [];
  const economics = byId.get('economics') || [];
  const worldHistory = byId.get('world_history') || [];
  const worldGeography = byId.get('world_geography') || [];
  const envEcology = byId.get('environment_ecology') || [];
  const sciTech = byId.get('science_technology') || [];
  const computer = byId.get('computer') || [];
  const artCulture = byId.get('art_culture') || [];
  const sports = byId.get('sports') || [];
  const misc = byId.get('miscellaneous') || [];

  const content = `// --- COMPETITION SYLLABUS (Auto-synced 13 Lucent GK Subjects · 15 Banks · 328 Chapters) ---

const COMPETITION_POLITY = ${JSON.stringify(polity, null, 2)};

const COMPETITION_GEOGRAPHY = ${JSON.stringify(geography, null, 2)};

const COMPETITION_HISTORY = ${JSON.stringify(history, null, 2)};

const COMPETITION_PHYSICS = ${JSON.stringify(physics, null, 2)};

const COMPETITION_CHEMISTRY = ${JSON.stringify(chemistry, null, 2)};

const COMPETITION_BIOLOGY = ${JSON.stringify(biology, null, 2)};

const COMPETITION_ECONOMICS = ${JSON.stringify(economics, null, 2)};

const COMPETITION_WORLD_HISTORY = ${JSON.stringify(worldHistory, null, 2)};

const COMPETITION_WORLD_GEOGRAPHY = ${JSON.stringify(worldGeography, null, 2)};

const COMPETITION_ENVIRONMENT_ECOLOGY = ${JSON.stringify(envEcology, null, 2)};

const COMPETITION_SCIENCE_TECHNOLOGY = ${JSON.stringify(sciTech, null, 2)};

const COMPETITION_COMPUTER = ${JSON.stringify(computer, null, 2)};

const COMPETITION_ART_CULTURE = ${JSON.stringify(artCulture, null, 2)};

const COMPETITION_SPORTS = ${JSON.stringify(sports, null, 2)};

const COMPETITION_MISCELLANEOUS = ${JSON.stringify(misc, null, 2)};

const COMPETITION_LUCENT = [
  ...COMPETITION_HISTORY,
  ...COMPETITION_GEOGRAPHY,
  ...COMPETITION_POLITY,
  ...COMPETITION_ECONOMICS,
  ...COMPETITION_PHYSICS,
  ...COMPETITION_CHEMISTRY,
  ...COMPETITION_BIOLOGY,
  ...COMPETITION_WORLD_HISTORY,
  ...COMPETITION_WORLD_GEOGRAPHY,
  ...COMPETITION_ENVIRONMENT_ECOLOGY,
  ...COMPETITION_SCIENCE_TECHNOLOGY,
  ...COMPETITION_COMPUTER,
  ...COMPETITION_ART_CULTURE,
  ...COMPETITION_SPORTS,
  ...COMPETITION_MISCELLANEOUS,
];

const COMPETITION_SPEEDY_SCIENCE = COMPETITION_PHYSICS.concat(COMPETITION_CHEMISTRY).concat(COMPETITION_BIOLOGY);
const COMPETITION_SPEEDY_SOCIAL = COMPETITION_HISTORY.concat(COMPETITION_GEOGRAPHY).concat(COMPETITION_POLITY).concat(COMPETITION_ECONOMICS);
const COMPETITION_SAR_SANGRAH = COMPETITION_LUCENT;

export const COMPETITION_DATA: Record<string, string[]> = {
  // CBSE Mappings
  "CBSE-COMPETITION-Political Science": COMPETITION_POLITY,
  "CBSE-COMPETITION-Geography": COMPETITION_GEOGRAPHY,
  "CBSE-COMPETITION-History": COMPETITION_HISTORY,
  "CBSE-COMPETITION-Physics": COMPETITION_PHYSICS,
  "CBSE-COMPETITION-Chemistry": COMPETITION_CHEMISTRY,
  "CBSE-COMPETITION-Biology": COMPETITION_BIOLOGY,
  "CBSE-COMPETITION-Economics": COMPETITION_ECONOMICS,
  "CBSE-COMPETITION-World History": COMPETITION_WORLD_HISTORY,
  "CBSE-COMPETITION-World Geography": COMPETITION_WORLD_GEOGRAPHY,
  "CBSE-COMPETITION-Environment & Ecology": COMPETITION_ENVIRONMENT_ECOLOGY,
  "CBSE-COMPETITION-Science & Technology": COMPETITION_SCIENCE_TECHNOLOGY,
  "CBSE-COMPETITION-Computer": COMPETITION_COMPUTER,
  "CBSE-COMPETITION-Art & Culture": COMPETITION_ART_CULTURE,
  "CBSE-COMPETITION-Sports": COMPETITION_SPORTS,
  "CBSE-COMPETITION-Miscellaneous GK": COMPETITION_MISCELLANEOUS,
  "CBSE-COMPETITION-Lucent GK": COMPETITION_LUCENT,
  "CBSE-COMPETITION-Speedy Science": COMPETITION_SPEEDY_SCIENCE,
  "CBSE-COMPETITION-Speedy Social Science": COMPETITION_SPEEDY_SOCIAL,
  "CBSE-COMPETITION-Sar Sangrah MCQ": COMPETITION_SAR_SANGRAH,

  // BSEB Mappings
  "BSEB-COMPETITION-Political Science": COMPETITION_POLITY,
  "BSEB-COMPETITION-Geography": COMPETITION_GEOGRAPHY,
  "BSEB-COMPETITION-History": COMPETITION_HISTORY,
  "BSEB-COMPETITION-Physics": COMPETITION_PHYSICS,
  "BSEB-COMPETITION-Chemistry": COMPETITION_CHEMISTRY,
  "BSEB-COMPETITION-Biology": COMPETITION_BIOLOGY,
  "BSEB-COMPETITION-Economics": COMPETITION_ECONOMICS,
  "BSEB-COMPETITION-World History": COMPETITION_WORLD_HISTORY,
  "BSEB-COMPETITION-World Geography": COMPETITION_WORLD_GEOGRAPHY,
  "BSEB-COMPETITION-Environment & Ecology": COMPETITION_ENVIRONMENT_ECOLOGY,
  "BSEB-COMPETITION-Science & Technology": COMPETITION_SCIENCE_TECHNOLOGY,
  "BSEB-COMPETITION-Computer": COMPETITION_COMPUTER,
  "BSEB-COMPETITION-Art & Culture": COMPETITION_ART_CULTURE,
  "BSEB-COMPETITION-Sports": COMPETITION_SPORTS,
  "BSEB-COMPETITION-Miscellaneous GK": COMPETITION_MISCELLANEOUS,
  "BSEB-COMPETITION-Lucent GK": COMPETITION_LUCENT,
  "BSEB-COMPETITION-Speedy Science": COMPETITION_SPEEDY_SCIENCE,
  "BSEB-COMPETITION-Speedy Social Science": COMPETITION_SPEEDY_SOCIAL,
  "BSEB-COMPETITION-Sar Sangrah MCQ": COMPETITION_SAR_SANGRAH,

  // COMPETITION Mappings
  "COMPETITION-COMPETITION-Political Science": COMPETITION_POLITY,
  "COMPETITION-COMPETITION-Geography": COMPETITION_GEOGRAPHY,
  "COMPETITION-COMPETITION-History": COMPETITION_HISTORY,
  "COMPETITION-COMPETITION-Physics": COMPETITION_PHYSICS,
  "COMPETITION-COMPETITION-Chemistry": COMPETITION_CHEMISTRY,
  "COMPETITION-COMPETITION-Biology": COMPETITION_BIOLOGY,
  "COMPETITION-COMPETITION-Economics": COMPETITION_ECONOMICS,
  "COMPETITION-COMPETITION-World History": COMPETITION_WORLD_HISTORY,
  "COMPETITION-COMPETITION-World Geography": COMPETITION_WORLD_GEOGRAPHY,
  "COMPETITION-COMPETITION-Environment & Ecology": COMPETITION_ENVIRONMENT_ECOLOGY,
  "COMPETITION-COMPETITION-Science & Technology": COMPETITION_SCIENCE_TECHNOLOGY,
  "COMPETITION-COMPETITION-Computer": COMPETITION_COMPUTER,
  "COMPETITION-COMPETITION-Art & Culture": COMPETITION_ART_CULTURE,
  "COMPETITION-COMPETITION-Sports": COMPETITION_SPORTS,
  "COMPETITION-COMPETITION-Miscellaneous GK": COMPETITION_MISCELLANEOUS,
  "COMPETITION-COMPETITION-Lucent GK": COMPETITION_LUCENT,
  "COMPETITION-COMPETITION-Speedy Science": COMPETITION_SPEEDY_SCIENCE,
  "COMPETITION-COMPETITION-Speedy Social Science": COMPETITION_SPEEDY_SOCIAL,
  "COMPETITION-COMPETITION-Sar Sangrah MCQ": COMPETITION_SAR_SANGRAH,
};
`;

  const outPath = path.join(ROOT_DIR, 'artifacts/iic-study-app-replit/src/competition_syllabus.ts');
  fs.writeFileSync(outPath, content, 'utf-8');
  console.log('[SYNC] Updated competition_syllabus.ts');
}

function syncFullSyllabusDataTs() {
  const fullPath = path.join(ROOT_DIR, 'artifacts/iic-study-app-replit/src/utils/full_syllabus_data.ts');
  let raw = fs.readFileSync(fullPath, 'utf-8');

  const importLine = "import { COMPETITION_DATA } from '../competition_syllabus';";
  if (!raw.includes(importLine)) {
    raw = `${importLine}\n${raw}`;
  }

  if (!raw.includes('...COMPETITION_DATA')) {
    const lastBraceIdx = raw.lastIndexOf('};');
    if (lastBraceIdx === -1) {
      throw new Error('Could not locate closing }; in full_syllabus_data.ts');
    }
    raw = `${raw.slice(0, lastBraceIdx).trimEnd()},\n  ...COMPETITION_DATA\n};\n`;
  }

  const tmp = `${fullPath}.tmp`;
  fs.writeFileSync(tmp, raw, 'utf-8');
  fs.renameSync(tmp, fullPath);
  console.log('[SYNC] Updated full_syllabus_data.ts with ...COMPETITION_DATA');
}

async function main() {
  await syncAllJsonBanks();
  syncCompetitionSyllabusTs();
  syncFullSyllabusDataTs();
}

main().catch((err) => {
  console.error('[SYNC ERROR]', err);
  process.exit(1);
});
