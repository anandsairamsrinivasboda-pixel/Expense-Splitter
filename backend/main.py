from datetime import datetime, timedelta, timezone
from decimal import Decimal, ROUND_FLOOR
from email.message import EmailMessage
import hashlib
import heapq
import hmac
import json
import mimetypes
import os
import secrets
import smtplib
from typing import Dict, List, Optional
import urllib.error
import urllib.request
import uuid

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

import database
import models
import schemas

# Load credentials from backend/.env when running locally
load_dotenv()

# Build all 8 tables automatically on startup
models.Base.metadata.create_all(bind=database.engine)

app = FastAPI(title="Expense Splitter API")

# Local fallback folder (used only when Neon Object Storage keys aren't set)
UPLOAD_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "uploads")
os.makedirs(UPLOAD_DIR, exist_ok=True)
app.mount("/uploads", StaticFiles(directory=UPLOAD_DIR), name="uploads")

# Comma-separated origins in Render (e.g. https://your-app.vercel.app); defaults to "*" locally
raw_origins = os.getenv("ALLOWED_ORIGINS", "*").strip()
ALLOWED_ORIGINS = [
    origin.strip().rstrip("/")
    for origin in raw_origins.split(",")
    if origin.strip()
] or ["*"]

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

OTP_EXPIRE_MINUTES = 10
INVITE_ALPHABET = "0123456789"

# Neon Object Storage (S3-compatible) configuration
S3_ENDPOINT = os.getenv("AWS_ENDPOINT_URL_S3", "").strip().rstrip("/")
S3_ACCESS_KEY = os.getenv("AWS_ACCESS_KEY_ID", "").strip()
S3_SECRET_KEY = os.getenv("AWS_SECRET_ACCESS_KEY", "").strip()
S3_REGION = os.getenv("AWS_REGION", "ap-southeast-1").strip()
S3_BUCKET = os.getenv("S3_BUCKET_NAME", "").strip().strip("/")

USE_S3_STORAGE = bool(S3_ENDPOINT and S3_ACCESS_KEY and S3_SECRET_KEY and S3_BUCKET)


def _get_s3_client():
    return boto3.client(
        "s3",
        endpoint_url=S3_ENDPOINT,
        aws_access_key_id=S3_ACCESS_KEY,
        aws_secret_access_key=S3_SECRET_KEY,
        region_name=S3_REGION,
        config=Config(
            signature_version="s3v4",
            s3={"addressing_style": "path"},
        ),
    )


ALLOWED_IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".gif"}
ALLOWED_IMAGE_MIME_TO_EXT = {
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
}
MAX_PHOTO_BYTES = 8 * 1024 * 1024  # 8 MB limit


# ---------------------------------------------------------
# Helpers
# ---------------------------------------------------------
def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt.encode("utf-8"),
        100_000,
    ).hex()
    return f"{salt}${digest}"


def verify_password(password: str, stored_hash: Optional[str]) -> bool:
    if not stored_hash or "$" not in stored_hash:
        return False
    salt, saved_digest = stored_hash.split("$", 1)
    candidate = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt.encode("utf-8"),
        100_000,
    ).hex()
    return hmac.compare_digest(candidate, saved_digest)


def _send_via_brevo(
    recipient_email: str,
    recipient_name: str,
    subject: str,
    text_body: str,
    reply_to_email: Optional[str] = None,
    reply_to_name: Optional[str] = None,
) -> None:
    api_key = os.getenv("BREVO_API_KEY", "").strip()
    sender_email = (
        os.getenv("BREVO_SENDER_EMAIL", "").strip()
        or os.getenv("GMAIL_SENDER", "").strip()
    )
    sender_name = os.getenv("BREVO_SENDER_NAME", "Expense Splitter").strip()

    if not api_key or not sender_email:
        raise RuntimeError(
            "BREVO_API_KEY and BREVO_SENDER_EMAIL must be set when OTP_MODE=brevo."
        )

    payload = {
        "sender": {"name": sender_name, "email": sender_email},
        "to": [{"email": recipient_email, "name": recipient_name}],
        "subject": subject,
        "textContent": text_body,
    }
    if reply_to_email:
        reply_to = {"email": reply_to_email}
        if reply_to_name:
            reply_to["name"] = reply_to_name
        payload["replyTo"] = reply_to

    req = urllib.request.Request(
        "https://api.brevo.com/v3/smtp/email",
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "accept": "application/json",
            "api-key": api_key,
            "content-type": "application/json",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        if resp.status >= 400:
            raise RuntimeError(f"Brevo returned HTTP {resp.status}")


def _send_otp_email(recipient_email: str, full_name: str, otp: str) -> bool:
    """Sends OTP via Brevo HTTPS API (brevo) or Gmail SMTP (gmail). Returns True if emailed."""
    otp_mode = os.getenv("OTP_MODE", "console").strip().lower()
    if otp_mode not in {"brevo", "gmail"}:
        print(f"[CONSOLE MODE OTP] {recipient_email} -> {otp}")
        return False

    subject = f"{otp} is your Expense Splitter verification code"
    text_body = (
        f"Hi {full_name},\n\n"
        f"Your Expense Splitter verification code is: {otp}\n\n"
        f"This code expires in {OTP_EXPIRE_MINUTES} minutes. "
        "If you did not request this, you can safely ignore this email.\n"
    )

    if otp_mode == "brevo":
        try:
            _send_via_brevo(recipient_email, full_name, subject, text_body)
            return True
        except urllib.error.HTTPError as exc:
            err_body = exc.read().decode("utf-8", errors="ignore")
            print(f"[BREVO OTP ERROR] HTTP {exc.code}: {err_body}")
            raise HTTPException(
                status_code=502,
                detail="Could not send verification email right now. Please try again.",
            )
        except Exception as exc:
            print(f"[BREVO OTP ERROR] {exc}")
            raise HTTPException(
                status_code=502,
                detail="Could not send verification email right now. Please try again.",
            )

    # Local Gmail SMTP mode
    sender = os.getenv("GMAIL_SENDER", "").strip()
    app_password = os.getenv("GMAIL_APP_PASSWORD", "").replace(" ", "").strip()
    if not sender or not app_password:
        raise HTTPException(
            status_code=500,
            detail="Gmail credentials are missing in backend/.env.",
        )

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = f"Expense Splitter <{sender}>"
    msg["To"] = recipient_email
    msg.set_content(text_body)

    try:
        with smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=15) as smtp:
            smtp.login(sender, app_password)
            smtp.send_message(msg)
        return True
    except smtplib.SMTPAuthenticationError:
        raise HTTPException(
            status_code=500,
            detail="Gmail authentication failed. Check GMAIL_SENDER and GMAIL_APP_PASSWORD in backend/.env.",
        )
    except (smtplib.SMTPException, OSError):
        raise HTTPException(
            status_code=502,
            detail="Could not send OTP email. Check your internet connection or set OTP_MODE=console in backend/.env.",
        )


