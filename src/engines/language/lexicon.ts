/**
 * Vachan Language Engine — Complete Number Lexicons
 * Complete Hindi (Devanagari & Romanized) and English Lexicons (0-100)
 * Multipliers (hundred/sau, thousand/hazaar, lakh, crore)
 * Special Hindi fractional forms (dedh=1.5, dhai=2.5, sawa=1.25, sadhe=+0.5)
 *
 * Exported in a structured, inspectable format for external linguistic validation by Gemini & native speakers (SPEC 8.1, Acceptance P2, Criterion U8).
 */

export interface LexiconEntry {
  word: string;
  value?: number;
  multiplier?: number;
  specialFraction?: number; // dedh=1.5, dhai=2.5, sawa=1.25
  isSadheOffset?: boolean; // sadhe=+0.5
  language: 'en' | 'hi-Latn' | 'hi-Deva';
}

export const ENGLISH_NUMBERS_1_TO_100: Record<number, string> = {
  1: 'one', 2: 'two', 3: 'three', 4: 'four', 5: 'five',
  6: 'six', 7: 'seven', 8: 'eight', 9: 'nine', 10: 'ten',
  11: 'eleven', 12: 'twelve', 13: 'thirteen', 14: 'fourteen', 15: 'fifteen',
  16: 'sixteen', 17: 'seventeen', 18: 'eighteen', 19: 'nineteen', 20: 'twenty',
  21: 'twenty-one', 22: 'twenty-two', 23: 'twenty-three', 24: 'twenty-four', 25: 'twenty-five',
  26: 'twenty-six', 27: 'twenty-seven', 28: 'twenty-eight', 29: 'twenty-nine', 30: 'thirty',
  31: 'thirty-one', 32: 'thirty-two', 33: 'thirty-three', 34: 'thirty-four', 35: 'thirty-five',
  36: 'thirty-six', 37: 'thirty-seven', 38: 'thirty-eight', 39: 'thirty-nine', 40: 'forty',
  41: 'forty-one', 42: 'forty-two', 43: 'forty-three', 44: 'forty-four', 45: 'forty-five',
  46: 'forty-six', 47: 'forty-seven', 48: 'forty-eight', 49: 'forty-nine', 50: 'fifty',
  51: 'fifty-one', 52: 'fifty-two', 53: 'fifty-three', 54: 'fifty-four', 55: 'fifty-five',
  56: 'fifty-six', 57: 'fifty-seven', 58: 'fifty-eight', 59: 'fifty-nine', 60: 'sixty',
  61: 'sixty-one', 62: 'sixty-two', 63: 'sixty-three', 64: 'sixty-four', 65: 'sixty-five',
  66: 'sixty-six', 67: 'sixty-seven', 68: 'sixty-eight', 69: 'sixty-nine', 70: 'seventy',
  71: 'seventy-one', 72: 'seventy-two', 73: 'seventy-three', 74: 'seventy-four', 75: 'seventy-five',
  76: 'seventy-six', 77: 'seventy-seven', 78: 'seventy-eight', 79: 'seventy-nine', 80: 'eighty',
  81: 'eighty-one', 82: 'eighty-two', 83: 'eighty-three', 84: 'eighty-four', 85: 'eighty-five',
  86: 'eighty-six', 87: 'eighty-seven', 88: 'eighty-eight', 89: 'eighty-nine', 90: 'ninety',
  91: 'ninety-one', 92: 'ninety-two', 93: 'ninety-three', 94: 'ninety-four', 95: 'ninety-five',
  96: 'ninety-six', 97: 'ninety-seven', 98: 'ninety-eight', 99: 'ninety-nine', 100: 'hundred',
};

