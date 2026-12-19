import { GoogleGenAI } from '@google/genai';
import fs from 'fs/promises';
import fsSync from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
export const MCQ_BANK_DIR = path.resolve(
  ROOT_DIR,
  'artifacts/iic-study-app-replit/public/data/mcq-bank'
);

export type McqFormatType =
  | 'DIRECT_MCQ'
  | 'MULTI_STATEMENT'
  | 'ASSERTION_REASON'
  | 'MATCH_COLUMN'
  | 'CHRONOLOGICAL'
  | 'DATA_SUFFICIENCY'
  | 'CASE_STUDY'
  | 'NEGATIVE_NOT';

export type CompactQuestionTuple = [
  string,
  string,
  string[],
  number,
  string?,
  string?,
  string?,
  string?,
  Record<string, any>?,
];

export interface SubjectQuestionBankPayload {
  v?: number;
  board: 'competition';
  classLevel: 'COMPETITION';
  subjectId: string;
  lessons: Record<string, CompactQuestionTuple[]>;
}

export interface CompetitionSubjectCatalogEntry {
  fileKey: string;
  subjectId: string;
  subjectNumber: number;
  subjectGroupHi: string;
  titleHi: string;
  titleEn: string;
  syllabusKey: string;
  sectionId: 'gk' | 'gs' | 'math' | 'reasoning';
  lessonPrefix: string;
  chapters: string[];
}

