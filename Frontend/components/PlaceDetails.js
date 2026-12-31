import React from "react";
import { Image, Linking, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { getHours } from "../utils/dayOut";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

// What the place added about itself in the dashboard. Shows nothing it has not filled in.
const PlaceDetails = ({ place }) => {
  const today = new Date();
  const hours = getHours(place, today);
  return (
    <View style={styles.wrap}>
      {place.photos?.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.photos}>
          {place.photos.map((url) => (
            <Image key={url} source={{ uri: url }} style={styles.photo} />
          ))}
        </ScrollView>
      )}
      {hours !== undefined && (
        <Text style={styles.line}>
          <Text style={styles.label}>{DAYS[today.getDay()]}: </Text>
          {hours ? hours.replace("-", " to ") : "closed"}
        </Text>
      )}
      {place.menu?.length > 0 && (
        <View>
          <Text style={styles.label}>Menu</Text>
          {place.menu.map((item, index) => (
            <View key={`${item.name}-${index}`} style={styles.menuRow}>
              <Text style={styles.menuName}>{item.name}</Text>
              <Text style={styles.line}>RWF {item.priceRwf.toLocaleString("en-US")}</Text>
            </View>
          ))}
        </View>
      )}
      {!!place.instagram && (
        <TouchableOpacity onPress={() => Linking.openURL(`https://instagram.com/${place.instagram}`).catch(() => {})}>
          <Text style={styles.link}>@{place.instagram} on Instagram</Text>
        </TouchableOpacity>
      )}
    </View>
  );
};

export default PlaceDetails;

const styles = StyleSheet.create({
  wrap: { gap: 14, marginBottom: 16 },
  photos: { gap: 10 },
  photo: { width: 220, height: 160, borderRadius: 12, backgroundColor: "#E1E6EA" },
  label: { fontSize: 15, fontWeight: "700", color: "#102A30" },
  line: { fontSize: 15, color: "#3E4F54" },
  menuRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: "#E5EEF0",
  },
  menuName: { flex: 1, fontSize: 15, color: "#1A1A1A" },
  link: { fontSize: 15, fontWeight: "700", color: "#137F91" },
});
