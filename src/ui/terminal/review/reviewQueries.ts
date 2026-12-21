import { queryOptions } from '@tanstack/react-query';
import i18n from 'i18next';
import { createQueryKey } from '@/ui/query';
import { reviewTransport } from './reviewTransport';
import type { ReviewSnapshot, ReviewTurn } from './reviewTransport';

// The review of a signing request, as the UI reads it. The service behind it
// is chosen in reviewTransport.ts.

const RESOURCE = 'terminalReview';

/** The language answers are asked for in. */
export const reviewLanguage = () => i18n.language || 'en';

/**
 * The explanation a review starts with. Its key holds all that is sent, so
 * an explanation is never shown for another request, revision or status.
 * Nothing of it is kept once the request is closed.
 */
export const reviewOpeningQueryOptions = (
  snapshot: ReviewSnapshot,
  language: string
) =>
  queryOptions({
    queryKey: createQueryKey(RESOURCE, {}, { snapshot, language }),
    queryFn: ({ signal }) =>
      reviewTransport.open({ snapshot, language, signal }),
    staleTime: Infinity,
    gcTime: 0,
  });

export const askReview = (params: {
  snapshot: ReviewSnapshot;
  turns: ReviewTurn[];
  question: string;
  language: string;
}) => reviewTransport.ask(params);

/** The note of a stand-in for the real service, if one is in use. */
export const reviewNotice = (language: string) =>
  reviewTransport.notice?.(language);
