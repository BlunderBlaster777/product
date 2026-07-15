import { useEffect, useEffectEvent } from "react";

/** Runs `callback` immediately and then every `intervalMs`, re-subscribing when `deps` change. */
export function usePolling(callback: () => void, intervalMs: number, deps: React.DependencyList) {
  const onPoll = useEffectEvent(callback);

  useEffect(() => {
    onPoll();
    const id = setInterval(() => onPoll(), intervalMs);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intervalMs, ...deps]);
}