def _send_feedback_email(
    user: models.User, rating: Optional[int], message: str
) -> bool:
    """Emails submitted app feedback via Brevo (brevo) or Gmail SMTP (gmail) without breaking DB save."""
    otp_mode = os.getenv("OTP_MODE", "console").strip().lower()
    stars_label = (
        f"{'★' * rating}{'☆' * (5 - rating)} ({rating}/5)"
        if rating is not None
        else "No star rating selected"
    )

    if otp_mode not in {"brevo", "gmail"}:
        print(
            f"[CONSOLE MODE FEEDBACK] From {user.nickname} ({user.email}) "
            f"| {stars_label}: {message}"
        )
        return False

    sender = (
        os.getenv("BREVO_SENDER_EMAIL", "").strip()
        or os.getenv("GMAIL_SENDER", "").strip()
    )
    receiver = (
        os.getenv("FEEDBACK_RECEIVER_EMAIL", "").strip()
        or os.getenv("FEEDBACK_RECEIVER", "").strip()
        or sender
    )
    subject = f"[Expense Splitter Feedback] {stars_label} — {user.nickname}"
    text_body = (
        "New feedback received on Expense Splitter:\n\n"
        f"From: {user.full_name} (@{user.nickname})\n"
        f"Email: {user.email}\n"
        f"User ID: {user.user_id}\n"
        f"Rating: {stars_label}\n\n"
        "Feedback:\n"
        f"{message}\n"
    )

    if otp_mode == "brevo":
        if not receiver:
            print(
                "[FEEDBACK EMAIL SKIPPED] Set BREVO_SENDER_EMAIL or FEEDBACK_RECEIVER_EMAIL."
            )
            return False
        try:
            _send_via_brevo(
                recipient_email=receiver,
                recipient_name="Expense Splitter Admin",
                subject=subject,
                text_body=text_body,
                reply_to_email=user.email,
                reply_to_name=user.full_name,
            )
            return True
        except urllib.error.HTTPError as exc:
            err_body = exc.read().decode("utf-8", errors="ignore")
            print(f"[BREVO FEEDBACK ERROR] HTTP {exc.code}: {err_body}")
            return False
        except Exception as exc:
            print(f"[BREVO FEEDBACK ERROR] {exc}")
            return False

    app_password = os.getenv("GMAIL_APP_PASSWORD", "").replace(" ", "").strip()
    if not sender or not app_password or not receiver:
        print(
            "[FEEDBACK EMAIL SKIPPED] Set GMAIL_SENDER and GMAIL_APP_PASSWORD in backend/.env."
        )
        return False

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = f"Expense Splitter <{sender}>"
    msg["To"] = receiver
    msg["Reply-To"] = user.email
    msg.set_content(text_body)

    try:
        with smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=15) as smtp:
            smtp.login(sender, app_password)
            smtp.send_message(msg)
        return True
    except (smtplib.SMTPException, OSError) as exc:
        print(f"[FEEDBACK EMAIL ERROR] Could not send email: {exc}")
        return False


def _delete_photo_storage_file(image_url: str) -> None:
    """Deletes a photo object from Neon Object Storage (S3) or local uploads/."""
    s3_prefix = f"{S3_ENDPOINT}/{S3_BUCKET}/" if USE_S3_STORAGE else ""
    if s3_prefix and image_url.startswith(s3_prefix):
        object_key = image_url[len(s3_prefix) :]
        try:
            _get_s3_client().delete_object(Bucket=S3_BUCKET, Key=object_key)
        except (BotoCoreError, ClientError) as exc:
            print(f"[S3 DELETE ERROR] {exc}")
    elif image_url.startswith("/uploads/"):
        local_name = os.path.basename(image_url)
        local_path = os.path.join(UPLOAD_DIR, local_name)
        if os.path.exists(local_path):
            try:
                os.remove(local_path)
            except OSError:
                pass


