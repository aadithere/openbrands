export type LeadStage = 'research' | 'qualified' | 'draft_ready' | 'contacted' | 'replied' | 'call_booked' | 'proposal' | 'won' | 'lost' | 'suppressed';

export interface FreelanceLead {
  id: string;
  company: string;
  contactName?: string;
  source: string;
  stage: LeadStage;
  permissionBasis?: string;
  optedOut: boolean;
}

export function canPrepareOutreach(lead: FreelanceLead) {
  if (lead.optedOut || lead.stage === 'suppressed' || lead.stage === 'lost') return false;
  return lead.stage === 'qualified' || lead.stage === 'draft_ready';
}

export function nextAfterClosedWon(lead: FreelanceLead) {
  if (lead.stage !== 'won') throw new Error('Client onboarding can only start after a human marks the deal as won.');
  return {
    next: ['create-client-folder', 'send-questionnaire-for-approval', 'collect-answers', 'generate-project-brief', 'prepare-kickoff-pack'],
    automaticExternalSend: false,
    note: 'Questionnaire and onboarding messages remain drafts until approved by the workspace owner.',
  };
}
