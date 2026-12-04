from django.http import JsonResponse
from django.views.decorators.http import require_GET

from home.preregistration import build_payload


@require_GET
def preregistration_data(request):
    """JSON для карты предрегистрации на главной (опрос раз в минуту)."""
    force = request.GET.get("fresh") == "1"
    payload = build_payload(force=force)
    response = JsonResponse(payload, json_dumps_params={"ensure_ascii": False})
    response["Cache-Control"] = "no-store"
    return response
