from __future__ import annotations

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.testclient import TestClient

from app.config import REPO_ROOT
from app.main import app, build_allowed_origins, parse_cors_origins


def test_cors_origins_env_parsing_and_preflight() -> None:
    env_cors = "http://localhost:3000, https://paisapulse.vercel.app/ "
    origins = parse_cors_origins(env_cors)
    assert origins == ["http://localhost:3000", "https://paisapulse.vercel.app"]

    # JSON array input & wildcard stripping
    json_origins = parse_cors_origins('["https://custom.example.com/", "*"]')
    assert json_origins == ["https://custom.example.com"]
    assert "*" not in build_allowed_origins("*")
    assert "https://paisapulse-one.vercel.app" in build_allowed_origins("")
    assert "http://localhost:3000" in build_allowed_origins("")

    # Live app allows production Vercel domain and preview *.vercel.app subdomains
    live_client = TestClient(app)
    for origin in ("https://paisapulse-one.vercel.app", "https://paisapulse-git-preview.vercel.app"):
        pf = live_client.options(
            "/api/health",
            headers={"Origin": origin, "Access-Control-Request-Method": "POST"},
        )
        assert pf.status_code == 200
        assert pf.headers.get("access-control-allow-origin") == origin
        assert pf.headers.get("access-control-allow-credentials") == "true"

    test_app = FastAPI()
    test_app.add_middleware(
        CORSMiddleware,
        allow_origins=origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @test_app.get("/api/health")
    def _h() -> dict[str, str]:
        return {"status": "ok"}

    c = TestClient(test_app)
    ok_preflight = c.options(
        "/api/health",
        headers={
            "Origin": "https://paisapulse.vercel.app",
            "Access-Control-Request-Method": "POST",
        },
    )
    assert ok_preflight.status_code == 200
    assert ok_preflight.headers.get("access-control-allow-origin") == "https://paisapulse.vercel.app"

    blocked_preflight = c.options(
        "/api/health",
        headers={
            "Origin": "https://evil-attacker.example.com",
            "Access-Control-Request-Method": "POST",
        },
    )
    assert "access-control-allow-origin" not in blocked_preflight.headers


def test_dockerfile_and_gitignore_deployment_invariants() -> None:
    dockerfile = (REPO_ROOT / "backend" / "Dockerfile").read_text(encoding="utf-8")
    assert "COPY db /app/db" in dockerfile
    assert "COPY analytics /app/analytics" in dockerfile
    assert "COPY backend/app /app/backend/app" in dockerfile
    assert "${PORT:-7860}" in dockerfile

    render_yaml = (REPO_ROOT / "render.yaml").read_text(encoding="utf-8")
    assert "healthCheckPath: /health" in render_yaml
    assert "plan: free" in render_yaml

    gitignore = (REPO_ROOT / ".gitignore").read_text(encoding="utf-8")
    assert ".env" in gitignore
    assert ".env.local" in gitignore
    assert "*.db" in gitignore
    assert "*.duckdb" in gitignore
    assert "__pycache__/" in gitignore
    assert "node_modules/" in gitignore

    assert "frontend/.env.local" in gitignore
    assert "backend/.env" in gitignore

    # Verify Supabase RLS schema file exists with all 6 tables + RLS enabled
    rls_sql = (REPO_ROOT / "db" / "supabase_rls.sql").read_text(encoding="utf-8")
    for tbl in ("users", "statement_uploads", "transactions", "autopay_alerts", "upi_disputes", "product_events"):
        assert f"ENABLE ROW LEVEL SECURITY" in rls_sql
        assert f"public.{tbl}" in rls_sql


def test_dockerfile_staged_directory_boots_with_cors_origins_env() -> None:
    import os
    import shutil
    import subprocess
    import sys
    import tempfile

    tmp = REPO_ROOT.parent / f"_docker_stage_check_{os.getpid()}"
    if tmp.exists():
        shutil.rmtree(tmp, ignore_errors=True)
    tmp = tempfile.mkdtemp(prefix="paisapulse_docker_stage_")
    try:
        from pathlib import Path

        stage = Path(tmp)
        shutil.copytree(REPO_ROOT / "db", stage / "db")
        shutil.copytree(REPO_ROOT / "analytics", stage / "analytics")
        (stage / "backend").mkdir()
        shutil.copytree(REPO_ROOT / "backend" / "app", stage / "backend" / "app")

        env = {**os.environ, "CORS_ORIGINS": "https://paisapulse.vercel.app,https://preview-paisapulse.vercel.app"}
        code = (
            "from fastapi.testclient import TestClient\n"
            "from app.main import app\n"
            "c = TestClient(app)\n"
            "r = c.options('/api/health', headers={'Origin': 'https://paisapulse.vercel.app', 'Access-Control-Request-Method': 'POST'})\n"
            "assert r.status_code == 200\n"
            "assert r.headers.get('access-control-allow-origin') == 'https://paisapulse.vercel.app'\n"
            "r_bad = c.options('/api/health', headers={'Origin': 'https://unauthorized.site', 'Access-Control-Request-Method': 'POST'})\n"
            "assert 'access-control-allow-origin' not in r_bad.headers\n"
            "s = c.post('/api/ledger/synthetic', json={'user_id': 'docker_stage_user'})\n"
            "assert s.status_code == 200 and s.json()['rows_loaded'] >= 85\n"
            "print('STAGE_BOOT_OK')\n"
        )
        out = subprocess.check_output(
            [sys.executable, "-c", code],
            cwd=str(stage / "backend"),
            env=env,
        ).decode("utf-8")
        assert "STAGE_BOOT_OK" in out
    finally:
        shutil.rmtree(tmp, ignore_errors=True)

