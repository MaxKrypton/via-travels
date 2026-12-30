import React from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useCurrency } from "../context/CurrencyContext";
import { fromDateKey } from "../utils/stay";

const shortDate = (key) =>
  fromDateKey(key).toLocaleDateString("en-US", { month: "short", day: "numeric" });

// "Days 2-3 of your plan" with a button that opens the booking for exactly those nights.
const BookStayButton = ({ hotel, stay, onPress }) => {
  const { formatPrice } = useCurrency();
  if (!hotel.fromPrice) return null;

  return (
    <View style={styles.wrap}>
      <View style={styles.info}>
        {!!stay && <Text style={styles.day}>{stay.label} of your plan</Text>}
        <Text style={styles.price}>From {formatPrice(hotel.fromPrice, hotel.currency)} a night</Text>
      </View>
      <TouchableOpacity style={styles.button} onPress={onPress} activeOpacity={0.85}>
        <Ionicons name="calendar" size={17} color="#FFFFFF" />
        <Text style={styles.buttonText}>
          {stay?.checkIn ? `Book ${shortDate(stay.checkIn)} to ${shortDate(stay.checkOut)}` : "Book this hotel"}
        </Text>
      </TouchableOpacity>
    </View>
  );
};

export default BookStayButton;

const styles = StyleSheet.create({
  wrap: { marginTop: 14, padding: 14, borderRadius: 12, backgroundColor: "#F0FAFC", gap: 12 },
  info: { gap: 3 },
  day: { fontSize: 15, fontWeight: "700", color: "#176E80" },
  price: { fontSize: 14, color: "#4F6367" },
  button: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 13,
    borderRadius: 10,
    backgroundColor: "#1995AD",
  },
  buttonText: { color: "#FFFFFF", fontSize: 15, fontWeight: "700" },
});