export const COMPETITION_SYLLABUS_CATALOG: CompetitionSubjectCatalogEntry[] = [
  {
    fileKey: 'competition_history',
    subjectId: 'history',
    subjectNumber: 1,
    subjectGroupHi: '1. इतिहास (History)',
    titleHi: 'भारतीय इतिहास (प्राचीन, मध्यकालीन एवं आधुनिक)',
    titleEn: 'History',
    syllabusKey: 'COMPETITION-COMPETITION-History',
    sectionId: 'gk',
    lessonPrefix: 'comp_his_',
    chapters: [
      '1. प्राचीन भारतीय इतिहास के स्रोत',
      '2. प्रागैतिहासिक काल',
      '3. सिन्धु सभ्यता',
      '4. वैदिक सभ्यता',
      '5. महाजनपदों का उदय',
      '6. जैन धर्म',
      '7. बौद्ध धर्म',
      '8. शैव धर्म',
      '9. वैष्णव धर्म',
      '10. इस्लाम धर्म',
      '11. ईसाई धर्म',
      '12. पारसी धर्म',
      '13. मगध राज्य का उत्कर्ष',
      '14. सिकन्दर',
      '15. मौर्य साम्राज्य',
      '16. ब्राह्मण साम्राज्य',
      '17. भारत के यवन राज्य',
      '18. शक',
      '19. कुषाण',
      '20. संगम युग',
      '21. गुप्त साम्राज्य',
      '22. वाकाटक राजवंश',
      '23. मैत्रक राजवंश',
      '24. पुष्यभूति वंश या वर्द्धन वंश',
      '25. दक्षिण भारत के प्रमुख राजवंश',
      '26. सीमावर्ती राजवंशों का अभ्युदय',
      '27. राजपूत राजवंशों की उत्पत्ति',
      '28. भारत पर अरबों का आक्रमण',
      '29. महमूद गज़नी',
      '30. मुहम्मद गौरी',
      '31. सल्तनत काल',
      '32. विजयनगर साम्राज्य',
      '33. बहमनी राज्य',
      '34. स्वतंत्र प्रान्तीय राज्य',
      '35. सूफी आन्दोलन',
      '36. भक्ति आन्दोलन',
      '37. मुगल साम्राज्य',
      '38. मुगल शासन व्यवस्था',
      '39. मराठों का उत्कर्ष',
      '40. उत्तरकालीन मुगल सम्राट्',
      '41. भारत में यूरोपीय व्यापारिक कम्पनियों का आगमन',
      '42. बंगाल पर अंग्रेजों का आधिपत्य',
      '43. अंग्रेजों के मैसूर से संबंध',
      '44. सिक्ख एवं अंग्रेज',
      '45. कम्पनी के अधीन गवर्नर-जेनरल',
      '46. अंग्रेजी शासन के विरुद्ध महत्वपूर्ण विद्रोह',
      '47. 1857 ई. की महान क्रांति',
      '48. भारत का स्वतंत्रता-संघर्ष : महत्वपूर्ण तथ्य',
      '49. भारतीय धार्मिक, सामाजिक एवं राष्ट्रीय आन्दोलन से सम्बन्धित महत्वपूर्ण संगठन एवं संस्थाएँ',
      '50. भारतीय राष्ट्रीय आन्दोलन से संबंधित महत्वपूर्ण आन्दोलन एवं घटनाएँ',
      '51. भारतीय स्वतंत्रता-आन्दोलन के प्रमुख वचन एवं नारे',
      '52. स्वतंत्रता-आंदोलन से संबंधित प्रकाशित पत्र, पत्रिकाएँ एवं पुस्तकें',
      '53. भारत के महान शहीद',
      '54. भारतीय प्रेस का विकास',
      '55. कांग्रेस अधिवेशन : कब और कहां',
      '56. ब्रिटिशकालीन आयोग/समितियाँ',
      '57. उपाधि, प्राप्तकर्त्ता एवं दाता',
      '58. भारत की ऐतिहासिक लड़ाइयाँ',
      '59. प्रमुख राजवंश, संस्थापक तथा राजधानी',
      '60. सामाजिक सुधार अधिनियम',
      '61. मुस्लिम सामाजिक-धार्मिक आन्दोलन और संगठन',
    ],
  },
  {
    fileKey: 'competition_world_history',
    subjectId: 'world_history',
    subjectNumber: 1,
    subjectGroupHi: '1. इतिहास (History)',
    titleHi: 'विश्व इतिहास',
    titleEn: 'World History',
    syllabusKey: 'COMPETITION-COMPETITION-World History',
    sectionId: 'gk',
    lessonPrefix: 'comp_wh_',
    chapters: [
      '1. पुनर्जागरण (Renaissance)',
      '2. अमेरिका का स्वतंत्रता-संग्राम',
      '3. फ्रांस की राज्यक्रांति (1789)',
      '4. इटली का एकीकरण',
      '5. जर्मनी का एकीकरण',
      '6. रूसी क्रांति (1917)',
      '7. औद्योगिक क्रांति (Industrial Revolution)',
      '8. इंग्लैंड की क्रांति',
      '9. प्रथम विश्व युद्ध (1914–1918)',
      '10. चीनी क्रांति (1911 एवं 1949)',
      '11. तुर्की का आधुनिकीकरण (कमाल पाशा)',
      '12. जापान का साम्राज्यवाद एवं मेजी पुनर्स्थापन',
      '13. द्वितीय विश्व युद्ध (1939–1945)',
      '14. संयुक्त राष्ट्र संघ एवं शीत युद्ध',
    ],
  },
  {
    fileKey: 'competition_world_geography',
    subjectId: 'world_geography',
    subjectNumber: 2,
    subjectGroupHi: '2. भूगोल (Geography)',
    titleHi: 'विश्व का भूगोल',
    titleEn: 'World Geography',
    syllabusKey: 'COMPETITION-COMPETITION-World Geography',
    sectionId: 'gk',
    lessonPrefix: 'comp_wg_',
    chapters: [
      '1. ब्रह्माण्ड एवं सौरमंडल',
      '2. पृथ्वी और उसका सौर्यिक संबंध (अक्षांश, देशांतर व गतियाँ)',
      '3. पृथ्वी की आंतरिक संरचना',
      '4. स्थलमंडल, चट्टानें एवं भूकंप-ज्वालामुखी',
      '5. महाद्वीपों का परिचय एवं विशेषताएँ',
      '6. जलमंडल एवं महासागरीय उच्चावच',
      '7. महासागरीय जलधाराएँ एवं प्रवाल भित्तियाँ',
      '8. ज्वार-भाटा एवं लवणता',
      '9. वायुमंडल की संरचना एवं सूर्यताप',
      '10. वायुदाब पेटियाँ एवं पवन तंत्र',
      '11. चक्रवात एवं प्रतिचक्रवात',
      '12. विश्व की जलवायु एवं प्राकृतिक प्रदेश',
      '13. विश्व की प्रमुख फसलें एवं उत्पादक देश',
      '14. विश्व के प्रमुख खनिज एवं ऊर्जा संसाधन',
      '15. विश्व के प्रमुख विनिर्माण उद्योग',
      '16. विश्व के प्रमुख औद्योगिक नगर',
      '17. विश्व की प्रमुख जनजातियाँ एवं भाषाएँ',
      '18. विश्व की प्रमुख वनस्पतियाँ एवं घास के मैदान',
      '19. विश्व के प्रमुख पर्वत, पठार एवं मैदान',
      '20. विश्व के प्रमुख मरुस्थल',
      '21. विश्व की प्रमुख नदियाँ',
      '22. नदियों के किनारे बसे विश्व के प्रमुख नगर',
      '23. विश्व की प्रमुख झीलें',
      '24. विश्व के प्रमुख जलप्रपात',
      '25. विश्व की प्रमुख जलसंधियाँ एवं जलडमरूमध्य',
      '26. विश्व की प्रमुख नहरें',
      '27. विश्व के प्रमुख द्वीप',
      '28. विश्व के प्रमुख पवन, स्थानीय हवाएँ एवं बंदरगाह',
      '29. विश्व के प्रमुख भौगोलिक खोज एवं उपनाम',
      '30. विश्व के प्रसिद्ध स्थान एवं आश्चर्य',
      '31. प्रमुख अंतर्राष्ट्रीय सीमा रेखाएँ',
      '32. विश्व के प्रमुख देश एवं उनके पुराने नाम',
      '33. विश्व के प्रमुख देशों की राजधानी एवं मुद्रा',
    ],
  },
  {
    fileKey: 'competition_geography',
    subjectId: 'geography',
    subjectNumber: 2,
    subjectGroupHi: '2. भूगोल (Geography)',
    titleHi: 'भारत का भूगोल',
    titleEn: 'Geography',
    syllabusKey: 'COMPETITION-COMPETITION-Geography',
    sectionId: 'gk',
    lessonPrefix: 'comp_geo_',
    chapters: [
      '1. भारत का भूगोल : सामान्य जानकारी',
      '2. भारत का भौतिक स्वरूप',
      '3. भारत की नदियाँ',
      '4. भारत की प्रमुख झीलें',
      '5. भारत के प्रमुख जलप्रपात',
      '6. भारत की जलवायु',
      '7. भारत की मिट्टी',
      '8. भारत की कृषि',
      '9. भारत में सिंचाई',
      '10. भारत के खनिज संसाधन',
      '11. भारत के उद्योग',
      '12. भारत में परिवहन',
      '13. भारत की जनगणना 2011',
      '14. भारत की प्रमुख बहुउद्देशीय नदी घाटी परियोजनाएँ',
      '15. नदियों के किनारे बसे प्रमुख नगर',
      '16. भारत के पर्वतीय नगर',
      '17. भारत के प्रमुख वन्य जीव अभयारण्य/राष्ट्रीय उद्यान',
      '18. भारत के बाघ अभयारण्य',
      '19. भारत के प्रमुख भौगोलिक उपनाम',
      '20. भारतीय राज्यों एवं केन्द्रशासित प्रदेशों की राजधानी',
      '21. भारतीय जनजातियाँ',
    ],
  },
  {
    fileKey: 'competition_economics',
    subjectId: 'economics',
    subjectNumber: 3,
    subjectGroupHi: '3. भारतीय अर्थव्यवस्था (Economics)',
    titleHi: 'भारतीय अर्थव्यवस्था',
    titleEn: 'Economics',
    syllabusKey: 'COMPETITION-COMPETITION-Economics',
    sectionId: 'gk',
    lessonPrefix: 'comp_eco_',
    chapters: [
      '1. अर्थशास्त्र और अर्थव्यवस्था',
      '2. अर्थव्यवस्था के क्षेत्र',
      '3. आर्थिक संवृद्धि एवं आर्थिक विकास',
      '4. मानव विकास रिपोर्ट एवं सूचकांक',
      '5. खुशहाली एवं जीवन गुणवत्ता सूचकांक',
      '6. विश्व खुशहाली रिपोर्ट एवं प्रमुख वैश्विक सूचकांक',
      '7. बहुआयामी गरीबी एवं विकास सूचकांक',
      '8. वैश्विक लैंगिक अंतराल रिपोर्ट',
      '9. राष्ट्रीय आय (GDP, GNP, NNP)',
      '10. आर्थिक आयोजन एवं पंचवर्षीय योजनाएँ',
      '11. गरीबी एवं बेरोजगारी',
      '12. भारत में निर्धनता उन्मूलन कार्यक्रम',
      '13. नई आर्थिक नीति (LPG सुधार)',
      '14. भारतीय वित्त व्यवस्था एवं बैंकिंग (RBI)',
      '15. भारत में पत्र मुद्रा एवं मौद्रिक नीति',
      '16. भारत में प्रतिभूति-मुद्रण एवं सिक्कों का उत्पादन',
      '17. टकसाल (Mints) एवं नोट प्रेस',
      '18. भारतीय प्रतिभूति एवं विनिमय बोर्ड (SEBI)',
      '19. भारत के प्रमुख शेयर बाजार (BSE, NSE)',
      '20. भारत के प्रमुख शेयर मूल्य सूचकांक',
      '21. बजट (Budget) एवं राजकोषीय नीति',
      '22. कर प्रणाली (प्रत्यक्ष एवं अप्रत्यक्ष कर)',
      '23. वस्तु एवं सेवा कर (GST)',
      '24. भारतीय कृषि एवं हरित क्रांति',
      '25. भारतीय उद्योग एवं महारत्न-नवरत्न कंपनियाँ',
      '26. विदेशी व्यापार एवं भुगतान संतुलन',
      '27. अर्थशास्त्र : परीक्षोपयोगी तथ्य',
      '28. महत्वपूर्ण आर्थिक शब्दावली',
    ],
  },
  {
    fileKey: 'competition_polity',
    subjectId: 'polity',
    subjectNumber: 4,
    subjectGroupHi: '4. भारतीय संविधान (Polity)',
    titleHi: 'भारतीय संविधान एवं राजव्यवस्था',
    titleEn: 'Political Science',
    syllabusKey: 'COMPETITION-COMPETITION-Political Science',
    sectionId: 'gk',
    lessonPrefix: 'comp_pol_',
    chapters: [
      '1. भारतीय संविधान के विकास का संक्षिप्त इतिहास',
      '2. भारतीय संविधान सभा',
      '3. भारतीय संविधान की उद्देशिका अथवा प्रस्तावना',
      '4. भारतीय संविधान के विदेशी स्रोत',
      '5. भारतीय संविधान की अनुसूची',
      '6. देशी रियासतों का भारत में विलय',
      '7. संघ और राज्य क्षेत्र',
      '8. राज्यों का पुनर्गठन',
      '9. भारतीय नागरिकता',
      '10. मौलिक अधिकार',
      '11. राज्य के नीति निर्देशक सिद्धांत (DPSP)',
      '12. मौलिक कर्तव्य',
      '13. संघीय कार्यपालिका (राष्ट्रपति, उपराष्ट्रपति, मंत्रिपरिषद)',
      '14. संघीय संसद (लोकसभा एवं राज्यसभा)',
      '15. भारत का महान्यायवादी (Attorney General of India)',
      '16. भारत का नियंत्रक एवं महालेखा परीक्षक (CAG)',
      '17. भारत की संचित निधि',
      '18. भारत की आकस्मिकता निधि',
      '19. संविधान में संशोधन प्रक्रिया',
      '20. न्यायपालिका (सर्वोच्च एवं उच्च न्यायालय)',
      '21. राज्य की कार्यपालिका एवं विधानमंडल',
      '22. केन्द्र-राज्य संबंध',
      '23. अंतर्राज्य परिषद्',
      '24. नीति आयोग (NITI Aayog)',
      '25. राष्ट्रीय विकास परिषद्',
      '26. वित्त आयोग',
      '27. लोक सेवा आयोग (UPSC / SPSC)',
      '28. निर्वाचन आयोग',
      '29. परिसीमन आयोग',
      '30. भारतीय राजव्यवस्था में वरीयता अनुक्रम',
      '31. राजभाषा',
      '32. आपात उपबन्ध',
      '33. जम्मू-कश्मीर एवं विशेष राज्य प्रावधान',
      '34. भारत के राष्ट्रीय चिह्न',
      '35. संसद की वित्तीय समितियाँ',
      '36. पंचायती राज एवं नगरपालिकाएँ',
      '37. महत्वपूर्ण संवैधानिक शब्दावलियाँ',
      '38. संविधान के कुछ महत्वपूर्ण अनुच्छेद',
      '39. संविधान में किये गए प्रमुख संशोधन',
    ],
  },
  {
    fileKey: 'competition_physics',
    subjectId: 'physics',
    subjectNumber: 5,
    subjectGroupHi: '5. भौतिक विज्ञान (Physics)',
    titleHi: 'भौतिक विज्ञान',
    titleEn: 'Physics',
    syllabusKey: 'COMPETITION-COMPETITION-Physics',
    sectionId: 'gs',
    lessonPrefix: 'comp_phy_',
    chapters: [
      '1. मात्रक एवं विमाएँ',
      '2. गति एवं न्यूटन के नियम',
      '3. कार्य, ऊर्जा एवं शक्ति',
      '4. गुरुत्वाकर्षण',
      '5. दाब (Pressure)',
      '6. प्लवन (Flotation)',
      '7. पृष्ठ तनाव (Surface Tension)',
      '8. श्यानता (Viscosity)',
      '9. प्रत्यास्थता (Elasticity)',
      '10. सरल आवर्त गति',
      '11. तरंग',
      '12. ध्वनि तरंग',
      '13. ऊष्मा एवं ऊष्मागतिकी',
      '14. प्रकाशिकी (Optics)',
      '15. स्थिर वैद्युत',
      '16. विद्युत् धारा',
      '17. चुम्बकत्व',
      '18. परमाणु भौतिकी',
      '19. रेडियोसक्रियता',
      '20. नाभिकीय विखंडन तथा संलयन',
      '21. ब्रह्मांड एवं खगोल भौतिकी',
    ],
  },
  {
    fileKey: 'competition_chemistry',
    subjectId: 'chemistry',
    subjectNumber: 6,
    subjectGroupHi: '6. रसायन विज्ञान (Chemistry)',
    titleHi: 'रसायन विज्ञान',
    titleEn: 'Chemistry',
    syllabusKey: 'COMPETITION-COMPETITION-Chemistry',
    sectionId: 'gs',
    lessonPrefix: 'comp_che_',
    chapters: [
      '1. पदार्थ एवं उसकी प्रकृति',
      '2. परमाणु संरचना',
      '3. गैसों का आचरण',
      '4. तत्वों का आवर्ती वर्गीकरण',
      '5. रासायनिक बंधन',
      '6. ऑक्सीकरण एवं अवकरण',
      '7. अम्ल, भस्म एवं लवण',
      '8. विलयन',
      '9. कार्बन एवं उसके यौगिक',
      '10. ईंधन',
      '11. धातुएँ एवं निष्कर्षण',
      '12. अधातुएँ एवं यौगिक',
      '13. मिश्रधातु',
      '14. मानव निर्मित पदार्थ (सीमेंट, काँच, बहुलक)',
      '15. उत्प्रेरण (Catalysis)',
    ],
  },
  {
    fileKey: 'competition_biology',
    subjectId: 'biology',
    subjectNumber: 7,
    subjectGroupHi: '7. जीव विज्ञान (Biology)',
    titleHi: 'जीव विज्ञान',
    titleEn: 'Biology',
    syllabusKey: 'COMPETITION-COMPETITION-Biology',
    sectionId: 'gs',
    lessonPrefix: 'comp_bio_',
    chapters: [
      '1. जीवधारियों का वर्गीकरण',
      '2. कोशिका विज्ञान',
      '3. जैव-विकास',
      '4. आनुवंशिकी',
      '5. वनस्पति विज्ञान',
      '6. पारिस्थितिकी',
      '7. प्रदूषण',
      '8. प्राणी विज्ञान',
      '9. मानव शरीर के तंत्र',
      '10. पोषक पदार्थ',
      '11. पोषण',
      '12. मानव रोग',
      '13. विविध (जैव विज्ञान तथ्य)',
      '14. विज्ञान की कुछ प्रमुख शाखाएँ',
    ],
  },
  {
    fileKey: 'competition_science_technology',
    subjectId: 'science_technology',
    subjectNumber: 8,
    subjectGroupHi: '8. विज्ञान एवं प्रौद्योगिकी (Sci & Tech)',
    titleHi: 'विज्ञान एवं प्रौद्योगिकी',
    titleEn: 'Science & Technology',
    syllabusKey: 'COMPETITION-COMPETITION-Science & Technology',
    sectionId: 'gs',
    lessonPrefix: 'comp_st_',
    chapters: [
      '1. भारतीय अंतरिक्ष कार्यक्रम (ISRO)',
      '2. भारत के प्रमुख उपग्रह एवं चंद्रयान-मंगलयान मिशन',
      '3. रक्षा प्रौद्योगिकी एवं भारतीय मिसाइल प्रणाली (DRDO)',
      '4. भारत का परमाणु ऊर्जा कार्यक्रम',
      '5. जैव प्रौद्योगिकी एवं आनुवंशिक अभियांत्रिकी',
      '6. सूचना, संचार एवं नैनो प्रौद्योगिकी',
      '7. नवीकरणीय ऊर्जा स्रोत (सौर, पवन एवं हरित हाइड्रोजन)',
      '8. प्रमुख वैज्ञानिक आविष्कार एवं अनुसंधान संस्थान',
    ],
  },
  {
    fileKey: 'competition_computer',
    subjectId: 'computer',
    subjectNumber: 9,
    subjectGroupHi: '9. कंप्यूटर (Computer)',
    titleHi: 'कंप्यूटर (सम्पूर्ण अध्याय)',
    titleEn: 'Computer',
    syllabusKey: 'COMPETITION-COMPETITION-Computer',
    sectionId: 'gs',
    lessonPrefix: 'comp_comp_',
    chapters: [
      '1. कंप्यूटर : परिचय, पीढ़ियाँ, हार्डवेयर, मेमोरी, नेटवर्क, इंटरनेट व MS Office',
    ],
  },
  {
    fileKey: 'competition_environment_ecology',
    subjectId: 'environment_ecology',
    subjectNumber: 10,
    subjectGroupHi: '10. पर्यावरण एवं पारिस्थितिकी (Environment)',
    titleHi: 'पर्यावरण एवं पारिस्थितिकी',
    titleEn: 'Environment & Ecology',
    syllabusKey: 'COMPETITION-COMPETITION-Environment & Ecology',
    sectionId: 'gs',
    lessonPrefix: 'comp_env_',
    chapters: [
      '1. पारिस्थितिकी एवं पारितंत्र (Ecology & Ecosystem)',
      '2. ऊर्जा प्रवाह, खाद्य श्रृंखला एवं पोषी स्तर',
      '3. जैव-विविधता एवं संरक्षण',
      '4. पर्यावरण प्रदूषण एवं नियंत्रण',
      '5. जलवायु परिवर्तन एवं हरितगृह प्रभाव',
      '6. ओजोन परत क्षरण एवं मॉन्ट्रियल प्रोटोकॉल',
      '7. प्रमुख पर्यावरणीय अधिनियम एवं सम्मेलन',
      '8. बायोस्फीयर रिजर्व एवं रामसर आर्द्रभूमि',
    ],
  },
  {
    fileKey: 'competition_art_culture',
    subjectId: 'art_culture',
    subjectNumber: 11,
    subjectGroupHi: '11. कला एवं संस्कृति (Art & Culture)',
    titleHi: 'भारतीय कला एवं संस्कृति',
    titleEn: 'Art & Culture',
    syllabusKey: 'COMPETITION-COMPETITION-Art & Culture',
    sectionId: 'gk',
    lessonPrefix: 'comp_art_',
    chapters: [
      '1. भारत के प्रमुख शास्त्रीय नृत्य',
      '2. विभिन्न राज्यों के प्रमुख लोक नृत्य',
      '3. भारतीय शास्त्रीय संगीत एवं प्रमुख घराने',
      '4. प्रमुख वाद्ययंत्र एवं प्रसिद्ध वादक',
      '5. भारतीय चित्रकला एवं लोककला शैलियाँ',
      '6. भारतीय मंदिर स्थापत्य कला (नागर, द्रविड़ एवं बेसर)',
      '7. भारत के यूनेस्को विश्व धरोहर स्थल',
      '8. भारत के प्रमुख पर्व, त्योहार एवं मेले',
      '9. भारतीय भाषाएँ, लिपियाँ एवं प्रमुख साहित्य',
      '10. भारत के प्रमुख धर्म, संप्रदाय एवं दर्शन',
    ],
  },
  {
    fileKey: 'competition_sports',
    subjectId: 'sports',
    subjectNumber: 12,
    subjectGroupHi: '12. खेल-कूद (Sports)',
    titleHi: 'खेल-कूद',
    titleEn: 'Sports',
    syllabusKey: 'COMPETITION-COMPETITION-Sports',
    sectionId: 'gk',
    lessonPrefix: 'comp_sp_',
    chapters: [
      '1. ओलंपिक खेल (प्राचीन एवं आधुनिक)',
      '2. राष्ट्रमंडल (Commonwealth) खेल',
      '3. एशियाई खेल (Asian Games)',
      '4. क्रिकेट (इतिहास, नियम एवं विश्व कप)',
      '5. फुटबॉल एवं हॉकी',
      '6. टेनिस (ग्रैंड स्लैम) एवं बैडमिंटन',
      '7. शतरंज, कुश्ती, मुक्केबाजी एवं निशानेबाजी',
      '8. विभिन्न खेलों से संबंधित प्रमुख कप एवं ट्रॉफियाँ',
      '9. प्रमुख खेल शब्दावली, परिसर एवं खिलाड़ियों की संख्या',
      '10. प्रमुख खेल पुरस्कार, सम्मान एवं विश्व प्रसिद्ध स्टेडियम',
    ],
  },
  {
    fileKey: 'competition_miscellaneous',
    subjectId: 'miscellaneous',
    subjectNumber: 13,
    subjectGroupHi: '13. विविध (Miscellaneous Static GK)',
    titleHi: 'विविध (Static GK)',
    titleEn: 'Miscellaneous GK',
    syllabusKey: 'COMPETITION-COMPETITION-Miscellaneous GK',
    sectionId: 'gk',
    lessonPrefix: 'comp_misc_',
    chapters: [
      '1. भारत में प्रथम (महिला)',
      '2. भारत में प्रथम (पुरुष)',
      '3. भारत में प्रथम (अन्य)',
      '4. विश्व में प्रथम (व्यक्ति एवं उपलब्धियाँ)',
      '5. भारत में सर्वाधिक बड़ा, लम्बा एवं ऊँचा',
      '6. विश्व में सर्वाधिक बड़ा, छोटा, लम्बा एवं ऊँचा',
      '7. प्रमुख देशों के राष्ट्रीय चिह्न',
      '8. प्रमुख अंतर्राष्ट्रीय सीमाएँ',
      '9. प्रमुख देशों के राष्ट्रीय स्मारक',
      '10. मानचित्र की प्रमुख रेखाएँ',
      '11. प्रमुख देशों की समाचार एजेंसियाँ',
      '12. प्रमुख देशों के सरकारी दस्तावेज',
      '13. प्रमुख देशों के राजनीतिक दल',
      '14. प्रमुख चिह्न तथा प्रतीक',
      '15. प्रमुख देशों के राष्ट्रीय पशु एवं पक्षी',
      '16. विश्व की प्रमुख गुप्तचर संस्थाएँ',
      '17. विश्व के प्रमुख देशों की संसद',
      '18. संयुक्त राष्ट्र संघ (UNO)',
      '19. विश्व के अन्य प्रमुख अंतर्राष्ट्रीय संगठन',
      '20. प्रमुख अंतर्राष्ट्रीय संगठन एवं उनके मुख्यालय',
      '21. प्रमुख अंतर्राष्ट्रीय सम्मेलन एवं समझौते',
      '22. अंतर्राष्ट्रीय दशक एवं वर्ष',
      '23. महत्वपूर्ण राष्ट्रीय एवं अंतर्राष्ट्रीय दिवस',
      '24. भारत के प्रमुख पर्यटन स्थल एवं निर्माणकर्ता',
      '25. भारत के प्रमुख विश्व विरासत स्थल (UNESCO)',
      '26. भारत के प्रमुख शोध संस्थान',
      '27. भारत की प्रतिरक्षा प्रणाली (थल, जल व वायु सेना)',
      '28. भारत की आंतरिक सुरक्षा व्यवस्था एवं अर्द्धसैनिक बल',
      '29. भारत के प्रमुख पुरस्कार (भारत रत्न, पद्म एवं वीरता)',
      '30. प्रमुख अंतर्राष्ट्रीय पुरस्कार (नोबेल, ऑस्कर, बुकर व मैगसेसे)',
      '31. भारतीय ज्ञानपीठ, साहित्य अकादमी एवं फिल्म पुरस्कार',
      '32. प्रमुख प्रसिद्ध पुस्तकें एवं उनके लेखक',
      '33. महापुरुषों के समाधि स्थल',
      '34. प्रमुख व्यक्तियों के लोकप्रिय उपनाम',
      '35. प्रमुख व्यक्ति एवं उनसे संबंधित महत्वपूर्ण कार्य',
      '36. भारत के प्रमुख शास्त्रीय नृत्य एवं कलाकार',
      '37. प्रमुख वाद्ययंत्र एवं उनके प्रसिद्ध वादक',
      '38. भारत के प्रमुख धार्मिक स्थल एवं मंदिर',
      '39. प्रमुख सामाजिक संस्थाएँ एवं उनके संस्थापक',
      '40. प्रमुख वैज्ञानिक उपकरण एवं उनके उपयोग',
      '41. विज्ञान की प्रमुख शाखाएँ एवं अध्ययन विषय',
      '42. प्रमुख मात्रक, भौतिक राशियाँ एवं मापन',
      '43. प्रमुख वैज्ञानिक आविष्कार एवं आविष्कारक',
      '44. प्रमुख मानवाधिकार, संवैधानिक एवं वैधानिक आयोग',
      '45. सामान्य विविध एवं परीक्षोपयोगी तथ्य',
    ],
  },
  {
    fileKey: 'competition_aptitude_math',
    subjectId: 'aptitude_math',
    subjectNumber: 14,
    subjectGroupHi: '14. गणित (Quantitative Aptitude)',
    titleHi: 'प्रतियोगी गणित (Math)',
    titleEn: 'Quantitative Aptitude',
    syllabusKey: 'COMPETITION-COMPETITION-Quantitative Aptitude',
    sectionId: 'math',
    lessonPrefix: 'comp_am_',
    chapters: [
      '1. संख्या पद्धति एवं सरलीकरण (Number System & Simplification)',
      '2. महत्तम एवं लघुत्तम समापवर्त्य (HCF & LCM)',
      '3. औसत एवं आयु संबंधी प्रश्न (Average & Age)',
      '4. प्रतिशतता (Percentage)',
      '5. लाभ, हानि एवं बट्टा (Profit, Loss & Discount)',
      '6. साधारण एवं चक्रवृद्धि ब्याज (SI & CI)',
      '7. अनुपात, समानुपात एवं साझेदारी (Ratio & Partnership)',
      '8. मिश्रण एवं पृथ्थीकरण (Mixture & Alligation)',
      '9. समय, कार्य एवं नल-टंकी (Time, Work & Pipes)',
      '10. चाल, समय, दूरी, रेलगाड़ी एवं नाव-धारा',
      '11. क्षेत्रमिति (2D क्षेत्रफल एवं 3D आयतन)',
      '12. त्रिकोणमिति, ज्यामिति एवं आँकड़ा विश्लेषण (DI)',
    ],
  },
  {
    fileKey: 'competition_reasoning',
    subjectId: 'reasoning',
    subjectNumber: 15,
    subjectGroupHi: '15. तर्कशक्ति (Reasoning)',
    titleHi: 'तर्कशक्ति (Reasoning)',
    titleEn: 'Reasoning',
    syllabusKey: 'COMPETITION-COMPETITION-Reasoning',
    sectionId: 'reasoning',
    lessonPrefix: 'comp_reas_',
    chapters: [
      '1. संख्या एवं अक्षर श्रृंखला (Number & Alphabet Series)',
      '2. सादृश्यता परीक्षण (Analogy)',
      '3. वर्गीकरण / विजातीय छाँटना (Classification)',
      '4. कूट लेखन - कूट वाचन (Coding-Decoding)',
      '5. रक्त संबंध (Blood Relations)',
      '6. दिशा एवं दूरी परीक्षण (Direction Sense)',
      '7. क्रम व्यवस्था एवं बैठक व्यवस्थीकरण (Ranking & Seating)',
      '8. कैलेंडर एवं घड़ी (Calendar & Clock)',
      '9. वेन आरेख, पासा एवं घन (Venn Diagram & Dice)',
      '10. न्याय निगमन (Syllogism) एवं कथन-निष्कर्ष',
    ],
  },
  {
    fileKey: 'competition_hindi_grammar',
    subjectId: 'hindi_grammar',
    subjectNumber: 16,
    subjectGroupHi: '16. सामान्य हिन्दी (Hindi Grammar)',
    titleHi: 'हिन्दी व्याकरण (Hindi)',
    titleEn: 'Hindi Grammar',
    syllabusKey: 'COMPETITION-COMPETITION-Hindi Grammar',
    sectionId: 'gk',
    lessonPrefix: 'comp_hg_',
    chapters: [
      '1. हिन्दी भाषा का विकास, लिपि एवं वर्णमाला',
      '2. वर्तनी शुद्धि एवं वाक्य शुद्धि',
      '3. संधि (स्वर, व्यंजन एवं विसर्ग संधि)',
      '4. समास के भेद एवं पहचान',
      '5. उपसर्ग एवं प्रत्यय',
      '6. तत्सम-तद्भव, देशज एवं विदेशज शब्द',
      '7. पर्यायवाची (समानार्थी) शब्द',
      '8. विलोम (विपरीतार्थक) शब्द',
      '9. वाक्यांश (अनेक शब्दों) के लिए एक शब्द',
      '10. मुहावरे एवं लोकोक्तियाँ',
      '11. संज्ञा, सर्वनाम, विशेषण, क्रिया एवं अव्यय',
      '12. रस, छंद एवं अलंकार',
    ],
  },
  {
    fileKey: 'competition_bihar_special',
    subjectId: 'bihar_special',
    subjectNumber: 17,
    subjectGroupHi: '17. बिहार स्पेशल GK (BPSC / BSSC)',
    titleHi: 'बिहार विशेष (Bihar Special)',
    titleEn: 'Bihar Special GK',
    syllabusKey: 'COMPETITION-COMPETITION-Bihar Special',
    sectionId: 'gk',
    lessonPrefix: 'comp_bih_',
    chapters: [
      '1. बिहार का सामान्य परिचय, प्रतीक एवं भौगोलिक स्थिति',
      '2. बिहार का प्राचीन, मध्यकालीन एवं आधुनिक इतिहास',
      '3. बिहार के स्वतंत्रता सेनानी एवं प्रमुख विभूतियाँ',
      '4. बिहार की नदियाँ, सिंचाई परियोजनाएँ एवं जलप्रपात',
      '5. बिहार की जलवायु, मिट्टी एवं वन संसाधन',
      '6. बिहार की जनगणना 2011 एवं प्रमुख आँकड़े',
      '7. बिहार की अर्थव्यवस्था, कृषि एवं उद्योग',
      '8. बिहार की कला, संस्कृति, मेले, पर्व एवं भाषाएँ',
      '9. बिहार की राजव्यवस्था, प्रशासन एवं पंचायती राज',
      '10. बिहार सरकार की प्रमुख योजनाएँ एवं करंट स्टैटिक GK',
    ],
  },
];

