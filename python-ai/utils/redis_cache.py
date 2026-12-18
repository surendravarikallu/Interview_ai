"""
Fail-open async Redis cache & rate-limit key cooldown coordinator for Skillnox Python AI.
Enables both :8060 primary and :8061 standby processes to share cloud LLM cooldowns and eval caches.
"""

import os
import json
import time
import base64
import hashlib
import asyncio
from typing import Any, Dict, List, Optional

try:
    import redis.asyncio as aioredis
except Exception:
    aioredis = None  # type: ignore

REDIS_URL = os.environ.get("REDIS_URL", "redis://127.0.0.1:6382")
KEY_PREFIX = os.environ.get("REDIS_KEY_PREFIX", "skillnoxai:")
CIRCUIT_OPEN_SECONDS = 5.0

_clients_by_loop: Dict[int, Any] = {}
_bin_clients_by_loop: Dict[int, Any] = {}
_circuit_open_until = 0.0


def _trip_circuit() -> None:
    global _circuit_open_until
    _circuit_open_until = time.monotonic() + CIRCUIT_OPEN_SECONDS


def _loop_id() -> int:
    try:
        return id(asyncio.get_running_loop())
    except RuntimeError:
        return 0


def _get_client() -> Any:
    if aioredis is None or not REDIS_URL:
        return None
    if time.monotonic() < _circuit_open_until:
        return None
    lid = _loop_id()
    client = _clients_by_loop.get(lid)
    if client is None:
        try:
            client = aioredis.from_url(
                REDIS_URL,
                decode_responses=True,
                socket_timeout=2.0,
                socket_connect_timeout=1.5,
                retry_on_timeout=True,
                health_check_interval=30,
                max_connections=64,
            )
            _clients_by_loop[lid] = client
        except Exception:
            _trip_circuit()
            return None
    return client


def _get_binary_client() -> Any:
    if aioredis is None or not REDIS_URL:
        return None
    if time.monotonic() < _circuit_open_until:
        return None
    lid = _loop_id()
    client = _bin_clients_by_loop.get(lid)
    if client is None:
        try:
            client = aioredis.from_url(
                REDIS_URL,
                decode_responses=False,
                socket_timeout=2.5,
                socket_connect_timeout=1.5,
                retry_on_timeout=True,
                health_check_interval=30,
                max_connections=32,
            )
            _bin_clients_by_loop[lid] = client
        except Exception:
            _trip_circuit()
            return None
    return client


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
    """Read raw binary audio/asset bytes (falls back to base64 decode for legacy entries)."""
    client = _get_binary_client()
    if client is None:
        return None
    try:
        raw = await client.get(_k(key))
        if not raw:
            return None
        # Binary MP3/audio starts with ID3 or MPEG sync bytes; legacy entries were ASCII base64
        if isinstance(raw, (bytes, bytearray)):
            if raw[:3] == b"ID3" or (len(raw) >= 2 and raw[0] == 0xFF and (raw[1] & 0xE0) == 0xE0):
                return bytes(raw)
            try:
                decoded = base64.b64decode(raw, validate=True)
                if decoded[:3] == b"ID3" or (len(decoded) >= 2 and decoded[0] == 0xFF and (decoded[1] & 0xE0) == 0xE0):
                    return decoded
            except Exception:
                pass
            return bytes(raw)
        return None
    except Exception:
        _trip_circuit()
        return None


async def set_bytes(key: str, data: bytes, ttl_seconds: int = 86400) -> None:
    """Store raw binary bytes directly without +33% base64 expansion."""
    client = _get_binary_client()
    if client is None or not data:
        return
    try:
        await client.set(_k(key), data, ex=max(1, int(ttl_seconds)))
    except Exception:
        _trip_circuit()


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
    for mapping in (_clients_by_loop, _bin_clients_by_loop):
        for client in list(mapping.values()):
            try:
                await client.aclose()
            except Exception:
                pass
        mapping.clear()
