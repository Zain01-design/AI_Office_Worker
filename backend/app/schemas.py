
from datetime import date, datetime
from pydantic import BaseModel, EmailStr, Field, ConfigDict


class RegisterIn(BaseModel):
    username: str = Field(min_length=3, max_length=80)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)


class LoginIn(BaseModel):
    email: EmailStr
    password: str


class UserOut(BaseModel):
    id: int
    username: str
    email: EmailStr
    model_config = ConfigDict(from_attributes=True)


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class TaskIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    description: str = ""
    priority: str = "Medium"
    due_date: date | None = None


class TaskOut(TaskIn):
    id: int
    completed: bool
    model_config = ConfigDict(from_attributes=True)


class TaskUpdate(BaseModel):
    title: str | None = None
    description: str | None = None
    priority: str | None = None
    completed: bool | None = None
    due_date: date | None = None


class MeetingIn(BaseModel):
    title: str = Field(min_length=1, max_length=200)
    description: str = ""
    starts_at: datetime
    participants: str = ""


class MeetingOut(MeetingIn):
    id: int
    model_config = ConfigDict(from_attributes=True)


class DraftIn(BaseModel):
    recipient: str = ""
    subject: str = ""
    body: str = ""


class DraftOut(DraftIn):
    id: int
    created_at: datetime
    model_config = ConfigDict(from_attributes=True)


class AIRequest(BaseModel):
    task_type: str = "General office assistance"
    prompt: str = Field(min_length=1, max_length=6000)


class UpgradeRequestIn(BaseModel):
    plan: str = Field(pattern="^(pro|business)$")
    billing_cycle: str = Field(pattern="^(monthly|yearly)$")


class PaymentSubmitIn(BaseModel):
    plan: str = Field(pattern="^(pro|business)$")
    billing_cycle: str = Field(pattern="^(monthly|yearly)$")
    transaction_id: str = Field(min_length=4, max_length=150)
    payer_number: str | None = Field(default=None, max_length=20)


class PaymentOut(BaseModel):
    id: int
    plan: str
    billing_cycle: str
    amount_pkr: int
    payment_method: str
    transaction_id: str
    payer_number: str | None = None
    status: str
    admin_note: str | None = None
    created_at: datetime
    verified_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)


class PaymentReviewIn(BaseModel):
    admin_note: str = Field(default="", max_length=1000)
