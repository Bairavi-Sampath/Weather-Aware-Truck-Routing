import os
from pathlib import Path

from django.core.exceptions import ImproperlyConfigured
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")


def env_bool(name: str, default: bool = False) -> bool:
    value = os.getenv(name)
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def env_list(name: str, default: str = "") -> list[str]:
    value = os.getenv(name, default)
    return [item.strip() for item in value.split(",") if item.strip()]


DEBUG = env_bool("DJANGO_DEBUG", False)

SECRET_KEY = os.getenv("DJANGO_SECRET_KEY", "").strip()
if not SECRET_KEY:
    if DEBUG:
        SECRET_KEY = "unsafe-local-development-key"
    else:
        raise ImproperlyConfigured(
            "DJANGO_SECRET_KEY is required when DJANGO_DEBUG is disabled."
        )
if not DEBUG and SECRET_KEY == "unsafe-local-development-key":
    raise ImproperlyConfigured(
        "The local development DJANGO_SECRET_KEY cannot be used in production."
    )

ALLOWED_HOSTS = env_list("DJANGO_ALLOWED_HOSTS", "127.0.0.1,localhost")
render_hostname = os.getenv("RENDER_EXTERNAL_HOSTNAME", "").strip()
if render_hostname and render_hostname not in ALLOWED_HOSTS:
    ALLOWED_HOSTS.append(render_hostname)

INSTALLED_APPS = [
    "corsheaders",
    "trips",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    # Compress large JSON plan responses (about 800 KB uncompressed).
    "django.middleware.gzip.GZipMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"
TEMPLATES: list[dict] = []
WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"

# The assessment has no database-backed features.
DATABASES: dict = {}

LANGUAGE_CODE = "en-us"
TIME_ZONE = "UTC"
USE_I18N = True
USE_TZ = True
STATIC_URL = "static/"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

ORS_API_KEY = os.getenv("ORS_API_KEY", "").strip()
ORS_BASE_URL = (
    os.getenv("ORS_BASE_URL", "https://api.heigit.org").strip().rstrip("/")
)
ORS_TIMEOUT_SECONDS = float(os.getenv("ORS_TIMEOUT_SECONDS", "15"))
ORS_MAX_ATTEMPTS = int(os.getenv("ORS_MAX_ATTEMPTS", "3"))
# Independent candidate directions are fetched in small parallel batches while
# staying within the 14-call per-request budget.
ORS_MAX_CONCURRENCY = max(1, int(os.getenv("ORS_MAX_CONCURRENCY", "2")))

# Route results are cached in-process to protect the free ORS quota. Render may
# run more than one worker, so this is a best-effort cache rather than a store.
CACHES = {
    "default": {
        "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
        "LOCATION": "weatherroute-routes",
    }
}
ROUTE_CACHE_TTL_SECONDS = int(os.getenv("ROUTE_CACHE_TTL_SECONDS", "3600"))

# Open-Meteo is free and requires no API key. Hosted deployments can point
# WEATHER_BASE_URL at a proxy (for example a Cloudflare Worker) and set
# WEATHER_PROXY_TOKEN to send it as the X-Proxy-Token header. Leave the token
# empty locally to call Open-Meteo directly. Hourly weather results are cached
# for 30 minutes in-process, best-effort across workers.
WEATHER_BASE_URL = (
    os.getenv("WEATHER_BASE_URL", "https://api.open-meteo.com/v1/forecast")
    .strip()
    .rstrip("/")
)
WEATHER_PROXY_TOKEN = os.getenv("WEATHER_PROXY_TOKEN", "").strip()
WEATHER_TIMEOUT_SECONDS = float(os.getenv("WEATHER_TIMEOUT_SECONDS", "15"))
WEATHER_MAX_ATTEMPTS = int(os.getenv("WEATHER_MAX_ATTEMPTS", "3"))
WEATHER_CACHE_TTL_SECONDS = int(os.getenv("WEATHER_CACHE_TTL_SECONDS", "1800"))
# Open-Meteo forecast URL length stays reasonable when coordinates are batched.
WEATHER_MAX_COORDINATES_PER_REQUEST = int(
    os.getenv("WEATHER_MAX_COORDINATES_PER_REQUEST", "50")
)
WEATHER_DEFAULT_FORECAST_HOURS = int(
    os.getenv("WEATHER_DEFAULT_FORECAST_HOURS", "48")
)
# Per-point weather cache keys round coordinates to ~1 km and only retry a
# per-minute Open-Meteo limit when Retry-After fits in a short wait budget.
WEATHER_COORDINATE_DECIMALS = max(
    0, int(os.getenv("WEATHER_COORDINATE_DECIMALS", "2"))
)
WEATHER_MAX_RETRY_WAIT_SECONDS = float(
    os.getenv("WEATHER_MAX_RETRY_WAIT_SECONDS", "15")
)
WEATHER_REUSE_RADIUS_MILES = float(
    os.getenv("WEATHER_REUSE_RADIUS_MILES", "5")
)
# Current-location conditions refresh more often than route forecasts.
WEATHER_CURRENT_CACHE_TTL_SECONDS = int(
    os.getenv("WEATHER_CURRENT_CACHE_TTL_SECONDS", "600")
)

CORS_ALLOWED_ORIGINS = env_list(
    "CORS_ALLOWED_ORIGINS",
    "http://localhost:5173,http://127.0.0.1:5173",
)
CORS_ALLOWED_ORIGIN_REGEXES = env_list("CORS_ALLOWED_ORIGIN_REGEXES", "")
CORS_ALLOW_CREDENTIALS = False

CSRF_TRUSTED_ORIGINS = env_list("CSRF_TRUSTED_ORIGINS", "")

# Render terminates TLS and forwards the original scheme.
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
USE_X_FORWARDED_HOST = True
SECURE_SSL_REDIRECT = env_bool("DJANGO_SECURE_SSL_REDIRECT", False)
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = "strict-origin-when-cross-origin"
X_FRAME_OPTIONS = "DENY"
SESSION_COOKIE_SECURE = not DEBUG
CSRF_COOKIE_SECURE = not DEBUG
SECURE_HSTS_SECONDS = int(
    os.getenv("DJANGO_HSTS_SECONDS", "31536000" if not DEBUG else "0")
)
SECURE_HSTS_INCLUDE_SUBDOMAINS = not DEBUG
SECURE_HSTS_PRELOAD = not DEBUG

LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "handlers": {
        "console": {
            "class": "logging.StreamHandler",
        },
    },
    "root": {
        "handlers": ["console"],
        "level": os.getenv("DJANGO_LOG_LEVEL", "INFO"),
    },
}
