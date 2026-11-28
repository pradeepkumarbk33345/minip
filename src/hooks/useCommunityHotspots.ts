import { useEffect, useState, useCallback } from 'react';
import {
  fetchCommunityHotspotData,
  fetchChangeLog,
  postHotspotFeedback,
  CommunityHotspotData,
  PostFeedbackResult,
} from '../services/communityService';
import { FeedbackType } from '../shared/hotspotFeedback';

export function useCommunityHotspots() {
  const [communityData, setCommunityData] = useState<CommunityHotspotData | null>(null);
  const [changeLog, setChangeLog] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  const refreshCommunity = useCallback(async () => {
    setIsLoading(true);
    const [data, log] = await Promise.all([
      fetchCommunityHotspotData(),
      fetchChangeLog(50),
    ]);
    if (data) setCommunityData(data);
    setChangeLog(log);
    setIsLoading(false);
  }, []);

  useEffect(() => {
    refreshCommunity();
    const interval = setInterval(refreshCommunity, 30 * 60 * 1000); // every 30 mins
    return () => clearInterval(interval);
  }, [refreshCommunity]);

  const submitFeedback = useCallback(
    async (
      hotspotId: string,
      type: FeedbackType,
      lat: number,
      lng: number,
      accuracy: number
    ): Promise<PostFeedbackResult> => {
      const result = await postHotspotFeedback(hotspotId, type, lat, lng, accuracy);
      if (result.accepted) {
        await refreshCommunity();
      }
      return result;
    },
    [refreshCommunity]
  );

  return {
    communityData,
    changeLog,
    isLoading,
    refreshCommunity,
    submitFeedback,
  };
}
