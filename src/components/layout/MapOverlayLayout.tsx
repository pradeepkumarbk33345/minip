import {
  CSSProperties,
  ReactNode,
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Z_INDEX } from './zIndex';

export const DESKTOP_BREAKPOINT_PX = 768;
export const DESKTOP_PANEL_WIDTH_PX = 360;

export interface OverlayInsets {
  isDesktop: boolean;
  bannerHeight: number;
  panelWidth: number;
  searchBarHeight: number;
  sheetHeight: number;
  paddingTopLeft: [number, number];
  paddingBottomRight: [number, number];
}

const DEFAULT_INSETS: OverlayInsets = {
  isDesktop: true,
  bannerHeight: 0,
  panelWidth: DESKTOP_PANEL_WIDTH_PX,
  searchBarHeight: 0,
  sheetHeight: 0,
  paddingTopLeft: [DESKTOP_PANEL_WIDTH_PX + 32, 32],
  paddingBottomRight: [72, 32],
};

const OverlayInsetsContext = createContext<OverlayInsets>(DEFAULT_INSETS);

export function useOverlayInsets(): OverlayInsets {
  return useContext(OverlayInsetsContext);
}

interface MapOverlayLayoutProps {
  topCenter?: ReactNode;
  toast?: ReactNode;
  topLeft?: ReactNode;
  topRight?: ReactNode;
  bottomRight?: ReactNode;
  bottomSheet?: ReactNode;
  /** Visible height of the top simulated-rain banner (0 when hidden). */
  hasBanner?: boolean;
  /** Current mobile bottom sheet height in px (0 when hidden). */
  mobileSheetHeight?: number;
  /** Current mobile bottom sheet peek height in px for lifting bottom-right controls. */
  mobileSheetPeekHeight?: number;
  /** Optional root data attributes for testability. */
  rootProps?: Record<string, string>;
  children: ReactNode;
}

