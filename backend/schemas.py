from datetime import datetime
from decimal import Decimal
from typing import List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

EntryType = Literal["EXPENSE", "INCOME", "TRANSFER"]
SplitType = Literal["EQUALLY", "PERCENTAGE", "AMOUNT"]
UpiApp = Literal["PhonePe","BHIM","Google Pay", "Paytm", "FamPay", "Ask every time"]


def _clean_email(value: str) -> str:
    cleaned = value.strip().lower()
    if any(ch.isspace() for ch in cleaned) or cleaned.count("@") != 1:
        raise ValueError("Enter a valid email address.")
    local, _, domain = cleaned.partition("@")
    if (
        not local
        or "." not in domain
        or domain.startswith(".")
        or domain.endswith(".")
        or ".." in domain
    ):
        raise ValueError("Enter a valid email address.")
    return cleaned


def _clean_required_text(value: str, label: str) -> str:
    cleaned = value.strip()
    if not cleaned:
        raise ValueError(f"{label} cannot be empty.")
    return cleaned


def _clean_nickname(value: str) -> str:
    cleaned = value.strip()
    if not (2 <= len(cleaned) <= 20):
        raise ValueError("Public nickname must be 2 to 20 characters.")
    return cleaned


def _clean_display_name(value: str) -> str:
    cleaned = value.strip()
    if not (1 <= len(cleaned) <= 25):
        raise ValueError("Participant name must be 1 to 25 characters.")
    return cleaned


class MessageOut(BaseModel):
    message: str


# ---------------------------------------------------------
# 1. Account & Profile (users)
# ---------------------------------------------------------
class SendOtpRequest(BaseModel):
    full_name: str
    nickname: str
    email: str

    @field_validator("full_name")
    @classmethod
    def check_full_name(cls, v: str) -> str:
        return _clean_required_text(v, "Full name")

    @field_validator("nickname")
    @classmethod
    def check_nickname(cls, v: str) -> str:
        return _clean_nickname(v)

    @field_validator("email")
    @classmethod
    def check_email(cls, v: str) -> str:
        return _clean_email(v)


class SendOtpResponse(BaseModel):
    message: str
    debug_otp: Optional[str] = None


class VerifyOtpRequest(BaseModel):
    email: str
    otp_code: str

    @field_validator("email")
    @classmethod
    def check_email(cls, v: str) -> str:
        return _clean_email(v)

    @field_validator("otp_code")
    @classmethod
    def check_otp(cls, v: str) -> str:
        cleaned = v.strip()
        if not (len(cleaned) == 6 and cleaned.isascii() and cleaned.isdigit()):
            raise ValueError("OTP must be a 6-digit number.")
        return cleaned


class SetPasswordRequest(BaseModel):
    email: str
    password: str = Field(min_length=6)
    confirm_password: str

    @field_validator("email")
    @classmethod
    def check_email(cls, v: str) -> str:
        return _clean_email(v)

    @model_validator(mode="after")
    def passwords_match(self):
        if self.password != self.confirm_password:
            raise ValueError("Passwords do not match.")
        return self


class UserLogin(BaseModel):
    email: str
    password: str = Field(min_length=1)

    @field_validator("email")
    @classmethod
    def check_email(cls, v: str) -> str:
        return _clean_email(v)


