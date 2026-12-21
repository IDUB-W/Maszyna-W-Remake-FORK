/**
 * Offline retrieval for the on-device chat (mobile app only).
 *
 * The knowledge base (public/rag/rag-chunks.json) is generated on a PC by
 * Scripts/BuildRagChunks.py. On the phone we rank its chunks with BM25 – no
 * embedding model or vector database is needed – and pass the best ones to the
 * local Qwen model as context.
 */

export interface RagChunk {
  id: number;
  source: string;
  page?: number;
  text: string;
}

export interface RagKnowledgeBase {
  version: number;
  createdAt: string;
  chunks: RagChunk[];
}

export interface RagHit {
  chunk: RagChunk;
  score: number;
}

export const RAG_CHUNKS_URL = '/rag/rag-chunks.json';
export const RAG_TOP_K = 3;
export const RAG_FRAGMENT_CHARS = 900;

// Separate settings for Gemini API (no local latency limit, full chunks).
export const GEMINI_RAG_TOP_K = 8;

// BM25 parameters (standard values).
const K1 = 1.2;
const B = 0.75;
const PREFIX_LENGTH = 6;
const GEMINI_PREFIX_LENGTH = 5;

const STOP_WORDS = new Set(
  (
    'a aby ale albo ani az bo by byc byl co czy dla do gdy gdzie i ich ile im jak jaka jaki jakie jako jest je jego jej ' +
    'juz ktora ktore ktory ma moze na nad nie o od oraz po pod przez przy robi sie sa ta tak te tego ten to tu w we z ' +
    'za ze dziala czym opisz wyjasnij podaj sluzy czego co oznacza dzieje wyglada potrzebny potrzebna uzywa uzywany'
  ).split(' ')
);

const GEMINI_STOP_WORDS = new Set([
  ...STOP_WORDS,
  'siebie', 'pokaz', 'prosty', 'prosta', 'proste', 'napisz', 'zrob',
  'dwie', 'dwa', 'trzy', 'mozna', 'trzeba', 'moge', 'chce',
  // Common English stop words
  'the', 'is', 'are', 'a', 'an', 'of', 'to', 'in', 'for', 'on', 'with', 'at', 'by', 'from',
  'how', 'what', 'why', 'when', 'where', 'can', 'you', 'me', 'my', 'show', 'write', 'give',
  'simple', 'example', 'sample', 'please', 'explain', 'does', 'work', 'this', 'that', 'it', 'and', 'or',
]);

// Query-only expansion: maps Polish and English terms to Polish prefixes & W-machine mnemonics.
const GEMINI_SYNONYMS: Array<[RegExp, string[]]> = [
  [/^doda(c|j|w|n|$)|^add|^sum/, ['dod', 'dodaw', 'dodac']],
  [/^odejm|^odja(c|l)|^subtr/, ['ode', 'odejm', 'odjac']],
  [/^mnoz|^pomnoz|^mult/, ['mno', 'mnoze']],
  [/^dziel|^podziel|^divid/, ['dzi', 'dziel']],
  [/^skok|^skocz|^jump|^branch/, ['sob', 'soz', 'som']],
  [/^start|^begin|^basic|^hello/, ['stp', 'pob', 'lad', 'progr']],
  [/^przerw|^interr/, ['przer', 'rz', 'rm', 'rp', 'ap', 'eni', 'rint', 'czm', 'msk', 'mas']],
  [/^podprog|^proced|^funkcj|^subr|^func/, ['sdp', 'pwr', 'dns', 'pzs', 'podpr']],
  [/^stos|^stack/, ['dns', 'pzs', 'ws', 'stos']],
  [/^petl|^loop/, ['sob', 'soz', 'som', 'rzk', 'petl']],
  [/^tablic|^array|^list/, ['rst', 'rpa', 'rzk', 'tab']],
  [/^wczyt|^wejsc|^input|^read/, ['wpr', 'read']],
  [/^wypis|^wyswietl|^wyjsc|^output|^print/, ['wyp', 'write']],
  [/^mask/, ['rm', 'czm', 'msk', 'mas', 'mask']],
  [/^rozka|^mikro|^instr|^micro|^opcod/, ['rozka', 'konie', 'jezel', 'wyad', 'weja', 'weak', 'argum']],
  [/^accum|^rejest|^regist/, ['akumu', 'ak', 'rejes']],
  [/^memor|^pamiec/, ['pamie', 'komor', 'adres']],
  [/^assem|^asemb/, ['asemb', 'progr', 'pob', 'lad', 'stp']],
];

