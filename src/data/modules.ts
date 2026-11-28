export interface ModuleItem {
  id: string;
  label: string;
  icon: string;
  description: string;
  group: 'growth' | 'create' | 'manage';
}

export const modules: ModuleItem[] = [
  { id: 'research', label: 'Research', icon: 'Search', description: 'Research markets, competitors, leads and opportunities.', group: 'growth' },
  { id: 'browser', label: 'Browser', icon: 'Globe', description: 'Use a controlled browser to inspect sites and complete approved tasks.', group: 'manage' },
  { id: 'outreach', label: 'Outreach', icon: 'Mail', description: 'Find prospects, score fit and prepare personalised outreach drafts.', group: 'growth' },
  { id: 'social', label: 'Social', icon: 'Heart', description: 'Plan social content and manage your publishing calendar.', group: 'growth' },
  { id: 'build', label: 'Build', icon: 'PanelsTopLeft', description: 'Create websites, landing pages and digital products.', group: 'create' },
  { id: 'ads', label: 'Ads', icon: 'Megaphone', description: 'Prepare campaign structures, audiences and creative variations.', group: 'growth' },
  { id: 'messages', label: 'Messages', icon: 'MessagesSquare', description: 'Review conversations and prepare customer replies.', group: 'growth' },
  { id: 'documents', label: 'Documents', icon: 'FileText', description: 'Create briefs, questionnaires, proposals and reports.', group: 'manage' },
  { id: 'image', label: 'Image', icon: 'Image', description: 'Create brand visuals, product images and thumbnails.', group: 'create' },
  { id: 'videos', label: 'Videos', icon: 'Video', description: 'Create, review, improve and prepare videos for publishing.', group: 'create' },
  { id: 'schedule', label: 'Schedule', icon: 'ListChecks', description: 'Coordinate content, client calls, deadlines and workflows.', group: 'manage' },
  { id: 'library', label: 'Library', icon: 'Folder', description: 'Browse brand assets, project files and generated deliverables.', group: 'manage' },
  { id: 'settings', label: 'Settings', icon: 'Settings', description: 'Configure workspace, AI providers, integrations and design themes.', group: 'manage' },
  { id: 'approvals', label: 'Approvals', icon: 'ShieldCheck', description: 'Review anything that leaves your workspace or changes a live system.', group: 'manage' },
];
