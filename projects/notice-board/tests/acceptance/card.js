// Acceptance tests of the task cards. The city maintainer writes this folder; agents never change it.
import { existsSync } from 'node:fs';
import { test } from 'node:test';

const projectRoot = new URL('../../', import.meta.url);
const requested = (process.env.ACCEPTANCE_TASK ?? '').split(/[\s,]+/).filter(Boolean);
const listing = process.env.ACCEPTANCE_LIST === '1';
const running = new Set();

// When the code under test ends the process, for example with process.exit(0), the tests that are
// still running would vanish from the results instead of failing. Make the process fail instead.
process.on('exit', () => {
  if (running.size === 0) return;
  process.exitCode = 1;
  for (const name of running) console.error(`${name}: the process exited before this test finished`);
});

/**
 * Returns a `test` function for the acceptance tests of one card.
 *
 * The tests are required as soon as one of the card's files exists, or when ACCEPTANCE_TASK names
 * the card. Until then they are skipped, so cards that nobody has started do not fail `npm test`.
 * With ACCEPTANCE_LIST=1 every test is skipped without running, so the card checker can list the
 * tests without running any code under test.
 */
export function cardTests(cardId, files) {
  const started = files.some((file) => existsSync(new URL(file, projectRoot)));
  const required = requested.includes(cardId) || started;
  const skip = listing ? 'counting the tests' : required ? false : `${cardId} is not started yet`;
  return (name, fn) => {
    const fullName = `${cardId}: ${name}`;
    return test(fullName, { skip }, async (context) => {
      running.add(fullName);
      try {
        await fn(context);
      } finally {
        running.delete(fullName);
      }
    });
  };
}
