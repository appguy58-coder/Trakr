import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getRouteKey, parseHashToRoute, routeToHash, type Route } from '../navigation/routes';

export type RouteTransition = 'tab' | 'push' | 'pop' | 'sheet' | 'replace';

export function useHashNavigation() {
  const [routeStack, setRouteStack] = useState<Route[]>([{ name: 'home' }]);
  const routeStackRef = useRef<Route[]>([{ name: 'home' }]);
  routeStackRef.current = routeStack;

  const [routeTransition, setRouteTransition] = useState<RouteTransition>('tab');
  const [isFormDirty, setIsFormDirty] = useState(false);
  const isFormDirtyRef = useRef(false);
  isFormDirtyRef.current = isFormDirty;
  const [pendingNavDiscard, setPendingNavDiscard] = useState<Route | null>(null);

  const route = routeStack[routeStack.length - 1] ?? { name: 'home' };
  const routeKey = useMemo(() => getRouteKey(route), [route]);

  const syncBrowserHash = useCallback((target: Route, mode: 'push' | 'replace') => {
    const hash = routeToHash(target);
    if (window.location.hash === hash) return;
    const state = { trakrRoute: true, hash };
    if (mode === 'push') {
      window.history.pushState(state, '', hash);
    } else {
      window.history.replaceState(state, '', hash);
    }
  }, []);

  const applyInitialStack = useCallback(
    (initialStack: Route[]) => {
      setRouteStack(initialStack);
      syncBrowserHash(initialStack[initialStack.length - 1], 'replace');
    },
    [syncBrowserHash]
  );

  const navigate = useCallback(
    (next: Route) => {
      const currentTop = routeStackRef.current[routeStackRef.current.length - 1];
      if (isFormDirtyRef.current && currentTop && getRouteKey(currentTop) !== getRouteKey(next)) {
        setPendingNavDiscard(next);
        return;
      }
      setRouteTransition(next.name === 'capture' ? 'sheet' : 'push');
      setRouteStack((prev) => [...prev, next]);
      syncBrowserHash(next, 'push');
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    },
    [syncBrowserHash]
  );

  const replaceTop = useCallback(
    (next: Route) => {
      setRouteTransition('replace');
      setRouteStack((prev) => [...prev.slice(0, -1), next]);
      syncBrowserHash(next, 'replace');
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    },
    [syncBrowserHash]
  );

  const setRootRoute = useCallback(
    (next: Route) => {
      const currentTop = routeStackRef.current[routeStackRef.current.length - 1];
      if (isFormDirtyRef.current && currentTop && getRouteKey(currentTop) !== getRouteKey(next)) {
        setPendingNavDiscard(next);
        return;
      }
      setRouteTransition('tab');
      setRouteStack([next]);
      syncBrowserHash(next, 'push');
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    },
    [syncBrowserHash]
  );

  const goBack = useCallback(() => {
    setRouteTransition('pop');
    setRouteStack((prev) => {
      const nextStack = prev.length > 1 ? prev.slice(0, -1) : [{ name: 'home' } as Route];
      const top = nextStack[nextStack.length - 1];
      syncBrowserHash(top, 'replace');
      return nextStack;
    });
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [syncBrowserHash]);

  const confirmDiscard = useCallback(() => {
    const target = pendingNavDiscard;
    setPendingNavDiscard(null);
    setIsFormDirty(false);
    if (!target) return;
    setRouteTransition('pop');
    setRouteStack((prev) => {
      const idx = prev.findIndex((r) => getRouteKey(r) === getRouteKey(target));
      return idx >= 0 ? prev.slice(0, idx + 1) : [target];
    });
    syncBrowserHash(target, 'replace');
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [pendingNavDiscard, syncBrowserHash]);

  const cancelDiscard = useCallback(() => {
    setPendingNavDiscard(null);
  }, []);

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!isFormDirtyRef.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  useEffect(() => {
    const onPopState = () => {
      const target = parseHashToRoute(window.location.hash) ?? { name: 'home' };
      const currentTop = routeStackRef.current[routeStackRef.current.length - 1];
      if (currentTop && getRouteKey(currentTop) === getRouteKey(target)) return;

      if (isFormDirtyRef.current) {
        window.history.pushState(
          { trakrRoute: true, hash: routeToHash(currentTop) },
          '',
          routeToHash(currentTop)
        );
        setPendingNavDiscard(target);
        return;
      }

      setRouteTransition('pop');
      setRouteStack((prev) => {
        const idx = prev.findIndex((r) => getRouteKey(r) === getRouteKey(target));
        if (idx >= 0) return prev.slice(0, idx + 1);
        return [target];
      });
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  return {
    route,
    routeKey,
    routeTransition,
    isFormDirtyRef,
    setIsFormDirty,
    pendingNavDiscard,
    confirmDiscard,
    cancelDiscard,
    applyInitialStack,
    navigate,
    replaceTop,
    setRootRoute,
    goBack,
  };
}
