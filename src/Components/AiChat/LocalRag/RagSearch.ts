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
// The phone needs ~35 s to read 4 full chunks, so each chunk is trimmed to the
// part around the matched words before it goes into the prompt.
export const RAG_FRAGMENT_CHARS = 550;

// BM25 parameters (standard values).
const K1 = 1.2;
const B = 0.75;
// Polish words are matched by their first letters, so "magistrala",
// "magistrali" and "magistralę" become the same term.
const PREFIX_LENGTH = 6;

const STOP_WORDS = new Set(
  (
    'a aby ale albo ani az bo by byc byl co czy dla do gdy gdzie i ich ile im jak jaka jaki jakie jako jest je jego jej ' +
    'juz ktora ktore ktory ma moze na nad nie o od oraz po pod przez przy robi sie sa ta tak te tego ten to tu w we z ' +
    'za ze dziala czym opisz wyjasnij podaj sluzy czego co oznacza dzieje wyglada potrzebny potrzebna uzywa uzywany'
  ).split(' ')
);

const POLISH_LETTERS: Record<string, string> = { ą: 'a', ć: 'c', ę: 'e', ł: 'l', ń: 'n', ó: 'o', ś: 's', ź: 'z', ż: 'z' };

export const tokenize = (text: string): string[] => {
  const terms: string[] = [];

  for (const [word] of text.matchAll(/[0-9A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż]+/g)) {
    // Single capital letters are register names in Maszyna W (L, A, S, I), not Polish words like "i", "a", "w".
    if (/^[A-Z]$/.test(word)) {
      terms.push(`#${word.toLowerCase()}`);
      continue;
    }

    const normalized = word.toLowerCase().replace(/[ąćęłńóśźż]/g, (letter) => POLISH_LETTERS[letter]);
    if (normalized.length < 2 || STOP_WORDS.has(normalized)) {
      continue;
    }
    terms.push(normalized.slice(0, PREFIX_LENGTH));
  }

  return terms;
};

/**
 * Share of sentences that are questions. Lists of exam or lab questions repeat the
 * user's words but contain no answers, so they are ranked lower.
 */
const questionShare = (text: string): number => {
  const questions = (text.match(/\?/g) ?? []).length;
  const sentences = (text.match(/[.!?]/g) ?? []).length;
  return sentences ? questions / sentences : 0;
};

export class RagIndex {
  readonly chunks: RagChunk[];
  private readonly termFrequencies: Map<string, number>[];
  private readonly lengths: number[];
  private readonly documentFrequency = new Map<string, number>();
  private readonly averageLength: number;
  private readonly questionShares: number[];

  constructor(chunks: RagChunk[]) {
    this.chunks = chunks;
    this.questionShares = chunks.map((chunk) => questionShare(chunk.text));
    this.termFrequencies = chunks.map((chunk) => {
      const frequencies = new Map<string, number>();
      for (const term of tokenize(chunk.text)) {
        frequencies.set(term, (frequencies.get(term) ?? 0) + 1);
      }
      return frequencies;
    });

    this.lengths = this.termFrequencies.map((frequencies) => {
      let length = 0;
      for (const [term, count] of frequencies) {
        length += count;
        this.documentFrequency.set(term, (this.documentFrequency.get(term) ?? 0) + 1);
      }
      return length;
    });

    const total = this.lengths.reduce((sum, length) => sum + length, 0);
    this.averageLength = chunks.length ? total / chunks.length : 1;
  }

  search(question: string, topK = RAG_TOP_K): RagHit[] {
    const queryTerms = [...new Set(tokenize(question))];
    if (!queryTerms.length) {
      return [];
    }

    const count = this.chunks.length;
    const hits: RagHit[] = [];

    this.termFrequencies.forEach((frequencies, index) => {
      let score = 0;
      for (const term of queryTerms) {
        const frequency = frequencies.get(term);
        if (!frequency) {
          continue;
        }
        const df = this.documentFrequency.get(term) ?? 0;
        const idf = Math.log(1 + (count - df + 0.5) / (df + 0.5));
        const norm = K1 * (1 - B + (B * this.lengths[index]) / this.averageLength);
        score += (idf * frequency * (K1 + 1)) / (frequency + norm);
      }
      if (score > 0) {
        score *= 1 - 0.8 * this.questionShares[index];
        hits.push({ chunk: this.chunks[index], score });
      }
    });

    return hits.sort((left, right) => right.score - left.score).slice(0, topK);
  }
}

let indexPromise: Promise<RagIndex> | null = null;

/** Loads the knowledge base once (it is bundled with the app, so this works offline). */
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

/** Returns the part of the chunk with the most query terms (whole chunk if it is short). */
export const focusFragment = (text: string, question: string, maxChars = RAG_FRAGMENT_CHARS): string => {
  if (text.length <= maxChars) {
    return text;
  }

  const queryTerms = new Set(tokenize(question));
  const step = 50;
  let bestStart = 0;
  let bestScore = -1;

  for (let start = 0; start < text.length - maxChars + step; start += step) {
    const window = text.slice(start, start + maxChars);
    const score = tokenize(window).filter((term) => queryTerms.has(term)).length;
    if (score > bestScore) {
      bestScore = score;
      bestStart = start;
    }
  }

  // Start and end on word boundaries so the model does not see cut words.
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

/** Same instructions as in rag-llm-model-comparison/main.py. */
export const buildRagPrompt = (question: string, hits: RagHit[]): string => {
  const context = hits.map((hit) => focusFragment(hit.chunk.text, question)).join('\n\n');

  return `Odpowiadaj po polsku wyłącznie na zadane pytanie na podstawie podanego kontekstu.
Odpowiedz zwięźle, maksymalnie w 3 zdaniach.
Nie dodawaj informacji spoza kontekstu.
Nie podawaj nazw plików, stron ani źródeł w treści odpowiedzi.
Jeśli kontekst nie zawiera odpowiedzi, napisz:
„Nie znalazłem tej informacji w podanych materiałach”.

Kontekst:
${context}

Pytanie:
${question}

Odpowiedź:
`;
};

/** Unique "file, page" labels shown under the answer, like format_sources() in main.py. */
export const formatRagSources = (hits: RagHit[]): string[] => {
  const labels = hits.map(({ chunk }) => (chunk.page ? `${chunk.source}, strona ${chunk.page}` : chunk.source));
  return [...new Set(labels)];
};
