import registerData from './waterlogging_register.json';
import { Hotspot } from '../utils/hotspots';
import { getHotspots } from './hotspotDatabase';

export interface OpenDataNextItem {
  title: string;
  url: string;
}

export interface WaterloggingRegisterMeta {
  title: string;
  coverage: string;
  lastVerified: string;
  disclaimer: string;
  openDataToAddNext: OpenDataNextItem[];
}

interface RawMetaShape {
  meta?: {
    title?: string;
    coverage?: string;
    last_verified?: string;
    disclaimer?: string;
  };
  open_data_to_add_next?: OpenDataNextItem[];
}

const raw = registerData as RawMetaShape;

export const WATERLOGGING_REGISTER_META: WaterloggingRegisterMeta = {
  title: raw.meta?.title ?? 'Bengaluru Waterlogging Register',
  coverage: raw.meta?.coverage ?? 'Bengaluru Urban',
  lastVerified: raw.meta?.last_verified ?? '2026-11',
  disclaimer:
    raw.meta?.disclaimer ??
    'Historical waterlogging hotspots compiled from civic audits and news reports.',
  openDataToAddNext: Array.isArray(raw.open_data_to_add_next)
    ? raw.open_data_to_add_next
    : [],
};

export const WATERLOGGING_HOTSPOTS: readonly Hotspot[] =
  getHotspots();
