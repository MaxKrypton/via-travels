import AsyncStorage from "@react-native-async-storage/async-storage";

export const defaultSecuritySettings = {
  twoFactorEnabled: false,
  biometricEnabled: false,
  loginAlerts: true,
  saveLoginInfo: true,
};

export const defaultPrivacySettings = {
  profileVisibility: "Public",
  locationSharing: true,
  activityStatus: true,
  showBookings: true,
  dataCollection: true,
  personalization: true,
};

const buildKey = (userId, group) => `via:${userId || "guest"}:${group}:settings`;

const loadSettings = async (userId, group, defaults) => {
  const stored = await AsyncStorage.getItem(buildKey(userId, group));
  if (!stored) return defaults;

  try {
    return { ...defaults, ...JSON.parse(stored) };
  } catch (error) {
    await AsyncStorage.removeItem(buildKey(userId, group));
    return defaults;
  }
};

const saveSettings = async (userId, group, settings) => {
  await AsyncStorage.setItem(buildKey(userId, group), JSON.stringify(settings));
  return settings;
};

export const loadSecuritySettings = (userId) =>
  loadSettings(userId, "security", defaultSecuritySettings);

export const saveSecuritySettings = (userId, settings) =>
  saveSettings(userId, "security", settings);

export const loadPrivacySettings = (userId) =>
  loadSettings(userId, "privacy", defaultPrivacySettings);

export const savePrivacySettings = (userId, settings) =>
  saveSettings(userId, "privacy", settings);
