import type { CompilerDependencyDeclaration } from './artifact'
import { webpCodecManifest } from './webp-codec-manifest'

function declaration(
  id: string,
  version: string,
  contract: string,
): CompilerDependencyDeclaration {
  return Object.freeze({ id, version, contract })
}

export const deliveryCompilerDeclaration = declaration(
  'icon-delivery-compiler',
  '1.0.0',
  'immutable-project-attempt-manifest-v1:fixture-verify:artifact-graph:doctor-v7:atomic-zip-verify',
)

export const androidRendererDeclaration = declaration(
  'icon-android-delivery-renderer',
  '1.0.0',
  'android-mvp:render-plan-v5:raster-vector-xml-integration',
)

export const iosRendererDeclaration = declaration(
  'icon-ios-delivery-renderer',
  '1.0.0',
  'ios-mvp:render-plan-v5:appearance-png-contents-integration',
)

export const macosCandidateRendererDeclaration = declaration(
  'icon-macos-appicon-candidate-renderer',
  '1.0.0',
  'governed-dormant-macos-appicon:ten-slot-canonical-png:contents-v1:no-layered-output',
)

export const macosFormalRendererDeclaration = declaration(
  'icon-macos-appicon-formal-renderer',
  '1.0.0',
  'macos-appicon-formal-delivery:ten-slot-canonical-png:contents-v1:no-layered-output',
)

export const macosCandidateCompilerDeclaration = declaration(
  'icon-macos-candidate-delivery-compiler',
  '1.0.0',
  'explicit-opt-in:immutable-project-attempt:manifest-v1:candidate-doctor:atomic-zip-verify',
)

export const windowsWin32CandidateRendererDeclaration = declaration(
  'icon-windows-win32-ico-candidate-renderer',
  '1.0.0',
  'governed-dormant-windows-win32:16-24-32-48-256:rgba32:canonical-png:resource-files',
)

export const windowsWin32DeliveryRendererDeclaration = declaration(
  'icon-windows-win32-ico-delivery-renderer',
  '1.0.0',
  'windows-win32-delivery:16-24-32-48-256:rgba32:canonical-png:resource-files',
)

export const windowsWin32CandidateCompilerDeclaration = declaration(
  'icon-windows-win32-candidate-delivery-compiler',
  '1.0.0',
  'explicit-opt-in:immutable-project-attempt:manifest-v1:candidate-doctor:structural-ico:atomic-zip-verify',
)

export const webRendererDeclaration = declaration(
  'icon-web-delivery-renderer',
  '1.0.0',
  'web-mvp:render-plan-v5:png-ico-manifest-integration',
)

export const pngEncoderDeclaration = declaration(
  'icon-canonical-rgba-png-encoder',
  '1.0.0',
  'rgba8-srgb:filter-0:zlib-level-6:fflate-0.8.3',
)

export const icoEncoderDeclaration = declaration(
  'icon-png-frame-ico-encoder',
  '1.0.0',
  'ico-directory-v1:rgba32:canonical-png-payloads',
)

export const textEncoderDeclaration = declaration(
  'icon-utf8-text-serializer',
  '1.0.0',
  'utf8:canonical-newline:text-and-json-delivery-artifacts',
)

export const zipEncoderDeclaration = declaration(
  'icon-deterministic-zip-encoder',
  '1.0.0',
  'zip:deflate-level-6:mtime-2000-01-01:fflate-0.8.3',
)

export const webpEncoderDeclaration = declaration(
  webpCodecManifest.declarationId,
  webpCodecManifest.declarationVersion,
  webpCodecManifest.declarationContract,
)
