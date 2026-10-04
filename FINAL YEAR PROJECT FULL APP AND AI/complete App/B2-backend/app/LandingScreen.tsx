import React from 'react';
import { View, Text, StyleSheet, Button } from 'react-native';
import { StackNavigationProp } from '@react-navigation/stack';
import { RootStackParamList } from '../types/types';
import { RouteProp } from '@react-navigation/native';

type LandingScreenNavigationProp = StackNavigationProp<RootStackParamList, 'Landing'>;
type LandingScreenRouteProp = RouteProp<RootStackParamList, 'Landing'>;

type Props = {
  navigation: LandingScreenNavigationProp;
  route: LandingScreenRouteProp;
};

const LandingScreen: React.FC<Props> = ({ navigation }) => {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Welcome to CoffeeCrafters</Text>
      <Text style={styles.subtitle}>Enjoy your coffee, your way ☕</Text>
      <Button title="Continue to App" onPress={() => navigation.replace('Main')} />
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 20 },
  title: { fontSize: 32, fontWeight: 'bold', marginBottom: 10 },
  subtitle: { fontSize: 18, marginBottom: 30, color: '#555' }
});

export default LandingScreen;
