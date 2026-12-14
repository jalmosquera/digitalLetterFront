import { afterEach, expect, it, vi } from 'vitest';
import api from '@shared/services/api';
import { catalogGet } from './catalogGet';

vi.mock('@shared/services/api', () => ({ default: { get: vi.fn() } }));
afterEach(() => { vi.useRealTimers(); vi.resetAllMocks(); });

it('no repite errores genéricos del servidor', async () => {
  const failure = { response: { status: 500 } };
  api.get.mockRejectedValue(failure);
  await expect(catalogGet('/products/', new AbortController())).rejects.toBe(failure);
  expect(api.get).toHaveBeenCalledTimes(1);
});

it('rechaza rutas de pedidos antes de consultar', async () => {
  await expect(catalogGet('/orders/', new AbortController())).rejects.toThrow();
  expect(api.get).not.toHaveBeenCalled();
});

it('espera Retry-After y no repite de nuevo si persiste el 503', async () => {
  vi.useFakeTimers();
  const failure = { response: { status: 503, headers: { 'retry-after': '2' } } };
  api.get.mockRejectedValue(failure);
  const query = '/products/?page=2&available=true';
  const result = expect(catalogGet(query, new AbortController())).rejects.toBe(failure);
  await vi.advanceTimersByTimeAsync(1999);
  expect(api.get).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  await result;
  expect(api.get.mock.calls.map(([url]) => url)).toEqual([query, query]);
});

it('al cambiar de filtro se cancela la espera anterior', async () => {
  vi.useFakeTimers();
  const controller = new AbortController();
  api.get.mockRejectedValue({ response: { status: 503 } });
  const result = expect(catalogGet('/categories/', controller)).rejects.toMatchObject({ name: 'AbortError' });
  await vi.advanceTimersByTimeAsync(20);
  controller.abort();
  await result;
  await vi.advanceTimersByTimeAsync(5000);
  expect(api.get).toHaveBeenCalledTimes(1);
});
