"""Authentication routes for Google OAuth."""

import logging

import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from backend.auth import create_access_token, get_or_create_user
from backend.database import get_db

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/auth", tags=["auth"])


class GoogleTokenRequest(BaseModel):
    """Frontend sends the Google OAuth credential (ID token) after sign-in."""
    credential: str


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: dict


@router.post("/google", response_model=AuthResponse)
async def google_auth(body: GoogleTokenRequest, db: AsyncSession = Depends(get_db)):
    """Verify Google ID token and return our app's JWT."""
    # Verify the Google ID token
    try:
        async with httpx.AsyncClient() as client:
            resp = await client.get(
                f"https://oauth2.googleapis.com/tokeninfo?id_token={body.credential}"
            )
            if resp.status_code != 200:
                raise HTTPException(status_code=401, detail="Invalid Google token")
            google_info = resp.json()
    except httpx.RequestError:
        raise HTTPException(status_code=502, detail="Could not verify Google token")

    user = await get_or_create_user(
        db=db,
        google_id=google_info["sub"],
        email=google_info["email"],
        name=google_info.get("name", google_info["email"]),
        picture=google_info.get("picture"),
    )

    token = create_access_token(user.id)

    return AuthResponse(
        access_token=token,
        user={
            "id": user.id,
            "email": user.email,
            "name": user.name,
            "picture": user.picture,
        },
    )
