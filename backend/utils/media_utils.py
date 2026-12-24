"""Utilities for fetching media."""

import requests


def get_media_bytes(media_path: str) -> bytes:
    response = requests.get(media_path, timeout=(5, 60))
    response.raise_for_status()
    return response.content
