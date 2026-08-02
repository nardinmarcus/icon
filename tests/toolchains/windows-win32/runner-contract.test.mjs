import assert from 'node:assert/strict';
import test from 'node:test';

const EXPECTED_CANDIDATE = Object.freeze({
  head: '1111111111111111111111111111111111111111',
  tree: '2222222222222222222222222222222222222222',
});

const DRIFTED_CANDIDATE = Object.freeze({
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

function settledCleanup(resource) {
  return {
    resource,
    status: 'graceful_reaped',
    startedAt: '2026-08-02T00:00:00.000Z',
    finishedAt: '2026-08-02T00:00:00.010Z',
    timeoutMs: 10,
    timedOut: false,
    forceAttempted: false,
    forceTimeoutMs: 20,
    resourceReaped: true,
    errorName: null,
    errorMessage: null,
  };
}

function withDeadline(promise, timeoutMs) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`operation exceeded ${timeoutMs}ms test deadline`)),
        timeoutMs,
      );
    }),
  ]).finally(() => clearTimeout(timer));
}

function createActiveOwner() {
  let active = true;
  const handle = setInterval(() => {}, 1_000);
  const reap = () => {
    if (active) clearInterval(handle);
    active = false;
    return true;
  };
  return {
    owner: {
      termination: 'synchronous',
      terminate: reap,
      isReaped: () => !active,
    },
    reap,
  };
}

test('producer recaptures post-command drift before classifying failure or timeout', async () => {
  const { runGeneratedWindowsWin32 } = await import(
    '../run-generated-windows-win32.mjs'
  );

  for (const terminal of [
    { exitCode: 7, timedOut: false, expectedCode: 'COMMAND_FAILED' },
    { exitCode: null, timedOut: true, expectedCode: 'COMMAND_TIMEOUT' },
  ]) {
    const events = [];
    let captureCount = 0;
    let writtenReceipt;
    const terminalCommand = {
      phase: 'native_toolchain',
      argv: ['pwsh', '-NoProfile', '-File', 'probe.ps1'],
      exitCode: terminal.exitCode,
      signal: null,
      timedOut: terminal.timedOut,
    };

    await runGeneratedWindowsWin32({
      expectedCandidate: EXPECTED_CANDIDATE,
      commandPlan: [terminalCommand.argv],
      captureCandidate: async () => {
        events.push('capture');
        captureCount += 1;
        return captureCount === 1 ? EXPECTED_CANDIDATE : DRIFTED_CANDIDATE;
      },
      executeCommand: async () => {
        events.push('command');
        return terminalCommand;
      },
      classifyFailure: ({ candidate, command }) => {
        events.push('classify');
        assert.deepEqual(candidate, DRIFTED_CANDIDATE);
        assert.deepEqual(command, terminalCommand);
        return { code: terminal.expectedCode };
      },
      settleOwnedCleanup: async () => [
        settledCleanup('browser'),
        settledCleanup('vite'),
      ],
      writeEvidence: async (receipt) => {
        events.push('write');
        writtenReceipt = receipt;
      },
    });

    assert.deepEqual(events.slice(0, 4), [
      'capture',
      'command',
      'capture',
      'classify',
    ]);
    assert.deepEqual(
      writtenReceipt?.candidateBinding?.postCommand,
      DRIFTED_CANDIDATE,
    );
    assert.deepEqual(writtenReceipt?.commands?.at(-1), terminalCommand);
    assert.equal(writtenReceipt?.failure?.code, terminal.expectedCode);
  }
});

