
import os
from datetime import datetime, date, timedelta, timezone
from zoneinfo import ZoneInfo

from dotenv import load_dotenv
from fastapi import FastAPI, Depends, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session
from sqlalchemy import select, func
from sqlalchemy.exc import IntegrityError
from groq import Groq

from googleapiclient.discovery import build
from google.auth.transport.requests import Request as GoogleRequest

from .database import Base, engine, get_db
from . import models, schemas
from .security import (
    hash_password,
    verify_password,
    create_token,
    current_user
)
from .gmail_routes import router as gmail_router
from .google_auth import load_credentials, save_credentials


load_dotenv()

Base.metadata.create_all(bind=engine)

app = FastAPI(
    title="AI Office Worker API",
    version="2.0.0"
)


# CORS CONFIGURATION

origins = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
]

env_origin = os.getenv(
    "FRONTEND_ORIGIN", ""
).strip().rstrip("/")

if env_origin and env_origin not in origins:
    origins.append(env_origin)

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_origin_regex=r"https?://(localhost|127\.0\.0\.1)(:\d+)?",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


app.include_router(gmail_router)


# SUBSCRIPTION PLANS

PLANS = {
    "free": {
        "name": "Free",
        "monthly_price": 0,
        "yearly_price": 0,
        "ai_limit": 10,
        "task_limit": 20,
        "features": [
            "10 AI requests per month",
            "20 tasks",
            "Basic AI assistant",
            "Basic dashboard"
        ]
    },
    "pro": {
        "name": "Pro",
        "monthly_price": 999,
        "yearly_price": 9990,
        "ai_limit": 500,
        "task_limit": None,
        "features": [
            "500 AI requests per month",
            "Unlimited tasks",
            "Email AI assistant",
            "Meeting management",
            "Priority support"
        ]
    },
    "business": {
        "name": "Business",
        "monthly_price": 2499,
        "yearly_price": 24990,
        "ai_limit": 2000,
        "task_limit": None,
        "features": [
            "2000 AI requests per month",
            "Unlimited tasks",
            "Advanced AI assistant",
            "Email management",
            "Meeting management",
            "Business productivity tools"
        ]
    }
}


def get_user_subscription(db: Session, user):
    subscription = db.scalar(
        select(models.Subscription).where(
            models.Subscription.user_id == user.id
        )
    )

    if not subscription:
        subscription = models.Subscription(
            user_id=user.id,
            plan="free",
            billing_cycle="monthly",
            status="active",
            ai_requests_used=0
        )
        db.add(subscription)
        db.commit()
        db.refresh(subscription)

    return subscription


def reset_monthly_usage(subscription):
    current_month = datetime.utcnow().strftime("%Y-%m")

    if subscription.usage_month != current_month:
        subscription.ai_requests_used = 0
        subscription.usage_month = current_month


def require_admin(user):
    admin_email = os.getenv(
        "ADMIN_EMAIL", ""
    ).strip().lower()

    if not user.is_admin and (
        not admin_email or user.email.lower() != admin_email
    ):
        raise HTTPException(
            status_code=403,
            detail="Admin access required."
        )


def get_calendar_service(db: Session, user):
    connection = db.scalar(
        select(models.GmailConnection).where(
            models.GmailConnection.owner_id == user.id
        )
    )

    if not connection:
        return None

    credentials = load_credentials(connection.token_data)

    if credentials.expired and credentials.refresh_token:
        credentials.refresh(GoogleRequest())
        connection.token_data = save_credentials(credentials)
        db.commit()

    if not credentials.valid:
        return None

    return build(
        "calendar",
        "v3",
        credentials=credentials,
        cache_discovery=False
    )


# BASIC ROUTES

@app.get("/")
def home():
    return {
        "message": "Welcome to AI Office Worker API",
        "version": "2.0.0"
    }


@app.get("/api/health")
def health():
    return {"status": "ok"}


# AUTHENTICATION

