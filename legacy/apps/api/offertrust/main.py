from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.requests import Request

from . import auth, companies, config, offers, transparency
from .db import Base, engine


@asynccontextmanager
async def lifespan(_):
    config.validate()
    if config.DEMO and engine.dialect.name == "sqlite":
        Base.metadata.create_all(engine)
    yield


app = FastAPI(title="OfferTrust API", version="0.1.0", lifespan=lifespan)
app.include_router(auth.router)
app.include_router(companies.router)
app.include_router(offers.router)
app.include_router(transparency.router)


@app.middleware("http")
async def headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["X-Frame-Options"] = "DENY"
    if config.PUBLIC_URL.startswith("https://"):
        response.headers["Strict-Transport-Security"] = "max-age=31536000"
    return response


@app.get("/health")
def health():
    return {"status": "ok"}
