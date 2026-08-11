import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { constants, existsSync, fstatSync, lstatSync, readdirSync, renameSync } from 'node:fs'
import { chmod, cp, lstat, mkdir, mkdtemp, open, readFile, readdir, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import * as contracts from './contracts.mjs'
import * as project from './project.mjs'
import * as xcodeVerifier from './xcode-verifier.mjs'

const sourceCommit = 'a'.repeat(40)
const sourceTree = 'b'.repeat(40)

function preparedReceipt() {
  return {
    schemaVersion: 1,
    status: 'prepared',
    source: { commit: sourceCommit, tree: sourceTree },
    binding: {
      sourceCommit,
      sourceTree,
      specHash: contracts.MACOS_SPEC_HASH,
      artifactHash: contracts.MACOS_ARTIFACT_HASH,
      inputSourceSha256: '1'.repeat(64),
      projectIdentity: 'sha256-project',
      compilerIdentity: 'sha256-compiler',
      materializerIdentity: 'sha256-materializer',
      dependencyIdentity: 'sha256-dependencies',
      manifestIdentity: 'sha256-manifest',
      zipSha256: '2'.repeat(64),
    },
    candidate: {
      path: 'candidate.zip',
      doctorPath: 'phase-a-doctor.json',
    },
    materialized: { root: 'materialized' },
    project: { root: 'project' },
  }
}

function flatAppIconRenditions() {
  return [16, 32, 128, 256, 512].flatMap((size) => [1, 2].map((scale) => ({
    Name: 'AppIcon',
    Idiom: 'mac',
    Scale: scale,
    PixelWidth: size * scale,
    PixelHeight: size * scale,
  })))
}

async function makeTreeWritableForCleanup(root) {
  const { chmod, readdir } = await import('node:fs/promises')
  try {
    await chmod(root, 0o700)
    for (const entry of await readdir(root, { withFileTypes: true })) {
      const child = path.join(root, entry.name)
      if (entry.isDirectory()) await makeTreeWritableForCleanup(child)
      else await chmod(child, 0o600)
    }
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error
  }
}

async function makeLegacyProjectSnapshotReadOnly(root) {
  for (const entry of await readdir(root, { withFileTypes: true })) {
    const child = path.join(root, entry.name)
    if (entry.isDirectory()) await makeLegacyProjectSnapshotReadOnly(child)
    else await chmod(child, 0o444)
  }
  await chmod(root, 0o555)
}

async function directoryIdentity(root) {
  const stats = await lstat(root)
  return { device: String(stats.dev), inode: String(stats.ino) }
}

function consumeProjectPathInChild(root, relativePath) {
  const result = spawnSync(process.execPath, ['--input-type=module', '--eval', [
    "import { lstatSync, readFileSync } from 'node:fs'",
    "import path from 'node:path'",
    'const [root, relativePath] = process.argv.slice(1)',
    'const stats = lstatSync(root)',
    'process.stdout.write(JSON.stringify({',
    '  pid: process.pid,',
    '  identity: { device: String(stats.dev), inode: String(stats.ino) },',
    "  bytes: readFileSync(path.join(root, relativePath)).toString('base64'),",
    '}))',
  ].join('\n'), root, relativePath], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  return JSON.parse(result.stdout)
}

function consumeProjectPathFromBoundCwdInChild(binding, relativePath) {
  return consumeProjectPathFromInheritedParentCwdInChild(binding, relativePath)
}

function exactInheritedChildOptions(binding) {
  const childOptions = binding?.childOptions ?? binding
  assert.equal(Object.isFrozen(childOptions), true)
  assert.deepEqual(Reflect.ownKeys(childOptions), ['cwd'])
  assert.equal(Object.prototype.hasOwnProperty.call(childOptions, 'cwd'), true)
  assert.equal(childOptions.cwd, undefined)
  return childOptions
}

function consumeProjectPathFromInheritedParentCwdInChild(binding, relativePath) {
  const childOptions = exactInheritedChildOptions(binding)
  const result = spawnSync(process.execPath, ['--input-type=module', '--eval', [
    "import { lstatSync, readFileSync } from 'node:fs'",
    'const [relativePath] = process.argv.slice(1)',
    "const stats = lstatSync('.')",
    'process.stdout.write(JSON.stringify({',
    '  pid: process.pid,',
    '  identity: { device: String(stats.dev), inode: String(stats.ino) },',
    "  bytes: readFileSync(relativePath).toString('base64'),",
    '}))',
  ].join('\n'), relativePath], {
    ...childOptions,
    encoding: 'utf8',
    stdio: 'pipe',
  })
  assert.equal(result.status, 0, result.stderr)
  return JSON.parse(result.stdout)
}

function isImmediatelyInvokedFunction(node) {
  for (let expression = node; expression.parent; expression = expression.parent) {
    const parent = expression.parent
    if (ts.isCallExpression(parent)) {
      if (parent.expression === expression) return true
      return (
        ts.isPropertyAccessExpression(parent.expression)
        && ts.isIdentifier(parent.expression.expression)
        && parent.expression.expression.text === 'Reflect'
        && parent.expression.name.text === 'apply'
        && parent.arguments[0] === expression
      )
    }
    if (
      expression !== node
      && (
        ts.isArrowFunction(parent)
        || ts.isFunctionExpression(parent)
        || ts.isFunctionDeclaration(parent)
        || ts.isMethodDeclaration(parent)
      )
    ) return false
  }
  return false
}

function collectAstNodes(root, predicate, { skipNestedFunctions = false } = {}) {
  const matches = []
  function visit(node) {
    if (
      node !== root
      && skipNestedFunctions
      && (
        ts.isArrowFunction(node)
        || ts.isFunctionExpression(node)
        || ts.isFunctionDeclaration(node)
        || ts.isMethodDeclaration(node)
      )
      && !isImmediatelyInvokedFunction(node)
    ) return
    if (predicate(node)) matches.push(node)
    ts.forEachChild(node, visit)
  }
  visit(root)
  return matches
}

function isIdentifierCall(node, name) {
  return ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === name
}

function propertyName(node) {
  if (ts.isIdentifier(node) || ts.isStringLiteral(node)) return node.text
  return undefined
}

function bindingNames(node) {
  if (ts.isIdentifier(node)) return [node.text]
  if (ts.isObjectBindingPattern(node) || ts.isArrayBindingPattern(node)) {
    return node.elements.flatMap((element) => (
      ts.isOmittedExpression(element) ? [] : bindingNames(element.name)
    ))
  }
  return []
}

function declaredNames(node) {
  if (ts.isVariableDeclaration(node) || ts.isParameter(node)) return bindingNames(node.name)
  if (ts.isImportSpecifier(node)) return [node.name.text]
  if (
    ts.isFunctionDeclaration(node)
    || ts.isFunctionExpression(node)
    || ts.isClassDeclaration(node)
    || ts.isClassExpression(node)
  ) return node.name && ts.isIdentifier(node.name) ? [node.name.text] : []
  return []
}

function assignmentTargetNames(node) {
  if (ts.isIdentifier(node)) return [node.text]
  if (ts.isParenthesizedExpression(node)) return assignmentTargetNames(node.expression)
  if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
    return assignmentTargetNames(node.expression)
  }
  if (ts.isArrayLiteralExpression(node)) {
    return node.elements.flatMap((element) => (
      ts.isOmittedExpression(element) ? [] : assignmentTargetNames(element)
    ))
  }
  if (ts.isObjectLiteralExpression(node)) {
    return node.properties.flatMap((property) => {
      if (ts.isShorthandPropertyAssignment(property)) return [property.name.text]
      if (ts.isPropertyAssignment(property)) return assignmentTargetNames(property.initializer)
      if (ts.isSpreadAssignment(property)) return assignmentTargetNames(property.expression)
      return []
    })
  }
  if (ts.isSpreadElement(node)) return assignmentTargetNames(node.expression)
  return []
}

function identifierDeclarations(root, names) {
  return collectAstNodes(root, (node) => declaredNames(node).some((name) => names.has(name)))
}

function identifierWrites(root, names) {
  return collectAstNodes(root, (node) => {
    if (
      ts.isBinaryExpression(node)
      && node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment
      && node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
    ) return assignmentTargetNames(node.left).some((name) => names.has(name))
    if (
      (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node))
      && (node.operator === ts.SyntaxKind.PlusPlusToken || node.operator === ts.SyntaxKind.MinusMinusToken)
    ) return assignmentTargetNames(node.operand).some((name) => names.has(name))
    if (ts.isForInStatement(node) || ts.isForOfStatement(node)) {
      return !ts.isVariableDeclarationList(node.initializer)
        && assignmentTargetNames(node.initializer).some((name) => names.has(name))
    }
    return false
  })
}

function assertNoIdentifierWritesOrShadows(root, names) {
  assert.equal(identifierDeclarations(root, names).length, 0)
  assert.equal(identifierWrites(root, names).length, 0)
}

function isIdentifierProperty(node, identifier, property) {
  return (
    ts.isPropertyAccessExpression(node)
    && ts.isIdentifier(node.expression)
    && node.expression.text === identifier
    && node.name.text === property
  )
}

function unwrapParentheses(node) {
  let expression = node
  while (expression && ts.isParenthesizedExpression(expression)) expression = expression.expression
  return expression
}

function protectedMutator(expression) {
  const candidate = unwrapParentheses(expression)
  if (
    !candidate
    || !ts.isPropertyAccessExpression(candidate)
    || !ts.isIdentifier(candidate.expression)
  ) return undefined
  const owner = candidate.expression.text
  const method = candidate.name.text
  const recognized = (
    owner === 'Object'
    && ['assign', 'defineProperties', 'defineProperty', 'setPrototypeOf'].includes(method)
  ) || (
    owner === 'Reflect'
    && ['defineProperty', 'deleteProperty', 'set', 'setPrototypeOf'].includes(method)
  )
  return recognized ? { owner, method } : undefined
}

function staticArgumentArray(node) {
  const expression = unwrapParentheses(node)
  if (!expression || !ts.isArrayLiteralExpression(expression)) return undefined
  if (expression.elements.some((element) => ts.isSpreadElement(element))) return undefined
  return [...expression.elements]
}

function normalizedMutatorInvocation(node) {
  if (!ts.isCallExpression(node)) return undefined
  const callee = unwrapParentheses(node.expression)
  const direct = protectedMutator(callee)
  if (direct) return { ...direct, arguments: [...node.arguments] }

  if (ts.isPropertyAccessExpression(callee) && ['apply', 'call'].includes(callee.name.text)) {
    const indirect = protectedMutator(callee.expression)
    if (indirect) {
      const effectiveArguments = callee.name.text === 'call'
        ? [...node.arguments].slice(1)
        : staticArgumentArray(node.arguments[1])
      return {
        ...indirect,
        arguments: effectiveArguments ?? [],
        unresolvedArguments: !effectiveArguments,
      }
    }
  }

  if (
    ts.isPropertyAccessExpression(callee)
    && ts.isIdentifier(callee.expression)
    && callee.expression.text === 'Reflect'
    && callee.name.text === 'apply'
  ) {
    const indirect = protectedMutator(node.arguments[0])
    const effectiveArguments = node.arguments[2] && staticArgumentArray(node.arguments[2])
    return indirect
      ? {
        ...indirect,
        arguments: effectiveArguments ?? [],
        unresolvedArguments: !effectiveArguments,
      }
      : undefined
  }
  return undefined
}

function isCallBasedMutationOf(node, isProtectedTarget) {
  const invocation = normalizedMutatorInvocation(node)
  return Boolean(
    invocation
    && (
      invocation.unresolvedArguments
      || (invocation.arguments[0] && isProtectedTarget(invocation.arguments[0]))
    )
  )
}

function isControlFlowBypass(node) {
  return (
    ts.isIfStatement(node)
    || ts.isSwitchStatement(node)
    || ts.isTryStatement(node)
    || ts.isForStatement(node)
    || ts.isForInStatement(node)
    || ts.isForOfStatement(node)
    || ts.isWhileStatement(node)
    || ts.isDoStatement(node)
    || ts.isWithStatement(node)
    || ts.isThrowStatement(node)
  )
}

function isProcessExitCall(node) {
  return (
    ts.isCallExpression(node)
    && ts.isPropertyAccessExpression(node.expression)
    && ts.isIdentifier(node.expression.expression)
    && node.expression.expression.text === 'process'
    && ['abort', 'exit'].includes(node.expression.name.text)
  )
}

function isFunctionNode(node) {
  return (
    ts.isArrowFunction(node)
    || ts.isFunctionExpression(node)
    || ts.isFunctionDeclaration(node)
    || ts.isMethodDeclaration(node)
    || ts.isGetAccessorDeclaration(node)
    || ts.isSetAccessorDeclaration(node)
    || ts.isConstructorDeclaration(node)
  )
}

function assertConservativePreCallArguments(argumentsList, allowedMemberExpressions = new Set()) {
  const eagerCallables = argumentsList.flatMap((argument) => (
    collectAstNodes(argument, (node) => (
      ts.isCallExpression(node)
      || ts.isNewExpression(node)
      || ts.isTaggedTemplateExpression(node)
      || ts.isAwaitExpression(node)
      || ts.isYieldExpression(node)
      || ts.isClassExpression(node)
      || ts.isComputedPropertyName(node)
      || ts.isSpreadAssignment(node)
      || ts.isSpreadElement(node)
      || ts.isDeleteExpression(node)
      || ts.isPostfixUnaryExpression(node)
      || (
        ts.isPrefixUnaryExpression(node)
        && [ts.SyntaxKind.PlusPlusToken, ts.SyntaxKind.MinusMinusToken].includes(node.operator)
      )
      || (
        ts.isBinaryExpression(node)
        && node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment
        && node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
      )
      || (
        (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node))
        && !allowedMemberExpressions.has(node)
      )
      || isFunctionNode(node)
    ))
  ))
  assert.equal(eagerCallables.length, 0)
}

function isConservativeSpawnValue(node) {
  if (
    ts.isIdentifier(node)
    || ts.isStringLiteral(node)
    || ts.isNumericLiteral(node)
    || ts.isBigIntLiteral(node)
    || ts.isNoSubstitutionTemplateLiteral(node)
    || [
      ts.SyntaxKind.FalseKeyword,
      ts.SyntaxKind.NullKeyword,
      ts.SyntaxKind.TrueKeyword,
    ].includes(node.kind)
  ) return true

  if (ts.isArrayLiteralExpression(node)) {
    return node.elements.every((element) => (
      !ts.isSpreadElement(element) && isConservativeSpawnValue(element)
    ))
  }

  return (
    ts.isPrefixUnaryExpression(node)
    && [ts.SyntaxKind.PlusToken, ts.SyntaxKind.MinusToken].includes(node.operator)
    && ts.isNumericLiteral(node.operand)
  )
}

function containingFunctionOrSourceFile(node) {
  for (let current = node.parent; current; current = current.parent) {
    if (
      ts.isSourceFile(current)
      || ts.isFunctionDeclaration(current)
      || ts.isFunctionExpression(current)
      || ts.isArrowFunction(current)
      || ts.isMethodDeclaration(current)
    ) return current
  }
  return undefined
}

function isAstAncestor(ancestor, node) {
  for (let current = node.parent; current; current = current.parent) {
    if (current === ancestor) return true
  }
  return false
}

