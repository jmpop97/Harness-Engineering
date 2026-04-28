from fastapi import APIRouter

router = APIRouter(tags=["health"])


@router.get("/health/check")
def health():
    return {"app": "healthCheck", "ok": True}
