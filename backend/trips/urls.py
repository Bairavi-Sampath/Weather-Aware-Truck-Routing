from django.urls import path

from .views import current_weather, directions, geocode, health, routes, trip_plan

urlpatterns = [
    path("health/", health, name="health"),
    path("geocode", geocode, name="geocode"),
    path("geocode/", geocode),
    path("directions/", directions, name="directions"),
    path("directions", directions),
    path("routes/", routes, name="routes"),
    path("routes", routes),
    path("trips/plan/", trip_plan, name="trip_plan"),
    path("trips/plan", trip_plan),
    path("weather/current/", current_weather, name="current_weather"),
    path("weather/current", current_weather),
]
