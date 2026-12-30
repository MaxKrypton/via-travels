import {
  StyleSheet,
  Text,
  View,
  Image,
  Dimensions,
  FlatList,
  Button,
  Pressable,
  TouchableOpacity,
  Modal,
  StatusBar,
  Linking,
} from "react-native";
import React, { useCallback, useState, useContext, useEffect } from "react";
import { LinearGradient } from "expo-linear-gradient";
import Animated, {
  interpolate,
  useAnimatedRef,
  useAnimatedStyle,
  useScrollViewOffset,
} from "react-native-reanimated";
import Entypo from "@expo/vector-icons/Entypo";
import FontAwesome from "@expo/vector-icons/FontAwesome";
import Reviews from "../components/Reviews";
import { useNavigation } from "@react-navigation/native";
import AuthContext from "../context/AuthContext";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import RoomComponent from "../components/RoomComponent";
import MapLocation from "../components/MapLocation";
import Loading from "./LoadingScreen";
import { WebView } from "react-native-webview";
import { useCurrency } from "../context/CurrencyContext";
import apiService from "../services/api";

const { width } = Dimensions.get("window");
const IMG_HEIGHT = 350;

// Seed data uses made-up addresses such as info@viatravels.test. Never show those to a guest.
const realValue = (value) => (value && !/\.(test|example)\b/i.test(value) ? value : null);

