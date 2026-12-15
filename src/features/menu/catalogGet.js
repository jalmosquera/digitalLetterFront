import api from '@shared/services/api';

// Only the public menu opts in. Never replay a mutation or a generic 500.
const catalogPaths = new Set(['/products/', '/categories/', '/promotions/active/', '/carousel-cards/active/', '/company/']);

function waitForRetry(seconds, signal) {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, seconds * 1000);
    function abort() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    signal.addEventListener('abort', abort, { once: true });
  });
}

export async function catalogGet(url, { signal }) {
  const path = url.split('?')[0];
  if (!catalogPaths.has(path)) throw new Error('Unsupported catalog endpoint');
  const get = () => api.get(url, { signal, timeout: 10000 });
  try {
    return await get();
  } catch (error) {
    if (error.response?.status !== 503 || signal.aborted) throw error;
    // Cross-origin responses may not expose Retry-After to JavaScript.
    const seconds = Number(error.response.headers?.['retry-after'] ?? 1);
    if (!Number.isInteger(seconds) || seconds < 1 || seconds > 10) throw error;
    await waitForRetry(seconds, signal);
    signal.throwIfAborted();
    return get();
  }
}
