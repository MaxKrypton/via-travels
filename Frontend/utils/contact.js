import { Linking } from "react-native";

const isPhone = (contact) => /^\+?[\d\s()-]{7,}$/.test(contact);

/** What pressing the contact button will do, or null when we have no contact. */
export const getContactAction = (contact) => {
  const value = String(contact || "").trim();
  if (!value) return null;
  if (isPhone(value)) return { label: "Call to reserve", url: `tel:${value.replace(/[^\d+]/g, "")}` };
  if (value.includes("@")) return { label: "Email to reserve", url: `mailto:${value}` };
  return { label: "Visit website", url: /^https?:/.test(value) ? value : `https://${value}` };
};

export const openContact = (action) => Linking.openURL(action.url).catch(() => {});
