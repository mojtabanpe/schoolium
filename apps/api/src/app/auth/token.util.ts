import { createHash, randomBytes, randomUUID } from 'node:crypto';

/** High-entropy opaque refresh token (never a JWT); only its hash is stored. */
export function randomToken(): string {
  return randomBytes(48).toString('base64url');
}

/** SHA-256 is sufficient because the token is already high-entropy random. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Identifies one login's chain of rotated tokens; reused to revoke a family. */
export function newFamilyId(): string {
  return randomUUID();
}
