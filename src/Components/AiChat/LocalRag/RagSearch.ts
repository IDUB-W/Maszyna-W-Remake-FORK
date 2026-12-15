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
export const RAG_TOP_K = 4;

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
    'za ze dziala czym opisz wyjasnij podaj'
  ).split(' ')
);

const POLISH_LETTERS: Record<string, string> = { ą: 'a', ć: 'c', ę: 'e', ł: 'l', ń: 'n', ó: 'o', ś: 's', ź: 'z', ż: 'z' };

export const tokenize = (text: string): string[] => {
  const words = text.toLowerCase().match(/[0-9a-ząćęłńóśźż]+/g) ?? [];
  const terms: string[] = [];

  for (const word of words) {
    const normalized = word.replace(/[ąćęłńóśźż]/g, (letter) => POLISH_LETTERS[letter]);
    if (normalized.length < 2 || STOP_WORDS.has(normalized)) {
      continue;
    }
    terms.push(normalized.slice(0, PREFIX_LENGTH));
  }

  return terms;
};

export class RagIndex {
  readonly chunks: RagChunk[];
  private readonly termFrequencies: Map<string, number>[];
  private readonly lengths: number[];
  private readonly documentFrequency = new Map<string, number>();
  private readonly averageLength: number;

  constructor(chunks: RagChunk[]) {
    this.chunks = chunks;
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

/** Same instructions as in rag-llm-model-comparison/main.py. */
export const buildRagPrompt = (question: string, hits: RagHit[]): string => {
  const context = hits.map((hit) => hit.chunk.text).join('\n\n');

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
