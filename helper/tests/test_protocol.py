import io
import struct

import pytest

from cratedigger_helper.protocol import (
    MAX_INCOMING_BYTES,
    MAX_OUTGOING_BYTES,
    ProtocolError,
    encode_message,
    read_message,
)


def frame(body: bytes) -> bytes:
    return struct.pack("=I", len(body)) + body


def test_round_trip_preserves_unicode() -> None:
    message = {"type": "ping", "requestId": "1", "title": "Beyoncé — Ünïcödé"}
    assert read_message(io.BytesIO(encode_message(message))) == message


def test_reads_consecutive_messages_then_eof() -> None:
    stream = io.BytesIO(encode_message({"n": 1}) + encode_message({"n": 2}))
    assert read_message(stream) == {"n": 1}
    assert read_message(stream) == {"n": 2}
    assert read_message(stream) is None


def test_encodes_with_native_length_prefix() -> None:
    encoded = encode_message({"a": 1})
    assert encoded == struct.pack("=I", len(b'{"a":1}')) + b'{"a":1}'


@pytest.mark.parametrize(
    ("data", "match"),
    [
        (b"\x01\x00", "header"),
        (struct.pack("=I", 10) + b"{}", "body"),
        (struct.pack("=I", MAX_INCOMING_BYTES + 1), "limit"),
        (frame(b"\xff\xfe"), "UTF-8 JSON"),
        (frame(b"{not json"), "UTF-8 JSON"),
        (frame(b"[1, 2]"), "JSON object"),
    ],
)
def test_rejects_malformed_input(data: bytes, match: str) -> None:
    with pytest.raises(ProtocolError, match=match):
        read_message(io.BytesIO(data))


def test_refuses_replies_chrome_would_reject() -> None:
    with pytest.raises(ProtocolError, match="limit"):
        encode_message({"blob": "x" * MAX_OUTGOING_BYTES})
