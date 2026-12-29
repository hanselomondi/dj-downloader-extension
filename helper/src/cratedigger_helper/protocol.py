"""Chrome Native Messaging framing: a 32-bit length in native byte order, then UTF-8 JSON.

See https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging
and docs/protocol.md for the messages themselves.
"""

import json
import struct
from typing import Any, BinaryIO

MAX_INCOMING_BYTES = 64 * 1024 * 1024
"""Chrome sends at most 64 MiB to a host."""
MAX_OUTGOING_BYTES = 1024 * 1024
"""Chrome refuses messages over 1 MiB from a host."""

_LENGTH = struct.Struct("=I")  # native byte order, unsigned 32-bit


class ProtocolError(Exception):
    """The byte stream doesn't follow the Native Messaging framing."""


def read_message(stream: BinaryIO) -> dict[str, Any] | None:
    """Read one message. Returns ``None`` when Chrome closes the pipe."""
    header = stream.read(_LENGTH.size)
    if not header:
        return None
    if len(header) < _LENGTH.size:
        msg = "Truncated message header"
        raise ProtocolError(msg)
    (length,) = _LENGTH.unpack(header)
    if length > MAX_INCOMING_BYTES:
        msg = f"Message of {length} bytes exceeds the {MAX_INCOMING_BYTES}-byte limit"
        raise ProtocolError(msg)
    body = stream.read(length)
    if len(body) < length:
        msg = f"Truncated message body: expected {length} bytes, got {len(body)}"
        raise ProtocolError(msg)
    try:
        message = json.loads(body.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        msg = f"Message is not valid UTF-8 JSON: {exc}"
        raise ProtocolError(msg) from exc
    if not isinstance(message, dict):
        msg = "Message must be a JSON object"
        raise ProtocolError(msg)
    return message


def encode_message(message: dict[str, Any]) -> bytes:
    """Frame ``message`` for Chrome. Raises :class:`ProtocolError` if it's too large."""
    body = json.dumps(message, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    if len(body) > MAX_OUTGOING_BYTES:
        msg = f"Reply of {len(body)} bytes exceeds Chrome's {MAX_OUTGOING_BYTES}-byte limit"
        raise ProtocolError(msg)
    return _LENGTH.pack(len(body)) + body