const HotelProfile = ({ route }) => {
  const [isloading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [details, setDetails] = useState({});
  const { currentID, setCurrentID } = useContext(AuthContext);
  const hotelId = route?.params?.hotelId || currentID;
  const [hotelName, setHotelName] = useState();
  const [adresse, setAdresse] = useState();
  const [summary, setSummary] = useState("");
  const [rate, setRate] = useState(0);
  const [reviewAverage, setReviewAverage] = useState(null);
  const [reviewCount, setReviewCount] = useState(0);
  const [room, setRoom] = useState();
  const [latitude, setLatitude] = useState(0);
  const [longitude, setLongitude] = useState(0);
  const [location, setLocation] = useState({
    latitude: 0,
    longitude: 0,
    latitudeDelta: 0.02,
    longitudeDelta: 0.02,
  });
  const [bg, setBg] = useState();
  const [media, setMedia] = useState();
  const [roomInfo, setRoomInfo] = useState();
  const [basePrice, setBaseprice] = useState();
  const [baseCurrency, setBaseCurrency] = useState("RWF");
  const [menu, setMenu] = useState();
  const [email, setEmail] = useState();
  const [phone, setPhone] = useState();
  const { formatPrice } = useCurrency();

  // Gallery and Reviews read the hotel from here.
  useEffect(() => {
    if (hotelId && hotelId !== currentID) setCurrentID(hotelId);
  }, [hotelId]);

  const loadHotel = useCallback(() => {
    let isCurrent = true;
    setIsLoading(true);
    setLoadError(null);

    apiService.hotels
      .getById(hotelId)
      .then((response) => {
        if (!isCurrent) return;
        const hotelDetails = response.data?.data;
        if (!hotelDetails) throw new Error("Hotel not found");
        setDetails(hotelDetails);
        setHotelName(hotelDetails.name);
        setAdresse(hotelDetails.street_address);
        setSummary(hotelDetails.long_description || hotelDetails.short_description || "");
        setRate(hotelDetails.star_rating);
        setReviewAverage(hotelDetails.reviewAverage);
        setReviewCount(hotelDetails.reviewCount || 0);
        setRoom(hotelDetails.total_rooms);
        setMedia(hotelDetails.media);
        setRoomInfo(hotelDetails.rooms);
        setEmail(realValue(hotelDetails.business_email));
        setPhone(realValue(hotelDetails.business_mobile || hotelDetails.business_contact_mobile));

        const lat = Number(hotelDetails.latitude);
        const lng = Number(hotelDetails.longitude);

        setLatitude(lat);
        setLongitude(lng);

        setLocation({
          latitude: lat,
          longitude: lng,
          longitudeDelta: 0.02,
          latitudeDelta: 0.02,
        });

        setBg(hotelDetails.media?.[0]?.url);
        const cheapest = [...(hotelDetails.rooms || [])]
          .filter((item) => Number(item.roomFee) > 0)
          .sort((a, b) => Number(a.roomFee) - Number(b.roomFee))[0];
        setBaseprice(cheapest?.roomFee);
        setBaseCurrency(cheapest?.currency || "RWF");
        setMenu(realValue(hotelDetails.menu_download_url));
        setIsLoading(false);
      })
      .catch((error) => {
        if (!isCurrent) return;
        console.log("Hotel request failed:", error.message);
        setLoadError(
          error.response?.status === 404
            ? "We could not find this hotel."
            : error.response
              ? "Something went wrong on our side while loading this hotel. Please try again soon."
              : "We could not load this hotel. Check your connection and try again.",
        );
        setIsLoading(false);
      });

    return () => {
      isCurrent = false;
    };
  }, [hotelId]);

  useEffect(() => loadHotel(), [loadHotel]);

  const navigation = useNavigation();

  // Scroll Animation
  const scrollRef = useAnimatedRef();
  const scrollOffset = useScrollViewOffset(scrollRef);
  const ImageAnimatedStyle = useAnimatedStyle(() => {
    return {
      transform: [
        {
          translateY: interpolate(
            scrollOffset.value,
            [-IMG_HEIGHT, 0, IMG_HEIGHT],
            [-IMG_HEIGHT / 2, 0, IMG_HEIGHT * 0.4],
          ),
        },
        {
          scale: interpolate(
            scrollOffset.value,
            [-IMG_HEIGHT, 0, IMG_HEIGHT],
            [2, 1, 1],
          ),
        },
      ],
    };
  });

  const SectionDivider = () => <View style={styles.divider} />;

  const InfoCard = ({ children, style }) => (
    <View style={[styles.card, style]}>{children}</View>
  );

  // Say that it failed, instead of drawing a hotel page with nothing in it.
  if (loadError) {
    return (
      <View style={styles.errorContainer}>
        <MaterialCommunityIcons name="cloud-alert" size={56} color="#1995AD" />
        <Text style={styles.errorText}>{loadError}</Text>
        <TouchableOpacity style={styles.retryButton} onPress={loadHotel}>
          <Text style={styles.retryText}>Try again</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const hasMap = Number.isFinite(latitude) && Number.isFinite(longitude) && (latitude !== 0 || longitude !== 0);
  const place = [adresse, details.city, details.province].filter(
    (part, index, all) => part && all.indexOf(part) === index,
  );
  const facts = [
    ["Type", details.property_type],
    ["Official rating", Number(rate) > 0 ? `${Number(rate)} stars` : null],
    ["Rooms", room],
    ["Built", details.built_year],
    ["Renovated", details.last_renovation_year],
    ["Payment", Array.isArray(details.payment_options) &&
        details.payment_options.map((option) => (option === "Momo" ? "Mobile Money" : option)).join(", ")],
    ["Cancellation", details.cancellation_policy],
  ].filter(([, value]) => value);

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" />
      <Modal visible={isloading} animationType="fade">
        <Loading />
      </Modal>
      <Animated.ScrollView ref={scrollRef} scrollEventThrottle={16}>
        <View style={styles.imageContainer}>
          <Animated.Image
            source={bg ? { uri: bg } : undefined}
            style={[styles.image, ImageAnimatedStyle]}
          />
          <LinearGradient
            style={styles.imageGradient}
            colors={["transparent", "rgba(0,0,0,0.7)"]}
          />
        </View>

        <View style={styles.content}>
          {/* Header Section */}
          <InfoCard style={styles.headerCard}>
            <View style={styles.hotelTitleRow}>
              <Text style={styles.hotelName} numberOfLines={3}>
                {hotelName}
              </Text>
              {!!rate && (
                <View style={styles.ratingPill}>
                  <FontAwesome name="star" size={13} color="#F9A825" />
                  <Text style={styles.ratingPillText}>{rate}</Text>
                </View>
              )}
            </View>

            <View style={styles.locationRow}>
              <Entypo name="location" size={20} color="#1995AD" />
              <Text style={styles.address} numberOfLines={2}>
                {place.join(", ")}
              </Text>
            </View>

            <View style={styles.headerFooterRow}>
              <View style={styles.roomPill}>
                <MaterialCommunityIcons
                  name="bed-king-outline"
                  size={18}
                  color="#1995AD"
                />
                <Text style={styles.roomPillText}>
                  {room ? `${room} rooms` : "Hotel"}
                </Text>
              </View>

              <View style={styles.priceContainer}>
                {!!basePrice && <Text style={styles.priceEyebrow}>From</Text>}
                <Text style={styles.price}>
                  {basePrice ? formatPrice(basePrice, baseCurrency) : "Price not set"}
                </Text>
                {!!basePrice && <Text style={styles.priceLabel}>per night</Text>}
              </View>
            </View>
          </InfoCard>

          {/* Summary Section */}
          <InfoCard>
            <Text style={styles.sectionTitle}>About</Text>
            <Text style={styles.summaryText}>
              {summary || "This hotel has not added a description yet."}
            </Text>

            {facts.map(([label, value]) => (
              <View key={label} style={styles.factRow}>
                <Text style={styles.factLabel}>{label}</Text>
                <Text style={styles.factValue}>{value}</Text>
              </View>
            ))}

            {(email || phone) && (
              <View style={styles.contactInfo}>
                {!!email && (
                  <TouchableOpacity
                    style={styles.contactRow}
                    onPress={() => Linking.openURL(`mailto:${email}`).catch(() => {})}
                  >
                    <Entypo name="mail" size={18} color="#1995AD" />
                    <Text style={styles.contactLabel}>Email:</Text>
                    <Text style={styles.contactValue}>{email}</Text>
                  </TouchableOpacity>
                )}
                {!!phone && (
                  <TouchableOpacity
                    style={styles.contactRow}
                    onPress={() => Linking.openURL(`tel:${phone}`).catch(() => {})}
                  >
                    <Entypo name="phone" size={18} color="#1995AD" />
                    <Text style={styles.contactLabel}>Phone:</Text>
                    <Text style={styles.contactValue}>{phone}</Text>
                  </TouchableOpacity>
                )}
              </View>
            )}
          </InfoCard>

          {/* Rating Section */}
          <InfoCard>
            <Text style={styles.sectionTitle}>Ratings & Reviews</Text>
            {reviewCount > 0 ? (
              <View style={styles.ratingContainer}>
                <Text style={styles.ratingNumber}>{reviewAverage}</Text>
                <View>
                  <View style={styles.starsContainer}>
                    {[1, 2, 3, 4, 5].map((value) => (
                      <FontAwesome
                        key={value}
                        name="star"
                        size={20}
                        color={value <= Math.round(reviewAverage) ? "#FFB800" : "#D7DCE2"}
                        style={styles.starIcon}
                      />
                    ))}
                  </View>
                  <Text style={styles.ratingLabel}>
                    From {reviewCount} {reviewCount === 1 ? "guest review" : "guest reviews"}
                  </Text>
                </View>
              </View>
            ) : (
              <Text style={styles.ratingLabel}>
                No guest reviews yet. Guests can review after their stay.
              </Text>
            )}
          </InfoCard>

          {/* Photos Section */}
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Photos</Text>
              <TouchableOpacity onPress={() => navigation.navigate("Gallery")}>
                <Text style={styles.seeAllButton}>See all</Text>
              </TouchableOpacity>
            </View>
            <FlatList
              data={media}
              horizontal={true}
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.photoList}
              renderItem={({ item }) => (
                <View style={styles.photoContainer}>
                  <Image source={{ uri: `${item.url}` }} style={styles.photo} />
                </View>
              )}
            />
          </View>

          {/* Available Rooms */}
          <View style={styles.section}>
            <View style={styles.roomHeader}>
              <Text style={styles.sectionTitle}>Rooms</Text>
              {roomInfo?.length === 0 && (
                <Text style={styles.ratingLabel}>None listed yet</Text>
              )}
            </View>
            <RoomComponent roomInfo={roomInfo} />
          </View>

          {/* Map Location */}
          {hasMap && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Location</Text>
            <View style={styles.mapContainer}>
              <MapLocation location={location} name={hotelName} />
            </View>
          </View>
          )}

          {/* Reviews Section */}
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Guest Reviews</Text>
              <TouchableOpacity onPress={() => navigation.navigate("Reviews")}>
                <Text style={styles.seeAllButton}>See all</Text>
              </TouchableOpacity>
            </View>
            <Reviews hotelId={hotelId} limit={2} />
          </View>

          {/* Hotel Menu */}
          {menu ? (
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Hotel Menu</Text>
              <View style={styles.menuContainer}>
                <WebView source={{ uri: menu }} style={styles.webview} />
              </View>
            </View>
          ) : null}

          {/* Booking Button: only when there is a room with a price to book */}
          {basePrice ? (
            <TouchableOpacity
              style={styles.bookButton}
              onPress={() => navigation.navigate("Booking", { hotelId })}
              activeOpacity={0.8}
            >
              <LinearGradient
                colors={["#1995AD", "#148899"]}
                style={styles.bookGradient}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 0 }}
              >
                <Text style={styles.bookButtonText}>Book Now</Text>
                <MaterialCommunityIcons
                  name="arrow-right"
                  size={24}
                  color="white"
                />
              </LinearGradient>
            </TouchableOpacity>
          ) : (
            <View style={styles.notBookable}>
              <Text style={styles.notBookableTitle}>Not bookable in the app yet</Text>
              <Text style={styles.ratingLabel}>
                {email || phone ? "You can contact the hotel directly above." : "We are working on adding this hotel."}
              </Text>
            </View>
          )}
        </View>
      </Animated.ScrollView>
    </View>
  );
};