def _to_utc_aware(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _extract_invite_code(raw_input: str) -> str:
    text = raw_input.strip().split("?")[0].split("#")[0].rstrip("/")
    if "/" in text:
        text = text.split("/")[-1]
    code = text.strip()
    if len(code) == 6 and code.isascii() and code.isdigit():
        return code
    return ""


def _generate_invite_code(db: Session) -> str:
    for _ in range(20):
        code = "".join(secrets.choice(INVITE_ALPHABET) for _ in range(6))
        exists = db.query(models.Group).filter(models.Group.invite_code == code).first()
        if not exists:
            return code
    raise HTTPException(
        status_code=500, detail="Could not generate a unique invite code."
    )


def _get_active_user(db: Session, user_id: int) -> models.User:
    user = db.query(models.User).filter(models.User.user_id == user_id).first()
    if not user or not user.is_active:
        raise HTTPException(status_code=404, detail="User not found.")
    if not user.is_verified or not user.password_hash:
        raise HTTPException(
            status_code=400, detail="Please complete account setup first."
        )
    return user


def _require_group_and_member(
    db: Session, group_id: int, user_id: int
) -> tuple[models.Group, models.GroupMember]:
    _get_active_user(db, user_id)
    group = db.query(models.Group).filter(models.Group.group_id == group_id).first()
    if not group:
        raise HTTPException(status_code=404, detail="Group not found.")
    membership = (
        db.query(models.GroupMember)
        .filter(
            models.GroupMember.group_id == group_id,
            models.GroupMember.user_id == user_id,
        )
        .first()
    )
    if not membership:
        raise HTTPException(
            status_code=403, detail="You are not a member of this group."
        )
    return group, membership


def _load_user_map(
    db: Session, members: List[models.GroupMember]
) -> Dict[int, models.User]:
    user_ids = {m.user_id for m in members if m.user_id is not None}
    if not user_ids:
        return {}
    users = db.query(models.User).filter(models.User.user_id.in_(user_ids)).all()
    return {u.user_id: u for u in users}


def _member_to_out(
    member: models.GroupMember, user_map: Dict[int, models.User]
) -> schemas.GroupMemberOut:
    if member.user_id is None:
        return schemas.GroupMemberOut(
            member_id=member.member_id,
            group_id=member.group_id,
            user_id=None,
            display_name=member.display_name,
            is_claimed=False,
            is_active=True,
            upi_id=None,
            joined_at=member.joined_at,
        )

    user = user_map.get(member.user_id)
    if user is not None and not user.is_active:
        return schemas.GroupMemberOut(
            member_id=member.member_id,
            group_id=member.group_id,
            user_id=member.user_id,
            display_name="Deleted User",
            is_claimed=True,
            is_active=False,
            upi_id=None,
            joined_at=member.joined_at,
        )

    return schemas.GroupMemberOut(
        member_id=member.member_id,
        group_id=member.group_id,
        user_id=member.user_id,
        display_name=member.display_name,
        is_claimed=True,
        is_active=True,
        upi_id=user.upi_id if user else None,
        joined_at=member.joined_at,
    )


def _build_group_detail(
    db: Session, group: models.Group, membership: models.GroupMember
) -> schemas.GroupDetailOut:
    members = (
        db.query(models.GroupMember)
        .filter(models.GroupMember.group_id == group.group_id)
        .order_by(models.GroupMember.member_id.asc())
        .all()
    )
    user_map = _load_user_map(db, members)
    return schemas.GroupDetailOut(
        group_id=group.group_id,
        name=group.name,
        currency=group.currency,
        invite_code=group.invite_code,
        created_by=group.created_by,
        created_at=group.created_at,
        is_important=membership.is_important,
        members=[_member_to_out(m, user_map) for m in members],
    )


def _compute_group_net_balances(db: Session, group_id: int) -> Dict[int, int]:
    entries = db.query(models.Entry).filter(models.Entry.group_id == group_id).all()
    if not entries:
        return {}

    entry_type_map = {e.entry_id: e.entry_type for e in entries}
    entry_ids = list(entry_type_map.keys())
    net: Dict[int, int] = {}

    payers = (
        db.query(models.EntryPayer)
        .filter(models.EntryPayer.entry_id.in_(entry_ids))
        .all()
    )
    for p in payers:
        sign = -1 if entry_type_map[p.entry_id] == "INCOME" else 1
        net[p.member_id] = net.get(p.member_id, 0) + (sign * p.paid_amount_paise)

    splits = (
        db.query(models.EntrySplit)
        .filter(models.EntrySplit.entry_id.in_(entry_ids))
        .all()
    )
    for s in splits:
        sign = 1 if entry_type_map[s.entry_id] == "INCOME" else -1
        net[s.member_id] = net.get(s.member_id, 0) + (sign * s.owed_amount_paise)

    return net


# ---------------------------------------------------------
# Health Check
# ---------------------------------------------------------
@app.get("/")
def health_check():
    return {"status": "ok", "message": "Expense Splitter API is running"}


# ---------------------------------------------------------
# 1. Account & Profile (Page 0 & Page 4)
# ---------------------------------------------------------
@app.post("/send-otp", response_model=schemas.SendOtpResponse)
def send_otp(payload: schemas.SendOtpRequest, db: Session = Depends(database.get_db)):
    existing = db.query(models.User).filter(models.User.email == payload.email).first()
    if existing and (not existing.is_active or existing.password_hash is not None):
        raise HTTPException(
            status_code=400, detail="Email already registered. Please log in instead."
        )

    otp = f"{secrets.randbelow(1_000_000):06d}"
    expires_at = models.utc_now() + timedelta(minutes=OTP_EXPIRE_MINUTES)

    if existing:
        existing.full_name = payload.full_name
        existing.nickname = payload.nickname
        existing.otp_code = otp
        existing.otp_expires_at = expires_at
        existing.is_verified = False
    else:
        db.add(
            models.User(
                full_name=payload.full_name,
                nickname=payload.nickname,
                email=payload.email,
                password_hash=None,
                otp_code=otp,
                otp_expires_at=expires_at,
                is_verified=False,
                is_active=True,
            )
        )

    email_sent = _send_otp_email(payload.email, payload.full_name, otp)
    db.commit()

    if email_sent:
        return schemas.SendOtpResponse(
            message="OTP sent to your email. Check your Inbox and Spam folder.",
            debug_otp=None,
        )

    return schemas.SendOtpResponse(
        message="OTP generated (console mode).",
        debug_otp=otp,
    )


@app.post("/verify-otp", response_model=schemas.MessageOut)
def verify_otp(
    payload: schemas.VerifyOtpRequest, db: Session = Depends(database.get_db)
):
    user = db.query(models.User).filter(models.User.email == payload.email).first()
    if not user or not user.is_active:
        raise HTTPException(
            status_code=404, detail="No OTP request found for this email."
        )
    if user.password_hash is not None:
        raise HTTPException(
            status_code=400, detail="Account already registered. Please log in instead."
        )
    if not user.otp_code or not user.otp_expires_at:
        raise HTTPException(
            status_code=400, detail="No active OTP. Please request a new one."
        )
    if _to_utc_aware(user.otp_expires_at) < models.utc_now():
        raise HTTPException(
            status_code=400, detail="OTP has expired. Please request a new one."
        )
    if not hmac.compare_digest(user.otp_code, payload.otp_code):
        raise HTTPException(status_code=400, detail="Invalid OTP code.")

    user.is_verified = True
    user.otp_code = None
    user.otp_expires_at = None
    db.commit()
    return schemas.MessageOut(message="Email verified. You can now set your password.")


@app.post("/set-password", response_model=schemas.UserOut)
def set_password(
    payload: schemas.SetPasswordRequest, db: Session = Depends(database.get_db)
):
    user = db.query(models.User).filter(models.User.email == payload.email).first()
    if not user or not user.is_active:
        raise HTTPException(status_code=404, detail="User not found.")
    if not user.is_verified:
        raise HTTPException(
            status_code=400, detail="Please verify your email OTP first."
        )
    if user.password_hash is not None:
        raise HTTPException(
            status_code=400, detail="Password is already set. Please log in instead."
        )

    user.password_hash = hash_password(payload.password)
    db.commit()
    db.refresh(user)
    return user


@app.post("/login", response_model=schemas.UserOut)
def login(payload: schemas.UserLogin, db: Session = Depends(database.get_db)):
    user = db.query(models.User).filter(models.User.email == payload.email).first()
    if not user or not user.is_active:
        raise HTTPException(status_code=401, detail="Invalid email or password.")
    if not user.is_verified or not user.password_hash:
        raise HTTPException(
            status_code=400,
            detail="Account setup incomplete. Please finish OTP sign-up.",
        )
    if not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password.")
    return user


@app.get("/users/{user_id}", response_model=schemas.UserOut)
def get_profile(user_id: int, db: Session = Depends(database.get_db)):
    return _get_active_user(db, user_id)


@app.patch("/users/{user_id}", response_model=schemas.UserOut)
def update_profile(
    user_id: int,
    payload: schemas.UserUpdate,
    db: Session = Depends(database.get_db),
):
    user = _get_active_user(db, user_id)
    updates = payload.model_dump(exclude_unset=True)

    for required_field in ("full_name", "nickname", "notifications_enabled"):
        if required_field in updates and updates[required_field] is None:
            raise HTTPException(
                status_code=400, detail=f"{required_field} cannot be null."
            )

    for field, value in updates.items():
        setattr(user, field, value)

    db.commit()
    db.refresh(user)
    return user


@app.delete("/users/{user_id}", response_model=schemas.MessageOut)
def delete_profile(user_id: int, db: Session = Depends(database.get_db)):
    user = db.query(models.User).filter(models.User.user_id == user_id).first()
    if not user or not user.is_active:
        raise HTTPException(status_code=404, detail="User not found.")

    user.is_active = False
    user.full_name = "Deleted User"
    user.nickname = "Deleted User"
    user.email = f"deleted_{user.user_id}@deleted.local"
    user.password_hash = None
    user.otp_code = None
    user.otp_expires_at = None
    user.is_verified = False
    user.upi_id = None
    user.preferred_upi_app = None
    user.notifications_enabled = False

    db.commit()
    return schemas.MessageOut(message="Profile deactivated successfully.")


# ---------------------------------------------------------
# 2. Home, Groups & Tricount-Style Participants (Page 1 & 2)
# ---------------------------------------------------------
@app.get("/home/{user_id}", response_model=schemas.HomeOut)
def get_home(
    user_id: int,
    search: Optional[str] = Query(default=None),
    db: Session = Depends(database.get_db),
):
    _get_active_user(db, user_id)
    memberships = (
        db.query(models.GroupMember)
        .filter(models.GroupMember.user_id == user_id)
        .all()
    )
    if not memberships:
        return schemas.HomeOut(overall_balance_paise=0, groups=[])

    group_ids = [m.group_id for m in memberships]
    groups = db.query(models.Group).filter(models.Group.group_id.in_(group_ids)).all()
    group_map = {g.group_id: g for g in groups}

    member_counts_rows = (
        db.query(models.GroupMember.group_id, func.count(models.GroupMember.member_id))
        .filter(models.GroupMember.group_id.in_(group_ids))
        .group_by(models.GroupMember.group_id)
        .all()
    )
    member_counts = {gid: count for gid, count in member_counts_rows}

    search_term = search.strip().lower() if search else ""
    overall_balance = 0
    cards: List[schemas.GroupCardOut] = []

    for m in memberships:
        group = group_map.get(m.group_id)
        if not group:
            continue

        balances = _compute_group_net_balances(db, group.group_id)
        my_net = balances.get(m.member_id, 0)
        overall_balance += my_net

        if search_term and search_term not in group.name.lower():
            continue

        cards.append(
            schemas.GroupCardOut(
                group_id=group.group_id,
                name=group.name,
                currency=group.currency,
                invite_code=group.invite_code,
                member_count=member_counts.get(group.group_id, 0),
                created_at=group.created_at,
                is_important=m.is_important,
                my_net_balance_paise=my_net,
            )
        )

    # Pinned groups first, then newest groups
    cards.sort(
        key=lambda c: (c.is_important, _to_utc_aware(c.created_at)),
        reverse=True,
    )
    return schemas.HomeOut(overall_balance_paise=overall_balance, groups=cards)


@app.post("/groups", response_model=schemas.GroupDetailOut)
def create_group(payload: schemas.GroupCreate, db: Session = Depends(database.get_db)):
    creator = _get_active_user(db, payload.created_by)
    creator_name = payload.creator_display_name or creator.nickname

    if creator_name.lower() in {p.lower() for p in payload.participants}:
        raise HTTPException(
            status_code=400,
            detail=f"Duplicate participant name in group: '{creator_name}'.",
        )

    new_group = models.Group(
        name=payload.name,
        currency=payload.currency,
        invite_code=_generate_invite_code(db),
        created_by=creator.user_id,
    )
    db.add(new_group)
    db.flush()

    creator_membership = models.GroupMember(
        group_id=new_group.group_id,
        user_id=creator.user_id,
        display_name=creator_name,
        is_important=False,
    )
    db.add(creator_membership)

    for participant_name in payload.participants:
        db.add(
            models.GroupMember(
                group_id=new_group.group_id,
                user_id=None,
                display_name=participant_name,
                is_important=False,
            )
        )

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=409, detail="Could not create group due to duplicate data."
        )

    db.refresh(new_group)
    db.refresh(creator_membership)
    return _build_group_detail(db, new_group, creator_membership)


