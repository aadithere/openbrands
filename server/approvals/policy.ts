import type { ActionType } from '../../shared/schemas.js';

export type RiskClass = 'read' | 'write' | 'external' | 'financial' | 'destructive';

export interface ActionPolicy {
  actionType: ActionType;
  risk: RiskClass;
  requiresApproval: boolean;
  /** High-friction approvals expire faster and are labelled as such in the UI. */
  highFriction: boolean;
  reason: string;
  dataCategories: string[];
  expiryMinutes: number;
}

const policies: Record<ActionType, Omit<ActionPolicy, 'actionType'>> = {
  'outreach.send': {
    risk: 'external',
    requiresApproval: true,
    highFriction: false,
    reason: 'Outbound contact is an external action and must be reviewed by the owner.',
    dataCategories: ['prospect contact details', 'message content'],
    expiryMinutes: 120,
  },
  'email.send': {
    risk: 'external',
    requiresApproval: true,
    highFriction: false,
    reason: 'Sending email leaves the workspace and reaches a third party.',
    dataCategories: ['recipient email', 'message content'],
    expiryMinutes: 120,
  },
  'social.publish': {
    risk: 'external',
    requiresApproval: true,
    highFriction: false,
    reason: 'Publishing changes a public account.',
    dataCategories: ['caption and media'],
    expiryMinutes: 180,
  },
  'deploy.preview': {
    risk: 'external',
    requiresApproval: true,
    highFriction: false,
    reason: 'A preview deployment creates a public URL.',
    dataCategories: ['website build'],
    expiryMinutes: 180,
  },
  'deploy.production': {
    risk: 'external',
    requiresApproval: true,
    highFriction: false,
    reason: 'A production deployment changes the live site served to customers.',
    dataCategories: ['website build', 'domain configuration'],
    expiryMinutes: 120,
  },
  'ads.budget': {
    risk: 'financial',
    requiresApproval: true,
    highFriction: true,
    reason: 'Advertising spend and budget changes are financial actions.',
    dataCategories: ['ad account', 'audience', 'creative'],
    expiryMinutes: 30,
  },
  'payment.create': {
    risk: 'financial',
    requiresApproval: true,
    highFriction: true,
    reason: 'Creating a payment or charge is a high-friction financial action.',
    dataCategories: ['billing details', 'amount'],
    expiryMinutes: 15,
  },
  'data.delete': {
    risk: 'destructive',
    requiresApproval: true,
    highFriction: true,
    reason: 'Deleting records or files is destructive and requires explicit review.',
    dataCategories: ['workspace records'],
    expiryMinutes: 15,
  },
  'account.settings': {
    risk: 'external',
    requiresApproval: true,
    highFriction: true,
    reason: 'Changing account, profile or security settings can affect access.',
    dataCategories: ['account configuration'],
    expiryMinutes: 30,
  },
  'security.active_scan': {
    risk: 'destructive',
    requiresApproval: true,
    highFriction: true,
    reason: 'Active security testing can affect a live target and needs written authorisation plus a scoped approval.',
    dataCategories: ['target host', 'test payloads'],
    expiryMinutes: 60,
  },
  'security.passive_scan': {
    risk: 'read',
    requiresApproval: true,
    highFriction: false,
    reason: 'Passive checks still require a recorded authorisation for the exact host.',
    dataCategories: ['target host'],
    expiryMinutes: 120,
  },
  'browser.external_submit': {
    risk: 'external',
    requiresApproval: true,
    highFriction: false,
    reason: 'Submitting a form or changing third-party state through the browser is external.',
    dataCategories: ['form contents'],
    expiryMinutes: 60,
  },
  'document.send': {
    risk: 'external',
    requiresApproval: true,
    highFriction: false,
    reason: 'Sending a questionnaire, proposal or document reaches a third party.',
    dataCategories: ['document content', 'recipient'],
    expiryMinutes: 120,
  },
  'media.publish': {
    risk: 'external',
    requiresApproval: true,
    highFriction: false,
    reason: 'Publishing media changes a public account.',
    dataCategories: ['media', 'caption'],
    expiryMinutes: 180,
  },
};

export function policyFor(actionType: ActionType): ActionPolicy {
  const policy = policies[actionType];
  if (!policy) {
    return {
      actionType,
      risk: 'external',
      requiresApproval: true,
      highFriction: true,
      reason: 'Unrecognised external action. Deny-by-default policy requires approval.',
      dataCategories: ['unknown'],
      expiryMinutes: 30,
    };
  }
  return { actionType, ...policy };
}

/** Local, reversible work that may run automatically inside workspace scope. */
export function isAutoAllowed(action: string): boolean {
  return [
    'research.read_public_page',
    'artifact.write',
    'task.create',
    'browser.navigate',
    'media.probe',
    'website.passive_check',
  ].includes(action);
}
