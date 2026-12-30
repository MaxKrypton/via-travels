import {
  StyleSheet,
  Text,
  View,
  SafeAreaView,
  ScrollView,
  TextInput,
  TouchableOpacity,
  Switch,
  Alert,
  ActivityIndicator,
  Platform,
} from "react-native";
import React, { useContext, useEffect, useState } from "react";
import { useNavigation } from "@react-navigation/native";
import AuthContext from "../context/AuthContext";
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import Ionicons from "@expo/vector-icons/Ionicons";
import FontAwesome from "@expo/vector-icons/FontAwesome";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import apiService from "../services/api";
import {
  defaultSecuritySettings,
  loadSecuritySettings,
  saveSecuritySettings,
} from "../services/profilePreferences";

const SecurityScreen = () => {
  const navigation = useNavigation();
  const { user } = useContext(AuthContext);
  const userId = user?.id || user?.email;
  const [isLoading, setIsLoading] = useState(false);
  const [isSettingsLoading, setIsSettingsLoading] = useState(true);
  const [settings, setSettings] = useState(defaultSecuritySettings);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordVisible, setPasswordVisible] = useState(false);

  useEffect(() => {
    let isMounted = true;

    const loadSettings = async () => {
      try {
        const savedSettings = await loadSecuritySettings(userId);
        if (isMounted) setSettings(savedSettings);
      } catch (error) {
        Alert.alert("Security Settings", "We could not load your saved settings.");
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
      await saveSecuritySettings(userId, nextSettings);
    } catch (error) {
      setSettings(settings);
      Alert.alert("Update Failed", "We could not save that security setting. Please try again.");
    }
  };

  const handlePasswordChange = async () => {
    if (!currentPassword) {
      Alert.alert("Error", "Please enter your current password");
      return;
    }

    if (!newPassword) {
      Alert.alert("Error", "Please enter a new password");
      return;
    }

    if (newPassword !== confirmPassword) {
      Alert.alert("Error", "New passwords do not match");
      return;
    }

    if (newPassword.length < 8) {
      Alert.alert("Error", "Password must be at least 8 characters");
      return;
    }

    setIsLoading(true);

    try {
      await apiService.auth.updatePassword(currentPassword, newPassword, confirmPassword);
      Alert.alert("Success", "Password updated successfully");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (error) {
      Alert.alert(
        "Password Update Failed",
        error.response?.data?.message || "Failed to update password. Please try again."
      );
    } finally {
      setIsLoading(false);
    }
  };

  const showDevices = () => {
    Alert.alert(
      "Current Device",
      [
        `Signed in as: ${user?.email || "Unknown account"}`,
        `Platform: ${Platform.OS}`,
        `OS version: ${Platform.Version}`,
        `Login alerts: ${settings.loginAlerts ? "On" : "Off"}`,
      ].join("\n")
    );
  };

  const showLoginActivity = () => {
    Alert.alert(
      "Login Activity",
      [
        "Your current session is active on this device.",
        "",
        settings.loginAlerts
          ? "Login alerts are enabled for this account."
          : "Turn on login alerts if you want a saved alert preference for new sessions.",
      ].join("\n")
    );
  };

  const showSecurityCheckup = () => {
    const items = [
      settings.loginAlerts ? "Login alerts are enabled." : "Turn on login alerts.",
      settings.saveLoginInfo ? "This device can remember your session." : "Remembering this device is disabled.",
      settings.twoFactorEnabled ? "Two-factor preference is enabled." : "Consider enabling two-factor preference.",
      settings.biometricEnabled ? "Biometric preference is enabled." : "Consider enabling biometric preference.",
    ];

    Alert.alert("Security Checkup", items.join("\n"));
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
        <Text style={styles.headerTitle}>Security Settings</Text>
        <View style={{ width: 24 }} />
      </View>

      <ScrollView style={styles.scrollContainer}>
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Change Password</Text>

          <View style={styles.inputContainer}>
            <MaterialIcons name="lock-outline" size={24} color="#777" style={styles.inputIcon} />
            <TextInput
              style={styles.input}
              placeholder="Current Password"
              value={currentPassword}
              onChangeText={setCurrentPassword}
              secureTextEntry={!passwordVisible}
              autoCapitalize="none"
            />
            <TouchableOpacity onPress={() => setPasswordVisible(!passwordVisible)}>
              <Ionicons name={passwordVisible ? "eye-off" : "eye"} size={24} color="#777" />
            </TouchableOpacity>
          </View>

          <View style={styles.inputContainer}>
            <MaterialIcons name="lock" size={24} color="#777" style={styles.inputIcon} />
            <TextInput
              style={styles.input}
              placeholder="New Password"
              value={newPassword}
              onChangeText={setNewPassword}
              secureTextEntry={!passwordVisible}
              autoCapitalize="none"
            />
          </View>

          <View style={styles.inputContainer}>
            <MaterialIcons name="lock" size={24} color="#777" style={styles.inputIcon} />
            <TextInput
              style={styles.input}
              placeholder="Confirm New Password"
              value={confirmPassword}
              onChangeText={setConfirmPassword}
              secureTextEntry={!passwordVisible}
              autoCapitalize="none"
            />
          </View>

          <TouchableOpacity
            style={[styles.button, isLoading && styles.disabledButton]}
            onPress={handlePasswordChange}
            disabled={isLoading}
          >
            {isLoading ? (
              <ActivityIndicator color="white" size="small" />
            ) : (
              <Text style={styles.buttonText}>Update Password</Text>
            )}
          </TouchableOpacity>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Authentication</Text>

          <View style={styles.settingRow}>
            <View style={styles.settingInfo}>
              <MaterialCommunityIcons name="two-factor-authentication" size={24} color="#1995AD" />
              <View style={styles.settingTextContainer}>
                <Text style={styles.settingTitle}>Two-Factor Preference</Text>
                <Text style={styles.settingDescription}>Save your preference for extra sign-in verification</Text>
              </View>
            </View>
            <Switch
              value={settings.twoFactorEnabled}
              onValueChange={(value) => persistSetting("twoFactorEnabled", value)}
              trackColor={{ false: "#d9d9d9", true: "#abe3ed" }}
              thumbColor={settings.twoFactorEnabled ? "#1995AD" : "#f4f3f4"}
            />
          </View>

          <View style={[styles.settingRow, { borderBottomWidth: 0 }]}>
            <View style={styles.settingInfo}>
              <MaterialCommunityIcons name="fingerprint" size={24} color="#1995AD" />
              <View style={styles.settingTextContainer}>
                <Text style={styles.settingTitle}>Biometric Preference</Text>
                <Text style={styles.settingDescription}>Save your preference for fingerprint or face login</Text>
              </View>
            </View>
            <Switch
              value={settings.biometricEnabled}
              onValueChange={(value) => persistSetting("biometricEnabled", value)}
              trackColor={{ false: "#d9d9d9", true: "#abe3ed" }}
              thumbColor={settings.biometricEnabled ? "#1995AD" : "#f4f3f4"}
            />
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Account Security</Text>

          <View style={styles.settingRow}>
            <View style={styles.settingInfo}>
              <FontAwesome name="bell" size={24} color="#1995AD" />
              <View style={styles.settingTextContainer}>
                <Text style={styles.settingTitle}>Login Alerts</Text>
                <Text style={styles.settingDescription}>Save whether this account should receive login alerts</Text>
              </View>
            </View>
            <Switch
              value={settings.loginAlerts}
              onValueChange={(value) => persistSetting("loginAlerts", value)}
              trackColor={{ false: "#d9d9d9", true: "#abe3ed" }}
              thumbColor={settings.loginAlerts ? "#1995AD" : "#f4f3f4"}
            />
          </View>

          <View style={[styles.settingRow, { borderBottomWidth: 0 }]}>
            <View style={styles.settingInfo}>
              <MaterialIcons name="save" size={24} color="#1995AD" />
              <View style={styles.settingTextContainer}>
                <Text style={styles.settingTitle}>Remember This Device</Text>
                <Text style={styles.settingDescription}>Save your trusted-device preference on this phone</Text>
              </View>
            </View>
            <Switch
              value={settings.saveLoginInfo}
              onValueChange={(value) => persistSetting("saveLoginInfo", value)}
              trackColor={{ false: "#d9d9d9", true: "#abe3ed" }}
              thumbColor={settings.saveLoginInfo ? "#1995AD" : "#f4f3f4"}
            />
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Additional Security</Text>

          <TouchableOpacity style={styles.actionRow} onPress={showDevices}>
            <View style={styles.actionInfo}>
              <MaterialIcons name="devices" size={24} color="#1995AD" />
              <View style={styles.actionTextContainer}>
                <Text style={styles.actionTitle}>Manage Devices</Text>
                <Text style={styles.actionDescription}>Review the device used for this session</Text>
              </View>
            </View>
            <Ionicons name="chevron-forward" size={24} color="#777" />
          </TouchableOpacity>

          <TouchableOpacity style={styles.actionRow} onPress={showLoginActivity}>
            <View style={styles.actionInfo}>
              <MaterialIcons name="history" size={24} color="#1995AD" />
              <View style={styles.actionTextContainer}>
                <Text style={styles.actionTitle}>Login Activity</Text>
                <Text style={styles.actionDescription}>Review your current sign-in status</Text>
              </View>
            </View>
            <Ionicons name="chevron-forward" size={24} color="#777" />
          </TouchableOpacity>

          <TouchableOpacity style={[styles.actionRow, { borderBottomWidth: 0 }]} onPress={showSecurityCheckup}>
            <View style={styles.actionInfo}>
              <MaterialIcons name="security" size={24} color="#d9534f" />
              <View style={styles.actionTextContainer}>
                <Text style={[styles.actionTitle, { color: "#d9534f" }]}>Security Checkup</Text>
                <Text style={styles.actionDescription}>Review your saved security preferences</Text>
              </View>
            </View>
            <Ionicons name="chevron-forward" size={24} color="#777" />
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
  inputContainer: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#ddd",
    borderRadius: 8,
    paddingHorizontal: 12,
    marginBottom: 16,
    height: 50,
    backgroundColor: "#f9f9f9",
  },
  inputIcon: {
    marginRight: 10,
  },
  input: {
    flex: 1,
    height: 50,
    fontSize: 16,
    color: "#333",
  },
  button: {
    backgroundColor: "#1995AD",
    borderRadius: 8,
    padding: 14,
    alignItems: "center",
    marginTop: 8,
  },
  disabledButton: {
    opacity: 0.7,
  },
  buttonText: {
    color: "white",
    fontSize: 16,
    fontWeight: "600",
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
});

export default SecurityScreen;
