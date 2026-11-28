export interface SocialPostDraft {
  workspaceId: string;
  platform: 'instagram' | 'facebook' | 'linkedin' | 'other';
  accountId?: string;
  caption: string;
  mediaPaths: string[];
  scheduledAt?: string;
}

export function prepareSocialPublishing(post: SocialPostDraft) {
  if (!post.caption.trim()) throw new Error('A caption is required.');
  if (post.mediaPaths.length === 0) throw new Error('At least one media asset is required.');
  return {
    status: 'draft' as const,
    actionType: 'social.publish',
    exactPayload: post,
    requiresHumanApproval: true,
    requiresConnectedOfficialAccount: true,
    note: 'No post is published by this function. The production Meta/other platform connector must re-check account permissions and approval immediately before publishing.',
  };
}