export const HINDI_DEVANAGARI_NUMBERS_1_TO_100: Record<number, string> = {
  1: 'एक', 2: 'दो', 3: 'तीन', 4: 'चार', 5: 'पाँच',
  6: 'छह', 7: 'सात', 8: 'आठ', 9: 'नौ', 10: 'दस',
  11: 'ग्यारह', 12: 'बारह', 13: 'तेरह', 14: 'चौदह', 15: 'पंद्रह',
  16: 'सोलह', 17: 'सत्रह', 18: 'अठारह', 19: 'उन्नीस', 20: 'बीस',
  21: 'इक्कीस', 22: 'बाईस', 23: 'तेईस', 24: 'चौबीस', 25: 'पच्चीस',
  26: 'छब्बीस', 27: 'सत्ताईस', 28: 'अट्ठाईस', 29: 'उनतीस', 30: 'तीस',
  31: 'इकत्तीस', 32: 'बत्तीस', 33: 'तैंतीस', 34: 'चौंतीस', 35: 'पैंतीस',
  36: 'छत्तीस', 37: 'सैंतीस', 38: 'अड़तीस', 39: 'उनतालीस', 40: 'चालीस',
  41: 'इकतालीस', 42: 'बयालीस', 43: 'तैंतालीस', 44: 'चवालीस', 45: 'पैंतालीस',
  46: 'छियालीस', 47: 'सैंतालीस', 48: 'अड़तालीस', 49: 'उनचास', 50: 'पचास',
  51: 'इक्यावन', 52: 'बावन', 53: 'तिरपन', 54: 'चौवन', 55: 'पचपन',
  56: 'छप्पन', 57: 'सत्तावन', 58: 'अट्ठावन', 59: 'उनसठ', 60: 'साठ',
  61: 'इकसठ', 62: 'बासठ', 63: 'तिरसठ', 64: 'चौंसठ', 65: 'पैंसठ',
  66: 'छियासठ', 67: 'सरसठ', 68: 'अड़सठ', 69: 'उनहत्तर', 70: 'सत्तर',
  71: 'इकहत्तर', 72: 'बहत्तर', 73: 'तिहत्तर', 74: 'चौहत्तर', 75: 'पचहत्तर',
  76: 'छिहत्तर', 77: 'सतहत्तर', 78: 'अठहत्तर', 79: 'उन्यासी', 80: 'अस्सी',
  81: 'इक्यासी', 82: 'बयासी', 83: 'तिरासी', 84: 'चौरासी', 85: 'पचासी',
  86: 'छियासी', 87: 'सत्तासी', 88: 'अट्ठासी', 89: 'नवासी', 90: 'नब्बे',
  91: 'इक्यानवे', 92: 'बानवे', 93: 'तिरानवे', 94: 'चौरानवे', 95: 'पचानवे',
  96: 'छियानवे', 97: 'सत्तानवे', 98: 'अट्ठानवे', 99: 'निन्यानवे', 100: 'सौ',
};

