import { ReplayScreenShield } from '@/components/replay-screen-shield';
import React, { useState, useMemo } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, Keyboard } from 'react-native';
import { Search } from 'lucide-react-native';
import { countries, Country } from '@/constants/countries';
import { BottomSheet, BottomSheetHeader, BottomSheetScrollView } from '@/src/components/bottom-sheet';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

interface CountryPickerModalProps {
  visible: boolean;
  onClose: () => void;
  onSelect: (country: Country) => void;
  selectedCountryIso?: string;
}

export function CountryPickerModal({ visible, onClose, onSelect, selectedCountryIso }: CountryPickerModalProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const insets = useSafeAreaInsets();
  const close = () => {
    Keyboard.dismiss();
    onClose();
  };

  const filteredCountries = useMemo(() => {
    const query = searchQuery.toLowerCase();
    return countries.filter(
      (country) =>
        country.name.toLowerCase().includes(query) ||
        country.code.includes(query) ||
        country.iso.toLowerCase().includes(query)
    );
  }, [searchQuery]);

  const renderItem = (item: Country) => (
    <TouchableOpacity
      key={item.iso}
      accessibilityRole="button"
      accessibilityLabel={`${item.name}, ${item.code}`}
      accessibilityState={{ selected: selectedCountryIso === item.iso }}
      style={[
        styles.countryItem,
        selectedCountryIso === item.iso && styles.selectedItem,
      ]}
      onPress={() => {
        onSelect(item);
        close();
      }}
    >
      <Text style={styles.flag}>{item.emoji}</Text>
      <Text style={styles.countryName}>{item.name}</Text>
      <Text style={styles.callingCode}>{item.code}</Text>
    </TouchableOpacity>
  );

  return (
    <BottomSheet open={visible} onClose={close} snapPoints={['85%']} topInset={insets.top} bottomInset={insets.bottom} accessibilityLabel="Select country">
      <ReplayScreenShield allow={false} overlay onDismiss={close}>
        <BottomSheetHeader title="Select Country" />
        <View style={styles.searchContainer}>
          <Search size={20} color="#94A3B8" style={styles.searchIcon} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search country or code"
            accessibilityLabel="Search country or code"
            placeholderTextColor="#94A3B8"
            value={searchQuery}
            onChangeText={setSearchQuery}
            autoCorrect={false}
          />
        </View>

        <BottomSheetScrollView
          style={styles.list}
          contentContainerStyle={styles.listContent}
        >
          {filteredCountries.map(renderItem)}
        </BottomSheetScrollView>
      </ReplayScreenShield>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  list: { flex: 1 },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    marginHorizontal: 16,
    marginTop: 2,
    marginBottom: 12,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  searchIcon: {
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    paddingVertical: 12,
    fontSize: 16,
    color: '#1E293B',
  },
  listContent: {
    paddingBottom: 20,
  },
  countryItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 16,
    paddingHorizontal: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  selectedItem: {
    backgroundColor: '#F0F9FF',
  },
  flag: {
    fontSize: 24,
    marginRight: 12,
  },
  countryName: {
    flex: 1,
    fontSize: 16,
    color: '#1E293B',
  },
  callingCode: {
    fontSize: 16,
    color: '#64748B',
    fontWeight: '500',
  },
});
