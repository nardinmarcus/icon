import assert from 'node:assert/strict';
import test from 'node:test';

const EXPECTED_PREFLIGHT = Object.freeze({
  head: '1111111111111111111111111111111111111111',
  tree: '2222222222222222222222222222222222222222',
});

const DRIFTED_PREFLIGHT = Object.freeze({
  head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  tree: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
});

const REQUIRED_CLEANUP_KEYS = Object.freeze([
  'resource',
  'status',
  'startedAt',
  'finishedAt',
  'timeoutMs',
  'timedOut',
  'forceAttempted',
  'forceTimeoutMs',
  'resourceReaped',
  'errorName',
  'errorMessage',
]);

async function loadEvidenceContract() {
  return import('../windows-win32-evidence.mjs');
}

function cleanupRecord(resource, overrides = {}) {
  return {
    resource,
    status: 'graceful_reaped',
    startedAt: '2026-08-02T00:00:00.000Z',
    finishedAt: '2026-08-02T00:00:00.010Z',
    timeoutMs: 1_000,
    timedOut: false,
    forceAttempted: false,
    forceTimeoutMs: 500,
    resourceReaped: true,
    errorName: null,
    errorMessage: null,
    ...overrides,
  };
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function commandFailureCause(overrides = {}) {
  return {
    code: 'COMMAND_FAILED',
    phase: 'command',
    errorName: null,
    errorMessage: null,
    ...overrides,
  };
}

function commandFailureReceipt() {
  const primary = commandFailureCause();
  return {
    schemaVersion: 1,
    result: 'FAIL',
    expectedPreflight: EXPECTED_PREFLIGHT,
    candidateBinding: {
      preflight: EXPECTED_PREFLIGHT,
      postCommand: EXPECTED_PREFLIGHT,
    },
    inputClosure: [
      { stage: 'pre_dependency_setup', candidate: EXPECTED_PREFLIGHT },
      { stage: 'post_command', candidate: EXPECTED_PREFLIGHT },
    ],
    commands: [
      {
        phase: 'native_toolchain',
        argv: ['pwsh', '-NoProfile', '-File', 'probe.ps1'],
        exitCode: 7,
        signal: null,
        timedOut: false,
      },
    ],
    failure: {
      ...primary,
      candidateDrift: false,
      causes: [primary],
    },
    cleanup: [cleanupRecord('browser'), cleanupRecord('vite')],
  };
}

test('single-stage pre-dependency drift cannot replace the exact expected preflight identity', async () => {
  const { validateExpectedPreflightIdentity } = await loadEvidenceContract();

  for (const result of ['PASS', 'FAIL']) {
    const receipt = {
      result,
      expectedPreflight: EXPECTED_PREFLIGHT,
      candidateBinding: {
        preflight: DRIFTED_PREFLIGHT,
        postflight: DRIFTED_PREFLIGHT,
      },
      inputClosure: [
        {
          stage: 'pre_dependency_setup',
          candidate: DRIFTED_PREFLIGHT,
        },
      ],
    };

    await assert.rejects(
      async () => validateExpectedPreflightIdentity(receipt),
      (error) => {
        assert.equal(error?.code, 'EXPECTED_PREFLIGHT_IDENTITY');
        return true;
      },
      `${result} must not accept mutually consistent drift as the expected preflight`,
    );
  }
});

test('PASS and FAIL require complete unique bounded owned-cleanup evidence', async () => {
  const { validateOwnedCleanupEvidence } = await loadEvidenceContract();
  const passCleanup = [cleanupRecord('browser'), cleanupRecord('vite')];
  const failCleanup = [
    cleanupRecord('browser', {
      status: 'force_rejected',
      forceAttempted: true,
      resourceReaped: false,
      errorName: 'Error',
      errorMessage: 'browser force cleanup rejected',
    }),
    cleanupRecord('vite'),
  ];

  await assert.doesNotReject(() =>
    validateOwnedCleanupEvidence({ result: 'PASS', cleanup: passCleanup }),
  );
  await assert.doesNotReject(() =>
    validateOwnedCleanupEvidence({ result: 'FAIL', cleanup: failCleanup }),
  );

  const invalidCases = [
    ['PASS missing Vite', 'PASS', passCleanup.slice(0, 1)],
    ['FAIL missing Vite', 'FAIL', failCleanup.slice(0, 1)],
    ['duplicate browser', 'FAIL', [failCleanup[0], clone(failCleanup[0])]],
    [
      'incomplete terminal record',
      'FAIL',
      failCleanup.map((record, index) => {
        const copy = clone(record);
        if (index === 0) delete copy.finishedAt;
        return copy;
      }),
    ],
    [
      'unbounded graceful deadline',
      'FAIL',
      failCleanup.map((record, index) => ({
        ...record,
        timeoutMs: index === 0 ? null : record.timeoutMs,
      })),
    ],
    [
      'unbounded force deadline',
      'FAIL',
      failCleanup.map((record, index) => ({
        ...record,
        forceTimeoutMs: index === 0 ? Infinity : record.forceTimeoutMs,
      })),
    ],
    [
      'PASS with an unreaped resource',
      'PASS',
      passCleanup.map((record, index) => ({
        ...record,
        resourceReaped: index === 0 ? false : record.resourceReaped,
      })),
    ],
    [
      'unknown cleanup status',
      'FAIL',
      failCleanup.map((record, index) => ({
        ...record,
        status: index === 0 ? 'mystery' : record.status,
      })),
    ],
    [
      'graceful reap that claims force execution',
      'PASS',
      passCleanup.map((record, index) => ({
        ...record,
        forceAttempted: index === 0 ? true : record.forceAttempted,
      })),
    ],
    [
      'force timeout without timedOut evidence',
      'FAIL',
      failCleanup.map((record, index) => ({
        ...record,
        status: index === 0 ? 'force_timed_out' : record.status,
        timedOut: false,
      })),
    ],
    [
      'reaped resource with failure status',
      'FAIL',
      failCleanup.map((record, index) => ({
        ...record,
        resourceReaped: index === 0 ? true : record.resourceReaped,
      })),
    ],
  ];

  for (const [name, result, cleanup] of invalidCases) {
    await assert.rejects(
      async () => validateOwnedCleanupEvidence({ result, cleanup }),
      (error) => {
        assert.equal(error?.code, 'OWNED_CLEANUP_EVIDENCE', name);
        return true;
      },
      name,
    );
  }

  for (const record of [...passCleanup, ...failCleanup]) {
    assert.deepEqual(
      Object.keys(record).sort(),
      [...REQUIRED_CLEANUP_KEYS].sort(),
      `${record.resource} cleanup evidence must remain closed`,
    );
  }
});

test('validator independently forbids PASS for timeout, signal or nonzero command facts', async () => {
  const { validateWindowsWin32Evidence } = await loadEvidenceContract();
  const commandCases = [
    { exitCode: null, signal: null, timedOut: true },
    { exitCode: 0, signal: 'SIGTERM', timedOut: false },
    { exitCode: 7, signal: null, timedOut: false },
  ];

  for (const terminal of commandCases) {
    const receipt = {
      schemaVersion: 1,
      result: 'PASS',
      expectedPreflight: EXPECTED_PREFLIGHT,
      candidateBinding: {
        preflight: EXPECTED_PREFLIGHT,
        postCommand: EXPECTED_PREFLIGHT,
      },
      inputClosure: [
        { stage: 'pre_dependency_setup', candidate: EXPECTED_PREFLIGHT },
        { stage: 'post_command', candidate: EXPECTED_PREFLIGHT },
      ],
      commands: [
        {
          phase: 'native_toolchain',
          argv: ['pwsh', '-NoProfile', '-File', 'probe.ps1'],
          ...terminal,
        },
      ],
      failure: null,
      cleanup: [cleanupRecord('browser'), cleanupRecord('vite')],
    };

    await assert.rejects(
      () => validateWindowsWin32Evidence(receipt),
      (error) => error?.code === 'TERMINAL_COMMAND_EVIDENCE',
    );
  }
});

test('validator rejects unknown or mismatched phases and malformed failure causes', async () => {
  const { validateWindowsWin32Evidence } = await loadEvidenceContract();
  const invalidCases = [
    {
      name: 'unknown top-level phase',
      mutate(receipt) {
        receipt.failure.phase = 'unknown_phase';
      },
    },
    {
      name: 'mismatched cause phase',
      mutate(receipt) {
        receipt.failure.causes[0].phase = 'classification';
      },
    },
    {
      name: 'malformed cause shape',
      mutate(receipt) {
        delete receipt.failure.causes[0].errorMessage;
      },
    },
    {
      name: 'unknown cause code',
      mutate(receipt) {
        receipt.failure.causes[0].code = 'UNKNOWN_FAILURE';
      },
    },
  ];

  for (const scenario of invalidCases) {
    const receipt = commandFailureReceipt();
    scenario.mutate(receipt);
    await assert.rejects(
      () => validateWindowsWin32Evidence(receipt),
      (error) => error?.code === 'TERMINAL_FAILURE_EVIDENCE',
      scenario.name,
    );
  }
});