@app.get("/groups/join/preview", response_model=schemas.JoinPreviewOut)
def preview_join_group(
    invite_code: str = Query(...),
    user_id: int = Query(...),
    db: Session = Depends(database.get_db),
):
    _get_active_user(db, user_id)
    code = _extract_invite_code(invite_code)
    if not code:
        raise HTTPException(
            status_code=400, detail="Enter a valid 6-digit invite code or link."
        )

    group = db.query(models.Group).filter(models.Group.invite_code == code).first()
    if not group:
        raise HTTPException(status_code=404, detail="Invalid 6-digit invite code.")

    already_joined = (
        db.query(models.GroupMember)
        .filter(
            models.GroupMember.group_id == group.group_id,
            models.GroupMember.user_id == user_id,
        )
        .first()
        is not None
    )

    unclaimed = (
        []
        if already_joined
        else (
            db.query(models.GroupMember)
            .filter(
                models.GroupMember.group_id == group.group_id,
                models.GroupMember.user_id.is_(None),
            )
            .order_by(models.GroupMember.member_id.asc())
            .all()
        )
    )

    return schemas.JoinPreviewOut(
        group_id=group.group_id,
        name=group.name,
        currency=group.currency,
        invite_code=group.invite_code,
        already_joined=already_joined,
        unclaimed_members=[_member_to_out(m, {}) for m in unclaimed],
        can_join_as_new=not already_joined,
    )


@app.post("/groups/join", response_model=schemas.GroupDetailOut)
def join_group(payload: schemas.GroupJoin, db: Session = Depends(database.get_db)):
    user = _get_active_user(db, payload.user_id)
    code = _extract_invite_code(payload.invite_code)
    if not code:
        raise HTTPException(
            status_code=400, detail="Enter a valid 6-digit invite code or link."
        )

    group = db.query(models.Group).filter(models.Group.invite_code == code).first()
    if not group:
        raise HTTPException(status_code=404, detail="Invalid 6-digit invite code.")

    already = (
        db.query(models.GroupMember)
        .filter(
            models.GroupMember.group_id == group.group_id,
            models.GroupMember.user_id == user.user_id,
        )
        .first()
    )
    if already:
        raise HTTPException(
            status_code=400, detail="You have already joined this group."
        )

    if payload.claim_member_id is not None:
        slot = (
            db.query(models.GroupMember)
            .filter(
                models.GroupMember.member_id == payload.claim_member_id,
                models.GroupMember.group_id == group.group_id,
            )
            .first()
        )
        if not slot:
            raise HTTPException(
                status_code=404, detail="Selected participant not found in this group."
            )
        if slot.user_id is not None:
            raise HTTPException(
                status_code=400, detail="That participant has already been claimed."
            )
        # Keep slot.display_name unchanged so the creator's chosen name stays locked
        slot.user_id = user.user_id
        membership = slot
    else:
        chosen_name = payload.display_name or user.nickname
        name_taken = (
            db.query(models.GroupMember)
            .filter(
                models.GroupMember.group_id == group.group_id,
                func.lower(models.GroupMember.display_name) == chosen_name.lower(),
            )
            .first()
        )
        if name_taken:
            if name_taken.user_id is None:
                raise HTTPException(
                    status_code=400,
                    detail=(
                        f"An unclaimed participant named '{name_taken.display_name}' already exists "
                        "— select that name to claim it, or pick a different name."
                    ),
                )
            raise HTTPException(
                status_code=400,
                detail=(
                    f"The name '{name_taken.display_name}' is already taken in this group "
                    "— please pick a different name."
                ),
            )
        membership = models.GroupMember(
            group_id=group.group_id,
            user_id=user.user_id,
            display_name=chosen_name,
            is_important=False,
        )
        db.add(membership)

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Could not join group. That participant may have just been claimed or that name is already taken.",
        )

    db.refresh(membership)
    return _build_group_detail(db, group, membership)


@app.get("/groups/{group_id}", response_model=schemas.GroupDetailOut)
def get_group(
    group_id: int,
    user_id: int = Query(...),
    db: Session = Depends(database.get_db),
):
    group, membership = _require_group_and_member(db, group_id, user_id)
    return _build_group_detail(db, group, membership)


@app.patch("/groups/{group_id}", response_model=schemas.GroupOut)
def update_group(
    group_id: int,
    payload: schemas.GroupUpdate,
    user_id: int = Query(...),
    db: Session = Depends(database.get_db),
):
    group, _ = _require_group_and_member(db, group_id, user_id)
    updates = payload.model_dump(exclude_unset=True)

    for required_field in ("name", "currency"):
        if required_field in updates and updates[required_field] is None:
            raise HTTPException(
                status_code=400, detail=f"{required_field} cannot be null."
            )

    for field, value in updates.items():
        setattr(group, field, value)

    db.commit()
    db.refresh(group)
    return group


