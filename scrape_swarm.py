#!/usr/bin/env python3
"""
Scrape live seeder/leecher counts for Anna's Archive torrents via UDP tracker protocol.
Reads torrentlist.json, queries trackers in batches, outputs a priority-ranked CSV
of endangered torrents (sorted by ascending seeders). Torrent list compiled from .li site's
March 2nd 2026 json and the .gl site's December 15th 2026 json.


UDP Tracker Protocol: BEP 15
- Connect: get connection_id
- Scrape: batch up to 74 info_hashes per request, get seeders/leechers/completed
"""

import json
import socket
import struct
import random
import time
import csv
import sys
import os
from pathlib import Path
from collections import defaultdict
from urllib.parse import urlparse

TRACKERS = [
    "udp://tracker.opentrackr.org:1337/announce",
    "udp://open.tracker.cl:1337/announce",
    "udp://tracker.torrent.eu.org:451/announce",
    "udp://open.stealth.si:80/announce",
]
PER_TRACKER_TIMEOUT = 180
BATCH_SIZE = 74
TIMEOUT = 10
MAX_RETRIES = 3
PROGRESS_EVERY = 10


def parse_tracker(url):
    url = url.replace("udp://", "http://").split("/announce")[0]
    parsed = urlparse(url)
    return parsed.hostname, parsed.port


def udp_connect(sock, host, port):
    connection_id = 0x41727101980
    transaction_id = random.randint(0, 2**31 - 1)
    packet = struct.pack(">QII", connection_id, 0, transaction_id)

    for attempt in range(MAX_RETRIES):
        try:
            sock.sendto(packet, (host, port))
            sock.settimeout(TIMEOUT * (attempt + 1))
            response, _ = sock.recvfrom(16)
            action, resp_tid, conn_id = struct.unpack(">IIQ", response)
            if action == 0 and resp_tid == transaction_id:
                return conn_id
        except socket.timeout:
            continue
    return None


def udp_scrape(sock, host, port, connection_id, info_hashes):
    transaction_id = random.randint(0, 2**31 - 1)
    packet = struct.pack(">QII", connection_id, 2, transaction_id)
    for ih in info_hashes:
        packet += bytes.fromhex(ih)

    for attempt in range(MAX_RETRIES):
        try:
            sock.sendto(packet, (host, port))
            sock.settimeout(TIMEOUT * (attempt + 1))
            expected_len = 8 + 12 * len(info_hashes)
            response, _ = sock.recvfrom(expected_len + 256)

            action, resp_tid = struct.unpack(">II", response[:8])
            if action != 2 or resp_tid != transaction_id:
                continue

            results = []
            offset = 8
            for _ in info_hashes:
                if offset + 12 > len(response):
                    break
                seeders, completed, leechers = struct.unpack(
                    ">III", response[offset : offset + 12]
                )
                results.append((seeders, leechers, completed))
                offset += 12
            return results
        except socket.timeout:
            continue
    return None


def load_torrents(path):
    with open(path) as f:
        data = json.load(f)
    return [d for d in data if d.get("btih")]


def scrape_tracker(tracker_url, torrents):
    host, port = parse_tracker(tracker_url)
    print(f"\nTracker: {host}:{port}")

    try:
        resolved = socket.getaddrinfo(host, port, socket.AF_INET, socket.SOCK_DGRAM)
    except socket.gaierror:
        print(f"  Cannot resolve {host}, skipping")
        return {}
    if not resolved:
        print(f"  Cannot resolve {host}, skipping")
        return {}
    resolved_host = resolved[0][4][0]
    print(f"  Resolved to: {resolved_host}")

    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)

    print("  Connecting...")
    connection_id = udp_connect(sock, resolved_host, port)
    if connection_id is None:
        print("  Failed to connect, skipping")
        sock.close()
        return {}
    print(f"  Connected. Connection ID: {connection_id}")

    batches = []
    for i in range(0, len(torrents), BATCH_SIZE):
        batches.append(torrents[i : i + BATCH_SIZE])

    results = {}
    failed_batches = 0
    reconnect_every = 50
    tracker_start = time.time()

    for batch_idx, batch in enumerate(batches):
        if time.time() - tracker_start > PER_TRACKER_TIMEOUT:
            print(f"    Time limit ({PER_TRACKER_TIMEOUT}s) reached, moving on")
            break
        if batch_idx > 0 and batch_idx % reconnect_every == 0:
            connection_id = udp_connect(sock, resolved_host, port)
            if connection_id is None:
                print(f"    Reconnect failed at batch {batch_idx}, retrying...")
                time.sleep(5)
                connection_id = udp_connect(sock, resolved_host, port)
                if connection_id is None:
                    print(f"    Still failed. Skipping remaining batches.")
                    break

        hashes = [t["btih"] for t in batch]
        scrape_result = udp_scrape(sock, resolved_host, port, connection_id, hashes)

        if scrape_result is None:
            failed_batches += 1
            if failed_batches > 10:
                print(f"    Too many failures ({failed_batches}), reconnecting...")
                connection_id = udp_connect(sock, resolved_host, port)
                if connection_id is None:
                    print("    Cannot reconnect. Stopping this tracker.")
                    break
                failed_batches = 0
            continue

        for torrent, (seeders, leechers, completed) in zip(batch, scrape_result):
            results[torrent["btih"]] = {
                "seeders": seeders,
                "leechers": leechers,
                "completed": completed,
            }

        if (batch_idx + 1) % PROGRESS_EVERY == 0 or batch_idx == len(batches) - 1:
            pct = (batch_idx + 1) / len(batches) * 100
            print(
                f"    Batch {batch_idx + 1}/{len(batches)} ({pct:.1f}%) — "
                f"{len(results)} scraped, {failed_batches} failed batches"
            )

        time.sleep(0.2)

    sock.close()
    print(f"  {tracker_url}: {len(results)} / {len(torrents)} scraped")
    return results


