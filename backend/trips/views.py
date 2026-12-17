import json
import math

from django.conf import settings
from django.http import JsonResponse
from django.utils import timezone
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_GET, require_POST

from .services.current_weather import serialize_current_weather
from .services.ors import OrsClient, OrsError, OrsInputError, parse_lat_lon
from .services.plan import plan_trip
from .services.plan_sampling import PlanInputError
from .services.route_generator import generate_routes
from .services.weather import (
    WeatherError,
    WeatherInputError,
    weather_client_from_settings,
)


def get_ors_client() -> OrsClient:
    return OrsClient(
        settings.ORS_API_KEY,
        base_url=settings.ORS_BASE_URL,
        timeout=settings.ORS_TIMEOUT_SECONDS,
        max_attempts=settings.ORS_MAX_ATTEMPTS,
    )


def _error_response(
    error: OrsError | WeatherError | PlanInputError,
) -> JsonResponse:
    response = JsonResponse(
        {
            "error": {
                "code": error.code,
                "message": error.message,
            }
        },
        status=error.http_status,
    )
    retry_after = getattr(error, "retry_after", None)
    if retry_after is not None:
        response["Retry-After"] = str(retry_after)
    return response


@require_GET
def health(request):
    return JsonResponse(
        {
            "status": "ok",
            "service": "weatherroute-api",
            "time": timezone.now().isoformat(),
        }
    )


def _parse_coordinate(
    raw_value: str | None,
    *,
    field: str,
    minimum: float,
    maximum: float,
) -> float:
    if raw_value is None or not raw_value.strip():
        raise WeatherInputError(f"Query parameter {field} is required.")
    try:
        value = float(raw_value)
    except (TypeError, ValueError) as exc:
        raise WeatherInputError(
            f"Query parameter {field} must be a number."
        ) from exc
    if not math.isfinite(value) or not minimum <= value <= maximum:
        raise WeatherInputError(
            f"Query parameter {field} must be between {minimum:g} and {maximum:g}."
        )
    return value


@require_GET
def current_weather(request):
    try:
        latitude = _parse_coordinate(
            request.GET.get("latitude"),
            field="latitude",
            minimum=-90,
            maximum=90,
        )
        longitude = _parse_coordinate(
            request.GET.get("longitude"),
            field="longitude",
            minimum=-180,
            maximum=180,
        )
        current = weather_client_from_settings().fetch_current(latitude, longitude)
    except WeatherError as error:
        return _error_response(error)

    return JsonResponse(
        serialize_current_weather(
            current,
            fetched_at=timezone.now().isoformat(),
        )
    )


@require_GET
def geocode(request):
    query = (request.GET.get("q") or "").strip()
    if not query:
        return _error_response(OrsInputError("Query parameter q is required."))
    if len(query) > 200:
        return _error_response(
            OrsInputError("Query parameter q must be 200 characters or fewer.")
        )

    raw_limit = request.GET.get("limit", "5")
    try:
        limit = int(raw_limit)
    except (TypeError, ValueError):
        return _error_response(
            OrsInputError("Query parameter limit must be a whole number.")
        )
    if not 1 <= limit <= 10:
        return _error_response(
            OrsInputError("Query parameter limit must be between 1 and 10.")
        )

    try:
        results = get_ors_client().geocode(query, limit=limit)
    except OrsError as error:
        return _error_response(error)

    return JsonResponse({"query": query, "results": results})


@csrf_exempt
@require_POST
def directions(request):
    try:
        payload = json.loads(request.body)
    except (TypeError, ValueError, UnicodeDecodeError):
        return JsonResponse(
            {
                "error": {
                    "code": "invalid_json",
                    "message": "Request body must be valid JSON.",
                }
            },
            status=400,
        )

    if not isinstance(payload, dict):
        return _error_response(
            OrsInputError("Request body must be a JSON object.")
        )

    try:
        origin = parse_lat_lon(payload.get("origin"), "origin")
        destination = parse_lat_lon(payload.get("destination"), "destination")
        route = get_ors_client().directions(
            origin,
            destination,
            payload.get("load_lbs"),
        )
    except OrsError as error:
        return _error_response(error)

    return JsonResponse({"route": route})


@csrf_exempt
@require_POST
def routes(request):
    try:
        payload = json.loads(request.body)
    except (TypeError, ValueError, UnicodeDecodeError):
        return JsonResponse(
            {
                "error": {
                    "code": "invalid_json",
                    "message": "Request body must be valid JSON.",
                }
            },
            status=400,
        )

    if not isinstance(payload, dict):
        return _error_response(
            OrsInputError("Request body must be a JSON object.")
        )

    try:
        origin = parse_lat_lon(payload.get("origin"), "origin")
        destination = parse_lat_lon(payload.get("destination"), "destination")
        result = generate_routes(
            origin,
            destination,
            payload.get("load_lbs"),
        )
    except OrsError as error:
        return _error_response(error)

    return JsonResponse(result)


@csrf_exempt
@require_POST
def trip_plan(request):
    try:
        payload = json.loads(request.body)
    except (TypeError, ValueError, UnicodeDecodeError):
        return JsonResponse(
            {
                "error": {
                    "code": "invalid_json",
                    "message": "Request body must be valid JSON.",
                }
            },
            status=400,
        )

    if not isinstance(payload, dict):
        return _error_response(
            OrsInputError("Request body must be a JSON object.")
        )

    interval = payload.get("interval_miles")
    if interval is None and "interval" in payload:
        interval = payload.get("interval")

    try:
        result = plan_trip(
            payload.get("origin"),
            payload.get("destination"),
            payload.get("departure"),
            payload.get("load_lbs"),
            interval,
            ors_client_factory=get_ors_client,
        )
    except (OrsError, WeatherError, PlanInputError) as error:
        return _error_response(error)

    # Compact JSON keeps the response's self-reported byte size exact.
    return JsonResponse(result, json_dumps_params={"separators": (",", ":")})