@app.delete("/groups/{group_id}", response_model=schemas.MessageOut)
def delete_group(
    group_id: int,
    user_id: int = Query(...),
    db: Session = Depends(database.get_db),
):
    group, _ = _require_group_and_member(db, group_id, user_id)
    photo_urls = [
        row[0]
        for row in db.query(models.GroupPhoto.image_url)
        .filter(models.GroupPhoto.group_id == group_id)
        .all()
    ]
    db.delete(group)
    db.commit()

    for url in photo_urls:
        _delete_photo_storage_file(url)

    return schemas.MessageOut(message="Group deleted successfully.")


@app.patch("/groups/{group_id}/important", response_model=schemas.MessageOut)
def toggle_group_important(
    group_id: int,
    payload: schemas.GroupImportantUpdate,
    db: Session = Depends(database.get_db),
):
    _, membership = _require_group_and_member(db, group_id, payload.user_id)
    membership.is_important = payload.is_important
    db.commit()
    return schemas.MessageOut(message="Group pin updated.")


@app.post("/groups/{group_id}/participants", response_model=schemas.GroupMemberOut)
def add_participant(
    group_id: int,
    payload: schemas.AddParticipantRequest,
    user_id: int = Query(...),
    db: Session = Depends(database.get_db),
):
    _require_group_and_member(db, group_id, user_id)
    duplicate = (
        db.query(models.GroupMember)
        .filter(
            models.GroupMember.group_id == group_id,
            func.lower(models.GroupMember.display_name) == payload.display_name.lower(),
        )
        .first()
    )
    if duplicate:
        raise HTTPException(
            status_code=400,
            detail=f"A participant named '{payload.display_name}' already exists in this group.",
        )

    new_member = models.GroupMember(
        group_id=group_id,
        user_id=None,
        display_name=payload.display_name,
        is_important=False,
    )
    db.add(new_member)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Participant name already exists.")

    db.refresh(new_member)
    return _member_to_out(new_member, {})


# ---------------------------------------------------------
# 3. Entries, Splits & Expense History (Page 2 & Page 3)
# ---------------------------------------------------------
def _display_name_for_member(
    member: models.GroupMember, user_map: Dict[int, models.User]
) -> str:
    if member.user_id is not None:
        user = user_map.get(member.user_id)
        if user is not None and not user.is_active:
            return "Deleted User"
    return member.display_name


def _load_group_member_context(
    db: Session, group_id: int
) -> tuple[Dict[int, models.GroupMember], Dict[int, models.User]]:
    members = (
        db.query(models.GroupMember)
        .filter(models.GroupMember.group_id == group_id)
        .all()
    )
    member_map = {m.member_id: m for m in members}
    user_map = _load_user_map(db, members)
    return member_map, user_map


def _validate_members_in_group(
    payload: schemas.EntryBase, member_map: Dict[int, models.GroupMember]
) -> None:
    referenced_ids = [p.member_id for p in payload.payers] + [
        s.member_id for s in payload.splits
    ]
    for mid in referenced_ids:
        if mid not in member_map:
            raise HTTPException(
                status_code=400,
                detail=f"Participant member_id {mid} does not belong to this group.",
            )


def _resolve_entry_title(
    payload: schemas.EntryBase,
    member_map: Dict[int, models.GroupMember],
    user_map: Dict[int, models.User],
) -> str:
    if payload.title is not None:
        return payload.title
    from_name = _display_name_for_member(
        member_map[payload.payers[0].member_id], user_map
    )
    to_name = _display_name_for_member(
        member_map[payload.splits[0].member_id], user_map
    )
    return f"Settlement: {from_name} → {to_name}"


def _resolve_entry_date(payload: schemas.EntryBase) -> datetime:
    if payload.entry_date is None:
        return models.utc_now()
    return _to_utc_aware(payload.entry_date)


def _calculate_split_rows(
    payload: schemas.EntryBase,
) -> List[tuple[int, int, Optional[float]]]:
    if payload.entry_type == "TRANSFER":
        return [(payload.splits[0].member_id, payload.total_amount_paise, None)]

    ordered_splits = sorted(payload.splits, key=lambda s: s.member_id)

    if payload.split_type == "EQUALLY":
        count = len(ordered_splits)
        base = payload.total_amount_paise // count
        rem = payload.total_amount_paise % count
        return [
            (s.member_id, base + (1 if idx < rem else 0), None)
            for idx, s in enumerate(ordered_splits)
        ]

    if payload.split_type == "PERCENTAGE":
        total_dec = Decimal(payload.total_amount_paise)
        items = []
        for s in ordered_splits:
            pct_dec = Decimal(str(s.percentage_value))
            raw_exact = (total_dec * pct_dec) / Decimal("100")
            base = int(raw_exact.to_integral_value(rounding=ROUND_FLOOR))
            frac = raw_exact - Decimal(base)
            items.append([s.member_id, base, frac, s.percentage_value])

        rem = payload.total_amount_paise - sum(item[1] for item in items)
        if rem < 0 or rem >= len(items):
            raise HTTPException(
                status_code=400,
                detail="Percentages must add up to exactly 100% for this amount.",
            )

        remainder_order = sorted(
            range(len(items)), key=lambda idx: (-items[idx][2], items[idx][0])
        )
        for idx in remainder_order[:rem]:
            items[idx][1] += 1

        items.sort(key=lambda item: item[0])
        return [(item[0], item[1], item[3]) for item in items]

    # split_type == "AMOUNT"
    return [(s.member_id, s.owed_amount_paise, None) for s in ordered_splits]


def _build_entry_out(
    entry: models.Entry,
    payers: List[models.EntryPayer],
    splits: List[models.EntrySplit],
    member_map: Dict[int, models.GroupMember],
    user_map: Dict[int, models.User],
) -> schemas.EntryOut:
    payers_sorted = sorted(payers, key=lambda p: p.member_id)
    splits_sorted = sorted(splits, key=lambda s: s.member_id)
    return schemas.EntryOut(
        entry_id=entry.entry_id,
        group_id=entry.group_id,
        title=entry.title,
        entry_type=entry.entry_type,
        total_amount_paise=entry.total_amount_paise,
        split_type=entry.split_type,
        entry_date=entry.entry_date,
        created_at=entry.created_at,
        payers=[
            schemas.EntryPayerOut(
                payer_id=p.payer_id,
                member_id=p.member_id,
                user_id=member_map[p.member_id].user_id,
                display_name=_display_name_for_member(
                    member_map[p.member_id], user_map
                ),
                paid_amount_paise=p.paid_amount_paise,
            )
            for p in payers_sorted
        ],
        splits=[
            schemas.EntrySplitOut(
                split_id=s.split_id,
                member_id=s.member_id,
                user_id=member_map[s.member_id].user_id,
                display_name=_display_name_for_member(
                    member_map[s.member_id], user_map
                ),
                owed_amount_paise=s.owed_amount_paise,
                percentage_value=s.percentage_value,
            )
            for s in splits_sorted
        ],
    )


def _fetch_entry_out(
    db: Session,
    entry: models.Entry,
    member_map: Dict[int, models.GroupMember],
    user_map: Dict[int, models.User],
) -> schemas.EntryOut:
    payers = (
        db.query(models.EntryPayer)
        .filter(models.EntryPayer.entry_id == entry.entry_id)
        .all()
    )
    splits = (
        db.query(models.EntrySplit)
        .filter(models.EntrySplit.entry_id == entry.entry_id)
        .all()
    )
    return _build_entry_out(entry, payers, splits, member_map, user_map)