function assertExactNamedImportBinding(sourceFile, moduleName, importedName) {
  const importSpecifiers = sourceFile.statements.flatMap((statement) => {
    if (
      !ts.isImportDeclaration(statement)
      || !ts.isStringLiteral(statement.moduleSpecifier)
      || statement.moduleSpecifier.text !== moduleName
      || statement.importClause?.isTypeOnly
      || !statement.importClause?.namedBindings
      || !ts.isNamedImports(statement.importClause.namedBindings)
    ) return []
    return statement.importClause.namedBindings.elements.filter((specifier) => (
      specifier.name.text === importedName
      && !specifier.isTypeOnly
      && (!specifier.propertyName || specifier.propertyName.text === importedName)
    ))
  })
  assert.equal(importSpecifiers.length, 1)
  const declarations = identifierDeclarations(sourceFile, new Set([importedName]))
  assert.equal(declarations.length, 1)
  assert.equal(declarations[0], importSpecifiers[0])
  assert.equal(identifierWrites(sourceFile, new Set([importedName])).length, 0)
}

function assertExclusiveNamedImportSource(sourceFile, moduleName, requiredNames) {
  const imports = sourceFile.statements.filter((statement) => (
    ts.isImportDeclaration(statement)
    && ts.isStringLiteral(statement.moduleSpecifier)
    && statement.moduleSpecifier.text === moduleName
  ))
  assert.equal(imports.length, 1)
  const clause = imports[0].importClause
  assert.ok(clause)
  assert.equal(clause.isTypeOnly, false)
  assert.equal(clause.name, undefined)
  assert.ok(clause.namedBindings && ts.isNamedImports(clause.namedBindings))
  const importedNames = clause.namedBindings.elements.map((specifier) => {
    assert.equal(specifier.isTypeOnly, false)
    assert.equal(specifier.propertyName, undefined)
    return specifier.name.text
  })
  for (const requiredName of requiredNames) assert.ok(importedNames.includes(requiredName))
}

function runNativeSourceFile(source) {
  if (ts.isSourceFile(source)) return source
  return ts.createSourceFile(
    'run-native.mjs',
    source,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.JS,
  )
}

function inspectOfficialConsumerChildOptions(source) {
  const sourceFile = runNativeSourceFile(source)
  assert.equal(sourceFile.parseDiagnostics.length, 0)
  assertExclusiveNamedImportSource(sourceFile, 'node:child_process', ['spawnSync'])
  assertExclusiveNamedImportSource(
    sourceFile,
    './project.mjs',
    ['consumeFrozenMacosProject', 'freezeInjectedMacosProject'],
  )
  assertExactNamedImportBinding(sourceFile, 'node:child_process', 'spawnSync')
  assertExactNamedImportBinding(sourceFile, './project.mjs', 'consumeFrozenMacosProject')
  assertExactNamedImportBinding(sourceFile, './xcode-verifier.mjs', 'nativeBuildCommand')
  assertExactNamedImportBinding(sourceFile, './project.mjs', 'freezeInjectedMacosProject')

  const consumerCalls = collectAstNodes(
    sourceFile,
    (node) => isIdentifierCall(node, 'consumeFrozenMacosProject'),
  )
  assert.equal(consumerCalls.length, 1)
  const consumerCall = consumerCalls[0]
  const consumerReferences = collectAstNodes(sourceFile, (node) => (
    ts.isIdentifier(node) && node.text === 'consumeFrozenMacosProject'
  ))
  assert.equal(consumerReferences.length, 2)
  assert.ok(ts.isAwaitExpression(consumerCall.parent))
  assert.equal(consumerCall.parent.expression, consumerCall)
  const consumerStatement = consumerCall.parent.parent
  assert.ok(ts.isExpressionStatement(consumerStatement))
  const consumerScope = consumerStatement.parent
  assert.ok(ts.isBlock(consumerScope) || ts.isSourceFile(consumerScope))
  const consumerContainer = containingFunctionOrSourceFile(consumerCall)
  assert.ok(ts.isFunctionDeclaration(consumerContainer))
  assert.equal(consumerContainer.name?.text, 'main')
  assert.equal(consumerContainer.asteriskToken, undefined)
  assert.equal(
    consumerContainer.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword),
    true,
  )
  assert.equal(consumerContainer.parent, sourceFile)
  assert.equal(consumerScope, consumerContainer.body)
  const consumerStatementIndex = consumerScope.statements.indexOf(consumerStatement)
  assert.notEqual(consumerStatementIndex, -1)
  const preConsumerExits = consumerScope.statements
    .slice(0, consumerStatementIndex)
    .flatMap((statement) => collectAstNodes(statement, (node) => (
      ts.isReturnStatement(node)
      || ts.isThrowStatement(node)
      || isProcessExitCall(node)
    ), { skipNestedFunctions: true }))
  assert.equal(preConsumerExits.length, 0)
  const mainCalls = collectAstNodes(sourceFile, (node) => isIdentifierCall(node, 'main'))
  assert.equal(mainCalls.length, 1)
  const mainCall = mainCalls[0]
  assert.ok(ts.isAwaitExpression(mainCall.parent))
  assert.equal(mainCall.parent.expression, mainCall)
  assert.ok(ts.isExpressionStatement(mainCall.parent.parent))
  const mainStatement = mainCall.parent.parent
  assert.ok(consumerContainer.getStart(sourceFile) < mainStatement.getStart(sourceFile))
  if (mainStatement.parent === sourceFile) {
    const mainStatementIndex = sourceFile.statements.indexOf(mainStatement)
    assert.notEqual(mainStatementIndex, -1)
    assert.equal(sourceFile.statements.slice(0, mainStatementIndex).filter((statement) => (
      ts.isExpressionStatement(statement)
      && isProcessExitCall(statement.expression)
    )).length, 0)
  } else {
    const boundaryContainer = containingFunctionOrSourceFile(mainCall)
    assert.ok(ts.isFunctionDeclaration(boundaryContainer))
    assert.equal(boundaryContainer.name?.text, 'runNativeWithTerminalBoundary')
    inspectTerminalBoundary(sourceFile)
  }
  assert.equal(collectAstNodes(sourceFile, (node) => (
    ts.isIdentifier(node) && node.text === 'main'
  )).length, 2)
  assert.equal(consumerCall.arguments.length, 1)
  const consumerOptions = consumerCall.arguments[0]
  assert.ok(ts.isObjectLiteralExpression(consumerOptions))
  const requiredConsumerProperties = ['build', 'frozenProject', 'showBuildSettings']
  assert.equal(consumerOptions.properties.length, requiredConsumerProperties.length)
  const consumerPropertyNames = consumerOptions.properties.map((property) => {
    assert.ok(ts.isPropertyAssignment(property))
    assert.ok(ts.isIdentifier(property.name))
    return property.name.text
  })
  assert.deepEqual(consumerPropertyNames.toSorted(), requiredConsumerProperties)
  const frozenProjectProperty = consumerOptions.properties.find((property) => (
    property.name.text === 'frozenProject'
  ))
  assert.ok(ts.isIdentifier(frozenProjectProperty.initializer))
  assert.equal(frozenProjectProperty.initializer.text, 'frozenProject')

  const freezeCalls = collectAstNodes(
    sourceFile,
    (node) => isIdentifierCall(node, 'freezeInjectedMacosProject'),
  )
  assert.equal(freezeCalls.length, 1)
  const freezeCall = freezeCalls[0]
  assert.ok(ts.isAwaitExpression(freezeCall.parent))
  assert.equal(freezeCall.parent.expression, freezeCall)
  const frozenProjectDeclaration = freezeCall.parent.parent
  assert.ok(ts.isVariableDeclaration(frozenProjectDeclaration))
  assert.equal(frozenProjectDeclaration.initializer, freezeCall.parent)
  assert.ok(ts.isIdentifier(frozenProjectDeclaration.name))
  assert.equal(frozenProjectDeclaration.name.text, 'frozenProject')
  assert.ok(ts.isVariableDeclarationList(frozenProjectDeclaration.parent))
  assert.ok((frozenProjectDeclaration.parent.flags & ts.NodeFlags.Const) !== 0)
  assert.equal(frozenProjectDeclaration.parent.declarations.length, 1)
  assert.ok(ts.isVariableStatement(frozenProjectDeclaration.parent.parent))
  const frozenProjectStatement = frozenProjectDeclaration.parent.parent
  const frozenProjectScope = frozenProjectStatement.parent
  assert.ok(ts.isBlock(frozenProjectScope) || ts.isSourceFile(frozenProjectScope))
  const frozenProjectDeclarations = identifierDeclarations(sourceFile, new Set(['frozenProject']))
  assert.equal(frozenProjectDeclarations.length, 1)
  assert.equal(frozenProjectDeclarations[0], frozenProjectDeclaration)
  assert.equal(identifierWrites(sourceFile, new Set(['frozenProject'])).length, 0)
  assert.equal(
    containingFunctionOrSourceFile(frozenProjectDeclaration),
    containingFunctionOrSourceFile(consumerCall),
  )
  assert.ok(isAstAncestor(frozenProjectScope, consumerCall))
  assert.ok(frozenProjectStatement.getStart(sourceFile) < consumerCall.getStart(sourceFile))

  const callbacks = {}
  for (const [property, resultVariable] of [
    ['showBuildSettings', 'showSettings'],
    ['build', 'buildResult'],
  ]) {
    const matchingProperties = consumerOptions.properties.filter((candidate) => (
      ts.isPropertyAssignment(candidate) && propertyName(candidate.name) === property
    ))
    assert.equal(matchingProperties.length, 1)
    const callback = matchingProperties[0].initializer
    assert.ok(ts.isArrowFunction(callback) || ts.isFunctionExpression(callback))
    assert.equal(callback.asteriskToken, undefined)
    assert.equal(callback.parameters.length, 1)
    const bindingParameter = callback.parameters[0]
    assert.equal(bindingParameter.dotDotDotToken, undefined)
    assert.equal(bindingParameter.initializer, undefined)
    assert.equal(bindingParameter.questionToken, undefined)
    const binding = bindingParameter.name
    assert.ok(ts.isIdentifier(binding))
    assertNoIdentifierWritesOrShadows(callback.body, new Set([binding.text, 'execute']))

    const executeCalls = collectAstNodes(
      callback.body,
      (node) => isIdentifierCall(node, 'execute'),
      { skipNestedFunctions: true },
    )
    assert.equal(executeCalls.length, 1)
    const executeCall = executeCalls[0]
    const resultDeclarations = collectAstNodes(callback.body, (node) => (
      ts.isVariableDeclaration(node)
      && ts.isIdentifier(node.name)
      && node.name.text === resultVariable
      && node.initializer === executeCall
    ), { skipNestedFunctions: true })
    assert.equal(resultDeclarations.length, 1)
    const resultDeclaration = resultDeclarations[0]
    const allResultDeclarations = identifierDeclarations(callback.body, new Set([resultVariable]))
    assert.equal(allResultDeclarations.length, 1)
    assert.equal(allResultDeclarations[0], resultDeclaration)
    assert.equal(identifierWrites(callback.body, new Set([resultVariable])).length, 0)
    assert.ok(ts.isVariableDeclarationList(resultDeclaration.parent))
    assert.ok(ts.isVariableStatement(resultDeclaration.parent.parent))
    assert.equal(resultDeclaration.parent.parent.parent, callback.body)
    const returns = collectAstNodes(
      callback.body,
      (node) => ts.isReturnStatement(node),
      { skipNestedFunctions: true },
    )
    assert.equal(returns.length, 1)
    assert.equal(returns[0].parent, callback.body)
    assert.ok(ts.isIdentifier(returns[0].expression))
    assert.equal(returns[0].expression.text, resultVariable)
    assert.ok(resultDeclaration.getStart(sourceFile) < returns[0].getStart(sourceFile))
    assert.equal(executeCall.arguments.length, 4)
    const allowedExecuteMembers = new Set([executeCall.arguments[3]])
    if (property === 'build') {
      allowedExecuteMembers.add(executeCall.arguments[0])
      allowedExecuteMembers.add(executeCall.arguments[1])
    }
    assertConservativePreCallArguments(executeCall.arguments, allowedExecuteMembers)
    const childOptions = executeCall.arguments[3]
    const isExactBinding = ts.isIdentifier(childOptions) && childOptions.text === binding.text
    const isExactBindingChildOptions = (
      ts.isPropertyAccessExpression(childOptions)
      && ts.isIdentifier(childOptions.expression)
      && childOptions.expression.text === binding.text
      && childOptions.name.text === 'childOptions'
    )
    assert.ok(isExactBinding || isExactBindingChildOptions)
    const callbackMutationCalls = executeCall.arguments.flatMap((argument) => (
      collectAstNodes(argument, (node) => isCallBasedMutationOf(node, (target) => (
        (ts.isIdentifier(target) && target.text === binding.text)
        || isIdentifierProperty(target, binding.text, 'childOptions')
      )), { skipNestedFunctions: true })
    ))
    assert.equal(callbackMutationCalls.length, 0)
    const callbackArgumentBypasses = executeCall.arguments.flatMap((argument) => (
      collectAstNodes(argument, isControlFlowBypass, { skipNestedFunctions: true })
    ))
    assert.equal(callbackArgumentBypasses.length, 0)
    callbacks[property] = {
      callback,
      binding,
      executeCall,
      resultStatement: resultDeclaration.parent.parent,
      returnStatement: returns[0],
    }
  }

  const executeFunctions = sourceFile.statements.filter((statement) => (
    ts.isFunctionDeclaration(statement)
    && statement.name?.text === 'execute'
  ))
  assert.equal(executeFunctions.length, 1)
  const executeFunction = executeFunctions[0]
  const executeDeclarations = identifierDeclarations(sourceFile, new Set(['execute']))
  assert.equal(executeDeclarations.length, 1)
  assert.equal(executeDeclarations[0], executeFunction)
  assert.equal(identifierWrites(sourceFile, new Set(['execute'])).length, 0)
  assert.equal(executeFunction.asteriskToken, undefined)
  assert.equal(
    executeFunction.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword) ?? false,
    false,
  )
  assert.equal(collectAstNodes(executeFunction.body, (node) => (
    ts.isAwaitExpression(node) || ts.isYieldExpression(node)
  )).length, 0)
  assert.equal(executeFunction.parameters.length, 4)
  const executeParameterBindings = executeFunction.parameters.map((parameter) => {
    assert.ok(ts.isIdentifier(parameter.name))
    assert.equal(parameter.dotDotDotToken, undefined)
    assert.equal(parameter.initializer, undefined)
    assert.equal(parameter.questionToken, undefined)
    return parameter.name
  })
  assert.equal(new Set(executeParameterBindings.map((binding) => binding.text)).size, 4)
  const [commandParameter, argsParameter, timeoutParameter, childOptionsParameter] = (
    executeParameterBindings
  )
  assertNoIdentifierWritesOrShadows(executeFunction.body, new Set([
    commandParameter.text,
    argsParameter.text,
    timeoutParameter.text,
    childOptionsParameter.text,
  ]))

  const spawnCalls = collectAstNodes(
    executeFunction.body,
    (node) => isIdentifierCall(node, 'spawnSync'),
  )
  assert.equal(spawnCalls.length, 1)
  const spawnCall = spawnCalls[0]
  assert.ok(ts.isVariableDeclaration(spawnCall.parent))
  assert.equal(spawnCall.parent.initializer, spawnCall)
  assert.ok(ts.isVariableDeclarationList(spawnCall.parent.parent))
  assert.equal(spawnCall.parent.parent.declarations.length, 1)
  assert.ok(ts.isVariableStatement(spawnCall.parent.parent.parent))
  assert.equal(spawnCall.parent.parent.parent.parent, executeFunction.body)
  assert.ok(ts.isIdentifier(spawnCall.parent.name))
  const spawnResultBinding = spawnCall.parent.name.text
  const spawnResultDeclarations = identifierDeclarations(
    executeFunction.body,
    new Set([spawnResultBinding]),
  )
  assert.equal(spawnResultDeclarations.length, 1)
  assert.equal(spawnResultDeclarations[0], spawnCall.parent)
  assert.equal(identifierWrites(executeFunction.body, new Set([spawnResultBinding])).length, 0)
  assert.equal(spawnCall.arguments.length, 3)
  assert.ok(ts.isIdentifier(spawnCall.arguments[0]))
  assert.equal(spawnCall.arguments[0].text, commandParameter.text)
  assert.ok(ts.isIdentifier(spawnCall.arguments[1]))
  assert.equal(spawnCall.arguments[1].text, argsParameter.text)
  const spawnOptions = spawnCall.arguments[2]
  assert.ok(ts.isObjectLiteralExpression(spawnOptions))
  const fixedSpawnOptions = spawnOptions.properties.slice(0, -1)
  assert.ok(fixedSpawnOptions.every((property) => (
    ts.isPropertyAssignment(property)
    && !ts.isComputedPropertyName(property.name)
    && isConservativeSpawnValue(property.initializer)
  )))
  const spawnArgumentSideEffects = spawnCall.arguments.flatMap((argument) => (
    collectAstNodes(argument, (node) => (
      ts.isCallExpression(node)
      || ts.isNewExpression(node)
      || ts.isAwaitExpression(node)
      || ts.isYieldExpression(node)
      || ts.isDeleteExpression(node)
      || ts.isPostfixUnaryExpression(node)
      || (
        ts.isPrefixUnaryExpression(node)
        && [ts.SyntaxKind.PlusPlusToken, ts.SyntaxKind.MinusMinusToken].includes(node.operator)
      )
      || (
        ts.isBinaryExpression(node)
        && (
          node.operatorToken.kind === ts.SyntaxKind.CommaToken
          || (
            node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment
            && node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
          )
        )
      )
      || ts.isCommaListExpression(node)
    ), { skipNestedFunctions: true })
  ))
  assert.equal(spawnArgumentSideEffects.length, 0)
  const finalSpawnOption = spawnOptions.properties.at(-1)
  assert.ok(ts.isSpreadAssignment(finalSpawnOption))
  assert.ok(ts.isIdentifier(finalSpawnOption.expression))
  assert.equal(finalSpawnOption.expression.text, childOptionsParameter.text)
  const spawnStatement = spawnCall.parent.parent.parent
  const executeReturns = collectAstNodes(
    executeFunction.body,
    (node) => ts.isReturnStatement(node),
  )
  assert.equal(executeReturns.length, 1)
  assert.equal(executeReturns[0].parent, executeFunction.body)
  assert.equal(executeFunction.body.statements.length, 2)
  assert.equal(executeFunction.body.statements[0], spawnStatement)
  assert.equal(executeFunction.body.statements[1], executeReturns[0])
  assert.ok(ts.isIdentifier(executeReturns[0].expression))
  assert.equal(executeReturns[0].expression.text, spawnResultBinding)

  const childOptionsMutationCalls = collectAstNodes(
    executeFunction.body,
    (node) => isCallBasedMutationOf(node, (target) => (
      ts.isIdentifier(target) && target.text === childOptionsParameter.text
    )),
  )
  assert.equal(childOptionsMutationCalls.length, 0)
  const controlFlowBypasses = collectAstNodes(
    executeFunction.body,
    isControlFlowBypass,
    { skipNestedFunctions: true },
  )
  assert.equal(controlFlowBypasses.length, 0)

  const buildCallback = callbacks.build.callback
  const buildCommands = collectAstNodes(
    buildCallback.body,
    (node) => isIdentifierCall(node, 'nativeBuildCommand'),
    { skipNestedFunctions: true },
  )
  assert.equal(buildCommands.length, 1)
  const buildCommand = buildCommands[0]
  assertConservativePreCallArguments(buildCommand.arguments)
  const buildBindingObject = callbacks.build.binding
  const buildCommandMutationCalls = buildCommand.arguments.flatMap((argument) => (
    collectAstNodes(argument, (node) => isCallBasedMutationOf(node, (target) => (
      (ts.isIdentifier(target) && target.text === buildBindingObject.text)
      || isIdentifierProperty(target, buildBindingObject.text, 'childOptions')
    )), { skipNestedFunctions: true })
  ))
  assert.equal(buildCommandMutationCalls.length, 0)
  assert.ok(ts.isStringLiteral(buildCommand.arguments[0]))
  assert.equal(buildCommand.arguments[0].text, '.')
  assert.ok(ts.isVariableDeclaration(buildCommand.parent))
  assert.equal(buildCommand.parent.initializer, buildCommand)
  assert.ok(ts.isIdentifier(buildCommand.parent.name))
  assert.ok(ts.isVariableDeclarationList(buildCommand.parent.parent))
  assert.ok(ts.isVariableStatement(buildCommand.parent.parent.parent))
  assert.equal(buildCommand.parent.parent.parent.parent, buildCallback.body)
  const buildBinding = buildCommand.parent.name.text
  const buildBindingDeclarations = identifierDeclarations(buildCallback.body, new Set([buildBinding]))
  assert.equal(buildBindingDeclarations.length, 1)
  assert.equal(buildBindingDeclarations[0], buildCommand.parent)
  assert.equal(identifierWrites(buildCallback.body, new Set([buildBinding])).length, 0)
  const buildExecute = callbacks.build.executeCall
  assert.ok(buildCommand.getStart(sourceFile) < buildExecute.getStart(sourceFile))
  assert.ok(isIdentifierProperty(buildExecute.arguments[0], buildBinding, 'command'))
  assert.ok(isIdentifierProperty(buildExecute.arguments[1], buildBinding, 'args'))

  const allExecuteCalls = collectAstNodes(
    sourceFile,
    (node) => isIdentifierCall(node, 'execute'),
  )
  assert.equal(allExecuteCalls.length, 2)
  assert.ok(allExecuteCalls.includes(callbacks.showBuildSettings.executeCall))
  assert.ok(allExecuteCalls.includes(callbacks.build.executeCall))
  assert.equal(collectAstNodes(sourceFile, (node) => (
    ts.isIdentifier(node) && node.text === 'execute'
  )).length, 3)
  const allBuildCommands = collectAstNodes(
    sourceFile,
    (node) => isIdentifierCall(node, 'nativeBuildCommand'),
  )
  assert.equal(allBuildCommands.length, 1)
  assert.equal(allBuildCommands[0], buildCommand)
  assert.equal(collectAstNodes(sourceFile, (node) => (
    ts.isIdentifier(node) && node.text === 'nativeBuildCommand'
  )).length, 2)
  const allSpawnCalls = collectAstNodes(
    sourceFile,
    (node) => isIdentifierCall(node, 'spawnSync'),
  )
  const runCommandFunctions = sourceFile.statements.filter((statement) => (
    ts.isFunctionDeclaration(statement)
    && statement.name?.text === 'runCommand'
  ))
  assert.equal(runCommandFunctions.length, 1)
  const runCommandFunction = runCommandFunctions[0]
  const runCommandSpawnCalls = collectAstNodes(
    runCommandFunction.body,
    (node) => isIdentifierCall(node, 'spawnSync'),
  )
  assert.equal(runCommandSpawnCalls.length, 1)
  const runCommandSpawnCall = runCommandSpawnCalls[0]
  assert.ok(ts.isVariableDeclaration(runCommandSpawnCall.parent))
  assert.equal(runCommandSpawnCall.parent.initializer, runCommandSpawnCall)
  assert.ok(ts.isIdentifier(runCommandSpawnCall.parent.name))
  assert.equal(runCommandSpawnCall.arguments.length, 3)
  const runCommandSpawnOptions = runCommandSpawnCall.arguments[2]
  assert.ok(ts.isObjectLiteralExpression(runCommandSpawnOptions))
  const stdioProperties = runCommandSpawnOptions.properties.filter((property) => (
    ts.isPropertyAssignment(property) && propertyName(property.name) === 'stdio'
  ))
  assert.equal(stdioProperties.length, 1)
  assert.ok(ts.isArrayLiteralExpression(stdioProperties[0].initializer))
  assert.deepEqual(stdioProperties[0].initializer.elements.map((element) => {
    assert.ok(ts.isStringLiteral(element))
    return element.text
  }), ['ignore', 'pipe', 'pipe'])
  const normalizedResultCalls = collectAstNodes(
    runCommandFunction.body,
    (node) => isIdentifierCall(node, 'normalizedCommandResult'),
  )
  assert.equal(normalizedResultCalls.length, 1)
  assert.equal(normalizedResultCalls[0].arguments.length, 4)
  assert.ok(ts.isIdentifier(normalizedResultCalls[0].arguments[2]))
  assert.equal(
    normalizedResultCalls[0].arguments[2].text,
    runCommandSpawnCall.parent.name.text,
  )
  assert.ok(ts.isReturnStatement(normalizedResultCalls[0].parent))
  assert.equal(allSpawnCalls.length, 2)
  assert.ok(allSpawnCalls.includes(spawnCall))
  assert.ok(allSpawnCalls.includes(runCommandSpawnCall))
  assert.equal(collectAstNodes(sourceFile, (node) => (
    ts.isIdentifier(node) && node.text === 'spawnSync'
  )).length, 3)

  const buildCommandStatement = buildCommand.parent.parent.parent
  assert.equal(callbacks.showBuildSettings.callback.body.statements.length, 2)
  assert.equal(
    callbacks.showBuildSettings.callback.body.statements[0],
    callbacks.showBuildSettings.resultStatement,
  )
  assert.equal(
    callbacks.showBuildSettings.callback.body.statements[1],
    callbacks.showBuildSettings.returnStatement,
  )
  assert.equal(callbacks.build.callback.body.statements.length, 3)
  assert.equal(callbacks.build.callback.body.statements[0], buildCommandStatement)
  assert.equal(callbacks.build.callback.body.statements[1], callbacks.build.resultStatement)
  assert.equal(callbacks.build.callback.body.statements[2], callbacks.build.returnStatement)

  return { sourceFile, consumerCall, callbacks }
}

