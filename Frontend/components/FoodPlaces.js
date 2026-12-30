import React, { useEffect, useState } from "react";
import { FlatList, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useNavigation } from "@react-navigation/native";
import apiService from "../services/api";

const MAX_PLACES = 10;

// Cafés first, then restaurants. Hidden while there are none in the database.
const FoodPlaces = ({ refreshKey }) => {
  const navigation = useNavigation();
  const [places, setPlaces] = useState([]);

  useEffect(() => {
    let isMounted = true;
    apiService.tourism
      .getEntries("activity")
      .then((response) => {
        if (!isMounted) return;
        const food = (response.data?.data || []).filter((entry) => entry.tags?.includes("food-and-drink"));
        food.sort((a, b) => Number(b.tags.includes("cafe")) - Number(a.tags.includes("cafe")));
        setPlaces(food.slice(0, MAX_PLACES));
      })
      .catch((error) => console.log(`Food places request failed: ${error.message}`));
    return () => {
      isMounted = false;
    };
  }, [refreshKey]);

  if (places.length === 0) return null;

  const openAll = (name) => navigation.navigate("Attractions", { category: "food", search: name });

  return (
    <View>
      <View style={styles.headerRow}>
        <Text style={styles.sectionTitle}>Cafés & Restaurants</Text>
        <TouchableOpacity onPress={() => openAll()}>
          <Text style={styles.seeAll}>See all</Text>
        </TouchableOpacity>
      </View>
      <FlatList
        horizontal
        data={places}
        keyExtractor={(place) => String(place.id)}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.list}
        renderItem={({ item }) => (
          <TouchableOpacity style={styles.card} activeOpacity={0.85} onPress={() => openAll(item.name)}>
            <Ionicons
              name={item.tags.includes("cafe") ? "cafe-outline" : "restaurant-outline"}
              size={24}
              color="#1995AD"
            />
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
};

export default FoodPlaces;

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
  name: { fontSize: 16, fontWeight: "700", color: "#1A1A1A" },
  location: { fontSize: 13, lineHeight: 18, color: "#66777B" },
});
