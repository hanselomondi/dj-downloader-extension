"""CrateDigger helper: the local half of the CrateDigger Chrome extension."""

from importlib.metadata import version

__version__ = version("cratedigger-helper")

PROTOCOL_VERSION = "1.0"
"""Message protocol version shared with the extension (see docs/protocol.md)."""