class UserUpdate(BaseModel):
    full_name: Optional[str] = None
    nickname: Optional[str] = None
    upi_id: Optional[str] = None
    preferred_upi_app: Optional[UpiApp] = None
    notifications_enabled: Optional[bool] = None

    @field_validator("full_name")
    @classmethod
    def check_full_name(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        return _clean_required_text(v, "Full name")

    @field_validator("nickname")
    @classmethod
    def check_nickname(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        return _clean_nickname(v)

    @field_validator("upi_id")
    @classmethod
    def check_upi(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        cleaned = v.strip()
        if not cleaned:
            return None
        parts = cleaned.split("@")
        if (
            any(ch.isspace() for ch in cleaned)
            or len(parts) != 2
            or not parts[0]
            or not parts[1]
        ):
            raise ValueError("Enter a valid UPI ID (e.g., name@ybl).")
        return cleaned


class UserOut(BaseModel):
    user_id: int
    full_name: str
    nickname: str
    email: str
    is_verified: bool
    upi_id: Optional[str] = None
    preferred_upi_app: Optional[str] = None
    notifications_enabled: bool
    is_active: bool
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


# ---------------------------------------------------------
# 2. Groups & Tricount-Style Participants (groups, group_members)
# ---------------------------------------------------------
class GroupCreate(BaseModel):
    name: str
    currency: str = "INR"
    created_by: int
    creator_display_name: Optional[str] = None
    participants: List[str] = Field(default_factory=list)

    @field_validator("name")
    @classmethod
    def check_name(cls, v: str) -> str:
        return _clean_required_text(v, "Group name")

    @field_validator("currency")
    @classmethod
    def check_currency(cls, v: str) -> str:
        return _clean_required_text(v, "Currency").upper()

    @field_validator("creator_display_name")
    @classmethod
    def check_creator_name(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        cleaned = v.strip()
        if not cleaned:
            return None
        return _clean_display_name(cleaned)

    @field_validator("participants")
    @classmethod
    def check_participants(cls, v: List[str]) -> List[str]:
        return [_clean_display_name(item) for item in v]

    @model_validator(mode="after")
    def no_duplicate_participant_names(self):
        seen = set()
        if self.creator_display_name is not None:
            seen.add(self.creator_display_name.lower())

        for name in self.participants:
            key = name.lower()
            if key in seen:
                raise ValueError(f"Duplicate participant name in group: '{name}'.")
            seen.add(key)
        return self


class GroupUpdate(BaseModel):
    name: Optional[str] = None
    currency: Optional[str] = None

    @field_validator("name")
    @classmethod
    def check_name(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        return _clean_required_text(v, "Group name")

    @field_validator("currency")
    @classmethod
    def check_currency(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        return _clean_required_text(v, "Currency").upper()


class AddParticipantRequest(BaseModel):
    display_name: str

    @field_validator("display_name")
    @classmethod
    def check_display_name(cls, v: str) -> str:
        return _clean_display_name(v)


class GroupMemberOut(BaseModel):
    member_id: int
    group_id: int
    user_id: Optional[int] = None
    display_name: str
    is_claimed: bool
    is_active: bool
    upi_id: Optional[str] = None
    joined_at: datetime

    model_config = ConfigDict(from_attributes=True)


class JoinPreviewOut(BaseModel):
    group_id: int
    name: str
    currency: str
    invite_code: str
    already_joined: bool
    unclaimed_members: List[GroupMemberOut]
    can_join_as_new: bool = True


class GroupJoin(BaseModel):
    invite_code: str
    user_id: int
    claim_member_id: Optional[int] = None
    display_name: Optional[str] = None

    @field_validator("invite_code")
    @classmethod
    def check_invite_code(cls, v: str) -> str:
        text = _clean_required_text(v, "Invite link or code")
        text = text.split("?")[0].split("#")[0].rstrip("/")
        if "/" in text:
            text = text.split("/")[-1]
        code = text.strip()
        if not (len(code) == 6 and code.isascii() and code.isdigit()):
            raise ValueError("Invite code must be a 6-digit number.")
        return code

    @field_validator("display_name")
    @classmethod
    def check_display_name(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        cleaned = v.strip()
        if not cleaned:
            return None
        return _clean_display_name(cleaned)

    @model_validator(mode="after")
    def validate_join_choice(self):
        if self.claim_member_id is not None and self.display_name is not None:
            raise ValueError(
                "Do not pass display_name when claiming an existing participant."
            )
        return self


class GroupImportantUpdate(BaseModel):
    user_id: int
    is_important: bool


class GroupOut(BaseModel):
    group_id: int
    name: str
    currency: str
    invite_code: str
    created_by: int
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class GroupDetailOut(BaseModel):
    group_id: int
    name: str
    currency: str
    invite_code: str
    created_by: int
    created_at: datetime
    is_important: bool
    members: List[GroupMemberOut]


class GroupCardOut(BaseModel):
    group_id: int
    name: str
    currency: str
    invite_code: str
    member_count: int
    created_at: datetime
    is_important: bool
    my_net_balance_paise: int


class HomeOut(BaseModel):
    overall_balance_paise: int
    groups: List[GroupCardOut]


# ---------------------------------------------------------
# 3. Entries, Splits & Balances (entries, entry_payers, entry_splits)
# ---------------------------------------------------------
class EntryPayerIn(BaseModel):
    member_id: int
    paid_amount_paise: int = Field(gt=0)


class EntrySplitIn(BaseModel):
    member_id: int
    owed_amount_paise: Optional[int] = Field(default=None, gt=0)
    percentage_value: Optional[float] = Field(default=None, gt=0, le=100)


class EntryBase(BaseModel):
    title: Optional[str] = None
    entry_type: EntryType = "EXPENSE"
    total_amount_paise: int = Field(gt=0)
    split_type: SplitType = "EQUALLY"
    entry_date: Optional[datetime] = None
    payers: List[EntryPayerIn] = Field(min_length=1)
    splits: List[EntrySplitIn] = Field(min_length=1)

    @model_validator(mode="after")
    def validate_entry(self):
        cleaned_title = self.title.strip() if self.title is not None else ""
        self.title = cleaned_title or None
        if self.entry_type in ("EXPENSE", "INCOME") and self.title is None:
            raise ValueError("Title is required for expenses and income.")

        payer_ids = [p.member_id for p in self.payers]
        if len(payer_ids) != len(set(payer_ids)):
            raise ValueError("Duplicate participant found in payers.")

        split_ids = [s.member_id for s in self.splits]
        if len(split_ids) != len(set(split_ids)):
            raise ValueError("Duplicate participant found in selected participants.")

        if sum(p.paid_amount_paise for p in self.payers) != self.total_amount_paise:
            raise ValueError("Payers' amounts must equal total_amount_paise.")

        if self.entry_type == "TRANSFER":
            if len(self.payers) != 1 or len(self.splits) != 1:
                raise ValueError("A transfer must have exactly 1 sender and 1 receiver.")
            if self.payers[0].member_id == self.splits[0].member_id:
                raise ValueError("Sender and receiver cannot be the same person.")
            if (
                self.splits[0].owed_amount_paise is not None
                and self.splits[0].owed_amount_paise != self.total_amount_paise
            ):
                raise ValueError("Transfer receiver amount must match total_amount_paise.")
            self.split_type = "AMOUNT"
            return self

        if self.split_type == "PERCENTAGE":
            if any(s.percentage_value is None for s in self.splits):
                raise ValueError("Every selected person needs a percentage value.")
            total_pct = sum(
                (
                    Decimal(str(s.percentage_value))
                    for s in self.splits
                    if s.percentage_value is not None
                ),
                Decimal("0"),
            )
            if abs(total_pct - Decimal("100")) > Decimal("0.0001"):
                raise ValueError("Percentages must add up to 100%.")
        elif self.split_type == "AMOUNT":
            if any(s.owed_amount_paise is None for s in self.splits):
                raise ValueError("Every selected person needs an exact amount in paise.")
            total_owed = sum(
                s.owed_amount_paise for s in self.splits if s.owed_amount_paise is not None
            )
            if total_owed != self.total_amount_paise:
                raise ValueError("Split amounts must equal total_amount_paise.")

        return self


class EntryCreate(EntryBase):
    group_id: int


class EntryUpdate(EntryBase):
    pass


class EntryPayerOut(BaseModel):
    payer_id: int
    member_id: int
    user_id: Optional[int] = None
    display_name: str
    paid_amount_paise: int

    model_config = ConfigDict(from_attributes=True)


class EntrySplitOut(BaseModel):
    split_id: int
    member_id: int
    user_id: Optional[int] = None
    display_name: str
    owed_amount_paise: int
    percentage_value: Optional[float] = None

    model_config = ConfigDict(from_attributes=True)


class EntryOut(BaseModel):
    entry_id: int
    group_id: int
    title: str
    entry_type: EntryType
    total_amount_paise: int
    split_type: SplitType
    entry_date: datetime
    created_at: datetime
    payers: List[EntryPayerOut]
    splits: List[EntrySplitOut]

    model_config = ConfigDict(from_attributes=True)


class GroupExpensesOut(BaseModel):
    group_id: int
    paid_by_me_paise: int
    my_expenses_paise: int
    total_expenses_paise: int
    entries: List[EntryOut]


class MemberBalanceOut(BaseModel):
    member_id: int
    user_id: Optional[int] = None
    display_name: str
    is_claimed: bool
    is_active: bool
    paid_paise: int
    share_paise: int
    net_balance_paise: int


class TransferSuggestionOut(BaseModel):
    from_member_id: int
    from_user_id: Optional[int] = None
    from_display_name: str
    to_member_id: int
    to_user_id: Optional[int] = None
    to_display_name: str
    to_upi_id: Optional[str] = None
    amount_paise: int


class GroupBalancesOut(BaseModel):
    group_id: int
    my_net_balance_paise: int
    member_balances: List[MemberBalanceOut]
    my_transfers: List[TransferSuggestionOut]
    other_transfers: List[TransferSuggestionOut]


# ---------------------------------------------------------
# 4. Photos & Feedback (group_photos, feedback)
# ---------------------------------------------------------
class PhotoCreate(BaseModel):
    group_id: int
    uploaded_by: int
    image_url: str
    caption: Optional[str] = None

    @field_validator("image_url")
    @classmethod
    def check_image_url(cls, v: str) -> str:
        return _clean_required_text(v, "Image URL")

    @field_validator("caption")
    @classmethod
    def check_caption(cls, v: Optional[str]) -> Optional[str]:
        if v is None:
            return None
        cleaned = v.strip()
        return cleaned or None


class PhotoOut(BaseModel):
    photo_id: int
    group_id: int
    uploaded_by: int
    uploaded_by_name: str
    image_url: str
    caption: Optional[str] = None
    uploaded_at: datetime

    model_config = ConfigDict(from_attributes=True)


class FeedbackCreate(BaseModel):
    user_id: int
    rating: Optional[int] = Field(default=None, ge=1, le=5)
    message: str

    @field_validator("message")
    @classmethod
    def check_message(cls, v: str) -> str:
        return _clean_required_text(v, "Feedback message")


class FeedbackOut(BaseModel):
    feedback_id: int
    user_id: int
    rating: Optional[int] = None
    message: str
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)