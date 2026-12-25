/** Hands every /api/* request to the one Durable Object that runs the mock server. */
export function onRequest({ request, env }) {
  const id = env.DEMO.idFromName('demo');
  return env.DEMO.get(id, { locationHint: 'weur' }).fetch(request);
}
