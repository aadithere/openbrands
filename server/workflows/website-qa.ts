import { validateAuthorisedTarget } from '../policies/scope.js';

export interface WebsiteQaRequest {
  targetUrl: string;
  scopeDomains: string[];
  authorisationConfirmed: true;
  authorisationReference: string;
  runActiveSecurityScan: boolean;
}

export async function prepareWebsiteQa(request: WebsiteQaRequest) {
  const scope = validateAuthorisedTarget(request);
  if (!scope.allowed) throw new Error(scope.reason);
  return {
    target: scope.target,
    userFlowChecks: ['home-to-signup', 'navigation', 'contact-form', 'checkout-or-primary-CTA', 'mobile-layout', 'broken-links'],
    securityChecks: request.runActiveSecurityScan ? 'requires_explicit_scope_review_and_security_operator_approval' : 'passive_checks_only',
    scanner: 'OWASP ZAP adapter not configured',
    note: 'This is a test plan only. It does not scan the target or guarantee security.',
  };
}
