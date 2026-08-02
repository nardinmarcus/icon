import { isDeepStrictEqual } from 'node:util';
import {
  WINDOWS_WIN32_FAILURE_SCHEMA,
  WINDOWS_WIN32_EVIDENCE_SCHEMA_VERSION,
  serializeWindowsWin32Evidence,
  validateOwnedCleanupEvidence,
  validateWindowsWin32CommandRecord,
  validateWindowsWin32Evidence,
} from './windows-win32-evidence.mjs';

const FAILURE_CODES = new Set(Object.keys(WINDOWS_WIN32_FAILURE_SCHEMA));
const FAILURE_PRIORITY = new Map(
  Object.entries(WINDOWS_WIN32_FAILURE_SCHEMA).map(([code, contract]) => [
    code,
    contract.priority,
  ]),
);
const PASS_CLEANUP_STATUSES = new Set(['graceful_reaped', 'force_reaped']);
const FAILURE_ERROR_NAME_MAX = 128;
const FAILURE_ERROR_MESSAGE_MAX = 512;
const CLASSIFICATION_KEYS = Object.freeze(['code', 'phase', 'causes']);
const CLASSIFICATION_CAUSE_KEYS = Object.freeze([
  'code',
  'phase',
  'errorName',
  'errorMessage',
]);

function clone(value) {
  if (value === undefined) return undefined;
  return JSON.parse(JSON.stringify(value));
}

function freezeIdentity(identity) {
  if (!isCandidateIdentity(identity)) {
    throw new TypeError('Expected candidate identity is required');
  }
  return Object.freeze(clone(identity));
}

function isCandidateIdentity(identity) {
  return (
    identity !== null &&
    typeof identity === 'object' &&
    typeof identity.head === 'string' &&
    /^[0-9a-f]{40}$/u.test(identity.head) &&
    typeof identity.tree === 'string' &&
    /^[0-9a-f]{40}$/u.test(identity.tree)
  );
}

function errorFields(error) {
  const errorName = typeof error?.name === 'string' ? error.name : 'Error';
  const errorMessage =
    typeof error?.message === 'string' ? error.message : String(error);
  return {
    errorName: errorName.slice(0, FAILURE_ERROR_NAME_MAX) || 'Error',
    errorMessage:
      errorMessage.slice(0, FAILURE_ERROR_MESSAGE_MAX) || 'Unknown failure',
  };
}

function cause(code, error = null) {
  const contract = WINDOWS_WIN32_FAILURE_SCHEMA[code];
  if (contract === undefined) {
    throw new TypeError('Unknown Windows Win32 failure code');
  }
  if (contract.error && error === null) {
    throw new TypeError(`${code} requires bounded error evidence`);
  }
  const errors = error === null
    ? { errorName: null, errorMessage: null }
    : errorFields(error);
  return {
    code,
    phase: contract.phase,
    errorName: errors.errorName,
    errorMessage: errors.errorMessage,
  };
}

function addCause(state, code, error = null) {
  if (!state.causes.some((entry) => entry.code === code)) {
    state.causes.push(cause(code, error));
  }
  if (
    state.primary === null ||
    FAILURE_PRIORITY.get(code) > FAILURE_PRIORITY.get(state.primary)
  ) {
    state.primary = code;
  }
}

function addCommandInvariants(state, commands) {
  const timedOut = commands.some((command) => command?.timedOut === true);
  const failed = commands.some(
    (command) =>
      command?.signal !== null && command?.signal !== undefined ||
      typeof command?.exitCode === 'number' && command.exitCode !== 0 ||
      command?.timedOut !== true && command?.exitCode === null,
  );
  if (timedOut) addCause(state, 'COMMAND_TIMEOUT');
  if (failed) addCause(state, 'COMMAND_FAILED');
}

