#!/usr/bin/env python3
"""
copurchase_mapper.py
────────────────────
Co-purchase Mapper: reads Job A per-session lines, ignores bot sessions, and
emits PAIR\t<P1>|<P2>\t1 for products carted or purchased together in the same session,
plus PAIR_ITEM and PAIR_BASKETS for support/confidence/lift (Python 3.5.3 safe).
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

        is_bot = parts[4]
        basket_str = parts[12]
        if is_bot == "1" or not basket_str or basket_str == "-":
            continue

        prods = sorted(set([p for p in basket_str.split(",") if p]))
        if not prods:
            continue

        print("PAIR_BASKETS\tTOTAL\t1")
        for p in prods:
            print("PAIR_ITEM\t{0}\t1".format(p))

        n = len(prods)
        if n >= 2:
            for i in range(n):
                for j in range(i + 1, n):
                    print("PAIR\t{0}|{1}\t1".format(prods[i], prods[j]))


if __name__ == "__main__":
    main()