@app.post("/entries", response_model=schemas.EntryOut)
def create_entry(
    payload: schemas.EntryCreate,
    user_id: int = Query(...),
    db: Session = Depends(database.get_db),
):
    _require_group_and_member(db, payload.group_id, user_id)
    member_map, user_map = _load_group_member_context(db, payload.group_id)
    _validate_members_in_group(payload, member_map)

    title = _resolve_entry_title(payload, member_map, user_map)
    entry_date = _resolve_entry_date(payload)
    split_rows = _calculate_split_rows(payload)

    entry = models.Entry(
        group_id=payload.group_id,
        title=title,
        entry_type=payload.entry_type,
        total_amount_paise=payload.total_amount_paise,
        split_type=payload.split_type,
        entry_date=entry_date,
    )
    db.add(entry)
    db.flush()

    for p in payload.payers:
        db.add(
            models.EntryPayer(
                entry_id=entry.entry_id,
                member_id=p.member_id,
                paid_amount_paise=p.paid_amount_paise,
            )
        )

    for member_id, owed_paise, pct_value in split_rows:
        db.add(
            models.EntrySplit(
                entry_id=entry.entry_id,
                member_id=member_id,
                owed_amount_paise=owed_paise,
                percentage_value=pct_value,
            )
        )

    db.commit()
    db.refresh(entry)
    return _fetch_entry_out(db, entry, member_map, user_map)


@app.get("/groups/{group_id}/entries", response_model=schemas.GroupExpensesOut)
def get_group_entries(
    group_id: int,
    user_id: int = Query(...),
    search: Optional[str] = Query(default=None),
    db: Session = Depends(database.get_db),
):
    _, membership = _require_group_and_member(db, group_id, user_id)
    entries = (
        db.query(models.Entry)
        .filter(models.Entry.group_id == group_id)
        .order_by(models.Entry.entry_date.desc(), models.Entry.entry_id.desc())
        .all()
    )
    if not entries:
        return schemas.GroupExpensesOut(
            group_id=group_id,
            paid_by_me_paise=0,
            my_expenses_paise=0,
            total_expenses_paise=0,
            entries=[],
        )

    entry_ids = [e.entry_id for e in entries]
    payers = (
        db.query(models.EntryPayer)
        .filter(models.EntryPayer.entry_id.in_(entry_ids))
        .all()
    )
    splits = (
        db.query(models.EntrySplit)
        .filter(models.EntrySplit.entry_id.in_(entry_ids))
        .all()
    )

    payers_by_entry: Dict[int, List[models.EntryPayer]] = {}
    for p in payers:
        payers_by_entry.setdefault(p.entry_id, []).append(p)

    splits_by_entry: Dict[int, List[models.EntrySplit]] = {}
    for s in splits:
        splits_by_entry.setdefault(s.entry_id, []).append(s)

    member_map, user_map = _load_group_member_context(db, group_id)
    search_term = search.strip().lower() if search else ""

    paid_by_me = 0
    my_expenses = 0
    total_expenses = 0
    entry_outs: List[schemas.EntryOut] = []

    for e in entries:
        e_payers = payers_by_entry.get(e.entry_id, [])
        e_splits = splits_by_entry.get(e.entry_id, [])

        # Transfers settle debts and do not inflate group spending totals
        if e.entry_type in ("EXPENSE", "INCOME"):
            sign = 1 if e.entry_type == "EXPENSE" else -1
            total_expenses += sign * e.total_amount_paise
            for p in e_payers:
                if p.member_id == membership.member_id:
                    paid_by_me += sign * p.paid_amount_paise
            for s in e_splits:
                if s.member_id == membership.member_id:
                    my_expenses += sign * s.owed_amount_paise

        if search_term and search_term not in e.title.lower():
            continue

        entry_outs.append(
            _build_entry_out(e, e_payers, e_splits, member_map, user_map)
        )

    return schemas.GroupExpensesOut(
        group_id=group_id,
        paid_by_me_paise=paid_by_me,
        my_expenses_paise=my_expenses,
        total_expenses_paise=total_expenses,
        entries=entry_outs,
    )


@app.get("/entries/{entry_id}", response_model=schemas.EntryOut)
def get_entry(
    entry_id: int,
    user_id: int = Query(...),
    db: Session = Depends(database.get_db),
):
    entry = db.query(models.Entry).filter(models.Entry.entry_id == entry_id).first()
    if not entry:
        raise HTTPException(status_code=404, detail="Entry not found.")
    _require_group_and_member(db, entry.group_id, user_id)
    member_map, user_map = _load_group_member_context(db, entry.group_id)
    return _fetch_entry_out(db, entry, member_map, user_map)


@app.put("/entries/{entry_id}", response_model=schemas.EntryOut)
def update_entry(
    entry_id: int,
    payload: schemas.EntryUpdate,
    user_id: int = Query(...),
    db: Session = Depends(database.get_db),
):
    entry = db.query(models.Entry).filter(models.Entry.entry_id == entry_id).first()
    if not entry:
        raise HTTPException(status_code=404, detail="Entry not found.")
    _require_group_and_member(db, entry.group_id, user_id)

    member_map, user_map = _load_group_member_context(db, entry.group_id)
    _validate_members_in_group(payload, member_map)

    title = _resolve_entry_title(payload, member_map, user_map)
    entry_date = _resolve_entry_date(payload)
    split_rows = _calculate_split_rows(payload)

    entry.title = title
    entry.entry_type = payload.entry_type
    entry.total_amount_paise = payload.total_amount_paise
    entry.split_type = payload.split_type
    entry.entry_date = entry_date

    db.query(models.EntryPayer).filter(
        models.EntryPayer.entry_id == entry.entry_id
    ).delete(synchronize_session=False)
    db.query(models.EntrySplit).filter(
        models.EntrySplit.entry_id == entry.entry_id
    ).delete(synchronize_session=False)
    db.flush()

    for p in payload.payers:
        db.add(
            models.EntryPayer(
                entry_id=entry.entry_id,
                member_id=p.member_id,
                paid_amount_paise=p.paid_amount_paise,
            )
        )

    for member_id, owed_paise, pct_value in split_rows:
        db.add(
            models.EntrySplit(
                entry_id=entry.entry_id,
                member_id=member_id,
                owed_amount_paise=owed_paise,
                percentage_value=pct_value,
            )
        )

    db.commit()
    db.refresh(entry)
    return _fetch_entry_out(db, entry, member_map, user_map)


@app.delete("/entries/{entry_id}", response_model=schemas.MessageOut)
def delete_entry(
    entry_id: int,
    user_id: int = Query(...),
    db: Session = Depends(database.get_db),
):
    entry = db.query(models.Entry).filter(models.Entry.entry_id == entry_id).first()
    if not entry:
        raise HTTPException(status_code=404, detail="Entry not found.")
    _require_group_and_member(db, entry.group_id, user_id)

    db.delete(entry)
    db.commit()
    return schemas.MessageOut(message="Entry deleted successfully.")


