import {
  createCipheriv, createDecipheriv, createHash, generateKeyPairSync, randomBytes,
  sign, verify,
} from "node:crypto";
import type { Offer } from "@prisma/client";

function encryptionKey() {
  const key = process.env.DOCUMENT_ENCRYPTION_KEY ?? "";
  if (!/^[a-f0-9]{64}$/i.test(key)) throw new Error("DOCUMENT_ENCRYPTION_KEY must contain 64 hexadecimal digits");
  return Buffer.from(key, "hex");
}

export function encryptBytes(bytes: Uint8Array, purpose: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  cipher.setAAD(Buffer.from(purpose));
  return Buffer.concat([iv, cipher.update(bytes), cipher.final(), cipher.getAuthTag()]);
}

export function decryptBytes(bytes: Uint8Array, purpose: string) {
  const data = Buffer.from(bytes);
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), data.subarray(0, 12));
  decipher.setAAD(Buffer.from(purpose));
  decipher.setAuthTag(data.subarray(-16));
  return Buffer.concat([decipher.update(data.subarray(12, -16)), decipher.final()]);
}

export function makeCompanyKeys(registrationId: string) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  return { publicKey, privateKeyEnc: encryptBytes(Buffer.from(privateKey), `company:${registrationId}`) };
}

export type SignedFields = Pick<
  Offer, "offerCode" | "companyId" | "issuedById" | "candidateEmail" | "candidateName" |
  "role" | "location" | "ctc" | "fixed" | "variable" | "joiningBonus" | "currency" |
  "joiningDate" | "expiresAt" | "createdAt" | "documentSha256"
>;

function payload(offer: SignedFields) {
  return Buffer.from(JSON.stringify({
    candidateEmail: offer.candidateEmail,
    candidateName: offer.candidateName,
    companyId: offer.companyId,
    createdAt: offer.createdAt.toISOString(),
    ctc: offer.ctc,
    currency: offer.currency,
    documentSha256: offer.documentSha256,
    expiresAt: offer.expiresAt.toISOString(),
    fixed: offer.fixed,
    issuedById: offer.issuedById,
    joiningBonus: offer.joiningBonus,
    joiningDate: offer.joiningDate.toISOString(),
    location: offer.location,
    offerCode: offer.offerCode,
    role: offer.role,
    variable: offer.variable,
  }));
}

export function signOffer(offer: SignedFields, company: { privateKeyEnc: Uint8Array; registrationId: string }) {
  const privateKey = decryptBytes(company.privateKeyEnc, `company:${company.registrationId}`);
  return sign(null, payload(offer), privateKey).toString("base64");
}

export function verifyOffer(offer: SignedFields, signature: string, publicKey: string) {
  try {
    return verify(null, payload(offer), publicKey, Buffer.from(signature, "base64"));
  } catch {
    return false;
  }
}

export function sha256(bytes: Uint8Array) {
  return createHash("sha256").update(bytes).digest("hex");
}

export const offerCodePattern = /^OT-2026-[A-Z2-7]{6}$/;

export function makeOfferCode() {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  return "OT-2026-" + Array.from(randomBytes(6), (byte) => alphabet[byte & 31]).join("");
}
