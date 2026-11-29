from typing import Annotated

from fastapi import APIRouter, Depends, status
from fastapi.security import OAuth2PasswordRequestForm

from app.core.deps import CurrentUser, DbSession
from app.core.security import create_access_token
from app.schemas.auth import LoginIn, RegisterIn, TokenOut, UserOut
from app.services import auth_service

router = APIRouter(prefix="/auth", tags=["Authentication"])


@router.post("/register", response_model=TokenOut, status_code=status.HTTP_201_CREATED)
def register(data: RegisterIn, db: DbSession):
    user = auth_service.register_user(db, data)
    return {"access_token": create_access_token(user.id), "token_type": "bearer", "user": user}


@router.post("/login", response_model=TokenOut)
def login(data: LoginIn, db: DbSession):
    user = auth_service.authenticate(db, data.email, data.password)
    return {"access_token": create_access_token(user.id), "token_type": "bearer", "user": user}


@router.post("/token", include_in_schema=True, summary="Login for the Swagger 'Authorize' button")
def login_form(form: Annotated[OAuth2PasswordRequestForm, Depends()], db: DbSession):
    """Same as /login but takes form fields (username = your email). Lets you click 'Authorize' in /docs."""
    user = auth_service.authenticate(db, form.username, form.password)
    return {"access_token": create_access_token(user.id), "token_type": "bearer"}


@router.get("/me", response_model=UserOut)
def me(user: CurrentUser):
    return user
