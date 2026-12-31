import React, { useEffect, useState } from "react";
import { FlatList, Image, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useNavigation } from "@react-navigation/native";
import apiService from "../services/api";

const MAX_PLACES = 10;

// One row per idea, everyday places only. The rest are still under "See all".
const ROWS = [
  { title: "Cafés to try", tag: "cafe", icon: "cafe-outline", category: "food" },
  { title: "Things to do", tag: "day-out", icon: "walk-outline", category: "activity" },
  { title: "Places to eat", tag: "restaurant", icon: "restaurant-outline", category: "food" },
];

const shuffle = (items) =>
  items
    .map((item) => ({ item, order: Math.random() }))
    .sort((a, b) => a.order - b.order)
    .map(({ item }) => item);

// The order changes on every refresh, so people keep meeting new places.
const KigaliPlaces = ({ refreshKey }) => {
  const navigation = useNavigation();
  const [places, setPlaces] = useState([]);

  useEffect(() => {
    let isMounted = true;
    apiService.tourism
      .getEntries()
      .then((response) => {
        if (!isMounted) return;
        const everyday = (response.data?.data || []).filter(
          (entry) => !entry.tags?.includes("upscale"),
        );
        setPlaces(shuffle(everyday));
      })
      .catch((error) => console.log(`Kigali places request failed: ${error.message}`));
    return () => {
      isMounted = false;
    };
  }, [refreshKey]);

  return ROWS.map((row) => {
    const items = places.filter((place) => place.tags?.includes(row.tag)).slice(0, MAX_PLACES);
    if (items.length === 0) return null;
    return (
      <View key={row.tag}>
        <View style={styles.headerRow}>
          <Text style={styles.sectionTitle}>{row.title}</Text>
          <TouchableOpacity onPress={() => navigation.navigate("Attractions", { category: row.category })}>
            <Text style={styles.seeAll}>See all</Text>
          </TouchableOpacity>
        </View>
        <FlatList
          horizontal
          data={items}
          keyExtractor={(place) => String(place.id)}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.list}
          renderItem={({ item }) => (
            <TouchableOpacity
              style={styles.card}
              activeOpacity={0.85}
              onPress={() => navigation.navigate("Attractions", { search: item.name })}
            >
              {item.photos?.[0] ? (
                <Image source={{ uri: item.photos[0] }} style={styles.photo} />
              ) : (
                <Ionicons name={row.icon} size={24} color="#1995AD" />
              )}
              <Text style={styles.name} numberOfLines={2}>
                {item.name}
              </Text>
              <Text style={styles.location} numberOfLines={2}>
                {item.location}
              </Text>
            </TouchableOpacity>
          )}
        />
      </View>
    );
  });
};

export default KigaliPlaces;

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    marginTop: 30,
    marginHorizontal: 15,
  },
  sectionTitle: { fontSize: 23, fontWeight: "500", fontFamily: "Inter", color: "black" },
  seeAll: { fontSize: 15, fontWeight: "600", color: "#1995AD" },
  list: { gap: 12, paddingHorizontal: 15, paddingTop: 16 },
  card: {
    width: 170,
    minHeight: 130,
    padding: 14,
    gap: 6,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E5EEF0",
    backgroundColor: "white",
  },
  photo: { width: "100%", height: 90, borderRadius: 8, backgroundColor: "#E1E6EA" },
  name: { fontSize: 16, fontWeight: "700", color: "#1A1A1A" },
  location: { fontSize: 13, lineHeight: 18, color: "#66777B" },
});
