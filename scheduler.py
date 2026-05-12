#!/usr/bin/env python3
"""
Scheduler: Runs daily_poster.py every day at a specified time.
Usage: python scheduler.py [HH:MM]
Default run time: 09:00 (local time)
"""

import sys
import time
import schedule
from daily_poster import run

DEFAULT_TIME = "09:00"


def main():
    run_time = sys.argv[1] if len(sys.argv) > 1 else DEFAULT_TIME
    print(f"Scheduling daily post generation at {run_time} every day.")
    print("Press Ctrl+C to stop.\n")

    schedule.every().day.at(run_time).do(run)

    # Run once immediately on start
    print("Running initial generation now...")
    run()

    while True:
        schedule.run_pending()
        time.sleep(60)


if __name__ == "__main__":
    main()