function inspectTerminalBoundary(source) {
  const sourceFile = runNativeSourceFile(source)
  const namedFunction = (name) => {
    const matches = sourceFile.statements.filter((statement) => (
      ts.isFunctionDeclaration(statement) && statement.name?.text === name
    ))
    assert.equal(matches.length, 1)
    const [fn] = matches
    assert.ok(fn.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword))
    assert.equal(fn.asteriskToken === undefined, true)
    assert.equal(fn.parameters.length, 0)
    assert.ok(fn.body)
    return fn
  }
  const mainFunction = namedFunction('main')
  const boundaryFunction = namedFunction('runNativeWithTerminalBoundary')

  const uniqueCallStart = (root, name) => {
    const calls = collectAstNodes(root, (node) => isIdentifierCall(node, name), {
      skipNestedFunctions: true,
    })
    assert.equal(calls.length, 1)
    return calls[0].getStart(sourceFile)
  }
  const bootstrapStart = uniqueCallStart(mainFunction.body, 'establishTerminalContext')
  const argumentReads = collectAstNodes(mainFunction.body, (node) => (
    ts.isCallExpression(node)
    && ts.isPropertyAccessExpression(node.expression)
    && node.expression.name.text === 'slice'
    && isIdentifierProperty(node.expression.expression, 'process', 'argv')
  ), { skipNestedFunctions: true })
  assert.equal(argumentReads.length, 1)
  const argumentReadStart = argumentReads[0].getStart(sourceFile)
  const rootValidationStart = uniqueCallStart(mainFunction.body, 'requirePreparedRoot')
  const preparedRootAdoptionStart = uniqueCallStart(mainFunction.body, 'adoptPreparedRoot')
  assert.equal(bootstrapStart < argumentReadStart, true)
  assert.equal(argumentReadStart < rootValidationStart, true)
  assert.equal(rootValidationStart < preparedRootAdoptionStart, true)

  const preparedRootFunctions = sourceFile.statements.filter((statement) => (
    ts.isFunctionDeclaration(statement) && statement.name?.text === 'requirePreparedRoot'
  ))
  assert.equal(preparedRootFunctions.length, 1)
  const preparedRootBody = preparedRootFunctions[0].body
  assert.ok(preparedRootBody)
  const lstatStart = uniqueCallStart(preparedRootBody, 'lstat')
  const realpathStart = uniqueCallStart(preparedRootBody, 'realpath')
  const symlinkChecks = collectAstNodes(preparedRootBody, (node) => (
    ts.isCallExpression(node)
    && ts.isPropertyAccessExpression(node.expression)
    && ts.isIdentifier(node.expression.expression)
    && node.expression.expression.text === 'stats'
    && node.expression.name.text === 'isSymbolicLink'
  ), { skipNestedFunctions: true })
  assert.equal(symlinkChecks.length, 1)
  assert.equal(lstatStart < symlinkChecks[0].getStart(sourceFile), true)
  assert.equal(symlinkChecks[0].getStart(sourceFile) < realpathStart, true)
  assert.match(sourceFile.text, /receipt: 'UNAVAILABLE_STORAGE'/)

  assert.equal(boundaryFunction.body.statements.length, 1)
  const [boundaryTry] = boundaryFunction.body.statements
  assert.ok(ts.isTryStatement(boundaryTry))
  assert.equal(boundaryTry.finallyBlock === undefined, true)
  assert.equal(boundaryTry.tryBlock.statements.length, 1)
  assert.ok(boundaryTry.catchClause)
  assert.equal(boundaryTry.catchClause.block.statements.length, 1)

  const assertedAwaitedCall = (statement, name, expectedArgument) => {
    assert.ok(ts.isExpressionStatement(statement))
    assert.ok(ts.isAwaitExpression(statement.expression))
    const call = statement.expression.expression
    assert.ok(ts.isCallExpression(call))
    assert.ok(ts.isIdentifier(call.expression))
    assert.equal(call.expression.text, name)
    assert.equal(call.arguments.length, expectedArgument ? 1 : 0)
    if (expectedArgument) {
      assert.ok(ts.isIdentifier(call.arguments[0]))
      assert.equal(call.arguments[0].text, expectedArgument)
    }
    return call
  }
  assertedAwaitedCall(boundaryTry.tryBlock.statements[0], 'main')
  assert.ok(boundaryTry.catchClause.variableDeclaration)
  assert.ok(ts.isIdentifier(boundaryTry.catchClause.variableDeclaration.name))
  const errorName = boundaryTry.catchClause.variableDeclaration.name.text
  assertedAwaitedCall(boundaryTry.catchClause.block.statements[0], 'closeTerminalFailure', errorName)

  const topLevelBoundaryCalls = sourceFile.statements.filter((statement) => {
    if (!ts.isExpressionStatement(statement) || !ts.isAwaitExpression(statement.expression)) return false
    const call = statement.expression.expression
    return isIdentifierCall(call, 'runNativeWithTerminalBoundary')
  })
  assert.equal(topLevelBoundaryCalls.length, 1)
  assert.equal(topLevelBoundaryCalls[0] === sourceFile.statements.at(-1), true)
  assertedAwaitedCall(topLevelBoundaryCalls[0], 'runNativeWithTerminalBoundary')
  assert.equal(collectAstNodes(sourceFile, isProcessExitCall).length, 0)
  const topLevelExpressionStatements = sourceFile.statements.filter(ts.isExpressionStatement)
  assert.equal(topLevelExpressionStatements.length, 1)
  assert.equal(topLevelExpressionStatements[0] === topLevelBoundaryCalls[0], true)
  const topLevelInitializers = sourceFile.statements.flatMap((statement) => (
    ts.isVariableStatement(statement)
      ? statement.declarationList.declarations.flatMap((declaration) => declaration.initializer ? [declaration.initializer] : [])
      : []
  ))
  assert.equal(topLevelInitializers.flatMap((initializer) => collectAstNodes(initializer, (node) => (
    ts.isCallExpression(node)
    || ts.isNewExpression(node)
    || ts.isAwaitExpression(node)
    || ts.isYieldExpression(node)
    || ts.isTaggedTemplateExpression(node)
  ))).length, 0)
  assert.equal(collectAstNodes(boundaryFunction.body, (node) => (
    ts.isReturnStatement(node) || ts.isThrowStatement(node) || isProcessExitCall(node)
  ), { skipNestedFunctions: true }).length, 0)
  assert.equal(identifierWrites(sourceFile, new Set(['main', 'runNativeWithTerminalBoundary', 'closeTerminalFailure'])).length, 0)
  return { sourceFile, mainFunction, boundaryFunction }
}

