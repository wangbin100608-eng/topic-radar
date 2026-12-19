import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseTrends24 } from '../lib/parse-trends24.js';
import { REGIONS } from '../lib/config.js';
import { buildBoards } from '../lib/boards.js';

export const TESTS_DIR = path.dirname(fileURLToPath(import.meta.url));
export const FIXTURES_DIR = path.join(TESTS_DIR, '..', 'fixtures');

export const REGION_FILES = {
  worldwide: 't24-worldwide.html',
  'united-states': 't24-united-states.html',
  'united-kingdom': 't24-united-kingdom.html',
  japan: 't24-japan.html',
  india: 't24-india.html',
};

export function readFixture(name) {
  return fs.readFileSync(path.join(FIXTURES_DIR, name), 'utf8');
}

/** Parse the 5 copied trends24.in pages in REGIONS order. */
export function parseRegionFixtures() {
  return REGIONS.map((region) => ({
    region,
    snapshots: parseTrends24(readFixture(REGION_FILES[region.id])).snapshots,
  }));
}

export function loadFixtureBoards() {
  const results = parseRegionFixtures();
  return { results, ...buildBoards(results) };
}
