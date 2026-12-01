#!/usr/bin/env python3
"""
session_reducer.py
──────────────────
Job A Reducer: aggregates all events for one session_id and emits one summary line per session.

Output columns (tab-separated):
session_id, user_id, device, location, is_bot, event_count, duration_sec,
stages_mask, revenue, last_day, cats_carted, cats_purchased, basket_prods, bot_deltas
"""

import sys


def flush_session(session_id, records):
    if not records:
        return

    user_id = records[0][1]
    device = records[0][2]
    location = records[0][3]

    min_ts = records[0][0]
    max_ts = records[0][0]
    last_day = records[0][9]
    event_count = len(records)

    has_s = False
    has_v = False
    has_c = False
    has_p = False
    revenue = 0.0
    cats_carted = set()
    cats_purchased = set()
    basket_prods = set()

    for rec in records:
        epoch, _, _, _, action, pid, cat, price, _, date_str, _ = rec
        if epoch < min_ts:
            min_ts = epoch
        if epoch >= max_ts:
            max_ts = epoch
            last_day = date_str

        if action == "SEARCH":
            has_s = True
        elif action == "VIEW":
            has_v = True
        elif action == "ADD_TO_CART":
            has_c = True
            if cat:
                cats_carted.add(cat)
            if pid:
                basket_prods.add(pid)
        elif action == "PURCHASE":
            has_p = True
            revenue += price
            if cat:
                cats_purchased.add(cat)
            if pid:
                basket_prods.add(pid)

    duration_sec = max(0, max_ts - min_ts)
    events_per_min = float(event_count) / max(float(duration_sec) / 60.0, 1.0 / 60.0)
    is_bot = 1 if (event_count >= 20 and events_per_min > 12.0) else 0

    stages = []
    if has_s:
        stages.append("S")
    if has_v:
        stages.append("V")
    if has_c:
        stages.append("C")
    if has_p:
        stages.append("P")
    stages_mask = "".join(stages) if stages else "NONE"

    bot_deltas_str = "-"
    if is_bot == 1:
        bcounts = {}
        bfloats = set()
        for rec in records:
            _, _, dev, loc, action, pid, cat, price, hh_utc, date_str, hh_ist = rec
            for k in [
                "FUNNEL~" + action,
                "HOURLY~" + hh_utc,
                "DAY_EVENTS~" + date_str,
            ]:
                bcounts[k] = bcounts.get(k, 0) + 1
            if action == "PURCHASE":
                for k in ["HOURLY_PURCHASE~" + hh_utc, "DAY_PURCHASE~" + date_str]:
                    bcounts[k] = bcounts.get(k, 0) + 1
            if pid:
                if action == "VIEW":
                    bcounts["PROD_VIEW~" + pid] = bcounts.get("PROD_VIEW~" + pid, 0) + 1
                elif action == "ADD_TO_CART":
                    bcounts["PROD_CART~" + pid] = bcounts.get("PROD_CART~" + pid, 0) + 1
                elif action == "PURCHASE":
                    bcounts["PROD_PURCHASE~" + pid] = bcounts.get("PROD_PURCHASE~" + pid, 0) + 1
                    bcounts["PROD_DAY_PURCHASE~" + pid + "|" + date_str] = bcounts.get("PROD_DAY_PURCHASE~" + pid + "|" + date_str, 0) + 1
                    rk = "PROD_REVENUE~" + pid
                    bcounts[rk] = bcounts.get(rk, 0.0) + price
                    bfloats.add(rk)
            if cat:
                ck = "CAT_IST_HOUR~" + cat + "|" + hh_ist
                bcounts[ck] = bcounts.get(ck, 0) + 1
                if action == "VIEW":
                    bcounts["CAT_VIEW~" + cat] = bcounts.get("CAT_VIEW~" + cat, 0) + 1
                elif action == "ADD_TO_CART":
                    bcounts["CAT_CART~" + cat] = bcounts.get("CAT_CART~" + cat, 0) + 1
                elif action == "PURCHASE":
                    bcounts["CAT_PURCHASE~" + cat] = bcounts.get("CAT_PURCHASE~" + cat, 0) + 1
                    crk = "CAT_REVENUE~" + cat
                    bcounts[crk] = bcounts.get(crk, 0.0) + price
                    bfloats.add(crk)
            if dev:
                if action == "VIEW":
                    bcounts["DEVICE_VIEW~" + dev] = bcounts.get("DEVICE_VIEW~" + dev, 0) + 1
                elif action == "ADD_TO_CART":
                    bcounts["DEVICE_CART~" + dev] = bcounts.get("DEVICE_CART~" + dev, 0) + 1
                elif action == "PURCHASE":
                    bcounts["DEVICE_PURCHASE~" + dev] = bcounts.get("DEVICE_PURCHASE~" + dev, 0) + 1
            if loc:
                lk = "LOC_IST_HOUR~" + loc + "|" + hh_ist
                bcounts[lk] = bcounts.get(lk, 0) + 1
                if action == "VIEW":
                    bcounts["LOC_VIEW~" + loc] = bcounts.get("LOC_VIEW~" + loc, 0) + 1
                    if cat:
                        lck = "LOC_CAT_VIEW~" + loc + "|" + cat
                        bcounts[lck] = bcounts.get(lck, 0) + 1
                elif action == "ADD_TO_CART":
                    bcounts["LOC_CART~" + loc] = bcounts.get("LOC_CART~" + loc, 0) + 1
                elif action == "PURCHASE":
                    bcounts["LOC_PURCHASE~" + loc] = bcounts.get("LOC_PURCHASE~" + loc, 0) + 1
                    if cat:
                        lcp = "LOC_CAT_PURCHASE~" + loc + "|" + cat
                        bcounts[lcp] = bcounts.get(lcp, 0) + 1
                        lcr = "LOC_CAT_REVENUE~" + loc + "|" + cat
                        bcounts[lcr] = bcounts.get(lcr, 0.0) + price
                        bfloats.add(lcr)

        parts_list = []
        for k in sorted(bcounts.keys()):
            if k in bfloats:
                parts_list.append("{0}~{1:.2f}".format(k, bcounts[k]))
            else:
                parts_list.append("{0}~{1}".format(k, int(bcounts[k])))
        bot_deltas_str = ",".join(parts_list) if parts_list else "-"

    cats_c_str = ",".join(sorted(cats_carted)) if cats_carted else "-"
    cats_p_str = ",".join(sorted(cats_purchased)) if cats_purchased else "-"
    basket_str = ",".join(sorted(basket_prods)) if basket_prods else "-"

    print("{0}\t{1}\t{2}\t{3}\t{4}\t{5}\t{6}\t{7}\t{8:.2f}\t{9}\t{10}\t{11}\t{12}\t{13}".format(
        session_id, user_id, device, location, is_bot, event_count, duration_sec,
        stages_mask, revenue, last_day.replace("-", ""), cats_c_str, cats_p_str, basket_str, bot_deltas_str
    ))


def main():
    current_sid = None
    records = []

    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        tab_parts = line.split("\t", 1)
        if len(tab_parts) != 2:
            continue
        sid, payload = tab_parts
        fields = payload.split("|")
        if len(fields) < 11:
            continue

        try:
            epoch = int(fields[0])
            price = float(fields[7])
        except ValueError:
            continue

        rec = (
            epoch,
            fields[1],
            fields[2],
            fields[3],
            fields[4],
            fields[5],
            fields[6],
            price,
            fields[8],
            fields[9],
            fields[10],
        )

        if current_sid == sid:
            records.append(rec)
        else:
            if current_sid is not None:
                flush_session(current_sid, records)
            current_sid = sid
            records = [rec]

    if current_sid is not None:
        flush_session(current_sid, records)


if __name__ == "__main__":
    main()

