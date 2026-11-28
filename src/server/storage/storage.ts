import { FeedbackItem } from '../../shared/hotspotFeedback';
import { RoadReport } from '../../utils/reports';

export interface ChangeLogEntry {
  id: string;
  hotspotId: string;
  fromStatus: string;
  toStatus: string;
  reason: string;
  at: number; // timestamp ms
}

export interface CommunityStoreData {
  feedback: FeedbackItem[];
  communityHotspots: any[];
  changes: ChangeLogEntry[];
  reports: RoadReport[];
}

export interface StorageAdapter {
  getCommunityData(): Promise<CommunityStoreData>;
  saveCommunityData(data: CommunityStoreData): Promise<void>;
  logChange(entry: Omit<ChangeLogEntry, 'id' | 'at'>): Promise<void>;
  getReports(): Promise<RoadReport[]>;
  saveReport(report: RoadReport): Promise<RoadReport>;
}
