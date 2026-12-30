import {
  Text,
  View,
  SafeAreaView,
  StatusBar,
  TextInput,
  TouchableOpacity,
  ScrollView,
  RefreshControl,
} from "react-native";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Feather } from "@expo/vector-icons";
import styles from "../GlobalStyling";
import TrendingArea from "../components/BestDeals";
import { LinearGradient } from "expo-linear-gradient";
import LivePlaces from "../components/LivePlaces";
import SponsoredPost from "../components/SponsoredPost";
import { useFonts } from "expo-font";
import Ionicons from "@expo/vector-icons/Ionicons";
import Octicons from "@expo/vector-icons/Octicons";
import Entypo from "@expo/vector-icons/Entypo";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import { useContext } from "react";
import AuthContext from "../context/AuthContext";
import TopHotels from "../components/TopHotels";
import apiService from "../services/api";
import useAppReloadRefresh from "../hooks/useAppReloadRefresh";

const HomeScreen = () => {
  const navigation = useNavigation();
  const [loaded, error] = useFonts({
    Poppins: require("../assets/fonts/Poppins-Regular.ttf"),
    Inter: require("../assets/fonts/Inter-VariableFont_opsz,wght.ttf"),
  });
  const { saveHotelData } = useContext(AuthContext);
  const [posts, setPosts] = useState([]);
  const rawPostsRef = useRef([]);
  const lastFirstPostIdRef = useRef(null);

  const shufflePosts = useCallback((items) => {
    const shuffled = [...items];

    for (let index = shuffled.length - 1; index > 0; index -= 1) {
      const randomIndex = Math.floor(Math.random() * (index + 1));
      [shuffled[index], shuffled[randomIndex]] = [
        shuffled[randomIndex],
        shuffled[index],
      ];
    }

    if (shuffled.length > 1 && lastFirstPostIdRef.current === shuffled[0]?.id) {
      shuffled.push(shuffled.shift());
    }

    lastFirstPostIdRef.current = shuffled[0]?.id || null;
    return shuffled;
  }, []);

  const refreshSponsoredPosts = useCallback(
    (items) => {
      setPosts(shufflePosts(items));
    },
    [shufflePosts],
  );

  const fetchHomeData = useCallback(async () => {
    const [hotelResult, postResult] = await Promise.allSettled([
      apiService.hotels.getAll(),
      apiService.posts.getAll(),
    ]);

    if (hotelResult.status === "fulfilled") {
      saveHotelData(hotelResult.value.data?.data || []);
    } else {
      const message =
        hotelResult.reason?.response?.data?.message ||
        hotelResult.reason?.message ||
        "Unable to reach the hotels API";
      console.log(`Hotel request failed: ${message}`);
    }

    if (postResult.status === "fulfilled") {
      const fetchedPosts = postResult.value.data?.data || [];
      rawPostsRef.current = fetchedPosts;
      refreshSponsoredPosts(fetchedPosts);
    } else {
      const message =
        postResult.reason?.response?.data?.message ||
        postResult.reason?.message ||
        "Unable to reach the posts API";
      console.log(`Posts request failed: ${message}`);
    }
  }, [refreshSponsoredPosts, saveHotelData]);

  const { refreshing, onRefresh } = useAppReloadRefresh(fetchHomeData);

  useEffect(() => {
    fetchHomeData();
  }, [fetchHomeData]);

  useFocusEffect(
    useCallback(() => {
      if (rawPostsRef.current.length > 1) {
        refreshSponsoredPosts(rawPostsRef.current);
      }
    }, [refreshSponsoredPosts]),
  );

  if (!loaded && !error) {
    return null;
  }

  return (
    <View style={styles.container}>
      <LinearGradient
        colors={["rgb(247, 247, 247)", "rgb(247, 247, 247)"]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
      >
        <ScrollView
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor="#1995AD"
              colors={["#1995AD"]}
            />
          }
        >
          <SafeAreaView>
            <StatusBar />

            <View style={styles.main}>
              <Text
                style={{
                  color: "black",
                  fontSize: 17,
                  marginTop: 5,
                  marginLeft: 5,
                  fontFamily: "Inter",
                }}
              >
                Location
              </Text>
              <View style={styles.profile}>
                <TouchableOpacity
                  onPress={() => {
                    navigation.navigate("Notification");
                  }}
                >
                  <Ionicons
                    name="notifications-sharp"
                    size={30}
                    color="black"
                    style={{ position: "absolute" }}
                  />
                  <Entypo
                    name="dot-single"
                    size={40}
                    color="#1995AD"
                    style={{ bottom: 7, left: 5 }}
                  />
                </TouchableOpacity>
              </View>
            </View>
            <Text
              style={{
                color: "black",
                fontSize: 20,
                marginLeft: 15,
                fontFamily: "Inter",
                marginTop: -10,
                fontWeight: "500",
              }}
            >
              Rwanda, Kigali
            </Text>
            <View style={styles.search}>
              <Feather
                name="search"
                size={24}
                color="black"
                style={{ marginLeft: 10 }}
              />
              <TextInput
                placeholder="Where do you want go?"
                style={{
                  fontSize: 20,
                  marginLeft: 10,
                  padding: 10,
                  width: "80%",
                }}
                onPressIn={() => {
                  navigation.navigate("Search");
                }}
              />
              <Octicons name="sort-desc" size={24} color="black" />
            </View>
          </SafeAreaView>

          <Text
            style={{
              color: "black",
              fontSize: 23,
              marginTop: 30,
              marginLeft: 15,
              fontFamily: "Inter",
              fontWeight: "500",
            }}
          >
            Top Hotels
          </Text>
          <TopHotels />

          <LivePlaces />
          <Text
            style={{
              color: "black",
              fontSize: 23,
              marginTop: 30,
              marginLeft: 15,
              fontFamily: "Inter",
              fontWeight: "500",
            }}
          >
            Best Deals
          </Text>
          <TrendingArea />
          <Text
            style={{
              fontSize: 23,
              marginLeft: 10,
              fontWeight: "500",
              marginTop: 30,
              fontFamily: "Inter",
            }}
          >
            For You
          </Text>

          <SponsoredPost posts={posts} />
        </ScrollView>
      </LinearGradient>
    </View>
  );
};

export default HomeScreen;
