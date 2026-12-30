import { useCallback, useState } from "react";

export const useAppReloadRefresh = (refreshCurrentPage) => {
  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);

    try {
      await refreshCurrentPage?.();
    } catch (error) {
      console.warn("Page refresh failed:", error);
    } finally {
      setRefreshing(false);
    }
  }, [refreshCurrentPage]);

  return { refreshing, onRefresh };
};

export default useAppReloadRefresh;
