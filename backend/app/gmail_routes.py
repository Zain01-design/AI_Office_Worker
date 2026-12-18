
import os
import base64
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from email.utils import parseaddr

from fastapi import APIRouter, Depends, HTTPException, Request, Query
from fastapi.responses import HTMLResponse
from jose import jwt, JWTError
from sqlalchemy import select
from sqlalchemy.orm import Session
from pydantic import BaseModel
from groq import Groq

from googleapiclient.discovery import build
from google.auth.transport.requests import Request as GoogleRequest

from .database import get_db
from . import models
from .security import current_user, SECRET_KEY, ALGORITHM
from .google_auth import (
    get_google_flow,
    save_credentials,
    load_credentials
)

router = APIRouter(prefix="/auth/google", tags=["Gmail"])

PENDING_CODE_VERIFIERS = {}


class ReplyRequest(BaseModel):
    email_id: str


class SendReplyRequest(BaseModel):
    email_id: str
    reply_body: str


def get_connection(db, user):
    connection = db.scalar(
        select(models.GmailConnection).where(
            models.GmailConnection.owner_id == user.id
        )
    )

    if not connection:
        raise HTTPException(404, "Please connect your Gmail first.")

    try:
        credentials = load_credentials(connection.token_data)

        if credentials.expired and credentials.refresh_token:
            credentials.refresh(GoogleRequest())
            connection.token_data = save_credentials(credentials)
            db.commit()

        if not credentials.valid:
            raise HTTPException(
                401,
                "Gmail authorization expired. Please connect Gmail again."
            )

        return build(
            "gmail",
            "v1",
            credentials=credentials,
            cache_discovery=False
        )

    except HTTPException:
        raise
    except Exception as e:
        print("GMAIL CREDENTIAL ERROR:", repr(e))
        raise HTTPException(
            401,
            "Could not access Gmail. Please reconnect your account."
        )


def decode_email_body(payload):
    body = ""

    if payload.get("body", {}).get("data"):
        try:
            body = base64.urlsafe_b64decode(
                payload["body"]["data"]
            ).decode("utf-8", errors="replace")
        except Exception:
            body = ""

    if not body:
        for part in payload.get("parts", []):
            body = decode_email_body(part)
            if body:
                break

    return body


@router.get("/connect")
def connect_gmail(user: models.User = Depends(current_user)):
    try:
        flow = get_google_flow()

        state = jwt.encode(
            {
                "sub": str(user.id),
                "exp": datetime.now(timezone.utc) + timedelta(minutes=10)
            },
            SECRET_KEY,
            algorithm=ALGORITHM
        )

        authorization_url, _ = flow.authorization_url(
            access_type="offline",
            include_granted_scopes="true",
            prompt="consent",
            state=state
        )

        PENDING_CODE_VERIFIERS[state] = flow.code_verifier

        return {"authorization_url": authorization_url}

    except Exception as e:
        print("GMAIL START ERROR:", repr(e))
        raise HTTPException(
            500,
            "Could not start Google authorization. Check backend terminal."
        )


@router.get("/callback", response_class=HTMLResponse)
def google_callback(
    request: Request,
    code: str,
    state: str,
    db: Session = Depends(get_db)
):
    try:
        payload = jwt.decode(
            state,
            SECRET_KEY,
            algorithms=[ALGORITHM]
        )

        user_id = int(payload["sub"])
        user = db.get(models.User, user_id)

        if not user:
            raise HTTPException(401, "User account not found.")

        code_verifier = PENDING_CODE_VERIFIERS.pop(state, None)

        if not code_verifier:
            raise HTTPException(
                400,
                "Code verifier not found. Please connect Gmail again."
            )

        flow = get_google_flow()
        flow.code_verifier = code_verifier

        flow.fetch_token(
            authorization_response=str(request.url)
        )

        credentials = flow.credentials

        gmail_service = build(
            "gmail",
            "v1",
            credentials=credentials,
            cache_discovery=False
        )

        profile = gmail_service.users().getProfile(
            userId="me"
        ).execute()

        gmail_email = profile["emailAddress"]
        encrypted_token = save_credentials(credentials)

        connection = db.scalar(
            select(models.GmailConnection).where(
                models.GmailConnection.owner_id == user_id
            )
        )

        if connection:
            connection.email = gmail_email
            connection.token_data = encrypted_token
        else:
            connection = models.GmailConnection(
                email=gmail_email,
                token_data=encrypted_token,
                owner_id=user_id
            )
            db.add(connection)

        db.commit()

        return """
        <h2>Google account connected successfully!</h2>
        <p>You can close this page and return to AI Office Worker.</p>
        """

    except JWTError:
        raise HTTPException(
            400,
            "Invalid or expired authorization state."
        )

    except HTTPException:
        raise

    except Exception as e:
        db.rollback()
        print("GOOGLE CALLBACK ERROR:", repr(e))
        raise HTTPException(
            400,
            "Google connection failed. Check backend terminal."
        )


@router.get("/status")
def gmail_status(
    db: Session = Depends(get_db),
    user: models.User = Depends(current_user)
):
    connection = db.scalar(
        select(models.GmailConnection).where(
            models.GmailConnection.owner_id == user.id
        )
    )

    if connection:
        return {
            "connected": True,
            "email": connection.email
        }

    return {
        "connected": False,
        "email": None
    }


