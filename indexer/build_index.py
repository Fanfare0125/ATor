#!/usr/bin/env python3
"""
Build a searchable SQLite index from Anna's Archive metadata torrents.

Usage: python3 build_index.py <metadata_dir> [output.db]

Reads .jsonl.seekable.zst files from metadata_dir, extracts title/author/ISBN
and cross-references against the byte offsets file to map each record to its
torrent. Outputs a SQLite database with FTS5 full-text search.

Requires: zstandard (pip install zstandard)
"""

import json
import sqlite3
import sys
import os
import time
from pathlib import Path

try:
    import zstandard as zstd
except ImportError:
    print("Need zstandard: pip install zstandard")
    sys.exit(1)


def create_db(db_path):
    conn = sqlite3.connect(db_path)
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA synchronous=NORMAL")
    conn.execute("""
        CREATE TABLE IF NOT EXISTS records (
            aacid TEXT PRIMARY KEY,
            title TEXT,
            author TEXT,
            isbn TEXT,
            lang TEXT,
            source TEXT,
            size_bytes INTEGER,
            format TEXT,
            md5 TEXT,
            torrent TEXT,
            byte_start INTEGER
        )
    """)
    conn.execute("""
        CREATE VIRTUAL TABLE IF NOT EXISTS records_fts USING fts5(
            title, author, isbn, source,
            content=records,
            content_rowid=rowid
        )
    """)
    conn.execute("""
        CREATE TABLE IF NOT EXISTS process_log (
            filename TEXT PRIMARY KEY,
            records_added INTEGER,
            processed_at TEXT
        )
    """)
    conn.commit()
    return conn


def stream_zst_jsonl(filepath):
    dctx = zstd.ZstdDecompressor()
    with open(filepath, "rb") as f:
        with dctx.stream_reader(f) as reader:
            buf = b""
            while True:
                chunk = reader.read(1024 * 1024)
                if not chunk:
                    break
                buf += chunk
                while b"\n" in buf:
                    line, buf = buf.split(b"\n", 1)
                    line = line.strip()
                    if line:
                        try:
                            yield json.loads(line)
                        except json.JSONDecodeError:
                            continue
            if buf.strip():
                try:
                    yield json.loads(buf)
                except json.JSONDecodeError:
                    pass


def extract_fields(record, source_type):
    aacid = record.get("aacid", "")
    meta = record.get("metadata", {})

    title = ""
    author = ""
    isbn = ""
    lang = ""
    size_bytes = 0
    fmt = ""
    md5 = ""

    if "record" in meta:
        rec = meta["record"]
        title = rec.get("Title_EN") or rec.get("Title_CZ") or rec.get("title") or ""
        author = rec.get("Authors") or rec.get("authors") or rec.get("author") or ""
        isbn = rec.get("isbn") or rec.get("Isbn") or rec.get("ISBN") or ""
    else:
        title = meta.get("Title") or meta.get("title") or meta.get("name") or ""
        authors = meta.get("Authors") or meta.get("authors") or meta.get("author") or ""
        if isinstance(authors, list):
            author = "; ".join(str(a) for a in authors)
        else:
            author = str(authors) if authors else ""
        isbn = meta.get("Isbn") or meta.get("isbn") or meta.get("ISBN") or ""
        lang = meta.get("Lang") or meta.get("lang") or meta.get("language") or ""
        size = meta.get("Size") or meta.get("size") or meta.get("filesize") or 0
        if isinstance(size, dict):
            size_bytes = int(size.get("$numberLong", 0))
        else:
            try:
                size_bytes = int(size)
            except (ValueError, TypeError):
                size_bytes = 0

        fname = meta.get("LocalFilePath") or meta.get("filename") or meta.get("Download") or ""
        if fname:
            ext = Path(fname).suffix.lower().lstrip(".")
            if ext in ("pdf", "epub", "djvu", "mobi", "azw3", "fb2", "cbr", "cbz", "txt", "doc", "docx"):
                fmt = ext

        md5 = meta.get("md5") or meta.get("Sha256") or ""

    return {
        "aacid": aacid,
        "title": str(title).strip(),
        "author": str(author).strip(),
        "isbn": str(isbn).strip(),
        "lang": str(lang).strip(),
        "source": source_type,
        "size_bytes": size_bytes,
        "format": fmt,
        "md5": str(md5).strip(),
    }


def get_source_type(filename):
    name = filename.lower()
    for src in [
        "worldcat", "duxiu", "nexusstc", "gbooks", "goodreads", "libby",
        "zhizhen", "trantor", "ebscohost", "cerlalc", "czech", "hathitrust",
        "magzdb", "isbngrp", "isbndb", "rgb", "motw", "hentai", "kulturpass",
        "airitibooks", "bloomsbury", "chinese_architecture", "newsarch",
        "ptpress", "sciencereading", "shukui", "sklib", "twlibrary",
        "wanfang", "zjjd", "ia2", "ia",
    ]:
        if src in name:
            return src
    if "upload_records" in name:
        return "upload"
    if "zlib" in name:
        return "zlib"
    if "byteoffsets" in name:
        return "byteoffsets"
    return "unknown"


