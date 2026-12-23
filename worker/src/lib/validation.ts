import type { BusinessInput } from "./db";

const MAX_BODY_BYTES = 16_384;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 10;
const MAX_PASSWORD_LENGTH = 1024;

export class ValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ValidationError";
  }
}

export async function parseJsonBody(request: Request): Promise<Record<string, unknown>> {
  const length = Number(request.headers.get("Content-Length") ?? "0");
  if (length > MAX_BODY_BYTES) {
    throw new ValidationError("Request body too large");
  }
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) {
    throw new ValidationError("Request body too large");
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new ValidationError("Invalid JSON body");
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new ValidationError("JSON body must be an object");
  }
  return value as Record<string, unknown>;
}

function requireString(
  body: Record<string, unknown>,
  field: string,
  maxLength: number,
): string {
  const value = body[field];
  if (typeof value !== "string") {
    throw new ValidationError(`${field} must be a string`);
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > maxLength) {
    throw new ValidationError(`${field} is required and must be at most ${maxLength} characters`);
  }
  return trimmed;
}

function optionalString(
  body: Record<string, unknown>,
  field: string,
  maxLength: number,
): string | null {
  const value = body[field];
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") {
    throw new ValidationError(`${field} must be a string`);
  }
  const trimmed = value.trim();
  if (trimmed.length > maxLength) {
    throw new ValidationError(`${field} must be at most ${maxLength} characters`);
  }
  return trimmed || null;
}

export function validateEmail(value: unknown): string {
  if (typeof value !== "string") {
    throw new ValidationError("email is required");
  }
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
    throw new ValidationError("Enter a valid email address");
  }
  return email;
}

export function validatePassword(value: unknown): string {
  if (typeof value !== "string") {
    throw new ValidationError("password is required");
  }
  if (value.length < MIN_PASSWORD_LENGTH || value.length > MAX_PASSWORD_LENGTH) {
    throw new ValidationError(
      `password must be between ${MIN_PASSWORD_LENGTH} and ${MAX_PASSWORD_LENGTH} characters`,
    );
  }
  return value;
}

export function validateBusinessInput(body: Record<string, unknown>): BusinessInput {
  const rawCount = body.worker_count;
  if (
    typeof rawCount !== "number" ||
    !Number.isInteger(rawCount) ||
    rawCount < 1 ||
    rawCount > 100_000
  ) {
    throw new ValidationError("worker_count must be a positive integer");
  }

  let tippingArrangements: string | null = null;
  if (body.tipping_arrangements !== undefined && body.tipping_arrangements !== null) {
    if (typeof body.tipping_arrangements !== "object" || Array.isArray(body.tipping_arrangements)) {
      throw new ValidationError("tipping_arrangements must be a JSON object");
    }
    tippingArrangements = JSON.stringify(body.tipping_arrangements);
    if (new TextEncoder().encode(tippingArrangements).byteLength > 8_192) {
      throw new ValidationError("tipping_arrangements is too large");
    }
  }

  let consultationRequired: number | null = null;
  if (body.consultation_required !== undefined && body.consultation_required !== null) {
    if (typeof body.consultation_required !== "boolean") {
      throw new ValidationError("consultation_required must be a boolean");
    }
    consultationRequired = body.consultation_required ? 1 : 0;
  }

  return {
    name: requireString(body, "name", 200),
    business_type: requireString(body, "business_type", 100),
    workplace_location: requireString(body, "workplace_location", 200),
    jurisdiction: requireString(body, "jurisdiction", 100),
    worker_count: rawCount,
    tipping_arrangements: tippingArrangements,
    existing_policy_status: optionalString(body, "existing_policy_status", 100),
    consultation_required: consultationRequired,
  };
}