function classifierCause(record, { exactShape = false } = {}) {
  if (
    record === null ||
    typeof record !== 'object' ||
    Array.isArray(record) ||
    !FAILURE_CODES.has(record.code) ||
    (exactShape &&
      !isDeepStrictEqual(
        Object.keys(record).sort(),
        [...CLASSIFICATION_CAUSE_KEYS].sort(),
      ))
  ) {
    throw new TypeError('Classifier returned an unknown terminal state');
  }
  const contract = WINDOWS_WIN32_FAILURE_SCHEMA[record.code];
  if (record.phase !== contract.phase) {
    throw new TypeError('Classifier returned a non-canonical failure phase');
  }
  if (contract.error) {
    if (
      typeof record.errorName !== 'string' ||
      record.errorName.length === 0 ||
      typeof record.errorMessage !== 'string' ||
      record.errorMessage.length === 0
    ) {
      throw new TypeError('Classifier omitted required error evidence');
    }
    return cause(record.code, {
      name: record.errorName,
      message: record.errorMessage,
    });
  }
  if (record.errorName !== undefined && record.errorName !== null) {
    throw new TypeError('Classifier attached error evidence to a factual failure');
  }
  if (record.errorMessage !== undefined && record.errorMessage !== null) {
    throw new TypeError('Classifier attached error evidence to a factual failure');
  }
  return cause(record.code);
}

function addClassification(state, classification) {
  if (classification === null || classification === undefined) return;
  if (
    typeof classification !== 'object' ||
    Array.isArray(classification) ||
    !isDeepStrictEqual(
      Object.keys(classification).sort(),
      [...CLASSIFICATION_KEYS].sort(),
    ) ||
    !Array.isArray(classification.causes)
  ) {
    throw new TypeError('Classifier returned an unknown terminal state');
  }
  const canonical = [classifierCause(classification)];
  for (const item of classification.causes) {
    canonical.push(classifierCause(item, { exactShape: true }));
  }
  for (const item of canonical) {
    if (!state.causes.some((entry) => entry.code === item.code)) {
      state.causes.push(item);
    }
    if (
      state.primary === null ||
      FAILURE_PRIORITY.get(item.code) > FAILURE_PRIORITY.get(state.primary)
    ) {
      state.primary = item.code;
    }
  }
}

function buildFailure(state, expectedCandidate, postCommand) {
  const drifted = !isDeepStrictEqual(postCommand, expectedCandidate);
  if (drifted) {
    addCause(state, 'CANDIDATE_DRIFT');
  }
  if (state.primary === null) return null;
  const primary = state.causes.find((entry) => entry.code === state.primary);
  return {
    code: primary.code,
    phase: primary.phase,
    errorName: primary.errorName,
    errorMessage: primary.errorMessage,
    candidateDrift: drifted,
    causes: clone(state.causes),
  };
}

function syntheticCleanup(error) {
  const timestamp = new Date().toISOString();
  const errors = errorFields(error);
  return ['browser', 'vite'].map((resource) => ({
    resource,
    status: 'controller_failed',
    startedAt: timestamp,
    finishedAt: timestamp,
    timeoutMs: 1,
    timedOut: false,
    forceAttempted: true,
    forceTimeoutMs: 1,
    resourceReaped: false,
    errorName: errors.errorName,
    errorMessage: errors.errorMessage,
  }));
}

export function classifyWindowsWin32Result({
  expectedCandidate,
  candidate,
  command,
}) {
  const causes = [];
  let code = null;
  if (command?.timedOut === true) {
    code = 'COMMAND_TIMEOUT';
    causes.push(cause(code));
  }
  if (
    command?.signal !== null &&
    command?.signal !== undefined ||
    typeof command?.exitCode === 'number' && command.exitCode !== 0 ||
    command?.timedOut !== true && command?.exitCode === null
  ) {
    if (code === null) code = 'COMMAND_FAILED';
    causes.push(cause('COMMAND_FAILED'));
  }
  if (!isDeepStrictEqual(candidate, expectedCandidate)) {
    if (code === null) code = 'CANDIDATE_DRIFT';
    causes.push(cause('CANDIDATE_DRIFT'));
  }
  return code === null ? null : { code, phase: causes[0].phase, causes };
}

function buildReceipt({
  authority,
  preflight,
  postCommand,
  commands,
  cleanup,
  state,
}) {
  const failure = buildFailure(state, authority, postCommand);
  return {
    schemaVersion: WINDOWS_WIN32_EVIDENCE_SCHEMA_VERSION,
    result: failure === null ? 'PASS' : 'FAIL',
    expectedPreflight: authority,
    candidateBinding: { preflight, postCommand },
    inputClosure: [
      { stage: 'pre_dependency_setup', candidate: preflight },
      { stage: 'post_command', candidate: postCommand },
    ],
    commands: clone(commands),
    failure,
    cleanup: clone(cleanup),
  };
}

