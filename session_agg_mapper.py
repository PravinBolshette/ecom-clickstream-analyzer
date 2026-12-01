#!/usr/bin/env python3
"""
session_agg_mapper.py
─────────────────────
Job B Mapper: reads per-session lines from Job A and emits <METRIC>\t<KEY>\t<VALUE>
for session funnel, bot exclusions, session quality, cart abandonment hot spots,
and per-user RFM accumulators (Python 3.5.3 safe).
"""

import sys


def main():
    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        parts = line.split("\t")
        if len(parts) < 14:
            continue

        user_id = parts[1]
        device = parts[2]
        location = parts[3]
        is_bot = parts[4]
        event_count = int(parts[5])
        duration_sec = int(parts[6])
        stages_mask = parts[7]
        revenue_str = parts[8]
        last_day_num = parts[9]
        cats_carted_str = parts[10]
        cats_purchased_str = parts[11]
        bot_deltas_str = parts[13]

        if is_bot == "1":
            print("BOT_FILTER\tSESSIONS_EXCLUDED\t1")
            print("BOT_FILTER\tEVENTS_EXCLUDED\t{0}".format(event_count))
            if bot_deltas_str and bot_deltas_str != "-":
                for entry in bot_deltas_str.split(","):
                    tparts = entry.split("~")
                    if len(tparts) == 3:
                        print("BOT_ADJ_{0}\t{1}\t{2}".format(tparts[0], tparts[1], tparts[2]))
            continue

        # Valid human session
        print("SESSION_TOTAL\tVALID\t1")
        has_s = "S" in stages_mask
        has_v = "V" in stages_mask
        has_c = "C" in stages_mask
        has_p = "P" in stages_mask

        if has_s:
            print("SESSION_FUNNEL\tSEARCH\t1")
        if has_v:
            print("SESSION_FUNNEL\tVIEW\t1")
        if has_c:
            print("SESSION_FUNNEL\tADD_TO_CART\t1")
        if has_p:
            print("SESSION_FUNNEL\tPURCHASE\t1")

        # Session Quality (Buyers vs Non-Buyers)
        if has_p:
            print("SESSION_QUALITY\tBUYER_SESSIONS\t1")
            print("SESSION_QUALITY\tBUYER_DURATION_SUM\t{0}".format(duration_sec))
            print("SESSION_QUALITY\tBUYER_EVENTS_SUM\t{0}".format(event_count))
        else:
            print("SESSION_QUALITY\tNONBUYER_SESSIONS\t1")
            print("SESSION_QUALITY\tNONBUYER_DURATION_SUM\t{0}".format(duration_sec))
            print("SESSION_QUALITY\tNONBUYER_EVENTS_SUM\t{0}".format(event_count))

        # Session-based cart abandonment hot spots by device, location, category
        if has_c:
            if device:
                print("SESSION_DEVICE_CARTED\t{0}\t1".format(device))
                if not has_p:
                    print("SESSION_DEVICE_ABANDONED\t{0}\t1".format(device))
            if location:
                print("SESSION_LOC_CARTED\t{0}\t1".format(location))
                if not has_p:
                    print("SESSION_LOC_ABANDONED\t{0}\t1".format(location))

            if cats_carted_str and cats_carted_str != "-":
                purchased_set = set(cats_purchased_str.split(",")) if (cats_purchased_str and cats_purchased_str != "-") else set()
                for cat in cats_carted_str.split(","):
                    if cat:
                        print("SESSION_CAT_CARTED\t{0}\t1".format(cat))
                        if cat not in purchased_set:
                            print("SESSION_CAT_ABANDONED\t{0}\t1".format(cat))

        # Per-user RFM accumulators
        if user_id:
            print("USER_SESSIONS\t{0}\t1".format(user_id))
            print("USER_LAST_DAY\t{0}\t{1}".format(user_id, last_day_num))
            if has_p:
                print("USER_ORDERS\t{0}\t1".format(user_id))
                print("USER_REVENUE\t{0}\t{1}".format(user_id, revenue_str))


if __name__ == "__main__":
    main()