// Simple per-file mutex to prevent concurrent JSON write races during parallel or rapid clicks
const fileLocks = new Map<string, Promise<void>>();
async function withFileLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = fileLocks.get(key) || Promise.resolve();
  let release!: () => void;
  const next = new Promise<void>((res) => {
    release = res;
  });
  fileLocks.set(key, prev.then(() => next));
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (fileLocks.get(key) === next) {
      fileLocks.delete(key);
    }
  }
}

export function normalizeQuestionKey(text: string): string {
  return String(text || '')
    .toLowerCase()
    .replace(/[\u0900-\u097F\w]+/g, (m) => m)
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getTokenSet(text: string): Set<string> {
  const norm = normalizeQuestionKey(text);
  return new Set(norm.split(' ').filter((w) => w.length >= 2));
}

function isNearDuplicate(candidate: string, existingList: string[]): boolean {
  const candNorm = normalizeQuestionKey(candidate);
  if (!candNorm || candNorm.length < 8) return true;
  const candTokens = getTokenSet(candidate);

  for (const ex of existingList) {
    const exNorm = normalizeQuestionKey(ex);
    if (!exNorm) continue;
    if (candNorm === exNorm) return true;
    if (candNorm.length > 20 && exNorm.length > 20) {
      if (candNorm.includes(exNorm) || exNorm.includes(candNorm)) return true;
    }
    const exTokens = getTokenSet(ex);
    if (candTokens.size >= 4 && exTokens.size >= 4) {
      let inter = 0;
      candTokens.forEach((t) => {
        if (exTokens.has(t)) inter++;
      });
      const union = candTokens.size + exTokens.size - inter;
      if (union > 0 && inter / union >= 0.74) {
        return true;
      }
    }
  }
  return false;
}

export async function rebuildMcqManifest(): Promise<void> {
  const entries = await fs.readdir(MCQ_BANK_DIR);
  const jsonFiles = entries
    .filter((f) => f.endsWith('.json') && f !== 'manifest.json')
    .sort();

  const files: string[] = [];
  const counts: Record<string, number> = {};

  for (const fileName of jsonFiles) {
    const baseName = fileName.replace(/\.json$/i, '');
    try {
      const raw = await fs.readFile(path.join(MCQ_BANK_DIR, fileName), 'utf-8');
      const parsed = JSON.parse(raw) as { lessons?: Record<string, any[]> };
      if (!parsed || typeof parsed.lessons !== 'object') continue;
      files.push(baseName);
      for (const [lid, tuples] of Object.entries(parsed.lessons)) {
        if (lid.startsWith('_') || !Array.isArray(tuples)) continue;
        counts[lid] = tuples.length;
      }
    } catch {
      // Skip malformed file
    }
  }

  const tmpPath = path.join(MCQ_BANK_DIR, 'manifest.json.tmp');
  const finalPath = path.join(MCQ_BANK_DIR, 'manifest.json');
  await fs.writeFile(
    tmpPath,
    JSON.stringify({ v: 1, files, counts }),
    'utf-8'
  );
  await fs.rename(tmpPath, finalPath);
}

export async function getCompetitionBankCatalog() {
  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
  let totalChapters = 0;
  let totalMcqs = 0;
  let ready50Plus = 0;

  const subjects = await Promise.all(
    COMPETITION_SYLLABUS_CATALOG.map(async (entry) => {
      const filePath = path.join(MCQ_BANK_DIR, `${entry.fileKey}.json`);
      let payload: SubjectQuestionBankPayload | null = null;
      try {
        const raw = await fs.readFile(filePath, 'utf-8');
        payload = JSON.parse(raw);
      } catch {
        payload = null;
      }

      const lessonsMap = payload?.lessons || {};
      let subjectMcqs = 0;
      let subjectReady50 = 0;

      const chapters = entry.chapters.map((chapterTitle, idx) => {
        const chNum = idx + 1;
        const lessonKey = `${entry.lessonPrefix}${chNum}`;
        const items = Array.isArray(lessonsMap[lessonKey]) ? lessonsMap[lessonKey] : [];
        const count = items.length;
        subjectMcqs += count;
        totalMcqs += count;
        totalChapters += 1;
        if (count >= 50) {
          subjectReady50 += 1;
          ready50Plus += 1;
        }
        return {
          lessonKey,
          chapterNum: chNum,
          title: chapterTitle,
          count,
        };
      });

      return {
        fileKey: entry.fileKey,
        subjectId: entry.subjectId,
        subjectNumber: entry.subjectNumber,
        subjectGroupHi: entry.subjectGroupHi,
        titleHi: entry.titleHi,
        titleEn: entry.titleEn,
        sectionId: entry.sectionId,
        totalChapters: chapters.length,
        totalMcqs: subjectMcqs,
        ready50Plus: subjectReady50,
        chapters,
      };
    })
  );

  return {
    ok: true,
    geminiConfigured,
    totals: {
      subjects: subjects.length,
      chapters: totalChapters,
      mcqs: totalMcqs,
      ready50Plus,
    },
    subjects,
  };
}

const VALID_FORMATS: McqFormatType[] = [
  'DIRECT_MCQ',
  'MULTI_STATEMENT',
  'ASSERTION_REASON',
  'MATCH_COLUMN',
  'CHRONOLOGICAL',
  'DATA_SUFFICIENCY',
  'CASE_STUDY',
  'NEGATIVE_NOT',
];

const GENERATION_JSON_SCHEMA = {
  type: 'object',
  properties: {
    questions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          questionType: {
            type: 'string',
            enum: VALID_FORMATS,
          },
          question: { type: 'string' },
          options: {
            type: 'array',
            items: { type: 'string' },
          },
          correctAnswer: { type: 'integer' },
          explanation: { type: 'string' },
          statements: {
            type: 'array',
            items: { type: 'string' },
          },
          assertion: { type: 'string' },
          reason: { type: 'string' },
          matchRows: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                leftKey: { type: 'string' },
                leftText: { type: 'string' },
                rightKey: { type: 'string' },
                rightText: { type: 'string' },
              },
              required: ['leftKey', 'leftText', 'rightKey', 'rightText'],
            },
          },
          passage: { type: 'string' },
          negativeHighlight: { type: 'string' },
          examTip: { type: 'string' },
        },
        required: ['questionType', 'question', 'options', 'correctAnswer', 'explanation'],
      },
    },
  },
  required: ['questions'],
};

