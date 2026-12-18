
import os
import json

os.environ["OAUTHLIB_INSECURE_TRANSPORT"] = "1"

from cryptography.fernet import Fernet
from google_auth_oauthlib.flow import Flow

SCOPES = [
    "https://www.googleapis.com/auth/gmail.readonly",
    "https://www.googleapis.com/auth/gmail.send",
    "https://www.googleapis.com/auth/calendar.events",
]


def get_google_flow():
    client_id = os.getenv("GOOGLE_CLIENT_ID")
    client_secret = os.getenv("GOOGLE_CLIENT_SECRET")
    redirect_uri = os.getenv("GOOGLE_REDIRECT_URI")

    if not all([client_id, client_secret, redirect_uri]):
        raise ValueError("Google OAuth settings are missing from .env")

    client_config = {
        "web": {
            "client_id": client_id,
            "client_secret": client_secret,
            "auth_uri": "https://accounts.google.com/o/oauth2/auth",
            "token_uri": "https://oauth2.googleapis.com/token",
            "redirect_uris": [redirect_uri],
        }
    }

    flow = Flow.from_client_config(
        client_config,
        scopes=SCOPES,
        redirect_uri=redirect_uri
    )

    return flow


def encrypt_token(token_data):
    key = os.getenv("GOOGLE_TOKEN_ENCRYPTION_KEY")
    if not key:
        raise ValueError("Token encryption key is missing.")

    cipher = Fernet(key.encode())
    return cipher.encrypt(token_data.encode()).decode()


def decrypt_token(encrypted_token):
    key = os.getenv("GOOGLE_TOKEN_ENCRYPTION_KEY")
    if not key:
        raise ValueError("Token encryption key is missing.")

    cipher = Fernet(key.encode())
    return cipher.decrypt(encrypted_token.encode()).decode()


def save_credentials(credentials):
    return encrypt_token(credentials.to_json())


def load_credentials(encrypted_token):
    from google.oauth2.credentials import Credentials

    token_json = decrypt_token(encrypted_token)
    return Credentials.from_authorized_user_info(
        json.loads(token_json), SCOPES
    )