const POLISH_LETTERS: Record<string, string> = {
  ą: 'a', ć: 'c', ę: 'e', ł: 'l', ń: 'n', ó: 'o', ś: 's', ź: 'z', ż: 'z',
};

const normalizeWord = (word: string): string =>
  word.toLowerCase().replace(/[ąćęłńóśźż]/g, (letter) => POLISH_LETTERS[letter]);

export const tokenize = (text: string): string[] => {
  const terms: string[] = [];

  for (const [word] of text.matchAll(/[0-9A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż]+/g)) {
    if (/^[A-Z]$/.test(word)) {
      terms.push(`#${word.toLowerCase()}`);
      continue;
    }

    const normalized = normalizeWord(word);
    if (normalized.length < 2 || STOP_WORDS.has(normalized)) {
      continue;
    }
    terms.push(normalized.slice(0, PREFIX_LENGTH));
  }

  return terms;
};

export const tokenizeGemini = (text: string, expandSynonyms = false): string[] => {
  const terms: string[] = [];

  for (const [word] of text.matchAll(/[0-9A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż]+/g)) {
    if (/^[A-Z]$/.test(word)) {
      terms.push(`#${word.toLowerCase()}`);
      continue;
    }

    const normalized = normalizeWord(word);
    if (normalized.length < 2 || GEMINI_STOP_WORDS.has(normalized)) {
      continue;
    }
    terms.push(normalized.slice(0, GEMINI_PREFIX_LENGTH));

    if (expandSynonyms) {
      for (const [pattern, extras] of GEMINI_SYNONYMS) {
        if (pattern.test(normalized)) {
          terms.push(...extras);
        }
      }
    }
  }

  return terms;
};

const questionShare = (text: string): number => {
  const questions = (text.match(/\?/g) ?? []).length;
  const sentences = (text.match(/[.!?]/g) ?? []).length;
  return sentences ? questions / sentences : 0;
};

interface IndexData {
  termFrequencies: Map<string, number>[];
  lengths: number[];
  documentFrequency: Map<string, number>;
  averageLength: number;
}

const buildIndexData = (chunks: RagChunk[], tokenizer: (text: string) => string[]): IndexData => {
  const documentFrequency = new Map<string, number>();
  const termFrequencies = chunks.map((chunk) => {
    const frequencies = new Map<string, number>();
    for (const term of tokenizer(chunk.text)) {
      frequencies.set(term, (frequencies.get(term) ?? 0) + 1);
    }
    return frequencies;
  });

  const lengths = termFrequencies.map((frequencies) => {
    let length = 0;
    for (const [term, count] of frequencies) {
      length += count;
      documentFrequency.set(term, (documentFrequency.get(term) ?? 0) + 1);
    }
    return length;
  });

  const total = lengths.reduce((sum, length) => sum + length, 0);
  const averageLength = chunks.length ? total / chunks.length : 1;

  return { termFrequencies, lengths, documentFrequency, averageLength };
};

export class RagIndex {
  readonly chunks: RagChunk[];
  private readonly questionShares: number[];
  private readonly geminiData: IndexData;

  constructor(chunks: RagChunk[]) {
    this.chunks = chunks;
    this.questionShares = chunks.map((chunk) => questionShare(chunk.text));
    this.geminiData = buildIndexData(chunks, (text) => tokenizeGemini(text, false));
  }

