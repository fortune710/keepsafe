import React, { createContext, useContext, type ReactNode } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Toaster, toast } from '@/src/components/toast';

interface ToastContextType {
  showToast: (message: string, type: 'success' | 'error', duration?: number, title?: string) => void;
  hideToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextType | undefined>(undefined);

const toastContext: ToastContextType = {
  showToast(message, type, duration = 3000, title) {
    toast(title || (type === 'success' ? 'Success' : 'Something went wrong'), {
      description: message,
      status: type,
      duration,
    });
  },
  hideToast(id) {
    toast.dismiss(id);
  },
};

export function ToastProvider({ children }: { children: ReactNode }) {
  return <ToastContext.Provider value={toastContext}>{children}</ToastContext.Provider>;
}

export function ToastViewport() {
  const insets = useSafeAreaInsets();
  return <Toaster position="top" topInset={insets.top} />;
}

export function useToastContext() {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToastContext must be used within a ToastProvider');
  return context;
}
