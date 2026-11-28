export interface BrandContentBrief {
  brandName: string;
  audience: string;
  offer: string;
  channels: string[];
  contentCount: number;
}

export interface VideoReview {
  passed: boolean;
  issues: string[];
  suggestedEdits: string[];
}

/**
 * Workflow contract for: research -> ideate -> script -> produce -> review -> revise.
 * Connect a local FFmpeg pipeline and an optional video-generation provider later.
 */
export async function prepareBrandContentWorkflow(brief: BrandContentBrief) {
  if (!brief.brandName.trim() || !brief.audience.trim() || !brief.offer.trim()) {
    throw new Error('Brand name, audience and offer are required before content planning.');
  }
  return {
    workflow: 'brand-content-production',
    status: 'planned',
    steps: [
      { key: 'research', status: 'not_started' },
      { key: 'content-ideas', status: 'not_started' },
      { key: 'scripts-and-storyboards', status: 'not_started' },
      { key: 'video-production', status: 'requires_provider' },
      { key: 'quality-review', checks: ['hook', 'pacing', 'captions', 'audio', 'brand-fit', 'CTA'], status: 'not_started' },
      { key: 'revision-loop', maxPasses: 2, status: 'not_started' },
      { key: 'human-publish-approval', status: 'required' },
    ],
    input: brief,
    note: 'This function returns a workflow plan. It does not create media or publish content yet.',
  };
}

export function decideVideoRevision(review: VideoReview, pass: number, maxPasses = 2) {
  if (review.passed) return { next: 'approval' as const, reason: 'Quality checks passed.' };
  if (pass >= maxPasses) return { next: 'human_review' as const, reason: 'Revision limit reached. Ask a person to review the remaining issues.' };
  return { next: 'revise' as const, reason: 'Issues remain; prepare a targeted revision.' };
}
