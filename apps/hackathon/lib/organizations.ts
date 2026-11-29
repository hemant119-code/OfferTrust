import { z } from "zod";

export const registrationIdPattern =
  /^(?:[LU]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}|\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[A-Z0-9])$/;
const domainPattern = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export function websiteDomain(website: string) {
  return new URL(website).hostname.toLowerCase().replace(/^www\./, "");
}

export const organizationDetails = z.object({
  legalName: z.string().trim().min(2).max(100),
  brandName: z.string().trim().min(2).max(100),
  website: z.url({ protocol: /^https$/ }).max(220),
  registrationId: z.string().trim().toUpperCase().regex(registrationIdPattern),
  officialDomains: z
    .string()
    .max(500)
    .transform((value) => [
      ...new Set(
        value
          .toLowerCase()
          .split(",")
          .map((domain) => domain.trim()),
      ),
    ])
    .pipe(z.array(z.string().regex(domainPattern)).min(1).max(6)),
  neverChargesFees: z.literal("on").optional().transform(Boolean),
});

/**
 * Automated checks shown to reviewers: the registration ID has a valid CIN or GSTIN shape, and
 * the website domain matches both the admin's email domain and one of the official domains.
 */
export function organizationChecks(
  company: {
    website: string;
    registrationId: string;
    officialDomains: string[];
  },
  adminEmail?: string,
) {
  const domain = websiteDomain(company.website);
  return {
    registrationId: registrationIdPattern.test(company.registrationId),
    domain: domain === adminEmail?.split("@")[1] && company.officialDomains.includes(domain),
  };
}
