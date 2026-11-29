import re
import unicodedata
from dataclasses import asdict, dataclass, field

import idna
import numpy as np
from datasketch import MinHash, MinHashLSH
from rapidfuzz.distance import Levenshtein

from offertrust.security import sha

ENGINE_VERSION = "1.0"
EMAIL = re.compile(r"(?i)\b[\w.!#$%&'*+/=?^{}|~-]+@[\w.-]+\.[\w-]{2,}\b")
URL = re.compile(r"(?i)https?://([^\s:/?#]+)")
DOMAIN = re.compile(r"(?i)\b(?:[a-z0-9][a-z0-9-]*\.)+(?:com|net|org|in|io|co|test|jobs|careers|biz)\b")
UPI = re.compile(r"(?i)\b[a-z0-9._-]{2,}@[a-z0-9-]{2,}\b")
PHONE = re.compile(r"(?<!\w)\+\d[\d\- ()]{7,17}\d(?!\w)")
PERSONAL = {"gmail.com", "outlook.com", "yahoo.com", "proton.me", "protonmail.com", "hotmail.com"}
SUFFIXES = ("-careers", "-jobs", "-india", "-hr", "careers", "jobs")
CONFUSABLE = str.maketrans("аеорсхуіјΑΒΕΗΙΚΜΝΟΡΤΧ", "aeopcxyijABEHIKMNOPTX")


@dataclass(frozen=True)
class Signal:
    code: str
    severity: str
    weight: int
    explanation: str
    evidence: dict = field(default_factory=dict)


def signal(code, severity, weight, text, **evidence):
    return Signal(code, severity, weight, text, evidence)


def normalize_domain(domain):
    try:
        return idna.encode(domain.lower().strip(". "), uts46=True).decode()
    except (idna.IDNAError, UnicodeError):
        return ""


def skeleton(domain):
    try:
        domain = idna.decode(domain)
    except idna.IDNAError:
        pass
    return unicodedata.normalize("NFKC", domain).translate(CONFUSABLE).lower()


def extract_artefacts(text):
    emails = {value.lower() for value in EMAIL.findall(text)}
    domains = {normalize_domain(value.rsplit("@", 1)[-1]) for value in emails}
    domains.update(normalize_domain(value) for value in URL.findall(text) + DOMAIN.findall(text))
    return {
        "email": emails,
        "domain": domains - {""},
        "upi": {value.lower() for value in UPI.findall(text) if "." not in value.split("@")[1]},
        "phone": {"+" + re.sub(r"\D", "", value) for value in PHONE.findall(text)},
    }


def lookalike(value, official):
    if not value or value in official or any(value.endswith("." + good) for good in official):
        return False
    name = skeleton(value).rsplit(".", 1)[0]
    for good in official:
        reference = skeleton(good).rsplit(".", 1)[0]
        if name == reference or any(name == reference + suffix for suffix in SUFFIXES):
            return True
        allowed = 2 if len(reference) >= 7 else 1
        if len(reference) >= 4 and Levenshtein.distance(name, reference) <= allowed:
            return True
    return False


def named_company(text, registered):
    explicit = re.search(r"(?im)^\s*(?:company|employer|organization)\s*:\s*([^\r\n]{2,100})", text)
    if explicit:
        name = explicit[1].strip().casefold()
        known = next((row for row in registered if name in row["names"]), None)
        return name, known
    for row in sorted(registered, key=lambda item: len(item["name"]), reverse=True):
        if any(re.search(r"(?<!\w)" + re.escape(name) + r"(?!\w)", text.casefold()) for name in row["names"]):
            return row["name"].casefold(), row
    return None, None


PAYMENT = re.compile(
    r"\b(?:pay|send|transfer|deposit|submit|remit|required|amount|charges?|payment|fee)\b.{0,48}"
    r"\b(?:fee|deposit|registration|refundable|laptop|upi|bank transfer|payment|charges?|inr|rs\.?|\d{3,})\b"
    r"|\b(?:registration|training|verification|laptop|security|processing)\s+(?:fee|charges?|deposit)\b",
    re.I,
)
NEGATED = re.compile(r"\b(?:never (?:ask|charge|pay)|no fees?|do not (?:pay|charge)|without (?:a )?fee|no payment)\b", re.I)


