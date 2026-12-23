"""Pure decimal payout calculation helpers."""

from decimal import Decimal, ROUND_HALF_EVEN


def split_collection(amount, rate):
    """Split a collected amount into (commission, teacher_payout) rounded half-even."""
    if not Decimal("0") <= rate <= Decimal("100"):
        raise ValueError("Rate must be between 0 and 100")
    cut = (amount * rate / Decimal("100")).quantize(
        Decimal("0.01"), rounding=ROUND_HALF_EVEN
    )
    return cut, amount - cut
