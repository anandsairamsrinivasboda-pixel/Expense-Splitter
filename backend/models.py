from datetime import datetime, timezone
from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    UniqueConstraint,
)
from database import Base


def utc_now():
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"

    user_id = Column(Integer, primary_key=True, index=True)
    full_name = Column(String, nullable=False)
    nickname = Column(String, nullable=False)
    email = Column(String, unique=True, index=True, nullable=False)
    password_hash = Column(String, nullable=True)
    otp_code = Column(String, nullable=True)
    otp_expires_at = Column(DateTime, nullable=True)
    is_verified = Column(Boolean, default=False, nullable=False)
    upi_id = Column(String, nullable=True)
    preferred_upi_app = Column(String, nullable=True)
    notifications_enabled = Column(Boolean, default=True, nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime, default=utc_now)


class Group(Base):
    __tablename__ = "groups"

    group_id = Column(Integer, primary_key=True, index=True)
    name = Column(String, nullable=False)
    currency = Column(String, default="INR", nullable=False)
    invite_code = Column(String, unique=True, index=True, nullable=False)
    created_by = Column(Integer, ForeignKey("users.user_id"), nullable=False)
    created_at = Column(DateTime, default=utc_now)


class GroupMember(Base):
    __tablename__ = "group_members"
    __table_args__ = (
        UniqueConstraint("group_id", "user_id", name="uq_group_member_user"),
        UniqueConstraint("group_id", "display_name", name="uq_group_member_name"),
    )

    member_id = Column(Integer, primary_key=True, index=True)
    group_id = Column(Integer, ForeignKey("groups.group_id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.user_id"), nullable=True, index=True)
    display_name = Column(String, nullable=False)
    is_important = Column(Boolean, default=False, nullable=False)
    joined_at = Column(DateTime, default=utc_now)


class Entry(Base):
    __tablename__ = "entries"

    entry_id = Column(Integer, primary_key=True, index=True)
    group_id = Column(Integer, ForeignKey("groups.group_id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String, nullable=False)
    entry_type = Column(String, nullable=False, default="EXPENSE")
    total_amount_paise = Column(Integer, nullable=False)
    split_type = Column(String, nullable=False, default="EQUALLY")
    entry_date = Column(DateTime, nullable=False, default=utc_now)
    created_at = Column(DateTime, default=utc_now)


class EntryPayer(Base):
    __tablename__ = "entry_payers"
    __table_args__ = (
        UniqueConstraint("entry_id", "member_id", name="uq_entry_payer_member"),
    )

    payer_id = Column(Integer, primary_key=True, index=True)
    entry_id = Column(Integer, ForeignKey("entries.entry_id", ondelete="CASCADE"), nullable=False, index=True)
    member_id = Column(Integer, ForeignKey("group_members.member_id", ondelete="CASCADE"), nullable=False, index=True)
    paid_amount_paise = Column(Integer, nullable=False)


class EntrySplit(Base):
    __tablename__ = "entry_splits"
    __table_args__ = (
        UniqueConstraint("entry_id", "member_id", name="uq_entry_split_member"),
    )

    split_id = Column(Integer, primary_key=True, index=True)
    entry_id = Column(Integer, ForeignKey("entries.entry_id", ondelete="CASCADE"), nullable=False, index=True)
    member_id = Column(Integer, ForeignKey("group_members.member_id", ondelete="CASCADE"), nullable=False, index=True)
    owed_amount_paise = Column(Integer, nullable=False)
    percentage_value = Column(Float, nullable=True)


class GroupPhoto(Base):
    __tablename__ = "group_photos"

    photo_id = Column(Integer, primary_key=True, index=True)
    group_id = Column(Integer, ForeignKey("groups.group_id", ondelete="CASCADE"), nullable=False, index=True)
    uploaded_by = Column(Integer, ForeignKey("users.user_id"), nullable=False)
    image_url = Column(String, nullable=False)
    caption = Column(String, nullable=True)
    uploaded_at = Column(DateTime, default=utc_now)


class Feedback(Base):
    __tablename__ = "feedback"

    feedback_id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.user_id"), nullable=False)
    rating = Column(Integer, nullable=True)
    message = Column(String, nullable=False)
    created_at = Column(DateTime, default=utc_now)