  private rank(queryTerms: string[], data: IndexData, topK: number, penalizeNoise = false): RagHit[] {
    if (!queryTerms.length) {
      return [];
    }

    const count = this.chunks.length;
    const hits: RagHit[] = [];

    data.termFrequencies.forEach((frequencies, index) => {
      let score = 0;
      for (const term of queryTerms) {
        const frequency = frequencies.get(term);
        if (!frequency) {
          continue;
        }
        const df = data.documentFrequency.get(term) ?? 0;
        const idf = Math.log(1 + (count - df + 0.5) / (df + 0.5));
        const norm = K1 * (1 - B + (B * data.lengths[index]) / data.averageLength);
        score += (idf * frequency * (K1 + 1)) / (frequency + norm);
      }
      if (score > 0) {
        score *= 1 - 0.8 * this.questionShares[index];
        if (penalizeNoise) {
          const source = this.chunks[index].source;
          if (/egzamin/i.test(source)) {
            score *= 0.25;
          }
          if (/projektowanie-rozkazow-komputera_ocred/i.test(source)) {
            score *= 0.2;
          }
        }
        hits.push({ chunk: this.chunks[index], score });
      }
    });

    return hits.sort((left, right) => right.score - left.score).slice(0, topK);
  }

  /** Enhanced BM25 search for local Qwen (same index, synonyms, and noise filter as Gemini). */
  search(question: string, topK = RAG_TOP_K): RagHit[] {
    const wantsExam = /egzamin|zadani|arkusz|kolokw/i.test(question);
    return this.rank(
      [...new Set(tokenizeGemini(question, true))],
      this.geminiData,
      topK,
      !wantsExam
    );
  }

  /** Enhanced BM25 search for Gemini API (prefix=5, extra stop words, synonyms). */
  searchGemini(question: string, topK = GEMINI_RAG_TOP_K): RagHit[] {
    const wantsExam = /egzamin|zadani|arkusz|kolokw/i.test(question);
    const base = this.rank(
      [...new Set(tokenizeGemini(question, true))],
      this.geminiData,
      Math.min(topK, 6),
      !wantsExam
    );

    const byId = new Map(this.chunks.map((chunk, index) => [chunk.id, index]));
    const seen = new Set(base.map((hit) => hit.chunk.id));
    const result = [...base];

    for (const hit of base) {
      if (result.length >= topK + 2) {
        break;
      }
      if (/egzamin|projektowanie-rozkazow-komputera_ocred/i.test(hit.chunk.source)) {
        continue;
      }
      const pos = byId.get(hit.chunk.id);
      const next = pos !== undefined ? this.chunks[pos + 1] : undefined;
      if (next && next.source === hit.chunk.source && !seen.has(next.id)) {
        seen.add(next.id);
        result.push({ chunk: next, score: hit.score * 0.99 });
      }
    }

    return result;
  }
}

let indexPromise: Promise<RagIndex> | null = null;

