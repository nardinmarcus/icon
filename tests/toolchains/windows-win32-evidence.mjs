import { isDeepStrictEqual } from 'node:util';

export const WINDOWS_WIN32_EVIDENCE_SCHEMA_VERSION = 1;

const CLEANUP_RESOURCES = Object.freeze(['browser', 'vite']);
const CLEANUP_KEYS = Object.freeze([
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
const CLEANUP_STATUSES = new Set([
  'graceful_reaped',
  'force_reaped',
  'force_failed_reaped',
  'force_rejected_reaped',
  'force_timed_out_reaped',
  'force_failed',
  'force_rejected',
  'force_timed_out',
  'controller_failed',
]);
export const WINDOWS_WIN32_FAILURE_SCHEMA = Object.freeze({
  COMMAND_TIMEOUT: Object.freeze({
    phase: 'command',
    priority: 400,
    error: false,
  }),
  COMMAND_FAILED: Object.freeze({
    phase: 'command',
    priority: 300,
    error: false,
  }),
  CANDIDATE_DRIFT: Object.freeze({
    phase: 'post_command_capture',
    priority: 200,
    error: false,
  }),
  COMMAND_EVIDENCE_INVALID: Object.freeze({
    phase: 'execute_command',
    priority: 100,
    error: true,
  }),
  COMMAND_EXECUTION_FAILED: Object.freeze({
    phase: 'execute_command',
    priority: 100,
    error: true,
  }),
  POST_COMMAND_CAPTURE_FAILED: Object.freeze({
    phase: 'post_command_capture',
    priority: 100,
    error: true,
  }),
  CLASSIFIER_FAILED: Object.freeze({
    phase: 'classification',
    priority: 100,
    error: true,
  }),
  CLEANUP_FAILED: Object.freeze({ phase: 'cleanup', priority: 100, error: true }),
  CLEANUP_EVIDENCE_INVALID: Object.freeze({
    phase: 'cleanup_validation',
    priority: 100,
    error: true,
  }),
  OWNED_CLEANUP_FAILED: Object.freeze({
    phase: 'cleanup',
    priority: 100,
    error: false,
  }),
  EVIDENCE_VALIDATION_FAILED: Object.freeze({
    phase: 'evidence_validation',
    priority: 100,
    error: true,
  }),
  EVIDENCE_WRITER_FAILED: Object.freeze({
    phase: 'evidence_writer',
    priority: 100,
    error: true,
  }),
});
const FAILURE_CODES = new Set(Object.keys(WINDOWS_WIN32_FAILURE_SCHEMA));
const FAILURE_PRIORITY = new Map(
  Object.entries(WINDOWS_WIN32_FAILURE_SCHEMA).map(([code, contract]) => [
    code,
    contract.priority,
  ]),
);
const FAILURE_CAUSE_KEYS = Object.freeze([
  'code',
  'phase',
  'errorName',
  'errorMessage',
]);
const FAILURE_KEYS = Object.freeze([
  ...FAILURE_CAUSE_KEYS,
  'candidateDrift',
  'causes',
]);
const FAILURE_ERROR_NAME_MAX = 128;
const FAILURE_ERROR_MESSAGE_MAX = 512;
const PASS_CLEANUP_STATUSES = new Set(['graceful_reaped', 'force_reaped']);

function contractError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function isIdentity(value) {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    typeof value.head === 'string' &&
    /^[0-9a-f]{40}$/u.test(value.head) &&
    typeof value.tree === 'string' &&
    /^[0-9a-f]{40}$/u.test(value.tree)
  );
}

function isPositiveFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function isTimestamp(value) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function hasNoError(record) {
  return record.errorName === null && record.errorMessage === null;
}

function hasError(record) {
  return (
    typeof record.errorName === 'string' &&
    record.errorName.length > 0 &&
    typeof record.errorMessage === 'string' &&
    record.errorMessage.length > 0
  );
}

function hasBoundedFailureError(record) {
  return (
    typeof record.errorName === 'string' &&
    record.errorName.length > 0 &&
    record.errorName.length <= FAILURE_ERROR_NAME_MAX &&
    typeof record.errorMessage === 'string' &&
    record.errorMessage.length > 0 &&
    record.errorMessage.length <= FAILURE_ERROR_MESSAGE_MAX
  );
}

function validateFailureFields(record) {
  const contract = WINDOWS_WIN32_FAILURE_SCHEMA[record.code];
  if (contract === undefined || record.phase !== contract.phase) return false;
  return contract.error ? hasBoundedFailureError(record) : hasNoError(record);
}

function validateFailureCauseShape(record) {
  return (
    record !== null &&
    typeof record === 'object' &&
    !Array.isArray(record) &&
    isDeepStrictEqual(
      Object.keys(record).sort(),
      [...FAILURE_CAUSE_KEYS].sort(),
    ) &&
    validateFailureFields(record)
  );
}

export function validateExpectedPreflightIdentity(receipt) {
  const expected = receipt?.expectedPreflight;
  const preflight = receipt?.candidateBinding?.preflight;
  const postCommand = receipt?.candidateBinding?.postCommand;
  const [firstClosure, terminalClosure] = receipt?.inputClosure ?? [];

  if (!isIdentity(expected)) {
    throw contractError(
      'EXPECTED_PREFLIGHT_IDENTITY',
      'Expected preflight identity is missing or invalid',
    );
  }
  if (!isIdentity(preflight) || !isDeepStrictEqual(preflight, expected)) {
    throw contractError(
      'EXPECTED_PREFLIGHT_IDENTITY',
      'Observed preflight identity does not match external authority',
    );
  }
  if (
    firstClosure?.stage !== 'pre_dependency_setup' ||
    !isIdentity(firstClosure.candidate) ||
    !isDeepStrictEqual(firstClosure.candidate, expected)
  ) {
    throw contractError(
      'EXPECTED_PREFLIGHT_IDENTITY',
      'Pre-dependency input closure does not preserve external authority',
    );
  }
  if (
    !isIdentity(postCommand) ||
    terminalClosure?.stage !== 'post_command' ||
    !isIdentity(terminalClosure.candidate) ||
    !isDeepStrictEqual(terminalClosure.candidate, postCommand)
  ) {
    throw contractError(
      'TERMINAL_CANDIDATE_IDENTITY',
      'Post-command identity and terminal input closure must agree',
    );
  }
}

function validateCleanupRecordShape(record) {
  if (record === null || typeof record !== 'object' || Array.isArray(record)) {
    return false;
  }
  if (!isDeepStrictEqual(Object.keys(record).sort(), [...CLEANUP_KEYS].sort())) {
    return false;
  }
  if (!CLEANUP_RESOURCES.includes(record.resource)) return false;
  if (!CLEANUP_STATUSES.has(record.status)) return false;
  if (!isTimestamp(record.startedAt) || !isTimestamp(record.finishedAt)) {
    return false;
  }
  if (Date.parse(record.finishedAt) < Date.parse(record.startedAt)) return false;
  if (!isPositiveFiniteNumber(record.timeoutMs)) return false;
  if (!isPositiveFiniteNumber(record.forceTimeoutMs)) return false;
  if (typeof record.timedOut !== 'boolean') return false;
  if (typeof record.forceAttempted !== 'boolean') return false;
  if (typeof record.resourceReaped !== 'boolean') return false;

  switch (record.status) {
    case 'graceful_reaped':
      return (
        record.resourceReaped &&
        !record.forceAttempted &&
        !record.timedOut &&
        hasNoError(record)
      );
    case 'force_reaped':
      return record.resourceReaped && record.forceAttempted && hasNoError(record);
    case 'force_timed_out':
      return (
        !record.resourceReaped &&
        record.forceAttempted &&
        record.timedOut &&
        hasError(record)
      );
    case 'force_failed_reaped':
    case 'force_rejected_reaped':
      return record.resourceReaped && record.forceAttempted && hasError(record);
    case 'force_timed_out_reaped':
      return (
        record.resourceReaped &&
        record.forceAttempted &&
        record.timedOut &&
        hasError(record)
      );
    case 'force_failed':
    case 'force_rejected':
    case 'controller_failed':
      return !record.resourceReaped && record.forceAttempted && hasError(record);
    default:
      return false;
  }
}

export async function validateOwnedCleanupEvidence({ result, cleanup } = {}) {
  const fail = (message) => {
    throw contractError('OWNED_CLEANUP_EVIDENCE', message);
  };

  if (result !== 'PASS' && result !== 'FAIL') {
    fail('Evidence result must be PASS or FAIL');
  }
  if (!Array.isArray(cleanup) || cleanup.length !== CLEANUP_RESOURCES.length) {
    fail('Owned cleanup must contain exactly browser and Vite records');
  }
  if (!cleanup.every(validateCleanupRecordShape)) {
    fail('Owned cleanup contains an unknown or contradictory terminal state');
  }
  const resources = cleanup.map((record) => record.resource).sort();
  if (!isDeepStrictEqual(resources, [...CLEANUP_RESOURCES].sort())) {
    fail('Owned cleanup resources must be complete and unique');
  }
  if (
    result === 'PASS' &&
    cleanup.some(
      (record) =>
        !record.resourceReaped || !PASS_CLEANUP_STATUSES.has(record.status),
    )
  ) {
    fail('PASS requires non-degraded proof that every owned resource was reaped');
  }
}

export function validateWindowsWin32CommandRecord(command) {
  if (
    command === null ||
    typeof command !== 'object' ||
    Array.isArray(command) ||
    typeof command.phase !== 'string' ||
    command.phase.length === 0 ||
    !Array.isArray(command.argv) ||
    command.argv.length === 0 ||
    command.argv.some((argument) => typeof argument !== 'string') ||
    typeof command.timedOut !== 'boolean' ||
    !(command.signal === null || typeof command.signal === 'string') ||
    !(
      command.exitCode === null ||
      Number.isInteger(command.exitCode)
    )
  ) {
    throw contractError(
      'TERMINAL_COMMAND_EVIDENCE',
      'Command evidence has an invalid terminal shape',
    );
  }
  return command;
}

function commandFacts(commands) {
  let timedOut = false;
  let failed = false;
  for (const command of commands) {
    validateWindowsWin32CommandRecord(command);
    if (command.timedOut) timedOut = true;
    if (
      command.signal !== null ||
      typeof command.exitCode === 'number' && command.exitCode !== 0 ||
      !command.timedOut && command.exitCode === null
    ) {
      failed = true;
    }
  }
  return { timedOut, failed };
}

function validateFailure(receipt) {
  const failure = receipt.failure;
  const commands = commandFacts(receipt.commands);
  const drifted = !isDeepStrictEqual(
    receipt.candidateBinding.postCommand,
    receipt.expectedPreflight,
  );

  if (receipt.result === 'PASS') {
    if (failure !== null) {
      throw contractError('TERMINAL_FAILURE_EVIDENCE', 'PASS cannot contain failure');
    }
    if (drifted) {
      throw contractError('TERMINAL_FAILURE_EVIDENCE', 'PASS cannot conceal drift');
    }
    if (commands.timedOut || commands.failed) {
      throw contractError(
        'TERMINAL_COMMAND_EVIDENCE',
        'PASS cannot conceal a timed-out, signaled or nonzero command',
      );
    }
    return;
  }

  if (
    failure === null ||
    typeof failure !== 'object' ||
    Array.isArray(failure) ||
    !isDeepStrictEqual(Object.keys(failure).sort(), [...FAILURE_KEYS].sort()) ||
    typeof failure.candidateDrift !== 'boolean' ||
    !Array.isArray(failure.causes) ||
    failure.causes.length === 0
  ) {
    throw contractError(
      'TERMINAL_FAILURE_EVIDENCE',
      'FAIL requires a known structured terminal failure',
    );
  }
  if (!validateFailureFields(failure)) {
    throw contractError(
      'TERMINAL_FAILURE_EVIDENCE',
      'Failure code, phase and error fields must match the closed schema',
    );
  }
  const causeCodes = failure.causes.map((cause) => cause?.code);
  if (
    !failure.causes.every(validateFailureCauseShape) ||
    causeCodes.some((code) => !FAILURE_CODES.has(code)) ||
    new Set(causeCodes).size !== causeCodes.length ||
    !causeCodes.includes(failure.code)
  ) {
    throw contractError(
      'TERMINAL_FAILURE_EVIDENCE',
      'Failure causes must be known, unique and include the primary code',
    );
  }
  if (commands.timedOut && !causeCodes.includes('COMMAND_TIMEOUT')) {
    throw contractError(
      'TERMINAL_COMMAND_EVIDENCE',
      'Timed-out command evidence requires COMMAND_TIMEOUT',
    );
  }
  if (commands.failed && !causeCodes.includes('COMMAND_FAILED')) {
    throw contractError(
      'TERMINAL_COMMAND_EVIDENCE',
      'Signaled or nonzero command evidence requires COMMAND_FAILED',
    );
  }
  if (
    failure.candidateDrift !== drifted ||
    causeCodes.includes('CANDIDATE_DRIFT') !== drifted
  ) {
    throw contractError(
      'TERMINAL_FAILURE_EVIDENCE',
      'Candidate drift must be preserved exactly in failure evidence',
    );
  }
  const expectedPrimary = failure.causes.reduce((primary, entry) => {
    if (primary === null) return entry;
    return FAILURE_PRIORITY.get(entry.code) > FAILURE_PRIORITY.get(primary.code)
      ? entry
      : primary;
  }, null);
  if (failure.code !== expectedPrimary.code) {
    throw contractError(
      'TERMINAL_FAILURE_EVIDENCE',
      'Failure primary code violates stable precedence',
    );
  }
  if (
    failure.phase !== expectedPrimary.phase ||
    failure.errorName !== expectedPrimary.errorName ||
    failure.errorMessage !== expectedPrimary.errorMessage
  ) {
    throw contractError(
      'TERMINAL_FAILURE_EVIDENCE',
      'Top-level failure must exactly project the primary canonical cause',
    );
  }
}

export async function validateWindowsWin32Evidence(receipt) {
  if (receipt?.schemaVersion !== WINDOWS_WIN32_EVIDENCE_SCHEMA_VERSION) {
    throw contractError('EVIDENCE_SCHEMA', 'Unknown Windows Win32 evidence schema');
  }
  if (receipt.result !== 'PASS' && receipt.result !== 'FAIL') {
    throw contractError('EVIDENCE_SCHEMA', 'Evidence result must be PASS or FAIL');
  }
  if (!Array.isArray(receipt.commands)) {
    throw contractError('EVIDENCE_SCHEMA', 'Evidence commands must be an array');
  }
  validateExpectedPreflightIdentity(receipt);
  await validateOwnedCleanupEvidence(receipt);
  validateFailure(receipt);
  return receipt;
}

export function serializeWindowsWin32Evidence(receipt) {
  return `${JSON.stringify(receipt)}\n`;
}
