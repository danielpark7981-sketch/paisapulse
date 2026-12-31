from __future__ import annotations

import logging
import re
from dataclasses import dataclass
from fastapi import Header, HTTPException, Request, status
import httpx
import jwt
from jwt import PyJWKClient

from app.config import settings


logger = logging.getLogger("paisapulse.auth")
if not logger.handlers:
    _handler = logging.StreamHandler()
    _handler.setFormatter(logging.Formatter("%(levelname)s [auth] %(message)s"))
    logger.addHandler(_handler)
logger.setLevel(logging.INFO)

SAFE_GUEST_RE = re.compile(r"[^a-zA-Z0-9_-]")
_jwks_clients: dict[str, PyJWKClient] = {}


@dataclass(frozen=True)
class AuthenticatedUser:
    user_id: str
    is_guest: bool
    email: str | None = None


def _get_jwks_client(supabase_url: str) -> PyJWKClient:
    jwks_url = f"{supabase_url.rstrip('/')}/auth/v1/.well-known/jwks.json"
    if jwks_url not in _jwks_clients:
        _jwks_clients[jwks_url] = PyJWKClient(jwks_url, lifespan=300)
    return _jwks_clients[jwks_url]


def _verify_via_supabase_user_api(token: str) -> AuthenticatedUser | None:
    """
    Fallback verification: calls GET {SUPABASE_URL}/auth/v1/user directly
    with Authorization: Bearer <token> and apikey: SUPABASE_ANON_KEY.
    """
    supabase_url = settings.supabase_url.strip().rstrip("/")
    anon_key = (settings.supabase_anon_key or settings.next_public_supabase_anon_key).strip()
    if not supabase_url or not anon_key:
        logger.warning("Auth fallback skipped: SUPABASE_URL or SUPABASE_ANON_KEY is unset.")
        return None

    try:
        resp = httpx.get(
            f"{supabase_url}/auth/v1/user",
            headers={
                "Authorization": f"Bearer {token}",
                "apikey": anon_key,
            },
            timeout=5.0,
        )
        if resp.status_code == 200:
            data = resp.json()
            uid = data.get("id")
            if uid and isinstance(uid, str):
                logger.info("Auth fallback succeeded via /auth/v1/user for user=%s", uid)
                return AuthenticatedUser(
                    user_id=uid,
                    is_guest=False,
                    email=data.get("email"),
                )
        logger.warning(
            "Auth fallback GET /auth/v1/user rejected token: HTTP %d body=%s",
            resp.status_code,
            resp.text[:200],
        )
    except Exception as exc:
        logger.error("Auth fallback GET /auth/v1/user exception: %s: %s", type(exc).__name__, exc)
    return None


def verify_supabase_jwt(token: str, secret: str | None = None) -> AuthenticatedUser:
    """
    Verifies Supabase Auth JWTs supporting:
      1. Modern asymmetric ES256 / RS256 via PyJWKClient ({SUPABASE_URL}/auth/v1/.well-known/jwks.json)
      2. Legacy symmetric HS256 via SUPABASE_JWT_SECRET
      3. Direct fallback via GET {SUPABASE_URL}/auth/v1/user if local decode fails
    Logs the exact exception reason on any failure.
    """
    local_error: Exception | None = None
    try:
        header = jwt.get_unverified_header(token)
        alg = str(header.get("alg", "")).upper()

        if alg in ("ES256", "RS256"):
            supabase_url = settings.supabase_url.strip().rstrip("/")
            if not supabase_url:
                raise ValueError("SUPABASE_URL is required to verify ES256/RS256 JWKS tokens.")
            jwks_client = _get_jwks_client(supabase_url)
            signing_key = jwks_client.get_signing_key_from_jwt(token)
            payload = jwt.decode(
                token,
                signing_key.key,
                algorithms=["ES256", "RS256"],
                audience="authenticated",
            )
        elif alg == "HS256":
            jwt_secret = (secret if secret is not None else settings.supabase_jwt_secret).strip()
            if not jwt_secret or jwt_secret.startswith("<PASTE"):
                raise ValueError("SUPABASE_JWT_SECRET is missing or placeholder.")
            payload = jwt.decode(
                token,
                jwt_secret,
                algorithms=["HS256"],
                audience="authenticated",
            )
        else:
            raise ValueError(f"Unsupported JWT alg header: {alg!r}")

        sub = payload.get("sub")
        if not sub or not isinstance(sub, str):
            raise ValueError("JWT payload missing subject (sub).")
        return AuthenticatedUser(
            user_id=sub,
            is_guest=False,
            email=payload.get("email"),
        )
    except Exception as exc:
        local_error = exc
        logger.warning(
            "Local Supabase JWT verification failed (%s: %s); trying /auth/v1/user fallback.",
            type(exc).__name__,
            exc,
        )

    fallback_user = _verify_via_supabase_user_api(token)
    if fallback_user is not None:
        return fallback_user

    logger.error(
        "Supabase token rejected after local + fallback checks. Local error: %s: %s",
        type(local_error).__name__ if local_error else "Unknown",
        local_error,
    )
    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid or expired Supabase authentication token.",
    )


def get_current_user(
    request: Request,
    authorization: str | None = Header(default=None),
    x_guest_session: str | None = Header(default=None),
) -> AuthenticatedUser:
    """
    Production multi-user dependency:
    - If `Authorization: Bearer <token>` is supplied, ALWAYS verifies the Supabase JWT
      and returns the verified `sub` UUID (never trusts any client-supplied `user_id`).
    - Otherwise runs in isolated ephemeral Guest Sandbox mode scoped to `X-Guest-Session`,
      with zero access to real users' Postgres rows.
    """
    if authorization:
        parts = authorization.strip().split(" ", 1)
        if len(parts) != 2 or parts[0].lower() != "bearer" or not parts[1].strip():
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Malformed Authorization header. Expected 'Bearer <token>'.",
            )
        user = verify_supabase_jwt(parts[1].strip())
        request.state.auth_user_id = user.user_id
        return user

    raw_guest = (x_guest_session or "sandbox_default").strip()
    safe_guest = SAFE_GUEST_RE.sub("_", raw_guest)[:48] or "sandbox_default"
    guest_id = f"guest_{safe_guest}"
    request.state.auth_user_id = guest_id
    return AuthenticatedUser(user_id=guest_id, is_guest=True, email="guest@paisapulse.in")


def rate_limit_key(request: Request) -> str:
    """Per-user slowapi key: uses verified JWT sub or guest session ID (falls back to client IP)."""
    auth = request.headers.get("authorization", "")
    if auth.lower().startswith("bearer "):
        token = auth.split(" ", 1)[1].strip()
        try:
            user = verify_supabase_jwt(token)
            return f"user:{user.user_id}"
        except HTTPException:
            pass
    guest = request.headers.get("x-guest-session")
    if guest:
        return f"guest:{SAFE_GUEST_RE.sub('_', guest)[:48]}"
    client_host = request.client.host if request.client else "unknown"
    return f"ip:{client_host}"
