export type CapacitySimulation = { scopes: number; schedulerIntervalSeconds: number; fullSweepSeconds: number; oldestSuccessfulObservationAgeSeconds: number; deliveriesPerInvocation: number; deliveryFreshnessSeconds: number; maximumSingleBurstDeliveredBeforeExpiry: number };

export const providerBackoffSeconds = (consecutiveFailures: number) => Math.min(3600, 60 * 2 ** Math.max(0, consecutiveFailures - 1));

export function simulateCapacity(scopes: number, schedulerIntervalSeconds = 60, deliveriesPerInvocation = 20, deliveryFreshnessSeconds = 180): CapacitySimulation {
  if (!Number.isInteger(scopes) || scopes < 1 || !Number.isFinite(schedulerIntervalSeconds) || schedulerIntervalSeconds <= 0) throw new Error('Invalid simulation');
  const deliveryRuns = Math.floor(deliveryFreshnessSeconds / schedulerIntervalSeconds) + 1;
  return {
    scopes,
    schedulerIntervalSeconds,
    fullSweepSeconds: scopes * schedulerIntervalSeconds,
    oldestSuccessfulObservationAgeSeconds: (scopes - 1) * schedulerIntervalSeconds,
    deliveriesPerInvocation,
    deliveryFreshnessSeconds,
    maximumSingleBurstDeliveredBeforeExpiry: deliveryRuns * deliveriesPerInvocation,
  };
}

export const singleBurstExpires = (events: number, simulation = simulateCapacity(7)) => events > simulation.maximumSingleBurstDeliveredBeforeExpiry;
