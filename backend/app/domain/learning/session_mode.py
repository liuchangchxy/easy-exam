"""Session mode vocabulary and the conflict family a start decision uses.

CR-14 / I12 define a conflict by *mode*, never by the chosen scope: an active
session of the same mode blocks a new one, while Practice and Mock may coexist.
The mode is stored verbatim on the session row, but two historical spellings
mean the same user-visible thing:

``PRACTICE`` is ordinary practice; ``ALL`` is the legacy alias the v1 clients
used for an unscoped practice session. Treating them as different modes would
let the very defect CR-14 forbids back in through the older clients: a second
"active practice" created silently behind the first. Every other mode is its
own family, so a MISTAKE queue never blocks an FSRS review.
"""

# The stored spellings that belong to each conflict family.
PRACTICE_FAMILY = ("PRACTICE", "ALL")

_FAMILIES: dict[str, tuple[str, ...]] = {
    "PRACTICE": PRACTICE_FAMILY,
    "ALL": PRACTICE_FAMILY,
    "EXAM": ("EXAM",),
    "FSRS": ("FSRS",),
    "MISTAKE": ("MISTAKE",),
    "ELIMINATION": ("ELIMINATION",),
}


def normalize_mode(mode) -> str:
    text = str(mode or "").strip().upper()
    return text or "PRACTICE"


def conflict_modes(mode) -> tuple[str, ...]:
    """Every stored mode that conflicts with a session of ``mode``.

    Unknown modes conflict only with themselves: the gate must never widen a
    mode it does not understand into the practice family.
    """
    normalized = normalize_mode(mode)
    return _FAMILIES.get(normalized, (normalized,))


def same_mode_family(left, right) -> bool:
    return bool(set(conflict_modes(left)) & set(conflict_modes(right)))
