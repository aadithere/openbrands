import type { ConnectorStatus, LeadRecord } from './types.js';

/**
 * Apollo adapter boundary.
 *
 * Wire this to the current Apollo API documentation after the workspace has an
 * API key and the exact endpoint/credit entitlement is known. Never put the key
 * in browser code. This starter intentionally does not scrape LinkedIn or
 * bypass provider limits.
 */
export class ApolloConnector {
  private readonly apiKey = process.env.APOLLO_API_KEY;

  status(): ConnectorStatus {
    return {
      provider: 'apollo',
      connected: Boolean(this.apiKey),
      detail: this.apiKey ? 'Server API key detected; endpoint adapter still needs configuration.' : 'Add APOLLO_API_KEY to the server environment.',
    };
  }

  async searchLeads(_query: string): Promise<LeadRecord[]> {
    if (!this.apiKey) throw new Error('Apollo is not connected. Add APOLLO_API_KEY on the server.');
    throw new Error('Apollo search adapter is not enabled in this starter. Implement against the current official API and account entitlements.');
  }
}
