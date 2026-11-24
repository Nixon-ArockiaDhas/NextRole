// Paused by default while the app focuses on its own Python discovery worker.
// Stored credentials remain available if integrations are explicitly resumed later.
export function externalIntegrationsPaused() {
  return process.env.NEXTROLE_EXTERNAL_INTEGRATIONS !== "enabled";
}
