// Acceptance tests of the task cards. The city maintainer writes this folder; agents never change it.
import { existsSync } from 'node:fs';
import { test } from 'node:test';

const projectRoot = new URL('../../', import.meta.url);
const requested = (process.env.ACCEPTANCE_TASK ?? '').split(/[\s,]+/).filter(Boolean);

/**
 * Returns a `test` function for the acceptance tests of one card.
 *
 * The tests are required as soon as one of the card's files exists, or when ACCEPTANCE_TASK names
 * the card. Until then they are skipped, so cards that nobody has started do not fail `npm test`.
 * A pull request for a card runs with ACCEPTANCE_TASK set, so it cannot pass by doing nothing.
 */
export function cardTests(cardId, files) {
  const started = files.some((file) => existsSync(new URL(file, projectRoot)));
  const skip = requested.includes(cardId) || started ? false : `${cardId} is not started yet`;
  return (name, fn) => test(`${cardId}: ${name}`, { skip }, fn);
}
