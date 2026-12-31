import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  SafeAreaView,
  ScrollView,
  Share,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import apiService from "../services/api";
import { useCurrency } from "../context/CurrencyContext";
import useVisitedPlaces from "../hooks/useVisitedPlaces";
import { getContactAction, openContact } from "../utils/contact";
import {
  LENGTHS,
  MOODS,
  getBlurb,
  getCostNote,
  getDayNote,
  getDirectionsUrl,
  getHours,
  getShareText,
  getSlots,
  pickPlace,
  planDay,
} from "../utils/dayOut";

const SLOT_ICONS = {
  coffee: "cafe-outline",
  lunch: "restaurant-outline",
  dinner: "restaurant-outline",
  morning: "walk-outline",
  afternoon: "sunny-outline",
  night: "moon-outline",
};

const getDateLabel = (date, weekday = "short") =>
  `${date.toLocaleDateString("en-US", { weekday })} ${date.getDate()}`;

const getNextDays = () =>
  Array.from({ length: 7 }, (_, offset) => {
    const now = new Date();
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    return { key: offset, date, label: ["Today", "Tomorrow"][offset] ?? getDateLabel(date) };
  });

const DayOutScreen = ({ route }) => {
  const { formatPrice } = useCurrency();
  const [visited, saveVisited] = useVisitedPlaces();
  const days = useMemo(getNextDays, []);

  const [places, setPlaces] = useState(null);
  const [hasFailed, setHasFailed] = useState(false);
  const [length, setLength] = useState(route?.params?.length ?? "half");
  // From mid-afternoon a daytime plan is for tomorrow.
  const [dayKey, setDayKey] = useState(() => (new Date().getHours() >= 15 && length !== "evening" ? 1 : 0));
  const [mood, setMood] = useState(null);
  const [cheap, setCheap] = useState(false);
  const [stops, setStops] = useState({});
  const [rejected, setRejected] = useState({});

  const { date } = days[dayKey];
  const slots = getSlots(length);
  const chosen = slots.map((slot) => stops[slot.key]).filter(Boolean);
  const isReady = places !== null && visited !== null;

  const load = useCallback(async () => {
    setHasFailed(false);
    try {
      const response = await apiService.tourism.getEntries();
      setPlaces(response.data?.data || []);
    } catch (error) {
      console.log(`Day out places request failed: ${error.message}`);
      setHasFailed(true);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const makePlan = () => {
    setRejected({});
    setStops(planDay(places, length, { date, mood, cheap, visited }));
  };

  // A new plan when the person changes what they want, not when they tick off a place.
  useEffect(() => {
    if (isReady) makePlan();
  }, [isReady, dayKey, length, mood, cheap]);

  const swap = (slot, visitedIds = visited) => {
    const others = slots.filter((other) => other.key !== slot.key).map((other) => stops[other.key]).filter(Boolean);
    const seen = [...(rejected[slot.key] || []), stops[slot.key].id];
    const next = pickPlace(places, slot, { date, mood, cheap, visited: visitedIds }, others, seen);
    // Everything has been shown once: start the round again, skipping only the current place.
    setRejected({ ...rejected, [slot.key]: next && seen.includes(next.id) ? [stops[slot.key].id] : seen });
    setStops({ ...stops, [slot.key]: next });
  };

  const markVisited = (slot) => {
    apiService.tourism.countSeen(stops[slot.key].id, "visited");
    const ids = [...new Set([...visited, stops[slot.key].id])];
    saveVisited(ids);
    swap(slot, ids);
  };

  const forgetVisited = () =>
    Alert.alert("Forget where you've been?", "Those places can be suggested again.", [
      { text: "Keep", style: "cancel" },
      { text: "Forget", style: "destructive", onPress: () => saveVisited([]) },
    ]);

  const share = () => {
    chosen.forEach((place) => apiService.tourism.countSeen(place.id, "plan"));
    return Share.share({ message: getShareText(`Kigali, ${getDateLabel(date, "long")}`, slots, stops) }).catch(() => {});
  };

  const openDirections = (place) => {
    apiService.tourism.countSeen(place.id, "directions");
    Linking.openURL(getDirectionsUrl(place)).catch(() => {});
  };

  const contactPlace = (place, contact) => {
    apiService.tourism.countSeen(place.id, "contact");
    openContact(contact);
  };

  const dayNote = getDayNote(date);

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Text style={styles.title}>Going out in Kigali?</Text>
        <Text style={styles.subtitle}>Pick a few things and we'll suggest somewhere you haven't been.</Text>

        <Chips label="When" options={days} value={dayKey} onChange={setDayKey} />
        <Chips label="How long" options={LENGTHS} value={length} onChange={setLength} />
        {length !== "cafe" && <Chips label="Mood" options={MOODS} value={mood} onChange={setMood} />}

        <View style={styles.cheapRow}>
          <Text style={styles.cheapText}>Keep it cheap</Text>
          <Switch
            value={cheap}
            onValueChange={setCheap}
            trackColor={{ true: "#1995AD" }}
            accessibilityLabel="Keep it cheap"
          />
        </View>

        {!!dayNote && (
          <View style={styles.note}>
            <Ionicons name="information-circle-outline" size={20} color="#176E80" />
            <Text style={styles.noteText}>{dayNote}</Text>
          </View>
        )}

        {hasFailed && (
          <View style={styles.message}>
            <Text style={styles.messageText}>We couldn't load the places. Check your connection.</Text>
            <TouchableOpacity style={styles.mainButton} onPress={load}>
              <Text style={styles.mainButtonText}>Try again</Text>
            </TouchableOpacity>
          </View>
        )}
        {!hasFailed && !isReady && <ActivityIndicator size="large" color="#1995AD" style={styles.message} />}
        {isReady && chosen.length === 0 && (
          <Text style={[styles.message, styles.messageText]}>We don't have places for this yet. Try another choice.</Text>
        )}

        {slots.map((slot) => {
          const place = stops[slot.key];
          if (!place) return null;
          const contact = getContactAction(place.bookingContact);
          return (
            <View key={slot.key} style={styles.card}>
              <View style={styles.cardTop}>
                <Ionicons name={SLOT_ICONS[slot.key]} size={18} color="#1995AD" />
                <Text style={styles.slot}>
                  {slot.time} · {slot.title}
                </Text>
                <TouchableOpacity
                  style={styles.swap}
                  onPress={() => swap(slot)}
                  accessibilityLabel={`Swap ${place.name}`}
                >
                  <Ionicons name="shuffle" size={17} color="#176E80" />
                  <Text style={styles.swapText}>Swap</Text>
                </TouchableOpacity>
              </View>
              <Text style={styles.name}>{place.name}</Text>
              <Text style={styles.location}>{place.location}</Text>
              {!!getHours(place, date) && (
                <Text style={styles.hours}>Open {getHours(place, date).replace("-", " to ")}</Text>
              )}
              <Text style={styles.blurb}>{getBlurb(place)}</Text>
              <View style={styles.actions}>
                <Action label="Directions" onPress={() => openDirections(place)} />
                {!!contact && <Action label={contact.label} onPress={() => contactPlace(place, contact)} />}
                {visited.includes(place.id) ? (
                  <Text style={styles.beenText}>You've been here</Text>
                ) : (
                  <Action label="Been here" onPress={() => markVisited(slot)} />
                )}
              </View>
            </View>
          );
        })}

        {chosen.length > 0 && (
          <>
            <Text style={styles.cost}>{getCostNote(chosen, formatPrice)}</Text>
            <TouchableOpacity style={styles.mainButton} onPress={makePlan}>
              <Text style={styles.mainButtonText}>Show me another plan</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.secondButton} onPress={share}>
              <Text style={styles.secondButtonText}>Send to friends</Text>
            </TouchableOpacity>
          </>
        )}
        {visited?.length > 0 && (
          <TouchableOpacity onPress={forgetVisited}>
            <Text style={styles.forget}>
              You've been to {visited.length} {visited.length === 1 ? "place" : "places"}. Start over
            </Text>
          </TouchableOpacity>
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const Chips = ({ label, options, value, onChange }) => (
  <View style={styles.group}>
    <Text style={styles.groupLabel}>{label}</Text>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
      {options.map((option) => {
        const isActive = option.key === value;
        return (
          <TouchableOpacity
            key={String(option.key)}
            style={[styles.chip, isActive && styles.chipActive]}
            onPress={() => onChange(option.key)}
            accessibilityState={{ selected: isActive }}
          >
            <Text style={[styles.chipText, isActive && styles.chipTextActive]}>{option.label}</Text>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  </View>
);

const Action = ({ label, onPress }) => (
  <TouchableOpacity onPress={onPress} hitSlop={8}>
    <Text style={styles.actionText}>{label}</Text>
  </TouchableOpacity>
);

export default DayOutScreen;

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#F7F7F7" },
  content: { padding: 16, paddingBottom: 40 },
  title: { fontSize: 26, fontWeight: "800", color: "#102A30" },
  subtitle: { fontSize: 15, lineHeight: 21, color: "#56686D", marginTop: 6 },
  group: { marginTop: 18 },
  groupLabel: { fontSize: 14, fontWeight: "700", color: "#102A30", marginBottom: 8 },
  chips: { gap: 8, paddingRight: 16 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#D5E2E5",
    backgroundColor: "white",
  },
  chipActive: { backgroundColor: "#176E80", borderColor: "#176E80" },
  chipText: { fontSize: 14, color: "#3E4F54" },
  chipTextActive: { color: "white", fontWeight: "700" },
  cheapRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 18 },
  cheapText: { fontSize: 15, fontWeight: "600", color: "#102A30" },
  note: { flexDirection: "row", gap: 8, marginTop: 16, padding: 12, borderRadius: 12, backgroundColor: "#E8F7FA" },
  noteText: { flex: 1, fontSize: 14, lineHeight: 20, color: "#176E80" },
  message: { marginTop: 40 },
  messageText: { fontSize: 15, lineHeight: 21, color: "#56686D", textAlign: "center" },
  card: {
    marginTop: 14,
    padding: 16,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#E1EAEC",
    backgroundColor: "white",
  },
  cardTop: { flexDirection: "row", alignItems: "center", gap: 7 },
  slot: { flex: 1, fontSize: 14, fontWeight: "600", color: "#56686D" },
  swap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 16,
    backgroundColor: "#E8F7FA",
  },
  swapText: { fontSize: 14, fontWeight: "700", color: "#176E80" },
  name: { fontSize: 19, fontWeight: "800", color: "#102A30", marginTop: 8 },
  location: { fontSize: 14, color: "#66777B", marginTop: 2 },
  hours: { fontSize: 14, fontWeight: "600", color: "#2E7D32", marginTop: 4 },
  blurb: { fontSize: 15, lineHeight: 21, color: "#3E4F54", marginTop: 8 },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 20, marginTop: 14 },
  actionText: { fontSize: 14, fontWeight: "700", color: "#137F91" },
  beenText: { fontSize: 14, color: "#66777B" },
  cost: { fontSize: 14, lineHeight: 20, color: "#56686D", marginTop: 16 },
  mainButton: { marginTop: 16, paddingVertical: 15, borderRadius: 12, alignItems: "center", backgroundColor: "#176E80" },
  mainButtonText: { fontSize: 16, fontWeight: "700", color: "white" },
  secondButton: {
    marginTop: 10,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#176E80",
  },
  secondButtonText: { fontSize: 16, fontWeight: "700", color: "#176E80" },
  forget: { fontSize: 14, color: "#66777B", textAlign: "center", marginTop: 20 },
});
