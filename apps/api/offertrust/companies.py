from typing import Literal
from urllib.parse import urlsplit

import dns.exception
import dns.resolver
import idna
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, select

from . import audit, config
from .auth import DB, Account, TokenInput, account_email, create_token, require_mfa, staff, use_token
from .db import get_by, now, serialize, uid
from .models import User
from .seal_models import Company, Domain, Key, Member, Offer
from .security import random_token, rate, send_mail
from .signing import active_key, new_key, public_jwk

router = APIRouter(tags=["companies"])


def domain_name(value):
    try:
        value = idna.encode(value.strip().rstrip("."), uts46=True).decode().lower()
    except (idna.IDNAError, UnicodeError) as exc:
        raise ValueError("Enter a valid domain") from exc
    if "." not in value or len(value) > 253:
        raise ValueError("Enter a valid domain")
    return value


def public_url(value):
    parsed = urlsplit(value)
    if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password:
        raise ValueError("Enter a public HTTPS URL")
    domain_name(parsed.hostname)
    return value


class CompanyInput(BaseModel):
    legal_name: str = Field(min_length=2, max_length=120)
    brand_name: str = Field(min_length=2, max_length=120)
    website: str = Field(max_length=500)
    careers: str | None = Field(default=None, max_length=500)
    country: str = Field(pattern=r"^[A-Z]{2}$")
    registry_id: str = Field(min_length=2, max_length=100)

    @field_validator("website", "careers")
    @classmethod
    def validate_url(cls, value):
        return public_url(value) if value else value


class DomainInput(BaseModel):
    domain: str
    domain_validator = field_validator("domain")(domain_name)


class Invite(BaseModel):
    email: str
    name: str = Field(min_length=2, max_length=100)
    title: str = Field(min_length=2, max_length=100)
    email_validator = field_validator("email")(account_email)


class KeyAction(BaseModel):
    action: Literal["rotate", "revoke"]
    key_id: str | None = None
    confirmation: str


def owned_company(db, account, company_id, administrative=False):
    user = require_mfa(account)
    member = get_by(db, Member, user_id=user.id, company_id=company_id, active=True)
    if not member or (administrative and member.role != "admin"):
        raise HTTPException(404, "Company workspace unavailable.")
    return db.get(Company, company_id), member


def verified_domain(db, company_id, domain):
    row = get_by(db, Domain, company_id=company_id, domain=domain)
    return row if row and row.verified_at else None


def internal_company(row):
    return {"id": row.id, "name": row.brand_name, "tier": row.tier}


@router.post("/v1/companies", status_code=201)
def create(data: CompanyInput, account: Account, db: DB):
    user = require_mfa(account)
    serialize(db)
    row = Company(id=uid(), **data.model_dump())
    db.add(row)
    db.flush()
    db.add(Member(company_id=row.id, user_id=user.id, role="admin", name="Company admin", title="Company admin"))
    audit.append(db, user.id, "company.create", row.id)
    return internal_company(row)


@router.get("/v1/companies/mine")
def mine(account: Account, db: DB):
    user = require_mfa(account)
    rows = db.execute(select(Company, Member).join(Member).where(Member.user_id == user.id, Member.active))
    return [{**internal_company(company), "role": member.role} for company, member in rows]


@router.post("/v1/companies/{company_id}/domains")
def request_domain(company_id: str, data: DomainInput, account: Account, db: DB):
    serialize(db)
    owned_company(db, account, company_id, administrative=True)
    row = get_by(db, Domain, company_id=company_id, domain=data.domain)
    if not row:
        row = Domain(company_id=company_id, domain=data.domain, token=random_token())
        db.add(row)
        audit.append(db, account[0].id, "domain.challenge", company_id)
    return {"domain": row.domain, "record": "offertrust-verify=" + row.token, "verified": bool(row.verified_at)}


def txt_values(domain, expected):
    if config.DEMO and domain.endswith(".test"):
        return {expected}
    return {b"".join(item.strings).decode(errors="replace")
            for item in dns.resolver.resolve(domain, "TXT", lifetime=3, search=False)}


@router.post("/v1/companies/{company_id}/domains/{domain}/verify")
def prove_domain(company_id: str, domain: str, request: Request, account: Account, db: DB):
    rate(request, "dns", 20)
    company, _ = owned_company(db, account, company_id, administrative=True)
    row = get_by(db, Domain, company_id=company_id, domain=domain)
    if not row:
        raise HTTPException(404, "Create a challenge first.")
    expected = "offertrust-verify=" + row.token
    try:
        matched = expected in txt_values(domain, expected)
    except dns.exception.DNSException:
        matched = False
    if not matched:
        raise HTTPException(409, "The TXT challenge has not been found.")
    serialize(db)
    db.refresh(row)
    company, _ = owned_company(db, account, company_id, administrative=True)
    already = db.scalar(select(Domain).where(Domain.domain == domain, Domain.company_id != company_id,
                                              Domain.verified_at.is_not(None)))
    if already:
        raise HTTPException(409, "This domain belongs to another verified company.")
    if not row.verified_at:
        row.verified_at = now()
        if company.tier == "Unverified":
            company.tier = "Domain Verified"
        audit.append(db, account[0].id, "domain.verify", row.id)
    return internal_company(company)