export default HotelProfile;

const styles = StyleSheet.create({
  notBookable: { marginHorizontal: 20, marginBottom: 40, padding: 18, borderRadius: 12, backgroundColor: "#F0FAFC", gap: 6 },
  notBookableTitle: { fontSize: 17, fontWeight: "700", color: "#176E80" },
  errorContainer: { flex: 1, alignItems: "center", justifyContent: "center", padding: 32, gap: 16, backgroundColor: "#F8FAFB" },
  errorText: { fontSize: 17, lineHeight: 24, color: "#555", textAlign: "center" },
  retryButton: { paddingHorizontal: 28, paddingVertical: 14, borderRadius: 12, backgroundColor: "#1995AD" },
  retryText: { color: "#FFFFFF", fontSize: 16, fontWeight: "700" },
  factRow: { flexDirection: "row", gap: 16, paddingVertical: 10, borderTopWidth: 1, borderTopColor: "#EEF1F3" },
  factLabel: { width: 110, fontSize: 15, color: "#777" },
  factValue: { flex: 1, fontSize: 15, lineHeight: 21, color: "#1A1A1A" },
  container: {
    flex: 1,
    backgroundColor: "#F8FAFB",
  },
  imageContainer: {
    position: "relative",
  },
  image: {
    width,
    height: IMG_HEIGHT,
  },
  imageGradient: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    height: IMG_HEIGHT / 2,
  },
  content: {
    flex: 1,
    backgroundColor: "#F8FAFB",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    marginTop: -24,
    paddingTop: 8,
  },
  card: {
    backgroundColor: "#FFFFFF",
    marginHorizontal: 16,
    marginVertical: 8,
    padding: 20,
    borderRadius: 16,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
  },
  headerCard: {
    marginTop: 16,
  },
  hotelTitleRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 12,
  },
  hotelName: {
    flex: 1,
    fontSize: 28,
    fontWeight: "800",
    color: "#1A1A1A",
    lineHeight: 34,
  },
  ratingPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: "#FFF7E0",
  },
  ratingPillText: {
    fontSize: 13,
    fontWeight: "700",
    color: "#8A5A00",
  },
  locationRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginTop: 14,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: "#EEF1F3",
  },
  address: {
    fontSize: 16,
    color: "#666",
    marginLeft: 8,
    flex: 1,
    lineHeight: 23,
  },
  headerFooterRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
    marginTop: 16,
  },
  roomPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: 999,
    backgroundColor: "#F0FAFC",
  },
  roomPillText: {
    fontSize: 14,
    fontWeight: "700",
    color: "#176E80",
  },
  priceContainer: {
    alignItems: "flex-end",
    flexShrink: 1,
    minWidth: 150,
  },
  priceEyebrow: {
    fontSize: 12,
    fontWeight: "700",
    color: "#8A8A8A",
    textTransform: "uppercase",
  },
  price: {
    fontSize: 20,
    fontWeight: "800",
    color: "#1995AD",
    lineHeight: 36,
  },
  priceLabel: {
    fontSize: 14,
    color: "#999",
    marginTop: 4,
  },
  divider: {
    height: 1,
    backgroundColor: "#E8E8E8",
    marginVertical: 16,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: "600",
    color: "#1A1A1A",
    marginBottom: 16,
  },
  summaryText: {
    fontSize: 15,
    lineHeight: 24,
    color: "#555",
    marginBottom: 20,
  },
  contactInfo: {
    marginTop: 12,
    backgroundColor: "#F8FAFB",
    padding: 16,
    borderRadius: 12,
    gap: 12,
  },
  contactRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  contactLabel: {
    fontSize: 15,
    fontWeight: "600",
    color: "#1995AD",
    marginLeft: 8,
    marginRight: 8,
  },
  contactValue: {
    fontSize: 15,
    color: "#333",
    flex: 1,
  },
  ratingContainer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 20,
  },
  ratingNumber: {
    fontSize: 48,
    fontWeight: "700",
    color: "#1995AD",
  },
  starsContainer: {
    flexDirection: "row",
    marginTop: 8,
    marginBottom: 8,
  },
  starIcon: {
    marginHorizontal: 2,
  },
  ratingLabel: {
    fontSize: 13,
    color: "#666",
  },
  section: {
    marginHorizontal: 16,
    marginVertical: 12,
  },
  sectionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 16,
  },
  seeAllButton: {
    fontSize: 15,
    color: "#1995AD",
    fontWeight: "600",
  },
  photoList: {
    paddingRight: 16,
  },
  photoContainer: {
    marginRight: 12,
    borderRadius: 12,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  photo: {
    width: 240,
    height: 180,
    borderRadius: 12,
  },
  roomHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 16,
  },
  mapContainer: {
    borderRadius: 16,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  menuContainer: {
    height: 500,
    borderRadius: 16,
    overflow: "hidden",
    backgroundColor: "#FFFFFF",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  webview: {
    flex: 1,
  },
  bookButton: {
    marginHorizontal: 16,
    marginVertical: 24,
    marginBottom: 40,
    borderRadius: 16,
    overflow: "hidden",
    shadowColor: "#1995AD",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 5,
  },
  bookGradient: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 18,
    gap: 8,
  },
  bookButtonText: {
    color: "#FFFFFF",
    fontSize: 18,
    fontWeight: "700",
    letterSpacing: 0.5,
  },
});