test('cleanup rejection, timeout and false results force bounded terminal reap evidence', async () => {
  const { settleOwnedCleanup } = await import('./toolchain-runner.mjs');
  const scenarios = [
    {
      name: 'false force result',
      graceful: async () => {
        throw new Error('browser graceful close failed');
      },
      force: async () => false,
      assertRecord(record) {
        assert.equal(record.resourceReaped, true);
        assert.equal(record.status, 'force_failed_reaped');
        assert.equal(typeof record.errorName, 'string');
      },
    },
    {
      name: 'rejected force result',
      graceful: async () => {
        throw new Error('browser graceful close failed');
      },
      force: async () => {
        throw new TypeError('browser force cleanup rejected');
      },
      assertRecord(record) {
        assert.equal(record.resourceReaped, true);
        assert.equal(record.status, 'force_rejected_reaped');
        assert.equal(typeof record.errorName, 'string');
        assert.equal(typeof record.errorMessage, 'string');
      },
    },
    {
      name: 'timed-out force result',
      graceful: async () => new Promise(() => {}),
      force: async () => new Promise(() => {}),
      assertRecord(record) {
        assert.equal(record.resourceReaped, true);
        assert.equal(record.status, 'force_timed_out_reaped');
        assert.equal(record.timedOut, true);
      },
    },
  ];

  for (const scenario of scenarios) {
    let viteGracefulCalls = 0;
    const browser = createActiveOwner();
    const vite = createActiveOwner();
    const startedAt = Date.now();
    let records;
    try {
      records = await withDeadline(
        settleOwnedCleanup(
          [
            {
              resource: 'browser',
              graceful: scenario.graceful,
              force: scenario.force,
              owner: browser.owner,
            },
            {
              resource: 'vite',
              graceful: async () => {
                viteGracefulCalls += 1;
                vite.reap();
                return true;
              },
              force: async () => {
                throw new Error('Vite force cleanup must not run');
              },
              owner: vite.owner,
            },
          ],
          { timeoutMs: 10, forceTimeoutMs: 20 },
        ),
        250,
      );
    } finally {
      browser.reap();
      vite.reap();
    }

    assert.ok(Date.now() - startedAt < 250, scenario.name);
    assert.equal(viteGracefulCalls, 1, scenario.name);
    assert.equal(records.length, 2, scenario.name);
    assert.deepEqual(
      records.map((record) => record.resource).sort(),
      ['browser', 'vite'],
      scenario.name,
    );

    for (const record of records) {
      for (const key of REQUIRED_CLEANUP_KEYS) {
        assert.ok(Object.hasOwn(record, key), `${scenario.name}: missing ${key}`);
      }
      assert.ok(Number.isFinite(record.timeoutMs) && record.timeoutMs > 0);
      assert.ok(
        Number.isFinite(record.forceTimeoutMs) && record.forceTimeoutMs > 0,
      );
    }

    const browserRecord = records.find(
      (record) => record.resource === 'browser',
    );
    assert.equal(browserRecord.forceAttempted, true, scenario.name);
    scenario.assertRecord(browserRecord);
  }
});

test('cleanup refuses resources without a synchronous owner before starting them', async () => {
  const { settleOwnedCleanup } = await import('./toolchain-runner.mjs');
  let operationCalls = 0;
  const operation = async () => {
    operationCalls += 1;
    return true;
  };

  await assert.rejects(
    () =>
      settleOwnedCleanup(
        [
          {
            resource: 'browser',
            graceful: operation,
            force: operation,
          },
          {
            resource: 'vite',
            graceful: operation,
            force: operation,
            owner: {
              termination: 'synchronous',
              terminate: () => true,
              isReaped: () => true,
            },
          },
        ],
        { timeoutMs: 10, forceTimeoutMs: 20 },
      ),
    (error) => error?.name === 'ResourceOwnerContractError',
  );
  assert.equal(operationCalls, 0);
});

