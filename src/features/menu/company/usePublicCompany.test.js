import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import api from '@shared/services/api';
import usePublicCompany from './usePublicCompany';
import isOrderingEnabled from './isOrderingEnabled';

vi.mock('@shared/services/api', () => ({ default: { get: vi.fn() } }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.resetAllMocks(); });

it('suspende añadir desde la actualización periódica hasta confirmar el horario tras un 503', async () => {
  vi.useFakeTimers();
  try {
    const company = { id: 1, business_hours: 'Lun-Dom: 00:00 - 23:59',
      delivery_enabled_days: Object.fromEntries(['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'].map(day => [day, true])) };
    const reply = { data: { results: [company] } };
    api.get.mockResolvedValueOnce(reply).mockRejectedValueOnce({ response: { status: 503 } }).mockResolvedValueOnce(reply);
    const { result, unmount } = renderHook(() => usePublicCompany('/'));
    await act(async () => vi.advanceTimersByTimeAsync(0));
    expect(result.current.isOrderingEnabled).toBe(true);
    await act(async () => vi.advanceTimersByTimeAsync(60_500));
    expect(result.current.company).toEqual(company);
    expect(result.current.isOrderingEnabled).toBe(false);
    await act(async () => vi.advanceTimersByTimeAsync(500));
    expect(api.get).toHaveBeenCalledTimes(3);
    expect(result.current.isOrderingEnabled).toBe(true);
    unmount();
  } finally { vi.useRealTimers(); }
});

it('no vuelve a habilitar pedidos si falla la actualización tras un cierre', async () => {
  const closed = { id: 1, delivery_enabled_days: Object.fromEntries(['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'].map(day => [day, false])) };
  api.get.mockResolvedValueOnce({ data: { results: [closed] } }).mockRejectedValueOnce(new Error('offline'));
  const { result, rerender } = renderHook(path => usePublicCompany(path), { initialProps: '/' });
  await waitFor(() => expect(result.current.company).toEqual(closed));
  expect(result.current.isOrderingEnabled).toBe(false);
  await act(async () => rerender('/product/1'));
  expect(result.current.error).toBe(true);
  expect(result.current.isOrderingEnabled).toBe(false);
  expect(result.current.company).toEqual(closed);
});

it('no habilita pedidos antes de recibir los ajustes ni si llegan vacíos', async () => {
  api.get.mockResolvedValueOnce({ data: { results: [] } });
  const { result } = renderHook(() => usePublicCompany('/'));
  expect(result.current.isOrderingEnabled).toBe(false);
  await waitFor(() => expect(result.current.error).toBe(true));
  expect(result.current.isOrderingEnabled).toBe(false);
});

it('un registro sin horarios ni días no es una autorización', async () => {
  api.get.mockResolvedValueOnce({ data: { results: [{ id: 1 }] } });
  const { result } = renderHook(() => usePublicCompany('/'));
  await waitFor(() => expect(result.current.company?.id).toBe(1));
  expect(result.current.isOrderingEnabled).toBe(false);
});

it('no hereda el permiso de una ruta anterior mientras carga el detalle', async () => {
  const days = ['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'];
  const company = { id: 1, delivery_enabled_days: Object.fromEntries(days.map(day => [day, true])),
    business_hours: days.map(day => `${day}: 00:00 - 23:59`).join('\n') };
  api.get.mockResolvedValueOnce({ data: { results: [company] } }).mockReturnValueOnce(new Promise(() => {}));
  const { result, rerender } = renderHook(path => usePublicCompany(path), { initialProps: '/' });
  await waitFor(() => expect(result.current.isOrderingEnabled).toBe(true));
  rerender('/product/1');
  expect(result.current.isOrderingEnabled).toBe(false);
});

it('volver a portada antes de recibir respuesta no reutiliza la autorización antigua', async () => {
  const company = { id: 1, business_hours: 'Lun-Dom: 00:00 - 23:59',
    delivery_enabled_days: Object.fromEntries(['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'].map(day => [day, true])) };
  api.get.mockResolvedValueOnce({ data: { results: [company] } }).mockReturnValue(new Promise(() => {}));
  const { result, rerender } = renderHook(path => usePublicCompany(path), { initialProps: '/' });
  await waitFor(() => expect(result.current.isOrderingEnabled).toBe(true));
  rerender('/product/1');
  rerender('/');
  expect(result.current.isOrderingEnabled).toBe(false);
});

it('interpreta el intervalo semanal por defecto del servidor', () => {
  const config = { business_hours: 'Lun-Dom: 08:00 - 23:00', delivery_enabled_days: { Mar: true } };
  expect(isOrderingEnabled(config, new Date('2026-12-15T07:45:00+01:00'))).toBe(false);
  expect(isOrderingEnabled(config, new Date('2026-12-15T09:00:00+01:00'))).toBe(true);
});

it('respeta días y horarios del comercio', () => {
  const schedule = { delivery_enabled_days: { Lun: true, Mar: true }, business_hours: 'Lun: 12:00 - 19:00\nMar: Cerrado' };
  expect(isOrderingEnabled(schedule, new Date('2026-12-14T11:59:00+01:00'))).toBe(false);
  expect(isOrderingEnabled(schedule, new Date('2026-12-14T12:00:00+01:00'))).toBe(true);
  expect(isOrderingEnabled(schedule, new Date('2026-12-15T13:00:00+01:00'))).toBe(false);
});
it('una configuración parcial no confirma que se pueda pedir hoy', () => {
  const now = new Date('2026-12-15T12:00:00+01:00');
  const config = { business_hours: 'Lun-Dom: 00:00 - 23:59' };
  expect(isOrderingEnabled(config, now)).toBe(false);
  expect(isOrderingEnabled({ ...config, delivery_enabled_days: { Lun: true } }, now)).toBe(false);
});

it('el cierre del martes prevalece sobre la semana completa', () => {
  const config = { delivery_enabled_days: { Mar: true }, business_hours: 'Lun-Dom: 00:00 - 23:59\nMar: Cerrado' };
  expect(isOrderingEnabled(config, new Date('2026-12-15T12:00:00+01:00'))).toBe(false);
});

it('calcula el día y la hora en Madrid incluso en verano', () => {
  const config = { delivery_enabled_days: { Mar: true }, business_hours: 'Mar: 00:00 - 01:00' };
  expect(isOrderingEnabled(config, new Date('2026-07-13T22:30:00Z'))).toBe(true);
});