export function MapOverlayLayout({
  topCenter,
  toast,
  topLeft,
  topRight,
  bottomRight,
  bottomSheet,
  hasBanner = false,
  mobileSheetHeight = 0,
  mobileSheetPeekHeight = 0,
  rootProps,
  children,
}: MapOverlayLayoutProps) {
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );
  const [viewportHeight, setViewportHeight] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerHeight : 800
  );
  const [bannerHeight, setBannerHeight] = useState<number>(0);
  const [panelWidth, setPanelWidth] = useState<number>(DESKTOP_PANEL_WIDTH_PX);
  const [mobileSearchHeight, setMobileSearchHeight] = useState<number>(56);

  const bannerWrapperRef = useRef<HTMLDivElement | null>(null);
  const topLeftSlotRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleResize = () => {
      setViewportWidth(window.innerWidth);
      setViewportHeight(window.innerHeight);
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const isDesktop = viewportWidth >= DESKTOP_BREAKPOINT_PX;

  // Measure simulated-rain banner height dynamically (ignoring transient toasts)
  useEffect(() => {
    const wrapper = bannerWrapperRef.current;
    if (!wrapper || !hasBanner) {
      setBannerHeight(0);
      return;
    }

    const bannerEl =
      wrapper.querySelector<HTMLElement>('[data-testid="simulated-rain-banner"]') ??
      wrapper;

    const update = () => {
      setBannerHeight(Math.round(bannerEl.getBoundingClientRect().height));
    };
    update();

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(bannerEl);
    return () => observer.disconnect();
  }, [hasBanner]);

  // Measure topLeft width (desktop) or search bar height (mobile)
  useEffect(() => {
    const el = topLeftSlotRef.current;
    if (!el) return;

    const update = () => {
      const rect = el.getBoundingClientRect();
      if (isDesktop) {
        setPanelWidth(rect.width > 0 ? Math.round(rect.width) : DESKTOP_PANEL_WIDTH_PX);
      } else {
        setMobileSearchHeight(rect.height > 0 ? Math.round(rect.height) : 56);
      }
    };
    update();

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [isDesktop]);

  const effectiveSheetHeight = isDesktop ? 0 : Math.max(0, mobileSheetHeight);
  // Lift locate & bottom attribution above sheet peek/half height so they are never covered
  const mobileBottomLift = isDesktop
    ? 0
    : effectiveSheetHeight > 0
      ? Math.max(mobileSheetPeekHeight, effectiveSheetHeight)
      : 0;

  const insets = useMemo<OverlayInsets>(() => {
    if (isDesktop) {
      return {
        isDesktop: true,
        bannerHeight,
        panelWidth,
        searchBarHeight: 0,
        sheetHeight: 0,
        paddingTopLeft: [panelWidth + 44, 40 + bannerHeight],
        paddingBottomRight: [76, 40],
      };
    }
    return {
      isDesktop: false,
      bannerHeight,
      panelWidth: 0,
      searchBarHeight: mobileSearchHeight,
      sheetHeight: effectiveSheetHeight,
      paddingTopLeft: [16, mobileSearchHeight + 16 + bannerHeight],
      paddingBottomRight: [16, effectiveSheetHeight + 16],
    };
  }, [
    bannerHeight,
    effectiveSheetHeight,
    isDesktop,
    mobileSearchHeight,
    panelWidth,
  ]);

  const cssVars = {
    '--overlay-banner-h': `${bannerHeight}px`,
    '--overlay-mobile-bottom-offset': `${mobileBottomLift}px`,
  } as CSSProperties;

  const desktopTopOffset = 16 + bannerHeight;
  const mobileSearchTopOffset = 12 + bannerHeight;
  const mobileTopRightOffset = mobileSearchTopOffset + mobileSearchHeight + 10;

  return (
    <OverlayInsetsContext.Provider value={insets}>
      <main
        {...rootProps}
        style={cssVars}
        className={`relative h-dvh w-screen overflow-hidden bg-slate-100 select-none ${
          isDesktop ? 'is-desktop-layout' : 'is-mobile-layout'
        }`}
      >
        {/* Map layer (z-index 0) */}
        <div
          className="absolute inset-0"
          style={{ zIndex: Z_INDEX.map }}
        >
          {children}
        </div>

        {/* topCenter slot: simulated-rain banner + (desktop) queued toast */}
        {(topCenter || (isDesktop && toast)) && (
          <div
            data-slot="topCenter"
            className="pointer-events-none fixed inset-x-0 top-0 flex flex-col items-center gap-2"
            style={{ zIndex: Z_INDEX.toastsAndBanners }}
          >
            <div ref={bannerWrapperRef} className="w-full">
              {topCenter}
            </div>
            {isDesktop && toast}
          </div>
        )}

        {/* Mobile toast sits cleanly below search bar and left of zoom/Layers buttons */}
        {!isDesktop && toast && (
          <div
            data-slot="mobileToast"
            className="pointer-events-none fixed flex justify-start"
            style={{
              zIndex: Z_INDEX.toastsAndBanners,
              top: `${mobileTopRightOffset}px`,
              left: '12px',
              right: '68px',
            }}
          >
            {toast}
          </div>
        )}

        {/* topLeft slot: desktop side panel (360px) or mobile full-width compact search bar */}
        {topLeft && (
          <div
            ref={topLeftSlotRef}
            data-slot="topLeft"
            className="pointer-events-none fixed flex flex-col gap-2"
            style={
              isDesktop
                ? {
                    zIndex: Z_INDEX.slots,
                    top: `${desktopTopOffset}px`,
                    left: '16px',
                    width: `${DESKTOP_PANEL_WIDTH_PX}px`,
                    maxHeight: `calc(100dvh - ${desktopTopOffset + 36}px)`,
                  }
                : {
                    zIndex: Z_INDEX.slots,
                    top: `${mobileSearchTopOffset}px`,
                    left: '12px',
                    right: '12px',
                  }
            }
          >
            {topLeft}
          </div>
        )}

        {/* topRight slot: zoom controls + Layers button (and anchored popover) */}
        {topRight && (
          <div
            data-slot="topRight"
            className="pointer-events-none fixed flex flex-col items-end gap-2"
            style={{
              zIndex: Z_INDEX.popovers,
              top: isDesktop
                ? `${desktopTopOffset}px`
                : `${mobileTopRightOffset}px`,
              right: isDesktop ? '16px' : '12px',
            }}
          >
            {topRight}
          </div>
        )}

        {/* bottomRight slot: locate button (moves up with mobile sheet peek/half height) */}
        {bottomRight && (
          <div
            data-slot="bottomRight"
            className="pointer-events-none fixed flex flex-col items-end gap-2 transition-[bottom] duration-200"
            style={{
              zIndex: Z_INDEX.slots,
              right: isDesktop ? '16px' : '12px',
              bottom: isDesktop
                ? '20px'
                : `${Math.min(mobileBottomLift, Math.round(viewportHeight * 0.55)) + 14}px`,
            }}
          >
            {bottomRight}
          </div>
        )}

        {/* bottomSheet slot: mobile only (z-index 1200) */}
        {!isDesktop && bottomSheet && (
          <div
            data-slot="bottomSheet"
            className="pointer-events-none fixed inset-x-0 bottom-0 flex flex-col justify-end"
            style={{ zIndex: Z_INDEX.bottomSheet }}
          >
            {bottomSheet}
          </div>
        )}
      </main>
    </OverlayInsetsContext.Provider>
  );
}
