import fs from 'fs';
import path from 'path';
import { StorageAdapter, CommunityStoreData, ChangeLogEntry } from './storage';
import { RoadReport } from '../../utils/reports';

/**
 * TODO / NOTE FOR PRODUCTION (Cloud Run / Scaled Deployment):
 * The local JSON file adapter stores community feedback and road reports in `data/community.json`.
 * On Cloud Run or multi-instance environments, ephemeral local filesystems are not permanent.
 * To scale to multiple instances or persist across redeploys, replace this adapter with a
 * database adapter (e.g., PostgreSQL via `DATABASE_URL` env var) implementing `StorageAdapter`.
 */

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DATA_FILE = path.join(DATA_DIR, 'community.json');

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

export class JsonStorageAdapter implements StorageAdapter {
  private readStore(): CommunityStoreData {
    ensureDataDir();
    if (!fs.existsSync(DATA_FILE)) {
      const defaultData: CommunityStoreData = {
        feedback: [],
        communityHotspots: [],
        changes: [],
        reports: [],
      };
      this.writeStore(defaultData);
      return defaultData;
    }
    try {
      const raw = fs.readFileSync(DATA_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      return {
        feedback: Array.isArray(parsed.feedback) ? parsed.feedback : [],
        communityHotspots: Array.isArray(parsed.communityHotspots) ? parsed.communityHotspots : [],
        changes: Array.isArray(parsed.changes) ? parsed.changes : [],
        reports: Array.isArray(parsed.reports) ? parsed.reports : [],
      };
    } catch {
      return {
        feedback: [],
        communityHotspots: [],
        changes: [],
        reports: [],
      };
    }
  }

  private writeStore(data: CommunityStoreData): void {
    ensureDataDir();
    const tempFile = `${DATA_FILE}.tmp`;
    fs.writeFileSync(tempFile, JSON.stringify(data, null, 2), 'utf-8');
    fs.renameSync(tempFile, DATA_FILE);
  }

  async getCommunityData(): Promise<CommunityStoreData> {
    return this.readStore();
  }

  async saveCommunityData(data: CommunityStoreData): Promise<void> {
    this.writeStore(data);
  }

  async logChange(entry: Omit<ChangeLogEntry, 'id' | 'at'>): Promise<void> {
    const data = this.readStore();
    const newEntry: ChangeLogEntry = {
      id: `change-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      at: Date.now(),
      ...entry,
    };
    data.changes.unshift(newEntry);
    if (data.changes.length > 200) {
      data.changes = data.changes.slice(0, 200);
    }
    this.writeStore(data);
  }

  async getReports(): Promise<RoadReport[]> {
    const data = this.readStore();
    const now = Date.now();
    // Filter active reports
    return data.reports.filter((r) => r.expiresAt > now);
  }

  async saveReport(report: RoadReport): Promise<RoadReport> {
    const data = this.readStore();
    const now = Date.now();
    const active = data.reports.filter((r) => r.expiresAt > now);
    active.push(report);
    data.reports = active;
    this.writeStore(data);
    return report;
  }
}

export const storage = new JsonStorageAdapter();
