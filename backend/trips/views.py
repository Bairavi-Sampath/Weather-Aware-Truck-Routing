import json

from django.conf import settings
from django.http import JsonResponse
from django.utils import timezone
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_GET, require_POST

from .services.ors import OrsClient, OrsError, OrsInputError, parse_lat_lon
from .services.route_generator import generate_routes


def get_ors_client() -> OrsClient:
    return OrsClient(
        settings.ORS_API_KEY,
        base_url=settings.ORS_BASE_URL,
        timeout=settings.ORS_TIMEOUT_SECONDS,
        max_attempts=settings.ORS_MAX_ATTEMPTS,
    )


def _error_response(error: OrsError) -> JsonResponse:
    response = JsonResponse(
        {
            "error": {
                "code": error.code,
                "message": error.message,
            }
        },
        status=error.http_status,
    )
    if error.retry_after is not None:
        response["Retry-After"] = str(error.retry_after)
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
