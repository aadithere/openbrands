export interface ConnectorStatus {
  provider: string;
  connected: boolean;
  detail: string;
}

export interface LeadRecord {
  name: string;
  company?: string;
  role?: string;
  website?: string;
  email?: string;
  source: string;
  sourceUrl?: string;
  notes?: string;
}

export interface OutreachDraft {
  recipient: string;
  channel: 'email' | 'instagram' | 'whatsapp';
  subject?: string;
  body: string;
  status: 'draft';
  permissionBasis?: string;
}
