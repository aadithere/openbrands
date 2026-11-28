export interface ScopeInput {
  targetUrl: string;
  scopeDomains: string[];
  authorisationConfirmed: true;
  authorisationReference: string;
}

export function validateAuthorisedTarget(input: ScopeInput) {
  let target: URL;
  try {
    target = new URL(input.targetUrl);
  } catch {
    return { allowed: false, reason: 'Target URL is invalid.' };
  }
  if (!['http:', 'https:'].includes(target.protocol)) {
    return { allowed: false, reason: 'Only HTTP and HTTPS targets are accepted.' };
  }
  if (!input.authorisationReference.trim()) {
    return { allowed: false, reason: 'A written authorisation reference is required.' };
  }
  const normalisedScope = input.scopeDomains.map((host) => host.toLowerCase().trim()).filter(Boolean);
  const exactMatch = normalisedScope.includes(target.hostname.toLowerCase());
  if (!exactMatch) {
    return { allowed: false, reason: 'The target host is not explicitly included in the authorised scope.' };
  }
  return {
    allowed: true,
    reason: `Authorisation reference ${input.authorisationReference} was recorded and the host exactly matches the declared scope. No scan was started by this validation endpoint.`,
    target: target.origin,
  };
}
