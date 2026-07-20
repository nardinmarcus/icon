import { z } from 'zod'
import fixtureData from '../../fixtures/rendering/foreground-effects.v1.json'
import { canonicalJson } from '../core/canonical-json'
import { deepFreeze } from '../core/freeze'
import { sha256Hex, textBytes } from '../export/artifact'
import type { Color, ForegroundEffect } from '../model/types'

const colorSchema = z.object({
  red: z.number().int().min(0).max(255),
  green: z.number().int().min(0).max(255),
  blue: z.number().int().min(0).max(255),
  alpha: z.number().int().min(0).max(255),
}).strict()

const ratioSchema = z.number().positive().max(0.5)
const fixtureSchema = z.object({
  schemaVersion: z.literal(1),
  fixtureId: z.literal('foreground-effects'),
  fixtureVersion: z.string().min(1),
  fixtureHash: z.string().regex(/^sha256-[a-f0-9]{64}$/),
  checkedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  colorSpace: z.literal('srgb'),
  maxWorkspacePixels: z.number().int().positive().max(4_194_304),
  channelModel: z.literal('8-bit-straight-rgba'),
  rounding: z.literal('nearest-byte'),
  effects: z.object({
    dropShadow: z.object({
      kernel: z.literal('separable-box-zero-pad'),
      composite: z.literal('shadow-under-source-over-premultiplied-math'),
      offsetXRatio: ratioSchema,
      offsetYRatio: ratioSchema,
      blurRadiusRatio: ratioSchema,
      color: colorSchema,
    }).strict(),
    castShadow: z.object({
      direction: z.literal('down-right'),
      aggregation: z.literal('bounded-diagonal-max'),
      falloff: z.literal('none'),
      composite: z.literal('shadow-under-source-over-premultiplied-math'),
      lengthRatio: ratioSchema,
      color: colorSchema,
    }).strict(),
    score: z.object({
      centerRule: z.literal('half-open-alpha-bounds-floor'),
      blend: z.literal('straight-rgb-preserve-alpha'),
      bandThicknessRatio: ratioSchema,
      highlightColor: colorSchema,
      shadowColor: colorSchema,
    }).strict(),
  }).strict(),
}).strict()

export const foregroundEffectsFixture = deepFreeze(fixtureSchema.parse(fixtureData))

export type ForegroundEffectPlan = Readonly<
  | {
      kind: 'drop-shadow'
      offsetX: number
      offsetY: number
      blurRadius: number
      color: Color
    }
  | {
      kind: 'cast-shadow'
      length: number
      color: Color
    }
  | {
      kind: 'score'
      bandThickness: number
      highlightColor: Color
      shadowColor: Color
    }
>

export function createForegroundEffectPlan(effect: ForegroundEffect, size: number): ForegroundEffectPlan | undefined {
  if (effect === 'none') return undefined
  if (effect === 'drop-shadow') {
    const fixture = foregroundEffectsFixture.effects.dropShadow
    return Object.freeze({
      kind: effect,
      offsetX: Math.max(1, Math.round(size * fixture.offsetXRatio)),
      offsetY: Math.max(1, Math.round(size * fixture.offsetYRatio)),
      blurRadius: Math.max(1, Math.round(size * fixture.blurRadiusRatio)),
      color: fixture.color,
    })
  }
  if (effect === 'cast-shadow') {
    const fixture = foregroundEffectsFixture.effects.castShadow
    return Object.freeze({
      kind: effect,
      length: Math.max(1, Math.round(size * fixture.lengthRatio)),
      color: fixture.color,
    })
  }
  const fixture = foregroundEffectsFixture.effects.score
  return Object.freeze({
    kind: effect,
    bandThickness: Math.max(1, Math.round(size * fixture.bandThicknessRatio)),
    highlightColor: fixture.highlightColor,
    shadowColor: fixture.shadowColor,
  })
}

export async function verifyForegroundEffectsFixture(value: unknown = foregroundEffectsFixture): Promise<Readonly<{
  fixtureId: string
  expectedHash: string
  actualHash: string
  valid: boolean
}>> {
  const fixture = fixtureSchema.parse(value)
  const { fixtureHash, ...content } = fixture
  const canonical = canonicalJson(content).slice(0, -1)
  const actualHash = `sha256-${await sha256Hex(textBytes(canonical))}`
  return Object.freeze({
    fixtureId: fixture.fixtureId,
    expectedHash: fixtureHash,
    actualHash,
    valid: actualHash === fixtureHash,
  })
}
