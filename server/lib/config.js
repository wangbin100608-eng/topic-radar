/**
 * Runtime configuration and source metadata.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const CACHE_TTL_SECONDS = 300;
export const STALE_CACHE_TTL_SECONDS = 60;
export const FAILURE_CACHE_TTL_SECONDS = 30;
export const FETCH_TIMEOUT_MS = 12000;
export const FETCH_RETRIES = 1;
export const BRAND24_URL = 'https://brand24.com/twitter-monitoring/';
export const GLOBALTRENDRADAR_URL = 'https://www.globaltrendradar.com/';

/**
 * Supplementary source: getdaytrends.com has one "Now" page per region with
 * 50 trends and 24h tweet volumes. Region ids match REGIONS above; the
 * worldwide page is the site root.
 */
export const GETDAYTRENDS_BASE_URL = 'https://getdaytrends.com/';
export const GETDAYTRENDS_REGION_PATHS = {
  worldwide: '',
  'united-states': 'united-states/',
  'united-kingdom': 'united-kingdom/',
  japan: 'japan/',
  india: 'india/',
};

export function getDayTrendsUrl(regionId) {
  const path = GETDAYTRENDS_REGION_PATHS[regionId];
  if (path == null) throw new Error(`unknown getdaytrends region: ${regionId}`);
  return `${GETDAYTRENDS_BASE_URL}${path}`;
}

/**
 * Region order matters: it is the priority order used for tie-breaking display
 * names and for the order of regionCodes in the global board.
 */
export const REGIONS = [
  {
    id: 'worldwide',
    label: '全球榜',
    boardLabel: '全球',
    code: 'WW',
    url: 'https://trends24.in/',
  },
  {
    id: 'united-states',
    label: '美国',
    boardLabel: '美国',
    code: 'US',
    url: 'https://trends24.in/united-states/',
  },
  {
    id: 'united-kingdom',
    label: '英国',
    boardLabel: '英国',
    code: 'UK',
    url: 'https://trends24.in/united-kingdom/',
  },
  {
    id: 'japan',
    label: '日本',
    boardLabel: '日本',
    code: 'JP',
    url: 'https://trends24.in/japan/',
  },
  {
    id: 'india',
    label: '印度',
    boardLabel: '印度',
    code: 'IN',
    url: 'https://trends24.in/india/',
  },
];

export const REGION_BY_ID = Object.fromEntries(REGIONS.map((r) => [r.id, r]));
/** The worldwide page feeds the global board only; the four regions get boards. */
export const BOARD_REGION_IDS = ['united-states', 'united-kingdom', 'japan', 'india'];
export const BOARD_ORDER = ['global', ...BOARD_REGION_IDS];

export const SERVER_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ROOT_DIR = path.resolve(SERVER_DIR, '..');
// Env overrides exist so tests can point at a temporary snapshot directory.
export const DATA_DIR = process.env.TOPIC_RADAR_DATA_DIR || path.join(ROOT_DIR, 'data');
export const SNAPSHOT_PATH =
  process.env.TOPIC_RADAR_SNAPSHOT_PATH || path.join(DATA_DIR, 'snapshot.json');
export const FIXTURES_DIR = path.join(SERVER_DIR, 'fixtures');
