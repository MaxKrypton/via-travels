import {
  StyleSheet,
  Text,
  View,
  SafeAreaView,
  ScrollView,
  Switch,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
} from "react-native";
import React, { useContext, useEffect, useState } from "react";
import { useNavigation } from "@react-navigation/native";
import Ionicons from "@expo/vector-icons/Ionicons";
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import FontAwesome5 from "@expo/vector-icons/FontAwesome5";
import Feather from "@expo/vector-icons/Feather";
import AuthContext from "../context/AuthContext";
import apiService from "../services/api";
import {
  defaultPrivacySettings,
  loadPrivacySettings,
  savePrivacySettings,
} from "../services/profilePreferences";

const PrivacyScreen = () => {
  const navigation = useNavigation();
  const { user, logout, setAuthRedirectScreen } = useContext(AuthContext);
  const userId = user?.id || user?.email;
  const [settings, setSettings] = useState(defaultPrivacySettings);
  const [isSettingsLoading, setIsSettingsLoading] = useState(true);
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);

  useEffect(() => {
    let isMounted = true;

    const loadSettings = async () => {
      try {
        const savedSettings = await loadPrivacySettings(userId);
        if (isMounted) setSettings(savedSettings);
      } catch (error) {
        Alert.alert("Privacy Settings", "We could not load your saved settings.");
      } finally {
        if (isMounted) setIsSettingsLoading(false);
      }
    };

    loadSettings();

    return () => {
      isMounted = false;
    };
  }, [userId]);

  const persistSetting = async (key, value) => {
    const nextSettings = { ...settings, [key]: value };
    setSettings(nextSettings);

    try {
      await savePrivacySettings(userId, nextSettings);
    } catch (error) {
      setSettings(settings);
      Alert.alert("Update Failed", "We could not save that privacy setting. Please try again.");
    }
  };

  const changeProfileVisibility = () => {
    Alert.alert(
      "Profile Visibility",
      "Choose who can see your profile",
      [
        { text: "Public", onPress: () => persistSetting("profileVisibility", "Public") },
        { text: "Friends Only", onPress: () => persistSetting("profileVisibility", "Friends Only") },
        { text: "Private", onPress: () => persistSetting("profileVisibility", "Private") },
        { text: "Cancel", style: "cancel" },
      ]
    );
  };

  const showBlockedAccounts = () => {
    Alert.alert(
      "Blocked Accounts",
      "You do not have any blocked accounts saved on this device."
    );
  };

  const showDataManagement = () => {
    Alert.alert(
      "Data Management",
      [
        `Profile visibility: ${settings.profileVisibility}`,
        `Location sharing: ${settings.locationSharing ? "On" : "Off"}`,
        `Activity status: ${settings.activityStatus ? "On" : "Off"}`,
        `Show bookings: ${settings.showBookings ? "On" : "Off"}`,
        `Data collection: ${settings.dataCollection ? "On" : "Off"}`,
        `Personalized content: ${settings.personalization ? "On" : "Off"}`,
      ].join("\n")
    );
  };

  const performAccountDeletion = async () => {
    if (isDeletingAccount) return;

    try {
      setIsDeletingAccount(true);
      await apiService.auth.deleteAccount();
      setAuthRedirectScreen?.("SignIn");
      await logout();
    } catch (error) {
      Alert.alert(
        "Delete Failed",
        error.response?.data?.message || "We could not delete your account right now. Please try again."
      );
      setIsDeletingAccount(false);
    }
  };

  const requestAccountDeletion = () => {
    Alert.alert(
      "Delete Account",
      "This will permanently delete your Via Travels account and sign you out. This action cannot be undone.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: performAccountDeletion },
      ]
    );
  };

  if (isSettingsLoading) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.loadingContainer}>
          <ActivityIndicator color="#1995AD" size="large" />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Ionicons name="arrow-back" size={24} color="#333" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Privacy Settings</Text>
        <View style={{ width: 24 }} />
      </View>

      <ScrollView style={styles.scrollContainer}>
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Account Privacy</Text>

          <TouchableOpacity style={styles.settingRow} onPress={changeProfileVisibility}>
            <View style={styles.settingInfo}>
              <MaterialIcons name="visibility" size={24} color="#1995AD" />
              <View style={styles.settingTextContainer}>
                <Text style={styles.settingTitle}>Profile Visibility</Text>
                <Text style={styles.settingDescription}>Control who can see your profile</Text>
              </View>
            </View>
            <View style={styles.valueContainer}>
              <Text style={styles.valueText}>{settings.profileVisibility}</Text>
              <Ionicons name="chevron-forward" size={20} color="#777" />
            </View>
          </TouchableOpacity>

          <View style={styles.settingRow}>
            <View style={styles.settingInfo}>
              <MaterialIcons name="location-on" size={24} color="#1995AD" />
              <View style={styles.settingTextContainer}>
                <Text style={styles.settingTitle}>Location Sharing</Text>
                <Text style={styles.settingDescription}>Save whether the app can use your location</Text>
              </View>
            </View>
            <Switch
              value={settings.locationSharing}
              onValueChange={(value) => persistSetting("locationSharing", value)}
              trackColor={{ false: "#d9d9d9", true: "#abe3ed" }}
              thumbColor={settings.locationSharing ? "#1995AD" : "#f4f3f4"}
            />
          </View>

          <View style={styles.settingRow}>
            <View style={styles.settingInfo}>
              <MaterialCommunityIcons name="circle" size={24} color="#1995AD" />
              <View style={styles.settingTextContainer}>
                <Text style={styles.settingTitle}>Activity Status</Text>
                <Text style={styles.settingDescription}>Save whether others can see when you are active</Text>
              </View>
            </View>
            <Switch
              value={settings.activityStatus}
              onValueChange={(value) => persistSetting("activityStatus", value)}
              trackColor={{ false: "#d9d9d9", true: "#abe3ed" }}
              thumbColor={settings.activityStatus ? "#1995AD" : "#f4f3f4"}
            />
          </View>

          <View style={[styles.settingRow, { borderBottomWidth: 0 }]}>
            <View style={styles.settingInfo}>
              <FontAwesome5 name="hotel" size={22} color="#1995AD" />
              <View style={styles.settingTextContainer}>
                <Text style={styles.settingTitle}>Show Bookings</Text>
                <Text style={styles.settingDescription}>Save whether your bookings can appear on your profile</Text>
              </View>
            </View>
            <Switch
              value={settings.showBookings}
              onValueChange={(value) => persistSetting("showBookings", value)}
              trackColor={{ false: "#d9d9d9", true: "#abe3ed" }}
              thumbColor={settings.showBookings ? "#1995AD" : "#f4f3f4"}
            />
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Data & Personalization</Text>

          <View style={styles.settingRow}>
            <View style={styles.settingInfo}>
              <MaterialIcons name="data-usage" size={24} color="#1995AD" />
              <View style={styles.settingTextContainer}>
                <Text style={styles.settingTitle}>Data Collection</Text>
                <Text style={styles.settingDescription}>Save whether usage data can improve your experience</Text>
              </View>
            </View>
            <Switch
              value={settings.dataCollection}
              onValueChange={(value) => persistSetting("dataCollection", value)}
              trackColor={{ false: "#d9d9d9", true: "#abe3ed" }}
              thumbColor={settings.dataCollection ? "#1995AD" : "#f4f3f4"}
            />
          </View>

          <View style={[styles.settingRow, { borderBottomWidth: 0 }]}>
            <View style={styles.settingInfo}>
              <MaterialIcons name="auto-awesome" size={24} color="#1995AD" />
              <View style={styles.settingTextContainer}>
                <Text style={styles.settingTitle}>Personalized Content</Text>
                <Text style={styles.settingDescription}>Save whether recommendations can use your preferences</Text>
              </View>
            </View>
            <Switch
              value={settings.personalization}
              onValueChange={(value) => persistSetting("personalization", value)}
              trackColor={{ false: "#d9d9d9", true: "#abe3ed" }}
              thumbColor={settings.personalization ? "#1995AD" : "#f4f3f4"}
            />
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Additional Options</Text>

          <TouchableOpacity style={styles.actionRow} onPress={showBlockedAccounts}>
            <View style={styles.actionInfo}>
              <Feather name="users" size={24} color="#1995AD" />
              <View style={styles.actionTextContainer}>
                <Text style={styles.actionTitle}>Blocked Accounts</Text>
                <Text style={styles.actionDescription}>Manage accounts you have blocked</Text>
              </View>
            </View>
            <Ionicons name="chevron-forward" size={24} color="#777" />
          </TouchableOpacity>

          <TouchableOpacity style={styles.actionRow} onPress={showDataManagement}>
            <View style={styles.actionInfo}>
              <MaterialIcons name="delete-outline" size={24} color="#1995AD" />
              <View style={styles.actionTextContainer}>
                <Text style={styles.actionTitle}>Data Management</Text>
                <Text style={styles.actionDescription}>Review your saved privacy choices</Text>
              </View>
            </View>
            <Ionicons name="chevron-forward" size={24} color="#777" />
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.actionRow, { borderBottomWidth: 0 }]}
            onPress={() => navigation.navigate("TermsCondition")}
          >
            <View style={styles.actionInfo}>
              <MaterialIcons name="policy" size={24} color="#1995AD" />
              <View style={styles.actionTextContainer}>
                <Text style={styles.actionTitle}>Privacy Policy</Text>
                <Text style={styles.actionDescription}>Read our privacy policy</Text>
              </View>
            </View>
            <Ionicons name="chevron-forward" size={24} color="#777" />
          </TouchableOpacity>
        </View>

        <View style={styles.dangerSection}>
          <TouchableOpacity
            style={[styles.dangerButton, isDeletingAccount && styles.disabledButton]}
            onPress={requestAccountDeletion}
            disabled={isDeletingAccount}
          >
            {isDeletingAccount ? (
              <ActivityIndicator color="#fff" size="small" />
            ) : (
              <MaterialIcons name="delete-forever" size={24} color="#fff" />
            )}
            <Text style={styles.dangerButtonText}>
              {isDeletingAccount ? "Deleting Account..." : "Delete Account"}
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#f8f9fa",
  },
  loadingContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 16,
    backgroundColor: "white",
    borderBottomWidth: 1,
    borderBottomColor: "#e1e4e8",
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: "bold",
    color: "#333",
  },
  scrollContainer: {
    flex: 1,
  },
  section: {
    backgroundColor: "white",
    marginVertical: 10,
    padding: 16,
    borderRadius: 8,
    marginHorizontal: 16,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: "600",
    marginBottom: 16,
    color: "#333",
  },
  settingRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#eee",
  },
  settingInfo: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
  },
  settingTextContainer: {
    marginLeft: 12,
    flex: 1,
  },
  settingTitle: {
    fontSize: 16,
    fontWeight: "500",
    color: "#333",
  },
  settingDescription: {
    fontSize: 14,
    color: "#777",
    marginTop: 2,
  },
  valueContainer: {
    flexDirection: "row",
    alignItems: "center",
  },
  valueText: {
    fontSize: 16,
    color: "#1995AD",
    marginRight: 4,
  },
  actionRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#eee",
  },
  actionInfo: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
  },
  actionTextContainer: {
    marginLeft: 12,
    flex: 1,
  },
  actionTitle: {
    fontSize: 16,
    fontWeight: "500",
    color: "#333",
  },
  actionDescription: {
    fontSize: 14,
    color: "#777",
    marginTop: 2,
  },
  dangerSection: {
    marginVertical: 10,
    padding: 16,
    marginHorizontal: 16,
    marginBottom: 30,
  },
  dangerButton: {
    backgroundColor: "#d9534f",
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    padding: 14,
    borderRadius: 8,
  },
  disabledButton: {
    opacity: 0.7,
  },
  dangerButtonText: {
    color: "white",
    fontSize: 16,
    fontWeight: "600",
    marginLeft: 8,
  },
});

export default PrivacyScreen;