@app.post("/api/auth/register", response_model=schemas.TokenOut)
def register(
    data: schemas.RegisterIn,
    db: Session = Depends(get_db)
):
    existing_user = db.scalar(
        select(models.User).where(
            models.User.email == data.email
        )
    )

    if existing_user:
        raise HTTPException(
            status_code=400,
            detail="Email is already registered."
        )

    user = models.User(
        username=data.username,
        email=data.email,
        hashed_password=hash_password(data.password)
    )

    db.add(user)
    db.flush()

    subscription = models.Subscription(
        user_id=user.id,
        plan="free",
        billing_cycle="monthly",
        status="active",
        ai_requests_used=0
    )

    db.add(subscription)
    db.commit()
    db.refresh(user)

    token = create_token(user.id)

    return {
        "access_token": token,
        "token_type": "bearer",
        "user": user
    }


@app.post("/api/auth/login", response_model=schemas.TokenOut)
def login(
    data: schemas.LoginIn,
    db: Session = Depends(get_db)
):
    user = db.scalar(
        select(models.User).where(
            models.User.email == data.email
        )
    )

    if not user or not verify_password(
        data.password,
        user.hashed_password
    ):
        raise HTTPException(
            status_code=401,
            detail="Incorrect email or password."
        )

    get_user_subscription(db, user)

    token = create_token(user.id)

    return {
        "access_token": token,
        "token_type": "bearer",
        "user": user
    }


@app.get("/api/auth/me", response_model=schemas.UserOut)
def get_me(user=Depends(current_user)):
    return user


# DASHBOARD

@app.get("/api/dashboard")
def dashboard(
    db: Session = Depends(get_db),
    user=Depends(current_user)
):
    total_tasks = db.scalar(
        select(func.count(models.Task.id)).where(
            models.Task.owner_id == user.id
        )
    ) or 0

    completed_tasks = db.scalar(
        select(func.count(models.Task.id)).where(
            models.Task.owner_id == user.id,
            models.Task.completed == True
        )
    ) or 0

    pending_tasks = total_tasks - completed_tasks

    now = datetime.now()

    meetings = db.scalars(
        select(models.Meeting)
        .where(
            models.Meeting.owner_id == user.id,
            models.Meeting.starts_at >= now
        )
        .order_by(models.Meeting.starts_at)
        .limit(5)
    ).all()

    subscription = get_user_subscription(db, user)

    return {
        "username": user.username,
        "total_tasks": total_tasks,
        "completed_tasks": completed_tasks,
        "pending_tasks": pending_tasks,
        "upcoming_meetings": [
            {
                "id": meeting.id,
                "title": meeting.title,
                "description": meeting.description,
                "starts_at": meeting.starts_at,
                "participants": meeting.participants
            }
            for meeting in meetings
        ],
        "subscription": {
            "plan": subscription.plan,
            "status": subscription.status
        }
    }


# TASKS

@app.post("/api/tasks", response_model=schemas.TaskOut)
def create_task(
    data: schemas.TaskIn,
    db: Session = Depends(get_db),
    user=Depends(current_user)
):
    subscription = get_user_subscription(db, user)

    plan = PLANS.get(subscription.plan, PLANS["free"])
    task_limit = plan["task_limit"]

    if task_limit is not None:
        task_count = db.scalar(
            select(func.count(models.Task.id)).where(
                models.Task.owner_id == user.id
            )
        ) or 0

        if task_count >= task_limit:
            raise HTTPException(
                status_code=403,
                detail="Free plan task limit reached. Upgrade your plan."
            )

    task = models.Task(
        title=data.title,
        description=data.description,
        priority=data.priority,
        due_date=data.due_date,
        owner_id=user.id
    )

    db.add(task)
    db.commit()
    db.refresh(task)

    return task


@app.get("/api/tasks", response_model=list[schemas.TaskOut])
def get_tasks(
    db: Session = Depends(get_db),
    user=Depends(current_user)
):
    return db.scalars(
        select(models.Task)
        .where(models.Task.owner_id == user.id)
        .order_by(models.Task.id.desc())
    ).all()


