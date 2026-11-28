import type { ConnectorStatus } from './types.js';

/** Official Meta API adapter boundary. No browser-cookie automation or scraping. */
export class MetaConnector {
  status(): ConnectorStatus {
    const configured = Boolean(process.env.META_APP_ID && process.env.META_APP_SECRET && process.env.META_ACCESS_TOKEN);
    return {
      provider: 'meta',
      connected: configured,
      detail: configured ? 'Credentials detected; account permissions and app review still need verification.' : 'Configure Meta app credentials and complete the required account/app permission setup.',
    };
  }

  async createPostDraft(_input: { caption: string; mediaUrl?: string }) {
    return { status: 'draft' as const, detail: 'Draft prepared. Publishing is not implemented and requires an approved Meta API connection plus human approval.' };
  }
}
