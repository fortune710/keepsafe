import React, { forwardRef, useEffect, useImperativeHandle, useMemo, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { useProfileOperations } from '@/hooks/use-profile-operations';
import { DateWheelPicker } from '@/components/ui/wheel-picker';
import type { UpdateFormHandle, UpdateFormState } from './form-handle';

interface BirthdayUpdateFormProps {
  currentValue: string;
  onSuccess?: (message: string) => void;
  onError?: (message: string) => void;
  onClose: () => void;
  onStateChange?: (state: UpdateFormState) => void;
}

/** Parse a date-only value using local calendar parts, without UTC conversion. */
function initialBirthday(value: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const date = new Date();
    date.setHours(12, 0, 0, 0);
    date.setFullYear(year, month - 1, day);
    if (year > 0 && date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day) return date;
  }
  return new Date();
}

export const BirthdayUpdateForm = forwardRef<UpdateFormHandle, BirthdayUpdateFormProps>(
  ({ currentValue, onSuccess, onError, onClose, onStateChange }, ref) => {
    const initialDate = useMemo(() => initialBirthday(currentValue), [currentValue]);
    const [date, setDate] = useState(initialDate);
    const { updateProfile, isLoading } = useProfileOperations();
    const currentYear = new Date().getFullYear();
    const minYear = Math.min(currentYear - 80, initialDate.getFullYear());
    const maxYear = Math.max(currentYear, initialDate.getFullYear());

    const handleSave = async () => {
      const year = String(date.getFullYear()).padStart(4, '0');
      const month = String(date.getMonth() + 1).padStart(2, '0');
      const day = String(date.getDate()).padStart(2, '0');
      const result = await updateProfile({ birthday: `${year}-${month}-${day}` });

      if (!result.success) {
        onError?.(result.message);
        return;
      }
      onSuccess?.(result.message);
      onClose();
    };

    useImperativeHandle(ref, () => ({ save: handleSave }));
    useEffect(() => {
      onStateChange?.({ isValid: true, isLoading });
    }, [isLoading, onStateChange]);

    return (
      <View style={styles.container}>
        <DateWheelPicker
          value={date}
          onValueChange={setDate}
          minYear={minYear}
          maxYear={maxYear}
          visibleCount={5}
          itemHeight={32}
          disabled={isLoading}
        />
      </View>
    );
  }
);

BirthdayUpdateForm.displayName = 'BirthdayUpdateForm';

const styles = StyleSheet.create({
  container: { marginBottom: 8 },
});