@app.put("/api/tasks/{task_id}", response_model=schemas.TaskOut)
def update_task(
    task_id: int,
    data: schemas.TaskUpdate,
    db: Session = Depends(get_db),
    user=Depends(current_user)
):
    task = db.scalar(
        select(models.Task).where(
            models.Task.id == task_id,
            models.Task.owner_id == user.id
        )
    )

    if not task:
        raise HTTPException(404, "Task not found.")

    updates = data.model_dump(exclude_unset=True)

    for key, value in updates.items():
        setattr(task, key, value)

    db.commit()
    db.refresh(task)

    return task


@app.delete("/api/tasks/{task_id}")
def delete_task(
    task_id: int,
    db: Session = Depends(get_db),
    user=Depends(current_user)
):
    task = db.scalar(
        select(models.Task).where(
            models.Task.id == task_id,
            models.Task.owner_id == user.id
        )
    )

    if not task:
        raise HTTPException(404, "Task not found.")

    db.delete(task)
    db.commit()

    return {"success": True, "message": "Task deleted."}


# MEETINGS

@app.post("/api/meetings", response_model=schemas.MeetingOut)
def create_meeting(
    data: schemas.MeetingIn,
    db: Session = Depends(get_db),
    user=Depends(current_user)
):
    meeting = models.Meeting(
        title=data.title,
        description=data.description,
        starts_at=data.starts_at,
        participants=data.participants,
        owner_id=user.id
    )

    db.add(meeting)
    db.commit()
    db.refresh(meeting)

    # Add event to Google Calendar when Gmail is connected.
    try:
        service = get_calendar_service(db, user)

        if service:
            start_time = data.starts_at

            if start_time.tzinfo is None:
                start_time = start_time.replace(
                    tzinfo=ZoneInfo("Asia/Karachi")
                )

            end_time = start_time + timedelta(hours=1)

            event = {
                "summary": data.title,
                "description": data.description,
                "start": {
                    "dateTime": start_time.isoformat()
                },
                "end": {
                    "dateTime": end_time.isoformat()
                }
            }

            participant_emails = [
                email.strip()
                for email in data.participants.split(",")
                if "@" in email
            ]

            if participant_emails:
                event["attendees"] = [
                    {"email": email}
                    for email in participant_emails
                ]

            service.events().insert(
                calendarId="primary",
                body=event,
                sendUpdates="all"
            ).execute()

    except Exception as e:
        print("GOOGLE CALENDAR CREATE ERROR:", repr(e))

    return meeting


@app.get("/api/meetings", response_model=list[schemas.MeetingOut])
def get_meetings(
    db: Session = Depends(get_db),
    user=Depends(current_user)
):
    return db.scalars(
        select(models.Meeting)
        .where(models.Meeting.owner_id == user.id)
        .order_by(models.Meeting.starts_at)
    ).all()


@app.delete("/api/meetings/{meeting_id}")
def delete_meeting(
    meeting_id: int,
    db: Session = Depends(get_db),
    user=Depends(current_user)
):
    meeting = db.scalar(
        select(models.Meeting).where(
            models.Meeting.id == meeting_id,
            models.Meeting.owner_id == user.id
        )
    )

    if not meeting:
        raise HTTPException(404, "Meeting not found.")

    db.delete(meeting)
    db.commit()

    return {
        "success": True,
        "message": "Meeting deleted."
    }


# EMAIL DRAFTS

@app.post("/api/emails/drafts", response_model=schemas.DraftOut)
def create_draft(
    data: schemas.DraftIn,
    db: Session = Depends(get_db),
    user=Depends(current_user)
):
    draft = models.EmailDraft(
        recipient=data.recipient,
        subject=data.subject,
        body=data.body,
        owner_id=user.id
    )

    db.add(draft)
    db.commit()
    db.refresh(draft)

    return draft


