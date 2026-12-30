import React from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useNavigation } from "@react-navigation/native";

const CHOICES = [
  { length: "cafe", label: "Find a café" },
  { length: "half", label: "Half a day" },
  { length: "full", label: "Whole day" },
  { length: "evening", label: "Evening" },
];

const DayOutCard = ({ style }) => {
  const navigation = useNavigation();
  return (
    <View style={[styles.card, style]}>
      <View style={styles.titleRow}>
        <Ionicons name="cafe" size={22} color="white" />
        <Text style={styles.title}>Going out in Kigali?</Text>
      </View>
      <Text style={styles.text}>Get a plan with somewhere you haven't been yet.</Text>
      <View style={styles.choices}>
        {CHOICES.map(({ length, label }) => (
          <TouchableOpacity
            key={length}
            style={styles.choice}
            activeOpacity={0.85}
            onPress={() => navigation.navigate("Day Out", { length })}
          >
            <Text style={styles.choiceText}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
};

export default DayOutCard;

const styles = StyleSheet.create({
  card: { marginHorizontal: 15, marginTop: 24, padding: 18, borderRadius: 16, backgroundColor: "#176E80" },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  title: { fontSize: 21, fontWeight: "700", color: "white" },
  text: { fontSize: 15, lineHeight: 21, color: "#E8F7FA", marginTop: 6 },
  choices: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 14 },
  choice: { paddingHorizontal: 14, paddingVertical: 11, borderRadius: 20, backgroundColor: "white" },
  choiceText: { fontSize: 14, fontWeight: "700", color: "#176E80" },
});