def content(text, company):
    contacts = extract_artefacts(text)
    result = []
    demands = any(PAYMENT.search(part) and not NEGATED.search(part) for part in re.split(r"[\n.!?]+", text))
    if demands:
        result.append(signal("payment_demand", "critical", 65, "The letter appears to request money during hiring."))
    if re.search(r"\b(?:WhatsApp|Telegram|Signal app)\b", text, re.I):
        result.append(signal("off_channel", "medium", 14, "The letter directs the candidate to a messaging app."))
    if contacts["email"] and all(value.rsplit("@", 1)[1] in PERSONAL for value in contacts["email"]):
        result.append(signal("personal_email", "medium", 16, "Email contacts use personal email providers."))
    if re.search(r"(?:within\s+(?:\d+\s+)?(?:hours?|minutes?)|limited seats|act immediately)", text, re.I):
        result.append(signal("urgency", "medium", 14, "The letter pressures the candidate to act quickly."))
    if re.search(r"\b(?:no interview|without (?:an )?interview)\b", text, re.I):
        result.append(signal("no_interview", "medium", 15, "The letter claims an offer can be secured without an interview."))
    if not company:
        return result
    if demands and company["no_fees"]:
        result.append(signal("fee_contradiction", "high", 20, "The requested payment conflicts with the company’s published no-fee policy."))
    if any(lookalike(domain, company["domains"]) for domain in contacts["domain"]):
        result.append(signal("lookalike_domain", "high", 32, "A contact domain resembles a verified company domain."))
    named_hr = re.search(r"(?im)^\s*(?:recruiter|hr contact|hiring representative)\s*:\s*([^\n<@]{2,80})", text)
    if company["full"] and company["recruiters"] and named_hr:
        name = named_hr[1].strip().casefold()
        if name not in company["recruiters"]:
            result.append(signal("recruiter_not_listed", "medium", 16, "The named recruiter is missing from the company’s published roster."))
    return result


def normalize_text(text, company=None):
    value = unicodedata.normalize("NFKC", text).lower()
    if company:
        value = value.replace(company, " companyfield ")
    value = re.sub(r"(?im)^\s*(?:company|employer|organization|recruiter|hr contact|candidate|name|to|reference)\s*:.*$",
                   " field ", value)
    value = EMAIL.sub(" emailfield ", value)
    value = URL.sub(" linkfield ", value)
    value = DOMAIN.sub(" domainfield ", value)
    value = re.sub(r"\b\d[\d,./:-]*\b", " numberfield ", value)
    return re.findall(r"\b\w+\b", value)


def fingerprint(text, company=None):
    tokens = normalize_text(text, company)
    if len(tokens) < 12:
        return [], None
    digest = MinHash(num_perm=128)
    digest.update_batch([" ".join(tokens[index:index + 5]).encode() for index in range(len(tokens) - 4)])
    return [int(number) for number in digest.hashvalues], sha(" ".join(tokens).encode())


def signature(values):
    return MinHash(num_perm=128, hashvalues=np.asarray(values, dtype=np.uint64))


def duplicate_signals(rows, digest, hashes, visual, company):
    result = []
    seen = next((row for row in rows if row.digest == digest), None)
    if seen:
        if seen.confirmed_fake:
            result.append(signal("known_fake", "critical", 100, "This file matches a confirmed fake document."))
        result.append(signal("exact_duplicate", "info", 0, "The same document has been seen before.", appearances=seen.seen + 1))
    if visual:
        match = any(row.digest != digest and any(
            (int(left, 16) ^ int(right, 16)).bit_count() <= 8
            for left in visual for right in row.phash
        ) for row in rows)
        if match:
            result.append(signal("visual_duplicate", "low", 5, "A page resembles a page in another check."))
    if not hashes:
        return result
    current = signature(hashes)
    lsh = MinHashLSH(threshold=.80, num_perm=128)
    indexed = {row.digest: row for row in rows if row.digest != digest and row.minhash}
    for key, row in indexed.items():
        lsh.insert(key, signature(row.minhash))
    for key in lsh.query(current):
        row = indexed[key]
        similarity = current.jaccard(signature(row.minhash))
        if similarity < .85:
            continue
        if row.confirmed_fake or (company and row.company and company != row.company):
            result.append(signal("scam_kit", "critical", 65,
                                 "This template resembles a confirmed fake or a letter used under another company name.",
                                 similarity=round(similarity, 2)))
            break
    return result


def score(signals, weights):
    ordered = sorted(signals, key=lambda item: (-{"critical": 4, "high": 3, "medium": 2, "low": 1, "info": 0}[item.severity], item.code))
    result = [{**asdict(item), "weight": weights.get(item.code, item.weight)} for item in ordered]
    total = min(100, sum(item["weight"] for item in result))
    if any(item.code == "known_fake" for item in ordered):
        return "KNOWN_FAKE", total, result
    if any(item.severity == "critical" for item in ordered) or total >= 60:
        return "HIGH_RISK", total, result
    return ("SUSPICIOUS" if total >= 30 else "LOW_RISK"), total, result
