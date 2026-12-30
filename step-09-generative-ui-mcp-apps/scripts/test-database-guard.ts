const NEON_TEST_HOST = 'ep-still-glade-beuao7c9.c-9.us-east-2.aws.neon.tech';
const NEON_TEST_SEARCH = new Set(['?sslmode=require', '?sslmode=require&channel_binding=require']);

/** Fail closed BEFORE creating a client or invoking a migration. */
export function assertTestDatabase(value: string | undefined, devUrl?: string): boolean {
  if (!value?.trim()) return false;
  let url: URL;
  try { url = new URL(value); } catch { throw Error('Unsafe TEST_DATABASE_URL (value hidden).'); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || url.hash || value === devUrl) {
    throw Error('Refusing TEST_DATABASE_URL: unsafe protocol, hash, or identical to DATABASE_URL.');
  }
  const path = decodeURIComponent(url.pathname);
  const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    && path === '/step-09-test' && !url.search;
  const isNeonStep09Test = url.hostname === NEON_TEST_HOST
    && (url.port === '' || url.port === '5432')
    && path === '/learn_mcp_step09_test'
    && NEON_TEST_SEARCH.has(url.search)
    && url.username !== '' && url.password !== '';
  if (!isLocal && !isNeonStep09Test) {
    throw Error('Refusing TEST_DATABASE_URL: only local step-09-test or the designated Neon step-09-test database is allowed.');
  }
  if (devUrl) {
    try { const dev = new URL(devUrl); if (dev.hostname === url.hostname && dev.port === url.port && dev.pathname === url.pathname) throw Error('Test and development database targets overlap.'); }
    catch (error) { if (error instanceof Error && error.message.includes('overlap')) throw error; }
  }
  return true;
}
