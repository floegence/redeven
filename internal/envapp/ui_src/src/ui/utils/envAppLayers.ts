export const ENV_APP_FLOATING_LAYER = {
  windowBase: 1000,
  windowCeiling: 1099,
  flowerCompanion: 2000,
  flowerContextBase: 2100,
  pluginPanel: 3000,
  pluginContextMenu: 3100,
  productModal: 4000,
  mobileAskFlower: 4100,
  mobileFlowerContext: 4200,
  commandPalette: 5000,
} as const;

export const ENV_APP_FLOATING_LAYER_CLASS = {
  pluginContextMenu: 'z-[3100]',
  productModal: 'z-[4000]',
} as const;
