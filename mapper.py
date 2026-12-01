#!/usr/bin/env python3
"""
mapper.py
─────────
Hadoop Streaming Mapper for E-Commerce Clickstream Logs (Python 3.5.3 safe).

Emits <METRIC>\t<KEY>\t<VALUE> records for event-level business metrics:
- FUNNEL, HOURLY, HOURLY_PURCHASE, DAY_EVENTS, DAY_PURCHASE
- PROD_VIEW, PROD_CART, PROD_PURCHASE, PROD_REVENUE, PROD_META, PROD_DAY_PURCHASE
- CAT_VIEW, CAT_CART, CAT_PURCHASE, CAT_REVENUE, CAT_IST_HOUR
- DEVICE_VIEW, DEVICE_CART, DEVICE_PURCHASE
- LOC_VIEW, LOC_CART, LOC_PURCHASE, LOC_IST_HOUR, LOC_CAT_VIEW, LOC_CAT_PURCHASE, LOC_CAT_REVENUE
"""

import sys

VALID_ACTIONS = set(["SEARCH", "VIEW", "ADD_TO_CART", "PURCHASE"])


def parse_timestamp(ts_str):
    """
    Strictly validate 'YYYY-MM-DDTHH:MM:SSZ' or 'YYYY-MM-DD HH:MM:SS'.
    Returns (date_str, hour_utc_str, hour_ist_str) or None if invalid.
    """
    if not ts_str or len(ts_str) < 19:
        return None
    sep = ts_str[10]
    if sep != "T" and sep != " ":
        return None
    date_part = ts_str[:10]
    time_part = ts_str[11:19]
    if date_part[4] != "-" or date_part[7] != "-":
        return None
    if time_part[2] != ":" or time_part[5] != ":":
        return None

    y_s = date_part[:4]
    m_s = date_part[5:7]
    d_s = date_part[8:10]
    hh_s = time_part[:2]
    mm_s = time_part[3:5]
    ss_s = time_part[6:8]

    if not (y_s.isdigit() and m_s.isdigit() and d_s.isdigit() and hh_s.isdigit() and mm_s.isdigit() and ss_s.isdigit()):
        return None

    month = int(m_s)
    day = int(d_s)
    hh = int(hh_s)
    mm = int(mm_s)
    ss = int(ss_s)

    if month < 1 or month > 12 or day < 1 or day > 31:
        return None
    if hh < 0 or hh > 23 or mm < 0 or mm > 59 or ss < 0 or ss > 59:
        return None

    ist_total_min = hh * 60 + mm + 330
    ist_hh = (ist_total_min // 60) % 24
    ist_hh_str = "{0:02d}".format(ist_hh)

    return date_part, hh_s, ist_hh_str


def main():
    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue

        # Skip CSV Header
        if line.startswith("event_id,") or line.startswith("user_id,"):
            continue

        fields = line.split(",")
        if len(fields) < 10:
            sys.stderr.write("reporter:counter:Clickstream,malformed_lines,1\n")
            continue

        timestamp = fields[3].strip()
        action = fields[4].strip().upper()
        product_id = fields[5].strip()
        category = fields[6].strip()
        price_str = fields[7].strip()
        device = fields[8].strip()
        location = fields[9].strip()

        if action not in VALID_ACTIONS:
            sys.stderr.write("reporter:counter:Clickstream,malformed_lines,1\n")
            continue

        try:
            price = float(price_str)
        except ValueError:
            sys.stderr.write("reporter:counter:Clickstream,malformed_lines,1\n")
            continue

        parsed_ts = parse_timestamp(timestamp)
        if parsed_ts is None:
            sys.stderr.write("reporter:counter:Clickstream,bad_timestamp,1\n")
            continue

        date_str, hour_utc, hour_ist = parsed_ts
        price_fmt = "{0:.2f}".format(price)

        # 1. Event-level Funnel & Time Metrics
        print("FUNNEL\t{0}\t1".format(action))
        print("HOURLY\t{0}\t1".format(hour_utc))
        print("DAY_EVENTS\t{0}\t1".format(date_str))

        if action == "PURCHASE":
            print("HOURLY_PURCHASE\t{0}\t1".format(hour_utc))
            print("DAY_PURCHASE\t{0}\t1".format(date_str))

        # 2. Product Metrics
        if product_id:
            if action == "VIEW":
                print("PROD_VIEW\t{0}\t1".format(product_id))
                if category:
                    print("PROD_META\t{0}|{1}|{2}\t1".format(product_id, category, price_fmt))
            elif action == "ADD_TO_CART":
                print("PROD_CART\t{0}\t1".format(product_id))
            elif action == "PURCHASE":
                print("PROD_PURCHASE\t{0}\t1".format(product_id))
                print("PROD_REVENUE\t{0}\t{1}".format(product_id, price_fmt))
                print("PROD_DAY_PURCHASE\t{0}|{1}\t1".format(product_id, date_str))

        # 3. Category Metrics
        if category:
            print("CAT_IST_HOUR\t{0}|{1}\t1".format(category, hour_ist))
            if action == "VIEW":
                print("CAT_VIEW\t{0}\t1".format(category))
            elif action == "ADD_TO_CART":
                print("CAT_CART\t{0}\t1".format(category))
            elif action == "PURCHASE":
                print("CAT_PURCHASE\t{0}\t1".format(category))
                print("CAT_REVENUE\t{0}\t{1}".format(category, price_fmt))

        # 4. Device Metrics
        if device:
            if action == "VIEW":
                print("DEVICE_VIEW\t{0}\t1".format(device))
            elif action == "ADD_TO_CART":
                print("DEVICE_CART\t{0}\t1".format(device))
            elif action == "PURCHASE":
                print("DEVICE_PURCHASE\t{0}\t1".format(device))

        # 5. Location Metrics
        if location:
            print("LOC_IST_HOUR\t{0}|{1}\t1".format(location, hour_ist))
            if action == "VIEW":
                print("LOC_VIEW\t{0}\t1".format(location))
                if category:
                    print("LOC_CAT_VIEW\t{0}|{1}\t1".format(location, category))
            elif action == "ADD_TO_CART":
                print("LOC_CART\t{0}\t1".format(location))
            elif action == "PURCHASE":
                print("LOC_PURCHASE\t{0}\t1".format(location))
                if category:
                    print("LOC_CAT_PURCHASE\t{0}|{1}\t1".format(location, category))
                    print("LOC_CAT_REVENUE\t{0}|{1}\t{2}".format(location, category, price_fmt))


if __name__ == "__main__":
    main()
