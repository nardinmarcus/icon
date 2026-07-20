import { describe, expect, it } from 'vitest'
import { deliveryProfileFor } from './delivery-profile'

describe('current delivery profiles', () => {
  it('ships the complete Android, iOS, and Web contracts', () => {
    expect({
      android: deliveryProfileFor('android'),
      ios: deliveryProfileFor('ios'),
      web: deliveryProfileFor('web'),
    }).toEqual({ android: 'mvp', ios: 'mvp', web: 'mvp' })
  })
})
