

export const previewScenes = [
  { id: 'home-screen', messageId: 'preview.scene.home' },
  { id: 'canvas', messageId: 'preview.scene.canvas' },
] as const

export type PreviewScene = (typeof previewScenes)[number]['id']