@app.get("/api/emails/drafts", response_model=list[schemas.DraftOut])
def get_drafts(
    db: Session = Depends(get_db),
    user=Depends(current_user)
):
    return db.scalars(
        select(models.EmailDraft)
        .where(models.EmailDraft.owner_id == user.id)
        .order_by(models.EmailDraft.created_at.desc())
    ).all()


@app.put("/api/emails/drafts/{draft_id}", response_model=schemas.DraftOut)
def update_draft(
    draft_id: int,
    data: schemas.DraftIn,
    db: Session = Depends(get_db),
    user=Depends(current_user)
):
    draft = db.scalar(
        select(models.EmailDraft).where(
            models.EmailDraft.id == draft_id,
            models.EmailDraft.owner_id == user.id
        )
    )

    if not draft:
        raise HTTPException(404, "Draft not found.")

    draft.recipient = data.recipient
    draft.subject = data.subject
    draft.body = data.body

    db.commit()
    db.refresh(draft)

    return draft


@app.delete("/api/emails/drafts/{draft_id}")
def delete_draft(
    draft_id: int,
    db: Session = Depends(get_db),
    user=Depends(current_user)
):
    draft = db.scalar(
        select(models.EmailDraft).where(
            models.EmailDraft.id == draft_id,
            models.EmailDraft.owner_id == user.id
        )
    )

    if not draft:
        raise HTTPException(404, "Draft not found.")

    db.delete(draft)
    db.commit()

    return {"success": True, "message": "Draft deleted."}


# AI ASSISTANT

@app.post("/api/ai/ask")
def ask_ai(
    data: schemas.AIRequest,
    db: Session = Depends(get_db),
    user=Depends(current_user)
):
    api_key = os.getenv("GROQ_API_KEY", "").strip()

    if not api_key:
        raise HTTPException(
            status_code=503,
            detail="AI is not configured. Add GROQ_API_KEY to backend .env."
        )

    subscription = get_user_subscription(db, user)

    reset_monthly_usage(subscription)

    plan = PLANS.get(subscription.plan, PLANS["free"])
    ai_limit = plan["ai_limit"]

    if subscription.status != "active":
        raise HTTPException(
            status_code=403,
            detail="Your subscription is not active."
        )

    if subscription.ai_requests_used >= ai_limit:
        raise HTTPException(
            status_code=403,
            detail="Monthly AI request limit reached. Please upgrade your plan."
        )

    try:
        client = Groq(api_key=api_key)

        completion = client.chat.completions.create(
            model=os.getenv(
                "GROQ_MODEL",
                "llama-3.3-70b-versatile"
            ),
            messages=[
                {
                    "role": "system",
                    "content": (
                        "You are AI Office Worker, a professional office "
                        "assistant. Help with emails, meetings, tasks, "
                        "planning, summaries and general office work. "
                        "Give clear and useful answers."
                    )
                },
                {
                    "role": "user",
                    "content": (
                        f"Task type: {data.task_type}\n\n"
                        f"User request: {data.prompt}"
                    )
                }
            ],
            temperature=0.5,
            max_tokens=2000
        )

        answer = completion.choices[0].message.content

        subscription.ai_requests_used += 1
        db.commit()

        return {
            "answer": answer,
            "task_type": data.task_type,
            "usage": {
                "used": subscription.ai_requests_used,
                "limit": ai_limit
            }
        }

    except HTTPException:
        raise

    except Exception as e:
        db.rollback()
        print("GROQ AI ERROR:", repr(e))

        raise HTTPException(
            status_code=502,
            detail="AI service failed. Check backend terminal."
        )


# SUBSCRIPTION

@app.get("/api/subscription/plans")
def subscription_plans():
    return {
        "plans": PLANS
    }