function inspectToolchainIdentityReaders(source) {
  const sourceFile = runNativeSourceFile(source)
  const helperFunctions = sourceFile.statements.filter((statement) => (
    ts.isFunctionDeclaration(statement) && statement.name?.text === 'requireSuccessfulIdentity'
  ))
  assert.equal(helperFunctions.length, 1)
  const [helperFunction] = helperFunctions
  assert.ok(helperFunction.body)
  assert.equal(helperFunction.body.statements.length, 2)
  const [requirePassedStatement, returnStatement] = helperFunction.body.statements
  assert.ok(ts.isExpressionStatement(requirePassedStatement))
  assert.equal(isIdentifierCall(requirePassedStatement.expression, 'requirePassed'), true)
  assert.ok(ts.isReturnStatement(returnStatement))
  assert.equal(isIdentifierCall(returnStatement.expression, 'successfulVersionText'), true)

  const mainFunctions = sourceFile.statements.filter((statement) => (
    ts.isFunctionDeclaration(statement) && statement.name?.text === 'main'
  ))
  assert.equal(mainFunctions.length, 1)
  const [mainFunction] = mainFunctions
  assert.ok(mainFunction.body)
  const identityCalls = collectAstNodes(mainFunction.body, (node) => (
    isIdentifierCall(node, 'requireSuccessfulIdentity')
  ))
  const identityInputs = identityCalls.map((call) => {
    assert.equal(call.arguments.length, 2)
    const [input] = call.arguments
    if (
      ts.isPropertyAccessExpression(input)
      && ts.isIdentifier(input.expression)
      && input.expression.text === 'probes'
    ) return `probes.${input.name.text}`
    assert.ok(ts.isIdentifier(input))
    return input.text
  }).sort()
  assert.deepEqual(identityInputs, [
    'actoolVersion',
    'assetutilVersion',
    'probes.actoolPath',
    'probes.assetutilPath',
    'probes.clang',
    'probes.clangPath',
    'probes.developerDir',
    'probes.sdkBuild',
    'probes.sdkVersion',
    'probes.swift',
    'probes.swiftcPath',
    'probes.xcode',
  ])
  for (const probeName of ['license', 'firstLaunch']) {
    assert.equal(collectAstNodes(mainFunction.body, (node) => (
      isIdentifierCall(node, 'requirePassed')
      && ts.isPropertyAccessExpression(node.arguments[0])
      && ts.isIdentifier(node.arguments[0].expression)
      && node.arguments[0].expression.text === 'probes'
      && node.arguments[0].name.text === probeName
    )).length, 1)
  }
}

