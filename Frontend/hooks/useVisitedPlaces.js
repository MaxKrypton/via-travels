import { useCallback, useEffect, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";

const STORAGE_KEY = "visitedPlaces";

// Places the person says they have been to, kept on this phone. `visited` is null until loaded.
const useVisitedPlaces = () => {
  const [visited, setVisited] = useState(null);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((saved) => {
        const ids = JSON.parse(saved || "[]");
        setVisited(Array.isArray(ids) ? ids : []);
      })
      .catch(() => setVisited([]));
  }, []);

  const save = useCallback((ids) => {
    setVisited(ids);
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(ids)).catch((error) =>
      console.log(`Could not save visited places: ${error.message}`),
    );
  }, []);

  return [visited, save];
};

export default useVisitedPlaces;
