# ATor — AA Torrent Swarm Triage

**Live dashboard:** [https://Project-ELYX.github.io/ATor/](https://Project-ELYX.github.io/ATor/)

Anna's Archive was taken down on December 16, 2026 by enforcement action. This tool tracks the health of the torrent swarm that holds the archive's data — 25,386 torrents spanning 167 million files.

## The bigger problem

Anna's Archive was the primary seeder for most of its torrents. When their servers went dark, thousands of torrents lost their biggest (sometimes only) seeder. Without coordination, volunteers seed randomly and the most endangered torrents die.

## This repo's purpose

- **Dashboard** (`index.html`) — browse all 25,386 torrents, filtered by danger level, source library, size, and sorted by urgency. Copy magnet links with one click. No install required — just open the page.
- **Scraper** (`scrape_swarm.py`) — queries the UDP tracker for live seeder/leecher counts on every torrent. Pure Python, zero dependencies. Run it to get fresh data.

## Current triage (Dec 16, 2026)

| Status | Torrents | Data |
|--------|----------|------|
| Dead (0 seeders) | 6,390 | 321 TB |
| Critical (1-2 seeders) | 7,194 | 218 TB |
| Endangered (3-5 seeders) | 9,196 | — |
| Healthy (>5 seeders) | 2,606 | — |

**86% of the swarm is at 5 seeders or fewer.**

## How to help seed

1. Open the [dashboard](https://Project-ELYX.github.io/ATor/)
2. Filter by "Dead" or "Critical"
3. Find a torrent that fits your available disk space
4. Click "copy" to grab the magnet link
5. Paste into your torrent client (qBittorrent, Transmission, Deluge, etc.)
6. Keep seeding

## How to refresh the data yourself (if it isn't as fresh as you want)

```bash
git clone https://github.com/Project-ELYX/ATor.git
cd ATor
python3 scrape_swarm.py torrentlist_combined.json
```

This scrapes live seeder counts from the tracker (~2 minutes for all 25k torrents) and writes `swarm_triage.csv`. Then convert it to dashboard JSON:

```bash
python3 generate_json.py
```

Push the updated `swarm_triage.json` and submit a PR to update the live dashboard for everyone. I will be refreshing it myself, but if you want to refresh it faster, this is the way.

## Seeding priority formula

From Anna's Archive torrent page (archived Dec 15, 2026):

```
score = (seeders + 0.1 * leechers) * (torrent_size / avg_size) + random(0, 2)
```

Sort ascending — lowest score = most urgent. The random jitter spreads volunteers across similarly-scored torrents.

## Data sources

- `torrentlist_combined.json` — combined torrent catalog from March 2 and December 10, 2026 Wayback Machine snapshots
- `swarm_triage.json` — latest scrape results for the dashboard
- `scrape_swarm.py` — the UDP tracker scraper

## Suggestions or requests?

Open an issue on this repo and I'll do my best to get it added as quick as I can!

## License

This tool is released into the public domain. Use it however you want. Feel free to take and use the scraper module in your own builds.
