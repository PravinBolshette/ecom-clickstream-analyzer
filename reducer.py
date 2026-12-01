#!/usr/bin/env python3
"""
reducer.py
──────────
Hadoop Streaming Combiner & Reducer for E-Commerce Clickstream Logs (Python 3.5.3 safe).

Aggregates integer counts and decimal revenue metrics in <METRIC>\t<KEY>\t<VALUE> format.
Safe to use as both -combiner and -reducer.
"""

import sys


def emit(full_key, total, is_float):
    if is_float:
        print("{0}\t{1:.2f}".format(full_key, total))
    else:
        print("{0}\t{1}".format(full_key, int(total)))


def main():
    current_key = None
    current_total = 0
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
            sys.stderr.write("reporter:counter:Clickstream,reducer_malformed,1\n")
            continue

        val_is_float = ("." in val_str) or metric_type.endswith("REVENUE")
        try:
            val = float(val_str) if val_is_float else int(val_str)
        except ValueError:
            sys.stderr.write("reporter:counter:Clickstream,reducer_malformed,1\n")
            continue

        if current_key == full_key:
            current_total += val
            if val_is_float:
                current_is_float = True
        else:
            if current_key is not None:
                emit(current_key, current_total, current_is_float)
            current_key = full_key
            current_total = val
            current_is_float = val_is_float

    if current_key is not None:
        emit(current_key, current_total, current_is_float)


if __name__ == "__main__":
    main()
