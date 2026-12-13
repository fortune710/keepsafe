import React from 'react';
import { View, TouchableOpacity, StyleSheet, FlatList } from 'react-native';
import { Check } from 'lucide-react-native';
import { scale, verticalScale } from 'react-native-size-matters';
import { FriendIdentity } from '@/components/friends/friend-identity';
import { UsersIcon } from '@/components/icons/users-icon';
import { BottomSheet } from '@/components/ui/bottom-sheet';

interface FilterFriend {
  id: string;
  label: string;
  username: string;
  avatarUrl: string;
}

interface FriendFilterPopoverProps {
  isVisible: boolean;
  onClose: () => void;
  options: FilterFriend[];
  selectedFriendId?: string;
  onSelect: (friendId?: string) => void;
}

export default function FriendFilterPopover({ isVisible, onClose, options, selectedFriendId, onSelect }: FriendFilterPopoverProps) {
  const handleSelect = (friendId?: string) => {
    onSelect(friendId);
    onClose();
  };

  return (
    <BottomSheet visible={isVisible} onClose={onClose} title="Filter by friend" height="70%">
      <FlatList
        data={[{ id: '', label: 'All friends', username: '', avatarUrl: '' }, ...options]}
        keyExtractor={(item) => item.id || 'all'}
        contentContainerStyle={styles.listContent}
        renderItem={({ item }) => {
          const isAll = item.id === '';
          const isSelected = isAll ? !selectedFriendId : selectedFriendId === item.id;
          return (
            <TouchableOpacity
              style={styles.optionRow}
              onPress={() => handleSelect(isAll ? undefined : item.id)}
              accessibilityRole="radio"
              accessibilityLabel={[item.label, item.username].filter(Boolean).join(', ')}
              accessibilityState={{ selected: isSelected }}
            >
              <FriendIdentity name={item.label} username={item.username} avatarUrl={item.avatarUrl} avatarIcon={<UsersIcon color="#64748B" size={34} strokeWidth={1.25} />} />
              {isSelected ? <View accessible={false}><Check color="#8B5CF6" size={20} /></View> : null}
            </TouchableOpacity>
          );
        }}
      />
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  listContent: { paddingHorizontal: 24, paddingTop: 8, paddingBottom: 16 },
  optionRow: { flexDirection: 'row', alignItems: 'center', paddingLeft: scale(2), marginBottom: verticalScale(10), minHeight: 48 },
});
