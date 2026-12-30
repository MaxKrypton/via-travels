import { FlatList, ImageBackground, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import React, { useContext, useMemo } from "react";
import { LinearGradient } from "expo-linear-gradient";
import { Ionicons } from "@expo/vector-icons";
import { useNavigation } from "@react-navigation/native";
import AuthContext from "../context/AuthContext";
import { useCurrency } from "../context/CurrencyContext";

const MAX_HOTELS = 8;

const TopHotels = () => {
  const navigation = useNavigation();
  const { hotelData } = useContext(AuthContext);
  const { convertPrice, formatPrice } = useCurrency();

  const topHotels = useMemo(() => {
    const price = (hotel) => (hotel.fromPrice ? convertPrice(hotel.fromPrice, hotel.currency) : Infinity);
    // Best reviewed first, then the most affordable. Hotels without a price come last.
    return (Array.isArray(hotelData) ? hotelData : [])
      .filter((hotel) => hotel.media?.[0]?.url)
      .sort((a, b) => {
        const reviews = (Number(b.reviewAverage) || 0) - (Number(a.reviewAverage) || 0);
        if (reviews !== 0) return reviews;
        return price(a) === price(b) ? 0 : price(a) - price(b);
      })
      .slice(0, MAX_HOTELS);
  }, [hotelData, convertPrice]);

  const openHotel = (hotelId) => {
    navigation.navigate("Hotel Profile", { hotelId });
  };

  if (topHotels.length === 0) return null;

  return (
    <View>
      <Text style={styles.sectionTitle}>Places to stay</Text>
      <FlatList
        data={topHotels}
        horizontal
        showsHorizontalScrollIndicator={false}
        keyExtractor={(hotel) => String(hotel.id)}
        contentContainerStyle={styles.list}
        renderItem={({ item }) => {
          const stars = item.starRating ?? item.star_rating;
          return (
            <TouchableOpacity activeOpacity={0.9} onPress={() => openHotel(item.id)}>
              <ImageBackground
                source={{ uri: item.media[0].url }}
                style={styles.card}
                imageStyle={styles.cardImage}
              >
                <LinearGradient
                  colors={["transparent", "rgba(0,0,0,0.8)"]}
                  style={styles.overlay}
                >
                  <Text style={styles.name} numberOfLines={1}>
                    {item.name}
                  </Text>
                  <View style={styles.row}>
                    <Text style={styles.detail} numberOfLines={1}>
                      {item.city}
                    </Text>
                    {item.reviewCount > 0 ? (
                      <Text style={styles.detail}>
                        <Ionicons name="star" size={13} color="#FFD700" /> {item.reviewAverage} (
                        {item.reviewCount})
                      </Text>
                    ) : (
                      !!Number(stars) && <Text style={styles.detail}>{Number(stars)}-star hotel</Text>
                    )}
                  </View>
                  {!!item.fromPrice && (
                    <Text style={styles.price}>
                      From {formatPrice(item.fromPrice, item.currency)} a night
                    </Text>
                  )}
                </LinearGradient>
              </ImageBackground>
            </TouchableOpacity>
          );
        }}
      />
    </View>
  );
};

export default TopHotels;

const styles = StyleSheet.create({
  sectionTitle: {
    color: "black",
    fontSize: 23,
    marginTop: 30,
    marginLeft: 15,
    fontFamily: "Inter",
    fontWeight: "500",
  },
  list: { gap: 14, paddingHorizontal: 15, paddingTop: 16 },
  card: { width: 300, height: 180 },
  cardImage: { borderRadius: 12, backgroundColor: "#E1E6EA" },
  overlay: { flex: 1, justifyContent: "flex-end", padding: 14, borderRadius: 12 },
  name: { color: "white", fontSize: 20, fontWeight: "700" },
  row: { flexDirection: "row", justifyContent: "space-between", gap: 10, marginTop: 4 },
  detail: { color: "white", fontSize: 14, flexShrink: 1 },
  price: { color: "white", fontSize: 15, fontWeight: "700", marginTop: 6 },
});