test('real producer receipts pass the canonical validator and serialize one schema', async () => {
  const { runGeneratedWindowsWin32 } = await import(
    '../run-generated-windows-win32.mjs'
  );
  const {
    serializeWindowsWin32Evidence,
    validateWindowsWin32Evidence,
  } = await import('../windows-win32-evidence.mjs');
  let captureCount = 0;
  let writtenReceipt;
  let writtenSerialization;

  const receipt = await runGeneratedWindowsWin32({
    expectedCandidate: EXPECTED_CANDIDATE,
    commandPlan: [['pwsh', '-NoProfile', '-File', 'probe.ps1']],
    captureCandidate: async () => {
      captureCount += 1;
      return EXPECTED_CANDIDATE;
    },
    executeCommand: async (argv) => ({
      phase: 'native_toolchain',
      argv,
      exitCode: 0,
      signal: null,
      timedOut: false,
    }),
    settleOwnedCleanup: async () => [
      settledCleanup('browser'),
      settledCleanup('vite'),
    ],
    writeEvidence: async (value, serialized) => {
      writtenReceipt = value;
      writtenSerialization = serialized;
    },
  });

  assert.equal(captureCount, 2);
  assert.equal(receipt.result, 'PASS');
  assert.equal(receipt.schemaVersion, 1);
  assert.deepEqual(receipt.expectedPreflight, EXPECTED_CANDIDATE);
  assert.deepEqual(receipt.inputClosure, [
    { stage: 'pre_dependency_setup', candidate: EXPECTED_CANDIDATE },
    { stage: 'post_command', candidate: EXPECTED_CANDIDATE },
  ]);
  await assert.doesNotReject(() => validateWindowsWin32Evidence(receipt));
  assert.deepEqual(writtenReceipt, receipt);
  assert.equal(writtenSerialization, serializeWindowsWin32Evidence(receipt));
  assert.deepEqual(JSON.parse(writtenSerialization), receipt);
});

test('every exceptional producer phase returns structured FAIL after owned cleanup', async () => {
  const { runGeneratedWindowsWin32 } = await import(
    '../run-generated-windows-win32.mjs'
  );
  const {
    serializeWindowsWin32Evidence,
    validateWindowsWin32Evidence,
  } = await import('../windows-win32-evidence.mjs');
  const scenarios = [
    {
      name: 'execute command rejection',
      code: 'COMMAND_EXECUTION_FAILED',
      executeCommand: async () => {
        throw new Error('execute rejected');
      },
    },
    {
      name: 'post-command capture rejection',
      code: 'POST_COMMAND_CAPTURE_FAILED',
      captureCandidate: async (count) => {
        if (count === 2) throw new Error('capture rejected');
        return EXPECTED_CANDIDATE;
      },
    },
    {
      name: 'classifier rejection',
      code: 'CLASSIFIER_FAILED',
      classifyFailure: async () => {
        throw new Error('classifier rejected');
      },
    },
    {
      name: 'cleanup rejection',
      code: 'CLEANUP_FAILED',
      settleOwnedCleanup: async () => {
        throw new Error('cleanup controller rejected');
      },
    },
    {
      name: 'writer rejection',
      code: 'EVIDENCE_WRITER_FAILED',
      writeEvidence: async () => {
        throw new Error('writer rejected');
      },
    },
  ];

  for (const scenario of scenarios) {
    let captureCount = 0;
    let cleanupAttempts = 0;
    const receipt = await runGeneratedWindowsWin32({
      expectedCandidate: EXPECTED_CANDIDATE,
      commandPlan: [['pwsh', '-NoProfile', '-File', 'probe.ps1']],
      captureCandidate: async () => {
        captureCount += 1;
        return scenario.captureCandidate
          ? scenario.captureCandidate(captureCount)
          : EXPECTED_CANDIDATE;
      },
      executeCommand:
        scenario.executeCommand ??
        (async (argv) => ({
          phase: 'native_toolchain',
          argv,
          exitCode: 0,
          signal: null,
          timedOut: false,
        })),
      classifyFailure: scenario.classifyFailure,
      settleOwnedCleanup: async () => {
        cleanupAttempts += 1;
        if (scenario.settleOwnedCleanup) {
          return scenario.settleOwnedCleanup();
        }
        return [settledCleanup('browser'), settledCleanup('vite')];
      },
      writeEvidence: scenario.writeEvidence ?? (async () => {}),
    });

    assert.equal(cleanupAttempts, 1, scenario.name);
    assert.equal(receipt.result, 'FAIL', scenario.name);
    assert.equal(receipt.failure.code, scenario.code, scenario.name);
    assert.ok(
      receipt.failure.causes.some((entry) => entry.code === scenario.code),
      scenario.name,
    );
    await assert.doesNotReject(
      () => validateWindowsWin32Evidence(receipt),
      scenario.name,
    );
    assert.doesNotThrow(() => JSON.parse(serializeWindowsWin32Evidence(receipt)));
  }
});

