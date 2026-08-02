function positiveDeadline(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new TypeError(`${name} must be a positive finite number`);
  }
  return value;
}

function errorFields(error) {
  return {
    errorName: typeof error?.name === 'string' ? error.name : 'Error',
    errorMessage:
      typeof error?.message === 'string' ? error.message : String(error),
  };
}

function ownerContractError(message) {
  const error = new TypeError(message);
  error.name = 'ResourceOwnerContractError';
  return error;
}

function validateOwner(resource) {
  const owner = resource?.owner;
  if (
    owner?.termination !== 'synchronous' ||
    typeof owner.terminate !== 'function' ||
    typeof owner.isReaped !== 'function' ||
    owner.terminate.constructor.name === 'AsyncFunction' ||
    owner.isReaped.constructor.name === 'AsyncFunction'
  ) {
    throw ownerContractError(
      `${resource?.resource ?? 'unknown'} requires a synchronous resource owner`,
    );
  }
}

function probeReaped(owner) {
  const result = owner.isReaped();
  if (result !== true && result !== false) {
    throw ownerContractError('Resource owner isReaped must return a boolean');
  }
  return result;
}

function terminateOwner(owner) {
  const result = owner.terminate();
  if (result !== true && result !== false) {
    throw ownerContractError('Resource owner terminate must return a boolean');
  }
  return result;
}

function runBounded(operation, timeoutMs) {
  const controller = new AbortController();

  return new Promise((resolve) => {
    let terminal = false;
    const finish = (outcome) => {
      if (terminal) return;
      terminal = true;
      clearTimeout(timer);
      resolve(outcome);
    };
    const timer = setTimeout(() => {
      if (terminal) return;
      terminal = true;
      controller.abort();
      resolve({ kind: 'timed_out' });
    }, timeoutMs);

    Promise.resolve()
      .then(() => operation({ signal: controller.signal }))
      .then(
        (value) => finish({ kind: 'fulfilled', value }),
        (error) => finish({ kind: 'rejected', error }),
      );
  });
}

function terminalRecord({
  resource,
  status,
  startedAt,
  timeoutMs,
  timedOut,
  forceAttempted,
  forceTimeoutMs,
  resourceReaped,
  error = null,
}) {
  const errors = error === null
    ? { errorName: null, errorMessage: null }
    : errorFields(error);
  return {
    resource,
    status,
    startedAt,
    finishedAt: new Date().toISOString(),
    timeoutMs,
    timedOut,
    forceAttempted,
    forceTimeoutMs,
    resourceReaped,
    errorName: errors.errorName,
    errorMessage: errors.errorMessage,
  };
}

async function settleResource(resource, timeoutMs, forceTimeoutMs) {
  const startedAt = new Date().toISOString();
  const graceful = await runBounded(resource.graceful, timeoutMs);

  if (graceful.kind === 'fulfilled' && graceful.value === true) {
    try {
      if (probeReaped(resource.owner)) {
        return terminalRecord({
          resource: resource.resource,
          status: 'graceful_reaped',
          startedAt,
          timeoutMs,
          timedOut: false,
          forceAttempted: false,
          forceTimeoutMs,
          resourceReaped: true,
        });
      }
    } catch {
      // Force termination below owns the final, observable reap decision.
    }
  }

  const force = await runBounded(resource.force, forceTimeoutMs);
  let baseStatus;
  let terminalError = null;
  if (force.kind === 'fulfilled' && force.value === true) {
    baseStatus = 'force_reaped';
  } else if (force.kind === 'fulfilled') {
    baseStatus = 'force_failed';
    terminalError = new Error('Force cleanup did not prove resource reap');
    terminalError.name = 'CleanupForceError';
  } else if (force.kind === 'rejected') {
    baseStatus = 'force_rejected';
    terminalError = force.error;
  } else {
    baseStatus = 'force_timed_out';
    terminalError = new Error('Force cleanup deadline elapsed');
    terminalError.name = 'TimeoutError';
  }

  let resourceReaped = false;
  let ownerError = null;
  try {
    resourceReaped = probeReaped(resource.owner);
    if (!resourceReaped) {
      if (!terminateOwner(resource.owner)) {
        throw ownerContractError('Resource owner terminate returned false');
      }
      resourceReaped = probeReaped(resource.owner);
    }
  } catch (error) {
    ownerError = error;
    resourceReaped = false;
  }

  let status = baseStatus;
  if (ownerError !== null) {
    status = 'controller_failed';
    terminalError = ownerError;
  } else if (resourceReaped && baseStatus !== 'force_reaped') {
    status = `${baseStatus}_reaped`;
  } else if (!resourceReaped && baseStatus === 'force_reaped') {
    status = 'controller_failed';
    terminalError = ownerContractError(
      'Force cleanup returned true without observable resource reap',
    );
  }

  return terminalRecord({
    resource: resource.resource,
    status,
    startedAt,
    timeoutMs,
    timedOut: graceful.kind === 'timed_out' || force.kind === 'timed_out',
    forceAttempted: true,
    forceTimeoutMs,
    resourceReaped,
    error: terminalError,
  });
}

export async function settleOwnedCleanup(
  resources,
  { timeoutMs, forceTimeoutMs } = {},
) {
  const gracefulDeadline = positiveDeadline(timeoutMs, 'timeoutMs');
  const forceDeadline = positiveDeadline(forceTimeoutMs, 'forceTimeoutMs');

  if (!Array.isArray(resources) || resources.length !== 2) {
    throw new TypeError('Owned cleanup requires browser and Vite resources');
  }
  const names = resources.map((resource) => resource?.resource).sort();
  if (names[0] !== 'browser' || names[1] !== 'vite') {
    throw new TypeError('Owned cleanup resources must be browser and Vite');
  }
  for (const resource of resources) {
    if (
      typeof resource.graceful !== 'function' ||
      typeof resource.force !== 'function'
    ) {
      throw new TypeError(`${resource.resource} cleanup operations are required`);
    }
    validateOwner(resource);
  }

  return Promise.all(
    resources.map((resource) =>
      settleResource(resource, gracefulDeadline, forceDeadline),
    ),
  );
}
