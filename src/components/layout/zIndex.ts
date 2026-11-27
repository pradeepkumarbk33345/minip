/**
 * Single authoritative z-index scale for all map overlays.
 * map (0) -> slots (1000) -> popovers (1100) -> bottom sheet (1200) ->
 * toasts / banner (1300) -> modal dialog (1400).
 */
export const Z_INDEX = {
  map: 0,
  slots: 1000,
  popovers: 1100,
  bottomSheet: 1200,
  toastsAndBanners: 1300,
  modalDialog: 1400,
} as const;