test('non-cooperative cleanup deadlines fail closed and cannot produce PASS', async () => {
  const { runGeneratedWindowsWin32 } = await import(
    '../run-generated-windows-win32.mjs'
  );
  const { settleOwnedCleanup } = await import('./toolchain-runner.mjs');
  let captureCount = 0;
  const browser = createActiveOwner();
  const vite = createActiveOwner();

  let receipt;
  try {
    receipt = await withDeadline(
      runGeneratedWindowsWin32({
        expectedCandidate: EXPECTED_CANDIDATE,
        commandPlan: [['pwsh', '-NoProfile', '-File', 'probe.ps1']],
        captureCandidate: async () => {
          captureCount += 1;
          return EXPECTED_CANDIDATE;
        },
        executeCommand: async (argv) => ({
          phase: 'native_toolchain',
          argv,
          exitCode: 0,
          signal: null,
          timedOut: false,
        }),
        settleOwnedCleanup: () =>
          settleOwnedCleanup(
            [
              {
                resource: 'browser',
                graceful: async () => new Promise(() => {}),
                force: async () => new Promise(() => {}),
                owner: browser.owner,
              },
              {
                resource: 'vite',
                graceful: async () => {
                  vite.reap();
                  return true;
                },
                force: async () => true,
                owner: vite.owner,
              },
            ],
            { timeoutMs: 10, forceTimeoutMs: 20 },
          ),
        writeEvidence: async () => {},
      }),
      250,
    );
  } finally {
    browser.reap();
    vite.reap();
  }

  assert.equal(captureCount, 2);
  assert.equal(receipt.result, 'FAIL');
  assert.equal(receipt.failure.code, 'OWNED_CLEANUP_FAILED');
  assert.equal(
    receipt.cleanup.find((record) => record.resource === 'browser')?.status,
    'force_timed_out_reaped',
  );
  assert.equal(
    receipt.cleanup.find((record) => record.resource === 'browser')
      ?.resourceReaped,
    true,
  );
});

test('default precedence keeps command outcome primary while preserving drift', async () => {
  const { runGeneratedWindowsWin32 } = await import(
    '../run-generated-windows-win32.mjs'
  );
  const { validateWindowsWin32Evidence } = await import(
    '../windows-win32-evidence.mjs'
  );

  for (const terminal of [
    { exitCode: 9, timedOut: false, code: 'COMMAND_FAILED' },
    { exitCode: null, timedOut: true, code: 'COMMAND_TIMEOUT' },
  ]) {
    let captureCount = 0;
    const receipt = await runGeneratedWindowsWin32({
      expectedCandidate: EXPECTED_CANDIDATE,
      commandPlan: [['pwsh', '-NoProfile', '-File', 'probe.ps1']],
      captureCandidate: async () => {
        captureCount += 1;
        return captureCount === 1 ? EXPECTED_CANDIDATE : DRIFTED_CANDIDATE;
      },
      executeCommand: async (argv) => ({
        phase: 'native_toolchain',
        argv,
        exitCode: terminal.exitCode,
        signal: null,
        timedOut: terminal.timedOut,
      }),
      settleOwnedCleanup: async () => [
        settledCleanup('browser'),
        settledCleanup('vite'),
      ],
      writeEvidence: async () => {},
    });

    assert.equal(receipt.result, 'FAIL');
    assert.equal(receipt.failure.code, terminal.code);
    assert.equal(receipt.failure.candidateDrift, true);
    assert.deepEqual(
      receipt.failure.causes.map((entry) => entry.code).sort(),
      ['CANDIDATE_DRIFT', terminal.code].sort(),
    );
    await assert.doesNotReject(() => validateWindowsWin32Evidence(receipt));
  }
});

