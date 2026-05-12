#!/usr/bin/env python3
"""
Daily Social Media Post Generator
Reads news from Google Sheets via public CSV, generates posts via Ollama (local LLM),
writes results to a local CSV.
No API keys required — runs 100% locally.
"""

from __future__ import annotations

import sys
import csv
import io
import logging
import os
from datetime import datetime

import requests
import pandas as pd

from config import (
    OLLAMA_URL,
    OLLAMA_MODEL,
    OUTPUT_CSV,
    SYSTEM_PROMPT,
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
log = logging.getLogger(__name__)


def parse_date(date_str: str) -> datetime | None:
    """Parse date strings in various formats from the sheet."""
    if not date_str or not str(date_str).strip():
        return None
    date_str = str(date_str).strip()
    for fmt in ("%d-%m-%Y", "%d/%m/%Y", "%Y-%m-%d", "%d-%m-%y", "%m/%d/%Y"):
        try:
            return datetime.strptime(date_str, fmt)
        except ValueError:
            continue
    return None


def fetch_sheet_json() -> list[dict]:
    """Fetch the sheet data using gviz JSON endpoint with proper headers."""
    from config import SHEET_ID
    url = f"https://docs.google.com/spreadsheets/d/{SHEET_ID}/gviz/tq?tqx=out:json&headers=1"
    log.info("Fetching content sheet via gviz JSON...")
    resp = requests.get(url, timeout=30)
    resp.raise_for_status()

    import json
    text = resp.text
    if text.startswith("/*O_o*/"):
        text = text.split("(", 1)[1].rsplit(")", 1)[0]
    data = json.loads(text)
    table = data["table"]
    col_labels = [c["label"].strip().lower() for c in table["cols"]]

    rows = []
    for row in table["rows"]:
        record = {}
        for j, cell in enumerate(row["c"]):
            label = col_labels[j] if j < len(col_labels) else ""
            if not label or label.startswith("unnamed"):
                continue
            if cell is None:
                record[label] = ""
            elif cell.get("f"):
                record[label] = cell["f"]
            elif cell.get("v") is not None:
                record[label] = str(cell["v"])
            else:
                record[label] = ""
        rows.append(record)
    return rows


def fetch_latest_news() -> list[dict]:
    """Fetch the most recent day's rows from the public Google Sheet."""
    all_rows = fetch_sheet_json()

    # Filter rows with titles
    all_rows = [r for r in all_rows if r.get("title", "").strip()]
    if not all_rows:
        log.warning("No rows with titles found.")
        return []

    # Parse dates; rows without dates are treated as the newest
    for r in all_rows:
        r["_parsed_date"] = parse_date(r.get("date", ""))

    # Rows without dates (newest entries in this sheet) come first
    no_date_rows = [r for r in all_rows if r["_parsed_date"] is None]
    dated_rows = [r for r in all_rows if r["_parsed_date"] is not None]

    # Take only the consecutive no-date block from the top (these are the newest)
    top_no_date = []
    for r in all_rows:
        if r["_parsed_date"] is None:
            top_no_date.append(r)
        else:
            break  # Stop at the first row that has a date

    if top_no_date:
        log.info(f"Found {len(top_no_date)} news items without dates at top (treating as latest)")
        latest = top_no_date
        today_str = datetime.now().strftime("%d-%m-%Y")
        for r in latest:
            r["date"] = today_str
    elif dated_rows:
        latest_date = max(r["_parsed_date"] for r in dated_rows)
        latest = [r for r in dated_rows if r["_parsed_date"] == latest_date]
        log.info(f"Found {len(latest)} news items for {latest_date.strftime('%d-%m-%Y')}")
    else:
        log.warning("No content found.")
        return []

    # Deduplicate by title
    seen = set()
    unique = []
    for r in latest:
        if r["title"] not in seen:
            seen.add(r["title"])
            unique.append(r)

    return unique


def check_ollama():
    """Verify Ollama is running and model is available."""
    try:
        r = requests.get(f"{OLLAMA_URL}/api/tags", timeout=5)
        r.raise_for_status()
        models = [m["name"] for m in r.json().get("models", [])]
        # Check if our model (or a variant) is available
        model_base = OLLAMA_MODEL.split(":")[0]
        available = any(model_base in m for m in models)
        if not available:
            log.warning(f"Model '{OLLAMA_MODEL}' not found. Available: {models}")
            log.info(f"Pulling model '{OLLAMA_MODEL}'... (this may take a few minutes)")
            pull_r = requests.post(f"{OLLAMA_URL}/api/pull", json={"name": OLLAMA_MODEL}, timeout=600)
            pull_r.raise_for_status()
        return True
    except requests.ConnectionError:
        log.error("Ollama is not running. Start it with: ollama serve")
        return False
    except Exception as e:
        log.error(f"Ollama check failed: {e}")
        return False


def generate_post(news: dict) -> str:
    """Generate a social media post using Ollama local LLM."""
    title = str(news.get("title", ""))
    content = str(news.get("content", "")) if pd.notna(news.get("content")) else ""
    description = str(news.get("description", "")) if pd.notna(news.get("description")) else ""

    user_message = f"Title: {title}"
    if content:
        user_message += f"\nSubtitle: {content}"
    if description:
        user_message += f"\nDescription: {description}"

    response = requests.post(
        f"{OLLAMA_URL}/api/chat",
        json={
            "model": OLLAMA_MODEL,
            "stream": False,
            "messages": [
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": user_message},
            ],
            "options": {"temperature": 0.7, "num_predict": 300},
        },
        timeout=300,
    )
    response.raise_for_status()
    raw = response.json()["message"]["content"].strip()
    return _clean_post(raw)


def _clean_post(text: str) -> str:
    """Remove common LLM artifacts: preamble, wrapping quotes, etc."""
    import re
    lines = text.split("\n")
    # Drop preamble lines like "Here's a rewritten..." or "Here is the post:"
    while lines and re.match(r"^(here'?s|here is|sure|okay|the following)", lines[0], re.IGNORECASE):
        lines.pop(0)
    text = "\n".join(lines).strip()
    # Strip wrapping double quotes
    if text.startswith('"') and text.endswith('"'):
        text = text[1:-1].strip()
    # Strip wrapping single quotes
    if text.startswith("'") and text.endswith("'"):
        text = text[1:-1].strip()
    return text


def save_posts(posts: list[dict]):
    """Append generated posts to local CSV file."""
    file_exists = os.path.exists(OUTPUT_CSV)

    with open(OUTPUT_CSV, "a", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=["date", "title", "post", "image", "video", "generated_at"])
        if not file_exists:
            writer.writeheader()
        writer.writerows(posts)

    log.info(f"Saved {len(posts)} posts to {OUTPUT_CSV}")


def run():
    """Main daily pipeline."""
    log.info("Starting daily post generation...")

    # Check Ollama
    if not check_ollama():
        sys.exit(1)

    # Fetch latest day's news
    news_items = fetch_latest_news()
    if not news_items:
        log.info("No new content to process. Exiting.")
        return

    # Generate posts
    generated = []
    for item in news_items:
        title = str(item.get("title", "Untitled"))
        log.info(f"Generating post for: {title}")
        try:
            post_text = generate_post(item)
            generated.append({
                "date": str(item.get("date", "")),
                "title": title,
                "post": post_text,
                "image": str(item.get("image", "")) if pd.notna(item.get("image")) else "",
                "video": str(item.get("video", "")) if pd.notna(item.get("video")) else "",
                "generated_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            })
            log.info(f"  -> Done.")
        except Exception as e:
            log.error(f"  -> Failed: {e}")

    # Save locally
    if generated:
        save_posts(generated)

        # Print to console
        print("\n" + "=" * 60)
        print(f"GENERATED {len(generated)} POSTS")
        print("=" * 60)
        for g in generated:
            print(f"\n--- {g['title']} ---")
            print(g["post"])
            if g["image"]:
                print(f"Image: {g['image']}")
            print()
    else:
        log.warning("No posts were generated.")


if __name__ == "__main__":
    run()
