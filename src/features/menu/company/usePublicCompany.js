import { useEffect, useState } from 'react';
import { catalogGet } from '../catalogGet';
import isOrderingEnabled from './isOrderingEnabled';

const refreshIntervalMs = 60_000;

// One live public snapshot per route, shared by every consumer in the menu layout.
const usePublicCompany = (pathname) => {
  const [snapshot, setSnapshot] = useState({ pathname, company: null, isOrderingEnabled: false, error: false });

  // Invalidate on every transition, including a quick return to the same URL.
  if (snapshot.pathname !== pathname) {
    setSnapshot({ pathname, company: snapshot.company, isOrderingEnabled: false, error: false });
  }

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let pending = false;

    const refresh = async () => {
      if (pending) return;
      pending = true;
      try {
        const { data } = await catalogGet('/company/', { signal });
        if (signal.aborted) return;
        const company = data?.results?.[0] ?? null;
        if (!company || typeof company !== 'object' || !company.id) throw new Error('Missing company');
        setSnapshot({ pathname, company, isOrderingEnabled: isOrderingEnabled(company), error: false });
      } catch {
        if (signal.aborted) return;
        // Keep contact details, but never offer orders on an unconfirmed schedule.
        setSnapshot(previous => ({ ...previous, isOrderingEnabled: false, error: true }));
      } finally {
        pending = false;
      }
    };

    refresh();
    const intervalId = setInterval(() => {
      // Keep contact data visible, but do not use stale permission while refreshing.
      setSnapshot(previous => previous.isOrderingEnabled
        ? { ...previous, isOrderingEnabled: false }
        : previous);
      refresh();
    }, refreshIntervalMs);
    return () => {
      clearInterval(intervalId);
      controller.abort();
    };
  }, [pathname]);

  return { ...snapshot, isOrderingEnabled: snapshot.pathname === pathname && snapshot.isOrderingEnabled };
};

export default usePublicCompany;