test('custom classifier null cannot hide timeout, signal or nonzero command facts', async () => {
  const { runGeneratedWindowsWin32 } = await import(
    '../run-generated-windows-win32.mjs'
  );
  const { validateWindowsWin32Evidence } = await import(
    '../windows-win32-evidence.mjs'
  );
  const terminalCases = [
    {
      exitCode: null,
      signal: null,
      timedOut: true,
      expectedCode: 'COMMAND_TIMEOUT',
    },
    {
      exitCode: 0,
      signal: 'SIGTERM',
      timedOut: false,
      expectedCode: 'COMMAND_FAILED',
    },
    {
      exitCode: 5,
      signal: null,
      timedOut: false,
      expectedCode: 'COMMAND_FAILED',
    },
  ];

  for (const terminal of terminalCases) {
    const receipt = await runGeneratedWindowsWin32({
      expectedCandidate: EXPECTED_CANDIDATE,
      commandPlan: [['pwsh', '-NoProfile', '-File', 'probe.ps1']],
      captureCandidate: async () => EXPECTED_CANDIDATE,
      executeCommand: async (argv) => ({
        phase: 'native_toolchain',
        argv,
        exitCode: terminal.exitCode,
        signal: terminal.signal,
        timedOut: terminal.timedOut,
      }),
      classifyFailure: async () => null,
      settleOwnedCleanup: async () => [
        settledCleanup('browser'),
        settledCleanup('vite'),
      ],
      writeEvidence: async () => {},
    });

    assert.equal(receipt.result, 'FAIL');
    assert.equal(receipt.failure.code, terminal.expectedCode);
    assert.ok(
      receipt.failure.causes.some(
        (entry) => entry.code === terminal.expectedCode,
      ),
    );
    await assert.doesNotReject(() => validateWindowsWin32Evidence(receipt));
  }
});

test('stable precedence survives combined capture, validation and writer failures', async () => {
  const { runGeneratedWindowsWin32 } = await import(
    '../run-generated-windows-win32.mjs'
  );
  const { validateWindowsWin32Evidence } = await import(
    '../windows-win32-evidence.mjs'
  );
  const scenarios = [
    {
      name: 'timeout and nonzero plus capture rejection',
      terminal: { exitCode: 9, signal: null, timedOut: true },
      expectedPrimary: 'COMMAND_TIMEOUT',
      expectedCauses: [
        'COMMAND_TIMEOUT',
        'COMMAND_FAILED',
        'POST_COMMAND_CAPTURE_FAILED',
      ],
      captureFailure: true,
    },
    {
      name: 'nonzero plus validation rejection',
      terminal: { exitCode: 9, signal: null, timedOut: false },
      expectedPrimary: 'COMMAND_FAILED',
      expectedCauses: ['COMMAND_FAILED', 'EVIDENCE_VALIDATION_FAILED'],
      validationFailure: true,
    },
    {
      name: 'timeout and nonzero plus drift and writer rejection',
      terminal: { exitCode: 9, signal: null, timedOut: true },
      expectedPrimary: 'COMMAND_TIMEOUT',
      expectedCauses: [
        'COMMAND_TIMEOUT',
        'COMMAND_FAILED',
        'CANDIDATE_DRIFT',
        'EVIDENCE_WRITER_FAILED',
      ],
      drift: true,
      writerFailure: true,
    },
  ];

  for (const scenario of scenarios) {
    let captureCount = 0;
    const receipt = await runGeneratedWindowsWin32({
      expectedCandidate: EXPECTED_CANDIDATE,
      commandPlan: [['pwsh', '-NoProfile', '-File', 'probe.ps1']],
      captureCandidate: async () => {
        captureCount += 1;
        if (captureCount === 2 && scenario.captureFailure) {
          throw new Error('combined post-command capture rejection');
        }
        if (captureCount === 2 && scenario.drift) return DRIFTED_CANDIDATE;
        return EXPECTED_CANDIDATE;
      },
      executeCommand: async (argv) => ({
        phase: 'native_toolchain',
        argv,
        ...scenario.terminal,
      }),
      settleOwnedCleanup: async () => [
        settledCleanup('browser'),
        settledCleanup('vite'),
      ],
      validateEvidence: scenario.validationFailure
        ? async () => {
            throw new Error('combined validation rejection');
          }
        : validateWindowsWin32Evidence,
      writeEvidence: scenario.writerFailure
        ? async () => {
            throw new Error('combined writer rejection');
          }
        : async () => {},
    });

    assert.equal(receipt.result, 'FAIL', scenario.name);
    assert.equal(receipt.failure.code, scenario.expectedPrimary, scenario.name);
    assert.deepEqual(
      receipt.failure.causes.map((entry) => entry.code).sort(),
      [...scenario.expectedCauses].sort(),
      scenario.name,
    );
    await assert.doesNotReject(
      () => validateWindowsWin32Evidence(receipt),
      scenario.name,
    );
  }
});

