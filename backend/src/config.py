"""Settings read from backend/.env; real environment variables take precedence."""

import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

ENV_FILE = Path(__file__).resolve().parent.parent / ".env"


def _env_int(name: str, default: int) -> int:
    value = os.getenv(name)
    if value is None:
        return default
    try:
        return int(value)
    except ValueError:
        raise ValueError(f"{name} must be an integer, got {value!r}") from None


@dataclass(frozen=True)
class Config:
    ib_host: str = "127.0.0.1"
    # Not trade-kit's (1), so both can be connected at once
    ib_client_id: int = 11
    api_port: int = 8000
    log_level: str = "INFO"

    @classmethod
    def from_env(cls) -> "Config":
        load_dotenv(ENV_FILE)
        return cls(
            ib_host=os.getenv("IB_HOST", cls.ib_host),
            ib_client_id=_env_int("IB_CLIENT_ID", cls.ib_client_id),
            api_port=_env_int("API_PORT", cls.api_port),
            log_level=os.getenv("LOG_LEVEL", cls.log_level).upper(),
        )
