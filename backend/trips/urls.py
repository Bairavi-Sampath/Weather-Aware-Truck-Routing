from django.urls import path

from .views import directions, geocode, health

urlpatterns = [
    path("health/", health, name="health"),
    path("geocode", geocode, name="geocode"),
    path("geocode/", geocode),
    path("directions/", directions, name="directions"),
    path("directions", directions),
]
