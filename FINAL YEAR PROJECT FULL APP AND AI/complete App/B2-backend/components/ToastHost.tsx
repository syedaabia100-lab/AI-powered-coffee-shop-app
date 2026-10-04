import React from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import { Bell, CheckCircle2, Info, X, AlertTriangle } from 'lucide-react-native';

export type ToastType = 'success' | 'info' | 'warning' | 'error';

export interface ToastPayload {
  id: string;
  title: string;
  message?: string;
  type: ToastType;
}

interface ToastHostProps {
  toasts: ToastPayload[];
  onDismiss: (id: string) => void;
}

const iconMap: Record<ToastType, React.ReactNode> = {
  success: <CheckCircle2 size={18} color="#0F9D58" />,
  info: <Info size={18} color="#2563EB" />,
  warning: <AlertTriangle size={18} color="#F59E0B" />,
  error: <Bell size={18} color="#DC2626" />,
};

const containerMap: Record<ToastType, { backgroundColor: string; borderColor: string }> = {
  success: { backgroundColor: '#ECFDF5', borderColor: '#6EE7B7' },
  info: { backgroundColor: '#EEF2FF', borderColor: '#93C5FD' },
  warning: { backgroundColor: '#FFFBEB', borderColor: '#FCD34D' },
  error: { backgroundColor: '#FEF2F2', borderColor: '#FCA5A5' },
};

export const ToastHost: React.FC<ToastHostProps> = ({ toasts, onDismiss }) => {
  if (!toasts.length) return null;

  return (
    <View pointerEvents="box-none" style={styles.wrapper}>
      {toasts.map(toast => (
        <Pressable
          key={toast.id}
          onPress={() => onDismiss(toast.id)}
          style={[styles.toast, containerMap[toast.type]]}
        >
          <View style={styles.icon}>{iconMap[toast.type]}</View>
          <View style={styles.copy}>
            <Text style={styles.title}>{toast.title}</Text>
            {toast.message ? <Text style={styles.message}>{toast.message}</Text> : null}
          </View>
          <X size={16} color="#6B7280" />
        </Pressable>
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    top: 60,
    left: 0,
    right: 0,
    paddingHorizontal: 16,
    gap: 12,
    zIndex: 9999,
  },
  toast: {
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  icon: {
    marginRight: 12,
  },
  copy: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontSize: 14,
    fontWeight: '600',
    color: '#111827',
  },
  message: {
    fontSize: 12,
    color: '#4B5563',
  },
});

