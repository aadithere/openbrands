import type { ActivityItem, ApprovalItem, OpenTask } from '../types';

export const initialActivity: ActivityItem[] = [
  { id: 'a1', title: 'Brand research workspace ready', detail: 'Your research desk is ready for a brief.', time: 'Just now', type: 'research' },
  { id: 'a2', title: 'Content quality checklist loaded', detail: 'Hook, pacing, captions, sound and brand fit.', time: '8 min ago', type: 'content' },
  { id: 'a3', title: 'Approval gate enabled', detail: 'External publishing and outreach require review.', time: 'Today', type: 'approval' },
];

export const initialApprovals: ApprovalItem[] = [
  { id: 'p1', title: 'Review first outreach draft', detail: 'A personalised introduction is ready for your review.', channel: 'Email draft', createdAt: 'Today' },
  { id: 'p2', title: 'Approve launch reel', detail: 'Video quality review passed. Publishing is still paused.', channel: 'Instagram draft', createdAt: 'Today' },
];

export const initialTasks: OpenTask[] = [
  { id: 't1', title: 'Set up your workspace profile', status: 'Queued', createdAt: 'Today' },
  { id: 't2', title: 'Explore the shared theme library', status: 'Complete', createdAt: 'Today' },
];

export const starterLeads = [
  { name: 'Northstar Wellness', role: 'Founder', fit: 'Strong fit', channel: 'Website contact form', note: 'Recent website refresh; content cadence looks inconsistent.' },
  { name: 'Forma Studio', role: 'Marketing Lead', fit: 'Potential fit', channel: 'Public business email', note: 'Growing social presence; could benefit from a short-form content system.' },
  { name: 'Common Ground Café', role: 'Owner', fit: 'Potential fit', channel: 'Instagram business profile', note: 'Seasonal product launches and frequent community posts.' },
];
