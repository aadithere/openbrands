import { createHash, timingSafeEqual } from 'node:crypto';

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const entries = Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

export function hashApprovalPayload(payload: unknown): string {
  return createHash('sha256').update(stableStringify(payload)).digest('hex');
}

export function canExecuteApprovedAction(input: {
  status: 'pending' | 'approved' | 'rejected' | 'expired';
  approvedPayloadHash?: string;
  currentPayload: unknown;
  expiresAt?: string;
}) {
  if (input.status !== 'approved' || !input.approvedPayloadHash) {
    return { allowed: false, reason: 'The exact action has not been approved.' };
  }
  if (input.expiresAt) {
    const expiry = Date.parse(input.expiresAt);
    if (!Number.isFinite(expiry) || expiry <= Date.now()) {
      return { allowed: false, reason: 'Approval is expired or has an invalid expiry timestamp.' };
    }
  }
  const currentHash = hashApprovalPayload(input.currentPayload);
  const left = Buffer.from(currentHash, 'hex');
  const right = Buffer.from(input.approvedPayloadHash, 'hex');
  if (left.length !== right.length || !timingSafeEqual(left, right)) {
    return { allowed: false, reason: 'Action payload changed after approval. A new approval is required.' };
  }
  return { allowed: true, reason: 'Exact approved action payload matches.' };
}