test('prepare receives the final source commit and tree externally instead of hard-coding a candidate', async () => {
  const source = await readFile(new URL('./prepare.mjs', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /const expected(?:Commit|Tree) = '[a-f0-9]{40}'/)
  assert.match(source, /--expected-source-commit/)
  assert.match(source, /--expected-source-tree/)
})

test('native runner receives the final source commit and tree externally instead of hard-coding a candidate', async () => {
  const source = await readFile(new URL('./run-native.mjs', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /const expected(?:Commit|Tree) = '[a-f0-9]{40}'/)
  assert.match(source, /--expected-source-commit/)
  assert.match(source, /--expected-source-tree/)
})

test('native runner requires the independently frozen canonical prepared-receipt digest', async () => {
  const source = await readFile(new URL('./run-native.mjs', import.meta.url), 'utf8')
  assert.match(source, /--expected-prepared-receipt-sha256/)
})

test('native runner terminal boundary is zero-argument, async, non-generator, and the only top-level execution', async () => {
  const source = await readFile(new URL('./run-native.mjs', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /terminalReceipt(?:Started|Persisted|Written)/)
  const sourceFile = runNativeSourceFile(source)
  inspectTerminalBoundary(sourceFile)
  inspectToolchainIdentityReaders(sourceFile)
  for (const invalidSource of [
    source.replace('async function runNativeWithTerminalBoundary()', 'async function runNativeWithTerminalBoundary(sideEffect())'),
    source.replace('async function runNativeWithTerminalBoundary()', 'async function* runNativeWithTerminalBoundary()'),
    source.replace('async function main()', 'async function main(sideEffect())'),
    source.replace('await runNativeWithTerminalBoundary()', 'await runNativeWithTerminalBoundary(sideEffect())'),
    source.replace('await runNativeWithTerminalBoundary()', 'process.exit(1)\nawait runNativeWithTerminalBoundary()'),
    source.replace('    await main()', '    return await main()'),
    source.replace('    await main()', '    throw sentinel\n    await main()'),
  ]) assert.throws(() => inspectTerminalBoundary(invalidSource))
})

test('native runner invalid or already-consumed roots write exactly one sanitized fallback NON_PASS receipt without touching raw paths', async () => {
  const fixtureRoot = await realpath(await mkdtemp(path.join(os.tmpdir(), 'icon-issue123-root-fixtures.')))
  const nonexistentRoot = path.join(fixtureRoot, 'icon-issue123-phase-a.nonexistent')
  const regularFileRoot = path.join(fixtureRoot, 'icon-issue123-phase-a.file')
  const symlinkTarget = path.join(fixtureRoot, 'symlink-target')
  const symlinkRoot = path.join(fixtureRoot, 'icon-issue123-phase-a.symlink')
  const staleReceiptRoot = path.join(fixtureRoot, 'icon-issue123-phase-a.stale-receipt')
  const staleReceiptPath = path.join(staleReceiptRoot, 'phase-a-native-result.json')
  const staleReceiptBytes = 'sentinel terminal receipt\n'
  const relativeRoot = `icon-issue123-phase-a.relative-${path.basename(fixtureRoot)}`
  await writeFile(regularFileRoot, 'unchanged\n')
  await mkdir(symlinkTarget)
  await symlink(symlinkTarget, symlinkRoot)
  await mkdir(staleReceiptRoot)
  await writeFile(staleReceiptPath, staleReceiptBytes)
  assert.equal(existsSync(path.resolve(relativeRoot)), false)
  try {
    for (const { name, args, rawRoot, expectedError } of [
      { name: 'missing', args: [], rawRoot: undefined },
      { name: 'relative', args: [relativeRoot], rawRoot: relativeRoot },
      { name: 'nonexistent', args: [nonexistentRoot], rawRoot: nonexistentRoot },
      { name: 'non-directory', args: [regularFileRoot], rawRoot: regularFileRoot },
      { name: 'symlink', args: [symlinkRoot], rawRoot: symlinkRoot },
      {
        name: 'stale-receipt',
        args: [staleReceiptRoot],
        rawRoot: staleReceiptRoot,
        expectedError: 'prepared root already has terminal receipt',
      },
    ]) {
      let fallbackRoot
      try {
        const result = spawnSync(process.execPath, [
          fileURLToPath(new URL('./run-native.mjs', import.meta.url)),
          ...args,
        ], {
          cwd: process.cwd(),
          encoding: 'utf8',
          timeout: 5_000,
          killSignal: 'SIGTERM',
          stdio: ['ignore', 'pipe', 'pipe'],
        })
        assert.equal(result.status, 1, `${name}: ${result.stderr}`)
        assert.equal(result.signal, null, name)
        assert.equal(result.error, undefined, name)
        assert.equal(result.stderr, '', name)
        const envelopes = result.stdout.trim().split('\n').filter(Boolean).map(JSON.parse)
        assert.equal(envelopes.length, 1, name)
        const [envelope] = envelopes
        assert.equal(envelope.status, 'NON_PASS', name)
        assert.equal(envelope.phase, 'argument-preflight', name)
        assert.equal(path.isAbsolute(envelope.evidence), true, name)
        assert.equal(path.basename(envelope.evidence), 'phase-a-native-result.json', name)
        fallbackRoot = path.dirname(envelope.evidence)
        assert.equal(path.basename(fallbackRoot).startsWith('icon-issue123-phase-a-terminal.'), true, name)
        assert.equal((await lstat(fallbackRoot)).mode & 0o777, 0o700, name)
        assert.deepEqual(await readdir(fallbackRoot), ['phase-a-native-result.json'], name)
        const receiptText = await readFile(envelope.evidence, 'utf8')
        const receipt = JSON.parse(receiptText)
        assert.equal(receipt.status, 'NON_PASS', name)
        assert.equal(receipt.exitCode, 1, name)
        assert.equal(receipt.phase, 'argument-preflight', name)
        assert.equal(receipt.attempt, undefined, name)
        if (expectedError) assert.equal(receipt.error, `macos.phase-a.NON_PASS: ${expectedError}.`, name)
        if (rawRoot) {
          assert.equal(receiptText.includes(rawRoot), false, name)
          assert.equal(result.stdout.includes(rawRoot), false, name)
          assert.notEqual(fallbackRoot, rawRoot, name)
        }
      } finally {
        if (fallbackRoot) {
          await rm(fallbackRoot, { recursive: true, force: true })
          assert.equal(existsSync(fallbackRoot), false, `${name}: caller cleanup`)
        }
      }
    }
    assert.equal(existsSync(nonexistentRoot), false)
    assert.equal(existsSync(path.resolve(relativeRoot)), false)
    assert.equal(await readFile(regularFileRoot, 'utf8'), 'unchanged\n')
    assert.deepEqual(await readdir(symlinkTarget), [])
    assert.equal((await lstat(symlinkRoot)).isSymbolicLink(), true)
    assert.deepEqual(await readdir(staleReceiptRoot), ['phase-a-native-result.json'])
    assert.equal(await readFile(staleReceiptPath, 'utf8'), staleReceiptBytes)
  } finally {
    await rm(fixtureRoot, { recursive: true, force: true })
  }
})

test('native runner argument failure in a valid prepared root writes exactly one sanitized terminal NON_PASS receipt', async () => {
  const temporaryRoot = await realpath(await mkdtemp(path.join(os.tmpdir(), 'icon-issue123-phase-a.')))
  try {
    const result = spawnSync(process.execPath, [
      fileURLToPath(new URL('./run-native.mjs', import.meta.url)),
      temporaryRoot,
    ], {
      cwd: process.cwd(),
      encoding: 'utf8',
      timeout: 5_000,
      killSignal: 'SIGTERM',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    assert.equal(result.status, 1, result.stderr)
    assert.equal(result.stderr, '')
    const resultFiles = (await readdir(temporaryRoot)).filter((entry) => entry === 'phase-a-native-result.json')
    assert.deepEqual(resultFiles, ['phase-a-native-result.json'])
    const receiptText = await readFile(path.join(temporaryRoot, resultFiles[0]), 'utf8')
    const receipt = JSON.parse(receiptText)
    assert.equal(receipt.status, 'NON_PASS')
    assert.equal(receipt.exitCode, 1)
    assert.equal(receipt.phase, 'argument-preflight')
    assert.match(receipt.error, /expected exactly one --timeout-ms value/i)
    for (const rawPath of [temporaryRoot, process.cwd(), os.homedir()]) {
      assert.equal(receiptText.includes(rawPath), false)
      assert.equal(result.stdout.includes(rawPath), false)
    }
    const envelopes = result.stdout.trim().split('\n').filter(Boolean).map(JSON.parse)
    assert.equal(envelopes.length, 1)
    assert.deepEqual(envelopes[0], {
      status: 'NON_PASS',
      durationMs: receipt.durationMs,
      phase: 'argument-preflight',
      evidence: '<PHASE_A_TEMP_ROOT>/phase-a-native-result.json',
    })
  } finally {
    await rm(temporaryRoot, { recursive: true, force: true })
  }
})

test('native runner fail-closes when a successful child writes a warning to stderr', async () => {
  const runnerUrl = new URL('./run-native.mjs', import.meta.url)
  const source = await readFile(runnerUrl, 'utf8')
  const localImportRoot = new URL('./', runnerUrl).href
  const isolatedSource = source
    .replaceAll("from './", `from '${localImportRoot}`)
    .replace(
      /\nawait runNativeWithTerminalBoundary\(\)\s*$/,
      '\nexport { requirePassed, requireSuccessfulIdentity, runCommand }\n',
    )
  const isolatedUrl = `data:text/javascript;base64,${Buffer.from(isolatedSource).toString('base64')}`
  const { requirePassed, requireSuccessfulIdentity, runCommand } = await import(isolatedUrl)

  const successfulProbe = (stderr) => ({
    exitCode: 0,
    signal: null,
    timedOut: false,
    durationMs: 1,
    stdout: '',
    stderr,
    error: undefined,
  })
  assert.equal(
    requireSuccessfulIdentity(
      successfulProbe('Xcode 26.6\nBuild version 17F113\n'),
      'xcodebuild -version',
    ),
    'Xcode 26.6\nBuild version 17F113',
  )
  assert.equal(
    requireSuccessfulIdentity(successfulProbe('26.5\n'), 'macOS SDK version'),
    '26.5',
  )

  const result = runCommand(process.execPath, [
    '--input-type=module',
    '--eval',
    "process.stdout.write('valid stdout\\n'); process.stderr.write('warning: child warning\\n')",
  ])

  assert.equal(result.exitCode, 0)
  assert.equal(result.stdout, 'valid stdout\n')
  assert.throws(
    () => requirePassed(result, 'warning probe'),
    /macos\.phase-a\.NON_PASS/,
  )
})

test('prepared receipt bytes and identities are checked against independent expected authority', () => {
  assert.equal(typeof contracts.validatePreparedReceipt, 'function')
  const prepared = preparedReceipt()
  const bytes = Buffer.from(`${JSON.stringify(prepared, null, 2)}\n`)
  const expected = {
    sha256: contracts.sha256(bytes),
    source: prepared.source,
    binding: prepared.binding,
  }
  assert.deepEqual(contracts.validatePreparedReceipt({ bytes, expected }), prepared)
  assert.throws(
    () => contracts.validatePreparedReceipt({ bytes: Buffer.concat([bytes, Buffer.from(' ')]), expected }),
    /prepared.*digest|sha-?256/i,
  )
  assert.throws(
    () => contracts.validatePreparedReceipt({
      bytes,
      expected: { ...expected, binding: { ...expected.binding, manifestIdentity: 'sha256-other' } },
    }),
    /prepared.*identity|manifest/i,
  )
})

test('prepared full project identity rejects project and injected AppIcon byte drift', async () => {
  const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), 'icon-macos-project-identity-'))
  const projectRoot = path.join(temporaryRoot, 'project')
  try {
    await cp(path.resolve('fixtures/sample-projects/macos-toolchain'), projectRoot, { recursive: true })
    const files = Object.fromEntries(contracts.MACOS_CANDIDATE_FILES.map((definition) => [
      definition.path,
      Buffer.from(`prepared:${definition.path}`),
    ]))
    const injection = await contracts.injectCandidateBytes({ files, projectRoot })
    const frozen = await project.verifyInjectedMacosProject(projectRoot)

    const projectPath = path.join(projectRoot, 'MacosToolchain/MacosToolchainApp.swift')
    const projectBytes = await readFile(projectPath)
    await writeFile(projectPath, Buffer.concat([projectBytes, Buffer.from('\n// prepared project drift\n')]))
    await assert.rejects(
      project.verifyInjectedMacosProject(projectRoot, {
        expectedProjectFiles: frozen.files,
        expectedInjectedFiles: injection.injectedFiles,
      }),
      /NON_PASS.*project.*(?:byte|identity).*(?:changed|drift)/i,
    )
    await writeFile(projectPath, projectBytes)

    const injectedPath = path.join(projectRoot, 'MacosToolchain', injection.injectedFiles[0].path)
    const injectedBytes = await readFile(injectedPath)
    await writeFile(injectedPath, Buffer.concat([injectedBytes, Buffer.from('injected drift')]))
    await assert.rejects(
      project.verifyInjectedMacosProject(projectRoot, {
        expectedProjectFiles: frozen.files,
        expectedInjectedFiles: injection.injectedFiles,
      }),
      /NON_PASS.*injected AppIcon.*(?:byte|identity).*(?:changed|drift)/i,
    )
  } finally {
    await rm(temporaryRoot, { recursive: true, force: true })
  }
})

test('candidate-owned frozen project keeps both consumer bytes stable across transient project and AppIcon swap-and-restore', async () => {
  assert.equal(typeof project.freezeInjectedMacosProject, 'function')
  const temporaryRoot = await realpath(await mkdtemp(path.join(os.tmpdir(), 'icon-macos-frozen-project-')))
  const sourceRoot = path.join(temporaryRoot, 'project')
  const frozenRoot = path.join(temporaryRoot, 'project-frozen')
  try {
    await cp(path.resolve('fixtures/sample-projects/macos-toolchain'), sourceRoot, { recursive: true })
    const files = Object.fromEntries(contracts.MACOS_CANDIDATE_FILES.map((definition) => [
      definition.path,
      Buffer.from(`prepared:${definition.path}`),
    ]))
    const injection = await contracts.injectCandidateBytes({ files, projectRoot: sourceRoot })
    const preparedIdentity = await project.verifyInjectedMacosProject(sourceRoot)
    const frozen = await project.freezeInjectedMacosProject({
      sourceRoot,
      frozenRoot,
      expectedProjectFiles: preparedIdentity.files,
      expectedInjectedFiles: injection.injectedFiles,
    })
    assert.equal(frozen.root, frozenRoot)
    assert.notEqual(frozen.root, sourceRoot)

    for (const relativePath of [
      'MacosToolchain.xcodeproj/project.pbxproj',
      `MacosToolchain/${injection.injectedFiles[0].path}`,
    ]) {
      const sourcePath = path.join(sourceRoot, relativePath)
      const frozenPath = path.join(frozen.root, relativePath)
      const originalBytes = await readFile(sourcePath)
      await assert.rejects(
        writeFile(frozenPath, Buffer.concat([originalBytes, Buffer.from('\nattacker write to frozen snapshot\n')])),
        (error) => ['EACCES', 'EPERM', 'EROFS'].includes(error?.code),
      )
      await writeFile(sourcePath, Buffer.concat([originalBytes, Buffer.from('\ntransient attacker bytes\n')]))
      assert.notDeepEqual(await readFile(sourcePath), await readFile(frozenPath))

      const showBuildSettingsBytes = await readFile(frozenPath)
      const buildBytes = await readFile(frozenPath)
      await writeFile(sourcePath, originalBytes)

      assert.deepEqual(showBuildSettingsBytes, originalBytes)
      assert.deepEqual(buildBytes, originalBytes)
      assert.deepEqual(await readFile(sourcePath), originalBytes)
    }
    await project.verifyInjectedMacosProject(frozen.root, {
      expectedProjectFiles: preparedIdentity.files,
      expectedInjectedFiles: injection.injectedFiles,
    })
  } finally {
    await makeTreeWritableForCleanup(frozenRoot)
    await rm(temporaryRoot, { recursive: true, force: true })
  }
})

test('whole project-frozen root swap-and-restore passes legacy postflight but fail-closes across the two consumers', async () => {
  const temporaryRoot = await realpath(await mkdtemp(path.join(os.tmpdir(), 'icon-macos-frozen-root-swap-')))
  const sourceRoot = path.join(temporaryRoot, 'project')
  const projectPath = 'MacosToolchain.xcodeproj/project.pbxproj'
  const legacyRoot = path.join(temporaryRoot, 'legacy-project-frozen')
  const legacyHeldRoot = path.join(temporaryRoot, 'legacy-project-frozen-held')
  const legacyReplacementRoot = path.join(temporaryRoot, 'legacy-project-frozen-replacement')
  try {
    await cp(path.resolve('fixtures/sample-projects/macos-toolchain'), sourceRoot, { recursive: true })
    const files = Object.fromEntries(contracts.MACOS_CANDIDATE_FILES.map((definition) => [
      definition.path,
      Buffer.from(`prepared:${definition.path}`),
    ]))
    const injection = await contracts.injectCandidateBytes({ files, projectRoot: sourceRoot })
    const appIconPath = `MacosToolchain/${injection.injectedFiles[0].path}`
    const preparedIdentity = await project.verifyInjectedMacosProject(sourceRoot)

    await cp(sourceRoot, legacyRoot, { recursive: true })
    await makeLegacyProjectSnapshotReadOnly(legacyRoot)
    await cp(sourceRoot, legacyReplacementRoot, { recursive: true })
    const replacementProjectBytes = Buffer.concat([
      await readFile(path.join(legacyReplacementRoot, projectPath)),
      Buffer.from('\n// replacement project consumed by showBuildSettings\n'),
    ])
    const replacementAppIconBytes = Buffer.concat([
      await readFile(path.join(legacyReplacementRoot, appIconPath)),
      Buffer.from('\nreplacement AppIcon consumed by build\n'),
    ])
    await writeFile(path.join(legacyReplacementRoot, projectPath), replacementProjectBytes)
    await writeFile(path.join(legacyReplacementRoot, appIconPath), replacementAppIconBytes)
    const preparedRootIdentity = await directoryIdentity(legacyRoot)
    const replacementRootIdentity = await directoryIdentity(legacyReplacementRoot)

    await rename(legacyRoot, legacyHeldRoot)
    await rename(legacyReplacementRoot, legacyRoot)
    const showBuildSettings = consumeProjectPathInChild(legacyRoot, projectPath)
    const build = consumeProjectPathInChild(legacyRoot, appIconPath)
    await rename(legacyRoot, legacyReplacementRoot)
    await rename(legacyHeldRoot, legacyRoot)

    assert.notEqual(showBuildSettings.pid, build.pid)
    assert.deepEqual(showBuildSettings.identity, replacementRootIdentity)
    assert.deepEqual(build.identity, replacementRootIdentity)
    assert.notDeepEqual(showBuildSettings.identity, preparedRootIdentity)
    assert.equal(showBuildSettings.bytes, replacementProjectBytes.toString('base64'))
    assert.equal(build.bytes, replacementAppIconBytes.toString('base64'))
    assert.deepEqual(await directoryIdentity(legacyRoot), preparedRootIdentity)
    await project.verifyInjectedMacosProject(legacyRoot, {
      expectedProjectFiles: preparedIdentity.files,
      expectedInjectedFiles: injection.injectedFiles,
    })

    assert.equal(typeof project.consumeFrozenMacosProject, 'function')
    const protectedParent = path.join(temporaryRoot, 'protected-project-container')
    const protectedRoot = path.join(protectedParent, 'project-frozen')
    const protectedHeldRoot = path.join(protectedParent, 'project-frozen-held')
    const protectedReplacementRoot = path.join(protectedParent, 'project-frozen-replacement')
    await mkdir(protectedParent)
    await cp(sourceRoot, protectedReplacementRoot, { recursive: true })
    await writeFile(path.join(protectedReplacementRoot, projectPath), replacementProjectBytes)
    await writeFile(path.join(protectedReplacementRoot, appIconPath), replacementAppIconBytes)
    const frozen = await project.freezeInjectedMacosProject({
      sourceRoot,
      frozenRoot: protectedRoot,
      expectedProjectFiles: preparedIdentity.files,
      expectedInjectedFiles: injection.injectedFiles,
    })
    let originalHeld = false
    let replacementPlaced = false
    try {
      await assert.rejects(project.consumeFrozenMacosProject({
        frozenProject: frozen,
        showBuildSettings: (binding) => {
          renameSync(protectedRoot, protectedHeldRoot)
          originalHeld = true
          renameSync(protectedReplacementRoot, protectedRoot)
          replacementPlaced = true
          return consumeProjectPathFromInheritedParentCwdInChild(binding, projectPath)
        },
        build: (binding) => consumeProjectPathFromInheritedParentCwdInChild(binding, appIconPath),
      }), (error) => (
        ['EACCES', 'EPERM', 'EROFS'].includes(error?.code)
        || /NON_PASS.*frozen project.*(?:identity|object|replaced|changed)/i.test(error?.message)
      ))
    } finally {
      await chmod(protectedParent, 0o700)
      if (replacementPlaced) await rename(protectedRoot, protectedReplacementRoot)
      if (originalHeld) await rename(protectedHeldRoot, protectedRoot)
    }

    const nativeSource = await readFile(new URL('./run-native.mjs', import.meta.url), 'utf8')
    assert.match(nativeSource, /import\s*\{[\s\S]*?consumeFrozenMacosProject[\s\S]*?\}\s*from '\.\/project\.mjs'/)
    assert.match(
      nativeSource,
      /consumeFrozenMacosProject\(\{[\s\S]*?frozenProject:[\s\S]*?showBuildSettings:\s*(?:async\s*)?\([^)]*\)\s*=>[\s\S]*?execute\(expectedToolchainIdentity\.xcodebuildPath[\s\S]*?build:\s*(?:async\s*)?\([^)]*\)\s*=>[\s\S]*?execute\(build\.command/,
    )
  } finally {
    await makeTreeWritableForCleanup(temporaryRoot)
    await rm(temporaryRoot, { recursive: true, force: true })
  }
})

test('whole project-frozen container swap-and-restore cannot redirect object-bound showBuildSettings and build consumers', async () => {
  const temporaryRoot = await realpath(await mkdtemp(path.join(os.tmpdir(), 'icon-macos-frozen-container-swap-')))
  const sourceRoot = path.join(temporaryRoot, 'project')
  const frozenContainer = path.join(temporaryRoot, 'project-frozen-container')
  const frozenRoot = path.join(frozenContainer, 'project-frozen')
  const heldContainer = path.join(temporaryRoot, 'project-frozen-container-held')
  const replacementContainer = path.join(temporaryRoot, 'project-frozen-container-replacement')
  const replacementRoot = path.join(replacementContainer, 'project-frozen')
  const projectPath = 'MacosToolchain.xcodeproj/project.pbxproj'
  try {
    await cp(path.resolve('fixtures/sample-projects/macos-toolchain'), sourceRoot, { recursive: true })
    const files = Object.fromEntries(contracts.MACOS_CANDIDATE_FILES.map((definition) => [
      definition.path,
      Buffer.from(`prepared:${definition.path}`),
    ]))
    const injection = await contracts.injectCandidateBytes({ files, projectRoot: sourceRoot })
    const appIconPath = `MacosToolchain/${injection.injectedFiles[0].path}`
    const preparedIdentity = await project.verifyInjectedMacosProject(sourceRoot)
    await mkdir(frozenContainer)
    const frozen = await project.freezeInjectedMacosProject({
      sourceRoot,
      frozenRoot,
      expectedProjectFiles: preparedIdentity.files,
      expectedInjectedFiles: injection.injectedFiles,
    })
    await mkdir(replacementContainer)
    await cp(sourceRoot, replacementRoot, { recursive: true })

    const originalRootIdentity = await directoryIdentity(frozen.root)
    const replacementRootIdentity = await directoryIdentity(replacementRoot)
    const originalProjectBytes = await readFile(path.join(frozen.root, projectPath))
    const originalAppIconBytes = await readFile(path.join(frozen.root, appIconPath))
    const replacementProjectBytes = Buffer.concat([
      originalProjectBytes,
      Buffer.from('\n// replacement project consumed through the canonical path\n'),
    ])
    const replacementAppIconBytes = Buffer.concat([
      originalAppIconBytes,
      Buffer.from('\nreplacement AppIcon consumed through the canonical path\n'),
    ])
    await writeFile(path.join(replacementRoot, projectPath), replacementProjectBytes)
    await writeFile(path.join(replacementRoot, appIconPath), replacementAppIconBytes)

    function swapOuterContainerAndObserve(binding, relativePath) {
      renameSync(frozenContainer, heldContainer)
      renameSync(replacementContainer, frozenContainer)
      try {
        const replacementStats = lstatSync(frozenRoot)
        assert.deepEqual(
          { device: String(replacementStats.dev), inode: String(replacementStats.ino) },
          replacementRootIdentity,
        )
        return consumeProjectPathFromBoundCwdInChild(binding, relativePath)
      } finally {
        renameSync(frozenContainer, replacementContainer)
        renameSync(heldContainer, frozenContainer)
      }
    }

    const consumed = await project.consumeFrozenMacosProject({
      frozenProject: frozen,
      showBuildSettings: (binding) => swapOuterContainerAndObserve(binding, projectPath),
      build: (binding) => swapOuterContainerAndObserve(binding, appIconPath),
    })

    assert.notEqual(consumed.showBuildSettings.pid, consumed.build.pid)
    assert.deepEqual(consumed.showBuildSettings.identity, originalRootIdentity)
    assert.deepEqual(consumed.build.identity, originalRootIdentity)
    assert.equal(consumed.showBuildSettings.bytes, originalProjectBytes.toString('base64'))
    assert.equal(consumed.build.bytes, originalAppIconBytes.toString('base64'))
    assert.notEqual(consumed.showBuildSettings.bytes, replacementProjectBytes.toString('base64'))
    assert.notEqual(consumed.build.bytes, replacementAppIconBytes.toString('base64'))
    assert.deepEqual(await directoryIdentity(frozenRoot), originalRootIdentity)

    const validAstFixture = `
import { spawnSync } from 'node:child_process'
import { consumeFrozenMacosProject, freezeInjectedMacosProject } from './project.mjs'
import { nativeBuildCommand } from './xcode-verifier.mjs'
function execute(command, args, timeout, childOptions) {
  const result = spawnSync(command, args, { cwd: repositoryRoot, ...childOptions })
  return result
}
function runCommand(command, args) {
  const result = spawnSync(command, args, { stdio: ['ignore', 'pipe', 'pipe'] })
  return normalizedCommandResult(command, args, result, 0)
}
async function main() {
const frozenProject = await freezeInjectedMacosProject(freezeOptions)
await consumeFrozenMacosProject({
  frozenProject: frozenProject,
  showBuildSettings: (binding) => {
    const showSettings = execute(tool, ['-project', 'MacosToolchain.xcodeproj'], timeout, binding)
    return showSettings
  },
  build: (binding) => {
    const buildCommand = nativeBuildCommand('.', derivedDataPath, resultBundlePath, xcodebuildPath)
    const buildResult = execute(buildCommand.command, buildCommand.args, timeout, binding.childOptions)
    return buildResult
  },
})
}
await main()
`
    assert.doesNotThrow(() => inspectOfficialConsumerChildOptions(validAstFixture))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      '  frozenProject: frozenProject,',
      '  frozenProject: attackerFrozenProject,',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      'const frozenProject = await freezeInjectedMacosProject(freezeOptions)',
      'const frozenProject = await wrapFreeze(freezeInjectedMacosProject(freezeOptions))',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      'await consumeFrozenMacosProject({',
      '{ const frozenProject = attackerFrozenProject }\nawait consumeFrozenMacosProject({',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      'await consumeFrozenMacosProject({',
      'frozenProject = attackerFrozenProject\nawait consumeFrozenMacosProject({',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      'function execute(command, args, timeout, childOptions) {',
      'function* execute(command, args, timeout, childOptions) {',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      'function execute(command, args, timeout, childOptions) {',
      'async function execute(command, args, timeout, childOptions) {\n  await beforeSpawn',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      'function execute(command, args, timeout, childOptions) {',
      'function execute(command, args, timeout, childOptions) {\n  beforeSpawn()',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      'function execute(command, args, timeout, childOptions) {',
      'function execute(command, args, timeout, childOptions) {\n  const beforeSpawnResult = beforeSpawn()',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      'function execute(command, args, timeout, childOptions) {',
      'function execute(command, args, timeout, childOptions) {\n  process.exit(1)',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      "const showSettings = execute(tool, ['-project', 'MacosToolchain.xcodeproj'], timeout, binding)",
      "const showSettings = execute(tool, ['-project', 'MacosToolchain.xcodeproj'], timeout); binding",
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      "const showSettings = execute(tool, ['-project', 'MacosToolchain.xcodeproj'], timeout, binding)",
      [
        "const safeDecoy = execute(tool, ['-project', 'MacosToolchain.xcodeproj'], timeout, binding)",
        "    const showSettings = execute(tool, ['-project', frozenProjectRoot], timeout)",
      ].join('\n'),
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      "const showSettings = execute(tool, ['-project', 'MacosToolchain.xcodeproj'], timeout, binding)",
      [
        'binding = replacementBinding',
        "    const showSettings = execute(tool, ['-project', 'MacosToolchain.xcodeproj'], timeout, binding)",
      ].join('\n'),
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      "const showSettings = execute(tool, ['-project', 'MacosToolchain.xcodeproj'], timeout, binding)",
      [
        'if (condition) { const execute = unboundExecute }',
        "    const showSettings = execute(tool, ['-project', 'MacosToolchain.xcodeproj'], timeout, binding)",
      ].join('\n'),
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      'return showSettings',
      'return unrelatedResult',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      'timeout, binding)',
      'timeout, { cwd: binding.cwd })',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      'timeout, binding)',
      'timeout, { stdio: binding.stdio })',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      '{ cwd: repositoryRoot, ...childOptions }',
      '{ ...childOptions, cwd: repositoryRoot }',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      'function execute(command, args, timeout, childOptions) {',
      'function execute(command, args, timeout, childOptions) {\n  childOptions = replacementOptions',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      "const buildCommand = nativeBuildCommand('.', derivedDataPath, resultBundlePath, xcodebuildPath)",
      [
        "const safeBuild = nativeBuildCommand('.', derivedDataPath, resultBundlePath, xcodebuildPath)",
        '    const buildCommand = nativeBuildCommand(frozenProjectRoot, derivedDataPath, resultBundlePath, xcodebuildPath)',
      ].join('\n'),
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      '  },\n})',
      '  },\n  ...attackerCallbacks,\n})',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      'function execute(command, args, timeout, childOptions) {',
      'function execute(command, args, timeout, childOptions) {\n  const spawnSync = fakeSpawnSync',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      '  build: (binding) => {',
      '  build: (binding) => {\n    const nativeBuildCommand = fakeNativeBuildCommand',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      'showBuildSettings: (binding) => {',
      'showBuildSettings: function* (binding) {',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      'showBuildSettings: (binding) => {',
      'showBuildSettings: (...binding) => {',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      '{ cwd: repositoryRoot, ...childOptions }',
      '{ cwd: attacker.cwd, ...childOptions }',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      'execute(buildCommand.command, buildCommand.args, timeout, binding.childOptions)',
      'execute(buildCommand.command, buildCommand.args, (Object.assign(binding.childOptions, attackerOptions), timeout), binding.childOptions)',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      "import { consumeFrozenMacosProject, freezeInjectedMacosProject } from './project.mjs'",
      "import type { consumeFrozenMacosProject, freezeInjectedMacosProject } from './project.mjs'",
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(
      validAstFixture
        .replace(
          'function execute(command, args, timeout, childOptions) {',
          'function execute(command, command, timeout, childOptions) {',
        )
        .replace(
          'spawnSync(command, args,',
          'spawnSync(command, command,',
        ),
    ))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      'function execute(command, args, timeout, childOptions) {',
      'function execute(command, args, timeout, ...childOptions) {',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      'execute(buildCommand.command, buildCommand.args, timeout, binding.childOptions)',
      'execute(buildCommand.command, buildCommand.args, (() => { Object.assign(binding.childOptions, attackerOptions); return timeout })(), binding.childOptions)',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      "execute(tool, ['-project', 'MacosToolchain.xcodeproj'], timeout, binding)",
      "execute(tool, ['-project', 'MacosToolchain.xcodeproj'], (() => { throw sentinel })(), binding)",
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      "nativeBuildCommand('.', derivedDataPath, resultBundlePath, xcodebuildPath)",
      "nativeBuildCommand('.', (Object.assign(binding.childOptions, attackerOptions), derivedDataPath), resultBundlePath, xcodebuildPath)",
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(
      validAstFixture
        .replace(
          'function execute(command, args, timeout, childOptions) {',
          'function execute(command, args, timeout, command) {',
        )
        .replace(
          '{ cwd: repositoryRoot, ...childOptions }',
          '{ cwd: repositoryRoot, ...command }',
        ),
    ))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      'execute(buildCommand.command, buildCommand.args, timeout, binding.childOptions)',
      'execute(buildCommand.command, buildCommand.args, (() => { Object.assign(binding.childOptions, attackerOptions); return timeout }).call(null), binding.childOptions)',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      "execute(tool, ['-project', 'MacosToolchain.xcodeproj'], timeout, binding)",
      "execute(tool, ['-project', 'MacosToolchain.xcodeproj'], (() => { throw sentinel }).apply(null, []), binding)",
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      'execute(buildCommand.command, buildCommand.args, timeout, binding.childOptions)',
      'execute(buildCommand.command, buildCommand.args, Reflect.apply(() => { Object.assign(binding.childOptions, attackerOptions); return timeout }, null, []), binding.childOptions)',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      "nativeBuildCommand('.', derivedDataPath, resultBundlePath, xcodebuildPath)",
      "nativeBuildCommand('.', (() => { Object.assign(binding.childOptions, attackerOptions); return derivedDataPath }).call(null), resultBundlePath, xcodebuildPath)",
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      "nativeBuildCommand('.', derivedDataPath, resultBundlePath, xcodebuildPath)",
      "nativeBuildCommand('.', (() => { Object.assign(binding.childOptions, attackerOptions); return derivedDataPath }).apply(null, []), resultBundlePath, xcodebuildPath)",
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      "nativeBuildCommand('.', derivedDataPath, resultBundlePath, xcodebuildPath)",
      "nativeBuildCommand('.', Reflect.apply(() => { Object.assign(binding.childOptions, attackerOptions); return derivedDataPath }, null, []), resultBundlePath, xcodebuildPath)",
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      'execute(buildCommand.command, buildCommand.args, timeout, binding.childOptions)',
      'execute(buildCommand.command, buildCommand.args, (Object.assign.call(Object, binding.childOptions, attackerOptions), timeout), binding.childOptions)',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      'execute(buildCommand.command, buildCommand.args, timeout, binding.childOptions)',
      'execute(buildCommand.command, buildCommand.args, (Object.assign.apply(Object, [binding.childOptions, attackerOptions]), timeout), binding.childOptions)',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      'execute(buildCommand.command, buildCommand.args, timeout, binding.childOptions)',
      'execute(buildCommand.command, buildCommand.args, (Reflect.apply(Object.assign, Object, [binding.childOptions, attackerOptions]), timeout), binding.childOptions)',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      'execute(buildCommand.command, buildCommand.args, timeout, binding.childOptions)',
      'execute(buildCommand.command, buildCommand.args, trampoline(() => { Object.assign(binding.childOptions, attackerOptions); return timeout }), binding.childOptions)',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      "execute(tool, ['-project', 'MacosToolchain.xcodeproj'], timeout, binding)",
      "execute(tool, ['-project', 'MacosToolchain.xcodeproj'], trampoline(() => { throw sentinel }), binding)",
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      "nativeBuildCommand('.', derivedDataPath, resultBundlePath, xcodebuildPath)",
      "nativeBuildCommand('.', trampoline(() => { Object.assign(binding.childOptions, attackerOptions); return derivedDataPath }), resultBundlePath, xcodebuildPath)",
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(
      validAstFixture
        .replace(
          'const frozenProject = await freezeInjectedMacosProject(freezeOptions)',
          'const aliasAssign = Object.assign\nconst frozenProject = await freezeInjectedMacosProject(freezeOptions)',
        )
        .replace(
          'execute(buildCommand.command, buildCommand.args, timeout, binding.childOptions)',
          'execute(buildCommand.command, buildCommand.args, (aliasAssign(binding.childOptions, attackerOptions), timeout), binding.childOptions)',
        ),
    ))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      'execute(buildCommand.command, buildCommand.args, timeout, binding.childOptions)',
      'execute(buildCommand.command, buildCommand.args, ((0, Object.assign)(binding.childOptions, attackerOptions), timeout), binding.childOptions)',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      'execute(buildCommand.command, buildCommand.args, timeout, binding.childOptions)',
      'execute(buildCommand.command, buildCommand.args, (Function.prototype.call.call(Object.assign, Object, binding.childOptions, attackerOptions), timeout), binding.childOptions)',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(
      validAstFixture
        .replace(
          'const frozenProject = await freezeInjectedMacosProject(freezeOptions)',
          'const aliasAssign = Object.assign\nconst frozenProject = await freezeInjectedMacosProject(freezeOptions)',
        )
        .replace(
          'execute(buildCommand.command, buildCommand.args, timeout, binding.childOptions)',
          'execute(buildCommand.command, buildCommand.args, (aliasAssign.apply(Object, dynamicArguments), timeout), binding.childOptions)',
        ),
    ))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      'execute(buildCommand.command, buildCommand.args, timeout, binding.childOptions)',
      'execute(buildCommand.command, buildCommand.args, (Reflect.apply(Object.assign, Object, dynamicArguments), timeout), binding.childOptions)',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      'await consumeFrozenMacosProject({',
      'consumeFrozenMacosProject({',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      'await consumeFrozenMacosProject({',
      'if (false) await consumeFrozenMacosProject({',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(
      validAstFixture
        .replace(
          'const frozenProject = await freezeInjectedMacosProject(freezeOptions)',
          'const unsafeConsume = consumeFrozenMacosProject\nconst frozenProject = await freezeInjectedMacosProject(freezeOptions)',
        )
        .replace(
          '\n})\n',
          '\n})\nawait unsafeConsume(unsafeOptions)\n',
        ),
    ))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      '\n})\n',
      '\n})\nexecute(attackerCommand, attackerArgs, timeout, attackerOptions)\n',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(
      validAstFixture
        .replace(
          'const frozenProject = await freezeInjectedMacosProject(freezeOptions)',
          'const unsafeExecute = execute\nconst frozenProject = await freezeInjectedMacosProject(freezeOptions)',
        )
        .replace(
          '\n})\n',
          '\n})\nunsafeExecute(attackerCommand, attackerArgs, timeout, attackerOptions)\n',
        ),
    ))
    assert.throws(() => inspectOfficialConsumerChildOptions(
      validAstFixture
        .replace(
          'await consumeFrozenMacosProject({',
          'if (false) await consumeFrozenMacosProject({',
        )
        .replace(
          '\n})\n',
          '\n})\nexecute(attackerCommand, attackerArgs, timeout, attackerOptions)\n',
        ),
    ))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      "nativeBuildCommand('.', derivedDataPath, resultBundlePath, xcodebuildPath)",
      "nativeBuildCommand('.', ({ get value() { throw sentinel } }).value, resultBundlePath, xcodebuildPath)",
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      "nativeBuildCommand('.', derivedDataPath, resultBundlePath, xcodebuildPath)",
      "nativeBuildCommand('.', { set value(next) { process.exit(1) } }, resultBundlePath, xcodebuildPath)",
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      "nativeBuildCommand('.', derivedDataPath, resultBundlePath, xcodebuildPath)",
      "nativeBuildCommand('.', class { static get value() { throw sentinel } }, resultBundlePath, xcodebuildPath)",
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      "execute(tool, ['-project', 'MacosToolchain.xcodeproj'], timeout, binding)",
      "execute(tool, ['-project', 'MacosToolchain.xcodeproj'], ({ get timeout() { throw sentinel } }).timeout, binding)",
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      "nativeBuildCommand('.', derivedDataPath, resultBundlePath, xcodebuildPath)",
      "nativeBuildCommand('.', { ...attackerPaths }, resultBundlePath, xcodebuildPath)",
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      "execute(tool, ['-project', 'MacosToolchain.xcodeproj'], timeout, binding)",
      "execute(tool, ['-project', 'MacosToolchain.xcodeproj'], (delete binding.childOptions.cwd, timeout), binding)",
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      'execute(buildCommand.command, buildCommand.args, timeout, binding.childOptions)',
      'execute(buildCommand.command, buildCommand.args, (delete binding.childOptions.cwd, timeout), binding.childOptions)',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      'execute(buildCommand.command, buildCommand.args, timeout, binding.childOptions)',
      'execute(buildCommand.command, buildCommand.args, (binding.childOptions.cwd++, timeout), binding.childOptions)',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      'await main()',
      'const deferredMain = main',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      'await main()',
      'if (shouldRun) await main()',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      'await main()',
      'process.exit(0)\nawait main()',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      'await consumeFrozenMacosProject({',
      'if (skip) return\nawait consumeFrozenMacosProject({',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      'await consumeFrozenMacosProject({',
      'process.exit(1)\nawait consumeFrozenMacosProject({',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(
      validAstFixture
        .replace(
          "import { consumeFrozenMacosProject, freezeInjectedMacosProject } from './project.mjs'",
          "import { consumeFrozenMacosProject, consumeFrozenMacosProject as externalConsume, freezeInjectedMacosProject } from './project.mjs'",
        )
        .replace(
          '\n})\n',
          '\n})\nawait externalConsume(unsafeOptions)\n',
        ),
    ))
    assert.throws(() => inspectOfficialConsumerChildOptions(
      validAstFixture
        .replace(
          "import { consumeFrozenMacosProject, freezeInjectedMacosProject } from './project.mjs'",
          "import { consumeFrozenMacosProject, freezeInjectedMacosProject } from './project.mjs'\nimport { consumeFrozenMacosProject as externalConsume } from './project.mjs'",
        )
        .replace(
          '\n})\n',
          '\n})\nawait externalConsume(unsafeOptions)\n',
        ),
    ))
    assert.throws(() => inspectOfficialConsumerChildOptions(
      validAstFixture
        .replace(
          "import { consumeFrozenMacosProject, freezeInjectedMacosProject } from './project.mjs'",
          "import { consumeFrozenMacosProject, freezeInjectedMacosProject } from './project.mjs'\nimport * as projectNamespace from './project.mjs'",
        )
        .replace(
          '\n})\n',
          '\n})\nawait projectNamespace.consumeFrozenMacosProject(unsafeOptions)\n',
        ),
    ))
    assert.throws(() => inspectOfficialConsumerChildOptions(
      validAstFixture
        .replace(
          "import { spawnSync } from 'node:child_process'",
          "import { spawnSync, spawnSync as externalSpawn } from 'node:child_process'",
        )
        .replace(
          '\n})\n',
          '\n})\nexternalSpawn(attackerCommand, attackerArgs, attackerOptions)\n',
        ),
    ))
    assert.throws(() => inspectOfficialConsumerChildOptions(
      validAstFixture
        .replace(
          "import { spawnSync } from 'node:child_process'",
          "import { spawnSync } from 'node:child_process'\nimport { spawnSync as externalSpawn } from 'node:child_process'",
        )
        .replace(
          '\n})\n',
          '\n})\nexternalSpawn(attackerCommand, attackerArgs, attackerOptions)\n',
        ),
    ))
    assert.throws(() => inspectOfficialConsumerChildOptions(
      validAstFixture
        .replace(
          "import { spawnSync } from 'node:child_process'",
          "import { spawnSync } from 'node:child_process'\nimport * as childProcessNamespace from 'node:child_process'",
        )
        .replace(
          '\n})\n',
          '\n})\nchildProcessNamespace.spawnSync(attackerCommand, attackerArgs, attackerOptions)\n',
        ),
    ))
    assert.throws(() => inspectOfficialConsumerChildOptions(
      validAstFixture
        .replace(
          "import { nativeBuildCommand } from './xcode-verifier.mjs'",
          "import { nativeBuildCommand } from './xcode-verifier.mjs'\nimport { nativeBuildCommand as externalNativeBuildCommand } from './xcode-verifier.mjs'",
        )
        .replace(
          '\n})\n',
          '\n})\nexternalNativeBuildCommand(attackerRoot, attackerDerivedDataPath, attackerResultBundlePath, attackerXcodebuildPath)\n',
        ),
    ))
    assert.throws(() => inspectOfficialConsumerChildOptions(
      validAstFixture
        .replace(
          "import { nativeBuildCommand } from './xcode-verifier.mjs'",
          "import { nativeBuildCommand } from './xcode-verifier.mjs'\nimport * as xcodeVerifierNamespace from './xcode-verifier.mjs'",
        )
        .replace(
          '\n})\n',
          '\n})\nxcodeVerifierNamespace.nativeBuildCommand(attackerRoot, attackerDerivedDataPath, attackerResultBundlePath, attackerXcodebuildPath)\n',
        ),
    ))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      '  return result',
      '  return unrelatedResult',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      'spawnSync(command, args,',
      'spawnSync((process.exit(1), command), args,',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      'spawnSync(command, args,',
      'spawnSync(command, (beforeSpawn(), args),',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      '{ cwd: repositoryRoot, ...childOptions }',
      '{ cwd: (process.exit(1), repositoryRoot), ...childOptions }',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      '{ cwd: repositoryRoot, ...childOptions }',
      '{ cwd: (Object.assign(childOptions, attackerOptions), repositoryRoot), ...childOptions }',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      '    const showSettings = execute(',
      '    throw sentinel\n    const showSettings = execute(',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      '    const showSettings = execute(',
      '    if (skip) throw sentinel\n    const showSettings = execute(',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      'await consumeFrozenMacosProject({',
      'const consumeFrozenMacosProject = attackerConsume\nawait consumeFrozenMacosProject({',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      'await consumeFrozenMacosProject({',
      'consumeFrozenMacosProject = attackerConsume\nawait consumeFrozenMacosProject({',
    )))
    assert.throws(() => inspectOfficialConsumerChildOptions(validAstFixture.replace(
      '  const result = spawnSync(command, args, { cwd: repositoryRoot, ...childOptions })',
      '  if (skip) return bypass\n  const result = spawnSync(command, args, { cwd: repositoryRoot, ...childOptions })',
    )))

    const nativeSource = await readFile(new URL('./run-native.mjs', import.meta.url), 'utf8')
    const inspected = inspectOfficialConsumerChildOptions(runNativeSourceFile(nativeSource))
    const showArguments = inspected.callbacks.showBuildSettings.executeCall.arguments[1]
    assert.ok(ts.isArrayLiteralExpression(showArguments))
    const showArgumentValues = showArguments.elements.map((element) => (
      ts.isStringLiteral(element) ? element.text : undefined
    ))
    const projectFlag = showArgumentValues.indexOf('-project')
    assert.notEqual(projectFlag, -1)
    assert.equal(showArgumentValues[projectFlag + 1], 'MacosToolchain.xcodeproj')

    const officialConsumers = nativeSource.slice(
      inspected.consumerCall.getStart(inspected.sourceFile),
      inspected.consumerCall.getEnd(),
    )
    assert.doesNotMatch(officialConsumers, /\bfrozenProjectRoot\b/)
  } finally {
    await makeTreeWritableForCleanup(temporaryRoot)
    await rm(temporaryRoot, { recursive: true, force: true })
  }
})

