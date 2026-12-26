/**
 * `createApi()` options from environment variables, for the standalone server
 * (server/index.js lists them). Empty variables count as unset.
 * @param {Record<string, string | undefined>} env
 */
export function optionsFromEnv(env) {
  const options = {};
  if (env.DRIFTCHA_SECRET) options.secret = env.DRIFTCHA_SECRET;
  if (env.DRIFTCHA_SITEVERIFY_SECRET) options.siteverifySecret = env.DRIFTCHA_SITEVERIFY_SECRET;

  for (const [name, key] of [
    ['DRIFTCHA_BIND_SESSION_TO_IP', 'bindSessionToIp'],
    ['DRIFTCHA_BIND_TOKEN_TO_IP', 'bindTokenToIp']
  ]) {
    const value = env[name]?.trim();
    if (!value) continue;
    if (value !== 'true' && value !== 'false')
      throw new RangeError(`Driftcha: ${name} must be true or false`);
    options[key] = value === 'true';
  }
  if (env.DRIFTCHA_MAX_WRONG_ANSWERS?.trim())
    options.maxWrongAnswers = Number(env.DRIFTCHA_MAX_WRONG_ANSWERS);

  const origins = (env.DRIFTCHA_CORS ?? '')
    .split(',')
    .map(origin => origin.trim())
    .filter(Boolean);
  if (origins.length) options.cors = origins.includes('*') ? '*' : origins;

  const header = env.DRIFTCHA_CLIENT_IP_HEADER?.trim().toLowerCase();
  if (header) {
    options.clientIp = req => {
      // A list such as X-Forwarded-For: only the last entry was written by our proxy;
      // anything before it came with the request and can be made up.
      const last = String(req.headers[header] ?? '')
        .split(',')
        .at(-1)
        .trim();
      return last || (req.socket?.remoteAddress ?? 'unknown');
    };
  }
  return options;
}