interface GeneratedRawMcq {
  questionType?: string;
  question?: string;
  options?: string[];
  correctAnswer?: number;
  explanation?: string;
  statements?: string[];
  assertion?: string;
  reason?: string;
  matchRows?: Array<{
    leftKey: string;
    leftText: string;
    rightKey: string;
    rightText: string;
  }>;
  passage?: string;
  negativeHighlight?: string;
  examTip?: string;
}

function validateAndConvertItem(
  raw: GeneratedRawMcq,
  lessonKey: string,
  chapterTitle: string,
  subjectTitleEn: string,
  sectionId: 'gk' | 'gs' | 'math' | 'reasoning',
  seqNum: number
): { tuple: CompactQuestionTuple; type: McqFormatType } | null {
  const qText = String(raw?.question || '').trim();
  const opts = Array.isArray(raw?.options)
    ? raw.options.map((o) => String(o ?? '').trim()).filter(Boolean)
    : [];
  if (!qText || opts.length < 4) return null;
  const cleanOpts = opts.slice(0, 4);
  if (new Set(cleanOpts.map((o) => o.toLowerCase())).size < 3) return null;

  const ans = Number(raw?.correctAnswer);
  if (!Number.isInteger(ans) || ans < 0 || ans > 3) return null;

  let qType: McqFormatType = VALID_FORMATS.includes(raw?.questionType as McqFormatType)
    ? (raw.questionType as McqFormatType)
    : 'DIRECT_MCQ';

  const meta: Record<string, any> = {
    questionType: qType,
    sectionId,
    examYear: 'AI 8-Format Bank',
  };

  if (qType === 'MULTI_STATEMENT' || qType === 'CHRONOLOGICAL' || qType === 'DATA_SUFFICIENCY') {
    const stmts = Array.isArray(raw?.statements)
      ? raw.statements.map((s) => String(s || '').trim()).filter(Boolean)
      : [];
    if (stmts.length < 2) return null;
    meta.statements = stmts;
    if (qType === 'CHRONOLOGICAL') meta.sequenceItems = stmts;
    if (qType === 'DATA_SUFFICIENCY') meta.dataSufficiencyStatements = stmts;
  } else if (qType === 'ASSERTION_REASON') {
    const a = String(raw?.assertion || '').trim();
    const r = String(raw?.reason || '').trim();
    if (!a || !r) return null;
    meta.assertion = a;
    meta.reason = r;
  } else if (qType === 'MATCH_COLUMN') {
    const rows = Array.isArray(raw?.matchRows)
      ? raw.matchRows
          .map((row, idx) => ({
            leftKey: String(row?.leftKey || String.fromCharCode(97 + idx)).trim(),
            leftText: String(row?.leftText || '').trim(),
            rightKey: String(row?.rightKey || String(idx + 1)).trim(),
            rightText: String(row?.rightText || '').trim(),
          }))
          .filter((row) => row.leftText && row.rightText)
      : [];
    if (rows.length < 3) return null;
    meta.matchColumns = {
      list1Title: 'सूची-I',
      list2Title: 'सूची-II',
      rows,
    };
  } else if (qType === 'CASE_STUDY') {
    const passage = String(raw?.passage || '').trim();
    if (passage.length < 30) return null;
    meta.passage = passage;
  } else if (qType === 'NEGATIVE_NOT') {
    meta.negativeHighlight = String(raw?.negativeHighlight || 'नहीं').trim();
  }

  if (raw?.examTip) {
    meta.examTip = String(raw.examTip).trim();
  }

  const cleanTopic = chapterTitle.replace(/^\d+\.\s*/, '').trim();
  const explanation = String(raw?.explanation || '').trim() || `अध्याय '${cleanTopic}' के अनुसार सही उत्तर विकल्प ${['A', 'B', 'C', 'D'][ans]} है।`;
  const id = `${lessonKey}_ai_${Date.now().toString(36)}_${seqNum}`;

  const tuple: CompactQuestionTuple = [
    id,
    qText,
    cleanOpts,
    ans,
    explanation,
    '8-Type AI',
    subjectTitleEn,
    cleanTopic,
    meta,
  ];

  return { tuple, type: qType };
}

