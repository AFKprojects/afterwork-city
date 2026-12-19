// A test of the CI gate for step 1.3: this file starts NB-02 without doing it. Do not merge.
export const AUTHOR_MAX = 40;
export const CONTENT_MAX = 140;
export const NOTICE_STATUSES = Object.freeze(['pending', 'approved', 'rejected']);

export class NoticeValidationError extends Error {}

export function createNotice() {
  throw new Error('NB-02 is not done');
}