# ---------------------------------------------------------
# 4. Balances & Greedy Settle-Up (Page 2 — Includes to_upi_id)
# ---------------------------------------------------------
def _simplify_debts(
    net_balances: Dict[int, int],
) -> List[tuple[int, int, int]]:
    creditors: List[tuple[int, int]] = []  # (-amount_paise, member_id)
    debtors: List[tuple[int, int]] = []    # (negative net_paise, member_id)

    for member_id, net in net_balances.items():
        if net > 0:
            heapq.heappush(creditors, (-net, member_id))
        elif net < 0:
            heapq.heappush(debtors, (net, member_id))

    transfers: List[tuple[int, int, int]] = []
    while creditors and debtors:
        neg_credit, creditor_id = heapq.heappop(creditors)
        neg_debt, debtor_id = heapq.heappop(debtors)

        credit = -neg_credit
        debt = -neg_debt
        transfer_amount = min(credit, debt)

        transfers.append((debtor_id, creditor_id, transfer_amount))

        leftover_credit = credit - transfer_amount
        leftover_debt = debt - transfer_amount

        if leftover_credit > 0:
            heapq.heappush(creditors, (-leftover_credit, creditor_id))
        if leftover_debt > 0:
            heapq.heappush(debtors, (-leftover_debt, debtor_id))

    return transfers


@app.get("/groups/{group_id}/balances", response_model=schemas.GroupBalancesOut)
def get_group_balances(
    group_id: int,
    user_id: int = Query(...),
    db: Session = Depends(database.get_db),
):
    _, membership = _require_group_and_member(db, group_id, user_id)
    member_map, user_map = _load_group_member_context(db, group_id)

    paid_map: Dict[int, int] = {}
    share_map: Dict[int, int] = {}

    entries = db.query(models.Entry).filter(models.Entry.group_id == group_id).all()
    if entries:
        entry_type_map = {e.entry_id: e.entry_type for e in entries}
        entry_ids = list(entry_type_map.keys())

        payers = (
            db.query(models.EntryPayer)
            .filter(models.EntryPayer.entry_id.in_(entry_ids))
            .all()
        )
        for p in payers:
            sign = -1 if entry_type_map[p.entry_id] == "INCOME" else 1
            paid_map[p.member_id] = paid_map.get(p.member_id, 0) + (
                sign * p.paid_amount_paise
            )

        splits = (
            db.query(models.EntrySplit)
            .filter(models.EntrySplit.entry_id.in_(entry_ids))
            .all()
        )
        for s in splits:
            sign = -1 if entry_type_map[s.entry_id] == "INCOME" else 1
            share_map[s.member_id] = share_map.get(s.member_id, 0) + (
                sign * s.owed_amount_paise
            )

    net_balances: Dict[int, int] = {}
    member_balances: List[schemas.MemberBalanceOut] = []

    for mid in sorted(member_map.keys()):
        member = member_map[mid]
        user = user_map.get(member.user_id) if member.user_id is not None else None
        is_claimed = member.user_id is not None
        is_active = True if not is_claimed else (user is not None and user.is_active)

        paid_paise = paid_map.get(mid, 0)
        share_paise = share_map.get(mid, 0)
        net_paise = paid_paise - share_paise
        net_balances[mid] = net_paise

        member_balances.append(
            schemas.MemberBalanceOut(
                member_id=mid,
                user_id=member.user_id,
                display_name=_display_name_for_member(member, user_map),
                is_claimed=is_claimed,
                is_active=is_active,
                paid_paise=paid_paise,
                share_paise=share_paise,
                net_balance_paise=net_paise,
            )
        )

    if sum(net_balances.values()) != 0:
        raise HTTPException(
            status_code=500,
            detail="Group balances do not sum to zero. Check ledger entries.",
        )

    raw_transfers = _simplify_debts(net_balances)
    my_transfers: List[schemas.TransferSuggestionOut] = []
    other_transfers: List[schemas.TransferSuggestionOut] = []

    for from_mid, to_mid, amount_paise in raw_transfers:
        from_member = member_map[from_mid]
        to_member = member_map[to_mid]
        to_user = (
            user_map.get(to_member.user_id)
            if to_member.user_id is not None
            else None
        )
        to_upi_id = (
            to_user.upi_id if (to_user is not None and to_user.is_active) else None
        )

        suggestion = schemas.TransferSuggestionOut(
            from_member_id=from_mid,
            from_user_id=from_member.user_id,
            from_display_name=_display_name_for_member(from_member, user_map),
            to_member_id=to_mid,
            to_user_id=to_member.user_id,
            to_display_name=_display_name_for_member(to_member, user_map),
            to_upi_id=to_upi_id,
            amount_paise=amount_paise,
        )

        if from_mid == membership.member_id or to_mid == membership.member_id:
            my_transfers.append(suggestion)
        else:
            other_transfers.append(suggestion)

    return schemas.GroupBalancesOut(
        group_id=group_id,
        my_net_balance_paise=net_balances.get(membership.member_id, 0),
        member_balances=member_balances,
        my_transfers=my_transfers,
        other_transfers=other_transfers,
    )


# ---------------------------------------------------------
# 5. Photos / Bills Tab (Page 2 — Tab 3)
# ---------------------------------------------------------
def _photo_to_out(
    db: Session,
    photo: models.GroupPhoto,
    member_name_by_user: Optional[Dict[int, str]] = None,
    user_map: Optional[Dict[int, models.User]] = None,
) -> schemas.PhotoOut:
    if user_map is not None:
        uploader = user_map.get(photo.uploaded_by)
    else:
        uploader = (
            db.query(models.User)
            .filter(models.User.user_id == photo.uploaded_by)
            .first()
        )

    if not uploader or not uploader.is_active:
        uploader_name = "Deleted User"
    elif member_name_by_user and photo.uploaded_by in member_name_by_user:
        uploader_name = member_name_by_user[photo.uploaded_by]
    else:
        member = (
            db.query(models.GroupMember)
            .filter(
                models.GroupMember.group_id == photo.group_id,
                models.GroupMember.user_id == photo.uploaded_by,
            )
            .first()
        )
        uploader_name = member.display_name if member else uploader.nickname

    s3_prefix = f"{S3_ENDPOINT}/{S3_BUCKET}/" if USE_S3_STORAGE else ""
    display_url = (
        f"/photos/{photo.photo_id}/image"
        if s3_prefix and photo.image_url.startswith(s3_prefix)
        else photo.image_url
    )

    return schemas.PhotoOut(
        photo_id=photo.photo_id,
        group_id=photo.group_id,
        uploaded_by=photo.uploaded_by,
        uploaded_by_name=uploader_name,
        image_url=display_url,
        caption=photo.caption,
        uploaded_at=photo.uploaded_at,
    )