test('schema-invalid producer inputs still emit canonical terminal FAIL receipts', async () => {
  const { runGeneratedWindowsWin32 } = await import(
    '../run-generated-windows-win32.mjs'
  );
  const { validateWindowsWin32Evidence } = await import(
    '../windows-win32-evidence.mjs'
  );
  const validCommand = (argv) => ({
    phase: 'native_toolchain',
    argv,
    exitCode: 0,
    signal: null,
    timedOut: false,
  });
  const scenarios = [
    {
      name: 'malformed command record',
      expectedCode: 'COMMAND_EVIDENCE_INVALID',
      executeCommand: async (argv) => ({
        ...validCommand(argv),
        exitCode: 'zero',
      }),
      expectedCommands: 0,
    },
    {
      name: 'unknown classifier phase',
      expectedCode: 'CLASSIFIER_FAILED',
      classifyFailure: async () => ({
        code: 'COMMAND_FAILED',
        phase: 'unknown_phase',
        causes: [],
      }),
    },
    {
      name: 'mismatched classifier phase',
      expectedCode: 'CLASSIFIER_FAILED',
      classifyFailure: async () => ({
        code: 'COMMAND_FAILED',
        phase: 'classification',
        causes: [],
      }),
    },
    {
      name: 'non-string classifier phase',
      expectedCode: 'CLASSIFIER_FAILED',
      classifyFailure: async () => ({
        code: 'COMMAND_FAILED',
        phase: 7,
        causes: [],
      }),
    },
    {
      name: 'malformed classifier cause shape',
      expectedCode: 'CLASSIFIER_FAILED',
      classifyFailure: async () => ({
        code: 'COMMAND_FAILED',
        phase: 'command',
        causes: [{ code: 'COMMAND_FAILED', phase: 'command' }],
      }),
    },
  ];

  for (const scenario of scenarios) {
    let writtenReceipt;
    const receipt = await runGeneratedWindowsWin32({
      expectedCandidate: EXPECTED_CANDIDATE,
      commandPlan: [['pwsh', '-NoProfile', '-File', 'probe.ps1']],
      captureCandidate: async () => EXPECTED_CANDIDATE,
      executeCommand:
        scenario.executeCommand ?? (async (argv) => validCommand(argv)),
      classifyFailure: scenario.classifyFailure,
      settleOwnedCleanup: async () => [
        settledCleanup('browser'),
        settledCleanup('vite'),
      ],
      writeEvidence: async (value) => {
        writtenReceipt = value;
      },
    });

    assert.equal(receipt.result, 'FAIL', scenario.name);
    assert.equal(receipt.failure.code, scenario.expectedCode, scenario.name);
    assert.equal(
      receipt.commands.length,
      scenario.expectedCommands ?? 1,
      scenario.name,
    );
    assert.ok(receipt.failure.errorMessage.length <= 512, scenario.name);
    assert.deepEqual(writtenReceipt, receipt, scenario.name);
    await assert.doesNotReject(
      () => validateWindowsWin32Evidence(receipt),
      scenario.name,
    );
  }
});
