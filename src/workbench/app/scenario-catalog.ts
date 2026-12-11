import { supportedTargets } from '../../platforms/supported-targets'
import { deriveScenarioGallery } from '../../presentation/scenario-gallery'

export const scenarioGalleryGroups = deriveScenarioGallery()
export const scenarioGalleryTargets = supportedTargets.filter((target) => scenarioGalleryGroups.some((group) => group.target === target.id))
export const scenarioGalleryScenarios = scenarioGalleryGroups.flatMap((group) => group.scenarios)
