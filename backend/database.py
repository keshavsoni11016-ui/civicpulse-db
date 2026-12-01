from __future__ import annotations

import os
import shutil
import sys
from pathlib import Path
from sqlalchemy import create_engine
from sqlalchemy.orm import declarative_base, sessionmaker

BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

IS_SERVERLESS = bool(os.environ.get("VERCEL") or os.environ.get("AWS_LAMBDA_FUNCTION_NAME"))
BUNDLED_DB_PATH = BACKEND_DIR / "civicpulse.db"

if IS_SERVERLESS or not os.access(BACKEND_DIR, os.W_OK):
    DB_PATH = Path("/tmp/civicpulse.db")
    if BUNDLED_DB_PATH.exists() and not DB_PATH.exists():
        try:
            shutil.copy2(BUNDLED_DB_PATH, DB_PATH)
        except OSError:
            pass
else:
    DB_PATH = BUNDLED_DB_PATH

DATABASE_URL = f"sqlite:///{DB_PATH}"

engine = create_engine(
    DATABASE_URL,
    connect_args={"check_same_thread": False},
)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
Base = declarative_base()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