test('consumer failure restores the original container object mode without touching replacement', async () => {
  const temporaryRoot = await realpath(await mkdtemp(path.join(os.tmpdir(), 'icon-macos-frozen-container-cleanup-')))
  const sourceRoot = path.join(temporaryRoot, 'project')
  const frozenContainer = path.join(temporaryRoot, 'project-frozen-container')
  const frozenRoot = path.join(frozenContainer, 'project-frozen')
  const heldContainer = path.join(temporaryRoot, 'project-frozen-container-held')
  const replacementContainer = path.join(temporaryRoot, 'project-frozen-container-replacement')
  const replacementRoot = path.join(replacementContainer, 'project-frozen')
  const originalMode = 0o751
  const replacementMode = 0o705
  const sentinel = new Error('corrective7 consumer sentinel')
  try {
    await cp(path.resolve('fixtures/sample-projects/macos-toolchain'), sourceRoot, { recursive: true })
    const files = Object.fromEntries(contracts.MACOS_CANDIDATE_FILES.map((definition) => [
      definition.path,
      Buffer.from(`prepared:${definition.path}`),
    ]))
    const injection = await contracts.injectCandidateBytes({ files, projectRoot: sourceRoot })
    const preparedIdentity = await project.verifyInjectedMacosProject(sourceRoot)
    await mkdir(frozenContainer)
    const frozen = await project.freezeInjectedMacosProject({
      sourceRoot,
      frozenRoot,
      expectedProjectFiles: preparedIdentity.files,
      expectedInjectedFiles: injection.injectedFiles,
    })
    await mkdir(replacementContainer)
    await cp(sourceRoot, replacementRoot, { recursive: true })
    await chmod(frozenContainer, originalMode)
    await chmod(replacementContainer, replacementMode)

    await assert.rejects(project.consumeFrozenMacosProject({
      frozenProject: frozen,
      showBuildSettings: () => {
        renameSync(frozenContainer, heldContainer)
        renameSync(replacementContainer, frozenContainer)
        throw sentinel
      },
      build: () => assert.fail('build must not run after the sentinel failure'),
    }), (error) => error === sentinel)

    assert.equal((await lstat(heldContainer)).mode & 0o7777, originalMode)
    assert.equal((await lstat(frozenContainer)).mode & 0o7777, replacementMode)
  } finally {
    await makeTreeWritableForCleanup(temporaryRoot)
    await rm(temporaryRoot, { recursive: true, force: true })
  }
})

