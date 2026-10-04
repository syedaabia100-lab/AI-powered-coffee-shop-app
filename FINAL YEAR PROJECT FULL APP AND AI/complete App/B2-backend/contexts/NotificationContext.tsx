import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { ToastHost, ToastPayload, ToastType } from '../components/ToastHost';

type ToastOptions = {
  title: string;
  message?: string;
  type?: ToastType;
  durationMs?: number;
  persistent?: boolean;
};

type ScheduleOrderReminderInput = {
  ticketNumber: string;
  etaMinutes: number;
  serviceType: string;
};

type NotificationContextValue = {
  showToast: (options: ToastOptions) => void;
  showSuccess: (title: string, message?: string) => void;
  showError: (title: string, message?: string) => void;
  ensurePermissions: () => Promise<boolean>;
  scheduleOrderReminder: (input: ScheduleOrderReminderInput) => Promise<void>;
};

const NotificationContext = createContext<NotificationContextValue | undefined>(undefined);

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: false,
    shouldSetBadge: false,
    shouldShowAlert: true,
  }),
});

export const NotificationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<ToastPayload[]>([]);

  useEffect(() => {
    if (Platform.OS === 'android') {
      Notifications.setNotificationChannelAsync('orders', {
        name: 'Order updates',
        importance: Notifications.AndroidImportance.HIGH,
        sound: undefined,
      });
    }
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts(prev => prev.filter(toast => toast.id !== id));
  }, []);

  const showToast = useCallback(
    ({ title, message, type = 'info', durationMs = 4000, persistent = false }: ToastOptions) => {
      const id = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
      setToasts(prev => [...prev, { id, title, message, type }]);

      if (!persistent) {
        setTimeout(() => dismissToast(id), durationMs);
      }
    },
    [dismissToast]
  );

  const showSuccess = useCallback(
    (title: string, message?: string) => showToast({ title, message, type: 'success' }),
    [showToast]
  );

  const showError = useCallback(
    (title: string, message?: string) => showToast({ title, message, type: 'error' }),
    [showToast]
  );

  const ensurePermissions = useCallback(async () => {
    const { status } = await Notifications.getPermissionsAsync();
    if (status === Notifications.AuthorizationStatus.GRANTED) {
      return true;
    }

    const request = await Notifications.requestPermissionsAsync({
      ios: { allowAlert: true, allowBadge: true, allowSound: true },
    });
    return (
      request.status === Notifications.AuthorizationStatus.GRANTED ||
      request.status === Notifications.AuthorizationStatus.PROVISIONAL
    );
  }, []);

  const scheduleOrderReminder = useCallback(
    async ({ ticketNumber, etaMinutes, serviceType }: ScheduleOrderReminderInput) => {
      const granted = await ensurePermissions();
      if (!granted) {
        showError('Notifications disabled', 'Enable push alerts to get pickup reminders');
        return;
      }

      const seconds = Math.max(1, Math.min(etaMinutes * 60, 3600));
      await Notifications.scheduleNotificationAsync({
        content: {
          title: `Order ${ticketNumber}`,
          body: `Your ${serviceType.toLowerCase()} order will be ready soon.`,
        },
        trigger: { seconds, channelId: 'orders' },
      });
    },
    [ensurePermissions, showError]
  );

  const value = useMemo(
    () => ({
      showToast,
      showSuccess,
      showError,
      ensurePermissions,
      scheduleOrderReminder,
    }),
    [showToast, showSuccess, showError, ensurePermissions, scheduleOrderReminder]
  );

  return (
    <NotificationContext.Provider value={value}>
      {children}
      <ToastHost toasts={toasts} onDismiss={dismissToast} />
    </NotificationContext.Provider>
  );
};

export const useNotifications = () => {
  const ctx = useContext(NotificationContext);
  if (!ctx) {
    throw new Error('useNotifications must be used inside NotificationProvider');
  }
  return ctx;
};

