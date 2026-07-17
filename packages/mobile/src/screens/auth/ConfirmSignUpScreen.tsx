import React, { useState } from 'react';
import { Button, Text, TextInput, View } from 'react-native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useAuth } from '../../state/AuthContext';
import { AuthStackParamList } from '../../navigation/AuthNavigator';

type Props = NativeStackScreenProps<AuthStackParamList, 'ConfirmSignUp'>;

export function ConfirmSignUpScreen({ route, navigation }: Props): React.JSX.Element {
  const { confirmSignUp } = useAuth();
  const { email } = route.params;
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleConfirm(): Promise<void> {
    setError(null);
    setSubmitting(true);
    try {
      await confirmSignUp(email, code.trim());
      navigation.navigate('SignIn');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Confirmation failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <View style={{ flex: 1, justifyContent: 'center', padding: 24, gap: 12 }}>
      <Text style={{ fontSize: 20, fontWeight: '600' }}>Confirm your email</Text>
      <Text>We sent a verification code to {email}.</Text>
      <TextInput
        placeholder="Verification code"
        keyboardType="number-pad"
        value={code}
        onChangeText={setCode}
        style={{ borderWidth: 1, borderColor: '#ccc', borderRadius: 8, padding: 12 }}
      />
      {error ? <Text style={{ color: 'red' }}>{error}</Text> : null}
      <Button title={submitting ? 'Confirming…' : 'Confirm'} onPress={handleConfirm} disabled={submitting} />
    </View>
  );
}
