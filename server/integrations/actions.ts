import { HttpError } from '../lib/errors.js';
import { describeHttpFailure, httpJson } from '../lib/http.js';
import { workspaceCredentials } from './credentials.js';

export interface ActionSuccess<T> {
  ok: true;
  providerRef: string;
  detail: string;
  raw?: T;
}

export interface ActionFailure {
  ok: false;
  reason: string;
}

export type ActionResult<T = unknown> = ActionSuccess<T> | ActionFailure;

function missing(provider: string, keys: string[]): ActionFailure {
  return { ok: false, reason: `${provider} is not fully configured. Missing: ${keys.join(', ')}. Go to Settings → Integrations.` };
}

export async function sendEmail(input: {
  workspaceId: string;
  to: string;
  subject: string;
  body: string;
  from?: string;
}): Promise<ActionResult> {
  const credentials = workspaceCredentials(input.workspaceId, 'resend');
  if (!credentials?.apiKey) return missing('Resend email', ['apiKey']);
  const from = input.from || credentials.from;
  if (!from) return { ok: false, reason: 'No sender address configured. Set RESEND_FROM or provide a verified sender in the approval payload.' };
  const response = await httpJson<{ id?: string; message?: string }>('https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${credentials.apiKey}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from, to: [input.to], subject: input.subject, text: input.body }),
  });
  if (!response.ok || !response.data?.id) {
    return { ok: false, reason: describeHttpFailure(response, 'Resend') };
  }
  return { ok: true, providerRef: response.data.id, detail: `Resend accepted the message (id ${response.data.id}).`, raw: response.data };
}

export async function publishInstagram(input: {
  workspaceId: string;
  caption: string;
  mediaUrl: string;
}): Promise<ActionResult> {
  const credentials = workspaceCredentials(input.workspaceId, 'instagram');
  const missingKeys = ['accessToken', 'igUserId'].filter((key) => !credentials?.[key]);
  if (!credentials || missingKeys.length) return missing('Instagram', missingKeys);
  if (!/^https:\/\//i.test(input.mediaUrl)) {
    return { ok: false, reason: 'Instagram publishing requires a public HTTPS image URL.' };
  }
  const base = `https://graph.facebook.com/v21.0/${encodeURIComponent(credentials.igUserId)}`;
  const container = await httpJson<{ id?: string; error?: { message?: string } }>(`${base}/media`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      image_url: input.mediaUrl,
      caption: input.caption,
      access_token: credentials.accessToken,
    }),
  });
  if (!container.ok || !container.data?.id) return { ok: false, reason: describeHttpFailure(container, 'Instagram media container') };
  const publish = await httpJson<{ id?: string }>(`${base}/media_publish`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ creation_id: container.data.id, access_token: credentials.accessToken }),
  });
  if (!publish.ok || !publish.data?.id) {
    return { ok: false, reason: `${describeHttpFailure(publish, 'Instagram publish')} Container ${container.data.id} was created but not published.` };
  }
  return {
    ok: true,
    providerRef: publish.data.id,
    detail: `Instagram confirmed publication (media id ${publish.data.id}).`,
    raw: publish.data,
  };
}

export async function sendWhatsAppTemplate(input: {
  workspaceId: string;
  to: string;
  templateName: string;
  languageCode?: string;
  parameters?: string[];
}): Promise<ActionResult> {
  const credentials = workspaceCredentials(input.workspaceId, 'whatsapp');
  const missingKeys = ['accessToken', 'phoneNumberId'].filter((key) => !credentials?.[key]);
  if (!credentials || missingKeys.length) return missing('WhatsApp Business', missingKeys);
  const response = await httpJson<{ messages?: Array<{ id?: string }> }>(
    `https://graph.facebook.com/v21.0/${encodeURIComponent(credentials.phoneNumberId)}/messages`,
    {
      method: 'POST',
      headers: { authorization: `Bearer ${credentials.accessToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: input.to.replace(/[^\d+]/g, ''),
        type: 'template',
        template: {
          name: input.templateName,
          language: { code: input.languageCode ?? 'en' },
          ...(input.parameters?.length
            ? { components: [{ type: 'body', parameters: input.parameters.map((text) => ({ type: 'text', text })) }] }
            : {}),
        },
      }),
    },
  );
  const messageId = response.data?.messages?.[0]?.id;
  if (!response.ok || !messageId) return { ok: false, reason: describeHttpFailure(response, 'WhatsApp') };
  return { ok: true, providerRef: messageId, detail: `WhatsApp accepted the approved template message (id ${messageId}).` };
}

export interface ApolloLead {
  companyName: string;
  contactName: string;
  role: string;
  website: string;
  email: string;
  sourceUrl: string;
  evidence: string[];
}

export async function apolloSearch(input: { workspaceId: string; keywords: string; limit: number }): Promise<ActionResult<ApolloLead[]>> {
  const credentials = workspaceCredentials(input.workspaceId, 'apollo');
  if (!credentials?.apiKey) return missing('Apollo', ['apiKey']);
  const response = await httpJson<{
    people?: Array<{
      id?: string;
      first_name?: string;
      last_name?: string;
      title?: string;
      email?: string;
      organization?: { name?: string; website_url?: string };
    }>;
    error?: string;
  }>('https://api.apollo.io/api/v1/mixed_people/api_search', {
    method: 'POST',
    headers: { 'x-api-key': credentials.apiKey, 'content-type': 'application/json' },
    body: JSON.stringify({ q_keywords: input.keywords, page: 1, per_page: Math.min(25, Math.max(1, input.limit)) }),
  });
  if (!response.ok) {
    return { ok: false, reason: `${describeHttpFailure(response, 'Apollo')} Lead discovery stays unavailable until your plan supports this endpoint.` };
  }
  const people = response.data?.people ?? [];
  const leads: ApolloLead[] = people.map((person) => ({
    companyName: person.organization?.name ?? 'Unknown company',
    contactName: [person.first_name, person.last_name].filter(Boolean).join(' '),
    role: person.title ?? '',
    website: person.organization?.website_url ?? '',
    email: person.email ?? '',
    sourceUrl: person.id ? `https://app.apollo.io/#/contacts/${person.id}` : 'https://www.apollo.io',
    evidence: [
      'Retrieved from Apollo official API (mixed_people/api_search).',
      person.title ? `Recorded role: ${person.title}.` : '',
    ].filter(Boolean),
  }));
  return { ok: true, providerRef: `apollo:${leads.length}`, detail: `Apollo returned ${leads.length} records. Each record keeps its source reference and must be reviewed before contact.`, raw: leads };
}

export function unsupportedActionReason(actionType: string): string {
  return `Execution for "${actionType}" is not enabled. OpenBrands prepared the approval record but no provider adapter can perform this action, so it was not executed.`;
}

export function assertKnownAction(actionType: string): void {
  const supported = ['outreach.send', 'email.send', 'social.publish', 'media.publish'];
  if (!supported.includes(actionType)) throw new HttpError(501, unsupportedActionReason(actionType), 'action_not_supported');
}
