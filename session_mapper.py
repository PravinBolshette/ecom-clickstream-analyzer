#!/usr/bin/env python3
"""
session_mapper.py
─────────────────
Job A Mapper: keys raw clickstream events by session_id (Python 3.5.3 safe).
"""

import calendar
import sys

VALID_ACTIONS = set(["SEARCH", "VIEW", "ADD_TO_CART", "PURCHASE"])


def parse_ts_epoch(ts_str):
    """Parse 'YYYY-MM-DDTHH:MM:SSZ' or 'YYYY-MM-DD HH:MM:SS' -> (epoch, date_str, hh_utc, hh_ist) or None."""
    if not ts_str or len(ts_str) < 19:
        return None
    sep = ts_str[10]
    if sep != "T" and sep != " ":
        return None
    date_part = ts_str[:10]
    time_part = ts_str[11:19]
    if date_part[4] != "-" or date_part[7] != "-" or time_part[2] != ":" or time_part[5] != ":":
        return None
    y_s, m_s, d_s = date_part[:4], date_part[5:7], date_part[8:10]
    hh_s, mm_s, ss_s = time_part[:2], time_part[3:5], time_part[6:8]
    if not (y_s.isdigit() and m_s.isdigit() and d_s.isdigit() and hh_s.isdigit() and mm_s.isdigit() and ss_s.isdigit()):
        return None
    year, month, day = int(y_s), int(m_s), int(d_s)
    hh, mm, ss = int(hh_s), int(mm_s), int(ss_s)
    if month < 1 or month > 12 or day < 1 or day > 31 or hh > 23 or mm > 59 or ss > 59:
        return None
    try:
        epoch = calendar.timegm((year, month, day, hh, mm, ss, 0, 0, 0))
    except (ValueError, OverflowError):
        return None
    ist_hh = ((hh * 60 + mm + 330) // 60) % 24
    return epoch, date_part, hh_s, "{0:02d}".format(ist_hh)


def main():
    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        if line.startswith("event_id,") or line.startswith("user_id,"):
            continue

        fields = line.split(",")
        if len(fields) < 10:
            sys.stderr.write("reporter:counter:Clickstream,session_malformed_lines,1\n")
            continue

        user_id = fields[1].strip()
        session_id = fields[2].strip()
        timestamp = fields[3].strip()
        action = fields[4].strip().upper()
        product_id = fields[5].strip()
        category = fields[6].strip()
        price_str = fields[7].strip()
        device = fields[8].strip()
        location = fields[9].strip()

        if not session_id or action not in VALID_ACTIONS:
            sys.stderr.write("reporter:counter:Clickstream,session_malformed_lines,1\n")
            continue

        try:
            price = float(price_str)
        except ValueError:
            sys.stderr.write("reporter:counter:Clickstream,session_malformed_lines,1\n")
            continue

        parsed = parse_ts_epoch(timestamp)
        if parsed is None:
            sys.stderr.write("reporter:counter:Clickstream,session_bad_timestamp,1\n")
            continue

        epoch, date_str, hh_utc, hh_ist = parsed
        print("{0}\t{1}|{2}|{3}|{4}|{5}|{6}|{7}|{8:.2f}|{9}|{10}|{11}".format(
            session_id, epoch, user_id, device, location, action,
            product_id, category, price, hh_utc, date_str, hh_ist
        ))


if __name__ == "__main__":
    main()

