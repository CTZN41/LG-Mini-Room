"""Verify standalone dehumidifier photos before sprite generation."""

from functools import lru_cache

from full_photo_detector import load_full_photo, verify_full_photo


@lru_cache(maxsize=1)
def load_dehumidifier(folder):
    return load_full_photo(folder, "dehumidifier_quality.pt")


def verify_dehumidifier(image, folder):
    return verify_full_photo(image, load_dehumidifier(folder))