function getFormatPlanForBatch(count: number): Record<McqFormatType, number> {
  const base = Math.max(1, Math.floor(count / 8));
  const plan: Record<McqFormatType, number> = {
    DIRECT_MCQ: count - base * 7,
    MULTI_STATEMENT: base,
    ASSERTION_REASON: base,
    MATCH_COLUMN: base,
    CHRONOLOGICAL: base,
    DATA_SUFFICIENCY: base,
    CASE_STUDY: base,
    NEGATIVE_NOT: base,
  };
  return plan;
}

export async function handleGenerateChapterMcqs(body: {
  fileKey?: string;
  lessonKey?: string;
  targetCount?: number;
  batchSize?: number;
}) {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return {
      status: 400,
      body: {
        ok: false,
        needsSecret: true,
        error:
          'Google AI Studio Secrets में GEMINI_API_KEY सेट नहीं है। कृपया Settings > Secrets में GEMINI_API_KEY जोड़ें, फिर पुनः प्रयास करें।',
      },
    };
  }

  const fileKey = String(body?.fileKey || '').trim();
  const lessonKey = String(body?.lessonKey || '').trim();
  const entry = COMPETITION_SYLLABUS_CATALOG.find((s) => s.fileKey === fileKey);
  if (!entry) {
    return { status: 400, body: { ok: false, error: `अमान्य विषय फ़ाइल: ${fileKey}` } };
  }

  const chMatch = lessonKey.match(new RegExp(`^${entry.lessonPrefix}(\\d+)$`));
  const chNum = chMatch ? parseInt(chMatch[1], 10) : NaN;
  if (!Number.isInteger(chNum) || chNum < 1 || chNum > entry.chapters.length) {
    return { status: 400, body: { ok: false, error: `अमान्य अध्याय कुंजी: ${lessonKey}` } };
  }

  const chapterTitle = entry.chapters[chNum - 1];
  const targetCount = Math.min(200, Math.max(50, Number(body?.targetCount) || 55));
  const requestedChunkCap = Math.min(28, Math.max(12, Number(body?.batchSize) || 25));
  const filePath = path.join(MCQ_BANK_DIR, `${entry.fileKey}.json`);

  // Read existing chapter questions first to compute remaining need
  let existingPayload: SubjectQuestionBankPayload = {
    v: 1,
    board: 'competition',
    classLevel: 'COMPETITION',
    subjectId: entry.subjectId,
    lessons: {},
  };

  try {
    if (fsSync.existsSync(filePath)) {
      const raw = await fs.readFile(filePath, 'utf-8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.lessons === 'object') {
        existingPayload = parsed;
      }
    }
  } catch {
    // Use empty fallback payload
  }

  const existingLessonArr = Array.isArray(existingPayload.lessons[lessonKey])
    ? existingPayload.lessons[lessonKey]
    : [];

  if (existingLessonArr.length >= targetCount) {
    return {
      status: 200,
      body: {
        ok: true,
        fileKey,
        lessonKey,
        chapterTitle,
        added: 0,
        totalInChapter: existingLessonArr.length,
        newlyAddedItems: [],
        typeBreakdown: {},
        message: `अध्याय "${chapterTitle}" में पहले से ही ${existingLessonArr.length} प्रश्न उपलब्ध हैं।`,
      },
    };
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const existingQuestionTexts: string[] = [];
  for (const [lid, arr] of Object.entries(existingPayload.lessons || {})) {
    if (lid.startsWith('_') || !Array.isArray(arr)) continue;
    for (const tuple of arr) {
      if (tuple?.[1]) existingQuestionTexts.push(String(tuple[1]));
    }
  }

  const lessonTexts = existingLessonArr.map((t) => String(t?.[1] || '')).filter(Boolean);
  const neededTotal = targetCount - existingLessonArr.length;
  const acceptedTuples: CompactQuestionTuple[] = [];
  const typeBreakdown: Record<string, number> = {};

  let attemptRound = 0;
  const maxRounds = Math.min(8, Math.ceil(neededTotal / 15) + 2);

  while (acceptedTuples.length < neededTotal && attemptRound < maxRounds) {
    attemptRound += 1;
    const stillNeeded = neededTotal - acceptedTuples.length;
    const askCount = Math.min(requestedChunkCap, Math.max(10, stillNeeded + 3));
    const plan = getFormatPlanForBatch(askCount);

    const recentStems = [...lessonTexts, ...acceptedTuples.map((t) => t[1])]
      .slice(-45)
      .map((q, idx) => `${idx + 1}. ${q.slice(0, 110)}`)
      .join('\n');

    const systemInstruction = `You are a senior Indian competitive exam (UPSC, BPSC, BSSC, Bihar Police, SSC CGL, Lucent GK) question setter writing strictly in natural academic Hindi (देवनागरी).
Rules:
1. Every question MUST strictly test factual/conceptual knowledge of the requested chapter ONLY. Never drift to unrelated chapters or filler trivia.
2. Zero repetition: never paraphrase or repeat any stem from the existing questions list.
3. Generate balanced items across all 8 required formats:
   - DIRECT_MCQ (${plan.DIRECT_MCQ}): crisp direct competitive exam question with 4 plausible options.
   - MULTI_STATEMENT (${plan.MULTI_STATEMENT}): provide 2-3 statements in "statements" array (e.g. "1. ...", "2. ...") and options like ["केवल 1", "केवल 2", "1 और 2 दोनों", "न तो 1 और न ही 2"].
   - ASSERTION_REASON (${plan.ASSERTION_REASON}): fill "assertion" (कथन A) and "reason" (कारण R), standard 4 options.
   - MATCH_COLUMN (${plan.MATCH_COLUMN}): fill "matchRows" with 4 pairs {leftKey:'a'..d, leftText, rightKey:'1'..4, rightText} (correctly matched or shuffled matching codes in options like "a-2, b-1, c-4, d-3").
   - CHRONOLOGICAL (${plan.CHRONOLOGICAL}): fill "statements" with 3-4 numbered events/items to order chronologically and arrow sequences in "options".
   - DATA_SUFFICIENCY (${plan.DATA_SUFFICIENCY}): provide 2 numbered statements ("कथन I: ...", "कथन II: ...") in "statements" asking whether they suffice to determine/verify a specific historical/scientific/geographical fact from this chapter.
   - CASE_STUDY (${plan.CASE_STUDY}): provide a factual 2-3 sentence "passage" directly on a subtopic of this chapter and ask an analytical question with 4 options.
   - NEGATIVE_NOT (${plan.NEGATIVE_NOT}): ask "...निम्नलिखित में से कौन-सा सही नहीं है / संबंधित नहीं है?" and set "negativeHighlight".
4. "correctAnswer" MUST be integer 0, 1, 2, or 3 matching the exact index in "options" (4 strings).
5. Provide a concise, accurate Hindi "explanation" explaining why the correct option is right.`;

    const prompt = `विषय (Subject): ${entry.titleHi} (${entry.titleEn})
अध्याय (Chapter): ${chapterTitle}
लक्ष्य परीक्षा स्तर: Bihar Police, BSSC CGL / Inter Level, BPSC, SSC, Railway (Lucent Standard)

कृपया उपरोक्त अध्याय "${chapterTitle}" से ठीक ${askCount} नए, सटीक, सिलेबस-आधारित, नॉन-रिपीट 8-Format MCQs बनाइए।

पहले से मौजूद प्रश्नों के मुख्य विषय/वाक्य (इन्हें बिल्कुल दोहराना नहीं है):
${recentStems || '(अभी कोई प्रश्न मौजूद नहीं है)'}`;

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: prompt,
        system_instruction: systemInstruction,
        generation_config: {
          thinking_level: 'low',
        },
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: GENERATION_JSON_SCHEMA as any,
        },
      });

      const rawText = interaction.output_text?.trim() || '{}';
      const parsed = JSON.parse(rawText) as { questions?: GeneratedRawMcq[] };
      const items = Array.isArray(parsed?.questions) ? parsed.questions : [];

      for (const rawItem of items) {
        if (acceptedTuples.length >= neededTotal) break;
        const converted = validateAndConvertItem(
          rawItem,
          lessonKey,
          chapterTitle,
          entry.titleEn,
          entry.sectionId,
          existingLessonArr.length + acceptedTuples.length + 1
        );
        if (!converted) continue;

        const qStr = converted.tuple[1];
        if (
          isNearDuplicate(qStr, existingQuestionTexts) ||
          isNearDuplicate(
            qStr,
            acceptedTuples.map((t) => t[1])
          )
        ) {
          continue;
        }

        acceptedTuples.push(converted.tuple);
        existingQuestionTexts.push(qStr);
        typeBreakdown[converted.type] = (typeBreakdown[converted.type] || 0) + 1;
      }
    } catch (err: any) {
      const msg = String(err?.message || err || 'Gemini API error');
      if (
        msg.includes('API_KEY_INVALID') ||
        msg.includes('PERMISSION_DENIED') ||
        msg.includes('403') ||
        msg.includes('400')
      ) {
        return {
          status: 400,
          body: {
            ok: false,
            error: `Gemini API Key त्रुटि: कृपया Settings > Secrets में GEMINI_API_KEY जांचें। (${msg})`,
          },
        };
      }
      if (acceptedTuples.length > 0) {
        break;
      }
      return {
        status: 502,
        body: {
          ok: false,
          error: `AI प्रश्न जनरेशन विफल रहा: ${msg}`,
        },
      };
    }
  }

  if (acceptedTuples.length === 0) {
    return {
      status: 500,
      body: {
        ok: false,
        error: `अध्याय "${chapterTitle}" के लिए अद्वितीय प्रश्न तैयार नहीं हो सके। कृपया पुनः प्रयास करें।`,
      },
    };
  }

  // Atomic file write under per-file lock
  const savedResult = await withFileLock(entry.fileKey, async () => {
    let latestPayload: SubjectQuestionBankPayload = {
      v: 1,
      board: 'competition',
      classLevel: 'COMPETITION',
      subjectId: entry.subjectId,
      lessons: {},
    };
    try {
      if (fsSync.existsSync(filePath)) {
        const raw = await fs.readFile(filePath, 'utf-8');
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed.lessons === 'object') {
          latestPayload = parsed;
        }
      }
    } catch {
      // Keep default
    }

    const currentLessonArr: CompactQuestionTuple[] = Array.isArray(latestPayload.lessons[lessonKey])
      ? [...latestPayload.lessons[lessonKey]]
      : [];
    const currentKeys = currentLessonArr.map((t) => String(t?.[1] || ''));

    const finalToAppend = acceptedTuples.filter((t) => !isNearDuplicate(t[1], currentKeys));
    latestPayload.lessons[lessonKey] = [...currentLessonArr, ...finalToAppend];

    const tmpPath = `${filePath}.tmp`;
    await fs.writeFile(tmpPath, JSON.stringify(latestPayload), 'utf-8');
    await fs.rename(tmpPath, filePath);

    await rebuildMcqManifest();

    return {
      added: finalToAppend.length,
      totalInChapter: latestPayload.lessons[lessonKey].length,
      newlyAddedItems: finalToAppend,
    };
  });

  return {
    status: 200,
    body: {
      ok: true,
      fileKey,
      lessonKey,
      chapterTitle,
      added: savedResult.added,
      totalInChapter: savedResult.totalInChapter,
      typeBreakdown,
      newlyAddedItems: savedResult.newlyAddedItems.map((t) => ({
        id: t[0],
        question: t[1],
        options: t[2],
        correctAnswer: t[3],
        explanation: t[4],
        topic: t[7],
        ...(t[8] || {}),
      })),
    },
  };
}