@app.get("/api/subscription/me")
def my_subscription(
    db: Session = Depends(get_db),
    user=Depends(current_user)
):
    subscription = get_user_subscription(db, user)

    reset_monthly_usage(subscription)
    db.commit()

    plan = PLANS.get(subscription.plan, PLANS["free"])

    return {
        "plan": subscription.plan,
        "plan_name": plan["name"],
        "billing_cycle": subscription.billing_cycle,
        "status": subscription.status,
        "ai_requests_used": subscription.ai_requests_used,
        "ai_requests_limit": plan["ai_limit"],
        "task_limit": plan["task_limit"],
        "current_period_start": subscription.current_period_start,
        "current_period_end": subscription.current_period_end
    }


@app.post("/api/subscription/upgrade-request")
def create_upgrade_request(
    data: schemas.UpgradeRequestIn,
    db: Session = Depends(get_db),
    user=Depends(current_user)
):
    plan = PLANS[data.plan]

    amount = (
        plan["monthly_price"]
        if data.billing_cycle == "monthly"
        else plan["yearly_price"]
    )

    request_item = models.UpgradeRequest(
        user_id=user.id,
        requested_plan=data.plan,
        billing_cycle=data.billing_cycle,
        price_pkr=amount,
        status="pending"
    )

    db.add(request_item)
    db.commit()
    db.refresh(request_item)

    return {
        "success": True,
        "message": "Upgrade request submitted.",
        "request_id": request_item.id,
        "plan": data.plan,
        "amount_pkr": amount,
        "status": "pending"
    }


# JAZZCASH PAYMENT

@app.get("/api/payment/methods")
def payment_methods(
    plan: str = Query(..., pattern="^(pro|business)$"),
    billing_cycle: str = Query(
        default="monthly",
        pattern="^(monthly|yearly)$"
    ),
    user=Depends(current_user)
):
    plan_details = PLANS[plan]

    amount = (
        plan_details["monthly_price"]
        if billing_cycle == "monthly"
        else plan_details["yearly_price"]
    )

    return {
        "payment_method": "jazzcash",
        "account_title": os.getenv(
            "JAZZCASH_ACCOUNT_TITLE",
            "Muhammad Zain"
        ),
        "account_number": os.getenv(
            "JAZZCASH_ACCOUNT_NUMBER",
            "03007282022"
        ),
        "plan": plan,
        "plan_name": plan_details["name"],
        "billing_cycle": billing_cycle,
        "amount_pkr": amount,
        "instructions": [
            "Send the exact amount to the JazzCash account.",
            "Keep your transaction ID.",
            "Submit your transaction ID and payer mobile number.",
            "Your subscription will activate after admin verification."
        ]
    }


@app.post("/api/payment/submit", response_model=schemas.PaymentOut)
def submit_payment(
    data: schemas.PaymentSubmitIn,
    db: Session = Depends(get_db),
    user=Depends(current_user)
):
    plan_details = PLANS[data.plan]

    amount = (
        plan_details["monthly_price"]
        if data.billing_cycle == "monthly"
        else plan_details["yearly_price"]
    )

    existing = db.scalar(
        select(models.Payment).where(
            models.Payment.transaction_id == data.transaction_id
        )
    )

    if existing:
        raise HTTPException(
            status_code=400,
            detail="This transaction ID has already been submitted."
        )

    payment = models.Payment(
        user_id=user.id,
        plan=data.plan,
        billing_cycle=data.billing_cycle,
        amount_pkr=amount,
        payment_method="jazzcash",
        transaction_id=data.transaction_id,
        payer_number=data.payer_number,
        status="pending"
    )

    db.add(payment)

    try:
        db.commit()
        db.refresh(payment)
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=400,
            detail="Transaction ID already exists."
        )

    return payment


@app.get("/api/payment/my", response_model=list[schemas.PaymentOut])
def my_payments(
    db: Session = Depends(get_db),
    user=Depends(current_user)
):
    return db.scalars(
        select(models.Payment)
        .where(models.Payment.user_id == user.id)
        .order_by(models.Payment.created_at.desc())
    ).all()


# ADMIN PAYMENT MANAGEMENT