@router.delete("/disconnect")
def disconnect_gmail(
    db: Session = Depends(get_db),
    user: models.User = Depends(current_user)
):
    connection = db.scalar(
        select(models.GmailConnection).where(
            models.GmailConnection.owner_id == user.id
        )
    )

    if not connection:
        return {
            "success": True,
            "message": "Gmail is already disconnected."
        }

    db.delete(connection)
    db.commit()

    return {
        "success": True,
        "message": "Gmail disconnected successfully."
    }


@router.get("/inbox")
def read_inbox(
    max_results: int = Query(default=10, ge=1, le=20),
    db: Session = Depends(get_db),
    user: models.User = Depends(current_user)
):
    service = get_connection(db, user)

    try:
        response = service.users().messages().list(
            userId="me",
            labelIds=["INBOX"],
            maxResults=max_results
        ).execute()

        messages = response.get("messages", [])
        emails = []

        for item in messages:
            message = service.users().messages().get(
                userId="me",
                id=item["id"],
                format="full"
            ).execute()

            headers = message.get("payload", {}).get("headers", [])

            def get_header(name):
                for header in headers:
                    if header["name"].lower() == name.lower():
                        return header["value"]
                return ""

            emails.append({
                "id": message["id"],
                "thread_id": message.get("threadId"),
                "subject": get_header("Subject") or "(No subject)",
                "sender": get_header("From"),
                "date": get_header("Date"),
                "snippet": message.get("snippet", ""),
                "body": decode_email_body(
                    message.get("payload", {})
                )
            })

        return {
            "total": len(emails),
            "emails": emails
        }

    except Exception as e:
        print("GMAIL INBOX ERROR:", repr(e))
        raise HTTPException(
            502,
            "Could not read Gmail inbox. Check backend terminal."
        )


@router.post("/reply-draft")
def generate_reply(
    data: ReplyRequest,
    db: Session = Depends(get_db),
    user: models.User = Depends(current_user)
):
    key = os.getenv("GROQ_API_KEY", "").strip()

    if not key:
        raise HTTPException(
            503,
            "AI is not configured. Check GROQ_API_KEY in backend .env."
        )

    service = get_connection(db, user)

    try:
        message = service.users().messages().get(
            userId="me",
            id=data.email_id,
            format="full"
        ).execute()

        headers = message.get("payload", {}).get("headers", [])

        def get_header(name):
            for header in headers:
                if header["name"].lower() == name.lower():
                    return header["value"]
            return ""

        subject = get_header("Subject")
        sender = get_header("From")
        body = decode_email_body(message.get("payload", {}))

        if not body:
            body = message.get("snippet", "")

        client = Groq(api_key=key)

        completion = client.chat.completions.create(
            model=os.getenv(
                "GROQ_MODEL",
                "openai/gpt-oss-120b"
            ),
            messages=[
                {
                    "role": "system",
                    "content": (
                        "You are a professional office email assistant. "
                        "Write a polite, clear and relevant email reply. "
                        "Return only the reply body. Never claim an action "
                        "has been completed unless the original email confirms it."
                    )
                },
                {
                    "role": "user",
                    "content": (
                        f"Original sender: {sender}\n"
                        f"Subject: {subject}\n"
                        f"Original email:\n{body}\n\n"
                        "Write an appropriate professional reply."
                    )
                }
            ],
            temperature=0.5,
            max_tokens=1000
        )

        return {
            "email_id": data.email_id,
            "sender": sender,
            "subject": subject,
            "reply": completion.choices[0].message.content
        }

    except HTTPException:
        raise
    except Exception as e:
        print("AI REPLY ERROR:", repr(e))
        raise HTTPException(
            502,
            "Could not generate email reply. Check backend terminal."
        )


@router.post("/send-reply")
def send_reply(
    data: SendReplyRequest,
    db: Session = Depends(get_db),
    user: models.User = Depends(current_user)
):
    if not data.reply_body.strip():
        raise HTTPException(400, "Reply cannot be empty.")

    service = get_connection(db, user)

    try:
        original = service.users().messages().get(
            userId="me",
            id=data.email_id,
            format="full"
        ).execute()

        headers = original.get("payload", {}).get("headers", [])

        def get_header(name):
            for header in headers:
                if header["name"].lower() == name.lower():
                    return header["value"]
            return ""

        recipient = (
            get_header("Reply-To") or get_header("From")
        )
        recipient = parseaddr(recipient)[1]

        if not recipient:
            raise HTTPException(
                400,
                "Recipient email address not found."
            )

        subject = get_header("Subject") or ""
        message_id = get_header("Message-ID")
        references = get_header("References")

        email_message = EmailMessage()
        email_message["To"] = recipient
        email_message["Subject"] = (
            subject
            if subject.lower().startswith("re:")
            else f"Re: {subject}"
        )

        if message_id:
            email_message["In-Reply-To"] = message_id
            email_message["References"] = (
                f"{references} {message_id}"
                if references
                else message_id
            )

        email_message.set_content(data.reply_body)

        encoded_message = base64.urlsafe_b64encode(
            email_message.as_bytes()
        ).decode()

        result = service.users().messages().send(
            userId="me",
            body={
                "raw": encoded_message,
                "threadId": original.get("threadId")
            }
        ).execute()

        return {
            "success": True,
            "message": "Email sent successfully!",
            "message_id": result.get("id"),
            "recipient": recipient
        }

    except HTTPException:
        raise
    except Exception as e:
        print("GMAIL SEND ERROR:", repr(e))
        raise HTTPException(
            502,
            "Could not send email. Check backend terminal."
        )