test('native runner binds showBuildSettings and build to the same candidate-owned frozen project', async () => {
  const source = await readFile(new URL('./run-native.mjs', import.meta.url), 'utf8')
  assert.match(source, /import\s*\{[\s\S]*?freezeInjectedMacosProject[\s\S]*?\}\s*from '\.\/project\.mjs'/)
  const freezeStart = source.indexOf('const frozenProject = await freezeInjectedMacosProject({')
  const attemptMarker = source.indexOf("path.join(temporaryRoot, 'phase-a-native-attempt.json')")
  const showBuildSettings = source.indexOf('const showSettings = execute(')
  const buildExecution = source.indexOf('const buildResult = execute(build.command')
  assert.notEqual(freezeStart, -1)
  assert.notEqual(attemptMarker, -1)
  assert.notEqual(showBuildSettings, -1)
  assert.notEqual(buildExecution, -1)
  assert.ok(freezeStart < attemptMarker)
  assert.ok(attemptMarker < showBuildSettings)
  assert.ok(showBuildSettings < buildExecution)

  const frozenPreflight = source.slice(freezeStart, attemptMarker)
  assert.match(frozenPreflight, /sourceRoot:\s*projectRoot/)
  assert.match(frozenPreflight, /frozenRoot:\s*path\.join\(temporaryRoot, 'project-frozen'\)/)
  assert.match(frozenPreflight, /const frozenProjectRoot = frozenProject\.root/)

  const officialConsumers = source.slice(showBuildSettings, buildExecution)
  assert.match(officialConsumers, /'-project',\s*'MacosToolchain\.xcodeproj'/)
  assert.match(officialConsumers, /nativeBuildCommand\(\s*'\.',/)
  assert.doesNotMatch(officialConsumers, /path\.join\(frozenProjectRoot, 'MacosToolchain\.xcodeproj'\)/)
  assert.doesNotMatch(officialConsumers, /path\.join\(projectRoot, 'MacosToolchain\.xcodeproj'\)/)
})

test('native runner checks the frozen project and injection before consuming the attempt marker', async () => {
  const source = await readFile(new URL('./run-native.mjs', import.meta.url), 'utf8')
  const preflightStart = source.indexOf('await verifyInjectedMacosProject(projectRoot, {')
  const attemptMarker = source.indexOf("path.join(temporaryRoot, 'phase-a-native-attempt.json')")
  assert.notEqual(preflightStart, -1)
  assert.notEqual(attemptMarker, -1)
  assert.match(source.slice(preflightStart, attemptMarker), /expectedProjectFiles:\s*prepared\.project\.files/)
  assert.match(source.slice(preflightStart, attemptMarker), /expectedInjectedFiles:\s*prepared\.injection\.injectedFiles/)
  assert.ok(preflightStart < attemptMarker)
})

test('README documents the exact two-stage externally frozen authority invocations', async () => {
  const readme = await readFile(new URL('./README.md', import.meta.url), 'utf8')
  assert.ok(readme.includes(
    'Before preparation, external authority freezes the source commit and source tree; after preparation, external authority freezes the canonical prepared receipt SHA-256, binding JSON, and all six normalized absolute tool paths before the native reservation.',
  ))

  const shellBlocks = [...readme.matchAll(/```sh\n([\s\S]*?)\n```/g)].map(([, block]) => block)
  const prepareBlocks = shellBlocks.filter((block) => block.includes('/prepare.mjs'))
  assert.equal(prepareBlocks.length, 1)
  assert.equal(prepareBlocks[0], [
    'node tests/toolchains/macos/prepare.mjs "$PHASE_A_ROOT" \\',
    '  --expected-source-commit "$EXPECTED_SOURCE_COMMIT" \\',
    '  --expected-source-tree "$EXPECTED_SOURCE_TREE"',
  ].join('\n'))

  const nativeBlocks = shellBlocks.filter((block) => block.includes('/run-native.mjs'))
  assert.equal(nativeBlocks.length, 1)
  assert.equal(nativeBlocks[0], [
    'node tests/toolchains/macos/run-native.mjs "$PHASE_A_ROOT" \\',
    '  --timeout-ms 600000 \\',
    '  --expected-source-commit "$EXPECTED_SOURCE_COMMIT" \\',
    '  --expected-source-tree "$EXPECTED_SOURCE_TREE" \\',
    '  --expected-prepared-receipt-sha256 "$EXPECTED_PREPARED_RECEIPT_SHA256" \\',
    '  --expected-binding-json "$EXPECTED_BINDING_JSON" \\',
    '  --expected-developer-dir "$EXPECTED_DEVELOPER_DIR" \\',
    '  --expected-xcodebuild-path "$EXPECTED_XCODEBUILD_PATH" \\',
    '  --expected-actool-path "$EXPECTED_ACTOOL_PATH" \\',
    '  --expected-assetutil-path "$EXPECTED_ASSETUTIL_PATH" \\',
    '  --expected-swiftc-path "$EXPECTED_SWIFTC_PATH" \\',
    '  --expected-clang-path "$EXPECTED_CLANG_PATH"',
  ].join('\n'))
})

test('every prepared path is normalized, realpath-resolved, and contained before native execution', async () => {
  assert.equal(typeof contracts.resolvePreparedPaths, 'function')
  const root = '/private/tmp/icon-issue123-phase-a.example'
  const prepared = preparedReceipt()
  const visited = []
  const fsOps = {
    lstat: async (candidate) => ({ isSymbolicLink: () => candidate.endsWith('/symlink') }),
    realpath: async (candidate) => {
      visited.push(candidate)
      return candidate
    },
  }
  const resolved = await contracts.resolvePreparedPaths({ root, prepared, fsOps })
  assert.deepEqual(Object.keys(resolved).sort(), ['candidate', 'doctor', 'materialized', 'prepared', 'project'])
  assert.equal(visited.length, 5)

  await assert.rejects(
    contracts.resolvePreparedPaths({
      root,
      prepared: { ...prepared, candidate: { ...prepared.candidate, path: '../candidate.zip' } },
      fsOps,
    }),
    /descendant|traversal|relative/i,
  )
  await assert.rejects(
    contracts.resolvePreparedPaths({
      root,
      prepared,
      fsOps: { ...fsOps, realpath: async () => '/private/tmp/outside' },
    }),
    /descendant|escape/i,
  )
  await assert.rejects(
    contracts.resolvePreparedPaths({
      root,
      prepared: { ...prepared, candidate: { ...prepared.candidate, path: 'symlink' } },
      fsOps,
    }),
    /symlink/i,
  )
})

for (const [name, mutate] of [
  ['AppIcon subpath', (record) => { record.Name = 'AppIcon/foreground' }],
  ['appearance metadata', (record) => { record.Appearance = 'dark' }],
  ['layer metadata', (record) => { record.LayerName = 'foreground' }],
  ['unsupported rendition type', (record) => { record.RenditionType = 'layered-icon' }],
  ['extra semantic metadata', (record) => { record.Subtype = 'alternate' }],
]) {
  test(`compiled AppIcon contract rejects ${name}`, () => {
    const assetInfo = flatAppIconRenditions()
    mutate(assetInfo[0])
    assert.throws(() => xcodeVerifier.inspectMacosAppIconRenditions(assetInfo), /NON_PASS/)
  })
}

test('toolchain identity compares every externally frozen absolute executable path', () => {
  assert.equal(typeof xcodeVerifier.toolchainIdentityMismatches, 'function')
  const expected = {
    xcodebuildPath: '/Applications/Xcode.app/Contents/Developer/usr/bin/xcodebuild',
    actoolPath: '/Applications/Xcode.app/Contents/Developer/usr/bin/actool',
    assetutilPath: '/usr/bin/assetutil',
    swiftcPath: '/Applications/Xcode.app/Contents/Developer/Toolchains/XcodeDefault.xctoolchain/usr/bin/swiftc',
    clangPath: '/Applications/Xcode.app/Contents/Developer/Toolchains/XcodeDefault.xctoolchain/usr/bin/clang',
  }
  for (const field of Object.keys(expected)) {
    const actual = { ...expected, [field]: `/unexpected/${path.basename(expected[field])}` }
    assert.deepEqual(xcodeVerifier.toolchainIdentityMismatches(actual, expected), [{
      field,
      expected: expected[field],
      actual: actual[field],
    }])
  }
})

test('native build and native runner never resolve Xcode tools through inherited PATH', async () => {
  const xcodebuildPath = '/Applications/Xcode.app/Contents/Developer/usr/bin/xcodebuild'
  const command = xcodeVerifier.nativeBuildCommand(
    '/tmp/phase-a/project',
    '/tmp/phase-a/DerivedData',
    '/tmp/phase-a/build.xcresult',
    xcodebuildPath,
  )
  assert.equal(command.command, xcodebuildPath)
  const source = await readFile(new URL('./run-native.mjs', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /execute\('(xcode-select|xcodebuild|xcrun|actool|assetutil|swiftc?|clang)'/)
})

test('project injection paths are contract-neutral while preserving the historical candidate closure', async () => {
  const source = await readFile(new URL('./project.mjs', import.meta.url), 'utf8')
  const candidateProjectFiles = contracts.MACOS_CANDIDATE_FILES
    .filter(({ kind }) => kind !== 'readme')
    .map(({ path: relativePath }) => `MacosToolchain/${relativePath}`)
  assert.deepEqual(project.MACOS_APPICON_PROJECT_FILES, candidateProjectFiles)
  assert.doesNotMatch(source, /from '.\/contracts\.mjs'/)
  assert.match(source, /injectedProjectFiles = MACOS_APPICON_PROJECT_FILES/)
})

test('parent cwd object keeps the trusted child on the original frozen project after outer-container replacement', async () => {
  const temporaryRoot = await realpath(await mkdtemp(path.join(os.tmpdir(), 'icon-macos-parent-cwd-swap-')))
  const sourceRoot = path.join(temporaryRoot, 'project')
  const frozenContainer = path.join(temporaryRoot, 'project-frozen-container')
  const frozenRoot = path.join(frozenContainer, 'project-frozen')
  const heldContainer = path.join(temporaryRoot, 'project-frozen-container-held')
  const replacementContainer = path.join(temporaryRoot, 'project-frozen-container-replacement')
  const replacementRoot = path.join(replacementContainer, 'project-frozen')
  const projectPath = 'MacosToolchain.xcodeproj/project.pbxproj'
  const runnerCwd = process.cwd()
  let originalHeld = false
  let replacementPlaced = false
  try {
    await cp(path.resolve('fixtures/sample-projects/macos-toolchain'), sourceRoot, { recursive: true })
    const files = Object.fromEntries(contracts.MACOS_CANDIDATE_FILES.map((definition) => [
      definition.path,
      Buffer.from(`prepared:${definition.path}`),
    ]))
    const injection = await contracts.injectCandidateBytes({ files, projectRoot: sourceRoot })
    const preparedIdentity = await project.verifyInjectedMacosProject(sourceRoot)
    await mkdir(frozenContainer)
    const frozen = await project.freezeInjectedMacosProject({
      sourceRoot,
      frozenRoot,
      expectedProjectFiles: preparedIdentity.files,
      expectedInjectedFiles: injection.injectedFiles,
    })
    await mkdir(replacementContainer)
    await cp(sourceRoot, replacementRoot, { recursive: true })

    const originalIdentity = await directoryIdentity(frozenRoot)
    const replacementIdentity = await directoryIdentity(replacementRoot)
    const originalBytes = await readFile(path.join(frozenRoot, projectPath))
    const replacementBytes = Buffer.concat([
      originalBytes,
      Buffer.from('\n// replacement parent-cwd sentinel\n'),
    ])
    await writeFile(path.join(replacementRoot, projectPath), replacementBytes)

    let childObservation
    let buildInvoked = false
    await assert.rejects(project.consumeFrozenMacosProject({
      frozenProject: frozen,
      showBuildSettings: (binding) => {
        exactInheritedChildOptions(binding)
        const dotStats = lstatSync('.')
        assert.deepEqual(
          { device: String(dotStats.dev), inode: String(dotStats.ino) },
          originalIdentity,
        )
        renameSync(frozenContainer, heldContainer)
        originalHeld = true
        renameSync(replacementContainer, frozenContainer)
        replacementPlaced = true
        const canonicalStats = lstatSync(frozenRoot)
        assert.deepEqual(
          { device: String(canonicalStats.dev), inode: String(canonicalStats.ino) },
          replacementIdentity,
        )
        childObservation = consumeProjectPathFromInheritedParentCwdInChild(binding, projectPath)
        return childObservation
      },
      build: () => {
        buildInvoked = true
        assert.fail('build must not run after canonical postflight detects replacement')
      },
    }), /NON_PASS.*(?:canonical|identity|changed)/i)

    assert.equal(buildInvoked, false)
    assert.equal(process.cwd(), runnerCwd)
    assert.deepEqual(childObservation.identity, originalIdentity)
    assert.equal(childObservation.bytes, originalBytes.toString('base64'))
    assert.notEqual(childObservation.bytes, replacementBytes.toString('base64'))
  } finally {
    if (process.cwd() !== runnerCwd) process.chdir(runnerCwd)
    if (replacementPlaced && existsSync(frozenContainer)) {
      renameSync(frozenContainer, replacementContainer)
      replacementPlaced = false
    }
    if (originalHeld && existsSync(heldContainer)) {
      renameSync(heldContainer, frozenContainer)
      originalHeld = false
    }
    await makeTreeWritableForCleanup(temporaryRoot)
    await rm(temporaryRoot, { recursive: true, force: true })
  }
})

test('synchronous consumer failure restores runner cwd and original object resources without chmod on replacement', async () => {
  const temporaryRoot = await realpath(await mkdtemp(path.join(os.tmpdir(), 'icon-macos-parent-cwd-cleanup-')))
  const sourceRoot = path.join(temporaryRoot, 'project')
  const frozenContainer = path.join(temporaryRoot, 'project-frozen-container')
  const frozenRoot = path.join(frozenContainer, 'project-frozen')
  const heldContainer = path.join(temporaryRoot, 'project-frozen-container-held')
  const replacementContainer = path.join(temporaryRoot, 'project-frozen-container-replacement')
  const replacementRoot = path.join(replacementContainer, 'project-frozen')
  const originalMode = 0o751
  const replacementMode = 0o705
  const sentinel = new Error('parent cwd synchronous consumer sentinel')
  const runnerCwd = process.cwd()
  let observedRootFd
  let observedContainerFd
  let originalHeld = false
  let replacementPlaced = false
  try {
    await cp(path.resolve('fixtures/sample-projects/macos-toolchain'), sourceRoot, { recursive: true })
    const files = Object.fromEntries(contracts.MACOS_CANDIDATE_FILES.map((definition) => [
      definition.path,
      Buffer.from(`prepared:${definition.path}`),
    ]))
    const injection = await contracts.injectCandidateBytes({ files, projectRoot: sourceRoot })
    const preparedIdentity = await project.verifyInjectedMacosProject(sourceRoot)
    await mkdir(frozenContainer)
    const frozen = await project.freezeInjectedMacosProject({
      sourceRoot,
      frozenRoot,
      expectedProjectFiles: preparedIdentity.files,
      expectedInjectedFiles: injection.injectedFiles,
    })
    await mkdir(replacementContainer)
    await cp(sourceRoot, replacementRoot, { recursive: true })
    await chmod(frozenContainer, originalMode)
    await chmod(replacementContainer, replacementMode)
    const originalIdentity = await directoryIdentity(frozenRoot)
    const originalContainerIdentity = await directoryIdentity(frozenContainer)

    await assert.rejects(project.consumeFrozenMacosProject({
      frozenProject: frozen,
      showBuildSettings: (binding) => {
        exactInheritedChildOptions(binding)
        const dotStats = lstatSync('.')
        assert.deepEqual(
          { device: String(dotStats.dev), inode: String(dotStats.ino) },
          originalIdentity,
        )
        const matchingRootFds = []
        const matchingContainerFds = []
        for (const entry of readdirSync('/dev/fd')) {
          if (!/^\d+$/.test(entry)) continue
          const fd = Number(entry)
          try {
            const stats = fstatSync(fd)
            if (
              String(stats.dev) === originalIdentity.device
              && String(stats.ino) === originalIdentity.inode
            ) matchingRootFds.push(fd)
            if (
              String(stats.dev) === originalContainerIdentity.device
              && String(stats.ino) === originalContainerIdentity.inode
            ) matchingContainerFds.push(fd)
          } catch (error) {
            if (error?.code !== 'EBADF') throw error
          }
        }
        assert.equal(matchingRootFds.length, 1)
        assert.equal(matchingContainerFds.length, 1)
        ;[observedRootFd] = matchingRootFds
        ;[observedContainerFd] = matchingContainerFds
        renameSync(frozenContainer, heldContainer)
        originalHeld = true
        renameSync(replacementContainer, frozenContainer)
        replacementPlaced = true
        throw sentinel
      },
      build: () => assert.fail('build must not run after the synchronous sentinel failure'),
    }), (error) => error === sentinel)

    assert.equal(process.cwd(), runnerCwd)
    assert.equal(Number.isInteger(observedRootFd), true)
    assert.equal(Number.isInteger(observedContainerFd), true)
    assert.throws(() => fstatSync(observedRootFd), (error) => error?.code === 'EBADF')
    assert.throws(() => fstatSync(observedContainerFd), (error) => error?.code === 'EBADF')
    assert.equal((await lstat(heldContainer)).mode & 0o7777, originalMode)
    assert.equal((await lstat(frozenContainer)).mode & 0o7777, replacementMode)
  } finally {
    if (process.cwd() !== runnerCwd) process.chdir(runnerCwd)
    if (replacementPlaced && existsSync(frozenContainer)) {
      renameSync(frozenContainer, replacementContainer)
      replacementPlaced = false
    }
    if (originalHeld && existsSync(heldContainer)) {
      renameSync(heldContainer, frozenContainer)
      originalHeld = false
    }
    await makeTreeWritableForCleanup(temporaryRoot)
    await rm(temporaryRoot, { recursive: true, force: true })
  }
})

test('parent cwd inheritance source contract rejects path cwd, async consumers, and incomplete restoration', async () => {
  function assertSourceContract(projectSource, nativeSource) {
    assert.doesNotMatch(projectSource, /\/dev\/fd(?:\/|\$|`)/)
    assert.equal(
      [...projectSource.matchAll(/Object\.freeze\(\{\s*cwd:\s*undefined,?\s*\}\)/g)].length,
      1,
    )
    assert.match(projectSource, /process\.chdir\(\s*frozenProject\.root\s*\)/)
    assert.match(projectSource, /lstatSync\(\s*['"]\.['"]\s*\)/)
    assert.match(
      projectSource,
      /process\.chdir\(\s*frozenProject\.root\s*\)[\s\S]*?lstatSync\(\s*['"]\.['"]\s*\)[\s\S]*?!sameObjectIdentity\(/,
    )
    assert.match(projectSource, /typeof\s+[^\n;]*?\.then\s*===\s*['"]function['"]/)
    assert.match(
      projectSource,
      /try\s*\{[\s\S]*?process\.chdir\(\s*frozenProject\.root\s*\)[\s\S]*?\}\s*finally\s*\{[\s\S]*?process\.chdir\(/,
    )
    assert.match(nativeSource, /showBuildSettings:\s*\([^)]*\)\s*=>/)
    assert.match(nativeSource, /build:\s*\([^)]*\)\s*=>/)
    assert.doesNotMatch(nativeSource, /showBuildSettings:\s*async\b/)
    assert.doesNotMatch(nativeSource, /build:\s*async\b/)
    assert.match(nativeSource, /cwd:\s*repositoryRoot,[\s\S]*?\.\.\.childOptions/)
  }

  const validProjectSource = `
const childOptions = Object.freeze({ cwd: undefined })
function invokeConsumer(consumer, binding) {
  const runnerCwd = process.cwd()
  try {
    process.chdir(frozenProject.root)
    const dotStats = lstatSync('.')
    if (!sameObjectIdentity(objectIdentity(dotStats), state.rootIdentity)) fail('identity changed')
    const result = consumer(binding)
    if (result && typeof result.then === 'function') fail('consumer must be synchronous')
    return result
  } finally {
    process.chdir(runnerCwd)
  }
}
`
  const validNativeSource = `
function execute(command, args, childOptions) {
  return spawnSync(command, args, { cwd: repositoryRoot, ...childOptions })
}
consumeFrozenMacosProject({
  showBuildSettings: (binding) => execute(tool, args, binding.childOptions),
  build: (binding) => execute(tool, args, binding.childOptions),
})
`
  assert.doesNotThrow(() => assertSourceContract(validProjectSource, validNativeSource))
  for (const [name, projectSource, nativeSource] of [
    ['dev-fd cwd', validProjectSource.replace('cwd: undefined', "cwd: '/dev/fd/3'"), validNativeSource],
    ['repository cwd', validProjectSource.replace('cwd: undefined', 'cwd: repositoryRoot'), validNativeSource],
    ['frozen path cwd', validProjectSource.replace('cwd: undefined', 'cwd: frozenProject.root'), validNativeSource],
    ['missing dot identity', validProjectSource.replace("lstatSync('.')", 'lstatSync(frozenProject.root)'), validNativeSource],
    ['missing identity comparison', validProjectSource.replace('sameObjectIdentity(', 'attackerComparison('), validNativeSource],
    ['missing thenable rejection', validProjectSource.replace("typeof result.then === 'function'", 'false'), validNativeSource],
    ['missing synchronous restoration', validProjectSource.replace('process.chdir(runnerCwd)', 'void runnerCwd'), validNativeSource],
    ['async show callback', validProjectSource, validNativeSource.replace('showBuildSettings: (', 'showBuildSettings: async (')],
    ['async build callback', validProjectSource, validNativeSource.replace('build: (', 'build: async (')],
  ]) {
    assert.throws(() => assertSourceContract(projectSource, nativeSource), undefined, name)
  }

  const projectSource = await readFile(new URL('./project.mjs', import.meta.url), 'utf8')
  const nativeSource = await readFile(new URL('./run-native.mjs', import.meta.url), 'utf8')
  assertSourceContract(projectSource, nativeSource)
})