def merge_tracker_results(all_results):
    merged = {}
    for tracker_results in all_results:
        for btih, stats in tracker_results.items():
            if btih not in merged:
                merged[btih] = dict(stats)
            else:
                prev = merged[btih]
                if stats["seeders"] > prev["seeders"]:
                    prev["seeders"] = stats["seeders"]
                if stats["leechers"] > prev["leechers"]:
                    prev["leechers"] = stats["leechers"]
                if stats["completed"] > prev["completed"]:
                    prev["completed"] = stats["completed"]
    return merged


def main():
    repo_dir = Path(__file__).parent
    torrent_file = repo_dir / (sys.argv[1] if len(sys.argv) > 1 else "torrentlist.json")
    output_file = repo_dir / "swarm_triage.csv"

    print(f"Loading torrents from {torrent_file}")
    torrents = load_torrents(torrent_file)
    print(f"Active torrents with btih: {len(torrents)}")
    print(f"Querying {len(TRACKERS)} trackers...")

    all_results = []
    for tracker_url in TRACKERS:
        tracker_results = scrape_tracker(tracker_url, torrents)
        if tracker_results:
            all_results.append(tracker_results)

    if not all_results:
        print("All trackers failed")
        sys.exit(1)

    results = merge_tracker_results(all_results)
    print(f"\nMerged: {len(results)} / {len(torrents)} torrents from {len(all_results)} trackers")

    rows = []
    for t in torrents:
        btih = t["btih"]
        live = results.get(btih)
        row = {
            "btih": btih,
            "display_name": t.get("display_name", ""),
            "group": t.get("top_level_group_name", ""),
            "source": t.get("group_name", ""),
            "data_size_gb": round(t.get("data_size", 0) / (1024**3), 2),
            "is_metadata": t.get("is_metadata", False),
            "march_seeders": t.get("seeders", 0),
            "march_leechers": t.get("leechers", 0),
            "live_seeders": live["seeders"] if live else "FAILED",
            "live_leechers": live["leechers"] if live else "FAILED",
            "live_completed": live["completed"] if live else "FAILED",
            "magnet_link": t.get("magnet_link", ""),
            "aa_was_seeding": t.get("aa_currently_seeding", False),
            "obsolete": t.get("obsolete", False),
        }

        if live:
            row["delta_seeders"] = live["seeders"] - t.get("seeders", 0)
        else:
            row["delta_seeders"] = "FAILED"

        rows.append(row)

    rows.sort(key=lambda r: r["live_seeders"] if isinstance(r["live_seeders"], int) else 999999)

    with open(output_file, "w", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        writer.writeheader()
        writer.writerows(rows)

    print(f"Output: {output_file}")

    scraped = [r for r in rows if isinstance(r["live_seeders"], int) and not r.get("obsolete")]
    obsolete_scraped = [r for r in rows if isinstance(r["live_seeders"], int) and r.get("obsolete")]
    if scraped:
        dead = sum(1 for r in scraped if r["live_seeders"] == 0)
        critical = sum(1 for r in scraped if 0 < r["live_seeders"] <= 2)
        endangered = sum(1 for r in scraped if 2 < r["live_seeders"] <= 5)
        healthy = sum(1 for r in scraped if r["live_seeders"] > 5)

        total_dead_gb = sum(r["data_size_gb"] for r in scraped if r["live_seeders"] == 0)
        total_critical_gb = sum(
            r["data_size_gb"] for r in scraped if 0 < r["live_seeders"] <= 2
        )

        print(f"\n--- TRIAGE REPORT ---")
        print(f"Dead (0 seeders):      {dead:>6}  ({total_dead_gb:.1f} GB)")
        print(f"Critical (1-2):        {critical:>6}  ({total_critical_gb:.1f} GB)")
        print(f"Endangered (3-5):      {endangered:>6}")
        print(f"Healthy (>5):          {healthy:>6}")
        print(f"Failed to scrape:      {len(rows) - len(scraped):>6}")

        if dead > 0:
            print(f"\n--- TOP 20 DEAD TORRENTS (largest first) ---")
            dead_rows = sorted(
                [r for r in scraped if r["live_seeders"] == 0],
                key=lambda r: -r["data_size_gb"],
            )
            for r in dead_rows[:20]:
                print(
                    f"  {r['data_size_gb']:>8.1f} GB  {r['source']:>20s}  {r['display_name'][:70]}"
                )

        if critical > 0:
            print(f"\n--- TOP 20 CRITICAL TORRENTS (fewest seeders, then largest) ---")
            crit_rows = sorted(
                [r for r in scraped if 0 < r["live_seeders"] <= 2],
                key=lambda r: (r["live_seeders"], -r["data_size_gb"]),
            )
            for r in crit_rows[:20]:
                print(
                    f"  {r['live_seeders']} seeders  {r['data_size_gb']:>8.1f} GB  "
                    f"{r['source']:>20s}  {r['display_name'][:60]}"
                )


if __name__ == "__main__":
    main()
