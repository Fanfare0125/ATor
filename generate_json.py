#!/usr/bin/env python3
"""
Convert scrape_swarm.py CSV output to swarm_triage.json for the dashboard.

Usage: python3 generate_json.py [swarm_triage.csv]
Writes swarm_triage.json in the same directory.
"""

import json
import csv
import random
import sys
import time
from pathlib import Path
from urllib.parse import quote

EXTRA_TRACKERS = [
    "udp://open.tracker.cl:1337/announce",
    "udp://tracker.torrent.eu.org:451/announce",
    "udp://open.stealth.si:80/announce",
    "udp://exodus.desync.com:6969/announce",
]


def enrich_magnet(magnet):
    if not magnet:
        return magnet
    for tr in EXTRA_TRACKERS:
        encoded = quote(tr, safe="")
        if encoded not in magnet and tr not in magnet:
            magnet += "&tr=" + encoded
    return magnet


def main():
    script_dir = Path(__file__).parent
    input_path = Path(sys.argv[1]) if len(sys.argv) > 1 else None

    if input_path is None:
        for name in ["swarm_triage.csv", "swarm_triage.json"]:
            candidate = script_dir / name
            if candidate.exists():
                input_path = candidate
                break

    if input_path is None or not input_path.exists():
        print(f"Not found: {input_path or 'swarm_triage.csv / swarm_triage.json'}")
        print("Run scrape_swarm.py first to generate the CSV, or place swarm_triage.json here.")
        sys.exit(1)

    rows = []

    if input_path.suffix == ".json":
        with open(input_path) as f:
            data = json.load(f)
        rows = data.get("rows", data) if isinstance(data, dict) else data
        print(f"Loaded {len(rows)} rows from {input_path}")
    else:
        with open(input_path) as f:
            for r in csv.DictReader(f):
                ls = int(r["live_seeders"]) if r["live_seeders"] != "FAILED" else -1
                ll = int(r["live_leechers"]) if r["live_leechers"] != "FAILED" else -1
                lc = int(r["live_completed"]) if r["live_completed"] != "FAILED" else -1

                if ls < 0:
                    danger = "unknown"
                elif ls == 0:
                    danger = "dead"
                elif ls <= 2:
                    danger = "critical"
                elif ls <= 5:
                    danger = "endangered"
                else:
                    danger = "healthy"

                rows.append(
                    {
                        "btih": r["btih"],
                        "name": r["display_name"],
                        "group": r["group"],
                        "source": r["source"],
                        "data_size_gb": float(r["data_size_gb"]),
                        "is_metadata": r["is_metadata"] == "True",
                        "old_seeders": int(r["march_seeders"]),
                        "old_leechers": int(r["march_leechers"]),
                        "live_seeders": ls,
                        "live_leechers": ll,
                        "live_completed": lc,
                        "danger": danger,
                        "anna_score": -1,
                        "magnet": enrich_magnet(r["magnet_link"]),
                        "aa_seeding": r["aa_was_seeding"] == "True",
                        "obsolete": r.get("obsolete", "False") == "True",
                    }
                )

    # Load previous JSON to carry forward prev_seeders for change tracking
    out_path = input_path.parent / "swarm_triage.json"
    prev_by_btih = {}
    if out_path.exists() and input_path != out_path:
        try:
            with open(out_path) as f:
                prev_data = json.load(f)
            for pr in prev_data.get("rows", []):
                prev_by_btih[pr["btih"]] = pr.get("live_seeders", -1)
        except Exception:
            pass

    for r in rows:
        prev = prev_by_btih.get(r["btih"])
        r["prev_seeders"] = prev if prev is not None else r["live_seeders"]

    # --- 3-day rolling torrent history and trend computation ---
    history_path = input_path.parent / "torrent_history.json"
    now_iso = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    cutoff = time.time() - 3 * 86400

    history = {"snapshots": []}
    if history_path.exists():
        try:
            with open(history_path) as f:
                history = json.load(f)
        except Exception:
            history = {"snapshots": []}

    # Trim snapshots older than 3 days
    from datetime import datetime, timezone
    history["snapshots"] = [
        s for s in history["snapshots"]
        if datetime.fromisoformat(s["time"].replace("Z", "+00:00")).timestamp() > cutoff
    ]

    # Append current scrape
    current_snap = {r["btih"]: r["live_seeders"] for r in rows if r["live_seeders"] >= 0}
    history["snapshots"].append({"time": now_iso, "data": current_snap})

    # Compute trend per torrent from oldest vs newest snapshot
    if len(history["snapshots"]) >= 2:
        oldest = history["snapshots"][0]["data"]
        newest = history["snapshots"][-1]["data"]
        for r in rows:
            old_val = oldest.get(r["btih"])
            new_val = newest.get(r["btih"])
            if old_val is not None and new_val is not None and new_val >= 0:
                delta = new_val - old_val
                if delta <= -3:
                    r["trend"] = "hemorrhaging"
                elif delta <= -1:
                    r["trend"] = "bleeding"
                elif delta == 0:
                    r["trend"] = "stable"
                elif delta <= 2:
                    r["trend"] = "recovering"
                else:
                    r["trend"] = "rallying"
            else:
                r["trend"] = "new"
    else:
        for r in rows:
            r["trend"] = "new"

    with open(history_path, "w") as f:
        json.dump(history, f)
    print(f"Torrent history: {len(history['snapshots'])} snapshots, {len(current_snap)} torrents tracked")

    avg_size = sum(r["data_size_gb"] for r in rows) / max(len(rows), 1)
    random.seed(42)
    for r in rows:
        if r["live_seeders"] > 0 and avg_size > 0:
            size_frac = r["data_size_gb"] / avg_size
            r["anna_score"] = round(
                (r["live_seeders"] + 0.1 * r["live_leechers"]) * size_frac
                + random.uniform(0, 2),
                3,
            )

    active_rows = [r for r in rows if not r.get("obsolete")]
    scraped = [r for r in active_rows if r["live_seeders"] >= 0]
    obs_scraped = [r for r in rows if r.get("obsolete") and r["live_seeders"] >= 0]
    stats = {
        "total": len(active_rows),
        "scraped": len(scraped),
        "obsolete_total": sum(1 for r in rows if r.get("obsolete")),
        "obsolete_with_seeders": sum(1 for r in obs_scraped if r["live_seeders"] > 0),
        "dead": sum(1 for r in scraped if r["danger"] == "dead"),
        "critical": sum(1 for r in scraped if r["danger"] == "critical"),
        "endangered": sum(1 for r in scraped if r["danger"] == "endangered"),
        "healthy": sum(1 for r in scraped if r["danger"] == "healthy"),
        "dead_tb": round(
            sum(r["data_size_gb"] for r in scraped if r["danger"] == "dead") / 1024, 1
        ),
        "critical_tb": round(
            sum(r["data_size_gb"] for r in scraped if r["danger"] == "critical")
            / 1024,
            1,
        ),
        "endangered_tb": round(
            sum(r["data_size_gb"] for r in scraped if r["danger"] == "endangered")
            / 1024,
            1,
        ),
        "healthy_tb": round(
            sum(r["data_size_gb"] for r in scraped if r["danger"] == "healthy")
            / 1024,
            1,
        ),
        "total_tb": round(sum(r["data_size_gb"] for r in scraped) / 1024, 1),
        "scrape_time": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }

    with open(out_path, "w") as f:
        json.dump({"rows": rows, "stats": stats}, f)

    print(f"Written: {out_path}")
    print(f"  {stats['total']} torrents — {stats['dead']} dead ({stats['dead_tb']} TB), "
          f"{stats['critical']} critical ({stats['critical_tb']} TB), "
          f"{stats['endangered']} endangered, {stats['healthy']} healthy")


if __name__ == "__main__":
    main()
