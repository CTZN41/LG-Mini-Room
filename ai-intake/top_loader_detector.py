"""Verify standalone top loader photos before sprite generation."""

from functools import lru_cache

from full_photo_detector import load_full_photo, verify_full_photo


@lru_cache(maxsize=1)
def load_top_loader(folder):
    return load_full_photo(folder, "top_loader_quality.pt")


def verify_top_loader(image, folder):
    return verify_full_photo(image, load_top_loader(folder))
