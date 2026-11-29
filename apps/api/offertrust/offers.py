import hmac
import io
import textwrap
from datetime import date, datetime, time
from typing import Literal

import pymupdf
import qrcode
from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy import select

from . import audit, config, objects, transparency
from .auth import DB, Account, account_email
from .companies import owned_company, public_details, verified_domain
from .db import get_by, now, serialize, uid
from .models import Notification, User
from .seal_models import Company, Key, Offer, OfferEvent
from .security import canonical, seal, send_mail, sha
from .signing import active_key, commit_fields, private_data, public_jwk, sign, valid

router = APIRouter(prefix="/v1", tags=["offers"])
BAND_WIDTH = {"INR": 500_000, "USD": 10_000, "GBP": 10_000, "EUR": 10_000}
TRANSITIONS = {
    "ISSUED": {"ACCEPTED", "DECLINED", "RESCINDED_BY_COMPANY"},
    "ACCEPTED": {"JOINED", "RESCINDED_BY_COMPANY", "WITHDRAWN_BY_CANDIDATE"},
}
CANDIDATE_STATES = {"ACCEPTED", "DECLINED", "WITHDRAWN_BY_CANDIDATE"}


class OfferInput(BaseModel):
    company_id: str
    candidate_name: str = Field(min_length=2, max_length=100)
    candidate_email: str
    role: str = Field(min_length=2, max_length=100)
    level: str = Field(default="", max_length=80)
    department: str = Field(default="", max_length=80)
    location: str = Field(min_length=2, max_length=100)
    work_mode: Literal["On-site", "Hybrid", "Remote"] = "Hybrid"
    employment_type: Literal["Full-time", "Part-time", "Contract", "Internship"] = "Full-time"
    start_date: date
    expires_on: date
    currency: Literal["INR", "USD", "GBP", "EUR"] = "INR"
    base: int = Field(ge=1, le=1_000_000_000)
    variable: int = Field(default=0, ge=0, le=1_000_000_000)
    joining_bonus: int = Field(default=0, ge=0, le=1_000_000_000)
    equity_units: int = Field(default=0, ge=0, le=1_000_000_000)
    vesting: str = Field(default="", max_length=100)
    cliff_months: int = Field(default=0, ge=0, le=120)
    benefits: str = Field(default="", max_length=360)
    notice_days: int = Field(default=0, ge=0, le=365)

    email_validator = field_validator("candidate_email")(account_email)

    @model_validator(mode="after")
    def dates(self):
        if self.expires_on < now().date() or self.start_date < self.expires_on:
            raise ValueError("Expiry must be today or later and no later than the start date")
        return self


class Transition(BaseModel):
    status: Literal["ACCEPTED", "DECLINED", "JOINED", "RESCINDED_BY_COMPANY",
                    "WITHDRAWN_BY_CANDIDATE", "REVOKED"]
    reason: str | None = Field(default=None, max_length=100)
    confirmation: str | None = None


def email_digest(email):
    return hmac.new(config.master_key(), b"offer-email:" + email.encode(), "sha256").hexdigest()


def reference(offer_id):
    return f"{config.PUBLIC_URL}/v/{offer_id}#{sha(offer_id.encode())[:8]}"


def render_pdf(offer_id, company, fields):
    url = reference(offer_id)
    qr_image = qrcode.make(url)
    qr = io.BytesIO()
    qr_image.save(qr, format="PNG")
    with pymupdf.open() as doc:
        page = doc.new_page()
        page.draw_rect(pymupdf.Rect(0, 0, 595, 116), fill=(0.07, 0.15, 0.32), color=None)
        page.insert_text((52, 54), company.brand_name, fontsize=25, color=(1, 1, 1))
        page.insert_text((52, 84), "Employment Offer", fontsize=15, color=(.78, .85, 1))
        lines = [
            f"Candidate: {fields['candidate_name']}", f"Role: {fields['role']}",
            f"Level: {fields['level']}    Department: {fields['department']}",
            f"Location: {fields['location']}    Work mode: {fields['work_mode']}",
            f"Employment: {fields['employment_type']}",
            f"Start date: {fields['start_date']}    Offer expires: {fields['expires_on']}",
            f"Base salary: {fields['currency']} {fields['base']:,}",
            f"Variable pay: {fields['currency']} {fields['variable']:,}",
            f"Joining bonus: {fields['currency']} {fields['joining_bonus']:,}",
            f"Total cash CTC: {fields['currency']} {fields['total_ctc']:,}",
            f"Equity units: {fields['equity_units']}    Vesting: {fields['vesting']}",
            f"Cliff: {fields['cliff_months']} months    Notice: {fields['notice_days']} days",
            "Benefits: " + fields["benefits"],
        ]
        y = 153
        for line in lines:
            for part in textwrap.wrap(line, width=85):
                page.insert_text((52, y), part, fontsize=11)
                y += 18
        page.draw_line((52, 679), (543, 679), color=(.69, .75, .83))
        page.insert_image(pymupdf.Rect(450, 694, 545, 789), stream=qr.getvalue())
        page.insert_text((52, 706), "OfferSeal | Verify this document at OfferTrust", fontsize=12)
        page.insert_text((52, 731), f"Offer ID: {offer_id}", fontsize=9)
        page.insert_text((52, 751), url, fontsize=7.5)
        if company.never_charges_fees:
            page.insert_text((52, 773), "This company never charges candidates fees.", fontsize=9)
        doc.set_metadata({"title": "Employment Offer", "producer": "OfferTrust"})
        return doc.tobytes(garbage=4, deflate=True)


