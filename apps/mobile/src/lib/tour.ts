import { useEffect, useSyncExternalStore } from "react";
import { deviceKv } from "./device-kv";
import { createTour } from "./tour-core";

/** Which first-launch tours this phone has shown (one per kind of person). */
export const tour = createTour(deviceKv);

export const useTour = () => useSyncExternalStore(tour.subscribe, tour.getState, tour.getState);

export function useTourStart() {
  useEffect(() => {
    void tour.start();
  }, []);
}
