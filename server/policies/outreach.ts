export type OutreachChannel = 'email' | 'instagram' | 'whatsapp';

export interface OutreachPolicyInput {
  channel: OutreachChannel;
  hasPermission: boolean;
  optedOut: boolean;
  approvalGranted: boolean;
  messageType: 'service' | 'marketing' | 'sales';
}

export function evaluateExternalAction(input: OutreachPolicyInput) {
  if (input.optedOut) {
    return { allowed: false, reason: 'Recipient has opted out. Suppress all further outreach.' };
  }
  if (!input.hasPermission) {
    return { allowed: false, reason: 'No documented permission or lawful contact basis is recorded. Keep this as research only.' };
  }
  if (!input.approvalGranted) {
    return { allowed: false, reason: 'A human must approve the exact message, recipient and channel before sending.' };
  }
  if (input.channel === 'whatsapp') {
    return { allowed: false, reason: 'The WhatsApp sending connector is not implemented. Production use also requires the official Business Platform and applicable opt-in/template rules.' };
  }
  if (input.channel === 'instagram') {
    return { allowed: false, reason: 'The Instagram sending connector is not implemented. Production use requires an eligible professional account, approved permissions and an eligible conversation.' };
  }
  return { allowed: false, reason: 'The email draft passed the starter checks, but no sending connector is enabled. This endpoint never sends messages.' };
}
