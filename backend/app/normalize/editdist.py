def osa_distance(a: str, b: str, limit: int) -> int:
    """Optimal string alignment distance: insert, delete, substitute, or swap two
    neighbouring letters ('gulcose' -> 'glucose' is one edit).

    Returns limit + 1 whenever the true distance is larger than limit.
    """
    if abs(len(a) - len(b)) > limit:
        return limit + 1
    before_prev: list[int] = []
    prev = list(range(len(b) + 1))
    for i in range(1, len(a) + 1):
        row = [i] + [0] * len(b)
        for j in range(1, len(b) + 1):
            cost = 0 if a[i - 1] == b[j - 1] else 1
            row[j] = min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost)
            if i > 1 and j > 1 and a[i - 1] == b[j - 2] and a[i - 2] == b[j - 1]:
                row[j] = min(row[j], before_prev[j - 2] + 1)
        # Row minimums never decrease, so once a whole row is past the limit we can stop.
        if min(row) > limit:
            return limit + 1
        before_prev, prev = prev, row
    return min(prev[-1], limit + 1)