export const loadRagIndex = (url = RAG_CHUNKS_URL): Promise<RagIndex> => {
  indexPromise ??= fetch(url)
    .then((response) => {
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} while loading ${url}`);
      }
      return response.json() as Promise<RagKnowledgeBase>;
    })
    .then((knowledgeBase) => new RagIndex(knowledgeBase.chunks))
    .catch((error) => {
      indexPromise = null;
      throw error;
    });

  return indexPromise;
};

export const focusFragment = (text: string, question: string, maxChars = RAG_FRAGMENT_CHARS): string => {
  if (text.length <= maxChars) {
    return text;
  }

  const queryTerms = new Set(tokenizeGemini(question, true));
  const step = 50;
  let bestStart = 0;
  let bestScore = -1;

  for (let start = 0; start < text.length - maxChars + step; start += step) {
    const window = text.slice(start, start + maxChars);
    const score = tokenizeGemini(window, false).filter((term) => queryTerms.has(term)).length;
    if (score > bestScore) {
      bestScore = score;
      bestStart = start;
    }
  }

  let start = Math.min(bestStart, text.length - maxChars);
  if (start > 0) {
    const space = text.indexOf(' ', start);
    start = space === -1 ? start : space + 1;
  }
  let end = Math.min(text.length, start + maxChars);
  if (end < text.length) {
    const space = text.lastIndexOf(' ', end);
    end = space > start ? space : end;
  }

  return `${start > 0 ? '…' : ''}${text.slice(start, end).trim()}${end < text.length ? '…' : ''}`;
};

/** Prompt for local Qwen. */
export const buildRagPrompt = (question: string, hits: RagHit[]): string => {
  const context = hits
    .map((hit, index) => `[Fragment ${index + 1}]\n${focusFragment(hit.chunk.text, question)}`)
    .join('\n\n');

  return `Odpowiadaj po polsku krótko i rzeczowo jako asystent do przedmiotu Podstawy Informatyki (maszyna W).
Opieraj się wyłącznie na sensownych zdaniach i kodzie z podanego kontekstu.
Ignoruj rozsypane etykiety schematów z OCR (np. pojedyncze litery i strzałki przy rysunkach), ucięte fragmenty zaczynające się w połowie zdania oraz odwołania typu „rysunek 1.1”, „tablica 1.1”, „[wstaw odwołanie]”.
Poprawiaj oczywiste błędy OCR (np. „SYMULATR” -> „SYMULATOR”, „w6i” -> „wei”).
Nie powtarzaj treści pytania użytkownika. Jeśli podajesz kod rozkazu lub programu, dopisz 1–2 zdania, co robi.
Nie używaj składni LaTeX (zapisuj operacje tekstem, np. (L) + 1 -> L).
Nie podawaj nazw plików, stron ani źródeł w treści odpowiedzi.
Jeśli kontekst nie zawiera odpowiedzi, napisz dokładnie:
Nie znalazłem tej informacji w podanych materiałach.

Kontekst:
${context}

Pytanie:
${question}

Odpowiedź:`;
};

/** Hybrid system instructions for Gemini API. */
export const GEMINI_SYSTEM_INSTRUCTION = `Odpowiadasz po polsku jako dokładny asystent do przedmiotu Podstawy Informatyki (maszyna W, W+, L, EW, EW+).
Priorytetem są podane fragmenty kontekstu. Jeśli fragmenty zawierają odpowiedź, oprzyj się na nich i podawaj dokładne nazwy rejestrów, sygnałów, rozkazów oraz kod krok po kroku.
Poprawiaj oczywiste błędy OCR z materiałów (np. „SYMULATR” -> „SYMULATOR”, „mapgS” -> „magS”), zamiast je bezkrytycznie przepisywać.
Jeśli kontekst jest pusty lub nie zawiera wystarczającej odpowiedzi (np. prostego przykładu programu), odpowiedz na podstawie ogólnej wiedzy o maszynie W, ale wyraźnie zaznacz: „(Uzupełnienie spoza dostarczonych materiałów)”.
Jeśli pytanie dotyczy specyficznego detalu symulatora lub treści, której nie jesteś pewien, napisz wprost, że nie masz pewności.
Nie dodawaj ogólnikowych wstępów ani nazw plików/stron w treści odpowiedzi. Gdy użytkownik prosi o napisanie rozkazu, wypisz konkretne mikrosygnały krok po kroku (bez ogólników typu „odpowiednie sygnały ALU”). Jeśli w materiałach brakuje pełnego rozwiązania, wskaż to wprost.
Nie używaj składni LaTeX (znaków $, \\leftarrow, \\to) — zapisuj operacje zwykłym tekstem, np. (L) + 1 -> L. 
Gdy użytkownik prosi o wyjaśnienie poprzedniej odpowiedzi (np. „wytłumacz linijka po linijce”, „opisz to dokładniej”), odnosź się dokładnie do kodu z poprzedniej wiadomości asystenta — nie przechodź na inny temat z dostarczonych fragmentów.`;

/** Prompt for Gemini API using full chunks without focusFragment truncation. */
export const buildGeminiRagPrompt = (question: string, hits: RagHit[]): string => {
  const context = hits.length
    ? hits.map((hit, index) => `[Fragment ${index + 1}]\n${hit.chunk.text}`).join('\n\n')
    : 'Brak pasujących fragmentów w lokalnych materiałach.';

  return `Kontekst:
${context}

Pytanie:
${question}

Odpowiedź:`;
};

const cleanSourceName = (source: string): string =>
  source
    .replace(/^OCR\//i, '')
    .replace(/^Pliki\//i, '')
    .replace(/_ocred(?=\.[^.]+$)/i, '')
    .replace(/\.(pdf|txt)$/i, '')
    .trim();

export const formatRagSources = (hits: RagHit[]): string[] => {
  const labels = hits.map(({ chunk }) => {
    const name = cleanSourceName(chunk.source);
    return chunk.page ? `${name}, str. ${chunk.page}` : name;
  });
  return [...new Set(labels)];
};