export const HINDI_ROMAN_NUMBERS_1_TO_100: Record<number, string[]> = {
  1: ['ek'], 2: ['do'], 3: ['teen', 'tin'], 4: ['chaar', 'char'], 5: ['paanch', 'panch'],
  6: ['chhe', 'chhah'], 7: ['saat', 'sat'], 8: ['aath', 'aat'], 9: ['nau'], 10: ['das', 'dus'],
  11: ['gyarah', 'gyara'], 12: ['barah', 'bara'], 13: ['terah'], 14: ['chaudah', 'chauda'], 15: ['pandrah', 'pandra'],
  16: ['solah', 'sola'], 17: ['satrah', 'satra'], 18: ['atharah', 'athara', 'attharah'], 19: ['unnees', 'unnis'], 20: ['bees', 'bis'],
  21: ['ikkees', 'ikkis'], 22: ['baaees', 'bais'], 23: ['teees', 'teis'], 24: ['chaubees', 'chaubis'], 25: ['pachis', 'pachees', 'pachchees', 'pachhis'],
  26: ['chhabbees', 'chhabbis'], 27: ['sattaees', 'sattais'], 28: ['atthaees', 'atthais'], 29: ['untees', 'untis'], 30: ['tees', 'tis'],
  31: ['ikattees', 'ikattis'], 32: ['battees', 'battis'], 33: ['taintees', 'taintis'], 34: ['chauntees', 'chauntis'], 35: ['paintees', 'paintis'],
  36: ['chhattees', 'chhattis'], 37: ['saintees', 'saintis'], 38: ['adtees', 'adtis', 'arhtees'], 39: ['untaalees', 'untalis'], 40: ['chaalees', 'chalis'],
  41: ['iktaalees', 'iktalis'], 42: ['bayaalees', 'bayalis'], 43: ['taintaalees', 'taintalis'], 44: ['chawaalees', 'chawalis'], 45: ['paintaalees', 'paintalis'],
  46: ['chhiyaalees', 'chhiyalis'], 47: ['saintaalees', 'saintalis'], 48: ['adtaalees', 'adtalis'], 49: ['unchaas', 'unchas'], 50: ['pachas', 'pachaas'],
  51: ['ikyaawan', 'ikyawan'], 52: ['baawan', 'bawan'], 53: ['tirpan'], 54: ['chauwan', 'chauvan'], 55: ['pachpan'],
  56: ['chhappan'], 57: ['sattaawan', 'sattawan'], 58: ['atthaawan', 'atthawan'], 59: ['unsath'], 60: ['saath'],
  61: ['iksath'], 62: ['baasath', 'basath'], 63: ['tirsath', 'tirasath'], 64: ['chaunsath'], 65: ['painsath'],
  66: ['chhiyaasath', 'chhiyasath'], 67: ['sarsath', 'sadsath'], 68: ['adsath', 'arhsath'], 69: ['unhattar'], 70: ['sattar'],
  71: ['ikhattar'], 72: ['bahattar'], 73: ['tihattar'], 74: ['chauhattar'], 75: ['pachhattar'],
  76: ['chhihattar'], 77: ['sathattar'], 78: ['athhattar'], 79: ['unyaasi', 'unyasi', 'unasi'], 80: ['assee', 'assi'],
  81: ['ikyaasi', 'ikyasi'], 82: ['bayaasi', 'bayasi'], 83: ['tiraasi', 'tirasi'], 84: ['chauraasi', 'chaurasi'], 85: ['pachaasi', 'pachasi'],
  86: ['chhiyaasi', 'chhiyasi'], 87: ['sattaasi', 'sattasi'], 88: ['atthaasi', 'atthasi'], 89: ['nawaasi', 'nawasi'], 90: ['nabbe', 'navve'],
  91: ['ikyaanwe', 'ikyanwe', 'ikyanve'], 92: ['baanwe', 'banwe', 'banve'], 93: ['tiraanwe', 'tiranwe', 'tiranve'], 94: ['chauraanwe', 'chauranwe', 'chauranve'], 95: ['pachaanwe', 'pachanwe', 'pachanve'],
  96: ['chhiyaanwe', 'chhiyanwe', 'chhiyanve'], 97: ['sattaanwe', 'sattanwe', 'sattanve'], 98: ['atthaanwe', 'atthanwe', 'atthanve'], 99: ['ninyaanwe', 'ninyanwe', 'ninyanve'], 100: ['sau'],
};

// Global consolidated lookup map
export const NUMBER_LEXICON: Record<string, LexiconEntry> = {};

function addEntry(word: string, entry: Omit<LexiconEntry, 'word'>) {
  const normalized = word.toLowerCase().trim();
  const existing = NUMBER_LEXICON[normalized];
  NUMBER_LEXICON[normalized] = {
    ...(existing ?? {}),
    ...entry,
    word: normalized,
    // If it's a multiplier of 100, it's also value: 100
    ...(entry.multiplier === 100 && !entry.value ? { value: 100 } : {}),
  };
}

// 1. Zeros
addEntry('zero', { value: 0, language: 'en' });
addEntry('shunya', { value: 0, language: 'hi-Latn' });
addEntry('शून्य', { value: 0, language: 'hi-Deva' });