@router.post("/v1/companies/{company_id}/invites")
def invite(company_id: str, data: Invite, account: Account, db: DB):
    serialize(db)
    owned_company(db, account, company_id, administrative=True)
    if not verified_domain(db, company_id, data.email.split("@")[1]):
        raise HTTPException(400, "Use an email on a verified company domain.")
    token = create_token(db, "invite", company_id, data.model_dump(), hours=72)
    url = f"{config.PUBLIC_URL}/company#invite={token}"
    send_mail(data.email, "Your OfferTrust company invitation", url)
    audit.append(db, account[0].id, "member.invite", company_id)
    return {"sent": True, **({"demo_token": token} if config.DEMO else {})}


@router.post("/v1/companies/invites/accept")
def join(data: TokenInput, account: Account, db: DB):
    user = require_mfa(account)
    token = use_token(db, data.token, "invite")
    if user.email != token.data["email"] or not verified_domain(db, token.subject, user.email.split("@")[1]):
        raise HTTPException(403, "Sign in with the invited company email.")
    row = get_by(db, Member, company_id=token.subject, user_id=user.id)
    if row and row.active:
        return {"joined": True, "company_id": token.subject}
    if row:
        row.active = True
        row.name, row.title = token.data["name"], token.data["title"]
    else:
        db.add(Member(company_id=token.subject, user_id=user.id, name=token.data["name"],
                      title=token.data["title"], role="recruiter"))
    audit.append(db, user.id, "member.join", token.subject)
    return {"joined": True, "company_id": token.subject}


@router.get("/v1/companies/{company_id}/members")
def membership(company_id: str, account: Account, db: DB):
    owned_company(db, account, company_id, administrative=True)
    return [{"id": row.id, "name": row.name, "title": row.title, "role": row.role, "active": row.active}
            for row in db.scalars(select(Member).filter_by(company_id=company_id))]


@router.post("/v1/companies/{company_id}/members/{member_id}/revoke")
def revoke_member(company_id: str, member_id: str, data: KeyAction, account: Account, db: DB):
    serialize(db)
    owned_company(db, account, company_id, administrative=True)
    row = get_by(db, Member, id=member_id, company_id=company_id, role="recruiter")
    if not row:
        raise HTTPException(404, "Recruiter unavailable.")
    if data.action != "revoke" or data.confirmation != "REVOKE RECRUITER":
        raise HTTPException(400, "Type REVOKE RECRUITER to confirm.")
    row.active = False
    audit.append(db, account[0].id, "member.revoke", member_id)
    return {"active": False}


@router.get("/.well-known/offertrust/companies/{company_id}/keys.json")
def company_keys(company_id: str, db: DB):
    if not db.get(Company, company_id):
        raise HTTPException(404, "Company unavailable.")
    return {"keys": [public_jwk(row) for row in db.scalars(select(Key).filter_by(company_id=company_id))]}


@router.post("/v1/companies/{company_id}/keys")
def change_keys(company_id: str, data: KeyAction, account: Account, db: DB):
    serialize(db)
    company, _ = owned_company(db, account, company_id, administrative=True)
    if company.tier == "Unverified":
        raise HTTPException(409, "Verify the company domain first.")
    if data.confirmation != {"rotate": "ROTATE KEY", "revoke": "REVOKE KEY"}[data.action]:
        raise HTTPException(400, "Type the action shown to confirm.")
    if data.action == "rotate":
        current = active_key(db, company_id)
        current.status = "retired"
        row = new_key(db, company_id)
    else:
        row = get_by(db, Key, company_id=company_id, id=data.key_id)
        if not row:
            raise HTTPException(404, "Key unavailable.")
        row.status = "revoked"
    audit.append(db, account[0].id, f"key.{data.action}", row.id)
    return public_jwk(row)


@router.get("/v1/companies/{company_id}")
def public_company(company_id: str, db: DB):
    company = db.get(Company, company_id)
    if not company or company.tier == "Unverified":
        raise HTTPException(404, "Verified company unavailable.")
    return public_details(db, company)


def public_details(db, company):
    domains = list(db.scalars(select(Domain.domain).where(Domain.company_id == company.id,
                                                           Domain.verified_at.is_not(None))))
    members = db.execute(select(Member, User).join(User).where(Member.company_id == company.id,
                                                              Member.role == "recruiter", Member.active))
    recruiters = [
        {"name": member.name, "title": member.title, "email": user.email[:1] + "***@" + user.email.split("@")[1]}
        for member, user in members
    ]
    return {
        **internal_company(company), "website": company.website, "careers": company.careers,
        "never_charges_fees": company.never_charges_fees, "domains": domains, "recruiters": recruiters,
        "offers": db.scalar(select(func.count()).select_from(Offer).filter_by(company_id=company.id)),
    }


class RegistryApproval(BaseModel):
    confirmation: Literal["APPROVE REGISTRY"]
    reference: str = Field(min_length=3, max_length=160)


@router.post("/v1/companies/{company_id}/registry-review")
def approve_registry(company_id: str, data: RegistryApproval, account: Account, db: DB):
    user = staff(account)
    serialize(db)
    company = db.get(Company, company_id)
    if not company or company.tier != "Domain Verified":
        raise HTTPException(409, "A domain-verified company is required.")
    company.tier = "Fully Verified"
    audit.append(db, user.id, "registry.approve", company.id, {"review_digest": __import__("hashlib").sha256(data.reference.encode()).hexdigest()})
    return internal_company(company)