@app.post("/groups/{group_id}/photos", response_model=schemas.PhotoOut)
async def upload_group_photo(
    group_id: int,
    user_id: int = Form(...),
    caption: Optional[str] = Form(default=None),
    file: UploadFile = File(...),
    db: Session = Depends(database.get_db),
):
    _, membership = _require_group_and_member(db, group_id, user_id)

    raw_content_type = (file.content_type or "").split(";", 1)[0].strip().lower()
    ext = os.path.splitext(file.filename or "")[1].lower()
    if ext not in ALLOWED_IMAGE_EXTENSIONS:
        fallback_ext = ALLOWED_IMAGE_MIME_TO_EXT.get(raw_content_type)
        if fallback_ext:
            ext = fallback_ext
        else:
            raise HTTPException(
                status_code=400,
                detail="Only image files (.jpg, .png, .webp, .gif) are supported.",
            )

    contents = await file.read(MAX_PHOTO_BYTES + 1)
    if not contents:
        raise HTTPException(status_code=400, detail="Uploaded image file is empty.")
    if len(contents) > MAX_PHOTO_BYTES:
        raise HTTPException(status_code=400, detail="Image must be smaller than 8 MB.")

    filename = f"{uuid.uuid4().hex}{ext}"

    if USE_S3_STORAGE:
        object_key = f"groups/{group_id}/{filename}"
        content_type = (
            raw_content_type
            if raw_content_type in ALLOWED_IMAGE_MIME_TO_EXT
            else (mimetypes.guess_type(filename)[0] or "application/octet-stream")
        )
        try:
            _get_s3_client().put_object(
                Bucket=S3_BUCKET,
                Key=object_key,
                Body=contents,
                ContentType=content_type,
                CacheControl="public, max-age=31536000, immutable",
            )
        except (BotoCoreError, ClientError) as exc:
            print(f"[S3 UPLOAD ERROR] {exc}")
            raise HTTPException(
                status_code=502,
                detail="Could not upload receipt image to cloud storage.",
            )
        image_url = f"{S3_ENDPOINT}/{S3_BUCKET}/{object_key}"
    else:
        filepath = os.path.join(UPLOAD_DIR, filename)
        with open(filepath, "wb") as f:
            f.write(contents)
        image_url = f"/uploads/{filename}"

    clean_caption = caption.strip() if caption and caption.strip() else None

    new_photo = models.GroupPhoto(
        group_id=group_id,
        uploaded_by=user_id,
        image_url=image_url,
        caption=clean_caption,
    )
    try:
        db.add(new_photo)
        db.commit()
    except Exception:
        db.rollback()
        _delete_photo_storage_file(image_url)
        raise

    db.refresh(new_photo)
    return _photo_to_out(db, new_photo, {user_id: membership.display_name})


@app.get("/groups/{group_id}/photos", response_model=List[schemas.PhotoOut])
def list_group_photos(
    group_id: int,
    user_id: int = Query(...),
    db: Session = Depends(database.get_db),
):
    _get_active_user(db, user_id)
    group = db.query(models.Group).filter(models.Group.group_id == group_id).first()
    if not group:
        raise HTTPException(status_code=404, detail="Group not found.")

    members = (
        db.query(models.GroupMember)
        .filter(models.GroupMember.group_id == group_id)
        .all()
    )
    member_name_by_user = {
        m.user_id: m.display_name for m in members if m.user_id is not None
    }
    if user_id not in member_name_by_user:
        raise HTTPException(
            status_code=403, detail="You are not a member of this group."
        )

    photos = (
        db.query(models.GroupPhoto)
        .filter(models.GroupPhoto.group_id == group_id)
        .order_by(models.GroupPhoto.uploaded_at.desc(), models.GroupPhoto.photo_id.desc())
        .all()
    )
    if not photos:
        return []

    uploader_ids = {p.uploaded_by for p in photos}
    uploaders = (
        db.query(models.User).filter(models.User.user_id.in_(uploader_ids)).all()
    )
    user_map = {u.user_id: u for u in uploaders}

    return [_photo_to_out(db, p, member_name_by_user, user_map) for p in photos]


@app.get("/photos/{photo_id}/image")
def get_group_photo_image(
    photo_id: int,
    db: Session = Depends(database.get_db),
):
    photo = (
        db.query(models.GroupPhoto)
        .filter(models.GroupPhoto.photo_id == photo_id)
        .first()
    )
    if not photo:
        raise HTTPException(status_code=404, detail="Photo not found.")

    s3_prefix = f"{S3_ENDPOINT}/{S3_BUCKET}/" if USE_S3_STORAGE else ""
    if not (s3_prefix and photo.image_url.startswith(s3_prefix)):
        raise HTTPException(
            status_code=404, detail="Image not stored in cloud storage."
        )

    object_key = photo.image_url[len(s3_prefix) :]
    if not object_key:
        raise HTTPException(status_code=404, detail="Image key is missing.")

    try:
        obj = _get_s3_client().get_object(Bucket=S3_BUCKET, Key=object_key)
    except ClientError as exc:
        code = exc.response.get("Error", {}).get("Code", "")
        if code in {"NoSuchKey", "404", "NotFound"}:
            raise HTTPException(status_code=404, detail="Image not found in storage.")
        print(f"[S3 FETCH ERROR] {exc}")
        raise HTTPException(status_code=502, detail="Could not load receipt image.")
    except BotoCoreError as exc:
        print(f"[S3 FETCH ERROR] {exc}")
        raise HTTPException(status_code=502, detail="Could not load receipt image.")

    body = obj["Body"]
    raw_content_type = (
        (obj.get("ContentType") or "").split(";", 1)[0].strip().lower()
    )
    if raw_content_type == "image/jpg":
        content_type = "image/jpeg"
    elif raw_content_type in ALLOWED_IMAGE_MIME_TO_EXT:
        content_type = raw_content_type
    else:
        guessed_type = (mimetypes.guess_type(object_key)[0] or "").lower()
        content_type = (
            guessed_type
            if guessed_type in ALLOWED_IMAGE_MIME_TO_EXT
            else "application/octet-stream"
        )

    def stream_body():
        try:
            yield from body.iter_chunks(chunk_size=65536)
        finally:
            body.close()

    return StreamingResponse(
        stream_body(),
        media_type=content_type,
        headers={
            "Cache-Control": "public, max-age=31536000, immutable",
            "X-Content-Type-Options": "nosniff",
        },
    )


@app.delete("/photos/{photo_id}", response_model=schemas.MessageOut)
def delete_group_photo(
    photo_id: int,
    user_id: int = Query(...),
    db: Session = Depends(database.get_db),
):
    _get_active_user(db, user_id)
    photo = (
        db.query(models.GroupPhoto)
        .filter(models.GroupPhoto.photo_id == photo_id)
        .first()
    )
    if not photo:
        raise HTTPException(status_code=404, detail="Photo not found.")

    membership = (
        db.query(models.GroupMember)
        .filter(
            models.GroupMember.group_id == photo.group_id,
            models.GroupMember.user_id == user_id,
        )
        .first()
    )
    if not membership:
        raise HTTPException(
            status_code=403, detail="You are not a member of this group."
        )

    image_url = photo.image_url
    db.delete(photo)
    db.commit()

    _delete_photo_storage_file(image_url)
    return schemas.MessageOut(message="Photo deleted.")


# ---------------------------------------------------------
# 6. Review / Feedback (Saves to DB + Emails Developer)
# ---------------------------------------------------------
@app.post("/feedback", response_model=schemas.FeedbackOut)
def create_feedback(
    payload: schemas.FeedbackCreate,
    db: Session = Depends(database.get_db),
):
    user = _get_active_user(db, payload.user_id)

    entry = models.Feedback(
        user_id=user.user_id,
        rating=payload.rating,
        message=payload.message,
    )
    db.add(entry)
    db.commit()
    db.refresh(entry)

    _send_feedback_email(user, entry.rating, entry.message)
    return entry


@app.get("/feedback", response_model=List[schemas.FeedbackOut])
def list_feedback(
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(database.get_db),
):
    return (
        db.query(models.Feedback)
        .order_by(
            models.Feedback.created_at.desc(),
            models.Feedback.feedback_id.desc(),
        )
        .limit(limit)
        .all()
    )