export async function runGeneratedWindowsWin32({
  expectedCandidate,
  commandPlan,
  captureCandidate,
  executeCommand,
  classifyFailure = classifyWindowsWin32Result,
  settleOwnedCleanup,
  validateEvidence = validateWindowsWin32Evidence,
  writeEvidence,
} = {}) {
  const authority = freezeIdentity(expectedCandidate);
  if (!Array.isArray(commandPlan) || commandPlan.length === 0) {
    throw new TypeError('A non-empty command plan is required');
  }
  for (const [name, operation] of Object.entries({
    captureCandidate,
    executeCommand,
    classifyFailure,
    settleOwnedCleanup,
    validateEvidence,
    writeEvidence,
  })) {
    if (typeof operation !== 'function') {
      throw new TypeError(`${name} must be a function`);
    }
  }

  const preflight = clone(await captureCandidate());
  if (!isCandidateIdentity(preflight)) {
    throw new TypeError('Preflight capture returned an invalid identity');
  }
  if (!isDeepStrictEqual(preflight, authority)) {
    const error = new Error(
      'Observed preflight identity does not match external authority',
    );
    error.code = 'EXPECTED_PREFLIGHT_IDENTITY';
    throw error;
  }

  const state = { primary: null, causes: [] };
  const commands = [];
  let terminalCommand = null;
  let canClassify = true;
  for (const argv of commandPlan) {
    let command;
    try {
      command = clone(await executeCommand(argv));
    } catch (error) {
      addCause(state, 'COMMAND_EXECUTION_FAILED', error);
      canClassify = false;
      break;
    }
    try {
      validateWindowsWin32CommandRecord(command);
    } catch (error) {
      addCause(state, 'COMMAND_EVIDENCE_INVALID', error);
      canClassify = false;
      break;
    }
    commands.push(command);
    terminalCommand = command;
    if (
      command.timedOut === true ||
      command.signal !== null ||
      command.exitCode !== 0
    ) {
      break;
    }
  }
  addCommandInvariants(state, commands);

  let postCommand = preflight;
  try {
    const capturedPostCommand = clone(await captureCandidate());
    if (!isCandidateIdentity(capturedPostCommand)) {
      throw new TypeError('Post-command capture returned an invalid identity');
    }
    postCommand = capturedPostCommand;
  } catch (error) {
    addCause(state, 'POST_COMMAND_CAPTURE_FAILED', error);
    canClassify = false;
  }

  if (canClassify) {
    try {
      addClassification(
        state,
        await classifyFailure({
          expectedCandidate: authority,
          preflight,
          candidate: postCommand,
          command: terminalCommand,
          commands: clone(commands),
        }),
      );
    } catch (error) {
      addCause(state, 'CLASSIFIER_FAILED', error);
    }
  }

  let cleanup;
  try {
    cleanup = clone(await settleOwnedCleanup());
  } catch (error) {
    addCause(state, 'CLEANUP_FAILED', error);
    cleanup = syntheticCleanup(error);
  }

  if (!Array.isArray(cleanup)) {
    const error = new TypeError('Cleanup controller returned a non-array result');
    addCause(state, 'CLEANUP_EVIDENCE_INVALID', error);
    cleanup = syntheticCleanup(error);
  } else {
    if (
      cleanup.some(
        (record) =>
          record?.resourceReaped !== true ||
          !PASS_CLEANUP_STATUSES.has(record?.status),
      )
    ) {
      addCause(state, 'OWNED_CLEANUP_FAILED');
    }
    try {
      await validateOwnedCleanupEvidence({
        result: state.primary === null ? 'PASS' : 'FAIL',
        cleanup,
      });
    } catch (error) {
      addCause(state, 'CLEANUP_EVIDENCE_INVALID', error);
      cleanup = syntheticCleanup(error);
    }
  }

  let receipt = buildReceipt({
    authority,
    preflight,
    postCommand,
    commands,
    cleanup,
    state,
  });
  try {
    await validateEvidence(receipt);
  } catch (error) {
    addCause(state, 'EVIDENCE_VALIDATION_FAILED', error);
    receipt = buildReceipt({
      authority,
      preflight,
      postCommand,
      commands,
      cleanup,
      state,
    });
    await validateWindowsWin32Evidence(receipt);
  }

  try {
    await writeEvidence(clone(receipt), serializeWindowsWin32Evidence(receipt));
  } catch (error) {
    addCause(state, 'EVIDENCE_WRITER_FAILED', error);
    receipt = buildReceipt({
      authority,
      preflight,
      postCommand,
      commands,
      cleanup,
      state,
    });
    await validateWindowsWin32Evidence(receipt);
  }

  return receipt;
}