// 2. English 1 to 100
for (let i = 1; i <= 100; i++) {
  const en = ENGLISH_NUMBERS_1_TO_100[i];
  addEntry(en, { value: i, language: 'en' });
  if (en.includes('-')) {
    addEntry(en.replace('-', ' '), { value: i, language: 'en' });
  }
}

// English compound tens (twenty, thirty, etc.)
const ENGLISH_TENS: Record<string, number> = {
  twenty: 20, thirty: 30, forty: 40, fifty: 50,
  sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};
for (const [tenWord, tenVal] of Object.entries(ENGLISH_TENS)) {
  for (let u = 1; u <= 9; u++) {
    const unitWord = ENGLISH_NUMBERS_1_TO_100[u];
    addEntry(`${tenWord} ${unitWord}`, { value: tenVal + u, language: 'en' });
  }
}

// 3. Devanagari 1 to 100
for (let i = 1; i <= 100; i++) {
  const deva = HINDI_DEVANAGARI_NUMBERS_1_TO_100[i];
  addEntry(deva, { value: i, language: 'hi-Deva' });
}
// Additional common Devanagari variants
addEntry('छः', { value: 6, language: 'hi-Deva' });
addEntry('पांच', { value: 5, language: 'hi-Deva' });

// 4. Romanized Hindi 1 to 100
for (let i = 1; i <= 100; i++) {
  const variants = HINDI_ROMAN_NUMBERS_1_TO_100[i];
  for (const v of variants) {
    addEntry(v, { value: i, language: 'hi-Latn' });
  }
}

// 5. Multipliers
addEntry('hundred', { multiplier: 100, language: 'en' });
addEntry('sau', { multiplier: 100, language: 'hi-Latn' });
addEntry('सौ', { multiplier: 100, language: 'hi-Deva' });

addEntry('thousand', { multiplier: 1000, language: 'en' });
addEntry('hazaar', { multiplier: 1000, language: 'hi-Latn' });
addEntry('hazar', { multiplier: 1000, language: 'hi-Latn' });
addEntry('hajar', { multiplier: 1000, language: 'hi-Latn' });
addEntry('हज़ार', { multiplier: 1000, language: 'hi-Deva' });
addEntry('हजार', { multiplier: 1000, language: 'hi-Deva' });

addEntry('lakh', { multiplier: 100000, language: 'hi-Latn' });
addEntry('lac', { multiplier: 100000, language: 'hi-Latn' });
addEntry('लाख', { multiplier: 100000, language: 'hi-Deva' });

addEntry('crore', { multiplier: 10000000, language: 'en' });
addEntry('karod', { multiplier: 10000000, language: 'hi-Latn' });
addEntry('करोड़', { multiplier: 10000000, language: 'hi-Deva' });
addEntry('करोड', { multiplier: 10000000, language: 'hi-Deva' });

// 6. Special Hindi fractional forms (SPEC 8.1)
// dedh = 1.5
addEntry('dedh', { specialFraction: 1.5, language: 'hi-Latn' });
addEntry('डेढ़', { specialFraction: 1.5, language: 'hi-Deva' });

// dhai = 2.5
addEntry('dhai', { specialFraction: 2.5, language: 'hi-Latn' });
addEntry('ढाई', { specialFraction: 2.5, language: 'hi-Deva' });

// sawa = 1.25 (before multiplier)
addEntry('sawa', { specialFraction: 1.25, language: 'hi-Latn' });
addEntry('सवा', { specialFraction: 1.25, language: 'hi-Deva' });

// sadhe = +0.5 (before multiplier and number)
addEntry('sadhe', { isSadheOffset: true, language: 'hi-Latn' });
addEntry('साढ़े', { isSadheOffset: true, language: 'hi-Deva' });

/**
 * Direct lexicon lookup for a word
 */
export function lookupNumberWord(word: string): LexiconEntry | undefined {
  if (!word) return undefined;
  const normalized = word.toLowerCase().trim();
  return NUMBER_LEXICON[normalized];
}