def load_byte_offsets(metadata_dir, conn):
    bo_files = list(Path(metadata_dir).glob("*byteoffsets*"))
    if not bo_files:
        print("No byte offsets file found — torrent mapping will be skipped")
        return

    print(f"Loading byte offsets from {bo_files[0].name}...")
    count = 0
    batch = []
    try:
        for record in stream_zst_jsonl(bo_files[0]):
            meta = record.get("metadata", {})
            md5 = meta.get("md5", "")
            torrent = meta.get("torrent_filename", "")
            byte_start = meta.get("byte_start", 0)
            if md5 and torrent:
                batch.append((torrent, byte_start, md5))
                count += 1
                if len(batch) >= 50000:
                    conn.executemany(
                        "UPDATE records SET torrent=?, byte_start=? WHERE md5=?",
                        batch,
                    )
                    conn.commit()
                    batch = []
                    print(f"  byte offsets: {count:,} processed", end="\r")
    except Exception as e:
        print(f"\n    WARNING: byte offsets hit error at {count:,}: {e}")

    if batch:
        conn.executemany(
            "UPDATE records SET torrent=?, byte_start=? WHERE md5=?",
            batch,
        )
        conn.commit()
    print(f"  byte offsets: {count:,} total")


def process_file(filepath, conn):
    filename = filepath.name
    source = get_source_type(filename)

    if source == "byteoffsets":
        return 0

    existing = conn.execute(
        "SELECT records_added FROM process_log WHERE filename=?", (filename,)
    ).fetchone()
    if existing:
        print(f"  Skipping {filename} (already processed, {existing[0]:,} records)")
        return 0

    print(f"  Processing {filename} ({source})...")
    count = 0
    batch = []
    start = time.time()

    try:
        for record in stream_zst_jsonl(filepath):
            fields = extract_fields(record, source)
            if not fields["title"] and not fields["isbn"]:
                continue
            batch.append((
                fields["aacid"], fields["title"], fields["author"],
                fields["isbn"], fields["lang"], fields["source"],
                fields["size_bytes"], fields["format"], fields["md5"],
            ))
            count += 1
            if len(batch) >= 10000:
                conn.executemany(
                    """INSERT OR IGNORE INTO records
                       (aacid, title, author, isbn, lang, source, size_bytes, format, md5)
                       VALUES (?,?,?,?,?,?,?,?,?)""",
                    batch,
                )
                conn.commit()
                elapsed = time.time() - start
                rate = count / elapsed if elapsed > 0 else 0
                print(f"    {count:>12,} records ({rate:,.0f}/sec)", end="\r")
                batch = []
    except Exception as e:
        print(f"\n    WARNING: {filename} hit error at record {count:,}: {e}")
        print(f"    Saving {count:,} records recovered before the error.")

    if batch:
        conn.executemany(
            """INSERT OR IGNORE INTO records
               (aacid, title, author, isbn, lang, source, size_bytes, format, md5)
               VALUES (?,?,?,?,?,?,?,?,?)""",
            batch,
        )
        conn.commit()

    conn.execute(
        "INSERT OR REPLACE INTO process_log VALUES (?,?,?)",
        (filename, count, time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())),
    )
    conn.commit()
    elapsed = time.time() - start
    print(f"    {count:>12,} records in {elapsed:.0f}s ({source})")
    return count


def rebuild_fts(conn):
    print("Rebuilding full-text search index...")
    conn.execute("INSERT INTO records_fts(records_fts) VALUES('rebuild')")
    conn.commit()
    print("FTS index rebuilt.")


def main():
    if len(sys.argv) < 2:
        print("Usage: python3 build_index.py <metadata_dir> [output.db]")
        sys.exit(1)

    metadata_dir = Path(sys.argv[1])
    db_path = sys.argv[2] if len(sys.argv) > 2 else str(metadata_dir / "anna_index.db")

    if not metadata_dir.is_dir():
        print(f"Not a directory: {metadata_dir}")
        sys.exit(1)

    zst_files = sorted(metadata_dir.glob("*.jsonl.seekable.zst"))
    if not zst_files:
        print(f"No .jsonl.seekable.zst files found in {metadata_dir}")
        sys.exit(1)

    print(f"Found {len(zst_files)} metadata files in {metadata_dir}")
    print(f"Output: {db_path}")

    conn = create_db(db_path)
    total = 0

    for f in zst_files:
        if "byteoffsets" in f.name:
            continue
        added = process_file(f, conn)
        total += added

    print(f"\nTotal records: {total:,}")

    load_byte_offsets(metadata_dir, conn)

    rebuild_fts(conn)

    db_size = os.path.getsize(db_path)
    print(f"\nDone. Database: {db_path} ({db_size / 1e9:.1f} GB)")
    print(f"Search with: SELECT * FROM records_fts WHERE records_fts MATCH 'your search terms';")


if __name__ == "__main__":
    main()
