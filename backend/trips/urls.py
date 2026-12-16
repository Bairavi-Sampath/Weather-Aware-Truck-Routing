from django.urls import path

from .views import directions, geocode, health, routes

urlpatterns = [
    path("health/", health, name="health"),
    path("geocode", geocode, name="geocode"),
    path("geocode/", geocode),
    path("directions/", directions, name="directions"),
    path("directions", directions),
    path("routes/", routes, name="routes"),
    path("routes", routes),
]
