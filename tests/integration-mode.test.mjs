import assert from 'node:assert/strict';
import test from 'node:test';
import { externalIntegrationsPaused } from '../src/services/integration-mode.ts';

test('external integrations require explicit opt-in and unknown values stay paused', () => {
  const original = process.env.NEXTROLE_EXTERNAL_INTEGRATIONS;
  try {
    delete process.env.NEXTROLE_EXTERNAL_INTEGRATIONS;
    assert.equal(externalIntegrationsPaused(), true);
    for (const value of ['paused', 'false', '', 'anything']) {
      process.env.NEXTROLE_EXTERNAL_INTEGRATIONS = value;
      assert.equal(externalIntegrationsPaused(), true);
    }
    process.env.NEXTROLE_EXTERNAL_INTEGRATIONS = 'enabled';
    assert.equal(externalIntegrationsPaused(), false);
  } finally {
    if (original === undefined) delete process.env.NEXTROLE_EXTERNAL_INTEGRATIONS;
    else process.env.NEXTROLE_EXTERNAL_INTEGRATIONS = original;
  }
});
