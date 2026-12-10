"""
Fail-open async Redis cache & rate-limit key cooldown coordinator for Skillnox Python AI.
Enables both :8060 primary and :8061 standby processes to share cloud LLM cooldowns and eval caches.
"""

import os
import json
import time
import base64
import hashlib
from typing import Any, List, Optional

try:
    import redis.asyncio as aioredis
except Exception:
    aioredis = None  # type: ignore

REDIS_URL = os.environ.get("REDIS_URL", "redis://127.0.0.1:6382")
KEY_PREFIX = os.environ.get("REDIS_KEY_PREFIX", "skillnoxai:")
CIRCUIT_OPEN_SECONDS = 5.0

_client: Any = None
_circuit_open_until = 0.0


def _trip_circuit() -> None:
    global _circuit_open_until
    _circuit_open_until = time.monotonic() + CIRCUIT_OPEN_SECONDS


def _get_client() -> Any:
    global _client
    if aioredis is None or not REDIS_URL:
        return None
    if time.monotonic() < _circuit_open_until:
        return None
    if _client is None:
        try:
            _client = aioredis.from_url(
                REDIS_URL,
                decode_responses=True,
                socket_timeout=2.0,
                socket_connect_timeout=1.5,
                retry_on_timeout=True,
                max_connections=64,
            )
        except Exception:
            _trip_circuit()
            return None
    return _client


def _k(key: str) -> str:
    return f"{KEY_PREFIX}{key}"


def _key_fingerprint(raw_key: str) -> str:
    return hashlib.sha256(raw_key.encode("utf-8")).hexdigest()[:12]


async def get_json(key: str) -> Optional[Any]:
    client = _get_client()
    if client is None:
        return None
    try:
        raw = await client.get(_k(key))
        return json.loads(raw) if raw else None
    except Exception:
        _trip_circuit()
        return None


async def set_json(key: str, value: Any, ttl_seconds: int = 600) -> None:
    client = _get_client()
    if client is None:
        return
    try:
        payload = json.dumps(value)
        await client.set(_k(key), payload, ex=max(1, int(ttl_seconds)))
    except Exception:
        _trip_circuit()


async def get_bytes(key: str) -> Optional[bytes]:
    client = _get_client()
    if client is None:
        return None
    try:
        raw = await client.get(_k(key))
        return base64.b64decode(raw) if raw else None
    except Exception:
        return None


async def set_bytes(key: str, data: bytes, ttl_seconds: int = 86400) -> None:
    client = _get_client()
    if client is None or not data:
        return
    try:
        encoded = base64.b64encode(data).decode("ascii")
        await client.set(_k(key), encoded, ex=max(1, int(ttl_seconds)))
    except Exception:
        pass


async def mark_key_cooldown(provider: str, raw_key: str, cooldown_seconds: float) -> None:
    client = _get_client()
    if client is None:
        return
    try:
        ttl_ms = max(1000, int(cooldown_seconds * 1000))
        await client.set(_k(f"ai:cooldown:{provider}:{_key_fingerprint(raw_key)}"), "1", px=ttl_ms)
    except Exception:
        _trip_circuit()


async def filter_ready_keys_redis(provider: str, keys: List[str]) -> Optional[List[str]]:
    """Return subset of keys not in Redis cooldown via a single MGET; returns None if Redis is bypassed."""
    if not keys:
        return []
    client = _get_client()
    if client is None:
        return None
    try:
        redis_keys = [_k(f"ai:cooldown:{provider}:{_key_fingerprint(k)}") for k in keys]
        statuses = await client.mget(redis_keys)
        return [k for k, st in zip(keys, statuses) if st is None]
    except Exception:
        _trip_circuit()
        return None


async def close_redis() -> None:
    global _client
    if _client is not None:
        try:
            await _client.aclose()
        except Exception:
            pass
        _client = None
