import React, { useCallback, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  RefreshControl,
  SafeAreaView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import apiService from "../services/api";
import { countNights, fromDateKey } from "../utils/stay";

const formatDay = (value) =>
  fromDateKey(value).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

// Reminders worked out from the person's own bookings.
const toNotice = (booking) => {
  const hotel = booking.hotel_name || "your booking";
  if (booking.payment_status === "pending") {
    return {
      icon: "card-outline",
      title: `Finish paying for ${hotel}`,
      text: "Your rooms are held for 30 minutes. The payment link is in your email.",
    };
  }
  if (booking.payment_status !== "completed") return null;

  const days = countNights(new Date(), fromDateKey(booking.check_in_date));
  const when = days <= 0 ? "You are staying now" : days === 1 ? "Check-in is tomorrow" : `Check-in is in ${days} days`;
  return {
    icon: "bed-outline",
    title: hotel,
    text: `${when}. ${formatDay(booking.check_in_date)} to ${formatDay(booking.check_out_date)}.`,
  };
};

const NotificationScreen = () => {
  const navigation = useNavigation();
  const [notices, setNotices] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);

  const loadNotices = useCallback(async () => {
    try {
      const response = await apiService.bookings.getMyBookings("upcoming");
      const bookings = response.data?.data?.bookings || [];
      setNotices(
        bookings
          .map((booking) => ({ id: booking.id, notice: toNotice(booking) }))
          .filter((item) => item.notice),
      );
      setLoadFailed(false);
    } catch (error) {
      setLoadFailed(true);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadNotices();
    }, [loadNotices]),
  );

  if (isLoading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#1995AD" />
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <FlatList
        data={notices}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={false} onRefresh={loadNotices} />}
        ListEmptyComponent={
          <Text style={styles.empty}>
            {loadFailed
              ? "We could not load your notifications. Pull down to try again."
              : "Nothing yet. Reminders about your trips will appear here."}
          </Text>
        }
        renderItem={({ item }) => (
          <TouchableOpacity style={styles.card} onPress={() => navigation.navigate("Bookings")}>
            <Ionicons name={item.notice.icon} size={24} color="#1995AD" />
            <View style={styles.cardText}>
              <Text style={styles.title}>{item.notice.title}</Text>
              <Text style={styles.text}>{item.notice.text}</Text>
            </View>
          </TouchableOpacity>
        )}
      />
    </SafeAreaView>
  );
};

export default NotificationScreen;

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#F8FAFB" },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  list: { padding: 16, paddingTop: 60, gap: 12 },
  empty: { textAlign: "center", color: "#666", fontSize: 16, lineHeight: 23, marginTop: 80 },
  card: {
    flexDirection: "row",
    gap: 14,
    padding: 16,
    borderRadius: 12,
    backgroundColor: "white",
    borderWidth: 1,
    borderColor: "#E9E9E9",
  },
  cardText: { flex: 1 },
  title: { fontSize: 16, fontWeight: "600", color: "#1A1A1A" },
  text: { fontSize: 14, color: "#666", lineHeight: 20, marginTop: 4 },
});
