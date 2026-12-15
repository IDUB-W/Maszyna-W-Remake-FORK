"""
Builds the knowledge base for the on-device AI chat (mobile app only).

Reads every PDF/TXT file from the given folder (and its subfolders), splits the
text into overlapping chunks and writes them to public/rag/rag-chunks.json.
The phone searches this file offline and passes the best matching chunks to the
local Qwen model, so no embedding model or vector database is needed on device.

Chunking mirrors rag-llm-model-comparison (chunk_size=800, chunk_overlap=100).

Usage (from the repository root):
    pip install pypdf
    python Scripts/BuildRagChunks.py "C:\\path\\to\\materials"
"""

import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

from pypdf import PdfReader

CHUNK_SIZE = 800
CHUNK_OVERLAP = 100
SEPARATORS = ["\n\n", "\n", ". ", " ", ""]

REPO_ROOT = Path(__file__).resolve().parent.parent
OUTPUT_FILE = REPO_ROOT / "public" / "rag" / "rag-chunks.json"


def read_txt(path: Path) -> str:
    """Reads TXT files in the encodings commonly used on Windows."""
    for encoding in ("utf-8-sig", "cp1250"):
        try:
            return path.read_text(encoding=encoding)
        except UnicodeDecodeError:
            pass
    return path.read_text(encoding="utf-8", errors="replace")


# Some LaTeX PDFs (T1 font encoding, no ToUnicode map) extract Polish letters as
# Latin-1 symbols, e.g. "ksztaªtuj¡cego" instead of "kształtującego".
T1_POLISH = str.maketrans({
    "¡": "ą", "¢": "ć", "¦": "ę", "ª": "ł", "«": "ń", "±": "ś", "¹": "ź", "»": "ż",
    "\x81": "Ą", "\x82": "Ć", "\x86": "Ę", "\x8a": "Ł", "\x8b": "Ń", "\x91": "Ś", "\x99": "Ź", "\x9b": "Ż",
})
MIN_CHUNK_CHARS = 40


def fix_t1_encoding(text: str) -> str:
    garbled = sum(text.count(ch) for ch in "¡¢¦ª«±¹»")
    real = sum(text.count(ch) for ch in "ąćęłńśźżĄĆĘŁŃŚŹŻ")
    return text.translate(T1_POLISH) if garbled >= 3 and real == 0 else text


CLEAN_TOKEN = re.compile(r"^[\w:;,.()+\-=<>\[\]{}&*/'\"%?!]+$")


def is_readable(chunk: str) -> bool:
    """Drops OCR noise from diagrams ("$ $ $ T N M $ $") while keeping code listings."""
    tokens = chunk.split()
    if not tokens:
        return False
    clean = sum(1 for token in tokens if token.isalnum() or (len(token) > 1 and CLEAN_TOKEN.match(token)))
    return clean / len(tokens) >= 0.5


def clean_text(text: str) -> str:
    text = fix_t1_encoding(text)
    text = text.replace("\r\n", "\n").replace("\r", "\n").replace("\u00ad", "").replace("\x15", "\u2014")
    text = re.sub(r"[\ue000-\uf8ff]", "", text)  # private-use glyphs from symbol fonts
    # Join words hyphenated at line breaks ("rozka-\nzu" -> "rozkazu").
    text = re.sub(r"(\w)-\n(\w)", r"\1\2", text)
    text = re.sub(r"[ \t\f\v]+", " ", text)
    text = re.sub(r" *\n *", "\n", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def split_text(text: str, separators=SEPARATORS) -> list[str]:
    """Recursive splitter in the spirit of LangChain's RecursiveCharacterTextSplitter."""
    if len(text) <= CHUNK_SIZE:
        return [text] if text.strip() else []

    separator = separators[-1]
    rest = []
    for index, candidate in enumerate(separators):
        if candidate == "" or candidate in text:
            separator = candidate
            rest = separators[index + 1:]
            break

    pieces = list(text) if separator == "" else text.split(separator)
    chunks: list[str] = []
    current: list[str] = []
    current_len = 0

    def flush():
        joined = separator.join(current).strip()
        if joined:
            chunks.append(joined)

    for piece in pieces:
        if len(piece) > CHUNK_SIZE:
            if current:
                flush()
                current, current_len = [], 0
            chunks.extend(split_text(piece, rest or [""]))
            continue

        added = len(piece) + (len(separator) if current else 0)
        if current and current_len + added > CHUNK_SIZE:
            flush()
            # Keep a tail of the previous chunk as overlap.
            while current and current_len > CHUNK_OVERLAP:
                removed = current.pop(0)
                current_len -= len(removed) + (len(separator) if current else 0)
            added = len(piece) + (len(separator) if current else 0)

        current.append(piece)
        current_len += added

    if current:
        flush()
    return chunks


def load_documents(folder: Path):
    files = sorted(
        (p for p in folder.rglob("*") if p.is_file() and p.suffix.lower() in {".pdf", ".txt"}),
        key=lambda p: str(p).lower(),
    )
    if not files:
        raise SystemExit(f"Nie znaleziono plikow PDF ani TXT w: {folder}")

    for number, path in enumerate(files, start=1):
        relative = path.relative_to(folder).as_posix()
        print(f"[{number}/{len(files)}] {relative}", flush=True)
        try:
            if path.suffix.lower() == ".pdf":
                for page_index, page in enumerate(PdfReader(str(path)).pages):
                    text = clean_text(page.extract_text() or "")
                    if text:
                        yield relative, page_index + 1, text
            else:
                text = clean_text(read_txt(path))
                if text:
                    yield relative, None, text
        except Exception as error:  # keep going, report the broken file
            print(f"  BLAD odczytu: {error}")


def main():
    if len(sys.argv) != 2:
        raise SystemExit('Uzycie: python Scripts/BuildRagChunks.py "<folder z materialami>"')

    folder = Path(sys.argv[1]).expanduser().resolve()
    if not folder.is_dir():
        raise SystemExit(f"Nie znaleziono folderu: {folder}")

    chunks = []
    seen = set()
    for source, page, text in load_documents(folder):
        for chunk in split_text(text):
            key = (source, chunk)
            if len(chunk) < MIN_CHUNK_CHARS or key in seen or not is_readable(chunk):
                continue
            seen.add(key)
            entry = {"id": len(chunks), "source": source, "text": chunk}
            if page is not None:
                entry["page"] = page
            chunks.append(entry)

    OUTPUT_FILE.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "version": 1,
        "createdAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "chunkSize": CHUNK_SIZE,
        "chunkOverlap": CHUNK_OVERLAP,
        "chunks": chunks,
    }
    OUTPUT_FILE.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    size_kb = OUTPUT_FILE.stat().st_size / 1024
    print(f"\nZapisano {len(chunks)} fragmentow do {OUTPUT_FILE} ({size_kb:.0f} KB)")


if __name__ == "__main__":
    main()