@app.get("/api/admin/payments")
def admin_payments(
    status: str | None = Query(default=None),
    db: Session = Depends(get_db),
    user=Depends(current_user)
):
    require_admin(user)

    query = select(models.Payment).order_by(
        models.Payment.created_at.desc()
    )

    if status:
        query = query.where(
            models.Payment.status == status
        )

    payments = db.scalars(query).all()

    return [
        {
            "id": payment.id,
            "user_id": payment.user_id,
            "username": payment.owner.username,
            "email": payment.owner.email,
            "plan": payment.plan,
            "billing_cycle": payment.billing_cycle,
            "amount_pkr": payment.amount_pkr,
            "payment_method": payment.payment_method,
            "transaction_id": payment.transaction_id,
            "payer_number": payment.payer_number,
            "status": payment.status,
            "admin_note": payment.admin_note,
            "created_at": payment.created_at,
            "verified_at": payment.verified_at
        }
        for payment in payments
    ]


@app.post("/api/admin/payments/{payment_id}/approve")
def approve_payment(
    payment_id: int,
    data: schemas.PaymentReviewIn,
    db: Session = Depends(get_db),
    user=Depends(current_user)
):
    require_admin(user)

    payment = db.get(models.Payment, payment_id)

    if not payment:
        raise HTTPException(404, "Payment not found.")

    if payment.status != "pending":
        raise HTTPException(
            400,
            detail="This payment has already been reviewed."
        )

    subscription = get_user_subscription(
        db,
        payment.owner
    )

    subscription.plan = payment.plan
    subscription.billing_cycle = payment.billing_cycle
    subscription.status = "active"
    subscription.ai_requests_used = 0
    subscription.usage_month = datetime.utcnow().strftime("%Y-%m")
    subscription.current_period_start = datetime.utcnow()

    days = 30 if payment.billing_cycle == "monthly" else 365

    subscription.current_period_end = (
        datetime.utcnow() + timedelta(days=days)
    )

    payment.status = "approved"
    payment.admin_note = data.admin_note
    payment.verified_at = datetime.utcnow()

    db.commit()

    return {
        "success": True,
        "message": "Payment approved and subscription activated.",
        "payment_id": payment.id,
        "user_id": payment.user_id,
        "plan": payment.plan
    }


@app.post("/api/admin/payments/{payment_id}/reject")
def reject_payment(
    payment_id: int,
    data: schemas.PaymentReviewIn,
    db: Session = Depends(get_db),
    user=Depends(current_user)
):
    require_admin(user)

    payment = db.get(models.Payment, payment_id)

    if not payment:
        raise HTTPException(404, "Payment not found.")

    if payment.status != "pending":
        raise HTTPException(
            400,
            detail="This payment has already been reviewed."
        )

    payment.status = "rejected"
    payment.admin_note = data.admin_note
    payment.verified_at = datetime.utcnow()

    db.commit()

    return {
        "success": True,
        "message": "Payment rejected.",
        "payment_id": payment.id
    }


# NOTIFICATIONS

@app.get("/api/notifications")
def notifications(
    db: Session = Depends(get_db),
    user=Depends(current_user)
):
    items = []

    upcoming_meetings = db.scalars(
        select(models.Meeting)
        .where(
            models.Meeting.owner_id == user.id,
            models.Meeting.starts_at >= datetime.now()
        )
        .order_by(models.Meeting.starts_at)
        .limit(5)
    ).all()

    for meeting in upcoming_meetings:
        items.append({
            "type": "meeting",
            "title": "Upcoming meeting",
            "message": meeting.title,
            "date": meeting.starts_at
        })

    overdue_tasks = db.scalars(
        select(models.Task).where(
            models.Task.owner_id == user.id,
            models.Task.completed == False,
            models.Task.due_date < date.today()
        )
    ).all()

    for task in overdue_tasks:
        items.append({
            "type": "task",
            "title": "Overdue task",
            "message": task.title,
            "date": task.due_date
        })

    return {
        "total": len(items),
        "notifications": items
    }
