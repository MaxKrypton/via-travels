import React, { createContext, useState, useContext, useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import apiService from '../services/api';

const CurrencyContext = createContext();

export const CURRENCY_INFO = {
  RWF: { name: 'Rwandan Franc', symbol: 'FRW', rateToUsd: 1 / 1470, locale: 'en-RW', decimals: 0 },
  USD: { name: 'US Dollar', symbol: '$', rateToUsd: 1, locale: 'en-US', decimals: 2 },
  EUR: { name: 'Euro', symbol: '€', rateToUsd: 1.09, locale: 'en-US', decimals: 2 },
  GBP: { name: 'British Pound', symbol: '£', rateToUsd: 1.27, locale: 'en-GB', decimals: 2 }
};

const AVAILABLE_CURRENCIES = ['RWF', 'USD'];
const STORAGE_KEY = 'selectedCurrency';

const parseAmount = (amount) => {
  if (typeof amount === 'number') return Number.isFinite(amount) ? amount : 0;
  if (typeof amount === 'string') {
    const parsed = Number(amount.replace(/,/g, '').trim());
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
};

export const CurrencyProvider = ({ children }) => {
  const [selectedCurrency, setSelectedCurrency] = useState('RWF');
  const [currencyInfo, setCurrencyInfo] = useState(CURRENCY_INFO);
  const [ratesAsOf, setRatesAsOf] = useState(null);

  useEffect(() => {
    let isMounted = true;
    loadCurrency();

    const loadRates = async () => {
      try {
        const response = await apiService.payments.getFxRates();
        const rates = response.data?.data?.rates;

        if (!rates || typeof rates !== 'object') return;
        if (!isMounted) return;

        setCurrencyInfo((current) => {
          const next = { ...current };
          Object.entries(rates).forEach(([code, unitsPerUsd]) => {
            const numericRate = Number(unitsPerUsd);
            if (!next[code] || !Number.isFinite(numericRate) || numericRate <= 0) return;
            next[code] = {
              ...next[code],
              rateToUsd: 1 / numericRate,
            };
          });
          return next;
        });

        if (isMounted) {
          setRatesAsOf(response.data?.data?.asOf || null);
        }
      } catch (error) {
        console.log('[currency] Using bundled FX fallbacks:', error.message);
      }
    };

    loadRates();

    return () => {
      isMounted = false;
    };
  }, []);

  const loadCurrency = async () => {
    try {
      const saved = await AsyncStorage.getItem(STORAGE_KEY);
      if (AVAILABLE_CURRENCIES.includes(saved)) {
        setSelectedCurrency(saved);
      }
    } catch (error) {
      console.error('Error loading currency:', error);
    }
  };

  const changeCurrency = async (currency) => {
    if (!AVAILABLE_CURRENCIES.includes(currency)) return;

    try {
      await AsyncStorage.setItem(STORAGE_KEY, currency);
      setSelectedCurrency(currency);
    } catch (error) {
      console.error('Error saving currency:', error);
    }
  };

  const convertPrice = (amount, fromCurrency = 'RWF') => {
    const numericAmount = parseAmount(amount);
    const sourceCurrency = currencyInfo[fromCurrency] ? fromCurrency : 'RWF';

    if (sourceCurrency === selectedCurrency) return numericAmount;

    const amountInUsd = numericAmount * currencyInfo[sourceCurrency].rateToUsd;
    const converted = amountInUsd / currencyInfo[selectedCurrency].rateToUsd;
    return Number(converted.toFixed(currencyInfo[selectedCurrency].decimals));
  };

  const formatPrice = (amount, fromCurrency = 'RWF', options = {}) => {
    const { showCode = false, approximate = false } = options;
    const converted = convertPrice(amount, fromCurrency);
    const info = currencyInfo[selectedCurrency];
    const formatted = converted.toLocaleString(info.locale, {
      minimumFractionDigits: info.decimals === 0 ? 0 : 2,
      maximumFractionDigits: info.decimals
    });

    const prefix = approximate ? '~' : '';
    const suffix = showCode ? ` ${selectedCurrency}` : '';
    return `${prefix}${info.symbol} ${formatted}${suffix}`;
  };

  const getCurrencySymbol = (currency = selectedCurrency) => {
    return currencyInfo[currency]?.symbol || currency;
  };

  return (
    <CurrencyContext.Provider value={{
      selectedCurrency,
      changeCurrency,
      convertPrice,
      formatPrice,
      getCurrencySymbol,
      availableCurrencies: AVAILABLE_CURRENCIES,
      currencyInfo,
      ratesAsOf
    }}>
      {children}
    </CurrencyContext.Provider>
  );
};

export const useCurrency = () => {
  const context = useContext(CurrencyContext);
  if (!context) {
    throw new Error('useCurrency must be used within CurrencyProvider');
  }
  return context;
};

export default CurrencyContext;
