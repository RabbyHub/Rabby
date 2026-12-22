import i18n from 'i18next';
import { reviewTransport } from './reviewTransport';
import type { ReviewAsk } from './reviewTransport';

// The review of a signing request, as the UI reads it. The service behind it
// is chosen in reviewTransport.ts.

/** The language checks and answers are asked for in. */
export const reviewLanguage = () => i18n.language || 'en';

/** Whether there is a service to put questions to. */
export const canAskReview = () => reviewTransport !== null;

export const askReview = async (params: ReviewAsk) => {
  if (!reviewTransport) throw new Error('There is no review service');
  return reviewTransport.ask(params);
};

/** The note of a stand-in for the real service, if one is in use. */
export const reviewNotice = (language: string) =>
  reviewTransport?.notice?.(language);
