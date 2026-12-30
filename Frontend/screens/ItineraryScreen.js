import React, { useContext, useState, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  SafeAreaView,
  StatusBar,
  Platform,
  RefreshControl,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import DateTimePicker from '@react-native-community/datetimepicker';
import AuthContext from '../context/AuthContext';
import apiService from '../services/api';
import { useCurrency } from '../context/CurrencyContext';
import useAppReloadRefresh from '../hooks/useAppReloadRefresh';
import BookStayButton from '../components/BookStayButton';
import DayOutCard from '../components/DayOutCard';
import { getStayForHotel } from '../utils/stay';

const INTERESTS = [
  { label: 'Wildlife', icon: 'paw-outline' },
  { label: 'Culture', icon: 'people-outline' },
  { label: 'Nature', icon: 'leaf-outline' },
  { label: 'Adventure', icon: 'flash-outline' },
  { label: 'History', icon: 'time-outline' },
  { label: 'Food', icon: 'restaurant-outline' },
  { label: 'Relaxation', icon: 'water-outline' },
  { label: 'Art', icon: 'color-palette-outline' },
  { label: 'Coffee', icon: 'cafe-outline' },
  { label: 'Markets', icon: 'storefront-outline' },
  { label: 'Hiking', icon: 'walk-outline' },
  { label: 'Lake Kivu', icon: 'boat-outline' },
  { label: 'Gorilla Trekking', icon: 'paw-outline' },
];
// Parks and permits cost different amounts depending on where a visitor is from.
const TRAVELER_TYPES = [
  { value: 'international', label: 'International visitor' },
  { value: 'african', label: 'African, outside East Africa' },
  { value: 'resident', label: 'Living in Rwanda' },
  { value: 'eac', label: 'East African citizen' },
  { value: 'rwandan', label: 'Rwandan' },
];
const DAY_IN_MS = 24 * 60 * 60 * 1000;

export default function ItineraryScreen({ navigation }) {
  const { authToken, isAuthenticated, logout, setCurrentID } = useContext(AuthContext);
  const { selectedCurrency, getCurrencySymbol } = useCurrency();
  const scrollRef = useRef(null);
  const refreshCurrentItineraryPage = React.useCallback(async () => {
    setActiveDatePicker(null);
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  }, []);
  const { refreshing, onRefresh } = useAppReloadRefresh(refreshCurrentItineraryPage);

  // Form state
  const [startDate, setStartDate] = useState(null);
  const [endDate, setEndDate] = useState(null);
  const [activeDatePicker, setActiveDatePicker] = useState(null);
  const [budget, setBudget] = useState('');
  const [groupSize, setGroupSize] = useState('2');
  const [travelerType, setTravelerType] = useState('international');
  const [selectedInterests, setSelectedInterests] = useState(['Wildlife', 'Culture']);

  // Result state
  const [itinerary, setItinerary] = useState(null);
  const [itineraryHotels, setItineraryHotels] = useState([]);
  const [loading, setLoading] = useState(false);
  const [showResult, setShowResult] = useState(false);

  const normalizeDate = (date) =>
    new Date(date.getFullYear(), date.getMonth(), date.getDate());

  const formatDate = (date) =>
    date
      ? date.toLocaleDateString('en-US', {
          month: 'short',
          day: 'numeric',
          year: 'numeric',
        })
      : '';

  const getDurationDays = () => {
    if (!startDate || !endDate) return 0;
    const start = normalizeDate(startDate);
    const end = normalizeDate(endDate);
    return Math.max(1, Math.round((end - start) / DAY_IN_MS) + 1);
  };

  const getTravelDateLabel = () => {
    if (!startDate || !endDate) return '';
    return `${formatDate(startDate)} - ${formatDate(endDate)}`;
  };

  const getBudgetPlaceholder = () =>
    selectedCurrency === 'RWF' ? 'e.g. 750,000' : `e.g. ${getCurrencySymbol()} 500`;

  const getBudgetLabel = () => {
    const trimmedBudget = budget.trim();
    if (!trimmedBudget) return selectedCurrency;
    return /\b(usd|rwf|frw)\b|\$/i.test(trimmedBudget)
      ? trimmedBudget
      : `${trimmedBudget} ${selectedCurrency}`;
  };

  const handleDateChange = (event, selectedDate) => {
    if (event.type === 'dismissed') {
      setActiveDatePicker(null);
      return;
    }

    if (!selectedDate || !activeDatePicker) return;

    if (activeDatePicker === 'start') {
      setStartDate(selectedDate);
      if (!endDate || normalizeDate(selectedDate) > normalizeDate(endDate)) {
        setEndDate(selectedDate);
      }
    } else {
      setEndDate(selectedDate);
    }

    if (Platform.OS !== 'ios') {
      setActiveDatePicker(null);
    }
  };

  const toggleInterest = (interest) => {
    setSelectedInterests((prev) =>
      prev.includes(interest)
        ? prev.filter((i) => i !== interest)
        : [...prev, interest]
    );
  };

  const handleGenerate = async () => {
    if (!isAuthenticated || !authToken) {
      Alert.alert('Sign in required', 'Please sign in again before generating an itinerary.');
      await logout();
      return;
    }
    if (!startDate || !endDate) {
      Alert.alert('Missing info', 'Please select your travel start and end dates.');
      return;
    }
    if (normalizeDate(endDate) < normalizeDate(startDate)) {
      Alert.alert('Invalid dates', 'Your end date must be the same as or after your start date.');
      return;
    }
    if (!budget.trim()) {
      Alert.alert('Missing info', 'Please enter your budget.');
      return;
    }
    if (selectedInterests.length === 0) {
      Alert.alert('Missing info', 'Please select at least one interest.');
      return;
    }

    setLoading(true);
    setShowResult(false);
    setItinerary(null);

    try {
      apiService.setAuthToken(authToken);
      const durationDays = getDurationDays();
      const response = await apiService.tourism.generateItinerary({
        travelDates: getTravelDateLabel(),
        budget: budget.trim(),
        currency: selectedCurrency,
        groupSize: parseInt(groupSize) || 2,
        durationDays,
        travelerType,
        interests: selectedInterests.map((i) => i.toLowerCase()),
      });

      const result = response.data?.data;
      if (result) {
        setItinerary(result.itinerary);
        setItineraryHotels(result.hotels || []);
        setShowResult(true);
        setTimeout(() => scrollRef.current?.scrollTo({ y: 0, animated: true }), 100);
      }
    } catch (err) {
      const msg = err.code === 'ECONNABORTED'
        ? 'Itinerary generation is taking longer than expected. Please try again in a moment.'
        : err.response?.data?.message || 'Failed to generate itinerary. Please try again.';
      Alert.alert('Error', msg);
    } finally {
      setLoading(false);
    }
  };

  const handleReset = () => {
    setShowResult(false);
    setItinerary(null);
    setItineraryHotels([]);
  };

  const openExternalLink = async (url, fallbackMessage) => {
    try {
      const supported = await Linking.canOpenURL(url);
      if (!supported) {
        Alert.alert('Not Available', fallbackMessage);
        return;
      }

      await Linking.openURL(url);
    } catch (error) {
      Alert.alert('Not Available', fallbackMessage);
    }
  };

  const callHotel = (phoneNumber) => {
    if (!phoneNumber) {
      Alert.alert('No phone number', 'This hotel does not have a phone number listed.');
      return;
    }

    openExternalLink(`tel:${phoneNumber}`, 'Calling is not available on this device.');
  };

  const emailHotel = (email, hotelName) => {
    if (!email) {
      Alert.alert('No email address', 'This hotel does not have an email address listed.');
      return;
    }

    const subject = encodeURIComponent(`Via Travels itinerary inquiry - ${hotelName}`);
    openExternalLink(
      `mailto:${email}?subject=${subject}`,
      'Email is not available on this device.'
    );
  };

  const openHotelVideo = (video) => {
    if (!video?.videoUrl) {
      Alert.alert('Video unavailable', 'This video does not have a playable link.');
      return;
    }

    openExternalLink(video.videoUrl, 'This video could not be opened.');
  };

  const openHotelProfile = (hotelId) => {
    if (!hotelId) return;
    setCurrentID?.(hotelId);
    navigation.navigate('Hotel Profile', { hotelId });
  };

  const bookHotel = (hotel, stay) => {
    setCurrentID?.(hotel.id);
    navigation.navigate('Booking', {
      hotelId: hotel.id,
      stay: { checkIn: stay?.checkIn, checkOut: stay?.checkOut, adults: parseInt(groupSize) || 1 },
    });
  };

  // ── Render itinerary result ──────────────────────────────────────────────
  if (showResult && itinerary) {
    const tripSummary = [
      {
        icon: 'calendar-outline',
        label: 'Dates',
        value: getTravelDateLabel(),
      },
      {
        icon: 'time-outline',
        label: 'Duration',
        value: `${getDurationDays()} ${getDurationDays() === 1 ? 'day' : 'days'}`,
      },
      {
        icon: 'people-outline',
        label: 'Group',
        value: `${parseInt(groupSize) || 1} ${parseInt(groupSize) === 1 ? 'person' : 'people'}`,
      },
      {
        icon: 'wallet-outline',
        label: 'Budget',
        value: getBudgetLabel(),
      },
      {
        icon: 'cash-outline',
        label: 'Currency',
        value: selectedCurrency,
      },
    ];

    return (
      <SafeAreaView style={styles.safe}>
        <StatusBar barStyle="dark-content" backgroundColor="#F6F9FA" />
        <View style={styles.resultHeader}>
          <TouchableOpacity onPress={handleReset} style={styles.backBtn}>
            <Ionicons name="arrow-back" size={22} color="#1995AD" />
          </TouchableOpacity>
          <View style={styles.resultHeaderTitleWrap}>
            <Text style={styles.resultHeaderTitle}>Your Itinerary</Text>
            <Text style={styles.resultHeaderSub}>Rwanda trip plan</Text>
          </View>
          <TouchableOpacity
            onPress={() => navigation.navigate('Saved Itineraries')}
            style={styles.savedBtn}
          >
            <Ionicons name="bookmarks-outline" size={20} color="#1995AD" />
          </TouchableOpacity>
        </View>

        <ScrollView
          ref={scrollRef}
          style={styles.resultScroll}
          contentContainerStyle={styles.resultContent}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor="#1995AD"
              colors={["#1995AD"]}
            />
          }
        >
          <View style={styles.resultHero}>
            <View style={styles.resultHeroTop}>
              <View style={styles.resultHeroIcon}>
                <MaterialCommunityIcons name="map-marker-path" size={28} color="#FFFFFF" />
              </View>
              <View style={styles.currencyPillDark}>
                <Ionicons name="cash-outline" size={14} color="#DDEFF2" />
                <Text style={styles.currencyPillDarkText}>{selectedCurrency}</Text>
              </View>
            </View>
            <Text style={styles.resultHeroTitle}>Trip plan ready</Text>
            <Text style={styles.resultHeroText}>
              Built from your dates, budget, group size, selected interests, and app currency.
            </Text>
          </View>

          <View style={styles.summaryGrid}>
            {tripSummary.map((item) => (
              <View key={item.label} style={styles.summaryCard}>
                <Ionicons name={item.icon} size={18} color="#1995AD" />
                <View style={styles.summaryTextWrap}>
                  <Text style={styles.summaryLabel}>{item.label}</Text>
                  <Text style={styles.summaryValue} numberOfLines={2}>
                    {item.value}
                  </Text>
                </View>
              </View>
            ))}
          </View>

          <View style={styles.interestStrip}>
            {selectedInterests.map((interest) => (
              <View key={interest} style={styles.resultInterestChip}>
                <Text style={styles.resultInterestText}>{interest}</Text>
              </View>
            ))}
          </View>

          <View style={styles.itineraryCard}>
            <View style={styles.itineraryCardHeader}>
              <Text style={styles.itineraryCardTitle}>Detailed Schedule</Text>
              <View style={styles.savedBadge}>
                <Ionicons name="checkmark-circle" size={15} color="#1995AD" />
                <Text style={styles.savedBadgeText}>Saved</Text>
              </View>
            </View>
            <ItineraryText text={itinerary} />
          </View>

          {itineraryHotels.length > 0 && (
            <View style={styles.hotelSection}>
              <View style={styles.hotelSectionHeader}>
                <View>
                  <Text style={styles.hotelSectionTitle}>Recommended Stays</Text>
                  <Text style={styles.hotelSectionSub}>
                    Hotels from your itinerary that are available in Via Travels
                  </Text>
                </View>
                <View style={styles.hotelCountPill}>
                  <Text style={styles.hotelCountText}>{itineraryHotels.length}</Text>
                </View>
              </View>

              {itineraryHotels.map((hotel) => (
                <ItineraryHotelCard
                  key={hotel.id}
                  hotel={hotel}
                  stay={getStayForHotel(hotel.days, startDate, getDurationDays())}
                  onBook={bookHotel}
                  onCall={() => callHotel(hotel.businessContactMobile || hotel.businessMobile)}
                  onEmail={() => emailHotel(hotel.businessEmail, hotel.name)}
                  onOpenProfile={() => openHotelProfile(hotel.id)}
                  onOpenVideo={openHotelVideo}
                />
              ))}
            </View>
          )}
        </ScrollView>
      </SafeAreaView>
    );
  }

  // ── Render form ──────────────────────────────────────────────────────────
  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="dark-content" backgroundColor="#fff" />
      <ScrollView
        contentContainerStyle={styles.formContainer}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor="#1995AD"
            colors={["#1995AD"]}
          />
        }
      >
        <DayOutCard style={styles.dayOut} />

        {/* Header */}
        <View style={styles.plannerHero}>
          <View style={styles.plannerHeroTop}>
            <View style={styles.plannerIcon}>
              <MaterialCommunityIcons name="map-marker-path" size={27} color="#FFFFFF" />
            </View>
            <View style={styles.currencyPill}>
              <Ionicons name="cash-outline" size={14} color="#137F91" />
              <Text style={styles.currencyPillText}>{selectedCurrency}</Text>
            </View>
          </View>
          <Text style={styles.headerTitle}>Plan My Rwanda Trip</Text>
          <Text style={styles.headerSub}>
            Match your route, pace, stays, and activities to your interests and budget.
          </Text>
        </View>

        {/* Travel Dates */}
        <FormSection icon="calendar-outline" title="Trip Basics">
          <View style={styles.dateRow}>
            <DateField
              label="Start"
              value={formatDate(startDate)}
              placeholder="Select date"
              onPress={() => setActiveDatePicker('start')}
            />
            <DateField
              label="End"
              value={formatDate(endDate)}
              placeholder="Select date"
              onPress={() => setActiveDatePicker('end')}
            />
          </View>
          {activeDatePicker && (
            <View style={styles.pickerPanel}>
              <DateTimePicker
                value={(activeDatePicker === 'start' ? startDate : endDate) || new Date()}
                mode="date"
                display={Platform.OS === 'ios' ? 'inline' : 'default'}
                minimumDate={activeDatePicker === 'end' && startDate ? startDate : new Date()}
                onChange={handleDateChange}
              />
              {Platform.OS === 'ios' && (
                <TouchableOpacity style={styles.pickerDone} onPress={() => setActiveDatePicker(null)}>
                  <Text style={styles.pickerDoneText}>Done</Text>
                </TouchableOpacity>
              )}
            </View>
          )}
          {startDate && endDate && (
            <View style={styles.durationBadge}>
              <Ionicons name="calendar-outline" size={15} color="#1995AD" />
              <Text style={styles.durationText}>
                {getDurationDays()} {getDurationDays() === 1 ? 'day' : 'days'} selected
              </Text>
            </View>
          )}

          <View style={styles.groupBlock}>
            <Text style={styles.inlineLabel}>Group Size</Text>
            <View style={styles.counterRow}>
              <TouchableOpacity
                style={styles.counterBtn}
                onPress={() => setGroupSize((v) => String(Math.max(1, parseInt(v) - 1)))}
              >
                <Ionicons name="remove" size={20} color="#1995AD" />
              </TouchableOpacity>
              <Text style={styles.counterValue}>{groupSize} {parseInt(groupSize) === 1 ? 'person' : 'people'}</Text>
              <TouchableOpacity
                style={styles.counterBtn}
                onPress={() => setGroupSize((v) => String(parseInt(v) + 1))}
              >
                <Ionicons name="add" size={20} color="#1995AD" />
              </TouchableOpacity>
            </View>
          </View>
        </FormSection>

        {/* Traveler type */}
        <FormSection icon="globe-outline" title="Who is travelling?">
          <View style={styles.interestsGrid}>
            {TRAVELER_TYPES.map((type) => {
              const active = travelerType === type.value;
              return (
                <TouchableOpacity
                  key={type.value}
                  style={[styles.interestChip, active && styles.interestChipActive]}
                  onPress={() => setTravelerType(type.value)}
                >
                  <Text style={[styles.interestText, active && styles.interestTextActive]}>{type.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <Text style={styles.budgetHint}>
            Park and permit prices depend on this. A gorilla permit costs far less for East Africans.
          </Text>
        </FormSection>

        {/* Budget */}
        <FormSection icon="wallet-outline" title="Budget">
          <View style={styles.budgetInputWrap}>
            <View style={styles.budgetCurrencyBox}>
              <Text style={styles.budgetCurrencySymbol}>{getCurrencySymbol()}</Text>
              <Text style={styles.budgetCurrencyCode}>{selectedCurrency}</Text>
            </View>
            <TextInput
              style={styles.budgetInput}
              placeholder={getBudgetPlaceholder()}
              value={budget}
              onChangeText={setBudget}
              placeholderTextColor="#9BA8AB"
              keyboardType="numeric"
            />
          </View>
          <Text style={styles.budgetHint}>
            If you type only a number, it will be treated as {selectedCurrency}.
          </Text>
        </FormSection>

        {/* Interests */}
        <FormSection
          icon="sparkles-outline"
          title="Interests"
          meta={`${selectedInterests.length} selected`}
        >
          <View style={styles.interestsGrid}>
            {INTERESTS.map((interest) => {
              const active = selectedInterests.includes(interest.label);
              return (
                <TouchableOpacity
                  key={interest.label}
                  style={[styles.interestChip, active && styles.interestChipActive]}
                  onPress={() => toggleInterest(interest.label)}
                >
                  <Ionicons
                    name={interest.icon}
                    size={15}
                    color={active ? '#137F91' : '#7C8B8F'}
                  />
                  <Text style={[styles.interestText, active && styles.interestTextActive]}>
                    {interest.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </FormSection>

        {/* Generate Button */}
        <TouchableOpacity
          style={[styles.generateBtn, loading && { opacity: 0.7 }]}
          onPress={handleGenerate}
          disabled={loading}
        >
          {loading ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <ActivityIndicator color="#fff" size="small" />
              <Text style={styles.generateBtnText}>Generating your itinerary...</Text>
            </View>
          ) : (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <MaterialCommunityIcons name="magic-staff" size={20} color="#fff" />
              <Text style={styles.generateBtnText}>Generate Itinerary</Text>
            </View>
          )}
        </TouchableOpacity>

        <Text style={styles.hint}>
          Your itinerary will be saved automatically so you can access it later.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

// ── Small helper components ──────────────────────────────────────────────────

const ItineraryHotelCard = ({ hotel, stay, onBook, onCall, onEmail, onOpenProfile, onOpenVideo }) => {
  const photoMedia = (hotel.media || []).filter((media) => media.mediaType === 'photo');
  const primaryImage = photoMedia[0]?.url || hotel.media?.[0]?.url;
  const phoneNumber = hotel.businessContactMobile || hotel.businessMobile;
  const email = hotel.businessEmail;

  return (
    <View style={styles.hotelCard}>
      <TouchableOpacity activeOpacity={0.9} onPress={onOpenProfile}>
        <View style={styles.hotelImageWrap}>
          {primaryImage ? (
            <Image source={{ uri: primaryImage }} style={styles.hotelImage} />
          ) : (
            <View style={styles.hotelImageFallback}>
              <MaterialCommunityIcons name="office-building-marker-outline" size={34} color="#1995AD" />
            </View>
          )}
          <View style={styles.hotelImageOverlay}>
            <Text style={styles.hotelImageText}>Open hotel</Text>
            <Ionicons name="chevron-forward" size={16} color="#FFFFFF" />
          </View>
        </View>
      </TouchableOpacity>

      <View style={styles.hotelCardBody}>
        <View style={styles.hotelTitleRow}>
          <View style={styles.hotelTitleWrap}>
            <Text style={styles.hotelName} numberOfLines={2}>{hotel.name}</Text>
            <Text style={styles.hotelLocation} numberOfLines={1}>
              {[hotel.city, hotel.country].filter(Boolean).join(', ')}
            </Text>
          </View>
          <View style={styles.hotelRatingPill}>
            <Ionicons name="star" size={13} color="#F9A825" />
            <Text style={styles.hotelRatingText}>{hotel.starRating}</Text>
          </View>
        </View>

        {!!hotel.shortDescription && (
          <Text style={styles.hotelDescription} numberOfLines={3}>
            {hotel.shortDescription}
          </Text>
        )}

        {photoMedia.length > 1 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.hotelMediaStrip}
          >
            {photoMedia.slice(0, 6).map((media) => (
              <Image key={media.id} source={{ uri: media.url }} style={styles.hotelMediaThumb} />
            ))}
          </ScrollView>
        )}

        {hotel.videos?.length > 0 && (
          <View style={styles.hotelVideosBlock}>
            <Text style={styles.hotelSubTitle}>Videos</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.hotelVideoStrip}
            >
              {hotel.videos.slice(0, 4).map((video) => (
                <TouchableOpacity
                  key={video.id}
                  style={styles.hotelVideoCard}
                  activeOpacity={0.88}
                  onPress={() => onOpenVideo(video)}
                >
                  {video.thumbnailUrl ? (
                    <Image source={{ uri: video.thumbnailUrl }} style={styles.hotelVideoThumb} />
                  ) : (
                    <View style={styles.hotelVideoFallback}>
                      <Ionicons name="videocam-outline" size={24} color="#1995AD" />
                    </View>
                  )}
                  <View style={styles.hotelVideoOverlay}>
                    <Ionicons name="play-circle" size={24} color="#FFFFFF" />
                  </View>
                  <Text style={styles.hotelVideoTitle} numberOfLines={2}>
                    {video.title || 'Hotel video'}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        )}

        <BookStayButton hotel={hotel} stay={stay} onPress={() => onBook(hotel, stay)} />

        <View style={styles.hotelContactRow}>
          <TouchableOpacity
            style={[styles.hotelContactButton, !phoneNumber && styles.hotelContactButtonDisabled]}
            onPress={onCall}
            disabled={!phoneNumber}
          >
            <Ionicons name="call-outline" size={17} color={phoneNumber ? "#FFFFFF" : "#8A989C"} />
            <Text style={[styles.hotelContactText, !phoneNumber && styles.hotelContactTextDisabled]}>
              Call
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.hotelContactButtonSecondary, !email && styles.hotelContactButtonDisabled]}
            onPress={onEmail}
            disabled={!email}
          >
            <Ionicons name="mail-outline" size={17} color={email ? "#1995AD" : "#8A989C"} />
            <Text style={[styles.hotelContactTextSecondary, !email && styles.hotelContactTextDisabled]}>
              Email
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
};

const FormSection = ({ icon, title, meta, children }) => (
  <View style={styles.formSection}>
    <View style={styles.sectionHeader}>
      <View style={styles.sectionTitleRow}>
        <View style={styles.sectionIcon}>
          <Ionicons name={icon} size={17} color="#1995AD" />
        </View>
        <Text style={styles.sectionTitle}>{title}</Text>
      </View>
      {!!meta && <Text style={styles.sectionMeta}>{meta}</Text>}
    </View>
    {children}
  </View>
);

const DateField = ({ label, value, placeholder, onPress }) => (
  <TouchableOpacity style={styles.dateField} onPress={onPress} activeOpacity={0.85}>
    <Text style={styles.dateFieldLabel}>{label}</Text>
    <View style={styles.dateFieldValueRow}>
      <Ionicons name="calendar-outline" size={17} color="#1995AD" />
      <Text style={[styles.dateFieldValue, !value && styles.dateFieldPlaceholder]}>
        {value || placeholder}
      </Text>
    </View>
  </TouchableOpacity>
);

const cleanInlineMarkdown = (value) =>
  value
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/__(.*?)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .trim();

const ItineraryText = ({ text }) => {
  // Render markdown-ish text in a readable way
  const lines = text.split('\n');
  return (
    <View style={styles.itineraryTextWrap}>
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) return <View key={i} style={styles.itSpacer} />;

        if (trimmed.startsWith('# ')) {
          return (
            <View key={i} style={styles.itTitleBlock}>
              <Text style={styles.itH1}>{cleanInlineMarkdown(trimmed.replace(/^# /, ''))}</Text>
            </View>
          );
        }
        if (trimmed.startsWith('## ')) {
          const title = cleanInlineMarkdown(trimmed.replace(/^## /, ''));
          const isDayHeading = /^day\s+\d+/i.test(title);
          return (
            <View key={i} style={[styles.itSectionHeader, isDayHeading && styles.itDayHeader]}>
              <View style={[styles.itSectionIcon, isDayHeading && styles.itDayIcon]}>
                <Ionicons
                  name={isDayHeading ? 'sunny-outline' : 'navigate-outline'}
                  size={16}
                  color={isDayHeading ? '#FFFFFF' : '#1995AD'}
                />
              </View>
              <Text style={[styles.itH2, isDayHeading && styles.itDayText]}>{title}</Text>
            </View>
          );
        }
        if (trimmed.startsWith('### ')) {
          return (
            <View key={i} style={styles.itSubHeader}>
              <View style={styles.itSubHeaderDot} />
              <Text style={styles.itH3}>{cleanInlineMarkdown(trimmed.replace(/^### /, ''))}</Text>
            </View>
          );
        }
        if (trimmed.startsWith('**') && trimmed.endsWith('**')) {
          return (
            <Text key={i} style={styles.itBold}>
              {cleanInlineMarkdown(trimmed)}
            </Text>
          );
        }
        if (trimmed.startsWith('> ')) {
          return (
            <View key={i} style={styles.itQuote}>
              <Ionicons name="information-circle-outline" size={17} color="#1995AD" />
              <Text style={styles.itQuoteText}>{cleanInlineMarkdown(trimmed.replace(/^> /, ''))}</Text>
            </View>
          );
        }
        if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
          return (
            <View key={i} style={styles.itBulletRow}>
              <Text style={styles.itBulletDot}>•</Text>
              <Text style={styles.itBulletText}>{cleanInlineMarkdown(trimmed.replace(/^[-*] /, ''))}</Text>
            </View>
          );
        }
        if (trimmed.startsWith('---')) {
          return <View key={i} style={styles.itDivider} />;
        }
          if (trimmed.startsWith('|')) {
            // Table row — render as a simple text row
          const cells = trimmed.split('|').filter(Boolean).map((c) => cleanInlineMarkdown(c));
          if (cells.every((c) => c.match(/^[-:]+$/))) return null; // skip separator row
          const isHeader = i === 0 || lines[i - 1]?.trim().startsWith('|') === false;
          return (
            <View key={i} style={[styles.itTableRow, isHeader && styles.itTableHeaderRow]}>
              {cells.map((cell, j) => (
                <Text key={j} style={[styles.itTableCell, isHeader && styles.itTableHeaderCell]}>
                  {cell}
                </Text>
              ))}
            </View>
          );
        }
        return (
          <Text key={i} style={styles.itBody}>
            {cleanInlineMarkdown(trimmed)}
          </Text>
        );
      })}
    </View>
  );
};

// ── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#F6F9FA' },

  // Form
  dayOut: { marginHorizontal: 0, marginTop: 0, marginBottom: 14 },
  formContainer: { padding: 16, paddingBottom: 40, backgroundColor: '#F6F9FA' },
  plannerHero: {
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#E5EEF0',
  },
  plannerHeroTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  plannerIcon: {
    width: 46,
    height: 46,
    borderRadius: 8,
    backgroundColor: '#1995AD',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: { fontSize: 24, fontWeight: '900', color: '#102A30', lineHeight: 30 },
  headerSub: { fontSize: 13, color: '#66777B', marginTop: 8, lineHeight: 20 },
  currencyPill: {
    minWidth: 76,
    height: 34,
    paddingHorizontal: 11,
    borderRadius: 17,
    backgroundColor: '#E8F7FA',
    borderWidth: 1,
    borderColor: '#CBEAF0',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  currencyPillText: { color: '#137F91', fontSize: 12, fontWeight: '900' },
  formSection: {
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#E5EEF0',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  sectionTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 9, flex: 1 },
  sectionIcon: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: '#E8F7FA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: { color: '#102A30', fontSize: 15, fontWeight: '900' },
  sectionMeta: { color: '#7C8B8F', fontSize: 12, fontWeight: '800' },
  inlineLabel: { color: '#66777B', fontSize: 12, fontWeight: '800', marginBottom: 9 },
  input: {
    borderWidth: 1, borderColor: '#e0e0e0', borderRadius: 10,
    paddingHorizontal: 14, paddingVertical: 12, fontSize: 14, color: '#333',
    backgroundColor: '#fafafa',
  },
  dateRow: { flexDirection: 'row', gap: 10 },
  dateField: {
    flex: 1,
    borderWidth: 1,
    borderColor: '#e0e0e0',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 11,
    backgroundColor: '#F9FBFB',
  },
  dateFieldLabel: { fontSize: 11, color: '#888', marginBottom: 6, fontWeight: '600' },
  dateFieldValueRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dateFieldValue: { flex: 1, fontSize: 13, color: '#333', fontWeight: '600' },
  dateFieldPlaceholder: { color: '#aaa', fontWeight: '400' },
  pickerPanel: {
    marginTop: 10,
    borderWidth: 1,
    borderColor: '#e8e8e8',
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#fff',
  },
  pickerDone: {
    alignItems: 'center',
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: '#f0f0f0',
  },
  pickerDoneText: { color: '#1995AD', fontSize: 15, fontWeight: '700' },
  durationBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    marginTop: 10,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 18,
    backgroundColor: '#E8F7FA',
  },
  durationText: { color: '#1995AD', fontSize: 13, fontWeight: '600' },
  groupBlock: { marginTop: 16 },
  budgetInputWrap: {
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#DDE8EA',
    borderRadius: 8,
    backgroundColor: '#F9FBFB',
    overflow: 'hidden',
  },
  budgetCurrencyBox: {
    width: 86,
    alignSelf: 'stretch',
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#E8F7FA',
    borderRightWidth: 1,
    borderRightColor: '#D1EAEF',
  },
  budgetCurrencySymbol: { color: '#137F91', fontSize: 17, fontWeight: '900' },
  budgetCurrencyCode: { color: '#137F91', fontSize: 10, fontWeight: '900', marginTop: 2 },
  budgetInput: {
    flex: 1,
    height: 56,
    paddingHorizontal: 14,
    fontSize: 16,
    fontWeight: '800',
    color: '#102A30',
  },
  budgetHint: { color: '#7C8B8F', fontSize: 12, marginTop: 8, lineHeight: 17 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 16, paddingVertical: 9,
    borderRadius: 20, borderWidth: 1, borderColor: '#ddd', backgroundColor: '#fafafa',
  },
  chipActive: { backgroundColor: '#1995AD', borderColor: '#1995AD' },
  chipText: { fontSize: 13, color: '#555' },
  chipTextActive: { color: '#fff', fontWeight: '600' },
  counterRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  counterBtn: {
    width: 42,
    height: 42,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: '#1995AD',
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
  },
  counterValue: { fontSize: 16, fontWeight: '900', color: '#102A30', minWidth: 130, textAlign: 'center' },
  interestsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  interestChip: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#DDE8EA',
    backgroundColor: '#F9FBFB',
  },
  interestChipActive: { backgroundColor: '#E8F7FA', borderColor: '#1995AD' },
  interestText: { fontSize: 13, color: '#536569', fontWeight: '700' },
  interestTextActive: { color: '#137F91', fontWeight: '900' },
  generateBtn: {
    marginTop: 10, backgroundColor: '#1995AD', borderRadius: 8,
    paddingVertical: 16, alignItems: 'center',
    shadowColor: '#1995AD', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.3, shadowRadius: 8,
    elevation: 5,
  },
  generateBtnText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  hint: { textAlign: 'center', color: '#aaa', fontSize: 12, marginTop: 14 },

  // Result view
  resultHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#F6F9FA',
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E8EEF0',
  },
  savedBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E8EEF0',
  },
  resultHeaderTitleWrap: { alignItems: 'center' },
  resultHeaderTitle: { fontSize: 17, fontWeight: '800', color: '#182527' },
  resultHeaderSub: { fontSize: 11, color: '#7C8B8F', marginTop: 2, fontWeight: '600' },
  resultScroll: { flex: 1, backgroundColor: '#F6F9FA' },
  resultContent: { padding: 16, paddingBottom: 40 },
  resultHero: {
    backgroundColor: '#143B43',
    borderRadius: 8,
    padding: 18,
    marginBottom: 12,
  },
  resultHeroTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  resultHeroIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#1995AD',
    justifyContent: 'center',
    alignItems: 'center',
  },
  currencyPillDark: {
    minWidth: 76,
    height: 34,
    paddingHorizontal: 11,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  currencyPillDarkText: { color: '#DDEFF2', fontSize: 12, fontWeight: '900' },
  resultHeroTitle: { color: '#FFFFFF', fontSize: 24, fontWeight: '900' },
  resultHeroText: { color: '#DDEFF2', fontSize: 13, lineHeight: 20, marginTop: 6 },
  summaryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 10,
  },
  summaryCard: {
    width: '48.5%',
    minHeight: 72,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E8EEF0',
  },
  summaryTextWrap: { flex: 1 },
  summaryLabel: {
    color: '#7C8B8F',
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  summaryValue: { color: '#1B2B2F', fontSize: 13, fontWeight: '800', marginTop: 4, lineHeight: 18 },
  interestStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  resultInterestChip: {
    backgroundColor: '#E8F7FA',
    borderColor: '#B9E3EA',
    borderWidth: 1,
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  resultInterestText: { color: '#137F91', fontSize: 12, fontWeight: '800' },
  itineraryCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E8EEF0',
  },
  itineraryCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 12,
    marginBottom: 4,
    borderBottomWidth: 1,
    borderBottomColor: '#EEF3F4',
  },
  itineraryCardTitle: { color: '#182527', fontSize: 16, fontWeight: '900' },
  savedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#E8F7FA',
    borderRadius: 14,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  savedBadgeText: { color: '#137F91', fontSize: 11, fontWeight: '800' },
  hotelSection: {
    marginTop: 14,
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E8EEF0',
  },
  hotelSectionHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
    marginBottom: 12,
  },
  hotelSectionTitle: { color: '#182527', fontSize: 16, fontWeight: '900' },
  hotelSectionSub: { color: '#7C8B8F', fontSize: 12, lineHeight: 17, marginTop: 3 },
  hotelCountPill: {
    minWidth: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#E8F7FA',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#B9E3EA',
  },
  hotelCountText: { color: '#137F91', fontSize: 12, fontWeight: '900' },
  hotelCard: {
    borderWidth: 1,
    borderColor: '#E8EEF0',
    borderRadius: 8,
    overflow: 'hidden',
    marginTop: 12,
    backgroundColor: '#FFFFFF',
  },
  hotelImageWrap: {
    height: 174,
    backgroundColor: '#F4FAFB',
    position: 'relative',
  },
  hotelImage: {
    width: '100%',
    height: '100%',
  },
  hotelImageFallback: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  hotelImageOverlay: {
    position: 'absolute',
    right: 10,
    bottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(16, 42, 48, 0.74)',
    borderRadius: 16,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  hotelImageText: { color: '#FFFFFF', fontSize: 11, fontWeight: '900' },
  hotelCardBody: { padding: 12 },
  hotelTitleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  hotelTitleWrap: { flex: 1 },
  hotelName: { color: '#102A30', fontSize: 16, fontWeight: '900', lineHeight: 21 },
  hotelLocation: { color: '#66777B', fontSize: 12, fontWeight: '700', marginTop: 3 },
  hotelRatingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 14,
    paddingHorizontal: 8,
    paddingVertical: 5,
    backgroundColor: '#FFF8E1',
  },
  hotelRatingText: { color: '#7A5B00', fontSize: 11, fontWeight: '900' },
  hotelDescription: { color: '#536569', fontSize: 13, lineHeight: 19, marginTop: 9 },
  hotelMediaStrip: { gap: 8, paddingTop: 11 },
  hotelMediaThumb: {
    width: 72,
    height: 58,
    borderRadius: 8,
    backgroundColor: '#E8EEF0',
  },
  hotelVideosBlock: { marginTop: 12 },
  hotelSubTitle: { color: '#22383D', fontSize: 13, fontWeight: '900', marginBottom: 8 },
  hotelVideoStrip: { gap: 10 },
  hotelVideoCard: {
    width: 118,
    borderRadius: 8,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#E8EEF0',
    backgroundColor: '#F9FBFB',
  },
  hotelVideoThumb: {
    width: '100%',
    height: 76,
    backgroundColor: '#E8EEF0',
  },
  hotelVideoFallback: {
    width: '100%',
    height: 76,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#E8F7FA',
  },
  hotelVideoOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 76,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(16, 42, 48, 0.26)',
  },
  hotelVideoTitle: { color: '#22383D', fontSize: 11, fontWeight: '800', lineHeight: 15, padding: 8 },
  hotelContactRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 12,
  },
  hotelContactButton: {
    flex: 1,
    minHeight: 42,
    borderRadius: 8,
    backgroundColor: '#1995AD',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  hotelContactButtonSecondary: {
    flex: 1,
    minHeight: 42,
    borderRadius: 8,
    backgroundColor: '#E8F7FA',
    borderWidth: 1,
    borderColor: '#B9E3EA',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  hotelContactButtonDisabled: {
    backgroundColor: '#EEF3F4',
    borderColor: '#DDE8EA',
  },
  hotelContactText: { color: '#FFFFFF', fontSize: 13, fontWeight: '900' },
  hotelContactTextSecondary: { color: '#137F91', fontSize: 13, fontWeight: '900' },
  hotelContactTextDisabled: { color: '#8A989C' },

  // Itinerary text styles
  itineraryTextWrap: { paddingTop: 4 },
  itSpacer: { height: 8 },
  itTitleBlock: {
    backgroundColor: '#F4FAFB',
    borderRadius: 8,
    padding: 12,
    marginTop: 10,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#D9EEF2',
  },
  itH1: { fontSize: 20, fontWeight: '900', color: '#102A30', lineHeight: 26 },
  itSectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    marginTop: 18,
    marginBottom: 8,
  },
  itDayHeader: {
    backgroundColor: '#1995AD',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  itSectionIcon: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#E8F7FA',
    alignItems: 'center',
    justifyContent: 'center',
  },
  itDayIcon: { backgroundColor: 'rgba(255,255,255,0.22)' },
  itH2: { flex: 1, fontSize: 17, fontWeight: '900', color: '#137F91', lineHeight: 22 },
  itDayText: { color: '#FFFFFF' },
  itSubHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
    marginBottom: 4,
  },
  itSubHeaderDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#1995AD',
  },
  itH3: { flex: 1, fontSize: 15, fontWeight: '800', color: '#22383D', lineHeight: 20 },
  itBold: { fontSize: 14, fontWeight: '800', color: '#22383D', marginVertical: 5, lineHeight: 20 },
  itBody: { fontSize: 14, color: '#415256', lineHeight: 22, marginVertical: 3 },
  itQuote: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'flex-start',
    borderLeftWidth: 3,
    borderLeftColor: '#1995AD',
    paddingLeft: 12,
    marginVertical: 8,
    backgroundColor: '#F0FAFC',
    borderRadius: 8,
    padding: 10,
  },
  itQuoteText: { flex: 1, fontSize: 14, color: '#137F91', lineHeight: 20, fontWeight: '600' },
  itBulletRow: {
    flexDirection: 'row',
    marginVertical: 3,
    paddingLeft: 2,
    paddingRight: 4,
  },
  itBulletDot: { color: '#1995AD', fontSize: 16, marginRight: 9, lineHeight: 22 },
  itBulletText: { flex: 1, fontSize: 14, color: '#415256', lineHeight: 22 },
  itDivider: { height: 1, backgroundColor: '#E4ECEE', marginVertical: 14 },
  itTableRow: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: '#E8EEF0',
    backgroundColor: '#FFFFFF',
  },
  itTableHeaderRow: {
    backgroundColor: '#F4FAFB',
    borderTopLeftRadius: 8,
    borderTopRightRadius: 8,
    borderTopWidth: 1,
    borderTopColor: '#E8EEF0',
  },
  itTableCell: {
    flex: 1,
    fontSize: 12,
    color: '#415256',
    paddingHorizontal: 7,
    paddingVertical: 9,
    lineHeight: 16,
  },
  itTableHeaderCell: { color: '#102A30', fontWeight: '900' },
});
