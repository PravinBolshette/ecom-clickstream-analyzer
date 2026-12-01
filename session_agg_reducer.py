#!/usr/bin/env python3
"""
session_agg_reducer.py
──────────────────────
Job B Combiner & Reducer: sums all Job B metrics except USER_LAST_DAY,
for which it computes max(YYYYMMDD) (Python 3.5.3 safe).
"""

import sys


def emit(full_key, metric_type, total, is_float):
    if metric_type == "USER_LAST_DAY":
        print("{0}\t{1}".format(full_key, int(total)))
    elif is_float:
        print("{0}\t{1:.2f}".format(full_key, total))
    else:
        print("{0}\t{1}".format(full_key, int(total)))


def main():
    current_key = None
    current_metric = None
    current_val = 0
    current_is_float = False

    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        parts = line.split("\t")
        if len(parts) == 3:
            metric_type, key, val_str = parts
            full_key = "{0}\t{1}".format(metric_type, key)
        elif len(parts) == 2:
            full_key, val_str = parts
            metric_type = full_key
        else:
            continue

        val_is_float = ("." in val_str) or metric_type.endswith("REVENUE")
        try:
            val = float(val_str) if val_is_float else int(val_str)
        except ValueError:
            continue

        if current_key == full_key:
            if metric_type == "USER_LAST_DAY":
                if val > current_val:
                    current_val = val
            else:
                current_val += val
                if val_is_float:
                    current_is_float = True
        else:
            if current_key is not None:
                emit(current_key, current_metric, current_val, current_is_float)
            current_key = full_key
            current_metric = metric_type
            current_val = val
            current_is_float = val_is_float

    if current_key is not None:
        emit(current_key, current_metric, current_val, current_is_float)


if __name__ == "__main__":
    main()

