from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import secrets
from typing import Dict, List, Optional

from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

import database
import models
import schemas

# Build all 8 tables in SQLite automatically on startup
models.Base.metadata.create_all(bind=database.engine)

app = FastAPI(title="Expense Splitter API")

# Allows your React frontend to talk to this backend during local development
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

OTP_EXPIRE_MINUTES = 10
INVITE_ALPHABET = "0123456789"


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

    db.commit()
    print(f"[TEST MODE OTP] {payload.email} -> {otp}")
    return schemas.SendOtpResponse(
        message="OTP sent (test mode: returned in debug_otp and terminal).",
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
    user_id: int, payload: schemas.UserUpdate, db: Session = Depends(database.get_db)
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
    if not group or not hmac.compare_digest(group.invite_code, code):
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
    if not group or not hmac.compare_digest(group.invite_code, code):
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
    db.delete(group)
    db.commit()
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