import {
  createCipheriv,
  createDecipheriv,
  createHash,
  generateKeyPairSync,
  randomBytes,
  sign,
  verify,
} from "node:crypto";
import type { Offer } from "@prisma/client";

function encryptionKey() {
  const key = process.env.DOCUMENT_ENCRYPTION_KEY ?? "";
  if (!/^[a-f0-9]{64}$/i.test(key))
    throw new Error("DOCUMENT_ENCRYPTION_KEY must contain 64 hexadecimal digits");
  return Buffer.from(key, "hex");
}

/**
 * AES-256-GCM encryption with output laid out as iv(12) | ciphertext | authTag(16).
 * `purpose` is bound as AAD, so a ciphertext only decrypts under the same purpose label
 * and cannot be swapped between records.
 */
export function encryptBytes(bytes: Uint8Array, purpose: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  cipher.setAAD(Buffer.from(purpose));
  return Buffer.concat([iv, cipher.update(bytes), cipher.final(), cipher.getAuthTag()]);
}

/** Reverses encryptBytes. Throws if the data was tampered with or `purpose` does not match the AAD used at encryption. */
export function decryptBytes(bytes: Uint8Array, purpose: string) {
  const data = Buffer.from(bytes);
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), data.subarray(0, 12));
  decipher.setAAD(Buffer.from(purpose));
  decipher.setAuthTag(data.subarray(-16));
  return Buffer.concat([decipher.update(data.subarray(12, -16)), decipher.final()]);
}

/**
 * Creates a per-company Ed25519 signing key pair. The private key is stored only encrypted,
 * with AAD bound to the company's registration ID.
 */
export function makeCompanyKeys(registrationId: string) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  return { publicKey, privateKeyEnc: encryptBytes(Buffer.from(privateKey), `company:${registrationId}`) };
}

export type SignedFields = Pick<
  Offer,
  | "offerCode"
  | "companyId"
  | "issuedById"
  | "candidateEmail"
  | "candidateName"
  | "role"
  | "location"
  | "ctc"
  | "fixed"
  | "variable"
  | "joiningBonus"
  | "currency"
  | "joiningDate"
  | "expiresAt"
  | "createdAt"
  | "documentSha256"
>;

/**
 * Canonical bytes that get signed: keys in fixed alphabetical order and dates as ISO strings,
 * so signing and later verification always produce identical input. Includes the PDF hash.
 */
function payload(offer: SignedFields) {
  return Buffer.from(
    JSON.stringify({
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
    }),
  );
}

export function signOffer(
  offer: SignedFields,
  company: { privateKeyEnc: Uint8Array; registrationId: string },
) {
  const privateKey = decryptBytes(company.privateKeyEnc, `company:${company.registrationId}`);
  return sign(null, payload(offer), privateKey).toString("base64");
}

/** Returns false (never throws) for a bad signature, malformed key or malformed signature. */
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

/**
 * Random offer code using the 32-character Base32 alphabet. `byte & 31` maps each random
 * byte evenly onto the alphabet, and the alphabet omits look-alike characters 0, 1, 8 and 9.
 */
export function makeOfferCode() {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  return "OT-2026-" + Array.from(randomBytes(6), (byte) => alphabet[byte & 31]).join("");
}
