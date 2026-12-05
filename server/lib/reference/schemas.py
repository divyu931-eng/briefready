"""
BriefReady AI contract (owned by Arpan, locked in Hour 1).

RULE: No one renames a key here without announcing it in team chat and
updating mock_response.json and the frontend types the same day.
"""
from typing import Literal, Optional

from pydantic import BaseModel, Field

SCHEMA_VERSION = "1.0"
MISSING_STATUS = "To be confirmed"


class ConfirmedItem(BaseModel):
    id: str = Field(description="Stable id such as C1, C2")
    requirement: str = Field(description="Short plain-English statement of an explicit requirement")
    exact_quote: str = Field(description="Verbatim text copied from the client messages")
    speaker: Optional[str] = Field(default=None, description="Sender name if visible, else null")


class UnclearItem(BaseModel):
    id: str = Field(description="Stable id such as U1, U2")
    term: str = Field(description="The vague word or phrase, e.g. 'modern', 'ASAP'")
    source_quote: str = Field(description="Verbatim text containing the vague term")
    client_perspective_hint: str = Field(description="Labeled probable intent. Never agreed scope.")
    scope_risk: str = Field(description="What undefined rework exposure this creates")


class MissingItem(BaseModel):
    id: str = Field(description="Stable id such as M1, M2")
    topic: Literal[
        "deadline", "budget", "deliverables", "features", "content",
        "design", "revisions", "payment", "other",
    ]
    status: Literal["To be confirmed"] = Field(default=MISSING_STATUS)
    description: str = Field(description="What is not answered in the messages")


class DeliverableItem(BaseModel):
    name: str = Field(description="Deliverable as the client described it")
    exact_quote: str = Field(description="Verbatim text that mentions this deliverable")
    client_price: Optional[float] = Field(
        default=None,
        description="Only if the client wrote a number for this item. Otherwise null. Never estimate.",
    )


class ClientQuestion(BaseModel):
    question: str = Field(description="Copy-ready question to send to the client")
    priority: Literal["high", "medium", "low"]
    linked_missing_ids: list[str] = Field(default_factory=list)


class AIAuditOutput(BaseModel):
    """What Gemini is asked to return. The backend adds meta and validation_warnings."""
    confirmed: list[ConfirmedItem]
    unclear: list[UnclearItem]
    missing: list[MissingItem]
    deliverables: list[DeliverableItem]
    client_questions: list[ClientQuestion]
