export type EntryPath =
  | 'own-freelance'
  | 'own-brand'
  | 'start-freelancing'
  | 'start-brand';

export type BusinessMode = 'freelance' | 'brand';

export interface WorkspaceProfile {
  id: string;
  name: string;
  path: EntryPath;
  mode: BusinessMode;
  niche: string;
  website?: string;
  themeId: string;
  createdAt: string;
}

export interface ThemePreset {
  id: string;
  name: string;
  category: string;
  description: string;
  accent: string;
  accentSoft: string;
  panel: string;
  panelStrong: string;
  canvas: string;
  text: string;
  muted: string;
  border: string;
  radius: string;
  font: string;
  shadow: string;
}

export interface ActivityItem {
  id: string;
  title: string;
  detail: string;
  time: string;
  type: 'research' | 'content' | 'build' | 'approval' | 'system';
}

export interface ApprovalItem {
  id: string;
  title: string;
  detail: string;
  channel: string;
  createdAt: string;
}

export interface OpenTask {
  id: string;
  title: string;
  status: 'Queued' | 'In progress' | 'Needs approval' | 'Complete';
  createdAt: string;
}