def notify(db, user_id, message):
    if user_id:
        db.add(Notification(user_id=user_id, message=message))


@router.post("/offers", status_code=201)
def issue(data: OfferInput, account: Account, db: DB):
    serialize(db)
    company, _ = owned_company(db, account, data.company_id)
    user = account[0]
    if not verified_domain(db, company.id, user.email.split("@")[1]):
        raise HTTPException(403, "Issue offers using a verified company email.")
    old_key = get_by(db, Key, company_id=company.id, status="active")
    key = active_key(db, company.id)
    if not old_key:
        audit.append(db, user.id, "key.create", key.id)
    offer_id = uid()
    fields = data.model_dump(mode="json", exclude={"company_id"})
    fields["company"] = company.brand_name
    fields["total_ctc"] = data.base + data.variable + data.joining_bonus
    width = BAND_WIDTH[data.currency]
    lower = (fields["total_ctc"] // width) * width
    fields["ctc_band"] = {"currency": data.currency, "lower": lower, "upper_exclusive": lower + width}
    commitments, salts = commit_fields(fields)
    pdf = render_pdf(offer_id, company, fields)
    digest = sha(pdf)
    expires = datetime.combine(data.expires_on, time.max)
    credential = {
        "@context": ["https://www.w3.org/ns/credentials/v2"],
        "type": ["VerifiableCredential"],
        "id": f"urn:uuid:{offer_id}",
        "issuer": f"{config.PUBLIC_URL}/registry/{company.id}",
        "validFrom": now().isoformat() + "Z",
        "validUntil": expires.isoformat() + "Z",
        "credentialSubject": {"id": f"urn:uuid:{uid()}"},
        "offerTrust": {"profile": "offer-seal-v1", "commitments": commitments, "pdfSha256": digest},
    }
    pdf_key = uid()
    dek = objects.put(pdf_key, pdf)
    index = transparency.append(db, "offer.issued", offer_id)
    offer = Offer(id=offer_id, company_id=company.id, issued_by=user.id, candidate_hash=email_digest(data.candidate_email),
                  status="ISSUED", credential=credential, signature=sign(key, credential), key_id=key.id,
                  pdf_key=pdf_key, dek=dek, pdf_sha256=digest,
                  private=seal(canonical({"fields": fields, "salts": salts}), offer_id),
                  expires_at=expires, log_index=index)
    db.add(offer)
    db.flush()
    db.add(OfferEvent(offer_id=offer_id, actor_id=user.id, status="ISSUED", log_index=index))
    audit.append(db, user.id, "offer.issue", offer_id)
    candidate = get_by(db, User, email=data.candidate_email)
    notify(db, candidate.id if candidate else None, "You received a sealed offer.")
    send_mail(data.candidate_email, "Claim your sealed offer", f"{config.PUBLIC_URL}/vault#claim={offer_id}")
    return {"id": offer_id, "url": reference(offer_id), "claim_url": f"{config.PUBLIC_URL}/vault#claim={offer_id}"}


def effective_status(row):
    if row.status == "ISSUED" and row.expires_at <= now():
        return "EXPIRED"
    return row.status


def credential_ok(db, row):
    key = db.get(Key, row.key_id)
    return bool(key and key.company_id == row.company_id and valid(key, row.credential, row.signature)
                and row.credential.get("id") == f"urn:uuid:{row.id}"
                and row.credential.get("offerTrust", {}).get("pdfSha256") == row.pdf_sha256)


def verdict(db, row, digest=None):
    key = db.get(Key, row.key_id)
    if row.status == "REVOKED" or (key and key.status == "revoked"):
        return "REVOKED"
    if not credential_ok(db, row):
        return "INVALID_SEAL"
    if digest is not None and not hmac.compare_digest(row.pdf_sha256, digest):
        return "TAMPERED"
    if effective_status(row) == "EXPIRED":
        return "EXPIRED"
    if row.status in {"DECLINED", "RESCINDED_BY_COMPANY", "WITHDRAWN_BY_CANDIDATE"}:
        return "INACTIVE"
    return "VERIFIED"


class Verification(BaseModel):
    id: str
    verdict: str
    status: str
    company: dict
    log_index: int
    revoked_on: str | None
    credential: dict
    signature: str
    key: dict


@router.get("/verify/{offer_id}", response_model=Verification)
def verify(offer_id: str, db: DB):
    row = db.get(Offer, offer_id)
    if not row:
        raise HTTPException(404, "No OfferSeal was found for this ID.")
    result = verdict(db, row)
    return {
        "id": row.id, "verdict": result, "status": effective_status(row), "log_index": row.log_index,
        "company": public_details(db, db.get(Company, row.company_id)),
        "revoked_on": row.revoked_at.date().isoformat() if row.revoked_at else None,
        "credential": row.credential, "signature": row.signature,
        "key": public_jwk(db.get(Key, row.key_id)),
    }


@router.get("/companies/{company_id}/offers")
def company_offers(company_id: str, account: Account, db: DB):
    owned_company(db, account, company_id)
    rows = db.scalars(select(Offer).filter_by(company_id=company_id).order_by(Offer.created_at.desc()).limit(100))
    return [{"id": row.id, "status": effective_status(row), "log_index": row.log_index,
             "role": private_data(row)["fields"]["role"]} for row in rows]


def available_offer(db, offer_id, account):
    offer = db.get(Offer, offer_id)
    if not offer:
        raise HTTPException(404, "Offer unavailable.")
    if offer.candidate_user_id != account[0].id:
        owned_company(db, account, offer.company_id)
    return offer


@router.get("/offers/{offer_id}/pdf")
def pdf(offer_id: str, account: Account, db: DB):
    row = available_offer(db, offer_id, account)
    return Response(objects.read(row.pdf_key, row.dek), media_type="application/pdf", headers={
        "Content-Disposition": f'attachment; filename="offer-{row.id}.pdf"',
    })


def record_state(db, row, status, actor_id=None, reason=None):
    index = transparency.append(db, "offer." + status.lower(), row.id)
    row.status = status
    if status == "REVOKED":
        row.revoked_at = now()
    db.add(OfferEvent(offer_id=row.id, actor_id=actor_id, status=status, reason=reason, log_index=index))
    audit.append(db, actor_id or "system", "offer." + status.lower(), row.id, {"log_index": index})


@router.post("/offers/{offer_id}/state")
def transition(offer_id: str, data: Transition, account: Account, db: DB):
    serialize(db)
    row = available_offer(db, offer_id, account)
    user = account[0]
    if data.status in CANDIDATE_STATES:
        if row.candidate_user_id != user.id:
            raise HTTPException(404, "Offer unavailable.")
    else:
        owned_company(db, account, row.company_id, administrative=data.status == "REVOKED")
    current = effective_status(row)
    if data.status == "REVOKED":
        if current == "REVOKED" or data.confirmation != "REVOKE OFFER":
            raise HTTPException(409, "Type REVOKE OFFER to confirm an active revocation.")
    elif data.status not in TRANSITIONS.get(current, set()):
        raise HTTPException(409, "That offer transition is unavailable.")
    if data.status == "RESCINDED_BY_COMPANY" and data.reason not in {"role_changed", "screening", "budget", "other"}:
        raise HTTPException(400, "Choose a rescission reason.")
    record_state(db, row, data.status, user.id, data.reason if data.status == "RESCINDED_BY_COMPANY" else None)
    notify(db, row.issued_by if data.status in CANDIDATE_STATES else row.candidate_user_id,
           "A sealed offer changed status.")
    return {"status": row.status}


@router.get("/notifications")
def notifications(account: Account, db: DB):
    rows = db.scalars(select(Notification).filter_by(user_id=account[0].id)
                      .order_by(Notification.created_at.desc()).limit(50))
    return [{"id": row.id, "message": row.message, "at": row.created_at.isoformat() + "Z"} for row in rows]
