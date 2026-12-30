import { FlatList, StyleSheet, Text, View } from "react-native";
import React, { useContext, useEffect, useState } from "react";
import { useNavigation } from "@react-navigation/native";
import DealCard from "./BestDealPlaces";
import AuthContext from "../context/AuthContext";
import apiService from "../services/api";

// Discounts that hotels are running today. Shows nothing when there are none.
const BestDeals = ({ refreshKey }) => {
  const navigation = useNavigation();
  const { setCurrentID } = useContext(AuthContext);
  const [deals, setDeals] = useState([]);

  useEffect(() => {
    let isMounted = true;
    apiService.discounts
      .getHotDeals()
      .then((response) => {
        if (isMounted) setDeals(response.data?.data || []);
      })
      .catch((error) => console.log(`Deals request failed: ${error.message}`));
    return () => {
      isMounted = false;
    };
  }, [refreshKey]);

  const openHotel = (hotelId) => {
    setCurrentID(hotelId);
    navigation.navigate("Hotel Profile");
  };

  if (deals.length === 0) return null;

  return (
    <View>
      <Text style={styles.sectionTitle}>Best Deals</Text>
      <FlatList
        horizontal
        style={{ paddingVertical: 5 }}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 20, paddingHorizontal: 12 }}
        data={deals}
        keyExtractor={(item) => item.hotelId}
        renderItem={({ item }) => <DealCard item={item} onPress={() => openHotel(item.hotelId)} />}
      />
    </View>
  );
};

export default BestDeals;

const styles = StyleSheet.create({
  sectionTitle: {
    color: "black",
    fontSize: 23,
    marginTop: 30,
    marginLeft: 15,
    fontFamily: "Inter",
    fontWeight: "500",
  },
});
