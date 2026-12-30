import { View, Text, Image, StyleSheet } from 'react-native'
import React from 'react'
import { useCurrency } from '../context/CurrencyContext';

const RoomComponent = ({roomInfo}) => {
  const { formatPrice } = useCurrency();
  const rooms = Array.isArray(roomInfo) ? roomInfo : [];

  return (
    <View style={styles.listContainer}>
      {rooms.map((item, index) => (
        <View
          key={item?.id?.toString() || `room-${index}`}
          style={styles.roomCard}
        >
          <View style={styles.cardContent}>
            <Image
              source={require("../assets/images/singel.jpeg")}
              style={styles.roomImage}
            />

            <View style={styles.detailsContainer}>
              <View style={styles.headerRow}>
                <Text style={styles.roomType} numberOfLines={1}>
                  {item?.roomType}
                </Text>
                <Text style={styles.price}>
                  {item?.roomFee ? formatPrice(item.roomFee, item.currency || 'RWF') : 'Ask the hotel'}
                </Text>
              </View>

              <Text style={styles.description} numberOfLines={2}>
                {item?.description}
              </Text>

              <Text style={styles.occupancy}>
                Max Occupancy: <Text style={styles.occupancyBold}>{item?.maxOccupancy} People</Text>
              </Text>
            </View>
          </View>

        </View>
      ))}
    </View>
  )
}

export default RoomComponent

const styles = StyleSheet.create({
  listContainer: {
    paddingHorizontal: 5,
    paddingBottom: 16,
  },
  roomCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    marginTop: 16,
    borderWidth: 1,
    borderColor: '#E9E9E9',
    overflow: 'hidden',
  },
  cardContent: {
    flexDirection: 'row',
    padding: 12,
  },
  roomImage: {
    width: 110,
    height: 110,
    borderRadius: 10,
  },
  detailsContainer: {
    flex: 1,
    marginLeft: 12,
    justifyContent: 'space-between',
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 6,
  },
  roomType: {
    fontSize: 17,
    fontWeight: '600',
    color: '#1A1A1A',
    flex: 1,
    marginRight: 8,
  },
  price: {
    fontSize: 18,
    fontWeight: '700',
    color: '#1995AD',
  },
  description: {
    fontSize: 13,
    color: '#666',
    lineHeight: 18,
    marginBottom: 6,
  },
  occupancy: {
    fontSize: 14,
    color: '#555',
  },
  occupancyBold: {
    fontWeight: '700',
    color: '#1A1A1A',
  },
});
